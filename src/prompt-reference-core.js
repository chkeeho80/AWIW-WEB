export const REFERENCE_FIELDS = ['subject','style','palette','composition','lighting','mood','action','camera','environment'];
export const REFERENCE_SUBJECT_LIMIT = 7210;
export const REFERENCE_PROMPT_LIMIT = 16000;
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const fail=()=>{throw new Error('Invalid reference image analysis.');};
function fullPrompt(value,label='Reference prompt'){
  if(typeof value!=='string'||!value.trim()||value.includes('\0'))throw new Error(`${label} must contain a complete image-generation description.`);
  if(value.length>REFERENCE_PROMPT_LIMIT)throw new Error(`${label} exceeds ${REFERENCE_PROMPT_LIMIT} characters. Shorten it or choose fewer reference images; no text has been truncated.`);
  return value;
}
function sourceIdentity(source){
  if(!object(source)||!/^reference_[a-f0-9-]{36}$/.test(source.id)||typeof source.name!=='string'||source.name.length>255||source.name.includes('\0'))return fail();
  return{id:source.id,name:source.name};
}
export function normalizeReferenceFields(value,limit=2400,subjectLimit=limit){
  if(!object(value))return fail();
  return Object.fromEntries(REFERENCE_FIELDS.map(key=>{const text=value[key]??'';if(typeof text!=='string'||text.length>(key==='subject'?subjectLimit:limit)||text.includes('\0'))return fail();return[key,text];}));
}
export function normalizePromptReference(value){
  if(value==null)return null;
  if(!object(value)||!Array.isArray(value.sources)||value.sources.length>6)return fail();
  if(value.mode==='source'){
    const sources=value.sources.map(source=>({...sourceIdentity(source),prompt:fullPrompt(source.prompt,'Source image prompt')}));
    if(new Set(sources.map(source=>source.id)).size!==sources.length)return fail();
    return{mode:'source',prompt:fullPrompt(value.prompt),sources};
  }
  if(value.mode!=null)return fail();
  const sources=value.sources.map(source=>{
    return{...sourceIdentity(source),fields:normalizeReferenceFields(source.fields,1200)};
  });
  if(new Set(sources.map(s=>s.id)).size!==sources.length)return fail();
  if(value.enabled!=null&&!object(value.enabled))return fail();
  return{sources,fields:normalizeReferenceFields(value.fields,2400,REFERENCE_SUBJECT_LIMIT),enabled:Object.fromEntries(REFERENCE_FIELDS.map(key=>[key,value.enabled?.[key]!==false]))};
}
export function referenceRecipe(value){
  const reference=normalizePromptReference(value);if(!reference)return null;
  if(reference.mode==='source')return null;
  return Object.fromEntries(REFERENCE_FIELDS.filter(key=>reference.enabled[key]&&reference.fields[key].trim()).map(key=>[key,reference.fields[key].trim()]));
}
export function referenceSourcePrompt(value){
  const reference=normalizePromptReference(value);if(!reference)return '';
  if(reference.mode==='source')return reference.prompt;
  const prompt=REFERENCE_FIELDS.filter(key=>reference.enabled[key]&&reference.fields[key].trim()).map(key=>reference.fields[key]).join('\n');
  return prompt?fullPrompt(prompt):'';
}
export function combineReferenceSources(sources,combinedPrompt){
  if(!Array.isArray(sources)||!sources.length||sources.length>6)return fail();
  const originals=sources.map(source=>({...sourceIdentity(source),prompt:source.prompt!=null?fullPrompt(source.prompt,'Source image prompt'):fullPrompt(Object.values(normalizeReferenceFields(source.fields,1200)).filter(value=>value.trim()).join('\n'),'Source image prompt')}));
  return normalizePromptReference({mode:'source',sources:originals,prompt:combinedPrompt??originals.map(source=>source.prompt).join('\n\n')});
}
