import { classifyModelFamily, FAMILY_DESCRIPTIONS } from '../shared/model-families.js';
import { executedManagerStack, samplerManager } from './reminique-execution.mjs';
import { comfySelection, embeddedCivitaiResources, parseGenerationJson } from './gallery-metadata.mjs';
import { groupOf, resourceIdentity } from './reminique-image-knowledge.mjs';

const nameOf = value => typeof value === 'string' && !value.includes('://')
  ? value.split(/[\\/]/).at(-1).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,180) : '';
const stem = value => nameOf(value).replace(/\.(safetensors|ckpt|pt|bin|gguf)$/i,'').toLowerCase();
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
// Pair one selected execution with its archive and the current gallery rows.
// A tag alone cannot supply weights, and a partial stack cannot be reordered.
function managerWeights(execution,archive,rows,relations) {
  if (!execution || rows.length!==execution.active.length+1 ||
      relations.some(r=>r.candidates?.length!==1) ||
      rows.some(r=>r.state!=='exact' || !r.model || !r.family || r.family!==rows[0].family) ||
      new Set(rows.map(r=>r.model.id)).size!==rows.length) return;
  const base=rows.find(r=>r.group==='checkpoints' || r.group==='diffusion');
  const matches=(row,key)=>row && key && key===stem(row.name) && key===stem(row.model.file);
  const baseKey=stem(execution.base);
  if (!matches(base,baseKey) || baseKey!==stem(archive.fields.model.value)) return;
  const stack=new Map(rows.filter(r=>r.group==='loras').map(r=>[stem(r.name),r]));
  if (stack.size!==execution.active.length) return;
  const weights=new Map();
  for (const [i,item] of execution.active.entries()) {
    const ref=archive.loras[i],key=stem(item.name);
    if (ref?.source!=='positive_prompt_tag' || ref.node_id!=null || ref.enabled===false ||
        key!==stem(ref.name) || key!==stem(ref.tag_name) || !matches(stack.get(key),key) || weights.has(key)) return;
    const model=decimal(item.strength),clip=decimal(item.clipStrength);
    if (!model || !clip || (+model===0 && +clip===0) ||
        +model!==ref.strength_model || +clip!==ref.strength_clip) return;
    weights.set(key,{model,clip});
  }
  return weights;
}

// An embedded Civitai weight belongs to one version, not to every file
// sharing its display name. No CLIP value or loader order is implied.
function addEmbeddedWeights(metadata,relations,rows,weights) {
  const list=embeddedCivitaiResources(metadata);
  if (!list.length) return;
  const versions=new Map();
  for (const item of list) {
    if (!item?.air) continue;
    const key=item.air;
    versions.set(key,versions.has(key)?null:item);
  }
  for (const [i,{reference:ref,candidates,remote}] of relations.entries()) {
    const row=rows[i],item=versions.get(ref.air);
    if (!item || row.group!=='loras' || !['resource','missing'].includes(row.state)) continue;
    const air=resourceIdentity(ref);
    if (!air || !decimal(item.weight) || (item.type && groupOf(item.type)!=='loras')) continue;
    const provider=candidates?.[0]?.provider;
    if (row.model && (candidates.length!==1 || !provider)) continue;
    if ([provider,remote,item].some(v=>v && (
      (v.modelId!=null && String(v.modelId)!==String(air.modelId)) ||
      (v.versionId!=null && String(v.versionId)!==String(air.versionId)) ||
      (v.modelVersionId!=null && String(v.modelVersionId)!==String(air.versionId))))) continue;
    const name=stem(row.name),key='version:'+air.versionId;
    if (weights.has(name)) weights.set(name,null);
    weights.set(key,weights.has(name)||weights.has(key)?null:{model:decimal(item.weight),clip:''});
  }
}

export function generationArchive(metadata) {
  const stored=Object.entries(metadata?.raw||{}).find(([key])=>key.toLowerCase()==='anythingwhatiwant_generation_archive')?.[1];
  return parseGenerationJson(stored);
}

