import { classifyModelFamily, FAMILY_DESCRIPTIONS } from '../src/model-families.js';
import { comfySelection, galleryMetadataRevisionSql, parseGenerationJson } from './gallery-metadata.mjs';
import { galleryMediaTypeSql } from './gallery-media-types.mjs';
import { GALLERY_RELATIONS_REVISION } from './gallery-relations-index.mjs';
import { recommendCombinations, visualPairing } from './reminique-lora-pairs.mjs';

const confirmed = item => ['exact','resource'].includes(item?.confidence);
const current = item => item?.availability === 'available' && item.refreshState === 'current' && item.domain === 'visual';
const nameOf = value => typeof value === 'string' && !value.includes('://')
  ? value.split(/[\\/]/).at(-1).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,180) : '';
const stem = value => nameOf(value).replace(/\.(safetensors|ckpt|pt|bin|gguf)$/i,'').toLowerCase();
const groups = { loras:/^(lora|loras|locon|lycoris|loha)$/, checkpoints:/^checkpoints?$/, diffusion:/^(unet|diffusion|diffusionmodels?)$/ };
function groupOf(type) {
  const key=String(type||'').toLowerCase().replace(/[^a-z]/g,'');
  return Object.keys(groups).find(group=>groups[group].test(key));
}
const familyOf = code => Object.hasOwn(FAMILY_DESCRIPTIONS,code) && !['OTHER','H3','WAN','LTX','ACE','YUE2','SAM3','SEEDVR2'].includes(code) ? code : '';
const roles = [
  ['speed', /\b(lightning|hyper sd|lcm|acceleration|distill(?:ed)?)\b|가속/],
  ['subject', /\b(character|person|celebrity|identity|cosplay)\b|캐릭터|인물/],
  ['pose', /\b(poses?|posture|gesture|composition)\b|포즈|구도/],
  ['outfit', /\b(outfits?|clothes|clothing|costume|dress|uniform|fashion)\b|의상|복장/],
  ['light', /\b(lighting|light|backlight|rimlight|sunlight|shadows?|glow)\b|조명|역광/],
  ['scene', /\b(landscape|scenery|environment|background|architecture)\b|풍경|배경|건축/],
  ['detail', /\b(details?|detailer|texture|sharpness|enhancer)\b|디테일|질감/],
  ['style', /\b(style|watercolo[u]?r|sketch|illustration|painting|lineart|pixel art|oil paint)\b|화풍|수채화|스케치/],
];
function roleFor(group,model,name,remote) {
  if (!group) return '';
  if (group!=='loras') return 'base';
  const tags=model?.metadataSummary?.tags;
  const words=[name,remote?.modelName,model?.file,model?.metadataSummary?.title,
    ...(Array.isArray(tags)?tags.slice(0,32):[])].map(nameOf).join(' ').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/[^a-z가-힣]+/g,' ');
  return roles.find(([,pattern])=>pattern.test(words))?.[0] || '';
}

