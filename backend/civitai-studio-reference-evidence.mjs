import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { filterGenerationModelRelations } from './gallery-model-relations.mjs';
import { parseIdentity } from './civitai-client.mjs';

const positive=value=>(typeof value==='number'||typeof value==='string'&&/^[1-9]\d*$/.test(value))&&Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null;
const confirmed=value=>['exact','resource'].includes(value?.confidence);
const basename=value=>String(value||'').replaceAll('\\','/').split('/').at(-1);

function versionIdentity(relation) {
  const ids={modelId:new Set(),versionId:new Set(),fileId:new Set()};let conflict=Boolean(relation.error||relation.remote?.error);
  const add=value=>{for(const field of Object.keys(ids)){const raw=value?.[field];if(raw===undefined||raw===null||raw==='')continue;const id=positive(raw);if(!id)conflict=true;else ids[field].add(id);}};
  add(relation.reference);
  for(const value of [relation.reference?.air,relation.reference?.url])if(value){try{const identity=parseIdentity(value);if(!['air','url'].includes(identity.kind))conflict=true;else add(identity);}catch{conflict=true;}}
  if(confirmed(relation.remote))add(relation.remote);
  for(const candidate of relation.candidates||[])if(confirmed(candidate)){if(candidate.error)conflict=true;add(candidate.provider);}
  conflict ||= Object.values(ids).some(values=>values.size>1);
  return {versionId:!conflict&&ids.versionId.size===1?[...ids.versionId][0]:null,conflict};
}

// Gallery already reconciles the embedded graph/archive, registered local
// models, exact hashes and cached provider identities. Use those same evidence
// rules instead of counting every compatibility spelling as another model.
export function studioReferenceSnapshot(detail={}) {
  const original=new Map();
  const relation=value=>{
    if(!value?.reference||typeof value.reference!=='object')return null;
    // Generic generation archives call the base weight "model". This is a
    // recorded role, not a filename guess; retain its original label in the DTO.
    const kind=String(value.reference.kind||'').toLowerCase();
    const next=kind==='model'||!kind&&positive(value.reference.versionId)
      ?{...value,reference:{...value.reference,kind:'checkpoint'}}:value;
    original.set(next,value.reference);return next;
  };
  const raw=(Array.isArray(detail.metadata?.references)?detail.metadata.references:[]).map(reference=>relation({reference,candidates:[],remote:null}));
  const resolved=(Array.isArray(detail.relations)?detail.relations:[]).map(relation);
  const references=[],resources=new Map();
  for(const item of filterGenerationModelRelations([...raw,...resolved].filter(Boolean))) {
    const reference={...original.get(item)},{versionId,conflict}=versionIdentity(item);
    if(conflict){delete reference.versionId;reference.identityConflict=true;}
    if(versionId)reference.versionId=versionId;
    references.push(reference);
    if(!versionId)continue;
    const remote=confirmed(item.remote)?item.remote:null;
    const candidates=(item.candidates||[]).filter(candidate=>confirmed(candidate)&&positive(candidate.provider?.versionId)===versionId);
    const previous=resources.get(versionId);
    resources.set(versionId,{versionId,type:remote?.type||reference.kind||previous?.type||'',weight:null,included:true,
      name:remote?.name||candidates[0]?.name||reference.name||previous?.name||'',versionName:remote?.version||previous?.versionName||''});
  }
  return {references,resources:[...resources.values()].slice(0,20)};
}

// Read-time evidence is separate from an authored draft's historical snapshot
// and resource overrides. A replaced/missing original cannot inherit new model
// identities just because it reused the same Gallery ID or filename.
export async function studioImageReferenceEvidence(image,gallery) {
  const historical=studioReferenceSnapshot({metadata:{references:image.references||[]}}).references;
  const fallback={version:1,status:'unavailable',references:historical};
  if(!gallery?.detail||!image.galleryId)return fallback;
  try {
    const detail=await gallery.detail(image.galleryId,{remote:false});
    if(detail.id!==image.galleryId||detail.availability!=='available'||detail.stale||!detail.path
      ||!Number.isSafeInteger(image.size)||image.size<=0||!image.modified
      ||detail.size!==image.size||detail.modified!==image.modified||basename(detail.file)!==basename(image.name))return fallback;
    const info=await lstat(detail.path);
    if(!info.isFile()||info.isSymbolicLink()||info.size!==image.size||info.mtime.toISOString()!==image.modified
      ||path.resolve(await realpath(detail.path)).toLowerCase()!==path.resolve(detail.path).toLowerCase())return fallback;
    return {version:1,status:'current',references:studioReferenceSnapshot(detail).references};
  }catch{return fallback;}
}

export async function studioDraftReferenceEvidence(draft,gallery) {
  const images=[...draft.images],pending=new Map();let index=0;
  await Promise.all(Array.from({length:Math.min(4,images.length)},async()=>{
    while(index<images.length){
      const slot=index++,image=images[slot],references=image.references||[];
      // Fully identified snapshots already carry their immutable evidence. Do
      // not reopen every Gallery image on routine reads/reorders of a draft.
      const historical=studioReferenceSnapshot({metadata:{references}}).references;
      if(!references.length||references.every(reference=>positive(reference.versionId))&&historical.length===references.length&&historical.every(reference=>positive(reference.versionId)&&!reference.identityConflict))continue;
      const key=JSON.stringify([image.galleryId,image.name,image.size,image.modified,image.references]);
      if(!pending.has(key))pending.set(key,studioImageReferenceEvidence(image,gallery));
      images[slot]={...image,referenceEvidence:await pending.get(key)};
    }
  }));
  return {...draft,images};
}
