import { validVoiceCues } from '../shared/reminique-voice-line.js';
import { readerCode } from '../shared/voice-direction.js';
import { continuesWork, liveWork, videoProjects } from './reminique-references.mjs';
import { receiptKey } from './reminique-keys.mjs';
import { localDay } from '../shared/local-day.js';
import { isDeepStrictEqual } from 'node:util';
import { isExpression, varyExpression } from '../shared/reminique-expression-fields.js';
import { randomUUID } from 'node:crypto';
import { cardChoices, cardSetting, cardValue, standaloneCard } from '../shared/reminique-director-fields.js';
import { videoFrameGrid } from './comfy-video-workflow.mjs';
import { requestedVideoFrameCount } from '../shared/composer-video-duration.js';
import { bindEdit } from './reminique-combinations.mjs';
import { canvasInfluence, predictCanvas, recordCanvasExposure } from './reminique-canvas-forecast.mjs';
import { isWorkspaceRequest, canvasUndoRevision, workControlTokens, isGesture } from './reminique-assist.mjs';
import { allowed, valid, storeEditOutcomes } from './reminique-manual-edits.mjs';
import { projectKey, cardKey, legacyCardKey, preferenceContext } from './reminique-preference-scope.mjs';
import { requestIntent, requestWords } from './reminique-intent.mjs';

const fields={image:['shape'],video:['shape','seconds','generateAudio'],music:['seconds','bpm'],voice:['voice'],edit:['shape']};
const identifier=value=>typeof value==='string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value);
const kindOf=surface=>surface==='edit'?'video':surface;
function shape({width,height}){
  if(![width,height].every(n=>Number.isInteger(n)&&n>=64&&n<=16384))return;
  return width===height?'square':width>height?'landscape':'portrait';
}

// Read only native saved settings. Never treat a render, source dimensions,
// trimmed timeline, lyric length estimate or cloned voice as a direct choice.
function control(surface,field,item,sceneId,requested){
  if(!liveWork(item))return;
  if(surface==='edit')return shape(item.settings?.canvas||{});
  if(surface==='video'){
    if(item.workspace==='ai-influencer')return;
    const d=item.scenes?.find(row=>row.id===sceneId)?.settings;
    if(!d)return;
    if(field==='shape')return shape(d);
    if(field==='generateAudio')return d.generateAudio;
    if(!Number.isSafeInteger(d.frames)||d.frames<=0||!Number.isSafeInteger(d.fps)||d.fps<=0)return;
    // Compare on the same frame grid as the editor. A 7.5 s choice can
    // become 177 frames at 24 fps, and must not become a 7 s preference.
    const grid=videoFrameGrid(d.recipeId);
    if(grid)return requestedVideoFrameCount(requested,d.fps,grid)===d.frames?requested:undefined;
    if(!d.recipeId&&Number.isInteger(requested))return Math.round(d.frames/d.fps);
    return;
  }
  const s=item.snapshot,d=s?.draft;
  if(!d)return;
  if(surface==='image')return s.workspace!=='edit-image'&&!s.editorVisible?shape(d):undefined;
  if(surface==='voice')return d.model==='voxcpm2'?readerCode(s):s.mode==='tts'&&d.way==='reader'&&d.model==='qwen3-tts-custom-voice'&&
    s.referenceChoice!=='custom'?d.speaker:undefined;
  if(d.taskType==='repaint')return;
  if(field==='bpm')return d.recipeId==='ace-step-1.5'&&s.aceTempoAuto===false?d.bpm:undefined;
  if(s.durationAuto===false&&!String(d.lyrics||'').trim())return d.maxDuration;
}

// A saved value is a comparison target only. Keep the displayed frame
// duration rather than guessing an earlier request from a snapped grid.
export function directControls(surface,item,scene){
  const settings=surface==='video'?item.scenes?.find(s=>s.id===scene)?.settings:null;
  const values=[];
  for(const field of fields[surface]||[]){
    const requested=settings&&field==='seconds'?+(settings.frames/settings.fps).toFixed(2):undefined;
    const value=control(surface,field,item,scene,requested);
    if(valid(surface,field,value))values.push({field,value});
  }
  return values;
}

