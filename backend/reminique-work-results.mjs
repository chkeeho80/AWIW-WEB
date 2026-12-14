import { expressionAllowed } from './reminique-expression.mjs';
import { paletteOf } from './reminique-palette.mjs';
import { randomUUID } from 'node:crypto';
import { revisionKey } from './reminique-evidence.mjs';
import { receiptKey } from './reminique-creation.mjs';
import { projectKey, cardKey, preferenceContext } from './reminique-preference-scope.mjs';
import { requestIntent, requestWords } from './reminique-intent.mjs';
import { feedbackKey, matches } from './reminique-work-controls.mjs';
import { resultTopics } from './reminique-result-feedback.mjs';
import { measurePicture } from './reminique-picture-review.mjs';
import { reviewVideo } from './reminique-video.mjs';
import { reviewMusic } from './reminique-music-review.mjs';
import { reviewReaderPreset } from './reminique-voice.mjs';

const age=90*86400000;
const runKey=(env,id)=>env&&id?receiptKey([env,id]):null;
const applied=row=>['automatic','selected','kept'].includes(row.outcome);
const invalid=statusCode=>Object.assign(new Error('Work result unavailable.'),{statusCode});
const media={image:'image',video:'video',music:'audio',voice:'audio'};
const orientation=d=>d?.width>0&&d.height>0?(d.width===d.height?'square':d.width>d.height?'landscape':'portrait'):null;

// Only a newly attached run can inherit a proposal. A later autosave, opening
// an old project or changing the current draft never retags an earlier take.
function* additions(surface,before,after,resolve){
  if(!after||after.deletedAt)return;
  if(surface==='canvas'){
    for(const item of after.nodes||[]){
      const r=after.results?.[item.id],old=before?.results?.[item.id];
      if(!['video','image'].includes(item.kind)||r?.status!=='done'||r.earlier||r.fileId||
        r.kind!==item.kind||old?.status==='done'&&r.promptId===old.promptId&&r.index===old.index)continue;
      yield {work:cardKey(after,item),source:'canvas',kind:item.kind,item,draft:item,
        run:runKey(after.environmentId,r.promptId),slot:r.index};
    }
  }else if(surface==='video'){
    if(after.externalDirector||['director-external','film','ai-influencer','music-video'].includes(after.workspace))return;
    for(const scene of after.scenes||[]){
      const old=before?.scenes?.find(s=>s.id===scene.id)?.candidates||[];
      for(const c of scene.candidates||[]){
        if(c.deletedAt||c.status!=='complete'||old.some(o=>o.promptId===c.promptId&&o.status==='complete'))continue;
        let slot;
        try{slot=resolve(c).fileIndex;}catch{continue;}
        yield {work:projectKey(surface,after.id),scene:scene.id,source:'composer',kind:surface,
          item:after,draft:scene.settings,run:runKey(c.environmentId||after.environmentId,c.promptId),slot};
      }
    }
  }else if(surface==='edit'){
    for(const job of after.jobs||[]){
      if(!job.saved?.assetId||before?.jobs?.some(j=>j.id===job.id&&j.saved?.assetId))continue;
      const item=after.works?.find(w=>w.id===job.workId&&!w.deletedAt&&w.revision===job.workRevision);
      if(item)yield {work:projectKey(surface,item.id),source:'editor',kind:'video',item,
        run:runKey('edit',job.id),slot:0,created:Date.parse(job.createdAt)};
    }
  }else if(['image','music','voice'].includes(surface)){
    for(const item of after.items||[]){
      if(item.deletedAt||item.purgedAt)continue;
      const s=item.snapshot,old=before?.items?.find(row=>row.id===item.id);
      if(!old||old.deletedAt||old.restoredAt!==item.restoredAt)continue;
      for(const id of s?.jobIds||[]){
        if(old.snapshot?.jobIds?.includes(id))continue;
        yield {work:projectKey(surface,item.id),source:'composer',kind:surface,item,draft:s.draft,
          run:runKey(surface==='voice'?'voice':s.jobEnvironments?.[id],id),slot:-1};
      }
    }
  }
}

// Check the actual submission as well as the saved draft. Duration uses
// the same model-specific frame rounding as the video editor.
function submitted(row,d){
  if(!d)return false;
  const {field,kind,value}=row;
  if(field==='shape')return orientation(d.canvas||d)===value;
  if(field==='voice')return d.modelId==='qwen3-tts-custom-voice'&&d.voice===value;
  if(kind==='music')return (field==='bpm'?d.bpm:d.maxDuration)===value;
  if(field==='generateAudio')return d.generateAudio===value;
  return matches({surface:'video',field},value,{scenes:[{settings:d}]});
}

