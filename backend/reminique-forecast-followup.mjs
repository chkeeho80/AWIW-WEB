import { calibration } from './reminique-forecast-calibration.mjs';
import { diagnoseReactions } from './reminique-forecast-causes.mjs';

const day=stamp=>new Date(stamp).toDateString();

// Test a frozen contrast with the first two independent ratings of each
// action. Choose the samples without looking at whether they agree.
export function checkHypothesis(guess,basis,ratings,collect){
  const {kind,setting}=basis[0];
  const days=new Set(),works=new Set(),assets=new Set();
  const remember=r=>{
    days.add(day(r.observed));
    days.add(day(r.firstRated));
    works.add(r.owner);
    for(const key of r.links)works.add(key);
    for(const asset of r.assets)assets.add(asset);
  };
  for(const r of basis)remember(r);
  const samples=new Map([[guess.pattern,[]],[guess.other,[]]]);
  for(const r of ratings){
    const group=samples.get(r.pattern);
    if(!group||group.length>=2||kind!==r.kind||setting!==r.setting||
      !(r.started>guess.issued&&r.observed>r.started&&r.firstRated>r.observed&&r.at>=r.firstRated)||
      days.has(day(r.observed))||days.has(day(r.firstRated))||works.has(r.owner)||
      r.links.some(k=>works.has(k))||r.assets.some(a=>assets.has(a)))continue;
    remember(r);
    group.push(r);
  }
  const groups=[...samples.values()];
  const checked=groups[0].length+groups[1].length;
  const matches=groups.map((group,i)=>{
    const expected=i&&guess.cause==='signal'?!guess.positive:!!guess.positive;
    return group.filter(r=>(r.outcome==='worked')===expected).length;
  });
  const supporting=matches[0]+matches[1];
  const state=checked<4?'pending':supporting===4?'supported':matches.includes(0)?'challenged':'mixed';
  const result={kind,cause:guess.cause,pattern:guess.pattern,other:guess.other,
    positive:!!guess.positive,checked,supporting,state,
    samples:groups.map((g,i)=>({checked:g.length,supporting:matches[i]}))};
  collect?.(result,groups,works,assets);
  return result;
}

export function createHypothesisReview(db){
  // No copies of ratings, numeric settings, project text or asset names.
  // The source keys bound retention to the existing forecast journal.
  db.exec(`CREATE TABLE IF NOT EXISTS companion_forecast_hypotheses(
    target TEXT PRIMARY KEY,issued INTEGER NOT NULL,cause TEXT NOT NULL,
    pattern TEXT NOT NULL,other TEXT NOT NULL,positive INTEGER NOT NULL,basis TEXT NOT NULL);`);
  for(const [name,event] of [
    ['gone','DELETE ON companion_forecast_readings'],
    ['reason','UPDATE OF reason ON companion_forecast_readings WHEN OLD.reason IS NOT NEW.reason'],
    ['rating','UPDATE OF result ON companion_forecasts WHEN OLD.result IS NOT NULL AND OLD.result IS NOT NEW.result']
  ])db.exec(`CREATE TRIGGER IF NOT EXISTS companion_drop_guess_${name} AFTER ${event} BEGIN
    DELETE FROM companion_forecast_hypotheses WHERE OLD.target IN (SELECT value FROM json_each(basis));
  END;`);
  const all=db.prepare('SELECT * FROM companion_forecast_hypotheses ORDER BY issued DESC');
  const put=db.prepare('INSERT OR IGNORE INTO companion_forecast_hypotheses VALUES(?,?,?,?,?,?,?)');

  function review(records,latest,{readOnly=false,unpaired=[]}={}){
    const ratings=records.filter(r=>r.target&&r.outcome&&Number.isFinite(r.setting));
    const guesses=[];
    const causes=diagnoseReactions(ratings,g=>guesses.push(g));
    const verification=[],adjustments=[];
    if(ratings.length<6)return {causes,verification,adjustments};
    const active=new Map(ratings.map(r=>[r.target,r]));
    const saved=all.all().map(g=>({...g,basis:JSON.parse(g.basis)}));
    for(const {cause,pattern,other,positive,basis} of readOnly?[]:guesses){
      const anchor=basis.reduce((a,b)=>a.at>b.at?a:b);
      if(latest&&anchor.target!==latest)continue;
      // Rolling windows must not keep moving the starting line forward.
      if(saved.some(g=>g.basis.some(key=>{
        const r=active.get(key);
        return r&&r.kind===anchor.kind&&r.setting===anchor.setting;
      })))continue;
      const issued=Math.max(Date.now(),anchor.at);
      const keys=basis.map(r=>r.target);
      if(put.run(anchor.target,issued,cause,pattern,other,Number(positive),JSON.stringify(keys)).changes)
        saved.unshift({issued,cause,pattern,other,positive,basis:keys,target:anchor.target});
    }
    if(!latest&&saved.length){
      // Rank by the first report, not by when the work was used. A late
      // evaluation must not displace an earlier completed comparison.
      ratings.sort((a,b)=>a.firstRated-b.firstRated||a.observed-b.observed||a.target.localeCompare(b.target));
      const outcomes=ratings.concat(unpaired);
      function collect(result,groups,works,assets){
        const rule=calibration(result,groups,works,assets,outcomes);
        if(rule)adjustments.push(rule);
      }
      for(const guess of saved){
        const basis=guess.basis.map(key=>active.get(key));
        if(basis.some(r=>!r||r.at>guess.issued))continue;
        verification.push(checkHypothesis(guess,basis,ratings,collect));
      }
    }
    return {causes,verification,adjustments};
  }
  return review;
}
