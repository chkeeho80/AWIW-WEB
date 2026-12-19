import { continuesWork, liveWork } from './reminique-references.mjs';
import { receiptKey } from './reminique-keys.mjs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Only trust the server's submission envelope. Neither titles, prompts, file
// names, a missing board nor an earlier take say anything about intent.
export function creationSource(who) {
  if (who?.test === true || who?.feature === 'test') return 'test';
  switch (who?.feature) {
    case 'canvas': return 'canvas';
    case 'film': case 'director': case 'set-studio': case 'character': case 'voice': return 'project';
    case 'mcp': case 'internal': case 'ai': return 'automatic';
  }
}

// An optional local list for already verified development outputs that predate
// source tags. Only the exact Library revision matches, never another file at
// the same location. No code paths, development logs or user text are read.
export const revisionKey = (id,signature) => receiptKey([id,signature]);

// Journal signatures and asset-scoped revision keys have different formats.
// Both require the current, available asset with this exact identity.
export const currentAsset = (id,row) =>
  !!row && row.id===id && row.availability==='available' && !!row.signature;

// Facts shared by work reviews and forecasts. Each consumer keeps its own
// stored run keys and decides whether the submitted settings are relevant.
export function* newWorkRuns(kind,before,after){
  if(!liveWork(after))return;
  if(kind==='edit'){
    const saved=new Set((before?.jobs||[]).filter(j=>j.saved?.assetId).map(j=>j.id));
    const works=new Map((after.works||[]).map(w=>[w.id,w]));
    for(const job of after.jobs||[]){
      if(!job.id||!job.saved?.assetId||saved.has(job.id))continue;
      const item=works.get(job.workId);
      const old=before?.works?.find(w=>w.id===job.workId);
      if(!continuesWork(old,item)||item.revision!==job.workRevision)continue;
      saved.add(job.id);
      yield {item,id:job.id,environmentId:null,createdAt:job.createdAt};
    }
    return;
  }
  const local=kind==='voice'||kind==='motion';
  const previous=new Map((before?.items||[]).map(w=>[w.id,w]));
  for(const item of after.items||[]){
    const old=previous.get(item.id),snapshot=item.snapshot;
    if(!old||!continuesWork(old,item)||!Array.isArray(snapshot?.jobIds)||!snapshot.jobIds.length)continue;
    const seen=new Set(old.snapshot?.jobIds);
    for(const id of snapshot.jobIds){
      if(!id||seen.has(id))continue;
      const environmentId=local?null:snapshot.jobEnvironments?.[id];
      if(!local&&!environmentId)continue;
      seen.add(id);
      yield {item,id,environmentId};
    }
  }
}

// Check the exact saved receipt, not the latest save of the same asset.
export function savedTimeLookup(db){
  const saved=db.prepare("SELECT at FROM memory_events WHERE action='saved' AND asset=? AND anchor=?");
  return (asset,info)=>Date.parse(saved.get(asset,receiptKey(info))?.at);
}

// Catalog tags can arrive after a receipt or job. Apply the exclusions
// to the complete result set, including matches found before the scan.
export function visitResultReceipts(api,accept){
  const denied=new Set();
  api.receipts((type,asset,info)=>{
    if(['automatic','test'].includes(info.creationSource))denied.add(asset);
    else accept(type,asset,info);
  },{catalog:({id,feature})=>{if(['test','internal'].includes(feature))denied.add(id);}});
  return denied;
}

// Both saved-work feedback and a new picture review must refer to the
// finished output of this exact job, never a preview or download.
export function completedOutput(job,kind,index,asset) {
  const file=job?.files?.[index],registered=job?.assetRegistrations?.[index];
  return job?.status==='complete' && !job.madeBy?.test && ['composer','canvas'].includes(job.madeBy?.feature) &&
    job.origin==='composer-'+kind && !!job.settings && !!file && file.role!=='download' &&
    (!registered || registered.assetId===asset);
}

export function soleImageOutput(job) {
  const slots=(job.files||[]).flatMap((f,i)=>f?.type==='output' && f.role!=='download'?[i]:[]);
  return slots.length===1?slots[0]:-1;
}

