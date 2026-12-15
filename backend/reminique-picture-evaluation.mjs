import { randomUUID } from 'node:crypto';
import { receiptKey } from './reminique-creation.mjs';
import { completedOutput, revisionKey, verifiedTests } from './reminique-evidence.mjs';
import { skipsMemory } from './reminique-intent.mjs';
import { checkPictureScene, measurePicture, imageDigest } from './reminique-picture-review.mjs';
import { diagnosePicture, readPictureLessons, repairPicturePrompt } from './reminique-picture-lessons.mjs';

const hour=3600000;
const unavailable={status:'unavailable'}, busy={status:'busy'};
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const normalized=text=>text.trim().replace(/\s+/gu,' ');
const spec=(s,prompt=s.prompt)=>receiptKey([s.recipeId,s.modelName,s.width,s.height,
  s.loras?.map(l=>[l.name,l.strengthModel,l.strengthClip]),prompt.trim()]);
const jobReceipt=(job,ticket)=>receiptKey([ticket,job.id,job.submittedAt,spec(job.settings),job.settings.generation?.seed]);
const stoppedRain=/(?:비(?:가)?\s*(?:갠|그친|멎은)|\b(?:post[- ]rain|after (?:the )?rain)\b)/iu;

// Only measurements and categorical observations leave this function.
// A model failure is never a contradiction or a vote on personal taste.
export async function evaluatePicture({buffer,settings,target,edited,assets,runtime,signal,validate}) {
  const {width,height}=settings;
  const shape=width===height?'square':width>height?'landscape':'portrait';
  const measured=await measurePicture(buffer,{shape,prompt:target});
  const report={edited,width:measured.width,height:measured.height,requestedWidth:width,requestedHeight:height,
    size:measured.width===width&&measured.height===height?'match':'different',
    checks:measured.checks.map(({topic,state})=>({topic,state})),scene:'unavailable'};
  await validate();
  if(target.length<=240) {
    try {report.similarity=await assets.compare(buffer,target,signal);}
    catch {signal.throwIfAborted();}
    await validate();
  }
  try {
    const result=await checkPictureScene(runtime,buffer,target,signal,validate);
    report.scene=result.status;
    for(const check of result.checks||[]){
      // A wet surface is not proof of an earlier event.
      report.checks.push(check.topic==='weather'&&stoppedRain.test(target)?
        {topic:'weather',state:'uncertain'}:check);
    }
  } catch(error) {
    signal.throwIfAborted();
    if(error.code==='ai-output-truncated')report.scene='truncated';
  }
  await validate();
  return report;
}

