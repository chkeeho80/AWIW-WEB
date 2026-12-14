import { isExpression, varyExpression } from '../src/reminique-expression-fields.js';
import { createHash, randomUUID } from 'node:crypto';
import { cardSetting, cardValue, standaloneCard } from '../src/reminique-director-fields.js';
import { videoFrameGrid } from './comfy-video-workflow.mjs';
import { requestedVideoFrameCount } from '../src/composer-video-duration.js';
import { bindEdit } from './reminique-combinations.mjs';
import { workControlTokens } from './reminique-assist.mjs';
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
  if(!item||item.deletedAt||item.purgedAt)return;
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
  if(surface==='voice')return s.mode==='tts'&&d.way==='reader'&&d.model==='qwen3-tts-custom-voice'&&
    s.referenceChoice!=='custom'?d.speaker:undefined;
  if(d.taskType==='repaint')return;
  if(field==='bpm')return d.recipeId==='ace-step-1.5'&&s.aceTempoAuto===false?d.bpm:undefined;
  if(s.durationAuto===false&&!String(d.lyrics||'').trim())return d.maxDuration;
}

const rows=(surface,state)=>surface==='canvas'?state?.nodes||[]:surface==='video'?(state?[state]:[]):surface==='edit'?state?.works||[]:state?.items||[];

// Work identities and scene ids are opaque outside this module. A later
// correction is linked only in the same recording and reference scope.
export const feedbackKey=(work,scene,scope)=>work+':'+createHash('sha256').update(JSON.stringify([scene,scope])).digest('hex');
const maxAge=90*86400000;
export const matches=(entry,value,item)=>entry.canvas ? !!item&&cardValue(item,entry.field)===value :
  control(entry.surface,entry.field,item,entry.scene,value)===value;

function recordFeedback(db,entry,blocked,time){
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
  const next=picked?(is?'selected':'revised'):(is?'kept':'changed');
  if(next===row.outcome)return 0;
  return db.prepare('UPDATE memory_edit_outcomes SET outcome=?,at=? WHERE asset=? AND field=?')
    .run(next,time,asset,field).changes;
}

