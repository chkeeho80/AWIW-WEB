import { cardKey, preferenceContext, projectKey, projectOf, canvasWorkKey } from './reminique-preference-scope.mjs';
import { allowed, canvasVote, valid } from './reminique-manual-edits.mjs';
import { dailyAssessment } from './reminique-assessment.mjs';
import { automaticTopics } from './reminique-intent.mjs';
import { standaloneCard, cardSetting } from '../shared/reminique-director-fields.js';
import { linkedRunSql } from './reminique-result-feedback.mjs';
import { localDay } from '../shared/local-day.js';
import { canvasOrderVotes } from './reminique-canvas-order.mjs';

const age=90*86400000;
const methods=['direct','made','kept','approved'];

export function setupCanvasForecasts(db){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_canvas_forecasts(
    work TEXT NOT NULL,field TEXT NOT NULL,kind TEXT NOT NULL,scene TEXT NOT NULL,scope TEXT NOT NULL,
    revision INTEGER NOT NULL,at INTEGER NOT NULL,guesses TEXT NOT NULL,exposed INTEGER NOT NULL,
    observed TEXT,PRIMARY KEY(work,field)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_canvas_forecast_age ON memory_canvas_forecasts(at);
    CREATE INDEX IF NOT EXISTS memory_canvas_observed ON memory_canvas_forecasts(observed,field);`);
  // An offer may precede the first prompt save. Keep only coded settings
  // and the card digest, never the prompt or a reusable application receipt.
  db.exec(`CREATE TABLE IF NOT EXISTS memory_canvas_exposures(
    work TEXT NOT NULL,field TEXT NOT NULL,kind TEXT NOT NULL,scene TEXT NOT NULL,
    scope TEXT NOT NULL,value TEXT NOT NULL,at INTEGER NOT NULL,
    PRIMARY KEY(work,field,kind,scene,scope,value)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_canvas_exposure_age ON memory_canvas_exposures(at);
    CREATE TRIGGER IF NOT EXISTS memory_forget_exposure AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_canvas_exposures WHERE work=NEW.asset;
    END;`);
  // A replaced or retracted choice can no longer verify the first prediction.
  for(const op of ['UPDATE','DELETE'])db.exec(`CREATE TRIGGER IF NOT EXISTS canvas_forecast_${op}
    AFTER ${op} ON memory_manual_edits BEGIN
    DELETE FROM memory_canvas_forecasts WHERE observed=OLD.asset AND field=OLD.field;END;`);
}

export function recordCanvasExposure(db,work,field,kind,scene,scope,time,value){
  if(!scope||!scene||cardSetting(kind,field,value)===undefined)return;
  db.prepare(`INSERT INTO memory_canvas_exposures VALUES(?,?,?,?,?,?,?)
    ON CONFLICT DO UPDATE SET at=excluded.at`).run(work,field,kind,scene,scope,JSON.stringify(value),time);
  db.prepare(`UPDATE memory_canvas_forecasts SET exposed=1
    WHERE work=? AND field=? AND kind=? AND scene=? AND scope=? AND observed IS NULL`)
    .run(work,field,kind,scene,scope);
}

export function canvasInfluence(db,work,field,kind,scene,scope,time,value){
  const {matched}=db.prepare(`SELECT max(value IS ?) AS matched FROM memory_canvas_exposures
    WHERE work=? AND field=? AND kind=? AND scene=? AND scope=? AND at>? AND at<=?`)
    .get(JSON.stringify(value)??null,work,field,kind,scene,scope,time-age,time);
  return matched===null?null:matched?'matched':'different';
}

// Read newest first. Revocations belong to their own output, even if that
// output has since moved to a different card. Never count a take twice.
function outcomes(db,time){
  const states=new Map(),cards=new Map();
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='memory_events'").get())return cards;
  const rows=db.prepare(`SELECT owner,anchor,at,was,now,asset FROM memory_events
    WHERE action='canvasResult' AND at>=? AND at<=? AND asset NOT IN (SELECT asset FROM excluded)
    AND asset NOT IN (SELECT asset FROM memory_omitted) ORDER BY seq DESC LIMIT 4096`);
  for(const row of rows.iterate(new Date(time-age).toISOString(),new Date(time).toISOString())){
    const [code,seconds,shape]=row.now.split('~'),[,kind,step]=code.split(':');
    const state=states.get(row.was)||{steps:[],last:Date.parse(row.at)};
    states.set(row.was,state);
    if((step==='keep'||step==='unkeep')&&state.kept===undefined){
      state.kept=step==='keep';
      state.saved=state.kept?row.asset:'';
    }
    if(step==='approve'||step==='endApproval')state.approved??=step==='approve';
    if(step!=='made'){
      // Bound long toggle histories and never match a truncated sequence.
      if(state.steps.length<=12)state.steps.push(step);
      continue;
    }
    const work=canvasWorkKey(row.owner.slice(2),row.anchor);
    if(!cards.has(work))cards.set(work,{...state,kind,seconds:Number(seconds),shape,at:Date.parse(row.at),owner:row.owner,anchor:row.anchor});
  }
  return cards;
}

// The applied receipt, generation and two live decisions must refer to
// one card and one output. These are suggestion signals, never direct votes.
export function canvasAdoptions(db,blocked,time,kind,scene,project,unit,permitted){
  const reactions=db.prepare(`SELECT asset,field,proposed,outcome,at FROM memory_edit_outcomes
    WHERE asset GLOB 'work:canvas:*' AND outcome IN ('selected','revised') AND kind=? AND scene=?
      AND at>? AND at<=? ORDER BY at DESC LIMIT 2049`).all(kind,scene,time-age,time);
  if(!reactions.length||reactions.length>2048)return [];
  const cards=outcomes(db,time),groups=new Map();
  if(!cards.size)return [];
  const candidates=reactions.filter(r=>r.outcome==='selected');
  // After a correction the old offer usually stops. A later unprompted
  // success can corroborate that correction, never establish one by itself.
  if(candidates.length!==reactions.length){
    const byUnit=new Map(reactions.map(r=>[r.asset+'/'+r.field,r]));
    const trials=db.prepare(`SELECT t.unit AS asset,m.asset AS source,m.field,m.value,m.at,t.origin,t.influence
      FROM memory_manual_edits m JOIN memory_canvas_trials t USING(asset,field)
      WHERE m.kind=? AND m.scene=? AND t.scene=m.scene AND t.at=m.at AND t.latest=m.value
        AND m.at>? AND m.at<=? ORDER BY m.at DESC LIMIT 2049`).all(kind,scene,time-age,time);
    if(trials.length<=2048)for(const trial of trials){
      if(!trial.source.startsWith(trial.asset.slice(0,trial.asset.lastIndexOf(':')+1)))continue;
      const prior=byUnit.get(trial.asset+'/'+trial.field);
      if(prior){
        if(prior.outcome!=='revised'||prior.proposed!==trial.origin||
           trial.influence!=='different'||trial.at<prior.at||trial.value===prior.proposed)continue;
        trial.proposed=prior.proposed;
      }else if(trial.influence!==null)continue;
      candidates.push(trial);
    }
  }
  if(candidates.length<2)return [];
  const edits=db.prepare(`SELECT now FROM memory_events WHERE owner=? AND anchor=? AND action='edited'
    AND at>? AND at<=?`);
  // Delivery already compares video duration to the planned frame grid.
  const feedback=db.prepare(`SELECT f.delivery,f.choice,l.owner,r.proposed FROM memory_result_feedback f
    LEFT JOIN memory_result_links l ON l.asset=f.asset AND l.field=f.field
    ${linkedRunSql} WHERE f.asset=? AND f.field=?`);
  for(const {asset,field,proposed,at,value:edit} of candidates.sort((a,b)=>a.at-b.at)){
    const work=asset.slice(0,asset.lastIndexOf(':')),board=projectOf(asset),take=cards.get(work);
    if(!take?.saved||!take.approved||take.kind!==kind||take.at<=at||!board||board===project||
       !permitted(kind,field,blocked)||asset!==unit(work))continue;
    const value=take[field];
    if(cardSetting(kind,field,value)===undefined||JSON.stringify(value)!==(edit??proposed))continue;
    const key=(edit?'revision/':'selected/')+field+'/'+value;
    const prior=groups.get(key)?.correction;
    if(!proposed&&(!prior||at<=prior.made))continue;
    if(proposed&&prior&&proposed!==prior.from)continue;
    const observed=feedback.get(take.saved,field);
    if(observed&&(observed.delivery!=='match'||observed.choice==='ask'||
      observed.owner&&(observed.owner!==asset||observed.proposed!==proposed)))continue;
    const changed=edits.all(take.owner,take.anchor,new Date(at).toISOString(),new Date(take.at).toISOString());
    if(changed.some(r=>r.now.split(':').at(-1).split(',').some(k=>['add','remove','prompt','intent',field==='shape'?'ratio':'duration'].includes(k))))continue;
    if(!groups.has(key)){
      groups.set(key,{field,value,boards:new Set(),days:new Set(),outputs:new Set(),
        correction:edit?{from:proposed,at,made:take.at}:undefined});
    }
    const g=groups.get(key);
    if(g.outputs.has(take.saved))continue;
    g.outputs.add(take.saved);
    g.boards.add(board);
    g.days.add(localDay(take.at));
  }
  return [...groups.values()].map(({field,value,boards,days,correction})=>({
    kind,scene,field,value,correction,picked:true,works:boards.size,firstDays:days.size
  }));
}

function sources(db,time,scope){
  const cards=outcomes(db,time),groups=new Map();
  const rows=db.prepare(`SELECT m.*,t.unit,t.influence
    FROM memory_manual_edits m JOIN memory_canvas_trials t USING(asset,field)
    WHERE m.at>? AND m.at<=? AND t.latest=m.value ORDER BY m.at DESC LIMIT 2048`);
  for(const row of rows.iterate(time-age,time)){
    const work=row.asset.slice(0,row.asset.lastIndexOf(':'));
    if(row.unit!==scope(work))continue;
    const key=[row.kind,row.scene,row.field].join('/');
    if(!groups.has(key))groups.set(key,[]);
    const value=JSON.parse(row.value),take=cards.get(work);
    if(!valid(row.kind,row.field,value))continue;
    const made=take?.kind===row.kind&&take.at>=row.at&&take[row.field]===value;
    groups.get(key).push({project:projectOf(row.asset),value,at:row.at,direct:true,made,
      kept:made&&take.kept,approved:made&&take.approved,exposed:!!row.influence,
      result:made?take:undefined});
  }
  return groups;
}

// Compare only prior blind checks where the same sources made competing
// predictions. A tie or fewer than three days of evidence leaves it open.
function learnedChoice(guesses,checks){
  if(new Set(Object.values(guesses)).size<2)return;
  const contenders=Object.keys(guesses);
  const comparable=checks.filter(row=>contenders.every(key=>key in row.guesses)&&
    new Set(contenders.map(key=>row.guesses[key])).size>1);
  const rates=new Map();
  for(const key of contenders){
    const {rate}=dailyAssessment(comparable.map(row=>check(row,row.guesses[key])));
    if(rate===null)return;
    rates.set(guesses[key],Math.max(rates.get(guesses[key])??0,rate));
  }
  const [[best,rate],[,second]]=[...rates].sort((a,b)=>b[1]-a[1]);
  if(rate>second&&rate>50)return best;
}

function check(row,guess){
  return {at:row.checked,outcome:row.value===guess?'match':'miss'};
}

function* predictions(db,scope,time){
  const rows=db.prepare(`SELECT f.*,m.value,m.at AS checked FROM memory_canvas_forecasts f
    LEFT JOIN memory_manual_edits m ON m.asset=f.observed AND m.field=f.field
    WHERE f.scope=? AND f.at>? AND f.at<=? ORDER BY m.at DESC`);
  for(const row of rows.iterate(scope,time-age,time)){
    yield {...row,guesses:JSON.parse(row.guesses),value:row.value===null?null:JSON.parse(row.value)};
  }
}

export function predictCanvas(db,snapshot,settings,unit){
  const {before,after,previous,entries,time}=snapshot;
  if(!before||!after||before.id!==after.id||after.layoutRevision!==before.layoutRevision+1)return;
  const old=new Map(previous.map(node=>[node.id,node])),project=projectKey('canvas',after.id);
  const cache=new Map();
  let history,state,checks;
  for(const node of entries){
    const prior=old.get(node.id);
    if(prior?.prompt===node.prompt)continue;
    state??=settings();
    if(!state.scope)return;
    const work=cardKey(after,node);
    if(prior)db.prepare('DELETE FROM memory_canvas_forecasts WHERE work=? AND observed IS NULL').run(work);
    if(!standaloneCard(after,node)||!node.prompt?.trim()||node.prompt.length>4000)continue;
    const kind=node.kind,scene=preferenceContext(kind,node.prompt);
    if(!scene)continue;
    const topics=automaticTopics(['direction','imageShape','duration'],node.prompt);
    for(const field of kind==='video'?['seconds','shape']:['shape']){
      const topic=field==='seconds'?'duration':kind==='image'?'imageShape':'direction';
      if(!topics.has(topic)||!allowed(kind,field,state.blocked))continue;
      const key=[kind,scene,field].join('/');
      if(!cache.has(key)){
        history??=sources(db,time,work=>unit(work,undefined,state.scope));
        const rows=(history.get(key)||[]).filter(r=>r.project!==project),votes={};
        for(const method of methods){
          const value=canvasVote(rows.filter(r=>r[method]&&!r.exposed));
          if(value!==undefined&&cardSetting(kind,field,value)!==undefined)votes[method]=value;
        }
        const competing=new Set(Object.values(votes)).size>1;
        if(competing||rows.length>=4){
          checks??=[...predictions(db,state.scope,time)].filter(r=>!r.exposed&&r.value!==null&&r.checked<=time&&!r.work.startsWith(project+':'));
        }
        const priorGrades=checks?.filter(r=>r.kind===kind&&r.field===field&&r.scene===scene);
        if(competing){
          const learned=learnedChoice(votes,priorGrades);
          if(learned!==undefined)votes.learned=learned;
        }
        // Score sequence forecasts independently, without changing the
        // competing sources used for the previous blind comparison.
        Object.assign(votes,canvasOrderVotes(rows,kind,field,priorGrades));
        cache.set(key,votes);
      }
      const guesses=cache.get(key);
      if(!Object.keys(guesses).length)continue;
      db.prepare(`INSERT OR IGNORE INTO memory_canvas_forecasts(work,field,kind,scene,scope,revision,at,guesses,exposed)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(work,field,kind,scene,state.scope,after.layoutRevision,time,
          JSON.stringify(guesses),Number(!!canvasInfluence(db,work,field,kind,scene,state.scope,time)));
    }
  }
}

export function canvasScores(db,{scope,blocked},time){
  if(!scope)return [];
  const groups=new Map();
  for(const row of predictions(db,scope,time)){
    const {kind,field,scene,guesses,exposed,value}=row;
    if(!allowed(kind,field,blocked))continue;
    for(const [method,guess] of Object.entries(guesses)){
      const key=[kind,scene,field,method].join('/');
      if(!groups.has(key))groups.set(key,{kind,scene,field,method,exposed:0,pending:0,checks:[]});
      const group=groups.get(key);
      if(exposed)group.exposed++;
      else if(value===null)group.pending++;
      else group.checks.push(check(row,guess));
    }
  }
  return [...groups.values()].map(({checks,...group})=>({...group,...dailyAssessment(checks)}));
}
