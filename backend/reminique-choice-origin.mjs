// Choosing under a direct instruction or after seeing a recommendation
// is still a real event. Neither is independent evidence of taste.
export const guidedChoice=row=>row.decision==='followed'||row.decision==='other';
export const independentChoice=row=>!guidedChoice(row)&&row.decision!=='intent';

// Keep the fit's provenance with its decision in both comparison stores.
// Existing decisions, including unscored legacy entries, pass through.
const recallPrefix='recalled:';
export const storedDecision=row=>row.recalled&&independentChoice(row)?recallPrefix+row.decision:row.decision;
export function readChoice(row,scope){
  const item={...row,...scope,candidates:JSON.parse(row.candidates),review:JSON.parse(row.review)};
  if(item.decision?.startsWith(recallPrefix)){
    item.decision=item.decision.slice(recallPrefix.length);
    item.recalled=true;
  }
  return item;
}

// The comparison journal rotates before the underlying choice event can
// disappear. Keep only its sequence number for this event's lifetime.
export function setupContextualPicks(db){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_contextual_picks(seq INTEGER PRIMARY KEY);
    CREATE TRIGGER IF NOT EXISTS memory_contextual_pick_drop AFTER DELETE ON memory_events
    WHEN OLD.action='picked' BEGIN DELETE FROM memory_contextual_picks WHERE seq=OLD.seq; END;`);
}

// Legacy read-only catalogues may have no comparison journal yet.
export function independentEvents(db){
  return db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='memory_contextual_picks'").all().length
    ?' AND seq NOT IN (SELECT seq FROM memory_contextual_picks)':'';
}
