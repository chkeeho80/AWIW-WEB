import { useContext } from './reminique-use-context.mjs';
import { rememberedDial, directionEnglish } from '../shared/voice-direction.js';
import { savedVideoFile } from './comfy-video-project-records.mjs';
import { creationRoots } from './reminique-creation-groups.mjs';
import { editShape, imageEditPath } from './reminique-edit-memory.mjs';
import { liveWork, videoProjects } from './reminique-references.mjs';
import { creationMedia } from './reminique-choice-domains.mjs';
import { expressionAllowed } from './reminique-expression.mjs';
import { paletteOf } from './reminique-palette.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { completedOutput, currentAsset, runKey, revisionKey, matchingJobs, visitImageFiles,
  matchesOutputTime, newWorkRuns, savedTimeLookup, visitResultReceipts } from './reminique-evidence.mjs';
import { projectKey, cardKey, preferenceContext } from './reminique-preference-scope.mjs';
import { requestIntent, requestWords } from './reminique-intent.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { feedbackKey, matches, directControls } from './reminique-work-controls.mjs';
import { resultTopics } from './reminique-result-feedback.mjs';
import { measurePicture } from './reminique-picture-review.mjs';
import { reviewVideo } from './reminique-video.mjs';
import { reviewMusic } from './reminique-music-review.mjs';
import { reviewReaderPreset } from './reminique-voice.mjs';

const age=90*86400000;
const applied=row=>['automatic','selected','kept'].includes(row.outcome);
const comparable=row=>row.outcome==='direct'||applied(row);
const invalid=statusCode=>Object.assign(new Error('Work result unavailable.'),{statusCode});
const orientation=d=>d?.width>0&&d.height>0?(d.width===d.height?'square':d.width>d.height?'landscape':'portrait'):null;

// Only a newly attached run can inherit a proposal. A later autosave, opening
// an old project or changing the current draft never retags an earlier take.
function* additions(surface,before,after,resolve){
  if(!liveWork(after))return;
  if(surface==='canvas'){
    for(const item of after.nodes||[]){
      const r=after.results?.[item.id],old=before?.results?.[item.id];
      if(!['video','image'].includes(item.kind)||r?.status!=='done'||r.earlier||r.fileId||
        r.kind!==item.kind||old?.status==='done'&&r.promptId===old.promptId&&r.index===old.index)continue;
      yield {work:cardKey(after,item),source:'canvas',kind:item.kind,item,draft:item,
        run:runKey(after.environmentId,r.promptId),slot:r.index};
    }
  }else if(surface==='video'){
    const prior=new Map(videoProjects(before).map(item=>[item.id,item]));
    for(const project of videoProjects(after)){
      if(!liveWork(project)||project.externalDirector||['director-external','film','ai-influencer','music-video'].includes(project.workspace))continue;
      const previous=prior.get(project.id);
      for(const scene of project.scenes||[]){
        const old=previous?.scenes?.find(s=>s.id===scene.id)?.candidates||[];
        for(const c of scene.candidates||[]){
          if(!liveWork(c)||old.some(o=>o.promptId===c.promptId&&o.status==='complete'))continue;
          // Register local direct work while the save still has a permission
          // context. A later completion notification has no user request.
          let slot=-1;
          if(c.status==='complete'){
            try{slot=resolve(c).fileIndex;}catch{continue;}
          }else if(!['pending','queued','running','generating'].includes(c.status)||old.some(o=>o.promptId===c.promptId))continue;
          yield {work:projectKey(surface,project.id),scene:scene.id,source:'composer',kind:surface,
            item:project,draft:scene.settings,run:runKey(c.environmentId||project.environmentId,c.promptId),slot};
        }
      }
    }
  }else if(['edit','image','music','voice'].includes(surface)){
    for(const {item,id,environmentId,createdAt} of newWorkRuns(surface,before,after)){
      const work=projectKey(surface,item.id);
      if(surface==='edit'){
        yield {work,source:'editor',kind:'video',item,run:runKey('edit',id),slot:0,created:Date.parse(createdAt)};
      }else{
        yield {work,source:'composer',kind:surface,item,draft:item.snapshot.draft,
          run:runKey(surface==='voice'?'voice':environmentId,id),slot:-1};
      }
    }
  }
}

