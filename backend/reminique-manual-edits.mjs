import { automaticTopics, duration } from './reminique-intent.mjs';
import { alignShot } from './reminique-picture.mjs';
import { HOME_VOICES } from './home-media.mjs';
import { peopleScenes, preferenceScene, sceneFor } from './reminique-scene.mjs';

export { sceneFor, sceneFor as composerScene };

// Only a change made to a displayed control counts. A generated prompt,
// provider, model download or measured file length is never an edit.
const controls={
  image:{shape:'imageShape'},
  video:{shape:'direction',seconds:'duration',generateAudio:'sound'},
  music:{seconds:'musicLength',bpm:'tempo'},
  voice:{voice:'voiceSpeaker'},
  sfx:{seconds:'sfxLength'},
};
const dayMs=86400000;
const days90=90*dayMs;
const visualScenes=['general','scenery',...peopleScenes];
const validScene=(kind,scene)=>(kind==='image'||kind==='video')?visualScenes.includes(scene):scene==='general';
const interval=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
export function valid(kind,key,value){
  if(!Object.hasOwn(controls,kind)||!Object.hasOwn(controls[kind],key))return false;
  switch(key){
    case 'seconds':return kind==='video'?interval(value,3,15):kind==='music'?interval(value,10,240):interval(value,1,30);
    case 'bpm':return Number.isInteger(value)&&interval(value,10,300);
    case 'generateAudio':return typeof value==='boolean';
    case 'shape':return ['portrait','landscape','square'].includes(value);
    case 'voice':return HOME_VOICES.some(v=>v.id===value);
  }
}
export function allowed(kind,key,blocked){
  const topic=controls[kind][key];
  if(blocked.has('medium')||blocked.has(topic))return false;
  if(key==='shape'&&blocked.has(kind==='image'?'pickedImage':'pickedVideo'))return false;
  return key!=='seconds'||!blocked.has('duration');
}

// A stated duration or tempo band can still leave an exact value open.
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

// Each edited day has one vote. Older days may corroborate a return to a
// known value, but cannot outvote a clear recent change on their own.
function preference(votes){
  const recent=votes.slice(0,7),days=recent.length,top=recent[0].value;
  const hits=top===undefined?0:recent.filter(day=>day.value===top).length;
  const stats={days,hits};
  if(days<3||top===undefined)return stats;
  const run=(start,value)=>votes[start]?.value===value&&votes[start+1]?.value===value&&votes[start+2]?.value===value;
  if(run(0,top)||hits>=days*.75)return {...stats,value:top};
  // A -> B -> A needs two new days only when both previous runs
  // were established. Alternating values and tied days cannot qualify.
  const other=votes[2].value;
  if(votes[1].value===top&&other!==undefined&&other!==top&&run(2,other)&&
    votes.some((day,i)=>i>=5&&run(i,top)))return {...stats,value:top};
  return stats;
}

// A direct choice belongs to one scene only. A plain people request may
// still use matching days from a mix of people shots (as before), never
// a habit seen only in a specific activity or a vote counted twice.
function matchingGroups(groups,kind,scene){
  if(!peopleScenes.includes(scene))return [...groups.values()];
  const selected=[];
  for(const field of Object.keys(controls[kind])){
    const get=name=>groups.get(kind+'/'+name+'/'+field);
    const exact=get(scene),parent=get('people');
    if(scene!=='people'){
      // Even one local edit takes this field out of the fallback pool.
      // Other fields still inherit established people preferences.
      if(exact)selected.push(exact);
      else if(parent)selected.push({...parent,scene,inherited:true});
      continue;
    }
    if(!parent)continue;
    if(parent.dates.size>=3){selected.push(parent);continue;}
    const candidates=peopleScenes.map(get).filter(Boolean);
    const dates=new Map(),values=new Set();
    for(const candidate of candidates)for(const [date,vote] of candidate.dates){
      for(const value of vote.counts.keys())values.add(value);
      if(!dates.has(date))dates.set(date,vote);
    }
    // Supplement sparse plain history only when every context agrees.
    if(values.size===1&&dates.size>=3){
      const newest=vote=>vote.counts.values().next().value.at;
      selected.push({...parent,dates:new Map([...dates].sort((a,b)=>newest(b[1])-newest(a[1])))});
    }else selected.push(parent);
  }
  return selected;
}

