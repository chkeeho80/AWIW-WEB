// A pick made under a direct instruction is a real event, but not
// independent evidence of taste. Only its sequence number is kept.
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
