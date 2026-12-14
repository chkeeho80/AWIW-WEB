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
    if(style==='suggest')suggestions[field]=row.value;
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
  return {kind,scene,shown,patch:{...patch,...(applied.length?{editDefaults:applied}:{}),
    ...(Object.keys(suggestions).length?{editSuggestions:suggestions}:{})}};
}

// The UI names the controls it touched, never the old or learned values.
// Reconstruct the exact shown draft and require the server fingerprint.
export function verifiedEdits(plan,final,fields,fingerprint){
  const info=plan.manual;
  if(!info||!Array.isArray(fields)||!fields.length||fields.length>3)return [];
  const {kind,scene,shown}=info,original={...final},edits=[];
  for(const field of new Set(fields)){
    if(typeof field!=='string'||!Object.hasOwn(shown,field)||!valid(kind,field,final[field]))continue;
    original[field]=shown[field];
    if(final[field]!==shown[field])edits.push({kind,scene,field,value:final[field]});
  }
  return fingerprint(original)===plan.hash?edits:[];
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