const rows=(surface,state)=>surface==='canvas'?(state?.nodes||[]).map(cardChoices):surface==='video'?videoProjects(state):surface==='edit'?state?.works||[]:state?.items||[];

// Work identities and scene ids are opaque outside this module. A later
// correction is linked only in the same recording and reference scope.
export const feedbackKey=(work,scene,scope)=>work+':'+receiptKey([scene,scope]);
const maxAge=90*86400000;
export const matches=(entry,value,item)=>entry.canvas ? !!item&&cardValue(item,entry.field)===value :
  control(entry.surface,entry.field,item,entry.scene,value)===value;

function linkEvidence(db,asset,field,revision){
  if(Number.isSafeInteger(revision))db.prepare('INSERT OR REPLACE INTO memory_canvas_evidence VALUES(?,?,?)').run(asset,field,revision);
}

// Match the prior saved value, not just the most recent timestamp. The
// scope digest keeps a new recording period independent of older trials.
function returnedToOrigin(db,entry,asset,revision,time,scope){
  const {work,field,prior,edit,asset:unit,context:scene}=entry;
  if(!prior||!Number.isSafeInteger(revision))return false;
  const from=JSON.stringify(cardValue(prior,field)),latest=JSON.stringify(edit.value);
  if(from===undefined)return false;
  const pattern=work+':*';
  const last=db.prepare('SELECT * FROM memory_canvas_trials WHERE asset GLOB ? AND field=? AND at>? AND at<=? '+
    'ORDER BY revision DESC LIMIT 1').get(pattern,field,time-maxAge,time);
  const continued=last&&last.unit===unit&&last.scene===scene&&last.latest===from&&
    last.origin!==last.latest&&last.dayOrigin!==last.latest&&last.revision<revision;
  const origin=continued?last.origin:from,first=continued?last.firstRevision:revision;
  const dayOrigin=continued&&last.asset===asset?last.dayOrigin:from;
  if(origin===latest){
    db.prepare('DELETE FROM memory_manual_edits WHERE field=? AND asset IN ('+
      'SELECT asset FROM memory_canvas_trials WHERE asset GLOB ? AND field=? AND unit=? AND scene=? AND firstRevision=?)')
      .run(field,pattern,field,unit,scene,first);
  }else if(dayOrigin===latest){
    db.prepare('DELETE FROM memory_manual_edits WHERE asset=? AND field=?').run(asset,field);
  }
  db.prepare('INSERT OR REPLACE INTO memory_canvas_trials(asset,field,unit,scene,origin,dayOrigin,latest,steps,firstRevision,revision,at,influence) '+
    'VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(asset,field,unit,scene,origin,dayOrigin,latest,continued?last.steps+1:1,first,revision,time,
      canvasInfluence(db,work,field,entry.kind,scene,scope,time,edit.value));
  return origin===latest||dayOrigin===latest;
}

function withdrawUndo(db,{before,previous,active},undoTo){
  let count=0;
  for(const prior of previous){
    const item=active.get(prior.id);
    if(!item||item.kind!==prior.kind)continue;
    for(const field of ['shape','seconds']){
      if(cardValue(prior,field)===cardValue(item,field))continue;
      const range=[cardKey(before,prior)+':*',field,undoTo,before.layoutRevision];
      count+=db.prepare('DELETE FROM memory_canvas_trials WHERE asset GLOB ? AND field=? AND revision>? AND revision<=?')
        .run(...range).changes;
      const rows=db.prepare('SELECT asset FROM memory_canvas_evidence WHERE asset GLOB ? AND field=? AND revision>? AND revision<=?')
        .all(...range);
      for(const {asset} of rows){
        count+=db.prepare('DELETE FROM memory_manual_edits WHERE asset=? AND field=?').run(asset,field).changes;
        count+=db.prepare('DELETE FROM memory_edit_outcomes WHERE asset=? AND field=?').run(asset,field).changes;
      }
    }
  }
  return count;
}

