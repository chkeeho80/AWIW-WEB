import { automaticTopics, duration } from './reminique-intent.mjs';
import { alignShot } from './reminique-picture.mjs';
import { HOME_VOICES } from './home-media.mjs';

// Only a change made to a displayed control counts. A generated prompt,
// provider, model download or measured file length is never an edit.
const controls={
  image:{shape:'imageShape'},
  video:{shape:'direction',seconds:'duration',generateAudio:'sound'},
  music:{seconds:'musicLength',bpm:'tempo'},
  voice:{voice:'voiceSpeaker'},
  sfx:{seconds:'sfxLength'},
};
const days90=90*86400000;
const scenes=['general','scenery','people'];
const interval=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
function valid(kind,key,value){
  if(!Object.hasOwn(controls,kind)||!Object.hasOwn(controls[kind],key))return false;
  switch(key){
    case 'seconds':return kind==='video'?interval(value,3,15):kind==='music'?interval(value,10,240):interval(value,1,30);
    case 'bpm':return Number.isInteger(value)&&interval(value,10,300);
    case 'generateAudio':return typeof value==='boolean';
    case 'shape':return ['portrait','landscape','square'].includes(value);
    case 'voice':return HOME_VOICES.some(v=>v.id===value);
  }
}
function sceneFor(kind,text){
  if(kind!=='image'&&kind!=='video')return 'general';
  if(/인물|초상|셀카|여자|남자|여성|남성|사람이|댄스|\b(?:person|people|woman|man|dancer|selfie|headshot)\b/i.test(text))return 'people';
  return /풍경|경치|자연경관|전경|야경|\b(?:scenery|landscape|cityscape|seascape|panorama)\b/i.test(text)?'scenery':'general';
}
function allowed(kind,key,blocked){
  const topic=controls[kind][key];
  if(blocked.has('medium')||blocked.has(topic))return false;
  if(key==='shape'&&blocked.has(kind==='image'?'pickedImage':'pickedVideo'))return false;
  return key!=='seconds'||!blocked.has('duration');
}

// A remembered duration or tempo band can still leave an exact value open.
// Never contradict a constraint already applied by the workspace.
function compatible(topic,prior,value){
  if(prior==null)return true;
  if(topic==='duration')return prior===(value<=6?'short':value<=10?'mediumLength':'long');
  if(topic==='tempo')return prior===(value<90?'slow':value<130?'moderate':'fast');
  return false;
}

export function setupManualEdits(db){
  db.exec("CREATE TABLE IF NOT EXISTS memory_manual_edits("+
    "asset TEXT NOT NULL,kind TEXT NOT NULL,scene TEXT NOT NULL,field TEXT NOT NULL,"+
    "value TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(asset,field)) WITHOUT ROWID;"+
    "CREATE INDEX IF NOT EXISTS memory_manual_age ON memory_manual_edits(at);"+
    "CREATE TRIGGER IF NOT EXISTS memory_forget_manual AFTER INSERT ON excluded BEGIN "+
      "DELETE FROM memory_manual_edits WHERE asset=NEW.asset; END;");
  db.exec(`CREATE TABLE IF NOT EXISTS memory_edit_outcomes(
    asset TEXT NOT NULL, kind TEXT NOT NULL, scene TEXT NOT NULL, field TEXT NOT NULL,
    proposed TEXT NOT NULL, outcome TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY(asset,field)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_edit_outcome_age ON memory_edit_outcomes(at);
    CREATE TRIGGER IF NOT EXISTS memory_forget_edit_outcome AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_edit_outcomes WHERE asset=NEW.asset;
    END;`);
}