export function editHistory(db,blocked,now,filterKind,filterScene){
  if(blocked.has('medium'))return {manualEdits:[],editOutcomes:[]};
  const groups=new Map();
  const contexts=peopleScenes.includes(filterScene)?peopleScenes:[filterScene];
  const filter=filterKind?' AND kind=? AND scene IN ('+contexts.map(()=>'?').join(',')+')':'';
  const args=[now-days90,now,...(filterKind?[filterKind,...contexts]:[])];
  const query=db.prepare('SELECT kind,scene,field,value,at FROM memory_manual_edits WHERE at>? AND at<=?'+filter+' ORDER BY at DESC');
  for(const {kind,scene,field,value,at} of query.iterate(...args)){
    let parsed;
    try{parsed=JSON.parse(value)}catch{continue}
    if(!validScene(kind,scene)||!valid(kind,field,parsed)||!allowed(kind,field,blocked))continue;
    const key=kind+'/'+scene+'/'+field;
    if(!groups.has(key))groups.set(key,{kind,scene,field,topic:controls[kind][field],dates:new Map()});
    const {dates}=groups.get(key),date=new Date(at).toDateString();
    if(!dates.has(date))dates.set(date,{counts:new Map(),total:0});
    const day=dates.get(date);
    if(!day.counts.has(parsed))day.counts.set(parsed,{value:parsed,at,hits:0});
    day.counts.get(parsed).hits++;
    day.total++;
  }
  const outcomes=outcomeHistory(db,blocked,filter,args);
  const manualEdits=matchingGroups(groups,filterKind,filterScene).map(({dates,inherited,...group})=>{
    const votes=[...dates.values()].map(({counts,total})=>
      [...counts.values()].find(day=>day.hits*2>total)||{});
    const row={...group,...preference(votes)};
    if(row.value===undefined)return row;
    const reaction=context=>outcomes.get([row.kind,context,row.field,JSON.stringify(row.value)].join('/'));
    const feedback=reaction(row.scene);
    const parent=inherited&&reaction('people');
    const lastChoice=Math.max(votes[0].at,feedback?.selectedAt??0);
    // A deliberate new edit can release a hold. Automatic saves, preview
    // retention and simply waiting cannot reauthorise a corrected default.
    if(feedback?.row.paused&&lastChoice>feedback.pausedAt)feedback.row.paused=false;
    if(feedback?.row.paused||(parent?.row.paused&&lastChoice<=parent.pausedAt))row.state='paused';
    else if(lastChoice<=now-30*dayMs)row.state='dormant';
    return row;
  });
  const editOutcomes=[...outcomes.values()].map(item=>item.row).filter(row=>!filterScene||row.scene===filterScene);
  return {manualEdits,editOutcomes};
}

const unquoted=idea=>idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|「[^」]*」/g,' ');
const controlTopic=topic=>topic==='pickedVideo'?'direction':topic==='pickedImage'?'imageShape':topic;

// Resolve competing observations before they become both writer instructions
// and mandatory draft checks. An exact edit stays local even for a paid writer.
// Reserve the field in suggestion mode and during a hold too, so a broad
// trend cannot silently reapply the very setting we are only offering.
export function preferManualEdits(db,blocked,now,idea,medium,items,topics){
  let kind=medium;
  if(kind==='auto'){
    if(topics.has('imageShape'))kind='image';
    else if(topics.has('direction')||topics.has('duration'))kind='video';
    else if(topics.has('tempo'))kind='music';
    else return items;
  }
  if(!Object.hasOwn(controls,kind)||blocked.has('medium'))return items;
  const fields=Object.values(controls[kind]);
  if(!items.some(item=>!item.stated&&fields.includes(controlTopic(item.topic))))return items;
  const scene=preferenceScene(kind,idea);
  if(!scene)return items;
  const text=unquoted(idea);
  const {manualEdits}=editHistory(db,blocked,now,kind,scene);
  const reserved=new Set();
  for(const row of manualEdits){
    if(row.value===undefined){
      if(scene==='peopleDance'||scene==='peopleDialogue')reserved.add(row.topic);
      continue;
    }
    if(row.topic==='duration'&&row.value<5&&/minimax|\bh3\b|미니맥스/i.test(text))continue;
    reserved.add(row.topic);
  }
  return items.filter(item=>item.stated||!reserved.has(controlTopic(item.topic)));
}

