import { receiptKey } from './reminique-keys.mjs';
import { imageEditPath } from './reminique-edit-memory.mjs';
import { renderFocus } from './reminique-improvement.mjs';
import { renderProcesses } from './reminique-render-process.mjs';
import { historyTransaction } from './reminique-history-recovery.mjs';
import { completedOutput, currentAsset, matchingJobs, matchesOutputTime, revisionKey, runKey, soleImageOutput, visitImageFiles } from './reminique-evidence.mjs';
import { skipsMemory } from './reminique-intent.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { preferenceContext } from './reminique-preference-scope.mjs';
import { pictureExpressions, pictureTargets } from './reminique-picture.mjs';
import { measurePicture, pictureReadings } from './reminique-picture-review.mjs';

const day=86400000;
const identify=job=>job.origin==='composer-image'?runKey(job.environmentId,job.promptId):null;
const submission=job=>receiptKey([job.submittedAt,job.settings]);
const imageJob=job=>job.origin==='composer-image' && !job.purpose && !job.madeBy?.test &&
  job.settings?.modelName && job.settings.recipeId && job.settings.prompt && !skipsMemory(job.settings.prompt);

export function setupRenderMemory(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_render_wait(
      run TEXT PRIMARY KEY,stamp TEXT NOT NULL,scope TEXT NOT NULL,at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_render_samples(
      asset TEXT PRIMARY KEY,stamp TEXT NOT NULL,run TEXT UNIQUE NOT NULL,at INTEGER NOT NULL,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS memory_render_age ON memory_render_samples(at);
    CREATE INDEX IF NOT EXISTS memory_render_models ON memory_render_samples(json_extract(data,'$.model'),at);
    CREATE INDEX IF NOT EXISTS memory_render_controls ON memory_render_samples(json_extract(data,'$.condition'))
      WHERE json_array_length(data,'$.cues')=0;
    CREATE TRIGGER IF NOT EXISTS memory_render_forget AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_render_samples WHERE asset=NEW.asset;
    END;
    CREATE TRIGGER IF NOT EXISTS memory_render_reset AFTER UPDATE OF epoch ON memory_model_control BEGIN
      DELETE FROM memory_render_wait;
    END;`);
}

export const imageIntent=text=>({scene:preferenceContext('image',text),targets:pictureTargets(text)});

// A submitted name identifies a setting, not the bytes of a model. Keep opaque
// references to the ordered stack. The actual prompt and files stay with their owners.
function observation(job,review,home) {
  const values=pictureReadings(review);
  if(!values)return;
  const {prompt,modelName,recipeId,loras=[],generation={},...other}=job.settings;
  const cues=pictureExpressions(prompt).map(cue=>({...cue,
    state:review.checks.find(c=>c.topic===cue.topic)?.state}));
  const {seed,steps,cfg,sampler,scheduler,...extraGeneration}=generation;
  const info={source:home?'home':'composer',recipe:recipeId,model:receiptKey([job.environmentId,recipeId,modelName]),
    loras:loras.map(l=>({key:receiptKey([job.environmentId,l.name]),model:l.strengthModel,clip:l.strengthClip})),
    seed,steps,cfg,sampler,scheduler,width:review.width,height:review.height,
    refined:!!other.includeRefiner,upscaled:!!other.includeUpscale,
    intent:home?.intent??imageIntent(prompt),edited:home?.edited,cues,values};
  if(!home){
    const {negativePrompt,width,height,includeRefiner,includeUpscale,...pipeline}=other;
    if(Number.isSafeInteger(seed)&&seed>=0)info.focus=renderFocus(prompt,cues);
    info.promptKey=receiptKey(prompt);
    info.negativeKey=receiptKey(negativePrompt??'');
    info.otherKey=receiptKey([extraGeneration,pipeline]);
  }
  // A control is comparable only when the entire remaining prompt, seed,
  // environment and pipeline agree. Do not strip arbitrary matching words.
  if(!Number.isSafeInteger(seed)||seed<0||other.includeRefiner||other.includeUpscale||other.remix||
      other.width!==review.width||other.height!==review.height)return info;
  let base=prompt.trim();
  if(cues.length){
    const phrase=cues[0].phrase;
    if(cues.length!==1||!phrase||!base.toLowerCase().startsWith(phrase+'. '))return info;
    base=base.slice(phrase.length+2).trim();
  }
  if(base)info.condition=receiptKey([job.environmentId,recipeId,modelName,loras,generation,other,base]);
  return info;
}

export function createRenderMemory({open,scope,workMedia,resultAsset,resultAssets,now}) {
  let timer,active,closed=false,backoff=2500;
  const version=(id,tests,job)=>{
    if(open().prepare('SELECT 1 FROM excluded WHERE asset=? UNION ALL SELECT 1 FROM memory_omitted WHERE asset=?').get(id,id))return null;
    const row=resultAsset(id);
    if(!currentAsset(id,row))return;
    const stamp=revisionKey(id,row.signature);
    if(row.mediaType!=='image'||!matchesOutputTime(job,row)||tests.has(stamp)||
        job.mcpImageAsset && row.signature!==job.mcpImageAsset.signature)return null;
    if(workMedia().imageLibrary([id],tests).has(id))return stamp;
  };
  function save(job,asset,stamp,review,initial,home) {
    if(closed||!initial||scope()!==initial)return;
    const info=observation(job,review,home);
    if(!info)return;
    const db=open();
    historyTransaction(db,()=>{
      const added=db.prepare('INSERT OR IGNORE INTO memory_render_samples VALUES(?,?,?,?,?)')
        .run(asset,stamp,identify(job),now(),JSON.stringify(info));
      if(added.changes){
        db.prepare('DELETE FROM memory_render_samples WHERE at<=?').run(now()-90*day);
        db.exec('UPDATE memory_model_control SET revision=revision+1');
      }
    });
  }

  // Home uses the MCP image transport. Only the claimed local receipt can
  // associate its intent and already measured original with that exact save.
  async function home(asset,review,final,initial,details) {
    if(!final.requestId||!workMedia||!pictureReadings(review)||!initial||scope()!==initial)return;
    const api=workMedia(),tests=await api.tests();
    if(closed||scope()!==initial)return;
    const jobs=api.jobs().filter(j=>j.environmentId===final.environmentId&&j.requestId===final.requestId);
    const j=jobs[0],saved=j?.mcpImageAsset;
    if(jobs.length!==1||j.status!=='complete'||j.madeBy?.feature!=='mcp'||!imageJob(j)||
        !identify(j)||saved?.assetId!==asset||saved.fileIndex!==soleImageOutput(j)||saved.fileIndex<0||
        j.settings.prompt!==final.prompt||j.settings.recipeId!==details.recipe||j.settings.generation.seed!==final.seed)return;
    const stamp=version(asset,tests,j);
    if(stamp)save(j,asset,stamp,review,initial,details);
  }

  // Persist only a ticket for an interactive submission. A rescan, restored
  // job, or subsequent edit of an old job can never create a new ticket.
  function prepare() {
    if(!workMedia||!isWorkspaceRequest())return;
    const initial=scope();
    if(!initial)return;
    return job=>{
      if(closed||job.madeBy?.feature!=='composer'||!imageJob(job)||!identify(job)||scope()!==initial)return;
      const key=identify(job);
      open().prepare(`INSERT OR IGNORE INTO memory_render_wait SELECT ?,?,?,?
        WHERE NOT EXISTS(SELECT 1 FROM memory_render_samples WHERE run=?)`)
        .run(key,submission(job),initial,now(),key);
      if(job.status==='complete')wake();
    };
  }

  // Wait for the gallery watcher outside the job commit. One worker, no
  // original reads on progress events or a walk through the image library.
  async function drain() {
    const db=open();
    db.prepare('DELETE FROM memory_render_wait WHERE at<=?').run(now()-day);
    const waiting=new Map(db.prepare('SELECT * FROM memory_render_wait').all().map(r=>[r.run,r]));
    if(!waiting.size)return;
    const initial=scope(),api=workMedia();
    const jobs=matchingJobs(api,waiting,identify);
    const drop=db.prepare('DELETE FROM memory_render_wait WHERE run=?');
    for(const [key,row] of waiting){
      const j=jobs.get(key);
      if(!initial||row.scope!==initial||j?.madeBy?.feature!=='composer'||!imageJob(j)||row.stamp!==submission(j)||
          !['complete','running','queued'].includes(j.status)){
        drop.run(key);
        jobs.delete(key);
      }else if(j.status!=='complete')jobs.delete(key);
    }
    if(!jobs.size)return;
    const found=new Map();
    await visitImageFiles(api,jobs,(id,key,index)=>{
      const j=jobs.get(key);
      if(soleImageOutput(j)===index)found.set(key,!found.has(key)&&completedOutput(j,'image',index,id)?id:null);
    });
    const tests=await api.tests();
    let retry=false;
    for(const [key,j] of jobs){
      if(closed||initial!==scope())return;
      const id=found.get(key);
      if(soleImageOutput(j)<0||id===null){drop.run(key);continue;}
      try{
        const stamp=id&&version(id,tests,j);
        if(stamp===null){drop.run(key);continue;}
        if(!stamp){retry=true;continue;}
        const {buffer}=await api.image(id);
        if(closed||initial!==scope())return;
        const review=await measurePicture(buffer,j.settings);
        const latest=await api.tests();
        if(closed||initial!==scope())return;
        if(submission(j)===waiting.get(key).stamp&&version(id,latest,j)===stamp)save(j,id,stamp,review,initial);
        drop.run(key);
      }catch{retry=true;}
    }
    return retry;
  }
  function wake(delay=500){
    if(closed||!workMedia)return;
    clearTimeout(timer);
    timer=setTimeout(()=>{
      timer=null;
      if(active){wake();return;}
      active=drain().catch(()=>true).then(retry=>{
        active=null;
        backoff=retry?Math.min(300000,backoff*2):2500;
        if(retry&&!timer)wake(backoff);
      });
    },delay);
    timer.unref();
  }

  // Resolve adoption and edits anew. Clearing a final or choosing another
  // branch must take effect without rewriting any generation observation.
  async function read(experience,signal,{asset,model}={}) {
    const initial=scope();
    if(!initial||!workMedia||!resultAssets)return {items:[],processes:[]};
    const db=open(),start=now()-90*day;
    const filter=asset?' AND asset=?':model?" AND json_extract(data,'$.model')=?":'';
    const query=db.prepare('SELECT asset,stamp,run,data FROM memory_render_samples WHERE at>?'+filter+' ORDER BY at DESC,asset LIMIT 257');
    const args=asset||model?[start,asset||model]:[start];
    if(!asset&&!query.get(...args))return {items:[],processes:[]};
    const process=renderProcesses();
    const state=await experience(process.collect);
    signal?.throwIfAborted();
    if(closed||scope()!==initial)return {items:[],processes:[]};
    const tree=state.decisions(),roots=state.groups;
    if(!roots)return {items:[],processes:[],partial:true};
    // Measurements belong to the original. A focused edit lookup may
    // follow verified editor receipts, never an inferred sibling.
    if(asset&&roots.has(asset)){
      const trail=imageEditPath(tree,asset);
      if(!trail||trail.root!==roots.get(asset))return {items:[],processes:[],partial:!!state.partial};
      args[1]=trail.root;
    }
    const rows=query.all(...args);
    const parse=row=>({...row,info:JSON.parse(row.data)});
    const page=rows.slice(0,256).map(parse);
    // A focused lookup can reach older siblings without scanning the catalog.
    const runs=asset&&page.length&&!state.partial?process.neighbors(page[0].run,256):[];
    const siblings=runs.length?db.prepare(`SELECT asset,stamp,run,data FROM memory_render_samples
      WHERE run IN (SELECT value FROM json_each(?)) AND at>?`).all(JSON.stringify(runs),start).map(parse):[];
    // Search the whole retained interval, even when the baseline is outside
    // this page. Two possible controls are ambiguous and never averaged.
    const conditions=page.flatMap(({info})=>info.condition&&info.cues.length?[info.condition]:[]);
    const matches=db.prepare(`SELECT asset,stamp,data FROM memory_render_samples
      WHERE json_array_length(data,'$.cues')=0 AND at>?
        AND json_extract(data,'$.condition') IN (SELECT value FROM json_each(?))
      GROUP BY json_extract(data,'$.condition') HAVING count(*)=1`).all(start,JSON.stringify(conditions));
    const ids=[...new Set([...page,...siblings,...matches].map(r=>r.asset))];
    const allowed=workMedia().imageLibrary(ids,state.tests);
    const current=new Map(resultAssets(ids).map(item=>[item.id,item]));
    const live=({asset,stamp})=>{
      const row=current.get(asset);
      return allowed.has(asset)&&!roots.has(asset)&&row?.signature&&revisionKey(asset,row.signature)===stamp;
    };
    const controls=new Map(matches.filter(live).map(row=>{
      const {condition,values}=JSON.parse(row.data);
      return [condition,values];
    }));
    const visible=page.filter(live);
    const items=visible.map(({asset,info})=>{
      // Only the process comparison uses these private fingerprints.
      const {condition,...item}=info;
      for(const key of ['promptKey','negativeKey','otherKey','focus'])delete item[key];
      item.picked=!!state.picks?.get(asset)?.has(receiptKey(current.get(asset).signature));
      item.referenced=!!state.referenced?.has(asset);
      const work=tree?.works.get(asset);
      if(work)item.adopted={state:work.state,chosen:work.chosen,versions:work.members.length,
        edits:work.path?.slice(1).map(id=>tree.tree.changes.get(id)??{inferred:true})};
      const base=controls.get(condition);
      if(base&&item.cues.length===1){
        const field=item.cues[0].topic;
        item.delta=+(item.values[field]-base[field]).toFixed(1);
      }
      return {asset,...item};
    });
    const processes=visible.length?process.connect([...visible,...siblings.filter(live)],state,tree):[];
    return {items,processes,partial:!!state.partial||rows.length>256};
  }
  return {prepare,wake,home,read,close(){closed=true;clearTimeout(timer);}};
}
