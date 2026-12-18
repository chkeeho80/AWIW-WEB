import { parseIdentity } from './civitai-client.mjs';
import { kindMatch, uniqueFilenameMatch } from './resource-evidence.mjs';
import { galleryModelCheck } from './gallery-relations-index.mjs';

// One synchronous read of the gallery and model catalog. Never retain a model
// or a refusal across requests, including after a rescan with the same ID.
const confirmed = item => ['exact','resource'].includes(item?.confidence) && item.basis!=='filename';
export const currentVisualModel = item => item?.availability === 'available' && item.refreshState === 'current' && item.domain === 'visual';
const groups = { loras:/^(lora|loras|locon|lycoris|loha)$/, checkpoints:/^checkpoints?$/, diffusion:/^(unet|diffusion|diffusionmodels?)$/ };
export function groupOf(type) {
  const key=String(type||'').toLowerCase().replace(/[^a-z]/g,'');
  return Object.keys(groups).find(group=>groups[group].test(key));
}

// Normalize storage labels before using the gallery's primary-model aliases.
// Unknown kinds are not a wildcard between a base and a LoRA.
const kind={checkpoints:'checkpoint',diffusion:'diffusion',loras:'lora'};
function matchesGroup(model,group) {
  return !!model && Object.hasOwn(kind,group) && Object.hasOwn(kind,model.group) &&
    kindMatch({kind:kind[group]},{kind:kind[model.group]});
}

// Both the version and its parent must agree with the recorded AIR.
export function resourceIdentity(ref) {
  if (typeof ref?.air!=='string' || !ref.modelId || !ref.versionId) return;
  let air;
  try { air=parseIdentity(ref.air); } catch { return; }
  if (air.kind==='air' && String(air.modelId)===String(ref.modelId) &&
      String(air.versionId)===String(ref.versionId) && (!air.fileId || !ref.fileId || String(air.fileId)===String(ref.fileId))) return air;
}

export function imageModelReader({getModel, localFilenameAnswersFor, matchesCatalog}) {
  const models=new Map();
  function read(id) {
    if (!models.has(id)) {
      let model;
      try { model=getModel(id); }
      catch (error) { if (error.statusCode!==404) throw error; }
      const usable=currentVisualModel(model) && model.id===id && (!matchesCatalog || matchesCatalog(model));
      models.set(id,usable ? model : null);
    }
    return models.get(id);
  }

  // The gallery owns identity resolution. We never upgrade a filename match,
  // or break a tie just because one of the copies is currently unavailable.
  function resolve(relation) {
    const {reference:ref,userLink,candidates=[]}=relation;
    const remote=confirmed(relation.remote)||userLink ? relation.remote : null;
    const answers=!userLink && localFilenameAnswersFor ? localFilenameAnswersFor(ref) : relation.localAnswers;
    const rejected=answers?.some(answer=>answer.choice==='refused');
    const failed=relation.status==='error'||relation.error;
    const strong=candidates.filter(confirmed);
    const hit=strong.length===1 && !failed && !rejected ? strong[0] : null;
    const found=hit && read(hit.id);
    const expected=groupOf(ref.kind)||groupOf(remote?.type)||groupOf(found?.group)||'';
    const model=matchesGroup(found,expected) ? found : null;
    const group=model?.group || expected;
    const state=model ? (userLink?'linked':hit.confidence) : rejected ? 'refused' :
      failed||!group ? 'unknown' : strong.length>1 ? 'ambiguous' :
      strong.length ? 'unchecked' : candidates.length ? 'candidate' : 'missing';
    const possible=['candidate','ambiguous'].includes(state) ? (strong.length?strong:candidates)
      .slice(0,5).map(c=>read(c.id)).filter(m=>matchesGroup(m,group)).slice(0,2) : [];
    return {group,state,model,remote,possible,basis:model ? hit.basis : undefined};
  }
  // The compatibility Model field may repeat an AIR checkpoint under a
  // different title. Discard only that one weak row, never upgrade it.
  function baseAlias(relations,rows) {
    const bases=rows.map((row,i)=>({row,i})).filter(({row})=>row.group==='checkpoints'||row.group==='diffusion');
    if (bases.length!==2 || !matchesCatalog) return -1;
    const weak=bases.find(({row})=>row.state==='candidate');
    const strong=bases.find(({row})=>row.state==='resource');
    if (!weak || !strong) return -1;
    const a=relations[weak.i],b=relations[strong.i],model=strong.row.model;
    if (a.candidates.length!==1 || b.candidates.length!==1 || a.remote || a.userLink || b.userLink ||
        a.candidates[0].confidence!=='candidate' || a.candidates[0].basis!=='filename' ||
        a.candidates[0].id!==model.id || !uniqueFilenameMatch(a.reference,[model])) return -1;
    const ref=b.reference,provider=b.candidates[0].provider;
    const air=resourceIdentity(ref);
    if (!air || !/^[1-9]\d*$/.test(provider?.fileId) || !confirmed(b.remote) || ref.url || ref.hash || ref.hashes?.length) return -1;
    const consistent=value=>String(value.modelId)===String(air.modelId) &&
      String(value.versionId)===String(air.versionId) && (!value.fileId || String(value.fileId)===String(provider.fileId));
    if (![air,ref,provider,b.remote,a.candidates[0].provider].filter(Boolean).every(consistent)) return -1;
    return matchesCatalog(model,{provider}) ? weak.i : -1;
  }
  return {read,resolve,baseAlias};
}

// Narrow the compact index result, never manufacture a pair from different
// images. Validate the whole row so a missing second base cannot become a vote
// for the one surviving base. Keep the index's stable order.
export function sceneImageModels({db,models,localFilenameAnswersFor}) {
  const byId=new Map(models.map(model=>[model.id,model]));
  const {resolve}=imageModelReader({getModel:id=>byId.get(id),localFilenameAnswersFor,matchesCatalog:galleryModelCheck(db)});
  // Repeated recipes are common. Bound both the number and total length
  // of documents retained during one scene query.
  const memo=new Map();
  let remaining=1024*1024;
  return (text,ids)=>{
    let verified=memo.get(text);
    if (!verified) {
      let relations;
      try { relations=JSON.parse(text); } catch { return false; }
      if (!Array.isArray(relations) || relations.length>200) return false;
      verified=new Set();
      for (const relation of relations) {
        if (!relation?.reference || !Array.isArray(relation.candidates)) return false;
        if (!relation.candidates.some(confirmed)) continue;
        const {model}=resolve(relation);
        if (model) verified.add(model.id);
      }
      if (memo.size<512 && text.length<=remaining) {
        remaining-=text.length;
        memo.set(text,verified);
      }
    }
    return ids.every(id=>verified.has(id));
  };
}
