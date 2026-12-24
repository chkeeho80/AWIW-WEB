import { voiceFit } from '../shared/reminique-voice-line.js';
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
    CREATE INDEX IF NOT EXISTS memory_voice_recency ON memory_voice_directions(scope,at DESC) WHERE source IS NOT NULL;
    CREATE TRIGGER IF NOT EXISTS memory_voice_epoch AFTER UPDATE OF epoch ON memory_model_control
      WHEN NEW.epoch<>OLD.epoch BEGIN DELETE FROM memory_voice_directions WHERE source IS NULL; END;`);
}
const stamp=(text,words,english)=>receiptKey([text,words,english]);
const identity=source=>receiptKey([source.runId,source.revision,source.voice.keptAt]);
function matches(row,run){
  const d=run?.settings;
  return run?.kind==='tts'&&run.status==='complete'&&run.result?.modelId==='voxcpm2'&&
    !run.referenceSource&&!run.referenceSourceId&&!d?.referenceSourceId&&!d?.lora&&d?.modelId==='voxcpm2'&&
    row.run===runKey('voice',run.id)&&row.stamp===stamp(d.text,d.directionWords||d.direction,d.direction);
}

// A committed work binds each take separately. Playback, saving a file and
// the mutable selectedJobId are never evidence of choosing a voice.
export function createVoiceDirections({open,now,scope,workMedia}){
  function capture(before,after){
    if(!isWorkspaceRequest())return;
    let active;
    for(const {item,id} of newWorkRuns('voice',before,after)){
      const s=item.snapshot,d=s.draft;
      if(s.mode!=='tts'||s.reference||d?.way!=='reader'||d.model!=='voxcpm2'||d.lora||d.directionAuthored!==true)continue;
      const words=d.direction?.trim(),english=d.english?.of===words?d.english.english:words;
      if(!words||!english||!d.text?.trim()||words.length>1000||english.length>1000||requestIntent(requestWords(words))!=='standard')continue;
      active??=scope();
      if(!active)return;
      open().prepare('INSERT OR IGNORE INTO memory_voice_directions(run,owner,stamp,scope,at) VALUES(?,?,?,?,?)')
        .run(runKey('voice',id),'w:'+keyOf('voice',item.id),stamp(d.text.trim(),words,english),active,now());
    }
  }
  function keep(source,run){
    if(!source?.runId)return;
    const db=open();
    if(!source.voice){
      db.prepare('DELETE FROM memory_voice_directions WHERE source=?').run(source.id);
      return;
    }
    if(!isWorkspaceRequest())return;
    const active=scope();
    if(!active)return;
    const row=db.prepare('SELECT * FROM memory_voice_directions WHERE run=? AND scope=? AND source IS NULL AND at>?')
      .get(runKey('voice',source.runId),active,now()-lifetime);
    if(!row||!matches(row,run))return;
    db.prepare('UPDATE memory_voice_directions SET source=?, kept=?, at=? WHERE run=?')
      .run(source.id,identity(source),now(),row.run);
  }
  async function recall(work,cues){
    if(!cues?.length)return;
    const active=scope();
    if(!active||!workMedia)return;
    const db=open();
    const rows=db.prepare('SELECT * FROM memory_voice_directions WHERE scope=? AND source IS NOT NULL AND at>? AND owner<>? ORDER BY at DESC, run')
      .all(active,now()-lifetime,'w:'+keyOf('voice',work));
    if(!rows.length)return;
    let sources;
    try{sources=await workMedia().keptDirections(rows.map(row=>row.source));}catch{return;}
    const ranked=[];
    for(const row of rows){
      const evidence=sources.get(row.source);
      if(!evidence||!matches(row,evidence.run)||!evidence.source.voice||identity(evidence.source)!==row.kept)continue;
      const {text,direction,directionWords}=evidence.run.settings;
      const score=voiceFit(cues,text,[directionWords,direction].filter(Boolean).join(' '));
      if(score)ranked.push({row,evidence,score});
    }
    // Ties keep the original recency order. Only probe files that could win.
    for(const {row,evidence} of ranked.sort((a,b)=>b.score-a.score)){
      try{if(!await evidence.available())continue;}catch{continue;}
      if(active!==scope()||!db.prepare('SELECT 1 FROM memory_voice_directions WHERE run=? AND kept=?').get(row.run,row.kept))return;
      const {direction,directionWords}=evidence.run.settings;
      return {field:'writtenDirection',value:row.kept,words:directionWords||direction,english:direction,automatic:false};
    }
  }
  return {capture,keep,recall};
}
