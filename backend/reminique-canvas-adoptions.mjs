import { projectOf, canvasWorkKey } from './reminique-preference-scope.mjs';
import { cardSetting } from '../shared/reminique-director-fields.js';
import { linkedRunSql } from './reminique-result-feedback.mjs';
import { localDay } from '../shared/local-day.js';

const age=90*86400000;

export function setupCanvasExposures(db){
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
}

export function recordCanvasExposure(db,work,field,kind,scene,scope,time,value){
  if(!scope||!scene||cardSetting(kind,field,value)===undefined)return;
  db.prepare(`INSERT INTO memory_canvas_exposures VALUES(?,?,?,?,?,?,?)
    ON CONFLICT DO UPDATE SET at=excluded.at`).run(work,field,kind,scene,scope,JSON.stringify(value),time);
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