const decimal = value => (typeof value==='number'||typeof value==='string') && /^[-+]?(?:\d{1,4}(?:\.\d{1,10})?|\.\d{1,10})$/.test(String(value)) ? String(value) : '';
function recordedWeights(metadata,file) {
  // Never combine independent branches, a disabled loader or repeated names
  // into a fictitious single strength. Zero is a valid CLIP/model value.
  const results=new Map();
  function add(name,model,clip) {
    const key=stem(name);
    if (!key) return;
    results.set(key,results.has(key)||!model ? null : {model,clip});
  }
  // AWIW traces the actual sampler's model chain, including LoRA Studio's
  // stack. A text tag can describe an older draft or a different strength.
  const stored=Object.entries(metadata.raw||{}).find(([key])=>key.toLowerCase()==='anythingwhatiwant_generation_archive')?.[1];
  const archive=parseGenerationJson(stored);
  if (archive?.schema_version===1 && Array.isArray(archive.loras) && archive.loras.some(row=>row?.node_id!=null)) {
    for (const row of archive.loras.slice(0,256)) {
      if (row?.node_id==null || row.enabled===false) continue;
      const model=decimal(row.strength_model), clip=decimal(row.strength_clip);
      add(row.name,+model===0 && +clip===0?'':model,clip);
    }
    return results;
  }
  if (metadata.promptGraph) {
    const {entries,selected}=comfySelection(metadata.promptGraph,file);
    function loader(input) {
      if (!input || input.enabled===false || input.on===false || input.active===false || input.enable===false) return;
      const model=decimal(input.strength_model ?? input.strength), clip=decimal(input.strength_clip);
      if (model && (+model!==0 || +clip!==0)) add(input.lora_name ?? input.lora,model,clip);
    }
    if (selected) for (const [,node] of entries) {
      const input=node.inputs;
      if (!input || input.enabled===false || input.on===false || input.active===false || input.enable===false) continue;
      loader(input);
      for (const [key,value] of Object.entries(input)) {
        if (!/^lora_\d+$/i.test(key) || !value || typeof value!=='object' || Array.isArray(value)) continue;
        loader(value.__value__ ?? value);
      }
    }
  } else {
    for (const match of (metadata.positive||'').matchAll(/<lora:([^:<>]{1,512}):([^:<>]{1,32})(?::([^:<>]{1,32}))?>/gi))
      add(match[1],decimal(match[2]),decimal(match[3]));
    // A structured resource sometimes has a Civitai version but no filename.
    // Don't let a second source silently overwrite a conflicting prompt tag.
    for (const [key,value] of Object.entries(metadata.raw||{})) {
      if (!/^(?:parameters|civitai|civitaiResources|resources)$/i.test(key) || (typeof value==='string' && value.length>262144)) continue;
      const parsed=parseGenerationJson(value);
      const list=Array.isArray(parsed)?parsed:parsed?.resources ?? parsed?.civitaiResources;
      if (!Array.isArray(list)) continue;
      for (const item of list.slice(0,64)) {
        if (groupOf(item?.type||item?.kind||item?.resourceType)!=='loras' || !decimal(item.weight)) continue;
        const version=item.modelVersionId || item.versionId;
        const keyName=item.fileName||item.filename||item.modelName||item.name;
        if (version && /^\d+$/.test(String(version))) add('version:'+version,decimal(item.weight),'');
        if (keyName) add(keyName,decimal(item.weight),'');
      }
    }
  }
  return results;
}
const parameterFormats = new Map([
  ['Size',/^\d{1,6}\s*[x×]\s*\d{1,6}$/i],['Seed',/^-?\d{1,20}$/],['Steps',/^\d{1,6}$/],
  ['Sampler',/^[\w +().-]{1,64}$/],['Scheduler',/^[\w +().-]{1,64}$/],['Clip skip',/^-?\d{1,3}$/],
]);
function parameters(metadata) {
  return (metadata.parameters||[]).flatMap(({label,value})=>{
    if (typeof value==='number' && !Number.isSafeInteger(value) && label==='Seed') return [];
    const text=String(value).trim();
    const valid=['CFG','Denoise'].includes(label) ? decimal(text) : parameterFormats.get(label)?.test(text);
    return valid ? [{label,value:text}] : [];
  });
}