function recordedWeights(metadata,select,rows,relations) {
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
  const archive=generationArchive(metadata);
  if (archive?.schema_version===1 && Array.isArray(archive.loras) && archive.loras.some(row=>row?.node_id!=null && row.source!=='positive_prompt_tag')) {
    for (const row of archive.loras.slice(0,256)) {
      if (row?.node_id==null || row.enabled===false || row.source==='positive_prompt_tag') continue;
      const model=decimal(row.strength_model), clip=decimal(row.strength_clip);
      add(row.name,+model===0 && +clip===0?'':model,clip);
    }
    return results;
  }
  // Native tag-only archives must not fall back to prompt text or an
  // unrelated loader when the execution proof is missing or rejected.
  const tags=Array.isArray(archive?.loras) && archive.loras.some(row=>row?.source==='positive_prompt_tag');
  if (metadata.promptGraph) {
    const {entries,selected}=select();
    const manager=samplerManager(metadata.promptGraph,selected);
    if (manager || tags) {
      const execution=executedManagerStack(metadata,archive,selected,manager);
      return managerWeights(execution,archive,rows,relations) ?? results;
    }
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
  } else if (!tags) {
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
    addEmbeddedWeights(metadata,relations,rows,results);
  }
  return results;
}
const parameterFormats = new Map([
  ['Size',/^\d{1,6}\s*[x×]\s*\d{1,6}$/i],['Seed',/^-?\d{1,20}$/],['Steps',/^\d{1,6}$/],
  ['Sampler',/^[\w +().-]{1,64}$/],['Scheduler',/^[\w +().-]{1,64}$/],['Clip skip',/^-?\d{1,3}$/],
]);
export function recordedParameters(metadata) {
  return (metadata.parameters||[]).flatMap(({label,value})=>{
    if (typeof value==='number' && !Number.isSafeInteger(value) && label==='Seed') return [];
    const text=String(value).trim();
    const valid=['CFG','Denoise'].includes(label) ? decimal(text) : parameterFormats.get(label)?.test(text);
    return valid ? [{label,value:text}] : [];
  });
}

// One interpretation of the recorded resources for details and visual examples.
export function pictureResources(picture,reader,withWeights=true) {
  const meta=picture.originalMetadata;
  let selection;
  const select=()=>selection??=comfySelection(meta.promptGraph,picture.file);
  const repeated=new Set(), seen=new Set();
  for (const {reference} of picture.relations) {
    if (groupOf(reference.kind)!=='loras') continue;
    const key=stem(reference.name);
    if (key && seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  const used=new Set();
  const {resolve}=reader;
  const rows=picture.relations.map(relation=>{
    const ref=relation.reference;
    for (const hit of relation.candidates||[]) used.add(hit.id);
    const {group,state,model,remote,possible}=resolve(relation);
    const name=nameOf(ref.name)||nameOf(remote?.modelName)||nameOf(model?.file);
    const family=familyOf(model?.family) || (group && remote?.baseModel ?
      familyOf(classifyModelFamily({group,path:'resource.safetensors',base:remote.baseModel}).family) : '');
    return {group,name,state,model,family,role:roleFor(group,model,name,remote),possible:possible.map(m=>nameOf(m.file)),candidates:possible,strength:null};
  });
  const weights=withWeights ? recordedWeights(meta,select,rows,picture.relations) : new Map();
  if (weights.size) for (const [i,row] of rows.entries()) {
    if (row.group!=='loras') continue;
    const key=weights.has(stem(row.name)) ? stem(row.name) : 'version:'+picture.relations[i].reference.versionId;
    if (!repeated.has(key)) row.strength=weights.get(key) ?? null;
  }
  const alias=reader.baseAlias(picture.relations,rows);
  if (alias>=0) rows.splice(alias,1);
  return {used,select,rows,weights};
}