// Only the final preflight can issue a short-lived review. Original text
// stays in RAM until review, cancellation or expiry. Never persist the grant,
// prompt, generated caption or native answer in the memory database.
export function createPictureEvaluations({db,dataDir,scope,gallery,jobAssets,comfy,assets,host,excluded,now=Date.now}) {
  const pending=new Map();
  let active,closed=false;
  db.exec(`CREATE TABLE IF NOT EXISTS memory_picture_reviews(
    run TEXT PRIMARY KEY,asset TEXT NOT NULL,revision TEXT NOT NULL,scope TEXT NOT NULL,
    receipt TEXT NOT NULL,at INTEGER NOT NULL,report TEXT NOT NULL) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_picture_scope ON memory_picture_reviews(scope,at DESC);`);
  const prune=db.prepare('DELETE FROM memory_picture_reviews WHERE at<=?');
  prune.run(now()-90*24*hour);
  const drop=id=>{clearTimeout(pending.get(id)?.timer);pending.delete(id);};
  function issue({settings,environment,lesson},text,review,pair) {
    if(!settings||!environment||!review||typeof review.edited!=='boolean'||
        typeof review.prompt!=='string'||!review.prompt.trim()||review.prompt.length>4000||
        Object.keys(review).some(k=>!['prompt','edited','original'].includes(k))||skipsMemory(review.prompt)||skipsMemory(text))return;
    const initial=scope();
    if(!initial||closed)return;
    let restored=[];
    if(review.original!==undefined){
      if(review.edited||typeof review.original!=='string'||!review.original.trim()||review.original.length>4000)return;
      const fix=repairPicturePrompt(text,review.original,lesson?.topics||[]);
      if(fix.prompt!==review.prompt)return;
      restored=fix.restored;
    }
    if(pending.size>=32)drop(pending.keys().next().value);
    const ticket=randomUUID();
    const timer=setTimeout(()=>drop(ticket),2*hour);
    timer.unref();
    const identity=({id,fileRevision})=>({id,fileRevision});
    pending.set(ticket,{at:now(),timer,scope:initial,env:environment.environmentId,restored,
      pair:pair&&{base:identity(pair.base),lora:identity(pair.lora)},
      spec:spec(settings,review.prompt),edited:review.edited,
      target:normalized(review.edited?review.prompt:text)});
    return ticket;
  }
  function forget(asset) {
    if(active?.asset===asset)active.controller.abort();
    for(const [ticket,p] of pending)if(p.asset===asset)drop(ticket);
    db.prepare('DELETE FROM memory_picture_reviews WHERE asset=?').run(asset);
  }
  function close(){
    closed=true;
    active?.controller.abort();
    for(const key of pending.keys())drop(key);
  }
  function readJob(environmentId,promptId,index) {
    const rows=comfy.activityJobs().filter(j=>j.environmentId===environmentId&&j.promptId===promptId);
    const job=rows[0];
    if(rows.length!==1||job.madeBy?.feature!=='composer'||!job.settings?.prompt||
        job.files?.[index]?.type!=='output'||job.files.filter(f=>f?.type==='output'&&f.role!=='download').length!==1)return;
    return job;
  }
  async function request(body,signal) {
    const {ticket,environmentId,promptId,index}=body||{};
    if(!validId(environmentId)||!validId(promptId)||!validId(ticket)||!Number.isSafeInteger(index)||index<0||
        Object.keys(body).length!==4)throw Object.assign(new Error('Choose one approved image.'),{statusCode:400});
    const initial=scope();
    if(!initial||closed)return unavailable;
    const run=receiptKey([environmentId,promptId,index]);
    const saved=db.prepare('SELECT * FROM memory_picture_reviews WHERE run=?').get(run);
    const p=pending.get(ticket);
    if(saved ? saved.scope!==initial||saved.at<=now()-90*24*hour :
      !p||p.env!==environmentId||p.scope!==initial||p.run&&p.run!==run)return unavailable;
    if(!saved&&active)return busy;
    const job=readJob(environmentId,promptId,index);
    if(!job)return unavailable;
    const receipt=jobReceipt(job,ticket);
    if(saved&&saved.receipt!==receipt)return unavailable;
    if(!saved){
      const at=Date.parse(job.submittedAt);
      if(!(at>=p.at&&at<=p.at+2*hour)||spec(job.settings)!==p.spec)return unavailable;
      p.run=run;
    }
    const resolve=async()=>{
      const [links]=await jobAssets(environmentId,[promptId]);
      const output=links?.filter(r=>r.index===index);
      return output?.length===1?output[0].assetId:null;
    };
    const asset=await resolve();
    if(!asset)return busy; // Gallery import may finish after the job.
    if(!completedOutput(job,'image',index,asset)||excluded.has(asset))return unavailable;
    function stamp(){
      const item=gallery.getDeletionAsset(asset);
      return item.availability==='available'&&item.signature?revisionKey(asset,item.signature):null;
    }
    const tests=await verifiedTests(dataDir),revision=stamp();
    if(!revision||tests.has(revision)||closed||scope()!==initial||excluded.has(asset))return unavailable;
    if(saved){
      if(saved.asset!==asset||saved.revision!==revision)return unavailable;
      const report=JSON.parse(saved.report);
      delete report.learning;
      return {status:'ready',report};
    }
    if(p.asset&&(p.asset!==asset||p.revision!==revision))return unavailable;
    p.asset=asset;p.revision=revision;
    if(active||await host?.busy?.()||active)return busy;
    if(pending.get(ticket)!==p||p.run!==run)return unavailable;
    const controller=new AbortController();
    const bound=AbortSignal.any([controller.signal,AbortSignal.timeout(180000),...(signal?[signal]:[])]);
    active={asset,controller};
    const validate=async()=>{
      bound.throwIfAborted();
      if(closed||pending.get(ticket)!==p||initial!==scope()||excluded.has(asset)||stamp()!==revision)
        throw Error('Review expired');
    };
    const original=()=>gallery.readImageForEdit(asset,{original:true});
    try {
      await validate();
      const {buffer}=await original();
      await validate();
      const report=await evaluatePicture({buffer,settings:job.settings,target:p.target,edited:p.edited,
        assets,runtime:host?.runtime,signal:bound,validate});
      const latest=readJob(environmentId,promptId,index);
      if(!latest||!completedOutput(latest,'image',index,asset)||jobReceipt(latest,ticket)!==receipt||
          await resolve()!==asset||
          imageDigest((await original()).buffer)!==imageDigest(buffer)||(await verifiedTests(dataDir)).has(revision))return unavailable;
      await validate();
      const {diagnosis,learning}=diagnosePicture(report,p.target,job.settings,p.pair,p.restored);
      report.diagnosis=diagnosis;
      prune.run(now()-90*24*hour);
      db.prepare('INSERT INTO memory_picture_reviews VALUES(?,?,?,?,?,?,?)').run(
        run,asset,revision,initial,receipt,now(),JSON.stringify({...report,learning}));
      drop(ticket);
      return {status:'ready',report};
    } catch {
      return controller.signal.aborted&&!closed&&!excluded.has(asset)?busy:unavailable;
    } finally {active=null;}
  }
  const lessons=(text,tests)=>readPictureLessons({db,gallery,excluded,scope:scope(),tests,now:now()},text);
  return {issue,request,lessons,forget,close,yieldWork:()=>active?.controller.abort()};
}
