import { localDay } from '../shared/local-day.js';
// Additional evidence shares the lifetime and primary key of one measured
// check. Earlier releases did not record interventions. They cannot supply
// the comparison group, even when a check happens to have matched.
export function setupAssessment(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_model_actions(
      asset TEXT NOT NULL, stage TEXT NOT NULL, topic TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('plain','remind','keep','switch')),
      verified TEXT NOT NULL, other TEXT NOT NULL,
      PRIMARY KEY(asset,stage,topic)) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS memory_model_forget_action AFTER DELETE ON memory_model_checks BEGIN
      DELETE FROM memory_model_actions WHERE asset=OLD.asset AND stage=OLD.stage AND topic=OLD.topic;
    END;`);
}

const day = 86400000;
function sample() {
  return {match:0,miss:0,uncertain:0,dates:new Map()};
}
function count(sample,outcome,at) {
  if (outcome === 'uncertain') { sample.uncertain++; return; }
  const match = outcome === 'match';
  if (match) sample.match++;
  else sample.miss++;
  // Incoming checks are newest first. Limit the trend (not the totals)
  // to seven distinct days so a large single batch cannot dominate it.
  const date = localDay(at);
  if (!sample.dates.has(date) && sample.dates.size < 7)
    sample.dates.set(date,{at,hits:0,total:0});
  const entry = sample.dates.get(date);
  if (entry) { entry.total++; if (match) entry.hits++; }
}
function metrics({match,miss,uncertain,dates}) {
  const days = dates.size;
  const rate = days < 3 ? null : Math.round(100 * [...dates.values()].reduce((sum,d)=>sum+d.hits/d.total,0)/days);
  return {match,miss,uncertain,days,rate};
}

export function dailyAssessment(checks){
  const result=sample();
  for(const {outcome,at} of checks)count(result,outcome,at);
  return metrics(result);
}

// Never withdraw the user's actual constraints or post-checks. Only give a
// repeated extra reminder or a particular alternative a temporary rest.
function resting(sample, now) {
  const recent = [...sample.dates.values()].slice(0,3);
  // Anchor the qualifying window to the last attempt. The earliest miss
  // aging out tomorrow must not shorten a break that started today.
  return recent.length===3 && recent[0].at > now-7*day &&
    recent.every(d=>d.hits===0 && d.at > recent[0].at-14*day);
}

export function createAssessment(now, writers, painters) {
  const groups = new Map();
  function observe({stage,actor,topic,outcome,at,action,other,verified}) {
    if (!action) return;
    const draft = stage==='draft';
    const source = action==='switch' ? other : actor;
    const option = draft ? null : action==='switch' ? actor : other;
    const name = (draft ? writers : painters).get(source);
    if (!name || (!draft && (!painters.has(option) || source===option))) return;
    const key = [stage,source,option,topic].join('/');
    if (!groups.has(key)) groups.set(key,{
      stage,actor:source,name,topic,option,optionName:painters.get(option),
      ordinary:sample(),assisted:sample(),fixed:0,unresolved:0,regressed:0,
    });
    const group = groups.get(key);
    count(action==='remind' || action==='switch' ? group.assisted : group.ordinary,outcome,at);
    if (draft) {
      // Only a before/after check on the SAME draft can verify a repair.
      // Never credit the reminder with a match introduced by postprocessing.
      if (outcome==='missing' || outcome==='different') {
        if (verified==='match') group.fixed++;
        else group.unresolved++;
      } else if (outcome==='match' && (verified==='missing' || verified==='different')) group.regressed++;
    }
  }
  function results() {
    const rows = [];
    for (const group of groups.values()) {
      const {ordinary,assisted,...data} = group;
      if (group.stage==='draft' && !group.fixed && !group.unresolved && !group.regressed &&
          !assisted.match && !assisted.miss && !assisted.uncertain) continue;
      rows.push({...data,ordinary:metrics(ordinary),assisted:metrics(assisted),resting:resting(assisted,now)});
    }
    return rows;
  }
  return {observe,results};
}

// The omission trend also uses pre-reminder drafts. Only explicit exposures
// enter the comparison, and neither side uses the post-repair result.
export function createCueAssessment() {
  const all=sample(),ordinary=sample(),assisted=sample();
  function observe({initial,reminded,at}) {
    count(all,initial,at);
    if (reminded===0) count(ordinary,initial,at);
    if (reminded===1) count(assisted,initial,at);
  }
  function results(now) {
    const days=[...all.dates.values()];
    const misses=days.filter(d=>d.hits*2<d.total).length;
    const paused=resting(assisted,now);
    return {needed:!paused && days.length>=3 && misses>=days.length*.75,resting:paused,
      ordinary:metrics(ordinary),assisted:metrics(assisted)};
  }
  return {observe,results};
}