// The existing relation index is continuously maintained by the gallery.
// Count other indexed pictures, never conversations, filenames or preferences.
function sharedPictures(db,asset,excluded,base,loras) {
  const counts=new Map();
  if (!db || !base || !loras.length) return counts;
  const query=db.prepare(`SELECT l.image_id,l.model_id FROM gallery_model_relations l
    JOIN gallery_model_relations b ON b.image_id=l.image_id AND b.model_id=?
    JOIN images i ON i.id=l.image_id JOIN sources s ON s.id=i.source_id
    JOIN gallery_relation_documents d ON d.image_id=i.id
    WHERE l.model_id IN (${loras.map(()=>'?').join(',')}) AND i.id<>?
      AND b.confidence IN ('exact','resource') AND l.confidence IN ('exact','resource')
      AND i.availability='available' AND s.status='ready' AND ${galleryMediaTypeSql('i.')}='image'
      AND i.metadata_signature=i.signature AND i.metadata_revision=${galleryMetadataRevisionSql('i.')}
      AND d.revision=? AND d.signature=i.signature AND d.metadata_revision=i.metadata_revision
      AND NOT EXISTS(SELECT 1 FROM gallery_relation_queue q WHERE q.image_id=i.id)`);
  for (const row of query.iterate(base,...loras,asset,GALLERY_RELATIONS_REVISION)) {
    if (!excluded.has(row.image_id)) counts.set(row.model_id,(counts.get(row.model_id)||0)+1);
  }
  return counts;
}

