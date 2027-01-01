import { isWorkspaceRequest } from './workspace-request.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const invalid=()=>fail(400,'Invalid memory request.');
const stale=()=>fail(409,'Memory settings have changed.');

/** Whether the star may remember, and whether it may speak up by itself. Everything it does with the records asks here first. */
export function createContinuity({db,memoryHistory}) {
  db.exec(`CREATE TABLE IF NOT EXISTS companion_control(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO companion_control VALUES(1,1,0);
    CREATE TABLE IF NOT EXISTS companion_pace(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,mode TEXT NOT NULL);
    INSERT OR IGNORE INTO companion_pace VALUES(1,0,'active');`);
  const prefs=db.prepare('SELECT enabled,revision FROM companion_control WHERE id=1');
  // It is lively, or it was asked to be quiet.
  const getPace=db.prepare("SELECT revision AS paceRevision,CASE mode WHEN 'manual' THEN 'manual' ELSE 'active' END AS pace FROM companion_pace WHERE id=1");
  function settings() {
    const {enabled,revision}=prefs.get(),state=memoryHistory.status(),recording=state.recording && !state.incomplete;
    return {enabled:!!enabled,revision,recording,active:!!enabled && recording};
  }
  /** What may be looked at now. `revision` changes with every setting that has a say in it. */
  function snapshot() {const {active,revision}=settings();return {active,revision:String(revision)};}
  function handle({method,body}) {
    if (!isWorkspaceRequest()) throw fail(403,'Open Reminique in the app.');
    if (method!=='POST') throw fail(405,'Unsupported method.');
    const {action}=body||{},exact=(...keys)=>Object.keys(body).length===keys.length+1 && keys.every(key=>Object.hasOwn(body,key));
    if (!['read','pace','toggle','clear'].includes(action)) throw invalid();
    if (action==='pace' && !exact()) {
      if (!exact('revision','mode') || !['active','manual'].includes(body.mode)) throw invalid();
      if (!db.prepare('UPDATE companion_pace SET revision=revision+1,mode=? WHERE id=1 AND revision=?').run(body.mode,body.revision).changes) throw stale();
    } else if (action==='toggle' || action==='clear') {
      if (!(action==='clear' ? exact('revision') : exact('revision','enabled') && typeof body.enabled==='boolean')) throw invalid();
      if (body.revision!==prefs.get().revision) throw stale();
      db.prepare('UPDATE companion_control SET enabled=?,revision=revision+1 WHERE id=1').run(action==='clear' ? prefs.get().enabled : +body.enabled);
    } else if (!exact()) throw invalid();
    return {...settings(),...getPace.get()};
  }
  return {handle,snapshot,enabled:()=>settings().active,pace:()=>getPace.get()};
}