// Check the actual submission as well as the saved draft. Duration uses
// the same model-specific frame rounding as the video editor.
function submitted(row,d,directions){
  if(!d)return false;
  const {field,kind,value}=row;
  if(field==='instruction'){
    if(d.lora||d.referenceSourceId)return false;
    const observed=directions.observation({model:d.modelId,prompt:d.text,instruction:d.directionWords||d.direction});
    return observed?.value===value&&observed.scene===row.scene;
  }
  if(field==='shape')return orientation(d.canvas||d)===value;
  if(field==='voice'&&d.modelId==='voxcpm2'){
    const dial=rememberedDial(value);
    return !!dial&&!d.lora&&!d.referenceSourceId&&d.direction===directionEnglish(dial);
  }
  if(field==='voice')return d.modelId==='qwen3-tts-custom-voice'&&d.voice===value;
  if(kind==='music')return (field==='bpm'?d.bpm:d.maxDuration)===value;
  if(field==='generateAudio')return d.generateAudio===value;
  return matches({surface:'video',field},value,{scenes:[{settings:d}]});
}

// Run snapshots are the durable queue. A save, a completed job and Library
// indexing may arrive in any order, including while a pass is running.
export function automaticReviews(scan){
  let busy,timer,active,controller,again=false,failures=0;
  const delays=[3000,15000,60000];
  // Schedule in the service context, never with a save request's grants.
  const run=AsyncLocalStorage.bind(()=>{
    timer=null;
    controller=new AbortController();
    const {signal}=controller;
    active=scan(signal,busy).catch(()=>'retry').then(state=>{
      active=controller=null;
      if(again)wake();
      else if(!signal.aborted&&state==='busy')schedule(10000);
      else if(!signal.aborted&&state==='retry'&&failures<delays.length)schedule(delays[failures++]);
    });
  });
  function schedule(delay){
    clearTimeout(timer);
    timer=setTimeout(run,delay);
    timer.unref?.();
  }
  function wake(){
    if(!busy)return;
    failures=0;
    again=!!active;
    if(!active)schedule(1200);
  }
  function cancel(){
    clearTimeout(timer);
    again=false;
    controller?.abort();
  }
  return {start(check){busy=check;wake();},wake,cancel,async stop(){busy=null;cancel();await active;}};
}