export function pictureKnowledge({picture,library,db,excluded=new Set(),experience}) {
  const meta=picture.originalMetadata, weights=experience ? new Map() : recordedWeights(meta,picture.file);
  const repeated=new Set(), seen=new Set();
  for (const {reference} of picture.relations) {
    if (groupOf(reference.kind)!=='loras') continue;
    const key=stem(reference.name);
    if (key && seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  const used=new Set(), models=new Map(), pools=new Map();
  function read(id) {
    if (!models.has(id)) {
      try { models.set(id,library.getModel(id)); }
      catch (error) { if (error.statusCode!==404) throw error; models.set(id,null); }
    }
    return models.get(id);
  }
  const rows=picture.relations.map(relation=>{
    const ref=relation.reference;
    const remote=confirmed(relation.remote)||relation.userLink ? relation.remote : null;
    const rejected=relation.localAnswers?.some(answer=>answer.choice==='refused');
    const candidates=relation.candidates || [];
    for (const hit of candidates) used.add(hit.id);
    const strong=candidates.filter(confirmed);
    const hit=strong.length===1 && !relation.error && relation.status!=='error' && !rejected ? strong[0] : null;
    const found=hit && read(hit.id);
    const group=groupOf(ref.kind)||groupOf(remote?.type)||groupOf(found?.group)||'';
    const model=current(found) && found.group===group ? found : null;
    const name=nameOf(ref.name)||nameOf(remote?.modelName)||nameOf(model?.file);
    const family=familyOf(model?.family) || (group && remote?.baseModel ?
      familyOf(classifyModelFamily({group,path:'resource.safetensors',base:remote.baseModel}).family) : '');
    const state=model ? (relation.userLink?'linked':hit.confidence) : rejected ? 'refused' :
      relation.status==='error'||relation.error||!group ? 'unknown' : strong.length>1 ? 'ambiguous' :
      strong.length ? 'unchecked' : candidates.length ? 'candidate' : 'missing';
    const possible=['candidate','ambiguous'].includes(state) ? (strong.length?strong:candidates)
      .slice(0,5).map(c=>read(c.id)).filter(m=>current(m)&&m.group===group).slice(0,2).map(m=>nameOf(m.file)) : [];
    const key=weights.has(stem(name)) ? stem(name) : 'version:'+ref.versionId;
    const strength=group==='loras' && !repeated.has(key) ? weights.get(key) ?? null : null;
    return {group,name,state,model,family,role:roleFor(group,model,name,remote),possible,strength};
  });
  const bases=rows.filter(row=>['checkpoints','diffusion'].includes(row.group));
  const base=bases.length===1 ? bases[0] : null;
  const known=rows.filter(row=>row.model);
  const families=new Set(rows.map(row=>row.family).filter(Boolean));
  if (experience) {
    if (families.size>1) return {status:'conflict'};
    if (bases.length>1 || (base && (!base.model || !base.family)) || meta.status==='invalid') return {status:'base'};
    // With no source model (e.g. a plain image), only show a separately
    // attributed example. Never fill in missing metadata on the source.
    const lookup=id=>{
      const model=read(id);
      if (!current(model) || !nameOf(model.file)) return null;
      return {id,file:nameOf(model.file),group:model.group,family:familyOf(model.family)};
    };
    const capture=(slot,model,lora)=>experience.capture?.(slot,read(model),read(lora));
    const {loraId,baseId,...nearby}=visualPairing({db,asset:picture.id,excluded,experience,lookup,
      baseId:base?.model.id,family:[...families][0]}) || {};
    if (nearby.status==='found') capture('nearby',baseId,loraId);
    const extra=nearby.status ? {nearby} : {};
    if (!base) return {status:'base',...extra};
    const page=library.listModels({group:'loras',family:base.family,domain:'visual',status:'available',view:'summary',limit:500});
    const pool=page.items.filter(m=>current(m)&&m.group==='loras'&&m.family===base.family&&nameOf(m.file));
    const catalog=library.listResourceModels();
    // A second local copy of a known LoRA is not a new creative direction.
    // Keep confirmed pair counts per file, but don't present ambiguous
    // filenames or duplicate content as an unused model.
    const duplicates=new Set(), identities=new Set();
    const keys=m=>[stem(m.file),m.hashStatus==='ready'&&m.hash ? m.hash.toLowerCase() : ''].filter(Boolean);
    for (const m of catalog) if (groupOf(m.kind)==='loras' && m.availability==='available') {
      for (const key of keys(m)) {
        if (identities.has(key)) duplicates.add(key);
        identities.add(key);
      }
    }
    const present=new Set(known.map(row=>row.model.id));
    const avoidNames=new Set(rows.map(row=>stem(row.name)).filter(Boolean));
    const candidates=pool.filter(m=>present.has(m.id)||(!used.has(m.id)&&!avoidNames.has(stem(m.file))))
      .map(m=>({id:m.id,file:nameOf(m.file),role:roleFor('loras',m,m.file),present:present.has(m.id),
        duplicate:keys(m).some(key=>duplicates.has(key))}));
    const baseIds=catalog.filter(m=>['checkpoints','diffusion'].includes(groupOf(m.kind))).map(m=>m.id);
    return {...recommendCombinations({db,asset:picture.id,baseIds,base:{id:base.model.id,file:nameOf(base.model.file),family:base.family},
      candidates,excluded,experience,capture,nearbyId:loraId,limited:page.total>page.items.length}),...extra};
  }
  const other=sharedPictures(db,picture.id,excluded,base?.model?.id,known.filter(row=>row.group==='loras').map(row=>row.model.id));

  function alternatives(row) {
    if (row.state!=='missing' || families.size!==1 || !base) return [];
    const lora=row.group==='loras';
    if (lora && (!row.role || row.role==='subject')) return [];
    const family=row.family || (lora?base.family:'');
    if (!family || (lora && family!==base.family)) return [];
    if (!pools.has(row.group)) {
      const page=library.listModels({group:row.group,family,domain:'visual',status:'available',view:'summary',limit:500});
      pools.set(row.group,page.items.filter(m=>current(m)&&m.family===family&&m.group===row.group&&!used.has(m.id)));
    }
    return pools.get(row.group).filter(m=>stem(m.file)!==stem(row.name) && (!lora || roleFor(row.group,m,m.file)===row.role))
      .slice(0,2).map(m=>({file:nameOf(m.file),family}));
  }

  const settings=parameters(meta);
  const status=meta.status==='invalid' ? 'unreadable' : !rows.length ? 'unknown' :
    families.size>1 ? 'conflict' : !base || known.length!==rows.length ? 'partial' : 'matched';
  return {
    status, width:picture.width, height:picture.height, postprocessed:!!picture.postprocessing,
    settings, resources:rows.map(({model,...row})=>({
      ...row, file:nameOf(model?.file), alternatives:alternatives(row), shared:other.get(model?.id)||0,
      triggers:row.group==='loras'&&Array.isArray(model?.triggerWords) ? model.triggerWords.slice(0,4).map(nameOf).filter(Boolean) : [],
    })),
  };
}
