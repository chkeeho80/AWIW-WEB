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
export function createVoiceDirections({open,now,scope,workMedia}){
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
    }
  }
  async function recall(work,cues){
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
    const seen=new Set(),weights=new Map();
    const add=(key,n)=>weights.set(key,(weights.get(key)||0)+n);
    for(const trial of trials){
      if(seen.has(trial.owner)||!verified(trial))continue;
      seen.add(trial.owner);
      add(trial.prior,trial.outcome==='same'?2:-1);
      if(trial.outcome==='edited')add(trial.kept,2);
    }
    const ranked=[];
    for(const row of rows){
      const evidence=verified(row);
      if(!evidence)continue;
      const {text,direction,directionWords}=evidence.run.settings;
      const score=voiceFit(cues,text,[directionWords,direction].filter(Boolean).join(' '));
      if(score){
        const bonus=Math.max(-2,Math.min(2,weights.get(row.kept)||0));
        ranked.push({row,evidence,score:score+bonus});
      }
    }
    // Ties keep the original recency order. Only probe files that could win.
    for(const {row,evidence} of ranked.sort((a,b)=>b.score-a.score)){
      try{if(!await evidence.available())continue;}catch{continue;}
      if(active!==scope()||!db.prepare('SELECT 1 FROM memory_voice_directions WHERE run=? AND kept=?').get(row.run,row.kept))return;
      const {direction,directionWords}=evidence.run.settings;
      return {field:'writtenDirection',value:row.kept,words:directionWords||direction,english:direction,automatic:false};
    }
  }
  return {applied,capture,keep,recall};
}