function recordFeedback(db,entry,blocked,time,restored){
  const {asset,kind,context:scene,field,proposal,edit,item,prior}=entry;
  if(proposal){
    const value=proposal.value,selected=proposal.mode==='selected';
    const applied=matches(entry,value,item);
    // A person's correction and the original application may be flushed
    // together. Never infer a correction from an unrelated automatic save.
    if(matches(entry,value,prior)||(!applied&&!edit))return 0;
    const outcome=applied?proposal.mode:selected?'revised':'changed';
    return storeEditOutcomes(db,asset,[{kind,scene,field,value,outcome}],blocked,time);
  }
  if(!edit||!prior)return 0;
  const row=db.prepare('SELECT proposed,outcome FROM memory_edit_outcomes WHERE asset=? AND field=? AND kind=? AND scene=? AND at>? AND at<=?')
    .get(asset,field,kind,scene,time-maxAge,time);
  if(!row)return 0;
  const value=JSON.parse(row.proposed);
  if(!valid(kind,field,value))return 0;
  const was=matches(entry,value,prior),is=matches(entry,value,item);
  if(was===is)return 0;
  const picked=row.outcome==='selected'||row.outcome==='revised';
  const next=picked?(is?'selected':'revised'):is?(restored?'automatic':'kept'):'changed';
  if(next===row.outcome)return 0;
  return db.prepare('UPDATE memory_edit_outcomes SET outcome=?,at=? WHERE asset=? AND field=?')
    .run(next,time,asset,field).changes;
}