export const runKey=(env,id)=>env&&id?receiptKey([env,id]):null;

// Use the same job identity and output slots for work reviews and forecasts.
// Duplicated job identities are ambiguous even if only one job is complete.
export function matchingJobs(api,runs,identify){
  const jobs=new Map();
  for(const job of api.jobs()){
    const key=identify(job);
    if(runs.has(key))jobs.set(key,jobs.has(key)?null:job);
  }
  return jobs;
}

export async function visitImageFiles(api,jobs,accept,signal){
  const images=new Map();
  for(const [key,j] of jobs){
    if(j?.origin!=='composer-image'||j.status!=='complete')continue;
    if(!images.has(j.environmentId))images.set(j.environmentId,[]);
    images.get(j.environmentId).push({key,j});
  }
  for(const [env,list] of images){
    for(let start=0;start<list.length;start+=64){
      signal?.throwIfAborted();
      const batch=list.slice(start,start+64);
      const files=await api.assets(env,batch.map(row=>row.j.promptId));
      files.forEach((group,i)=>{
        const {key,j}=batch[i];
        for(const {assetId,index} of group){
          if(j.files?.[index]?.type==='output')accept(assetId,key,index);
        }
      });
    }
  }
}

export function matchesOutputTime(job,asset){
  const modified=Date.parse(asset.modified);
  return modified>=Date.parse(job.submittedAt)&&modified<=Date.parse(job.finishedAt)+1000;
}

export async function verifiedTests(dataDir) {
  let raw;
  try { raw = await readFile(join(dataDir,'reminique-test-outputs.json'),'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return new Set(); throw error; }
  const list=JSON.parse(raw);
  if (!Array.isArray(list) || !list.every(k=>typeof k==='string' && /^[a-f0-9]{64}$/.test(k)))
    throw new Error('Invalid Reminique test revisions.');
  return new Set(list);
}

// Old receipts did not retain madeBy. Claim them only for an exact job,
// in its original environment, with the same creation time.
export function jobEvidence(jobs) {
  const known=new Map();
  const key=(env,prompt,at)=>JSON.stringify([env,prompt,at]);
  for (const job of jobs) {
    if (!job.environmentId || !job.promptId || !job.submittedAt) continue;
    const source=creationSource(job.madeBy);
    if (source) known.set(key(job.environmentId,job.promptId,job.submittedAt),source);
  }
  return info=>info.environmentId && info.promptId && info.createdAt ?
    known.get(key(info.environmentId,info.promptId,info.createdAt)) : undefined;
}

const priority={test:4,automatic:3,canvas:2,project:1};
export function evidenceSources(tests,lookup) {
  const sources=new Map();
  function tag(id,source) {
    if (Object.hasOwn(priority,source) && priority[source]>(priority[sources.get(id)]||0))
      sources.set(id,source);
  }
  function receipt(id,info) {
    tag(id,info.creationSource);
    tag(id,lookup?.(info));
  }
  function catalog({id,signature,feature,role}) {
    if (tests.size && signature && tests.has(revisionKey(id,signature))) tag(id,'test');
    tag(id,creationSource({feature}));
    if (role) tag(id,role.startsWith('canvas-')?'canvas':'project');
  }
  function basis(id,topic) {
    const source=sources.get(id);
    if (source==='test') return 'test';
    if (source==='canvas') return topic==='sound'?'automatic':'project';
    return source || 'unknown';
  }
  function combine(ids) {
    let top;
    for (const id of ids) {
      const source=sources.get(id);
      if (priority[source]>(priority[top]||0)) top=source;
    }
    if (top) for (const id of ids) tag(id,top);
  }
  return {tag,receipt,catalog,basis,combine,checkRevisions:tests.size>0};
}

// Generated settings show a workflow. Only the ordinary, unassigned
// observations can support a tentative personal pattern, never a project
// constraint or an automated job. Medium describes activity itself.
export function dayVote(topic,records) {
  const votes=new Map();
  for (const {value,basis} of records) {
    if (topic!=='medium' && (basis==='automatic'||basis==='project')) continue;
    votes.set(value,(votes.get(value)||0)+1);
  }
  for (const [value,n] of votes) if (n>records.length/2) return value;
  return null;
}