// A fresh composer has no writer draft or output receipt. Return only
// the matching coded choices, never evidence, prompts or other scenes.
export function composerChoices(db,blocked,now,kind,idea,stated,style){
  const text=unquoted(idea);
  const open=automaticTopics(['imageShape','direction','duration','sound','tempo'],text);
  const scene=preferenceScene(kind,idea);
  if(!scene)return [];
  const {manualEdits}=editHistory(db,blocked,now,kind,scene);
  const choices=[];
  for(const {field,topic,value,state} of manualEdits){
    if(value===undefined||!allowed(kind,field,blocked))continue;
    if(field!=='voice'&&!open.has(field==='seconds'?'duration':topic))continue;
    if(!compatible(topic,stated[topic],value))continue;
    choices.push({field,value,automatic:style==='quiet'&&!state});
  }
  return choices;
}

export function manualPlan(db,blocked,now,idea,proposal,checks,task,style){
  const kind=proposal.kind||'image';
  if(!Object.hasOwn(controls,kind)||blocked.has('medium'))return;
  const text=unquoted(idea);
  const scene=preferenceScene(kind,idea);
  if(!scene)return;
  const values={},patch={},suggestions={};
  const open=automaticTopics(['imageShape','direction','duration','sound','tempo'],text);
  const {manualEdits:history}=editHistory(db,blocked,now,kind,scene);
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
    if(style==='suggest'||row.state==='paused'||row.state==='dormant')suggestions[field]=row.value;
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

function outcomeHistory(db,blocked,filter,args){
  const groups=new Map();
  const query=db.prepare("SELECT kind,scene,field,proposed,outcome,at,CASE WHEN asset GLOB 'work:canvas:*' THEN 'director' WHEN asset GLOB 'work:*' THEN 'composer' END AS origin FROM memory_edit_outcomes WHERE at>? AND at<=?"+filter+' ORDER BY at DESC');
  for(const {kind,scene,field,proposed,outcome,at,origin} of query.iterate(...args)){
    let value;
    try{value=JSON.parse(proposed)}catch{continue}
    if(!validScene(kind,scene)||!valid(kind,field,value)||!allowed(kind,field,blocked)||
      !['automatic','kept','changed','selected','revised','skipped'].includes(outcome))continue;
    const key=[kind,scene,field,JSON.stringify(value)].join('/');
    if(!groups.has(key))groups.set(key,{kind,scene,field,topic:controls[kind][field],value,
      automatic:0,kept:0,changed:0,selected:0,revised:0,skipped:0,dates:new Map()});
    const row=groups.get(key);
    row[outcome]++;
    if(origin){
      row[origin]??={};
      row[origin][outcome]=(row[origin][outcome]||0)+1;
    }
    if(outcome==='automatic'||outcome==='skipped')continue;
    const date=new Date(at).toDateString();
    if(!row.dates.has(date))row.dates.set(date,{changes:0,selections:0,kept:0});
    const day=row.dates.get(date);
    // Rows are newest first. A later preview must not move the time of
    // an earlier explicit selection or correction on the same day.
    if(outcome==='selected'){
      day.selections++;
      day.selectedAt??=at;
    }else if(outcome==='kept')day.kept++;
    else{
      day.changes++;
      day.changedAt??=at;
    }
  }
  const results=new Map();
  for(const [key,{dates,...row}] of groups){
    // Replay the observed days in order. Once two recent days favour
    // corrections, require fresh affirmative evidence for this exact value.
    let previous,pausedAt=0,selectedAt=0;
    for(const day of [...dates.values()].reverse()){
      const corrected=day.changes>day.kept+day.selections;
      if(corrected&&previous!==undefined&&day.changedAt-previous<14*dayMs)pausedAt=day.changedAt;
      if(day.selections>day.changes){
        selectedAt=day.selectedAt;
        pausedAt=0;
      }
      previous=corrected?day.changedAt:undefined;
    }
    row.paused=!!pausedAt;
    results.set(key,{row,pausedAt,selectedAt});
  }
  return results;
}
