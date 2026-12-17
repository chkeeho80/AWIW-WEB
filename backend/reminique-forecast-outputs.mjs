import { keyOf, receiptKey } from './reminique-creation.mjs';
import { completedOutput, revisionKey, matchingJobs, visitImageFiles, matchesOutputTime } from './reminique-evidence.mjs';
import { observeSituation } from './reminique-situation.mjs';

const media={image:'image',music:'audio',voice:'audio',edit:'video',motion:'video'};

// Validate the setting against the submitted job, not the current draft.
// This is a check of provenance, not a judgement of the content.
function submitted(kind,scope,d){
  if(!d)return;
  if(kind==='edit')return d.subtitles?.enabled&&d.subtitles.fontSize;
  if(kind==='motion')return d.seconds;
  const draft=kind==='voice'?{...d,model:d.modelId,speaker:d.voice??d.speaker,instruct:d.instruction??d.instruct,way:'reader'}:d;
  const p=observeSituation(scope.owner,kind,{snapshot:{draft,mode:'tts'}},null,null,kind);
  if(p?.series===scope.series)return p.letters??p.bpm??p.steps;
}

export async function verifiedForecastOutputs(db,history,source,runKey,hash,signal){
  const api=history.forecastMedia(),tests=await api.tests();
  const jobs=matchingJobs(api,source,j=>runKey(j.origin==='composer-image'?'image':'music',j.environmentId,j.promptId));
  const now=Date.now(),found=new Map(),slots=new Map(),denied=new Set(),outputs=new Map();
  const saved=db.prepare("SELECT at FROM memory_events WHERE action='saved' AND asset=? AND anchor=?");
  const hidden=db.prepare('SELECT 1 FROM excluded WHERE asset=? UNION ALL SELECT 1 FROM memory_omitted WHERE asset=?');
  const uncertain=db.prepare("SELECT 1 FROM memory_result_feedback WHERE asset=? AND field='bpm' AND delivery<>'match'");
  function attach(key,asset,index,created,settings,receipt){
    const runs=source.get(key);
    if(!runs||!asset||!Number.isSafeInteger(index)||index<0)return;
    const {kind,owner}=runs[0].scope;
    if(runs.some(r=>r.scope.owner!==owner))return;
    const at=receipt?Date.parse(saved.get(asset,receiptKey(receipt))?.at):created;
    if(!(at<=now)||kind==='edit'&&keyOf(kind,receipt.workId)!==owner)return;
    const value=submitted(kind,runs[0].scope,settings);
    if(!value||kind==='music'&&receipt.settings?.bpm!==value)return;
    const matched=runs.filter(r=>r.scope.at<at&&r.value===hash(owner,value)&&
      (kind==='edit'||r.scope.at<created&&created<=r.at));
    if(!matched.length)return;
    const slot=key+':'+index;
    if(slots.has(slot)&&slots.get(slot)!==asset){denied.add(slots.get(slot));denied.add(asset);}
    if(found.has(asset)&&found.get(asset).slot!==slot)denied.add(asset);
    slots.set(slot,asset);
    found.set(asset,{kind,slot,key,at,matched});
  }
  function completed(key,asset,index,receipt){
    const j=jobs.get(key);
    if(j?.madeBy?.feature!=='composer'||!completedOutput(j,source.get(key)[0].scope.kind,index,asset)||
      j.files[index].type!=='output')return;
    const created=Date.parse(j.submittedAt);
    if(receipt&&Date.parse(receipt.createdAt)!==created)return;
    attach(key,asset,index,created,j.settings,receipt);
  }
  await visitImageFiles(api,jobs,(asset,key,index)=>completed(key,asset,index),signal);
  signal?.throwIfAborted();
  api.receipts((type,asset,info)=>{
    if(['automatic','test'].includes(info.creationSource)){denied.add(asset);return;}
    if(type==='sound'&&info.kind==='voice'){
      if(!info.referenceSource)attach(runKey('voice',null,info.runId),asset,0,Date.parse(info.createdAt),info.settings,info);
    }else if(type==='sound'){
      completed(runKey('music',info.environmentId,info.promptId),asset,info.fileIndex,info);
    }else if(type==='video'&&info.kind==='video-edit'){
      attach(runKey('edit',null,info.jobId),asset,0,null,info.settings,info);
    }else if(type==='video'&&info.kind==='motion'&&info.runId){
      attach(runKey('motion',null,info.runId),asset,0,Date.parse(info.createdAt),info,info);
    }
  },{catalog:({id,feature})=>{if(['test','internal'].includes(feature))denied.add(id);}});
  for(const [asset,{kind,matched,key,at}] of found){
    if(denied.has(asset)||hidden.get(asset,asset)||kind==='music'&&uncertain.get(asset))continue;
    const row=history.forecastAsset(asset);
    if(row?.id!==asset||row.availability!=='available'||!row.signature||row.mediaType!==media[kind])continue;
    if(kind==='image'&&!matchesOutputTime(jobs.get(key),row))continue;
    const stamp=revisionKey(asset,row.signature);
    if(tests.has(stamp))continue;
    for(const r of matched){
      if(!outputs.has(r.target))outputs.set(r.target,[]);
      outputs.get(r.target).push({asset,stamp,at:Math.max(r.at,at),value:r.value});
    }
  }
  return outputs;
}
