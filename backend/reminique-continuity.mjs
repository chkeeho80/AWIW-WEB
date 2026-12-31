import { isWorkspaceRequest } from './reminique-assist.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const invalid=()=>fail(400,'Invalid memory request.');
const stale=()=>fail(409,'Memory settings have changed.');

/** Whether the star may remember, and whether it may speak up by itself. Everything it does with the records asks here first. */
export function createContinuity({db,reference,controls,memoryHistory,conversations}) {
  db.exec('CREATE TABLE IF NOT EXISTS companion_control(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL);'+
    'INSERT OR IGNORE INTO companion_control VALUES(1,1,0)');
  const prefs=db.prepare('SELECT enabled,revision FROM companion_control WHERE id=1');
  function settings() {
    const {enabled,revision}=prefs.get(),auto=reference.read(),state=memoryHistory.status();
    const recording=state.recording && !state.incomplete;
    return {enabled:!!enabled,revision,recording,auto,omitted:new Set([...auto.excluded,...controls.hidden()]),active:!!enabled && recording && auto.enabled};
  }
  /** What may be looked at now. `revision` changes with every setting that has a say in it. */
  async function snapshot() {
    const {reasons}=await conversations(),state=settings();
    return {active:state.active,omitted:state.omitted,revision:[state.revision,reasons.read().revision,state.auto.revision].join('/')};
  }
  async function handle({method,body,signal}) {
    if (!isWorkspaceRequest()) throw fail(403,'Open Reminique in the app.');
    if (method!=='POST') throw fail(405,'Unsupported method.');
    const {action}=body||{},exact=(...keys)=>Object.keys(body).length===keys.length+1 && keys.every(key=>Object.hasOwn(body,key));
    if (!['read','pace','toggle','clear'].includes(action)) throw invalid();
    const {reasons}=await conversations();
    signal?.throwIfAborted();
    const relationship=()=>reasons.read().relationship;
    if (action==='pace' && !exact()) {
      if (!exact('revision','mode','relationshipRevision') || !['active','manual'].includes(body.mode)) throw invalid();
      const now=relationship();
      if (now.revision!==body.relationshipRevision || !reference.setPace(body.mode,body.revision)) throw stale();
      // Asked to speak again, it does not go on resting for the day.
      if (body.mode==='active' && now.quietUntil) reasons.updateRelationship({revision:body.relationshipRevision,quietToday:false});
    } else if (action==='toggle' || action==='clear') {
      if (!(action==='clear' ? exact('revision') : exact('revision','enabled') && typeof body.enabled==='boolean')) throw invalid();
      if (body.revision!==prefs.get().revision) throw stale();
      db.prepare('UPDATE companion_control SET enabled=?,revision=revision+1 WHERE id=1').run(action==='clear' ? prefs.get().enabled : +body.enabled);
    } else if (!exact()) throw invalid();
    const {enabled,revision,recording,active}=settings(),{revision:relationshipRevision,quietUntil}=relationship();
    return {enabled,revision,recording,active,...reference.readPace(),relationshipRevision,quietUntil};
  }
  return {handle,snapshot,enabled:()=>settings().active};
}