export function createWorkResults({open,settings,now,allowed,optedOut,results,resultAsset,workMedia}){
  const offers=new Map();
  const usable=(r,blocked)=>allowed(r.kind,r.field,blocked)&&!blocked.has(resultTopics[r.kind]?.[r.field]);
  function capture(surface,before,after,resolve){
    if(!workMedia)return;
    const added=[...additions(surface,before,after,resolve)];
    if(!added.length)return;
    const {scope,blocked}=settings();
    if(!scope)return;
    const db=open(),time=now();
    const outcomes=db.prepare('SELECT * FROM memory_edit_outcomes WHERE asset=? AND kind=? AND scene=? AND at>? AND at<=?');
    const insert=db.prepare('INSERT OR IGNORE INTO memory_result_runs VALUES(?,?,?,?,?,?,?)');
    for(const {work,kind,source,scene,item,draft,run,slot,created} of added){
      if(!run||!Number.isSafeInteger(slot)||slot<(source==='composer'&&kind!=='video'?-1:0))continue;
      const text=String(kind==='music'?draft?.style||'':draft?.prompt||'');
      if(text.length>4000||optedOut(text)||requestIntent(requestWords(text))!=='standard')continue;
      const owner=feedbackKey(work,scene,scope),context=preferenceContext(kind,text);
      if(!context)continue;
      for(const r of outcomes.all(owner,kind,context,time-age,time)){
        if(!applied(r)||!usable(r,blocked)||source==='editor'&&!(created>=r.at&&created<=time))continue;
        if(matches({surface,canvas:surface==='canvas',scene,field:r.field},JSON.parse(r.proposed),item))
          insert.run(run,slot,owner,r.field,scope,source,time);
      }
    }
  }

  function available(row){
    const db=open();
    if(!row.stamp||results.revision(row.asset)!==row.stamp||
        row.parent&&results.revision(row.parent)!==row.parentStamp)return false;
    if(db.prepare('SELECT 1 FROM excluded WHERE asset IN (?,?)').get(row.asset,row.parent))return false;
    const link=db.prepare('SELECT owner,run,parent FROM memory_result_links WHERE asset=? AND field=?');
    const saved=db.prepare('SELECT stamp FROM memory_result_feedback WHERE asset=? AND field=?');
    const home=db.prepare(`SELECT o.proposed,o.outcome,o.at FROM memory_edit_outcomes o
      JOIN memory_result_feedback f USING(asset,field)
      WHERE o.asset=? AND o.field='shape' AND f.stamp=? AND f.delivery='match'`);
    const valid=db.prepare(`SELECT o.proposed,o.outcome,o.at FROM memory_result_runs r
      JOIN memory_edit_outcomes o ON o.asset=r.owner AND o.field=r.field
      WHERE r.run=? AND r.slot=? AND r.owner=? AND r.field=? AND r.scope=?`);
    return row.fields.every(r=>{
      const o=r.home?home.get(row.parent,row.parentStamp):valid.get(r.run,r.slot,r.owner,r.field,row.scope);
      if(!o||o.proposed!==r.proposed||!applied(o)||o.at!==r.at||o.at<=now()-age)return false;
      const prior=saved.get(row.asset,r.field),l=link.get(row.asset,r.field);
      return !prior||prior.stamp===row.stamp&&l?.owner===r.owner&&l.run===r.run&&l.parent===row.parent;
    });
  }

  // Resolve against Library receipts only on demand. No file probing on
  // autosave or while refreshing the general history or an MCP response.
  async function list(){
    const {scope,blocked}=settings(),time=now(),db=open();
    if(!scope||!workMedia)return {items:[]};
    const runs=new Map();
    for(const r of db.prepare(`SELECT r.run,r.slot,r.owner,r.source,r.at AS attached,o.*
      FROM memory_result_runs r JOIN memory_edit_outcomes o ON r.owner=o.asset AND r.field=o.field
      WHERE r.scope=? AND o.at>? AND o.at<=r.at AND r.at<=? ORDER BY r.at DESC`).iterate(scope,time-age,time)){
      if(!applied(r)||!usable(r,blocked))continue;
      if(!runs.has(r.run))runs.set(r.run,[]);
      runs.get(r.run).push({...r,value:JSON.parse(r.proposed)});
    }
    if(!runs.size&&!db.prepare(`SELECT 1 FROM memory_edit_outcomes JOIN memory_result_feedback USING(asset,field)
      WHERE field='shape' AND delivery='match' AND at>? LIMIT 1`).get(time-age))return {items:[]};
    const api=workMedia(),tests=await api.tests(),jobs=new Map(),images=new Map();
    for(const j of api.jobs()){
      const key=runKey(j.environmentId,j.promptId);
      if(!runs.has(key))continue;
      jobs.set(key,jobs.has(key)?null:j);
    }
    const found=new Map(),outputs=new Map(),derivatives=[],denied=new Set();
    function attach(asset,key,index,created,d,source){
      if(!Number.isSafeInteger(index)||index<0||!runs.has(key))return;
      const fields=runs.get(key).filter(r=>(r.slot===-1||r.slot===index)&&r.at<=created&&
        created<=r.attached&&r.source===source&&submitted(r,d));
      if(!fields.length||new Set(fields.map(f=>f.owner)).size!==1)return;
      const old=found.get(asset);
      if(old&&(old.key!==key||old.index!==index)||found.has(asset)&&!old){found.set(asset,null);return;}
      const {kind,attached}=fields[0];
      // A cue appended by the composer is not fresh evidence for that cue.
      const promptedPalette=/\b(?:warm|cool) color palette\b/i.test(d.prompt||'');
      found.set(asset,{asset,fields,scope,kind,source,at:attached,key,index,parent:'',promptedPalette,
        plan:{width:d.width,height:d.height,frames:d.frames,fps:d.fps,generateAudio:d.generateAudio,
          model:d.recipeId,voice:d.voice}});
      const ref=key+':'+index;
      outputs.set(ref,outputs.has(ref)&&outputs.get(ref)!==asset?null:asset);
    }
    function jobOutput(asset,key,index,receipt){
      const j=jobs.get(key);
      if(!j||j.status!=='complete'||j.madeBy?.test||!['composer','canvas'].includes(j.madeBy?.feature)||
        j.origin!=='composer-'+runs.get(key)[0].kind||j.files?.[index]?.role==='download')return;
      const created=Date.parse(j.submittedAt);
      if(receipt&&receipt.createdAt&&Date.parse(receipt.createdAt)!==created)return;
      const sent=j.settings;
      if(!sent||!j.files?.[index]||receipt&&!receipt.settings)return;
      if(receipt&&runs.get(key).some(r=>submitted(r,sent)!==submitted(r,receipt.settings)))return;
      const registered=j.assetRegistrations?.[index];
      if(registered&&registered.assetId!==asset)return;
      attach(asset,key,index,created,sent,j.madeBy.feature);
    }
    for(const [key,j] of jobs){
      if(!j||j.origin!=='composer-image'||j.status!=='complete')continue;
      if(!images.has(j.environmentId))images.set(j.environmentId,[]);
      images.get(j.environmentId).push(j.promptId);
    }
    for(const [env,ids] of images){
      for(let start=0;start<ids.length;start+=64){
        const batch=ids.slice(start,start+64),files=await api.assets(env,batch);
        files.forEach((group,i)=>{
          const key=runKey(env,batch[i]),job=jobs.get(key);
          for(const {assetId,index} of group){
            const file=job.files?.[index];
            if(file?.type==='output')jobOutput(assetId,key,index);
          }
        });
      }
    }
    if(scope!==settings().scope)throw invalid(409);
    const saved=db.prepare("SELECT at FROM memory_events WHERE asset=? AND action='saved' AND anchor=?");
    api.receipts((type,asset,info)=>{
      if(['automatic','test'].includes(info.creationSource)){denied.add(asset);return;}
      const voice=type==='sound'&&info.kind==='voice',edit=type==='video'&&info.kind==='video-edit';
      const key=voice?runKey('voice',info.runId):edit?runKey('edit',info.jobId):runKey(info.environmentId,info.promptId);
      const derived=type==='image'||edit||type==='film'||type==='musicVideo';
      if(!derived&&!runs.has(key))return;
      const at=Date.parse(saved.get(asset,receiptKey(info))?.at);
      if(!(at>time-age&&at<=time))return;
      if(derived)derivatives.push({type,asset,info,at});
      if(!runs.has(key))return;
      if(voice&&!info.referenceSource)attach(asset,key,0,Date.parse(info.createdAt),info.settings,'composer');
      else if(edit)attach(asset,key,0,runs.get(key)[0].attached,info.settings,'editor');
      else if(!derived)jobOutput(asset,key,info.fileIndex,info);
    },{catalog:({id,feature})=>{if(['test','internal'].includes(feature))denied.add(id);}});

    function pin(row){
      if(!row||denied.has(row.asset))return false;
      const asset=resultAsset(row.asset);
      if(asset?.mediaType!==media[row.kind]||tests.has(revisionKey(row.asset,asset.signature)))return false;
      if(row.kind==='image'&&!row.parent){
        // The path lookup alone cannot distinguish an overwritten image.
        const job=jobs.get(row.key),modified=Date.parse(asset.modified);
        if(!(modified>=Date.parse(job.submittedAt)&&modified<=Date.parse(job.finishedAt)+1000))return false;
      }
      row.stamp=results.revision(row.asset);
      row.title=String(asset.title||'').slice(0,120);
      return available(row);
    }
    for(const [id,row] of found)if(!pin(row))found.delete(id);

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
    for(const {type,asset,info,at} of derivatives){
      if(denied.has(asset)||db.prepare('SELECT 1 FROM excluded WHERE asset=?').get(asset))continue;
      const target=resultAsset(asset);
      if(!target||target.availability!=='available'||tests.has(revisionKey(asset,target.signature)))continue;
      const film=type==='film'||type==='musicVideo';
      if(film&&!Array.isArray(info.clips))continue;
      const parents=film?info.clips.map(c=>{
        const s=c?.source;
        return s?.kind==='job'?outputs.get(runKey(s.environmentId||info.environmentId,s.promptId)+':'+s.fileIndex):
          s?.kind==='asset'?s.assetId:null;
      }):[type==='image'?info.sourceAssetId:info.source?.assetId];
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
    const items=[];
    for(const [key,row] of offers)if(row.until<=time||row.scope!==scope)offers.delete(key);
    for(const row of [...found.values()].sort((a,b)=>b.at-a.at).slice(0,32)){
      const ticket=randomUUID();
      while(offers.size>=96)offers.delete(offers.keys().next().value);
      offers.set(ticket,{...row,until:time+15*60000});
      const {kind,source,title,at,film}=row;
      items.push({ticket,kind,source,title,at,film:!!film});
    }
    return {items};
  }

  async function inspect(ticket,signal=new AbortController().signal){
    const row=offers.get(ticket);
    const current=()=>row&&row.until>now()&&settings().scope===row.scope&&
      row.fields.every(r=>usable(r,settings().blocked))&&available(row);
    if(!current())throw invalid(409);
    const {asset,kind,fields,plan,stamp,scope,parent}=row,api=workMedia();
    const request=Object.fromEntries(fields.map(r=>[r.field,r.value]));
    const colors=()=>!parent&&!row.promptedPalette&&row.source!=='editor'&&expressionAllowed(kind,'palette',settings().blocked);
    let review;
    if(kind==='image'){
      const {buffer}=await api.image(asset);
      review=await measurePicture(buffer,{shape:request.shape,prompt:''});
    }else if(kind==='video'){
      review=await reviewVideo(api.video,asset,request,plan,signal,colors());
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
      review=await reviewReaderPreset(api.audio,asset,request.voice,plan.voice);
    }
    signal?.throwIfAborted();
    if(review.unavailable||!current())throw invalid(409);
    const topics=new Set(fields.map(r=>resultTopics[kind][r.field]));
    if(kind==='voice')topics.add('voiceSignal');
    review.checks=review.checks.filter(c=>topics.has(c.topic));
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
          db.prepare('INSERT INTO memory_result_links VALUES(?,?,?,?,?)').run(asset,r.field,r.owner,r.run,parent);
          changed=true;
        }
        if(!match)continue;
        results.bind(db,{...r,asset,stamp,scope,at:row.at,parent,parentStamp:row.parentStamp},review,settings().blocked);
        if(row.film&&db.prepare("UPDATE memory_result_feedback SET reused=1 WHERE asset=? AND field=? AND delivery='match' AND reused=0")
          .run(asset,r.field).changes)changed=true;
        matched=true;
      }
      const value=paletteOf(review);
      if(matched&&value&&colors()){
        const {scene,owner}=fields[0];
        changed=!!results.uses.bind(db,{asset,field:'palette',kind,scene,value,at:row.at,scope,stamp,owner})||changed;
      }
      if(changed)db.exec('UPDATE memory_model_control SET revision=revision+1');
      db.exec('COMMIT');
      if(matched)review.resultTicket=results.issue(asset,scope,parent,row.parentStamp);
    }catch(error){db.exec('ROLLBACK');throw error;}
    return {workResult:true,result:{assetId:asset},review,model:plan.model,voice:plan.voice};
  }
  function request(body,signal){
    if(body.action==='works'&&Object.keys(body).length===1)return list();
    if(body.action==='inspect'&&typeof body.ticket==='string'&&Object.keys(body).length===2)return inspect(body.ticket,signal);
    throw invalid(400);
  }
  return {capture,request,clear:()=>offers.clear()};
}
