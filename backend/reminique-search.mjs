import { once } from 'node:events';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { verifiedTests } from './reminique-evidence.mjs';
import { createKindred } from './reminique-kindred.mjs';
import { promptIndex, promptLead, setupPromptIndex } from './reminique-prompt-index.mjs';

// The person's earlier works by the words they were made with. What is written in another language than those works is put into their words by the
// connected AI first: it gets what is being written now, never an earlier text or a picture.
const validId=id=>typeof id==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id);

export function createWorkSearch({dataDir,gallery,excluded,think,rest}) {
  const kindred=createKindred({think,rest});
  let writer,reader,prompts,closed=false,epoch=0;
  function open() {
    if (closed) throw Error('Search closed');
    if (reader) return;
    const file=join(dataDir,'reminique-assets.sqlite');
    try {
      writer=new DatabaseSync(file,{timeout:1000});writer.exec('PRAGMA journal_mode=WAL');
      // What was kept of how pictures look, of model makers' pages and of what texts mean in numbers, for features that are gone since January 2027.
      const left=['embedding','previous_embedding','visual_build','visual_queue','creator_knowledge','settings','prompt_vector'].filter(name=>writer.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
      for (const table of left) writer.exec(`DROP TABLE ${table}`);
      if (left.length) writer.exec('VACUUM');
      setupPromptIndex(writer);
      reader=new DatabaseSync(file,{readOnly:true,timeout:1000});
      reader.prepare('ATTACH DATABASE ? AS catalog').run(join(dataDir,'gallery.sqlite3'));
      reader.function('allowed',id=>Number(validId(id) && !excluded.has(id)));
      prompts=promptIndex({writer,reader});
      for (const id of excluded) prompts.drop(id);
    } catch (error) {reader?.close();writer?.close();reader=writer=undefined;throw error;}
  }
  /** Which of these may come up: what the library shows, without what belongs to a character, a canvas or a test. */
  function visibility(signal,options) {
    let allowed;
    return async rows=>{
      if (!rows.length) return rows;
      allowed??=await (async()=>{
        const [production,characters,tests]=await Promise.all([gallery.refreshProductionLinks(),gallery.refreshCharacterLinks(),verifiedTests(dataDir)]);
        signal.throwIfAborted();
        return ['ready','not-configured'].includes(production?.status) && characters!==false ? ids=>gallery.shownPictures(ids,tests,options) : ()=>new Set();
      })();
      const kept=allowed(rows.map(row=>row.id));
      return rows.filter(row=>kept.has(row.id));
    };
  }
  /** Nothing when it can not be told just now: whoever asked may ask again, and what the AI was asked goes on meanwhile. */
  async function asked(signal,run) {
    const patience=AbortSignal.timeout(8000),bound=signal?AbortSignal.any([signal,patience]):patience,left=once(bound,'abort').then(()=>undefined);
    try {
      bound.throwIfAborted();open();
      while (prompts.follow()) {await yieldTurn();bound.throwIfAborted();}
      const work=run(bound);work.catch(()=>{});
      return await Promise.race([work,left]);
    } catch {return;}
    finally {signal?.throwIfAborted();}
  }
  /** What the text is compared by: its own words, or those of the works for it. `ask`: how the AI may be asked ('rest' once the writing rests, 'now', or not at all). */
  async function query(text,{signal,current,ask}) {
    const lead=promptLead(text);
    return await prompts.foreign(lead) && await kindred.of(lead,{signal,current,ask}) || [lead];
  }
  /** Everything made before from words like the ones being written: each work with its pictures. */
  const works=(text,signal,current=()=>true,{ask='rest',...options}={})=>asked(signal,async job=>{
    const wanted=await query(text,{signal,current,ask});
    return prompts.works(wanted,{capacity:60,visible:visibility(job,options),media:options.media});
  });
  /** One picture for each work whose words are like what is looked for. Nobody is offered anything here, so it may be further off, and no AI is asked. */
  const find=(text,signal,capacity=24)=>asked(signal,job=>prompts.match([promptLead(text)],{capacity,visible:visibility(job)}));
  return {works,find,
    /** Changes with everything that was shut out of it. */
    epoch:()=>closed?null:epoch,
    forget(id) {epoch++;try {open();prompts.drop(id);} catch { /* It stays out by `allowed` all the same. */ }},
    close() {closed=true;kindred.close();reader?.close();writer?.close();}};
}
