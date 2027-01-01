import { isIntimate } from './reminique-known.mjs';
import { dayOf } from './reminique-friend.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});

/** What an AI connected from outside may be told when it asks: what the person told the star, and what they always do. Nothing intimate. */
export function createSharing({db,continuity,told,habits}) {
  db.exec(`CREATE TABLE IF NOT EXISTS reminique_external(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,enabled INTEGER NOT NULL);
    INSERT OR IGNORE INTO reminique_external VALUES(1,0,1);`);
  function read() {
    const {revision,enabled}=db.prepare('SELECT revision,enabled FROM reminique_external WHERE id=1').get();
    return {revision,enabled:!!enabled};
  }
  function save(input) {
    if (!input || Object.keys(input).sort().join()!=='enabled,revision' || !Number.isSafeInteger(input.revision) || typeof input.enabled!=='boolean') throw fail(400,'Invalid external sharing settings.');
    if (!db.prepare('UPDATE reminique_external SET revision=revision+1,enabled=? WHERE id=1 AND revision=?').run(+input.enabled,input.revision).changes) throw fail(409,'External sharing settings changed.');
    return read();
  }
  async function context() {
    if (!read().enabled || !continuity.enabled()) return {status:'unavailable'};
    const lines=told().filter(({text})=>!isIntimate(text)).slice(-40).map(({at,kind,text})=>({day:dayOf(at),kind,text}));
    const usual=[];
    for (const media of ['image','video']) for (const {what,value,days} of await habits(media)) if (!isIntimate(String(value))) usual.push({media,what,value,days});
    if (!read().enabled || !continuity.enabled()) return {status:'unavailable'};
    return lines.length || usual.length?{status:'ready',told:lines,habits:usual}:{status:'empty'};
  }
  return {read,save,context};
}
