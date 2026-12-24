import { rememberedDial } from '../shared/voice-direction.js';
import { localDay } from '../shared/local-day.js';
import { isExpression } from '../shared/reminique-expression-fields.js';
import { expressionHints } from './reminique-expression.mjs';
import { useSuggestions } from './reminique-use-patterns.mjs';
import { linkedRunSql, setupResultFeedback } from './reminique-result-feedback.mjs';
import { knownSettings, setupEditUnits, combinationReader, conditionalEdits } from './reminique-combinations.mjs';
import { automaticTopics, duration } from './reminique-intent.mjs';
import { alignShot } from './reminique-picture.mjs';
import { HOME_VOICES } from './home-media.mjs';
import { peopleScenes, sceneFor } from './reminique-scene.mjs';
import { contextOf, knownGenre, preferenceContext, projectOf, splitContext } from './reminique-preference-scope.mjs';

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
function validScene(kind,context){
  const [scene]=splitContext(context);
  return knownGenre(kind,context)&&(['image','video'].includes(kind)?visualScenes.includes(scene):scene==='general');
}
const interval=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
export function valid(kind,key,value){
  if(!Object.hasOwn(controls,kind)||!Object.hasOwn(controls[kind],key))return false;
  switch(key){
    case 'seconds':return kind==='video'?interval(value,3,15):kind==='music'?interval(value,10,240):interval(value,1,30);
    case 'bpm':return Number.isInteger(value)&&interval(value,10,300);
    case 'generateAudio':return typeof value==='boolean';
    case 'shape':return ['portrait','landscape','square'].includes(value);
    case 'voice':return !!rememberedDial(value)||HOME_VOICES.some(v=>v.id===value);
  }
}
export function allowed(kind,key,blocked){
  // One setting belongs to one medium. "duration" describes video only.
  if(!Object.hasOwn(controls,kind)||!Object.hasOwn(controls[kind],key))return false;
  if(kind==='sfx'&&blocked.has('sfxSource'))return false;
  if(kind==='voice'&&['voiceRequest','voiceTone','voicePace','sound','voiceSignal'].some(t=>blocked.has(t)))return false;
  if(blocked.has('legacyEdits')||blocked.has(controls[kind][key]))return false;
  if(key==='seconds'&&blocked.has('legacySeconds'))return false;
  return key!=='shape'||!blocked.has(kind==='image'?'pickedImage':'pickedVideo');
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
  // Daily edits and scoped feedback have distinct asset suffixes. Retain
  // only the saved layout number, never a second copy of the card.
  db.exec(`CREATE TABLE IF NOT EXISTS memory_canvas_evidence(
    asset TEXT NOT NULL,field TEXT NOT NULL,revision INTEGER NOT NULL,
    PRIMARY KEY(asset,field)) WITHOUT ROWID;`);
  for(const table of ['memory_manual_edits','memory_edit_outcomes']){
    db.exec(`CREATE TRIGGER IF NOT EXISTS forget_canvas_${table} AFTER DELETE ON ${table}
      BEGIN DELETE FROM memory_canvas_evidence WHERE asset=OLD.asset AND field=OLD.field; END;`);
  }
  // One summary per card, control and local day. A return remains an
  // observation even when there is no preference left to count.
  db.exec(`CREATE TABLE IF NOT EXISTS memory_canvas_trials(
    asset TEXT NOT NULL,field TEXT NOT NULL,unit TEXT NOT NULL,scene TEXT NOT NULL,
    origin TEXT NOT NULL,dayOrigin TEXT NOT NULL,latest TEXT NOT NULL,steps INTEGER NOT NULL,
    firstRevision INTEGER NOT NULL,revision INTEGER NOT NULL,at INTEGER NOT NULL,influence TEXT,
    PRIMARY KEY(asset,field)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_canvas_trial_age ON memory_canvas_trials(at);
    CREATE TRIGGER IF NOT EXISTS memory_forget_trial AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_canvas_trials WHERE asset=NEW.asset;
    END;`);
  if(!db.prepare("PRAGMA table_info(memory_canvas_trials)").all().some(c=>c.name==='influence')){
    // Older forecasts recorded possible exposure without the actual offer.
    // Preserve the edit, but never certify it as an independent preference.
    db.exec('SAVEPOINT classify_canvas');
    try{
      db.exec('ALTER TABLE memory_canvas_trials ADD COLUMN influence TEXT');
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='memory_canvas_forecasts'").get()){
        db.exec(`UPDATE memory_canvas_trials AS t SET influence='unknown' WHERE EXISTS(
          SELECT 1 FROM memory_canvas_forecasts f WHERE f.observed=t.asset AND f.field=t.field AND f.exposed=1)`);
      }
      db.exec('RELEASE classify_canvas');
    }catch(error){db.exec('ROLLBACK TO classify_canvas; RELEASE classify_canvas');throw error;}
  }
  setupEditUnits(db);
  setupResultFeedback(db);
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
function matchingGroups(groups,kind,context){
  if(!context)return [...groups.values()];
  const [scene,genre]=splitContext(context);
  if(!peopleScenes.includes(scene))return [...groups.values()];
  const selected=[];
  for(const field of Object.keys(controls[kind])){
    const get=name=>groups.get(kind+'/'+contextOf(name,genre)+'/'+field);
    const exact=get(scene),parent=get('people');
    if(scene!=='people'){
      // Even one local edit takes this field out of the fallback pool.
      // Other fields still inherit established people preferences.
      if(exact)selected.push(exact);
      else if(parent)selected.push({...parent,scene:context,inherited:true});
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

// Cards on one board have one collective vote each day. A tie inside that
// project contributes no direction, even when many shots were edited.
function dailyChoices(dates,project){
  return [...dates.values()].flatMap(({projects})=>{
    if(project&&!projects.has(project))return [];
    const counts=new Map();
    for(const [id,{counts:choices,total}] of projects){
      if(project&&id!==project)continue;
      const best=[...choices.values()].find(c=>c.hits*2>total);
      if(!best)continue;
      const {value,at}=best;
      if(!counts.has(value))counts.set(value,{value,at,works:new Set()});
      counts.get(value).works.add(id);
    }
    const size=project?1:projects.size;
    return [[...counts.values()].find(c=>c.works.size*2>size)||{}];
  });
}

function choose(dates,project){
  const local=project?dailyChoices(dates,project):[];
  const personal=dailyChoices(dates);
  if(local.length){
    const setting=preference(local);
    if(setting.value!==undefined)return {setting,at:local[0].at,local:true};
  }
  // A run in one work cannot replace a preference corroborated elsewhere.
  // Keep mixed days undecided and keep the seven-day rule for shared values.
  const support=new Map();
  for(const vote of personal){
    if(!vote.works)continue;
    if(!support.has(vote.value))support.set(vote.value,{days:0,works:new Set()});
    const tally=support.get(vote.value);
    tally.days++;
    for(const id of vote.works)tally.works.add(id);
  }
  const shared=personal.filter(v=>{
    const tally=support.get(v.value);
    // One new conflicting choice still puts a common default on hold.
    // Repeated choices confined to the same work belong to that work.
    return !tally||tally.days<3||tally.works.size>=2;
  });
  const setting=shared.length?preference(shared):{};
  if(setting.value!==undefined){
    const recent=shared.slice(0,7).filter(v=>v.value===setting.value);
    if(new Set(recent.flatMap(v=>[...v.works])).size>=2 &&
        (!local.length||local[0].value===setting.value))return {setting,at:shared[0].at};
  }
  const stats=preference(personal);
  if(stats.value!==undefined){
    stats.workValue=stats.value;
    delete stats.value;
    stats.singleWork=true;
  }
  return {setting:stats};
}

function summaryContext(row){
  const [scene,genre]=splitContext(row.scene);
  return genre?{...row,scene,genre}:row;
}

function recordVote(dates,id,at,parsed){
  const date=localDay(at);
  if(!dates.has(date))dates.set(date,{counts:new Map(),projects:new Map()});
  const {counts,projects}=dates.get(date);
  if(!counts.has(parsed))counts.set(parsed,{at});
  if(!projects.has(id))projects.set(id,{counts:new Map(),total:0});
  const day=projects.get(id);
  if(!day.counts.has(parsed))day.counts.set(parsed,{value:parsed,at,hits:0});
  day.counts.get(parsed).hits++;
  day.total++;
}

export function canvasVote(rows){
  if(rows.length<3)return;
  const dates=new Map();
  for(const row of rows)recordVote(dates,row.project,row.at,row.value);
  return choose(dates).setting.value;
}

export function editHistory(db,blocked,now,filterKind,filterScene,project,known={},readUses){
  // A direct setting is independent of the output-type preference.
  // Keep inferred combinations and reuse patterns off when it is excluded.
  const infer=!blocked.has('medium');
  const groups=new Map();
  const [subject,genre]=filterScene?splitContext(filterScene):[];
  const contexts=peopleScenes.includes(subject)?peopleScenes.map(s=>contextOf(s,genre)):[filterScene];
  const filter=filterKind?' AND kind=? AND scene IN ('+contexts.map(()=>'?').join(',')+')':'';
  const args=[now-days90,now,...(filterKind?[filterKind,...contexts]:[])];
  const pairs=combinationReader(!filterKind,known,recordVote);
  const query=db.prepare('SELECT asset,unit,kind,scene,field,value,at FROM memory_manual_edits '+
    'LEFT JOIN memory_edit_units USING(asset,field) WHERE at>? AND at<=?'+filter+
    ` AND NOT EXISTS(SELECT 1 FROM memory_canvas_trials t WHERE t.asset=memory_manual_edits.asset
      AND t.field=memory_manual_edits.field AND t.influence IN ('matched','unknown')) ORDER BY at DESC`);
  for(const {asset,unit,kind,scene,field,value,at} of query.iterate(...args)){
    const id=projectOf(asset);
    if(!id)continue;
    let parsed;
    try{parsed=JSON.parse(value)}catch{continue}
    if(!validScene(kind,scene)||!valid(kind,field,parsed)||!allowed(kind,field,blocked))continue;
    const key=kind+'/'+scene+'/'+field;
    if(!groups.has(key))groups.set(key,{kind,scene,field,topic:controls[kind][field],dates:new Map()});
    recordVote(groups.get(key).dates,id,at,parsed);
    if(infer&&(!filterKind||scene===filterScene))pairs.note({asset,unit,id,kind,scene,field,value:parsed,at});
  }
  const outcomes=outcomeHistory(db,blocked,filter,args,project,now);
  function assess({dates,inherited,...group}){
    const {setting,at,local}=choose(dates,project);
    const row={...group,...setting,topic:controls[group.kind][group.field]};
    if(local)row.local=true;
    if(row.value===undefined){
      // A still-thin pair should not suppress an established default when
      // every observation agrees with it.
      if(filterKind&&group.given&&setting.days<3){
        const observed=new Set([...dates.values()].flatMap(day=>[...day.counts.keys()]));
        if(observed.size===1)row.agreesWith=observed.values().next().value;
      }
      return row;
    }
    const reaction=context=>outcomes.get([row.kind,context,row.field,JSON.stringify(row.value)].join('/'));
    const feedback=reaction(row.scene);
    const parent=inherited&&reaction(contextOf('people',genre));
    const lastChoice=Math.max(at,feedback?.selectedAt??0);
    // A deliberate new edit can release a hold. Automatic saves, preview
    // retention and simply waiting cannot reauthorise a corrected default.
    const paused=feedback?.row.paused&&lastChoice<=feedback.pausedAt;
    if(!group.given&&feedback?.row.paused&&!paused)feedback.row.paused=false;
    // A result-specific request to ask first survives an ordinary preview
    // selection. A fresh manual edit or a new result response can release it.
    if((feedback?.askAt&&feedback.askAt>=at)||(parent?.askAt&&parent.askAt>=at))row.state='ask';
    else if(paused||(parent?.row.paused&&lastChoice<=parent.pausedAt))row.state='paused';
    else if(lastChoice<=now-30*dayMs)row.state='dormant';
    return row;
  }
  const manualEdits=matchingGroups(groups,filterKind,filterScene).map(assess);
  const combinations=[...pairs.groups.values()].map(assess);
  const editOutcomes=[...outcomes.values()].map(item=>item.row).filter(row=>!filterScene||row.scene===filterScene);
  const choices=filterKind?conditionalEdits(manualEdits,combinations):manualEdits;
  const uses=infer&&readUses?.(db,blocked,now,filterKind,filterScene)||[];
  const patterns=uses.filter(r=>!isExpression(r.field)),expressionPatterns=uses.filter(r=>isExpression(r.field));
  const suggestions=useSuggestions(patterns,choices,groups,outcomes,controls);
  if(filterKind)return {usePatterns:patterns,manualEdits:[...suggestions,...choices.filter(row=>!suggestions.some(s=>s.field===row.field))],editOutcomes,expressionPatterns};
  const confirmed=combinations.filter(c=>c.value!==undefined&&!c.state).map(summaryContext);
  return {manualEdits:manualEdits.map(summaryContext),editOutcomes:editOutcomes.map(summaryContext),
    ...(expressionPatterns.length?{expressionPatterns:expressionPatterns.map(summaryContext)}:{}),
    ...(patterns.length?{usePatterns:patterns.map(summaryContext)}:{}),
    ...(confirmed.length?{combinations:confirmed}:{})};
}

const unquoted=idea=>idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|「[^」]*」/g,' ');
const controlTopic=topic=>topic==='pickedVideo'?'direction':topic==='pickedImage'?'imageShape':topic;

// Resolve competing observations before they become both writer instructions
// and mandatory draft checks. An exact edit stays local even for a paid writer.
// Reserve the field in suggestion mode and during a hold too, so a broad
// trend cannot silently reapply the very setting we are only offering.
export function preferManualEdits(db,blocked,now,idea,medium,items,topics,readUses){
  let kind=medium;
  if(kind==='auto'){
    if(topics.has('imageShape'))kind='image';
    else if(topics.has('direction')||topics.has('duration'))kind='video';
    else if(topics.has('tempo'))kind='music';
    else return items;
  }
  if(!Object.hasOwn(controls,kind))return items;
  const fields=Object.values(controls[kind]);
  if(!items.some(item=>!item.stated&&fields.includes(controlTopic(item.topic))))return items;
  const scene=preferenceContext(kind,idea);
  if(!scene)return items;
  const text=unquoted(idea);
  const {manualEdits}=editHistory(db,blocked,now,kind,scene,undefined,knownSettings(kind,idea),readUses);
  const reserved=new Set();
  for(const row of manualEdits){
    if(row.value===undefined){
      if(row.singleWork||['peopleDance','peopleDialogue'].includes(splitContext(scene)[0]))reserved.add(row.topic);
      continue;
    }
    if(row.topic==='duration'&&row.value<5&&/minimax|\bh3\b|미니맥스/i.test(text))continue;
    reserved.add(row.topic);
  }
  return items.filter(item=>item.stated||!reserved.has(controlTopic(item.topic)));
}

// A fresh composer has no writer draft or output receipt. Return only
// the matching coded choices, never evidence, prompts or other scenes.
export function composerChoices(db,blocked,now,kind,idea,stated,style,project,fixed={},readUses,includeExpressions=false,edits=[],meaning){
  const text=unquoted(idea);
  const open=automaticTopics(['imageShape','direction','duration','sound','tempo'],text);
  const scene=preferenceContext(kind,idea);
  if(!scene)return [];
  const known=knownSettings(kind,idea,fixed);
  const direct=editHistory(db,blocked,now,kind,scene,project,known,readUses);
  // A hold, correction, weak or competing pattern in the actual context
  // must not become permission to seek a different answer elsewhere.
  if(meaning&&(direct.manualEdits.length||direct.editOutcomes.length||direct.expressionPatterns.length||direct.usePatterns.length))return [];
  const {manualEdits,expressionPatterns}=meaning?
    editHistory(db,blocked,now,kind,meaning,project,known,readUses):direct;
  const choices=[];
  for(const {field,topic,value,state} of manualEdits){
    if(meaning&&state!=='observed')continue;
    if(Object.hasOwn(fixed,field)||value===undefined||!allowed(kind,field,blocked))continue;
    if(field!=='voice'&&!open.has(field==='seconds'?'duration':topic))continue;
    if(!compatible(topic,stated[topic],value))continue;
    choices.push({field,value,automatic:field!=='voice'&&style==='quiet'&&!state});
  }
  if(kind==='image'&&includeExpressions&&!meaning&&allowed(kind,'shape',blocked)&&!blocked.has('medium')&&
      !Object.hasOwn(fixed,'shape')&&open.has('imageShape')&&stated.imageShape==null&&
      !manualEdits.length&&!direct.editOutcomes.length&&!direct.usePatterns.length){
    const shape=edits.find(row=>row.field==='imageShape'&&row.state==='suggest');
    if(shape)choices.push({field:'shape',value:shape.value,automatic:false});
  }
  if(includeExpressions&&!meaning){
    const draft=kind==='image'?{kind,prompt:idea}:{kind};
    choices.push(...expressionHints([...expressionPatterns,...edits],kind,idea,draft,blocked,stated));
  }
  return choices;
}

export function manualPlan(db,blocked,now,idea,proposal,checks,task,style,readUses,original=false){
  const kind=proposal.kind||'image';
  if(!Object.hasOwn(controls,kind))return;
  const text=unquoted(idea);
  const scene=preferenceContext(kind,idea);
  if(!scene)return;
  const values={},validationOnly={},patch={},suggestions={};
  const open=automaticTopics(['imageShape','direction','duration','sound','tempo'],text);
  const {manualEdits:history,expressionPatterns}=editHistory(db,blocked,now,kind,scene,undefined,knownSettings(kind,idea),readUses);
  for(const [field,topic] of Object.entries(controls[kind])){
    // A blank BPM control is editable too, including when tempo is excluded.
    if(!valid(kind,field,proposal[field])&&!(field==='bpm'&&proposal.bpm==null))continue;
    if(!allowed(kind,field,blocked)){
      // Only the server's original control value can restore the fingerprint.
      // Never put an excluded field in shown, suggestions or observations.
      validationOnly[field]=proposal[field];
      continue;
    }
    if(field==='seconds'&&kind==='music'&&proposal.lyrics?.trim())continue;
    if(field==='seconds'&&duration.test(text))continue;
    if(field==='voice'&&task?.task!=='home-voice')continue;
    if(field!=='voice'&&!open.has(field==='seconds'?'duration':topic))continue;
    const prior=field==='generateAudio'?task?.localSound:task?.defaults?.[topic];
    if(prior==null&&checks.some(c=>c.topic===topic))continue;
    values[field]=proposal[field];
    const row=history.find(r=>r.kind===kind&&r.scene===scene&&r.field===field);
    // An unassisted draft has no writer to correct. Only offer a verified
    // pattern of repeat use and never inherit a writer's corrections.
    if(original&&row?.state!=='observed')continue;
    if(row?.value===undefined||row.value===proposal[field]||!compatible(topic,prior,row.value))continue;
    if(kind==='video'&&proposal.model==='minimax-h3'&&field==='seconds'&&row.value<5)continue;
    if(style==='suggest'||row.state)suggestions[field]=row.value;
    else patch[field]=row.value;
  }
  if(!Object.keys(values).length&&!expressionPatterns?.length)return;
  const applied=Object.keys(patch);
  if(patch.shape){
    const aligned=alignShot(text,proposal.prompt,patch.shape);
    if(aligned.length<=4000)patch.prompt=aligned;
  }
  const shown={...values};
  for(const key of applied)shown[key]=patch[key];
  // The receipt keeps only coded fields. Don't retain a reference to any
  // mutable response object or the prompt adjusted for image framing.
  const hints=original?[]:expressionHints(expressionPatterns,kind,idea,{...proposal,...patch},blocked,task.defaults);
  return {kind,scene,hints,shown,validationOnly,applied:[...applied],suggested:{...suggestions},patch:{...patch,...(applied.length?{editDefaults:applied}:{}),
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
    if(typeof field!=='string'||!valid(kind,field,final[field]))continue;
    if(Object.hasOwn(info.validationOnly??{},field)){
      original[field]=info.validationOnly[field];
      continue;
    }
    if(!Object.hasOwn(shown,field))continue;
    original[field]=shown[field];
    if(!info.original&&final[field]!==shown[field]&&!(reviewed?.includes(field)&&final[field]===suggested[field]))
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
  // Include unedited controls only for later comparison with an independently
  // measured file. Neither a proposed value nor a save is a positive signal.
  const observed=Object.keys(shown).filter(field=>valid(kind,field,final[field]))
    .map(field=>({kind,scene,field,value:final[field]}));
  return {edits,outcomes,observed,verified:true};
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
export function storeEditOutcomes(db,asset,rows,blocked,now,onInsert){
  if(!rows.length)return 0;
  const insert=db.prepare(`INSERT OR IGNORE INTO memory_edit_outcomes(asset,kind,scene,field,proposed,outcome,at)
    SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE asset=?)`);
  let added=0;
  for(const row of rows){
    const {kind,scene,field,value,outcome}=row;
    if(allowed(kind,field,blocked)&&insert.run(asset,kind,scene,field,JSON.stringify(value),outcome,now,asset).changes){
      added++;
      onInsert?.(row);
    }
  }
  return added;
}

function outcomeHistory(db,blocked,filter,args,project,now){
  const groups=new Map();
  // Count the proposal once even when it reached several distinct outputs.
  const linked=db.prepare(`SELECT delivery,reused,picked,choice,responded,r.accepted FROM memory_result_links l
    JOIN memory_result_feedback USING(asset,field)
    ${linkedRunSql}
    WHERE l.owner=? AND l.field=?`);
  const query=db.prepare(`SELECT asset,kind,scene,field,proposed,outcome,at,delivery,reused,picked,choice,responded,
    CASE WHEN asset GLOB 'work:canvas:*' THEN 'director' WHEN asset GLOB 'work:*' THEN 'composer' END AS origin
    FROM memory_edit_outcomes LEFT JOIN memory_result_feedback USING(asset,field)
    WHERE at>? AND at<=?`+filter+' ORDER BY at DESC');
  for(const observation of query.iterate(...args)){
    const {asset,kind,scene,field,proposed,outcome,at,origin}=observation;
    let value;
    try{value=JSON.parse(proposed)}catch{continue}
    if(!validScene(kind,scene)||!valid(kind,field,value)||!allowed(kind,field,blocked)||
      !['automatic','kept','changed','selected','revised','skipped'].includes(outcome))continue;
    const key=[kind,scene,field,JSON.stringify(value)].join('/');
    if(!groups.has(key))groups.set(key,{kind,scene,field,topic:controls[kind][field],value,
      automatic:0,kept:0,changed:0,selected:0,revised:0,skipped:0,dates:new Map()});
    const row=groups.get(key);
    row[outcome]++;
    const outputs=linked.all(asset,field);
    if(!origin)outputs.push(observation);
    for(const {delivery,reused,picked,choice,responded,accepted} of outputs){
      if(accepted!=null&&accepted<=now-days90)continue;
      if(!delivery||kind==='voice'&&blocked.has('voiceRequest'))continue;
      const result=row.results??={match:0,different:0,uncertain:0,reused:0,picked:0,again:0,ask:0};
      result[delivery]++;
      result.reused+=reused;
      result.picked+=picked;
      if(choice&&responded>=(accepted??at)&&responded<=now){
        result[choice]++;
        // Retain the historical answer without overriding a later correction.
        if(responded>=at&&(!row.latest||responded>row.latest.at||responded===row.latest.at&&choice==='ask'))
          row.latest={at:responded,choice};
      }
    }
    if(origin){
      row[origin]??={};
      row[origin][outcome]=(row[origin][outcome]||0)+1;
    }
    const id=projectOf(asset);
    if(!id||outcome==='automatic'||outcome==='skipped')continue;
    const date=localDay(at);
    if(!row.dates.has(date))row.dates.set(date,{changes:0,selections:0,kept:0,correctedBy:new Set()});
    const day=row.dates.get(date);
    // Rows are newest first. A later preview must not move the time of
    // an earlier explicit selection or correction on the same day.
    if(outcome==='selected'){
      day.selections++;
      day.selectedAt??=at;
    }else if(outcome==='kept')day.kept++;
    else{
      day.changes++;
      day.correctedBy.add(id);
      day.changedAt??=at;
    }
  }
  const results=new Map();
  for(const [key,{dates,latest,...row}] of groups){
    // Replay the observed days in order. Once two recent days favour
    // corrections, require fresh affirmative evidence for this exact value.
    let previous,pausedAt=0,selectedAt=0;
    for(const day of [...dates.values()].reverse()){
      const corrected=day.changes>day.kept+day.selections;
      if(corrected&&previous&&day.changedAt-previous.changedAt<14*dayMs){
        const works=new Set([...previous.correctedBy,...day.correctedBy]);
        if(works.size>=2||works.has(project))pausedAt=day.changedAt;
      }
      if(day.selections>day.changes){
        selectedAt=day.selectedAt;
        pausedAt=0;
      }
      previous=corrected?day:undefined;
    }
    const askAt=latest?.choice==='ask'?latest.at:0;
    if(latest?.choice==='again')selectedAt=Math.max(selectedAt,latest.at);
    row.paused=!!pausedAt;
    results.set(key,{row,pausedAt,selectedAt,askAt});
  }
  return results;
}
