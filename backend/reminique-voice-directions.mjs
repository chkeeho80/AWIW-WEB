import { freemem } from 'node:os';
import { automaticReviews } from './reminique-work-results.mjs';
import { assessVoice, reviewableVoice, voiceReviewer } from './reminique-voice-review.mjs';
import { voiceDirection } from '../shared/voice-authoring.js';
import { voiceFit, voiceCues } from '../shared/reminique-voice-line.js';
import { directionEnglish, rememberedDial } from '../shared/voice-direction.js';
import { keyOf, receiptKey } from './reminique-keys.mjs';
import { newWorkRuns, runKey } from './reminique-evidence.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { requestIntent, requestWords } from './reminique-intent.mjs';

export function fitsVoiceDial(cues,choice){
  const dial=choice.field==='voice'&&rememberedDial(choice.value);
  return !!dial&&voiceFit(cues,'',directionEnglish(dial))>0;
}

const lifetime=90*86400000;
export function setupVoiceDirections(db){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_voice_directions(
    run TEXT PRIMARY KEY, owner TEXT NOT NULL, stamp TEXT NOT NULL, scope TEXT NOT NULL,
    source TEXT, kept TEXT, at INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS memory_voice_applied(
      owner TEXT PRIMARY KEY, token TEXT, scope TEXT, prior TEXT, delivery TEXT, context TEXT, at INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS memory_voice_trials(
      run TEXT PRIMARY KEY, owner TEXT, scope TEXT, prior TEXT, context TEXT, outcome TEXT,
      stamp TEXT, ref TEXT, source TEXT, kept TEXT, at INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS memory_voice_reviews(
      run TEXT PRIMARY KEY, kept TEXT, source TEXT, stamp TEXT, scope TEXT, context TEXT, at INTEGER, grade INTEGER) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_voice_pending ON memory_voice_reviews(scope,at) WHERE grade IS NULL;
    CREATE TRIGGER IF NOT EXISTS memory_voice_direction_review_drop AFTER DELETE ON memory_voice_directions BEGIN
      DELETE FROM memory_voice_reviews WHERE run=OLD.run;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_voice_repeat_drop AFTER DELETE ON memory_voice_trials WHEN OLD.outcome='same' BEGIN
      DELETE FROM memory_voice_reviews WHERE run=OLD.run;
    END;
    CREATE INDEX IF NOT EXISTS memory_voice_context ON memory_voice_trials(scope,context,at DESC);
    CREATE INDEX IF NOT EXISTS memory_voice_origin ON memory_voice_trials(prior);
    CREATE TRIGGER IF NOT EXISTS memory_voice_feedback_epoch AFTER UPDATE OF epoch ON memory_model_control
      WHEN NEW.epoch<>OLD.epoch BEGIN
        DELETE FROM memory_voice_applied;
        DELETE FROM memory_voice_trials WHERE source IS NULL;
      END;
    CREATE TRIGGER IF NOT EXISTS memory_voice_unlink AFTER DELETE ON memory_voice_directions
      WHEN OLD.kept IS NOT NULL BEGIN
        DELETE FROM memory_voice_applied WHERE prior=OLD.kept;
        DELETE FROM memory_voice_trials WHERE prior=OLD.kept;
      END;
    CREATE INDEX IF NOT EXISTS memory_voice_recency ON memory_voice_directions(scope,at DESC) WHERE source IS NOT NULL;
    CREATE TRIGGER IF NOT EXISTS memory_voice_epoch AFTER UPDATE OF epoch ON memory_model_control
      WHEN NEW.epoch<>OLD.epoch BEGIN DELETE FROM memory_voice_directions WHERE source IS NULL; END;`);
  if(!db.prepare('PRAGMA table_info(memory_voice_reviews)').all().some(c=>c.name==='reviewer'))
    db.exec('ALTER TABLE memory_voice_reviews ADD COLUMN reviewer TEXT');
}
const stamp=(text,words,english)=>receiptKey([text,words,english]);
const identity=source=>receiptKey([source.runId,source.revision,source.voice.keptAt]);
const contextKey=cues=>receiptKey([...cues].sort());
function matches(row,run){
  const d=run?.settings;
  return run?.kind==='tts'&&run.status==='complete'&&run.result?.modelId==='voxcpm2'&&
    (row.ref?row.ref===keyOf('voice',run.referenceSourceId||d?.referenceSourceId):!run.referenceSource&&!run.referenceSourceId&&!d?.referenceSourceId)&&!d?.lora&&d?.modelId==='voxcpm2'&&
    row.run===runKey('voice',run.id)&&row.stamp===stamp(d.text,d.directionWords||d.direction,d.direction);
}

// A committed work binds each take separately. Playback, saving a file and
// the mutable selectedJobId are never evidence of choosing a voice.
export function createVoiceDirections({open,now,scope,workMedia,uses,settings}){
  // Queue only named, verified takes. A null grade is pending, zero is a
  // finished check with no evidence. Neither affects future suggestions.
  const automatic=automaticReviews(scan);
  async function scan(signal,busy){
    if(!workMedia)return;
    const db=open();
    const row=db.prepare(`SELECT * FROM memory_voice_reviews WHERE grade IS NULL AND scope=? AND at>?
      ORDER BY at LIMIT 1`).get(scope(),now()-lifetime);
    if(!row)return;
    const pending=db.prepare('SELECT 1 FROM memory_voice_reviews WHERE run=? AND kept=? AND grade IS NULL');
    const current=()=>!signal.aborted&&scope()===row.scope&&!!pending.get(row.run,row.kept);
    const finish=grade=>{
      db.prepare('UPDATE memory_voice_reviews SET grade=?,reviewer=? WHERE run=? AND kept=?').run(grade,voiceReviewer,row.run,row.kept);
      automatic.wake();
    };
    if(!current())return;
    // CPU Whisper can occupy ~4 GiB. Leave room for the foreground app.
    if(await busy()||freemem()<6*1024**3)return 'busy';
    const media=workMedia(),runtime=media.voiceRuntime?.();
    if(!runtime)return;
    const inventory=await runtime.inspect();
    if(!current()||!inventory.asr?.ready||!inventory.whisper?.ready)return;
    const evidence=(await media.keptDirections([row.source])).get(row.source);
    if(!current())return;
    if(!evidence?.source.voice||identity(evidence.source)!==row.kept||!matches(row,evidence.run))return finish(0);
    const stop=new AbortController();
    const allowed=async()=>current()&&!await busy();
    const watch=setInterval(async()=>{
      try{if(!await allowed())stop.abort();}catch{stop.abort();}
    },2000);
    watch.unref();
    try{
      const file=await evidence.recording();
      const grade=await assessVoice(runtime,file,evidence.run,AbortSignal.any([signal,stop.signal]),allowed);
      if(grade===undefined||stop.signal.aborted)return 'busy';
      const available=await evidence.available();
      if(current())finish(available?grade:0);
    }catch{
      if(signal.aborted)return;
      if(stop.signal.aborted)return 'busy';
      if(current())finish(0);
    }finally{clearInterval(watch);}
  }
  function applied({work,confirm,voiceCues:cues},choice){
    const active=scope();
    if(!active)return;
    open().prepare('INSERT OR REPLACE INTO memory_voice_applied VALUES(?,?,?,?,?,?,?)')
      .run('w:'+keyOf('voice',work),confirm,active,choice.value,receiptKey([choice.words,choice.english]),contextKey(cues),now());
  }
  function capture(before,after){
    if(!isWorkspaceRequest())return;
    let active;
    for(const {item,id} of newWorkRuns('voice',before,after)){
      const s=item.snapshot,d=s.draft;
      if(s.mode!=='tts'||d?.way!=='reader'||d.model!=='voxcpm2'||d.lora||!d.text?.trim())continue;
      const owner='w:'+keyOf('voice',item.id),run=runKey('voice',id);
      active??=scope();
      if(!active)return;
      const db=open();
      const offer=d.voiceOffer&&db.prepare('SELECT * FROM memory_voice_applied WHERE owner=? AND token=? AND scope=? AND at>?')
        .get(owner,d.voiceOffer,active,now()-lifetime);
      const linked=offer&&offer.context===contextKey(voiceCues(d.text));
      const authored=!s.reference&&d.directionAuthored===true&&d.direction?.trim();
      if(!linked&&!authored)continue;
      const {words,english}=voiceDirection(s);
      if(english==null||words.length>1000||english.length>1000||requestIntent(requestWords(words))!=='standard')continue;
      const fingerprint=stamp(d.text.trim(),words,english);
      if(linked){
        const ref=s.reference?.id?keyOf('voice',s.reference.id):null;
        const outcome=ref||!d.direction.trim()?'other':offer.delivery===receiptKey([words,english])?'same':'edited';
        db.prepare('INSERT OR IGNORE INTO memory_voice_trials(run,owner,scope,prior,context,outcome,stamp,ref,at) VALUES(?,?,?,?,?,?,?,?,?)')
          .run(run,owner,active,offer.prior,offer.context,outcome,fingerprint,ref,now());
        if(outcome!=='edited')continue;
      }
      if(!authored||!english)continue;
      db.prepare('INSERT OR IGNORE INTO memory_voice_directions(run,owner,stamp,scope,at) VALUES(?,?,?,?,?)')
        .run(run,owner,fingerprint,active,now());
    }
  }
  function keep(source,run){
    if(!source?.runId)return;
    const db=open();
    if(!source.voice){
      db.prepare('DELETE FROM memory_voice_trials WHERE source=?').run(source.id);
      db.prepare('DELETE FROM memory_voice_directions WHERE source=?').run(source.id);
      return;
    }
    if(!isWorkspaceRequest())return;
    const active=scope();
    if(!active)return;
    for(const table of ['memory_voice_trials','memory_voice_directions']){
      const row=db.prepare('SELECT * FROM '+table+' WHERE run=? AND scope=? AND source IS NULL AND at>?')
        .get(runKey('voice',source.runId),active,now()-lifetime);
      if(!row||!matches(row,run))continue;
      db.prepare('UPDATE '+table+' SET source=?, kept=?, at=? WHERE run=?')
        .run(source.id,identity(source),now(),row.run);
      if((table==='memory_voice_directions'||row.outcome==='same')&&reviewableVoice(run)){
        const context=contextKey(voiceCues(run.settings.text));
        db.prepare('INSERT OR IGNORE INTO memory_voice_reviews(run,kept,source,stamp,scope,context,at) VALUES(?,?,?,?,?,?,?)')
          .run(row.run,identity(source),source.id,row.stamp,active,context,now());
        automatic.wake();
      }
    }
  }

  // Bind a digest to the checked output. Resolve words only from the live
  // saved run after independent uses have passed the regular evidence gate.
  function observation({model,prompt,instruction}){
    if(model!=='voxcpm2'||!instruction?.trim()||instruction.length>1000||
       requestIntent(requestWords(instruction))!=='standard')return;
    return {kind:'voice',field:'instruction',scene:contextKey(voiceCues(prompt)),value:receiptKey(instruction)};
  }
  async function repeated(cues,conditions='{}'){
    const active=scope(),scene=contextKey(cues);
    if(!active)return;
    const db=open();
    const ids=db.prepare("SELECT asset FROM memory_use_settings WHERE field='instruction' AND scope=? AND scene=? AND at>?")
      .all(active,scene,now()-lifetime).map(r=>r.asset);
    if(!ids.length)return;
    const saved=await workMedia().savedDirections(ids);
    if(active!==scope())return;
    const words=new Map();
    const rows=uses.read(db,settings().blocked,now(),'voice',scene,(asset,value)=>{
      const run=saved.get(asset),d=run?.settings;
      if(!d||run.saved?.assetId!==asset||run.kind!=='tts'||run.status!=='complete'||run.result?.modelId!=='voxcpm2'||
          run.referenceSource||run.referenceSourceId||d.referenceSourceId||d.lora)return false;
      const key=observation({model:d.modelId,prompt:d.text,instruction:d.directionWords||d.direction});
      if(key?.value!==value||key.scene!==scene||!d.direction||d.direction.length>1000)return false;
      words.set(value,{english:d.direction,words:d.directionWords||d.direction});
      return true;
    },conditions);
    const row=rows.find(r=>r.state==='suggest');
    if(!row)return;
    const delivery=words.get(row.value);
    if(cues.length&&!voiceFit(cues,'',delivery.english))return;
    return {field:'writtenDirection',value:row.value,...delivery,automatic:false,reused:true};
  }
  async function recall(work,cues,conditions){
    if(!cues||!workMedia||!scope()||work&&!cues.length)return;
    const named=await kept(work,cues);
    if(named)return named;
    try{return await repeated(cues,conditions);}catch{return;}
  }
  async function kept(work,cues){
    if(!cues?.length)return;
    const active=scope();
    if(!active||!workMedia)return;
    const db=open();
    const rows=db.prepare('SELECT * FROM memory_voice_directions WHERE scope=? AND source IS NOT NULL AND at>? AND owner<>? ORDER BY at DESC, run')
      .all(active,now()-lifetime,'w:'+keyOf('voice',work));
    if(!rows.length)return;
    const trials=db.prepare(`SELECT * FROM memory_voice_trials WHERE scope=? AND context=? AND source IS NOT NULL
      AND at>? AND owner<>? ORDER BY at DESC,run`).all(active,contextKey(cues),now()-lifetime,'w:'+keyOf('voice',work));
    let sources;
    try{sources=await workMedia().keptDirections(rows.concat(trials).map(row=>row.source));}catch{return;}
    function verified(row){
      const evidence=sources.get(row.source);
      if(evidence&&matches(row,evidence.run)&&evidence.source.voice&&identity(evidence.source)===row.kept)return evidence;
    }
    // Multiple takes from one work are one observation. An alternative
    // only shifts close matches in this context, never a global rejection.
    const grades=new Map();
    for(const review of db.prepare('SELECT kept,grade FROM memory_voice_reviews WHERE scope=? AND context=? AND reviewer=? AND grade>0 AND at>?')
      .iterate(active,contextKey(cues),voiceReviewer,now()-lifetime))grades.set(review.kept,review.grade);
    const seen=new Set(),weights=new Map();
    const add=(key,n)=>weights.set(key,(weights.get(key)||0)+n);
    for(const trial of trials){
      if(seen.has(trial.owner)||!verified(trial))continue;
      seen.add(trial.owner);
      add(trial.prior,trial.outcome==='same'?2:-1);
      if(trial.outcome==='edited')add(trial.kept,2);
      if(trial.outcome==='same'&&grades.has(trial.kept)){
        grades.set(trial.prior,Math.max(grades.get(trial.prior)||0,grades.get(trial.kept)));
      }
    }
    const ranked=[];
    for(const row of rows){
      const evidence=verified(row);
      if(!evidence)continue;
      const {text,direction,directionWords}=evidence.run.settings;
      const score=voiceFit(cues,text,[directionWords,direction].filter(Boolean).join(' '));
      if(score){
        const bonus=Math.max(-2,Math.min(2,weights.get(row.kept)||0));
        // A measured cue can only break a tie after intent and human feedback.
        ranked.push({row,evidence,score:score+bonus,grade:grades.get(row.kept)||0});
      }
    }
    // Ties keep the original recency order. Only probe files that could win.
    for(const {row,evidence} of ranked.sort((a,b)=>b.score-a.score||b.grade-a.grade)){
      try{if(!await evidence.available())continue;}catch{continue;}
      if(active!==scope()||!db.prepare('SELECT 1 FROM memory_voice_directions WHERE run=? AND kept=?').get(row.run,row.kept))return;
      const {direction,directionWords}=evidence.run.settings;
      return {field:'writtenDirection',value:row.kept,words:directionWords||direction,english:direction,automatic:false};
    }
  }
  return {contextKey,repeated,automatic,applied,capture,keep,recall,observation,home:(line,conditions)=>{
    const cues=voiceCues(line);
    if(cues.length)return recall(undefined,cues,conditions);
  }};
}