export function createWorkResults({open,settings,now,results,resultAsset,workMedia,directions}){
  const offers=new Map();
  const automatic=automaticReviews(scan);
  const usable=(r,blocked)=>resultTopics[r.kind]?.[r.field]&&results.permitted(r.kind,r.field,blocked);
  function capture(surface,before,after,resolve){
    if(!workMedia)return;
    const added=[...additions(surface,before,after,resolve)];
    if(!added.length)return;
    const {scope,blocked}=settings();
    if(!scope)return;
    const db=open(),time=now();
    // The owner already pins this work, scene/card and permission epoch.
    // Genre describes the original suggestion, not the identity of the job.
    const outcomes=db.prepare('SELECT * FROM memory_edit_outcomes WHERE asset=? AND kind=? AND at>? AND at<=?');
    const insert=db.prepare(`INSERT OR IGNORE INTO memory_result_runs
      (run,slot,owner,field,scope,source,at,kind,scene,proposed,outcome,accepted,conditions) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    let changes=0;
    const queued=db.prepare("SELECT 1 FROM memory_result_runs WHERE run=? AND scope=? AND outcome='direct'");
    for(const {work,kind,source,scene,item,draft,run,slot,created} of added){
      if(!run||!Number.isSafeInteger(slot)||slot<(source==='composer'?-1:0))continue;
      const text=String(kind==='music'?draft?.style||'':draft?.prompt||'');
      if(text.length>4000||requestIntent(requestWords(text))!=='standard')continue;
      const conditions=useContext(kind,text,blocked);
      const owner=feedbackKey(work,scene,scope);
      if(queued.get(run,scope))continue;
      const prior=outcomes.all(owner,kind,time-age,time);
      // Never reinterpret a declined, altered or invalid recommendation as
      // independent evidence. Direct outputs stay outside recommendation UI.
      if(!prior.length&&source==='composer'&&draft&&isWorkspaceRequest()){
        const context=preferenceContext(kind,text);
        if(!context)continue;
        const values=directControls(surface,item,scene);
        if(kind==='voice'){
          if(draft.voiceOffer||item.snapshot.reference||draft.lora||draft.referenceSourceId)continue;
          if(draft.directionAuthored&&item.snapshot.mode==='tts'&&draft.way==='reader'){
            const spoken=directions.observation({model:draft.model,prompt:draft.text,instruction:draft.direction?.trim()});
            if(spoken)values.push(spoken);
          }
        }
        for(const r of values){
          if(!results.permitted(kind,r.field,blocked))continue;
          changes+=insert.run(run,slot,owner+':direct',r.field,scope,source,time,kind,r.scene||context,JSON.stringify(r.value),'direct',time,conditions).changes;
        }
      }
      if(kind==='video'&&slot<0)continue;
      for(const r of prior){
        if(!applied(r)||!usable(r,blocked)||source==='editor'&&!(created>=r.at&&created<=time))continue;
        if(matches({surface,canvas:surface==='canvas',scene,field:r.field},JSON.parse(r.proposed),item))
          changes+=insert.run(run,slot,owner,r.field,scope,source,time,r.kind,r.scene,r.proposed,r.outcome,r.at,conditions).changes;
      }
    }
    if(changes)automatic.wake();
  }

  // Join durable facts at read time. No copied verdict to go stale after
  // a replacement, exclusion, correction to the draft or change of final.
  function imageExperience(memory,id,trail=imageEditPath(memory,id)){
    if(!trail)return;
    const {scope,blocked}=settings();
    if(!scope)return;
    const {root,route,final,confirmedAt}=trail;
    const result=results.observations(open(),root,blocked,now()).find(r=>r.kind==='image'&&r.field==='shape'&&
      !r.parent&&(!r.owner||r.scope===scope)&&comparable(r)&&usable(r,blocked));
    if(!result)return;
    const {source,proposed,at,actual,delivery,checked}=result;
    const basis=result.outcome==='direct'?{direct:true,requested:JSON.parse(proposed),submitted:at}:
      {proposed:JSON.parse(proposed),accepted:at};
    const original={id:root,source:source??'home',...basis,actual:JSON.parse(actual),delivery,checked};
    const edits=route.slice(1).map(key=>({id:key,...memory.tree.changes.get(key)}));
    const shape=edits.length&&editShape(memory.tree,route,original.actual);
    return {original,edits,final,confirmedAt,...(shape?{shape}:{})};
  }
  function selectedEdit(memory,id,scene,conditions){
    const trail=imageEditPath(memory,id);
    if(!trail)return false;
    const {root}=trail;
    const row=open().prepare(`SELECT r.scene,r.conditions,r.scope,r.outcome FROM memory_result_links l
      JOIN memory_result_runs r USING(run,slot,owner,field)
      WHERE l.asset=? AND l.field='shape' AND r.kind='image'`).get(root);
    if(!row)return;
    if(row.scope!==settings().scope||row.scene!==scene||conditions==='!'||(row.conditions||'{}')!==conditions)return false;
    if(row.outcome!=='direct')return;
    const view=imageExperience(memory,id,trail);
    if(!view?.original.direct||view.original.delivery!=='match')return false;
    return view;
  }

  function available(row){
    const db=open();
    if(!row.stamp||results.revision(row.asset)!==row.stamp||
        row.parent&&results.revision(row.parent)!==row.parentStamp)return false;
    if(db.prepare('SELECT 1 FROM excluded WHERE asset IN (?,?)').get(row.asset,row.parent))return false;
    const link=db.prepare('SELECT owner,run,parent,slot FROM memory_result_links WHERE asset=? AND field=?');
    const saved=db.prepare('SELECT stamp FROM memory_result_feedback WHERE asset=? AND field=?');
    const home=db.prepare(`SELECT o.proposed,o.outcome,o.at FROM memory_edit_outcomes o
      JOIN memory_result_feedback f USING(asset,field)
      WHERE o.asset=? AND o.field='shape' AND f.stamp=? AND f.delivery='match'`);
    const valid=db.prepare(`SELECT proposed,outcome,accepted AS at FROM memory_result_runs
      WHERE run=? AND slot=? AND owner=? AND field=? AND scope=?`);
    return row.fields.every(r=>{
      const o=r.home?home.get(row.parent,row.parentStamp):valid.get(r.run,r.slot,r.owner,r.field,row.scope);
      if(!o||o.proposed!==r.proposed||!comparable(o)||o.at!==r.at||o.at<=now()-age)return false;
      const prior=saved.get(row.asset,r.field),l=link.get(row.asset,r.field);
      return !prior||prior.stamp===row.stamp&&l?.owner===r.owner&&l.run===r.run&&l.slot===(r.slot??null)&&l.parent===row.parent;
    });
  }

  // Both paths require the same job, submitted settings and Library version.
  // Only a person reviewing a work asks for derivatives or receives tickets.
  async function discover({busy,signal,readEdits}={}){
    const direct=!!busy;
    const {scope,blocked}=settings(direct),time=now(),db=open();
    if(!scope||!workMedia)return {rows:[]};
    const runs=new Map();
    for(const r of db.prepare(`SELECT run,slot,owner,source,conditions,at AS attached,kind,scene,field,proposed,outcome,accepted AS at
      FROM memory_result_runs WHERE scope=? AND accepted>? AND accepted<=at AND at<=? ORDER BY at DESC`)
      .iterate(scope,time-age,time)){
      if(!(direct?comparable(r):applied(r))||!usable(r,blocked))continue;
      if(!runs.has(r.run))runs.set(r.run,[]);
      runs.get(r.run).push({...r,value:JSON.parse(r.proposed)});
    }
    if(!runs.size&&(direct||!db.prepare(`SELECT 1 FROM memory_edit_outcomes JOIN memory_result_feedback USING(asset,field)
      WHERE field='shape' AND delivery='match' AND at>? LIMIT 1`).get(time-age)))return {rows:[]};
    if(direct&&await busy())return {deferred:true};
    signal?.throwIfAborted();
    const api=workMedia(),tests=await api.tests();
    signal?.throwIfAborted();
    const jobs=matchingJobs(api,runs,j=>runKey(j.environmentId,j.promptId));
    const found=new Map(),outputs=new Map(),derivatives=[];
    function attach(asset,key,index,created,d,source){
      if(!Number.isSafeInteger(index)||index<0||!runs.has(key))return;
      const fields=runs.get(key).filter(r=>(r.slot===-1||r.slot===index)&&(r.outcome==='direct'?created>time-age:r.at<=created)&&
        created<=r.attached&&r.source===source&&submitted(r,d,directions));
      if(!fields.length||new Set(fields.map(f=>f.owner)).size!==1)return;
      const old=found.get(asset);
      if(old&&(old.key!==key||old.index!==index)||found.has(asset)&&!old){found.set(asset,null);return;}
      const {kind,attached}=fields[0];
      // A cue appended by the composer is not fresh evidence for that cue.
      const promptedPalette=/\b(?:warm|cool) color palette\b/i.test(d.prompt||'');
      found.set(asset,{asset,fields,scope,kind,source,at:attached,key,index,parent:'',promptedPalette,
        plan:{width:d.width,height:d.height,frames:d.frames,fps:d.fps,generateAudio:d.generateAudio,
          model:kind==='voice'?d.modelId:d.recipeId,voice:kind==='voice'&&d.modelId==='voxcpm2'?fields[0].value:d.voice}});
      const ref=key+':'+index;
      outputs.set(ref,outputs.has(ref)&&outputs.get(ref)!==asset?null:asset);
    }
    function jobOutput(asset,key,index,receipt){
      const j=jobs.get(key);
      if(!j||!completedOutput(j,runs.get(key)[0].kind,index,asset))return;
      if(runs.get(key).some(r=>r.kind==='video'&&r.slot===-1)){
        try{if(savedVideoFile(j).fileIndex!==index)return;}catch{return;}
      }
      const created=Date.parse(j.submittedAt);
      if(receipt&&receipt.createdAt&&Date.parse(receipt.createdAt)!==created)return;
      const sent=j.settings;
      if(receipt&&!receipt.settings)return;
      if(receipt&&runs.get(key).some(r=>submitted(r,sent,directions)!==submitted(r,receipt.settings,directions)))return;
      attach(asset,key,index,created,sent,j.madeBy.feature);
    }
    await visitImageFiles(api,jobs,jobOutput,signal);
    signal?.throwIfAborted();
    if(scope!==settings(direct).scope)throw invalid(409);
    const savedAt=savedTimeLookup(db);
    const denied=visitResultReceipts(api,(type,asset,info)=>{
      const voice=type==='sound'&&info.kind==='voice',edit=type==='video'&&info.kind==='video-edit';
      const key=voice?runKey('voice',info.runId):edit?runKey('edit',info.jobId):runKey(info.environmentId,info.promptId);
      const derived=type==='image'||edit||type==='film'||type==='musicVideo';
      if((direct||!derived)&&!runs.has(key))return;
      const at=savedAt(asset,info);
      if(!(at>time-age&&at<=time))return;
      if(!direct&&derived)derivatives.push({type,asset,info,at});
      if(!runs.has(key))return;
      if(voice&&!info.referenceSource)attach(asset,key,0,Date.parse(info.createdAt),info.settings,'composer');
      else if(edit)attach(asset,key,0,runs.get(key)[0].attached,info.settings,'editor');
      else if(!derived)jobOutput(asset,key,info.fileIndex,info);
    });

    function pin(row){
      if(!row||denied.has(row.asset))return false;
      const asset=resultAsset(row.asset);
      if(!currentAsset(row.asset,asset)||asset.mediaType!==creationMedia[row.kind]||tests.has(revisionKey(row.asset,asset.signature)))return false;
      if(row.kind==='image'&&!row.parent&&!matchesOutputTime(jobs.get(row.key),asset))return false;
      row.stamp=results.revision(row.asset);
      row.title=String(asset.title||'').slice(0,120);
      return available(row);
    }
    const checked=db.prepare('SELECT 1 FROM memory_result_feedback WHERE asset=? AND field=?');
    for(const [id,row] of found){
      if(direct&&row)row.fields=row.fields.filter(r=>!checked.get(id,r.field));
      if(!row?.fields.length||!pin(row))found.delete(id);
    }
    if(direct)return {rows:found.values()};

    // A cut in a mix is evidence of use, never evidence of its duration,
    // soundtrack or popularity. Transfer only a single source's framing.
    const original=db.prepare(`SELECT o.*,f.stamp FROM memory_edit_outcomes o JOIN memory_result_feedback f USING(asset,field)
      WHERE o.asset=? AND o.field='shape' AND f.delivery='match' AND o.at>?`);
    function homeParent(id){
      if(!id||denied.has(id))return;
      const r=original.get(id,time-age);
      if(!r||!usable(r,blocked)||results.revision(id)!==r.stamp)return;
      const field={...r,run:runKey('home',id),owner:id,home:true,value:JSON.parse(r.proposed)};
      return {asset:id,scope,kind:r.kind,at:r.at,fields:[field],plan:{},stamp:r.stamp};
    }
    // Use the anchored saves only to narrow the gallery's verification.
    // A date, an apparent parent or a filename alone proves no relation.
    const images=new Map(derivatives.filter(d=>d.type==='image').map(d=>[d.asset,d]));
    const editLinks=new Map();
    for(const [id,{info,at}] of images){
      const source=info.sourceAssetId;
      if(source&&!denied.has(id)&&!(images.get(source)?.at>at))editLinks.set(id,source);
    }
    const candidates=creationRoots(editLinks),families=new Map();
    for(const [id,source] of editLinks){
      const root=candidates.get(id);
      const parent=found.get(root)||homeParent(root);
      if(parent?.kind!=='image'||parent.at>images.get(id).at){editLinks.delete(id);continue;}
      if(!families.has(root))families.set(root,new Map());
      families.get(root).set(id,source);
    }
    const memory=editLinks.size?await readEdits?.(tests,editLinks):undefined;
    signal?.throwIfAborted();
    if(editLinks.size){
      const current=settings();
      if(scope!==current.scope)throw invalid(409);
      for(const [id,row] of found){
        if(!row.fields.every(r=>usable(r,current.blocked))||!available(row))found.delete(id);
      }
    }
    for(const {type,asset,info,at} of derivatives){
      if(type==='image'&&!memory?.tree.roots.has(asset))continue;
      if(denied.has(asset)||db.prepare('SELECT 1 FROM excluded WHERE asset=?').get(asset))continue;
      const target=resultAsset(asset);
      if(!currentAsset(asset,target)||tests.has(revisionKey(asset,target.signature)))continue;
      const film=type==='film'||type==='musicVideo';
      if(film&&!Array.isArray(info.clips))continue;
      const parents=film?info.clips.map(c=>{
        const s=c?.source;
        return s?.kind==='job'?outputs.get(runKey(s.environmentId||info.environmentId,s.promptId)+':'+s.fileIndex):
          s?.kind==='asset'?s.assetId:null;
      }):[type==='image'?memory?.tree.roots.get(asset):info.source?.assetId];
      for(const id of parents){
        const parent=found.get(id)||homeParent(id);
        if(!parent||parent.parent||parent.at>at||id===asset)continue;
        if(film&&parent.kind==='video'){
          parent.film=true;
        }
        if(parents.length!==1||found.has(asset))continue;
        const fields=parent.fields.filter(r=>r.field==='shape');
        if(!fields.length)continue;
        const row={...parent,asset,at,plan:{},source:film?'film':'editor',fields,parent:id,parentStamp:parent.stamp,film:false};
        if(pin(row))found.set(asset,row);
      }
    }
    return {rows:[...found.values()],time,scope,memory,families};
  }

  async function list(signal,readEdits){
    const {rows,scope,time,memory,families}=await discover({signal,readEdits});
    const items=[];
    for(const [key,row] of offers)if(row.until<=time||row.scope!==scope)offers.delete(key);
    for(const row of rows.sort((a,b)=>b.at-a.at).slice(0,32)){
      const ticket=randomUUID();
      while(offers.size>=96)offers.delete(offers.keys().next().value);
      const {kind,source,title,at,film,asset}=row;
      const trail=kind==='image'?imageEditPath(memory,asset):undefined;
      offers.set(ticket,{...row,editLinks:trail&&families.get(trail.root),pathStamp:trail?.stamp,until:time+15*60000});
      const item={ticket,kind,source,title,at,film:!!film};
      if(trail)item.edit={depth:trail.path.length-1,onFinalPath:!!trail.final,final:trail.final===asset};
      items.push(item);
    }
    return {items};
  }

  async function scan(signal,busy){
    if(!workMedia)return;
    const db=open(),time=now();
    results.uses.prunePending(db,time);
    if(!db.prepare('SELECT 1 FROM memory_result_runs WHERE accepted>? LIMIT 1').get(time-age))return;
    const {rows,deferred}=await discover({busy,signal});
    if(deferred)return 'busy';
    let failed=false;
    for(const row of rows){
      signal.throwIfAborted();
      if(await busy())return 'busy';
      try{await inspect(row,signal);}
      catch{failed=true;} // A locked file must not strand its siblings.
    }
    if(failed)return 'retry';
  }

  async function inspect(row,signal=new AbortController().signal,readEdits){
    if(!row)throw invalid(409);
    function verify(){
      signal.throwIfAborted();
      const {scope,blocked}=settings(!row.until);
      if(row.until&&row.until<=now()||scope!==row.scope||!row.fields.every(r=>usable(r,blocked))||!available(row))throw invalid(409);
      return blocked;
    }
    const initial=verify();
    const {asset,kind,fields,plan,stamp,scope,parent}=row,api=workMedia();
    const request=Object.fromEntries(fields.map(r=>[r.field,r.value]));
    const colors=blocked=>!parent&&!row.promptedPalette&&row.source!=='editor'&&expressionAllowed(kind,'palette',blocked);
    let review;
    if(kind==='image'){
      const {buffer}=await api.image(asset);
      signal.throwIfAborted();
      review=await measurePicture(buffer,{shape:request.shape,prompt:''});
    }else if(kind==='video'){
      review=await reviewVideo(api.video,asset,request,plan,signal,colors(initial));
      if(parent||row.source==='editor'){
        // A derivative has no generation frame grid. Compare the original
        // proposal directly with the measured, rotation-aware orientation.
        const direction=review.checks.find(c=>c.topic==='direction');
        direction.target=request.shape;
        direction.state=direction.actual==null?'uncertain':direction.actual===request.shape?'match':'different';
        delete review.frames;
        delete review.fps;
      }
    }else if(kind==='music'){
      review=await reviewMusic(api.audio,asset,{...request,model:plan.model},signal);
    }else{
      // No transcript is retained. Only the preset and signal can be checked.
      review=await reviewReaderPreset(api.audio,asset,request.voice??request.instruction,plan.voice);
    }
    if(review.unavailable)throw invalid(409);
    const memory=row.pathStamp?await readEdits(await api.tests(),row.editLinks):undefined;
    const trail=imageEditPath(memory,asset);
    if(row.parent&&kind==='image'&&(!trail||trail.root!==parent||trail.stamp!==row.pathStamp))throw invalid(409);
    const blocked=verify();
    const topics=new Set(fields.map(r=>resultTopics[kind][r.field]));
    if(kind==='voice')topics.add('voiceSignal');
    review.checks=review.checks.filter(c=>topics.has(c.topic));
    const response={workResult:true,result:{assetId:asset},review,model:plan.model,voice:plan.voice};
    if(trail&&parent)response.experience=imageExperience(memory,asset,trail);
    // A multi-step edit is part of the original experience. Its orientation
    // can be inspected, but it cannot earn another generation vote or rating.
    if(trail?.path.length>2)return response;
    const db=open();
    db.exec('BEGIN IMMEDIATE');
    try{
      let changed=false,matched=false;
      for(const r of fields){
        const previous=db.prepare('SELECT delivery FROM memory_result_feedback WHERE asset=? AND field=?').get(asset,r.field);
        let match=previous?.delivery==='match';
        if(!previous){
          match=results.store(db,asset,r,review,stamp);
          if(!db.prepare('SELECT 1 FROM memory_result_feedback WHERE asset=? AND field=?').get(asset,r.field))continue;
          db.prepare('INSERT INTO memory_result_links(asset,field,owner,run,parent,slot) VALUES(?,?,?,?,?,?)')
            .run(asset,r.field,r.owner,r.run,parent,r.slot??null);
          changed=true;
        }
        if(!match)continue;
        results.bind(db,{...r,asset,stamp,scope,at:row.at,parent,parentStamp:row.parentStamp},review,blocked);
        if(row.film&&db.prepare("UPDATE memory_result_feedback SET reused=1,film=1 WHERE asset=? AND field=? AND delivery='match' AND film=0")
          .run(asset,r.field).changes)changed=true;
        matched=true;
      }
      const value=paletteOf(review);
      if(matched&&value&&colors(initial)&&colors(blocked)){
        const {scene,owner}=fields[0];
        changed=!!results.uses.bind(db,{asset,field:'palette',kind,scene,value,at:row.at,scope,stamp,owner})||changed;
      }
      // Consume only after every field and palette had a chance to match.
      // A failed transaction leaves the early actions for the next attempt.
      db.prepare('DELETE FROM memory_use_pending WHERE asset=?').run(asset);
      if(changed)db.exec('UPDATE memory_model_control SET revision=revision+1');
      db.exec('COMMIT');
      if(row.until&&matched)review.resultTicket=results.issue(asset,scope,parent,row.parentStamp);
    }catch(error){db.exec('ROLLBACK');throw error;}
    if(trail&&!parent)response.experience=imageExperience(memory,asset,trail);
    return response;
  }
  function request(body,signal,readEdits){
    if(body.action==='works'&&Object.keys(body).length===1)return list(signal,readEdits);
    if(body.action==='inspect'&&typeof body.ticket==='string'&&Object.keys(body).length===2)return inspect(offers.get(body.ticket),signal,readEdits);
    throw invalid(400);
  }
  return {capture,request,imageExperience,selectedEdit,automatic,clear(){offers.clear();automatic.cancel();}};
}
