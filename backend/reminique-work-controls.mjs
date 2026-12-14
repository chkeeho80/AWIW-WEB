import { createHash, randomUUID } from 'node:crypto';
import { videoFrameGrid } from './comfy-video-workflow.mjs';
import { requestedVideoFrameCount } from '../src/composer-video-duration.js';
import { workControlTokens } from './reminique-assist.mjs';
import { allowed, valid, sceneFor } from './reminique-manual-edits.mjs';
import { requestIntent, requestWords } from './reminique-intent.mjs';

const fields={image:['shape'],video:['shape','seconds','generateAudio'],music:['seconds','bpm'],voice:['voice'],edit:['shape']};
const identifier=value=>typeof value==='string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value);
const kindOf=surface=>surface==='edit'?'video':surface;
const workHash=(surface,id)=>'work:'+createHash('sha256').update(JSON.stringify([surface,id])).digest('hex');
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

const rows=(surface,state)=>surface==='video'?(state?[state]:[]):surface==='edit'?state?.works||[]:state?.items||[];

// A gesture is only a candidate. The matching save has to commit in the
// same workspace, during the same recording epoch, with that actual value.
export function createWorkControls({open,settings,now}){
  const pending=new Map();
  function issue(body){
    const {surface,field,work,scene,value}=body;
    const kind=kindOf(surface);
    if(typeof surface!=='string'||!Object.hasOwn(fields,surface)||!fields[surface].includes(field)||!valid(kind,field,value)||
        !identifier(work)||(surface==='video'?!identifier(scene):scene!==undefined)||
        Object.keys(body).some(k=>!['action','surface','field','work','scene','value'].includes(k)))return {};
    const {scope,blocked}=settings();
    if(!scope||!allowed(kind,field,blocked))return {};
    const time=now();
    for(const [key,p] of pending)if(p.until<=time)pending.delete(key);
    if(pending.size>=256)pending.delete(pending.keys().next().value);
    const token=randomUUID();
    pending.set(token,{surface,field,work,scene,value,scope,until:time+120000});
    return {token};
  }
  function commit(surface,before,after){
    if(!Object.hasOwn(fields,surface))return;
    const tokens=workControlTokens();
    const entries=rows(surface,after),previous=rows(surface,before);
    const active=new Map(entries.filter(row=>!row.deletedAt).map(row=>[row.id,row]));
    const removed=previous.filter(row=>!row.deletedAt&&!active.has(row.id));
    if(!tokens.length&&!removed.length)return;
    const db=open(),time=now(),{scope,blocked}=settings(),kind=kindOf(surface),changes=[];
    for(const token of tokens){
      const p=pending.get(token);
      if(!p||p.surface!==surface)continue;
      pending.delete(token);
      if(!scope||scope!==p.scope||time>=p.until||!allowed(kind,p.field,blocked))continue;
      const fresh=p.work==='new'&&(surface==='edit'||surface==='video');
      if(fresh&&(previous.length||entries.length!==1))continue;
      const item=fresh?entries[0]:active.get(p.work);
      if(!item||!identifier(item.id)||item.deletedAt)continue;
      const prior=previous.find(row=>row.id===item.id);
      if(prior?.deletedAt||item.restoredAt!==prior?.restoredAt)continue;
      if(control(surface,p.field,item,p.scene,p.value)!==p.value||control(surface,p.field,prior,p.scene,p.value)===p.value)continue;
      const draft=surface==='video'?item.scenes.find(row=>row.id===p.scene).settings:item.snapshot?.draft;
      const text=String(draft?.prompt||'').slice(0,4000);
      if(requestIntent(requestWords(text))!=='standard')continue;
      // Never persist prompt text or a work name. Count a work once per
      // field per local day, even across retries, scenes and autosaves.
      const asset=workHash(surface,item.id)+':'+new Date(time).toDateString();
      changes.push([asset,kind,sceneFor(kind,text),p.field,JSON.stringify(p.value),time]);
    }
    if(!changes.length&&!removed.length)return;
    db.exec('BEGIN IMMEDIATE');
    try{
      let count=0;
      for(const item of removed)count+=db.prepare('DELETE FROM memory_manual_edits WHERE asset GLOB ?').run(workHash(surface,item.id)+':*').changes;
      for(const args of changes)count+=db.prepare('INSERT INTO memory_manual_edits(asset,kind,scene,field,value,at) VALUES(?,?,?,?,?,?) '+
        'ON CONFLICT(asset,field) DO UPDATE SET scene=excluded.scene,value=excluded.value,at=excluded.at').run(...args).changes;
      if(count)db.exec('UPDATE memory_model_control SET revision=revision+1');
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  return {issue,commit};
}
