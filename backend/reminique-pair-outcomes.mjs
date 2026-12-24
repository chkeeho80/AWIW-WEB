import { receiptKey } from './reminique-keys.mjs';
import { independentEvents } from './reminique-choice-origin.mjs';
import { currentAsset, revisionKey } from './reminique-evidence.mjs';
import { pairKeys, requestKey } from './reminique-picture-lessons.mjs';

const horizon=90*86400000;

// Only a verified, reviewed one-picture output may own a reaction. All prompt
// and recipe identity stays in the existing private review, never in the UI.
export function setupPairOutcomes(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_pair_outcomes(
    run TEXT PRIMARY KEY,asset TEXT NOT NULL UNIQUE,
    vote TEXT NOT NULL DEFAULT '' CHECK(vote IN ('','good','poor')),
    version INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS memory_pair_uses(seq INTEGER PRIMARY KEY,run TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS memory_pair_use_run ON memory_pair_uses(run);
    CREATE TRIGGER IF NOT EXISTS memory_drop_pair_uses AFTER DELETE ON memory_pair_outcomes BEGIN
      DELETE FROM memory_pair_uses WHERE run=OLD.run;
    END;`);
}

export function observePairUse(db,{asset,key,seq,scope,was,resultAsset}) {
  if(!scope||!['picked','reused'].includes(key)||!Number.isSafeInteger(seq)||!db.prepare('SELECT 1 FROM memory_pair_outcomes WHERE asset=?').get(asset))return;
  const current=scope();
  if(!current)return;
  const item=resultAsset?.(asset);
  if(!currentAsset(asset,item)||
     (key==='picked'&&was!==receiptKey(item.signature)))return;
  return db.prepare(`INSERT OR IGNORE INTO memory_pair_uses(seq,run)
    SELECT ?,o.run FROM memory_pair_outcomes o JOIN memory_picture_reviews r ON r.run=o.run AND o.asset=r.asset
    WHERE o.asset=? AND r.scope=? AND r.revision=?`)
    .run(seq,asset,current,revisionKey(asset,item.signature)).changes;
}

export function forgetPairUses(db,owner,asset) {
  // A standalone model store can operate without a workspace journal.
  if(!db.prepare('SELECT 1 FROM memory_pair_uses LIMIT 1').get())return 0;
  if(asset)return db.prepare(`DELETE FROM memory_pair_uses WHERE seq IN
    (SELECT seq FROM memory_events WHERE owner=? AND asset=? AND action IN ('added','role'))`).run(owner,asset).changes;
  return db.prepare('DELETE FROM memory_pair_uses WHERE seq IN (SELECT seq FROM memory_events WHERE owner=?)')
    .run(owner).changes;
}

const visible=(row,live)=>live.get(row.asset)===row.revision;
export function pairReaction(db,saved,live,reaction) {
  if(!visible(saved,live))return;
  const row=db.prepare('SELECT vote,version FROM memory_pair_outcomes WHERE run=? AND asset=?').get(saved.run,saved.asset);
  if(!row)return;
  if(!reaction)return row;
  if(!db.prepare(`UPDATE memory_pair_outcomes SET vote=?,version=version+1 WHERE run=? AND version=?`)
    .run(reaction.vote,saved.run,reaction.version).changes)return;
  return {vote:reaction.vote,version:reaction.version+1};
}

export function validReaction(value) {
  return value&&Object.keys(value).length===2&&['','good','poor'].includes(value.vote)&&
    Number.isSafeInteger(value.version)&&value.version>=0;
}

function sceneResult({scene,size,diagnosis,checks,learning}) {
  if(scene!=='ready'||size!=='match'||!learning?.condition||
     ['ambiguous','translation','untranslated'].includes(diagnosis?.reason))return 'uncertain';
  const observed=checks.filter(c=>c.topic==='subject'||c.topic==='setting');
  if(observed.some(c=>c.state==='different'))return 'different';
  return observed.length&&observed.every(c=>c.state==='match')?'match':'uncertain';
}

export function pairOutcomes(db,scope,now,snapshots) {
  if(!scope||!db.prepare('SELECT 1 FROM memory_pair_outcomes LIMIT 1').get())return [];
  const rows=db.prepare(`SELECT r.run,r.asset,r.revision,r.report,o.vote,o.version,
    (SELECT MAX(e.seq) FROM memory_pair_uses u JOIN memory_events e USING(seq)
      WHERE u.run=o.run AND e.asset=o.asset AND action='picked'${independentEvents(db)}) AS pickSeq,
    (SELECT MAX(e.seq) FROM memory_pair_uses u JOIN memory_events e USING(seq)
      WHERE u.run=o.run AND e.asset=o.asset AND action IN ('added','role')) AS reuseSeq
    FROM memory_pair_outcomes o JOIN memory_picture_reviews r ON r.run=o.run AND r.asset=o.asset
    WHERE r.scope=? AND r.at>? AND r.at<=? ORDER BY r.at DESC,r.run DESC LIMIT 200`).all(scope,now-horizon,now);
  if(!rows.length)return [];
  const live=snapshots(rows.map(r=>r.asset));
  return rows.filter(r=>visible(r,live)).map(({run,report,vote,version,pickSeq,reuseSeq})=>{
    const stored=JSON.parse(report);
    return {run,vote,version,picked:Number(pickSeq!=null),reused:Number(reuseSeq!=null),
      lastUse:Math.max(pickSeq??0,reuseSeq??0),scene:sceneResult(stored),learning:stored.learning};
  });
}

export function outcomeSummary(rows) {
  if(!rows.length)return;
  const count=fn=>rows.filter(fn).length;
  return {total:rows.length,match:count(r=>r.scene==='match'),different:count(r=>r.scene==='different'),
    uncertain:count(r=>r.scene==='uncertain'),picked:count(r=>r.picked),reused:count(r=>r.reused),
    used:count(r=>r.picked||r.reused),good:count(r=>r.vote==='good'),poor:count(r=>r.vote==='poor')};
}

// Scope a correction to one exact request and both file revisions. A missing
// reaction, an unselected result or a failed scene check is never a dislike.
export function priorOutcome(rows,text,pair,trendSeq=0) {
  const source=requestKey(text),{base,lora}=pairKeys(pair);
  const same=rows.filter(({learning:r})=>r?.source===source&&r.base===base&&r.lora===lora);
  const explicit=same.find(r=>r.vote);
  if(explicit?.vote==='poor')return {hold:true};
  const uses=same.filter(r=>r.picked||r.reused);
  const used=uses[0];
  const matched=uses.filter(r=>r.scene==='match'&&r.learning.seed&&r.learning.condition===used.learning.condition);
  // Compare actual use in the same journal as the image choices. An older
  // result can still matter if reused recently or explicitly endorsed.
  const relevant=!trendSeq||explicit?.vote==='good'||matched.some(r=>r.lastUse>=trendSeq);
  const repeat=relevant&&new Set(matched.map(r=>r.learning.seed)).size>=2;
  const reason=explicit?'good':used?'used':undefined;
  return reason?{reason,repeat,proof:receiptKey([explicit?.run,explicit?.version,used?.run,repeat&&matched.map(r=>r.run)])}:{};
}

// Only override a visual guess when one peer has repeated, verified evidence
// and the guess has none. Reopening a result or reusing one seed cannot qualify.
export function judgePairing(rows,text,peers,pick,trendSeq) {
  const prior=peers.map(pair=>priorOutcome(rows,text,pair,trendSeq));
  const current=prior[pick];
  if(current.reason)return {pick,...current};
  const supported=prior.flatMap((p,i)=>p.repeat?[i]:[]);
  if(supported.length===1){
    const i=supported[0];
    return {pick:i,reason:'repeat',proof:prior[i].proof};
  }
  return {pick,...current};
}