export function manualHistory(db,blocked,now){
  if(blocked.has('medium'))return [];
  const groups=new Map();
  const query=db.prepare('SELECT kind,scene,field,value,at FROM memory_manual_edits WHERE at>? AND at<=? ORDER BY at DESC');
  for(const {kind,scene,field,value,at} of query.iterate(now-days90,now)){
    let parsed;
    try{parsed=JSON.parse(value)}catch{continue}
    if(!scenes.includes(scene)||!valid(kind,field,parsed)||!allowed(kind,field,blocked))continue;
    const key=kind+'/'+scene+'/'+field;
    if(!groups.has(key))groups.set(key,{kind,scene,field,topic:controls[kind][field],dates:new Map()});
    const {dates}=groups.get(key),date=new Date(at).toDateString();
    if(!dates.has(date)&&dates.size>=7)continue;
    if(!dates.has(date))dates.set(date,[]);
    dates.get(date).push(parsed);
  }
  return [...groups.values()].map(({dates,...group})=>{
    // A tied day cannot elect a preference. A new contradictory day
    // suspends the old choice immediately, without picking its opposite.
    const votes=[...dates.values()].map(day=>{
      const counts=new Map();
      for(const value of day)counts.set(value,(counts.get(value)||0)+1);
      return [...counts].find(([,hits])=>hits*2>day.length)?.[0];
    });
    const top=votes[0],days=votes.length;
    const hits=top===undefined?0:votes.filter(v=>v===top).length;
    return {...group,days,hits,...(days>=3&&hits>=days*.75?{value:top}:{})};
  });
}

export function manualPlan(db,blocked,now,idea,proposal,checks,task,style){
  const kind=proposal.kind||'image';
  if(!Object.hasOwn(controls,kind)||blocked.has('medium'))return;
  const text=idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|「[^」]*」/g,' ');
  const scene=sceneFor(kind,text),values={},patch={},suggestions={};
  const open=automaticTopics(['imageShape','direction','duration','sound','tempo'],text);
  const history=manualHistory(db,blocked,now);
  const pauses=history.some(r=>r.kind===kind&&r.scene===scene&&r.value!==undefined)?
    editOutcomes(db,blocked,now,kind,scene).filter(r=>r.paused):[];
  for(const [field,topic] of Object.entries(controls[kind])){
    if(!allowed(kind,field,blocked))continue;
    if(field==='seconds'&&kind==='music'&&proposal.lyrics?.trim())continue;
    if(field==='seconds'&&duration.test(text))continue;
    if(field==='voice'&&task?.task!=='home-voice')continue;
    if(field!=='voice'&&!open.has(field==='seconds'?'duration':topic))continue;
    const prior=field==='generateAudio'?task?.localSound:task?.defaults?.[topic];
    if(prior==null&&checks.some(c=>c.topic===topic))continue;
    if(!valid(kind,field,proposal[field])&&!(field==='bpm'&&proposal.bpm==null))continue;
    values[field]=proposal[field];
    const row=history.find(r=>r.kind===kind&&r.scene===scene&&r.field===field);
    if(row?.value===undefined||row.value===proposal[field]||!compatible(topic,prior,row.value))continue;
    if(kind==='video'&&proposal.model==='minimax-h3'&&field==='seconds'&&row.value<5)continue;
    if(style==='suggest'||pauses.some(r=>r.field===field&&r.value===row.value))suggestions[field]=row.value;
    else patch[field]=row.value;
  }
  if(!Object.keys(values).length)return;
  const applied=Object.keys(patch);
  if(patch.shape){
    const aligned=alignShot(text,proposal.prompt,patch.shape);
    if(aligned.length<=4000)patch.prompt=aligned;
  }
  const shown={...values};
  for(const key of applied)shown[key]=patch[key];
  // The receipt keeps only coded fields. Don't retain a reference to any
  // mutable response object or the prompt adjusted for image framing.
  return {kind,scene,shown,applied:[...applied],suggested:{...suggestions},patch:{...patch,...(applied.length?{editDefaults:applied}:{}),
    ...(Object.keys(suggestions).length?{editSuggestions:suggestions}:{})}};
}