// Evidence is issued only for the current workspace. A visible suggestion
// cannot be submitted as a selection until it is checked again on Apply.
export function createWorkControls({open,settings,now}){
  const pending=new Map(),offers=new Map();
  // A gesture and its save can reach the server in either order. Only the
  // local, validated control request can supply a value. A header is never
  // evidence by itself. Keep opaque spent ids separate from server receipts.
  const spent=new Map(),waiting=new Set();
  function retire(id,time){
    if(spent.size>=512)spent.delete(spent.keys().next().value);
    spent.set(id,time+120000);
  }
  function cancel(save){
    clearTimeout(save.timer);
    waiting.delete(save);
  }
  function clear(){
    for(const save of waiting)cancel(save);
    for(const id of pending.keys())if(id.startsWith('~'))retire(id,now());
    pending.clear();
    offers.clear();
  }
  function remember(map,data,ttl=120000,token=randomUUID()){
    const time=now();
    for(const [key,p] of map)if(p.until<=time)map.delete(key);
    if(map.size>=256)map.delete(map.keys().next().value);
    map.set(token,{...data,until:time+ttl});
    return token;
  }
  const owner=({surface,work,scene,canvas})=>identifier(work)&&(canvas===undefined?
    (surface==='video'?identifier(scene):scene===undefined):
    identifier(canvas)&&scene===undefined&&['video','image'].includes(surface));
  function validRecall(body){
    if(body.voiceCues!==undefined&&(body.surface!=='voice'||!body.work||!validVoiceCues(body.voiceCues)))return false;
    if(Object.keys(body).some(key=>!['action','surface','idea','work','scene','canvas','confirm','fixed','variation','voiceCues'].includes(key)))return false;
    if(body.variation!==undefined&&(!body.confirm||typeof body.variation!=='string'||!isExpression(body.variation)))return false;
    if(body.fixed!==undefined){
      const {fixed,surface,work,canvas}=body;
      if(!work||!['video','music'].includes(surface)||!fixed||typeof fixed!=='object'||Array.isArray(fixed)||
          Object.entries(fixed).some(([field,value])=>!valid(surface,field,value)||
            (canvas&&cardSetting(surface,field,value)===undefined)))return false;
    }
    if(body.work===undefined)return body.canvas===undefined&&body.scene===undefined&&body.confirm===undefined;
    return owner(body)&&(body.confirm===undefined||identifier(body.confirm));
  }
  function propose({surface,idea,work,scene,canvas,confirm,fixed,variation,voiceCues},choices,scope,meaning){
    if(canvas)choices=choices.filter(c=>isExpression(c.field)||cardSetting(surface,c.field,c.value)!==undefined);
    if(!work||!choices.length)return {choices};
    const context=preferenceContext(surface,idea),base={surface,work,scene,canvas,scope,context};
    const query=receiptKey([idea,fixed,voiceCues,meaning?.key]);
    if(confirm){
      const offer=offers.get(confirm);
      offers.delete(confirm);
      // A transient video gains its permanent id at the first autosave.
      if(!offer||offer.until<=now()||offer.scope!==scope||offer.surface!==surface||offer.query!==query||
        offer.canvas!==canvas||offer.scene!==scene||(offer.work!==work&&!(!canvas&&surface==='video'&&offer.work==='new')))return {choices:[]};
      choices=choices.filter(c=>!c.automatic&&offer.items.some(o=>o.field===c.field&&o.value===c.value&&
        (c.field!==variation||o.alternative===c.alternative)));
      // Revalidate the selected trial against both snapshots before issuing
      // any receipts. A lost alternative must never apply the usual value.
      if(variation)choices=varyExpression(choices,variation);
    }
    // A returned suggestion might have been visible. Never grade it as a blind choice.
    if(canvas){
      const key=cardKey({id:canvas},{id:work});
      for(const {field,value} of choices)recordCanvasExposure(open(),key,field,surface,context,scope,now(),value);
    }
    const items=choices.filter(c=>!c.automatic).map(({field,value,alternative})=>({field,value,alternative}));
    const result=choices.map(c=>{
      if(!confirm&&!c.automatic)return c;
      if(c.field==='writtenDirection')return {...c,confirmed:true,voiceOffer:confirm};
      if(isExpression(c.field))return {...c,confirmed:true};
      const receipt=remember(pending,{...base,...(meaning?{promptKey:receiptKey(idea)}:{}),field:c.field,value:c.value,mode:confirm?'selected':'automatic'});
      return {...c,receipt};
    });
    if(!confirm&&items.length)return {choices:result,...(meaning?{semantic:true}:{}),offer:remember(offers,{...base,query,items,fixed,review:meaning?.review,request:meaning&&receiptKey([idea])},30*60000)};
    return {choices:result};
  }
  function issue(body){
    const {surface,field,work,scene,canvas,value,gesture}=body;
    const kind=kindOf(surface);
    if(typeof surface!=='string'||!Object.hasOwn(fields,surface)||!fields[surface].includes(field)||!valid(kind,field,value)||
        !owner(body)||(canvas&&cardSetting(surface,field,value)===undefined)||
        (gesture!==undefined&&(typeof gesture!=='string'||!isGesture(gesture)))||
        Object.keys(body).some(k=>!['action','surface','field','work','scene','canvas','value','gesture'].includes(k)))return {};
    const {scope,blocked}=settings();
    if(!scope||!allowed(kind,field,blocked))return {};
    const proof={surface,field,work,scene,canvas,value,scope};
    if(gesture===undefined)return {token:remember(pending,proof)};
    const id='~'+gesture,time=now();
    if(pending.has(id))return {};
    const key=canvas?'canvas':surface;
    for(const save of waiting){
      if(!save.missing.delete(id))continue;
      if(!save.missing.size)cancel(save);
      if(save.snapshot.surface===key&&save.scope===scope&&time<save.until){
        const related=save.proposals.filter(p=>p.work===work&&p.canvas===canvas&&p.scene===scene&&p.field===field);
        apply(save.snapshot,[...related,{...proof,until:save.until}],[],{scope,blocked});
      }
      return {};
    }
    if(spent.has(id))return {};
    return {token:remember(pending,proof,120000,id)};
  }
  function commit(surface,before,after){
    const canvas=surface==='canvas';
    if(!canvas&&!Object.hasOwn(fields,surface))return;
    const received=[],missing=new Set(),time=now();
    for(const [id,until] of spent)if(time>=until)spent.delete(id);
    for(const token of new Set(workControlTokens())){
      const p=pending.get(token);
      if(token.startsWith('~')){
        if(spent.has(token))continue;
        retire(token,time);
        if(!p)missing.add(token);
      }
      if(!p)continue;
      pending.delete(token);
      if((p.canvas?'canvas':p.surface)===surface)received.push(p);
    }
    const entries=rows(surface,after),previous=rows(surface,before);
    const active=new Map(entries.filter(liveWork).map(row=>[row.id,row]));
    const removed=previous.filter(row=>liveWork(row)&&(!active.has(row.id)||canvas&&active.get(row.id).kind!==row.kind));
    const snapshot={surface,canvas,before,after,previous,entries,active,time};
    if(waiting.size)supersede(snapshot);
    const target=canvasUndoRevision();
    const undoTo=canvas&&before?.id===after?.id&&target<before?.layoutRevision&&
      after.layoutRevision===before.layoutRevision+1?target:undefined;
    if(canvas&&!undoTo&&!received.length&&!missing.size&&isWorkspaceRequest()&&!removed.length)
      predictCanvas(open(),snapshot,settings,feedbackKey);
    if(!received.length&&!removed.length&&!missing.size&&!undoTo)return;
    const state=settings();
    apply(snapshot,received,removed,state,undoTo);
    if(!missing.size||!state.scope)return;
    defer(snapshot,received.filter(p=>p.mode),missing,state.scope);
  }
  // Video only supplies changed projects. Absence from a later batch does not mean deletion.
  function supersede({surface,canvas,before,after,previous,entries,active}){
    for(const save of waiting){
      const prior=save.snapshot;
      if(prior.surface!==surface)continue;
      if(surface==='video'){
        for(const item of previous)prior.active.delete(item.id);
        for(const id of active.keys())prior.active.delete(id);
        if(!prior.active.size)cancel(save);
      }else if(canvas){
        if(prior.after?.id===(after||before)?.id)cancel(save);
      }else if(surface==='edit'){
        if(prior.entries[0]?.id===(entries[0]||previous[0])?.id)cancel(save);
      }else{
        for(const [id,row] of prior.active)if(!isDeepStrictEqual(row,active.get(id)))prior.active.delete(id);
        if(!prior.active.size)cancel(save);
      }
    }
  }
  function defer(snapshot,proposals,missing,scope){
    // Only the exceptional save-first case holds committed state in RAM.
    // Never copy work data into the journal or retry the original save.
    const {surface,previous,active}=snapshot;
    if(!['canvas','edit','video'].includes(surface)){
      const prior=new Map(previous.map(row=>[row.id,row]));
      for(const [id,row] of active)if(isDeepStrictEqual(row,prior.get(id)))active.delete(id);
      if(!active.size)return;
      snapshot={surface,time:snapshot.time,active,previous:previous.filter(row=>active.has(row.id))};
    }
    if(waiting.size>=12)cancel(waiting.values().next().value);
    const save={snapshot,proposals,missing,scope,until:snapshot.time+10000};
    save.timer=setTimeout(()=>cancel(save),10000).unref();
    waiting.add(save);
  }
  function apply(snapshot,proofs,removed,{scope,blocked},undoTo){
    const {surface,canvas,before,after,previous,entries,active,time}=snapshot;
    const db=open(),changes=new Map();
    for(const p of proofs){
      if(canvas&&(!after||p.canvas!==after.id||before?.id!==after.id))continue;
      const kind=kindOf(p.surface);
      if(!scope||scope!==p.scope||time>=p.until||!allowed(kind,p.field,blocked))continue;
      const fresh=p.work==='new'&&(surface==='edit'||surface==='video');
      if(fresh&&(previous.length||entries.length!==1))continue;
      const item=fresh?entries[0]:active.get(p.work);
      if(!identifier(item?.id))continue;
      const prior=previous.find(row=>row.id===item.id);
      if(!continuesWork(prior,item))continue;
      if(canvas&&(item.kind!==kind||!standaloneCard(after,item)||
          (prior&&(prior.kind!==kind||!standaloneCard(before,prior)))))continue;
      const draft=canvas?item:surface==='video'?item.scenes?.find(row=>row.id===p.scene)?.settings:item.snapshot?.draft;
      const text=String(surface==='music'?draft?.style||'':draft?.prompt||'');
      if(text.length>4000||requestIntent(requestWords(text))!=='standard')continue;
      const context=preferenceContext(kind,text);
      if(!context||p.mode&&p.context!==context||p.promptKey&&p.promptKey!==receiptKey(text))continue;
      const work=canvas?cardKey(after,item):projectKey(surface,item.id),asset=feedbackKey(work,p.scene,scope),key=asset+':'+p.field;
      const entry=changes.get(key)||{work,asset,kind,surface,canvas,context,scene:p.scene,field:p.field,item,prior};
      if(p.mode)entry.proposal=p;
      else if(matches(entry,p.value,item))entry.edit=p;
      else continue;
      changes.set(key,entry);
    }
    if(!changes.size&&!removed.length&&!undoTo)return;
    db.exec('BEGIN IMMEDIATE');
    try{
      let count=undoTo?withdrawUndo(db,snapshot,undoTo):0;
      for(const item of removed){
        const keys=canvas?[cardKey(before,item),legacyCardKey(before,item)]:[projectKey(surface,item.id)];
        for(const key of keys){
          if(canvas){
            db.prepare('DELETE FROM memory_canvas_forecasts WHERE work=?').run(key);
            db.prepare('DELETE FROM memory_canvas_exposures WHERE work=?').run(key);
          }
          if(canvas)count+=db.prepare('DELETE FROM memory_canvas_trials WHERE asset GLOB ?').run(key+':*').changes;
          count+=db.prepare("DELETE FROM memory_result_runs WHERE outcome='direct' AND owner GLOB ?").run(key+':*').changes;
          count+=db.prepare('DELETE FROM memory_manual_edits WHERE asset GLOB ?').run(key+':*').changes;
          count+=db.prepare('DELETE FROM memory_edit_outcomes WHERE asset GLOB ?').run(key+':*').changes;
        }
      }
      for(const entry of changes.values()){
        const {kind,work,context,field,edit,proposal,prior}=entry;
        // One direct preference vote per work, field and local day.
        const asset=work+':'+localDay(time);
        const direct=edit&&!matches(entry,edit.value,prior)&&edit.value!==proposal?.value;
        const restored=canvas&&direct&&returnedToOrigin(db,entry,asset,after.layoutRevision,time,scope);
        const feedback=recordFeedback(db,entry,blocked,time,restored);
        count+=feedback;
        if(canvas&&feedback)linkEvidence(db,entry.asset,field,after.layoutRevision);
        if(restored)count++;
        if(!direct||restored)continue;
        count+=db.prepare('INSERT INTO memory_manual_edits(asset,kind,scene,field,value,at) VALUES(?,?,?,?,?,?) '+
          'ON CONFLICT(asset,field) DO UPDATE SET scene=excluded.scene,value=excluded.value,at=excluded.at')
          .run(asset,kind,context,field,JSON.stringify(edit.value),time).changes;
        if(canvas){
          linkEvidence(db,asset,field,after.layoutRevision);
          if(Number.isSafeInteger(after.layoutRevision)&&!proposal&&prior?.prompt===entry.item.prompt){
            db.prepare('UPDATE memory_canvas_forecasts SET observed=? WHERE work=? AND field=? AND scene=? AND scope=? '+
              'AND observed IS NULL AND revision<? AND at<=? AND at>?')
              .run(asset,work,field,context,scope,after.layoutRevision,time,time-maxAge);
          }
        }
        bindEdit(db,asset,entry,matches);
      }
      if(count)db.exec('UPDATE memory_model_control SET revision=revision+1');
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function project({canvas,surface,work}){
    if(canvas)return projectKey('canvas',canvas);
    if(work&&work!=='new')return projectKey(surface,work);
  }
  return {issue,commit,validRecall,propose,project,clear,offer:id=>offers.get(id)};
}
