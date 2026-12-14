// This is a local record of explicit interactions, not a profile of the
// person's mood. Keep the cause, subject, transcript and provider out of it.
const day=86400000;
const modes=['told','answered','skipped'];
const failure=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const dateKey=at=>{
  const d=new Date(at);
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
};

// Use local calendar days so that one long conversation gets one vote.
// Several kinds of interaction on one day count as mixed, not as a vote
// against talking. Only the most recent five active days have a say.
export function conversationPattern(events,now=Date.now()) {
  const days=new Map();
  for (const {at,kind} of events) {
    if (!Number.isSafeInteger(at) || at<=now-90*day || at>now || !modes.includes(kind)) continue;
    const date=dateKey(at);
    const previous=days.get(date);
    days.set(date,{date,kind:!previous || previous.kind===kind?kind:'mixed',at:Math.max(previous?.at??0,at)});
  }
  const recent=[...days.values()].sort((a,b)=>a.at-b.at).slice(-5);
  const mode=modes.find(kind=>recent.filter(d=>d.kind===kind).length>=3)||'usual';
  const last=recent.findLast(d=>d.kind===mode);
  // All existing minimum waits remain in force. A long pause ends naturally
  // even when the user hasn't been back to tell us anything new.
  const until=mode==='skipped'?last.at+28*day:mode==='told'?last.at+2*day:0;
  return {mode,days:recent.map(({date,kind})=>({date,kind})),until:until>now?until:0};
}

