import { once } from 'node:events';
import { cpus, freemem } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { cpuCounters, cpuUsagePercent } from './comfy-resources.mjs';
import { verifiedTests } from './reminique-evidence.mjs';
import { promptIndex, promptLead, setupPromptIndex } from './reminique-prompt-index.mjs';
import { createWemm } from './reminique-wemm.mjs';
import { wemmMemoryLow } from './reminique-wemm-session.mjs';

// The person's earlier works by what the words they were made with mean. A comparing engine on this PC reads each text once, in rest hours; where it
// is not installed the words themselves are compared. Nothing of this leaves the PC, and it is the same with and without a connected AI.
const validId=id=>typeof id==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(id);

/** How many texts to read now, and when to look again. Only the pause before counts: otherwise the engine's own work would slow it down. */
function pacing(available=freemem) {
  let baseline,recovering=false,quietSince=performance.now(),lastActivity=-Infinity;
  const sample=()=>{try {return cpuCounters(cpus());} catch {return null;}};
  // Loading the engine takes nearly 4 GB. Letting go of it must not be the reason to load it again.
  function memoryLow(free=available()) {return recovering=wemmMemoryLow(()=>free) || recovering && free<10*1024**3;}
  return {memoryLow,resting() {baseline=sample();},activity() {lastActivity=quietSince=performance.now();},
    next() {
      const now=performance.now(),load=cpuUsagePercent(baseline,sample()),free=available();
      if (load===null || load>=20 || free<10*1024**3) quietSince=now;
      if (memoryLow(free) || load>=80) return {size:0,delay:30000};
      if (now-lastActivity<60000 || load===null || load>=50 || free<8*1024**3) return {size:4,delay:12000};
      return now-quietSince<300000 ? {size:8,delay:6000} : {size:16,delay:500};
    }};
}
function unit(values,dimension) {
  const norm=Array.isArray(values) && values.length===dimension && values.every(Number.isFinite) ? Math.hypot(...values) : 0;
  if (!(norm>1e-9)) throw Error('Unusable comparison');
  return Float32Array.from(values,n=>n/norm);
}

export function createWorkSearch({dataDir,gallery,excluded,busy,making=busy,recording=()=>false,available,encoder=createWemm({busy:making})}) {
  let writer,reader,prompts,active,timer,closed=false,epoch=0,retryAt=0;
  const pace=pacing(available);
  function open() {
    if (closed) throw Error('Search closed');
    if (reader) return;
    const file=join(dataDir,'reminique-assets.sqlite');
    try {
      writer=new DatabaseSync(file,{timeout:1000});writer.exec('PRAGMA journal_mode=WAL');
      // What was kept of how pictures look and of model makers' pages, for features that are gone since January 2027.
      for (const table of ['embedding','previous_embedding','visual_build','visual_queue','creator_knowledge','settings']) writer.exec(`DROP TABLE IF EXISTS ${table}`);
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
  const calm=async()=>!closed && !pace.memoryLow() && recording()===true && !await busy?.();

  // --- one thing at a time; whoever waits comes before the reading -------------------------------
  async function alone(signal,run,reading=false) {
    const controller=new AbortController();let finish;
    active={controller,reading,aside:false,done:new Promise(resolve=>{finish=resolve;})};
    try {return await run(signal?AbortSignal.any([signal,controller.signal]):controller.signal);}
    finally {active=undefined;finish();}
  }
  /** For somebody who is writing: nothing when it can not be told just now. Starting the engine takes some seconds; they may leave or stop waiting, and the start goes on. */
  async function asked(signal,current,run) {
    if (closed || active && !active.reading || Date.now()<retryAt || encoder.installed() && wemmMemoryLow(available)) return;
    const patience=AbortSignal.timeout(8000),bound=signal?AbortSignal.any([signal,patience]):patience,left=once(bound,'abort').then(()=>undefined);
    try {
      bound.throwIfAborted();open();
      if (encoder.installed() && await making?.()) return;
      while (active?.reading && !bound.aborted) {active.aside=true;await Promise.race([active.done,left]);}
      if (bound.aborted || active || closed || !current()) return;
      const limit=AbortSignal.timeout(30000),work=alone(limit,run);
      work.catch(()=>{if (limit.aborted) retryAt=Date.now()+60000;});
      return await Promise.race([work,left]);
    } catch {return;}
    finally {signal?.throwIfAborted();}
  }
  /** What the text is compared by. Without the engine, or before it has read anything: its words. */
  async function query(text,signal) {
    while (prompts.follow()) await yieldTurn();
    const lead=promptLead(text);
    if (!encoder.installed() || !prompts.counts(encoder.key).done) return {words:lead};
    return {model:encoder.key,vector:unit((await encoder.embed({dataDir,text:lead,signal}))[0],encoder.dimension)};
  }
  /** Everything made before from words that mean what is being written: each work with its pictures. */
  const works=(text,signal,current=()=>true,options)=>asked(signal,current,async job=>prompts.works(await query(text,job),{capacity:60,visible:visibility(job,options),media:options?.media}));
  /** One picture for each work that means what is looked for. Nobody is offered anything here, so it may be further off. */
  const find=(text,signal,capacity=24)=>asked(signal,()=>true,async job=>prompts.match(await query(text,job),{capacity,visible:visibility(job)}));
  /** Writing has begun, so a question is near. */
  const soon=current=>{if (encoder.installed()) void asked(undefined,current,job=>query('scene',job));};

  async function read(size) {
    if (active || !await calm() || active) return;
    open();
    while (prompts.follow()) await yieldTurn();
    if (!encoder.installed()) return;
    const model=encoder.key,rows=prompts.next(model,size);
    if (!rows.length) return;
    return alone(null,async signal=>{
      const worker=active;
      if (!await encoder.check(signal)) return;
      for (const [at,{digest,text}] of rows.entries()) {
        try {const [vector]=await encoder.embed({dataDir,text,signal});signal.throwIfAborted();prompts.save(model,digest,unit(vector,encoder.dimension));}
        catch (error) {prompts.again(model,rows.slice(signal.aborted?at:at+1));throw error;}
        if (worker.aside || !await calm()) {prompts.again(model,rows.slice(at+1));return;}
      }
      return true;
    },true);
  }
  function schedule(delay) {
    if (closed) return;
    pace.resting();
    timer=setTimeout(async()=>{
      let next=30000;
      try {
        const {size,delay}=pace.next();
        if (!size) {if (!active) await encoder.release?.();}
        else if (await read(size)) next=delay;
      } catch { /* Tried again on the next idle turn. */ }
      finally {schedule(next);}
    },delay);
    timer.unref?.();
  }
  schedule(10000);
  return {works,find,soon,read,
    /** Changes with everything that was shut out of it. */
    epoch:()=>closed?null:epoch,
    forget(id) {epoch++;try {open();prompts.drop(id);} catch { /* It stays out by `allowed` all the same. */ }},
    activity() {pace.activity();if (active?.reading) active.aside=true;encoder.activity?.();},
    close() {closed=true;clearTimeout(timer);active?.controller.abort();reader?.close();writer?.close();return Promise.allSettled([encoder.release?.()]);}};
}