// Evidence is issued only for the current workspace. A visible suggestion
// cannot be submitted as a selection until it is checked again on Apply.
export function createWorkControls({open,settings,now,optedOut}){
  const pending=new Map(),offers=new Map();
  function remember(map,data,ttl=120000){
    const time=now();
    for(const [key,p] of map)if(p.until<=time)map.delete(key);
    if(map.size>=256)map.delete(map.keys().next().value);
    const token=randomUUID();
    map.set(token,{...data,until:time+ttl});
    return token;
  }
  const owner=({surface,work,scene,canvas})=>identifier(work)&&(canvas===undefined?
    (surface==='video'?identifier(scene):scene===undefined):
    identifier(canvas)&&scene===undefined&&['video','image'].includes(surface));
  function validRecall(body){
    if(Object.keys(body).some(key=>!['action','surface','idea','work','scene','canvas','confirm','fixed','variation'].includes(key)))return false;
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
  function propose({surface,idea,work,scene,canvas,confirm,fixed,variation},choices,scope){
    if(canvas)choices=choices.filter(c=>isExpression(c.field)||cardSetting(surface,c.field,c.value)!==undefined);
    if(!work||!choices.length)return {choices};
    const context=preferenceContext(surface,idea),base={surface,work,scene,canvas,scope,context};
    const query=createHash('sha256').update(JSON.stringify([idea,fixed])).digest('hex');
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
    const items=choices.filter(c=>!c.automatic);
    const result=choices.map(c=>{
      if(!confirm&&!c.automatic)return c;
      if(isExpression(c.field))return {...c,confirmed:true};
      const receipt=remember(pending,{...base,field:c.field,value:c.value,mode:confirm?'selected':'automatic'});
      return {...c,receipt};
    });
    if(!confirm&&items.length)return {choices:result,offer:remember(offers,{...base,query,items},30*60000)};
    return {choices:result};
  }
  function issue(body){
    const {surface,field,work,scene,canvas,value}=body;
    const kind=kindOf(surface);
    if(typeof surface!=='string'||!Object.hasOwn(fields,surface)||!fields[surface].includes(field)||!valid(kind,field,value)||
        !owner(body)||(canvas&&cardSetting(surface,field,value)===undefined)||
        Object.keys(body).some(k=>!['action','surface','field','work','scene','canvas','value'].includes(k)))return {};
    const {scope,blocked}=settings();
    if(!scope||!allowed(kind,field,blocked))return {};
    return {token:remember(pending,{surface,field,work,scene,canvas,value,scope})};
  }
  function commit(surface,before,after){
    const canvas=surface==='canvas';
    if(!canvas&&!Object.hasOwn(fields,surface))return;
    const tokens=workControlTokens();
    const entries=rows(surface,after),previous=rows(surface,before);
    const active=new Map(entries.filter(row=>!row.deletedAt).map(row=>[row.id,row]));
    const removed=previous.filter(row=>!row.deletedAt&&(!active.has(row.id)||canvas&&active.get(row.id).kind!==row.kind));
    if(!tokens.length&&!removed.length)return;
    const db=open(),time=now(),{scope,blocked}=settings(),changes=new Map();
    for(const token of tokens){
      const p=pending.get(token);
      if(!p||(p.canvas?'canvas':p.surface)!==surface)continue;
      pending.delete(token);
      if(canvas&&(!after||p.canvas!==after.id||before?.id!==after.id))continue;
      const kind=kindOf(p.surface);
      if(!scope||scope!==p.scope||time>=p.until||!allowed(kind,p.field,blocked))continue;
      const fresh=p.work==='new'&&(surface==='edit'||surface==='video');
      if(fresh&&(previous.length||entries.length!==1))continue;
      const item=fresh?entries[0]:active.get(p.work);
      if(!item||!identifier(item.id)||item.deletedAt||item.purgedAt)continue;
      const prior=previous.find(row=>row.id===item.id);
      if(prior?.deletedAt||item.restoredAt!==prior?.restoredAt)continue;
      if(canvas&&(item.kind!==kind||!standaloneCard(after,item)||
          (prior&&(prior.kind!==kind||!standaloneCard(before,prior)))))continue;
      const draft=canvas?item:surface==='video'?item.scenes?.find(row=>row.id===p.scene)?.settings:item.snapshot?.draft;
      const text=String(surface==='music'?draft?.style||'':draft?.prompt||'');
      if(text.length>4000||optedOut(text)||requestIntent(requestWords(text))!=='standard')continue;
      const context=preferenceContext(kind,text);
      if(!context||p.mode&&p.context!==context)continue;
      const work=canvas?cardKey(after,item):projectKey(surface,item.id),asset=feedbackKey(work,p.scene,scope),key=asset+':'+p.field;
      const entry=changes.get(key)||{work,asset,kind,surface,canvas,context,scene:p.scene,field:p.field,item,prior};
      if(p.mode)entry.proposal=p;
      else if(matches(entry,p.value,item))entry.edit=p;
      else continue;
      changes.set(key,entry);
    }
    if(!changes.size&&!removed.length)return;
    db.exec('BEGIN IMMEDIATE');
    try{
      let count=0;
      for(const item of removed){
        const keys=canvas?[cardKey(before,item),legacyCardKey(before,item)]:[projectKey(surface,item.id)];
        for(const key of keys){
          count+=db.prepare('DELETE FROM memory_manual_edits WHERE asset GLOB ?').run(key+':*').changes;
          count+=db.prepare('DELETE FROM memory_edit_outcomes WHERE asset GLOB ?').run(key+':*').changes;
        }
      }
      for(const entry of changes.values()){
        const {kind,work,context,field,edit,proposal,prior}=entry;
        count+=recordFeedback(db,entry,blocked,time);
        if(!edit||matches(entry,edit.value,prior)||edit.value===proposal?.value)continue;
        // One direct preference vote per work, field and local day.
        const asset=work+':'+new Date(time).toDateString();
        count+=db.prepare('INSERT INTO memory_manual_edits(asset,kind,scene,field,value,at) VALUES(?,?,?,?,?,?) '+
          'ON CONFLICT(asset,field) DO UPDATE SET scene=excluded.scene,value=excluded.value,at=excluded.at')
          .run(asset,kind,context,field,JSON.stringify(edit.value),time).changes;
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
  return {issue,commit,validRecall,propose,project,clear(){pending.clear();offers.clear();}};
}