// The UI names the controls it touched, never the old or learned values.
// Reconstruct the exact shown draft and require the server fingerprint.
export function verifiedEdits(plan,final,fields=[],fingerprint,reviewed){
  const info=plan.manual;
  const none={edits:[],outcomes:[]};
  if(!info||!Array.isArray(fields)||fields.length>3)return none;
  const {kind,scene,shown,applied,suggested}=info,original={...final},edits=[],outcomes=[];
  // Absent means no preview. An empty list means the controls were shown
  // but no suggestion button was used. Never trust client-supplied scores.
  if(reviewed!==undefined&&(!Array.isArray(reviewed)||reviewed.length>3||
    reviewed.some(key=>typeof key!=='string'||!Object.hasOwn(suggested,key))))return none;
  for(const field of new Set(fields)){
    if(typeof field!=='string'||!Object.hasOwn(shown,field)||!valid(kind,field,final[field]))continue;
    original[field]=shown[field];
    if(final[field]!==shown[field]&&!(reviewed?.includes(field)&&final[field]===suggested[field]))
      edits.push({kind,scene,field,value:final[field]});
  }
  if(fingerprint(original)!==plan.hash)return none;
  for(const field of applied){
    const value=shown[field];
    const outcome=final[field]!==value?'changed':reviewed?'kept':'automatic';
    outcomes.push({kind,scene,field,value,outcome});
  }
  if(reviewed)for(const [field,value] of Object.entries(suggested)){
    const picked=reviewed.includes(field);
    // When a person types the same value manually, record the edit without
    // claiming a button click. A bypassed option is not a negative vote.
    if(!picked&&final[field]===value)continue;
    const outcome=!picked?'skipped':final[field]===value?'selected':'revised';
    outcomes.push({kind,scene,field,value,outcome});
  }
  return {edits,outcomes};
}

export function storeManualEdits(db,asset,edits,blocked,now){
  if(!edits.length)return 0;
  const insert=db.prepare('INSERT OR IGNORE INTO memory_manual_edits(asset,kind,scene,field,value,at) '+
    'SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE asset=?)');
  let added=0;
  for(const {kind,scene,field,value} of edits){
    if(allowed(kind,field,blocked))added+=insert.run(asset,kind,scene,field,JSON.stringify(value),now,asset).changes;
  }
  return added;
}

// Outcomes are observations of an intervention, never extra preference votes.
export function storeEditOutcomes(db,asset,rows,blocked,now){
  if(!rows.length)return 0;
  const insert=db.prepare(`INSERT OR IGNORE INTO memory_edit_outcomes(asset,kind,scene,field,proposed,outcome,at)
    SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE asset=?)`);
  let added=0;
  for(const {kind,scene,field,value,outcome} of rows){
    if(allowed(kind,field,blocked))
      added+=insert.run(asset,kind,scene,field,JSON.stringify(value),outcome,now,asset).changes;
  }
  return added;
}

const dayMs=86400000;
export function editOutcomes(db,blocked,now,filterKind,filterScene){
  if(blocked.has('medium'))return [];
  const groups=new Map();
  const filter=filterKind?' AND kind=? AND scene=?':'';
  const query=db.prepare('SELECT kind,scene,field,proposed,outcome,at FROM memory_edit_outcomes WHERE at>? AND at<=?'+filter+' ORDER BY at DESC');
  for(const {kind,scene,field,proposed,outcome,at} of query.iterate(now-days90,now,...(filterKind?[filterKind,filterScene]:[]))){
    let value;
    try{value=JSON.parse(proposed)}catch{continue}
    if(!scenes.includes(scene)||!valid(kind,field,value)||!allowed(kind,field,blocked)||
      !['automatic','kept','changed','selected','revised','skipped'].includes(outcome))continue;
    const key=[kind,scene,field,proposed].join('/');
    if(!groups.has(key))groups.set(key,{kind,scene,field,topic:controls[kind][field],value,
      automatic:0,kept:0,changed:0,selected:0,revised:0,skipped:0,dates:new Map()});
    const row=groups.get(key);
    row[outcome]++;
    if(outcome==='automatic'||outcome==='skipped')continue;
    const date=new Date(at).toDateString();
    if(!row.dates.has(date)&&row.dates.size<2)row.dates.set(date,{at,balance:0});
    const vote=row.dates.get(date);
    if(vote)vote.balance+=outcome==='changed'||outcome==='revised'?1:-1;
  }
  return [...groups.values()].map(({dates,...row})=>{
    // Two separate correction-majority days temporarily demote this exact
    // automatic value to an option. Never resurrect a suspended preference.
    const [latest,previous]=dates.values();
    const paused=!!previous&&latest.balance>0&&previous.balance>0&&
      previous.at>latest.at-14*dayMs&&latest.at>now-7*dayMs;
    return {...row,paused};
  });
}