export function dayRequest(text) {
  if (typeof text!=='string' || text.length>80 || /[?？\n\r]/.test(text)) return;
  const words=text.trim().replace(/[.!~ㅋㅎ ]+$/u,'').replace(/^(?:레미니크(?:야)?|reminique)[, ]+/i,'').replace(/\s+/g,' ');
  if (/^(?:오늘(?:은|만)?\s*(?:(?:먼저\s*)?(?:질문(?:은|을)?\s*하지|묻지|물어보지|말\s*걸지)\s*(?:마|말아\s*줘|마세요|말아\s*주세요)|질문(?:은)?\s*쉬자|조용히\s*있어\s*줘)|no questions today|(?:please )?(?:don't|do not) ask(?: me)?(?: questions)? today)$/i.test(words)) return true;
  if (/^(?:(?:이제|지금부터)\s*(?:다시\s*)?(?:질문해도|물어봐도|물어도)\s*(?:돼|돼요|괜찮아|괜찮아요)|you can ask(?: me)?(?: questions)? again(?: now)?)$/i.test(words)) return false;
}

export function createRelationship(db) {
  db.exec("CREATE TABLE IF NOT EXISTS conversation_adjustment(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL,quiet_until INTEGER NOT NULL);"+
    "INSERT OR IGNORE INTO conversation_adjustment VALUES(1,1,0,0);"+
    "CREATE TABLE IF NOT EXISTS conversation_reactions(message TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,at INTEGER NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('told','answered','skipped')));"+
    "CREATE INDEX IF NOT EXISTS conversation_reactions_by_time ON conversation_reactions(at DESC);"+
    "CREATE TABLE IF NOT EXISTS star_reactions(date TEXT PRIMARY KEY,at INTEGER NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('opened','later','started','mixed')))");
  const prefs=db.prepare('SELECT enabled,revision,quiet_until quietUntil FROM conversation_adjustment WHERE id=1');
  const select=db.prepare("SELECT a.at,a.kind FROM conversation_reactions a JOIN messages m ON m.id=a.message JOIN rooms r ON r.id=m.room_id "+
    "WHERE a.at>? AND a.at<=? AND r.deleted_at IS NULL AND r.purpose='general' AND m.role='user' AND m.status='complete' ORDER BY a.at DESC");
  const prune=db.prepare('DELETE FROM conversation_reactions WHERE at<=?');
  prune.run(Date.now()-90*day);
  // A check-in is not a Synavique answer. Keep a single anonymous vote per
  // local day and never infer a reaction from a timeout or an open window.
  const pruneStar=db.prepare('DELETE FROM star_reactions WHERE at<=?');
  const recentStar=db.prepare('SELECT at,kind FROM star_reactions WHERE at>? AND at<=? ORDER BY at DESC LIMIT 5');
  pruneStar.run(Date.now()-90*day);
  function checkIns(now) {
    const rows=recentStar.all(now-90*day,now);
    const pattern=['opened','later','started'].find(kind=>rows.filter(r=>r.kind===kind).length>=3);
    if(!pattern)return {pattern:'usual',until:0};
    const last=rows.find(r=>r.kind===pattern).at;
    const until=last+(pattern==='later'?3:pattern==='started'?2:0)*day;
    return {pattern,until:until>now?until:0};
  }
  function recordStar(kind,revision) {
    const current=prefs.get();
    if(!current.enabled||current.revision!==revision)return false;
    const now=Date.now();
    pruneStar.run(now-90*day);
    const result=db.prepare("INSERT INTO star_reactions VALUES(?,?,?) ON CONFLICT(date) DO UPDATE SET kind='mixed',at=excluded.at "+
      "WHERE star_reactions.kind<>excluded.kind AND star_reactions.kind<>'mixed'").run(dateKey(now),now,kind);
    if(result.changes)changed.run();
    return true;
  }
  function read() {
    const now=Date.now(),{revision,enabled,quietUntil}=prefs.get();
    const pattern=conversationPattern(select.iterate(now-90*day,now),now);
    return {revision,enabled:!!enabled,quietUntil:quietUntil>now?quietUntil:0,
      checkIns:enabled?checkIns(now):{pattern:'usual',until:0},
      ...pattern,...(!enabled?{mode:'usual',until:0}:{})};
  }
  const changed=db.prepare('UPDATE conversation_adjustment SET revision=revision+1 WHERE id=1');
  function record(message,kind) {
    if (!prefs.get().enabled) return 'usual';
    const now=Date.now();
    prune.run(now-90*day);
    db.prepare('INSERT INTO conversation_reactions VALUES(?,?,?)').run(message,now,kind);
    changed.run();
    return read().mode;
  }
  function forget(message) {
    if (db.prepare('DELETE FROM conversation_reactions WHERE message=?').run(message).changes) changed.run();
  }
  function update(body) {
    if (!body || Object.keys(body).length!==2 || !Number.isSafeInteger(body.revision) || body.revision<0)
      throw failure(400,'Invalid conversation settings.');
    const {revision,adaptive,quietToday,resetReactions}=body;
    let result;
    if (typeof adaptive==='boolean') {
      result=db.prepare('UPDATE conversation_adjustment SET enabled=?,revision=revision+1 WHERE revision=? AND id=1').run(+adaptive,revision);
    } else if (typeof quietToday==='boolean') {
      const tomorrow=new Date(Date.now());
      tomorrow.setHours(24,0,0,0);
      result=db.prepare('UPDATE conversation_adjustment SET quiet_until=?,revision=revision+1 WHERE revision=? AND id=1')
        .run(quietToday?tomorrow.getTime():0,revision);
    } else if (resetReactions===true) {
      db.exec('BEGIN IMMEDIATE');
      try {
        result=db.prepare('UPDATE conversation_adjustment SET revision=revision+1 WHERE revision=? AND id=1').run(revision);
        if (result.changes) db.exec('DELETE FROM conversation_reactions; DELETE FROM star_reactions');
        db.exec('COMMIT');
      } catch (error) {db.exec('ROLLBACK');throw error;}
    } else throw failure(400,'Choose a known conversation setting.');
    if (!result.changes) throw failure(409,'Conversation settings changed.');
    return {ok:true};
  }
  return {read,record,recordStar,forget,update};
}
