import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const identity=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max=65536)=>typeof value==='string'&&!value.includes('\0')?value.slice(0,max):'';
const stamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():'';
const extensions={png:'image',jpg:'image',jpeg:'image',webp:'image',avif:'image',mp4:'video',webm:'video',mov:'video',mkv:'video',m4v:'video',wav:'audio',flac:'audio',mp3:'audio',ogg:'audio',m4a:'audio',opus:'audio'};
const names={prompt:'Prompt',negativePrompt:'Negative prompt',style:'Music style',lyrics:'Lyrics',text:'Spoken words',instruction:'Voice direction',referenceText:'Reference transcript',script:'Radio script'};
const receiptKey=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function voiceFields(settings){return [['text',settings.text],['instruction',settings.instruction||settings.instruct],['referenceText',settings.referenceText]];}
function radioFields(settings){
  const cast=(Array.isArray(settings.cast)?settings.cast:[]).slice(0,8).map(row=>({id:text(row.id,200),name:text(row.name,60),speaker:text(row.speaker,100),instruct:text(row.instruct,500)}));
  const lines=(Array.isArray(settings.lines)?settings.lines:[]).slice(0,60).map(row=>({...(identity(row.id)?{id:row.id}:{}),castId:text(row.castId,200),text:text(row.text,2000),...(typeof row.pause==='number'&&Number.isFinite(row.pause)&&row.pause>=0&&row.pause<=5?{pause:row.pause}:{}),...(typeof row.instruct==='string'?{instruct:text(row.instruct,250)}:{})}));
  return lines.some(row=>row.text.trim())?[['script',JSON.stringify({cast,lines},null,2)]]:[];
}
function channelsFor(kind,settings){
  const fields=kind==='voice'?voiceFields(settings):kind==='radio'?radioFields(settings):kind==='music'?[['style',settings.style],['lyrics',settings.lyrics]]:[['prompt',settings.prompt],['negativePrompt',settings.negativePrompt]];
  return fields.flatMap(([name,value])=>{const content=text(value,262144);return content.trim()?[{name,text:content}]:[];});
}
function imageEditChannels(job){
  if(job.origin!=='composer-image'||!plain(job.settings)||!['reference-edit','native-inpaint','flux3-reference-edit','moss-image-edit','moss-image'].includes(job.settings.engine)&&!job.settings.replacementPrompt)return [];
  const positive=[],negative=[],nodes=plain(job.prompt)?job.prompt:{},positiveIds=new Set(),negativeIds=new Set();
  for(const node of Object.values(nodes).slice(0,2000)){for(const[name,set]of [['positive',positiveIds],['negative',negativeIds]])if(Array.isArray(node?.inputs?.[name])&&typeof node.inputs[name][0]==='string')set.add(node.inputs[name][0]);}
  for(const [id,node] of Object.entries(nodes).slice(0,2000)){
    if(!plain(node)||!plain(node.inputs))continue;
    const target=negativeIds.has(id)&&!positiveIds.has(id)||/negative/i.test(text(node._meta?.title,160))?negative:positive;
    if(['TextEncodeQwenImage21','TextEncodeMOSSImageEdit'].includes(node.class_type)){
      if(typeof node.inputs.prompt==='string')target.push(node.inputs.prompt);
      if(typeof node.inputs.negative_prompt==='string')negative.push(node.inputs.negative_prompt);
    }else if(node.class_type==='CLIPTextEncode'&&typeof node.inputs.text==='string'){
      target.push(node.inputs.text);
    }
  }
  return [['prompt',positive],['negativePrompt',negative]].flatMap(([name,values])=>{const content=[...new Set(values)].filter(value=>value.trim()).join('\n\n');return content?[{name,text:content}]:[];});
}
function combine(channels){
  const positive=channels.filter(row=>row.name!=='negativePrompt'),negative=channels.find(row=>row.name==='negativePrompt')?.text||'';
  return {positive:positive.length===1?positive[0].text:positive.map(row=>`${names[row.name]}\n${row.text}`).join('\n\n'),negative};
}
const assetOutput=(asset,mediaType,filename)=>identity(asset?.assetId)?{assetId:asset.assetId,mediaType,filename:text(filename,255),url:`/api/gallery/images/${encodeURIComponent(asset.assetId)}/file`}:null;

// Only known generation-owner settings are inspected. Chat, system prompts,
// analysis/assistant jobs and arbitrary workflow node inputs are never stored.
export function generatedPromptFromEvent(event){
  const job=event?.data;if(!plain(job)||!['complete','completed','succeeded'].includes(job.status))return null;
  let engine,kind,receiptId,environmentId,settings,outputs=[],submittedAt;
  if(event.kind==='comfy-job'){
    kind={'composer-image':'image','composer-video':'video','composer-music':'music','composer-radio':'radio'}[job.origin];
    if(!kind||!identity(job.promptId)||!identity(job.environmentId)||job.outputsFinalized!==true||!plain(job.settings))return null;
    engine='comfy';receiptId=job.promptId;environmentId=job.environmentId;settings=job.settings;submittedAt=stamp(job.submittedAt);
    outputs=(Array.isArray(job.files)?job.files:[]).slice(0,100).flatMap((file,index)=>{
      if(!plain(file)||file.type!=='output'||typeof file.filename!=='string'||/[\\/\x00-\x1f]/.test(file.filename))return[];
      const mediaType=extensions[path.extname(file.filename).slice(1).toLowerCase()];if(!mediaType)return[];
      const linked=assetOutput(job.assetRegistrations?.[index]||(job.mcpImageAsset?.fileIndex===index?job.mcpImageAsset:null),mediaType,file.filename);
      return[{fileIndex:index,filename:text(file.filename,255),mediaType,url:`/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(receiptId)}&index=${index}`,...linked}];
    });
  }else if(event.kind==='voice'&&job.kind==='tts'&&identity(job.id)&&plain(job.settings)&&plain(job.result)&&typeof job.result.url==='string'&&job.result.url===`/api/voice/runs/${job.id}/file`){
    engine='voice';kind='voice';receiptId=job.id;settings=job.settings;submittedAt=stamp(job.createdAt);
    outputs=[{filename:text(job.name||'Voice recording',255),mediaType:'audio',url:job.result.url,...assetOutput(job.saved,'audio',job.name||'Voice recording')}];
  }else return null;
  if(!outputs.length||!submittedAt)return null;
  const channels=kind==='image'&&settings.replacementPrompt!==undefined?imageEditChannels(job):channelsFor(kind,settings);if(!channels.length)return null;
  const combined=combine(channels);if(!combined.positive.trim()||Buffer.byteLength(JSON.stringify(channels))>3*1024*1024)return null;
  const model=text(settings.modelName||settings.modelId||settings.model||settings.checkpoint||settings.models?.primary||settings.models?.diffusion||settings.models?.unet||job.recipeId,500);
  return {id:'generated_'+receiptKey([engine,environmentId||'',receiptId]),kind,title:text(job.name||`${kind} generation`,160),model,createdAt:stamp(job.finishedAt)||stamp(job.updatedAt)||submittedAt,
    submittedAt,...combined,channels,outputs,provenance:{engine,...(environmentId?{environmentId}:{}),receiptId}};
}

// Edits of a selected area or a whole picture are recorded with the edit
// owner's name; everything else is something made from a prompt.
const EDIT_TITLE="(title='Modify selected area' OR lower(title) LIKE '%instruction edit%' OR lower(title) LIKE '%image edit%')";
const SCOPES=['made','image','video','music','voice','edit'];
const isEdit=item=>item.title==='Modify selected area'||/instruction edit|image edit/i.test(item.title||'');
export const scopeOf=item=>isEdit(item)?'edit':item.kind==='radio'?'voice':item.kind;
function scopeClause(scope){
  if(scope==='edit')return EDIT_TITLE;
  if(scope==='made')return 'NOT '+EDIT_TITLE;
  if(scope==='voice')return "kind IN ('voice','radio') AND NOT "+EDIT_TITLE;
  return "kind='"+scope+"' AND NOT "+EDIT_TITLE;
}

export function createGeneratedPromptArchive({dataDir,clock=()=>Date.now()}={}){
  if(typeof dataDir!=='string'||!path.isAbsolute(dataDir))throw fail(500,'Use the application prompt data directory.');
  mkdirSync(dataDir,{recursive:true});const db=new DatabaseSync(path.join(dataDir,'prompts.sqlite3'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS generated_prompt_archive(id TEXT PRIMARY KEY,kind TEXT NOT NULL,created_at TEXT NOT NULL,title TEXT NOT NULL,model TEXT NOT NULL,positive TEXT NOT NULL,negative TEXT NOT NULL,payload TEXT NOT NULL); CREATE INDEX IF NOT EXISTS generated_prompt_archive_order ON generated_prompt_archive(created_at DESC,id); CREATE TABLE IF NOT EXISTS generated_prompt_archive_meta(id INTEGER PRIMARY KEY CHECK(id=1),activated_at TEXT NOT NULL);');
  if(!db.prepare('PRAGMA table_info(generated_prompt_archive)').all().some(row=>row.name==='deleted_at'))db.exec('ALTER TABLE generated_prompt_archive ADD COLUMN deleted_at TEXT;');
  db.exec('CREATE TABLE IF NOT EXISTS generated_prompt_archive_tombstones(id TEXT PRIMARY KEY,deleted_at TEXT NOT NULL);');
  db.prepare('INSERT OR IGNORE INTO generated_prompt_archive_meta VALUES(1,?)').run(new Date(clock()).toISOString());
  const activatedAt=db.prepare('SELECT activated_at FROM generated_prompt_archive_meta WHERE id=1').get().activated_at;
  const read=id=>{if(typeof id!=='string'||!/^generated_[a-f0-9]{64}$/.test(id))throw fail(400,'Choose a recorded generated prompt.');const row=db.prepare('SELECT payload,deleted_at FROM generated_prompt_archive WHERE id=?').get(id);if(!row)throw fail(404,'Generated prompt not found.');return {...JSON.parse(row.payload),deletedAt:row.deleted_at||null};};
  let closed=false;
  return {
    capture(event){
      if(closed)return null;const item=generatedPromptFromEvent(event);if(!item||item.submittedAt<activatedAt)return null;
      if(db.prepare('SELECT 1 FROM generated_prompt_archive_tombstones WHERE id=?').get(item.id))return {id:item.id,created:false,deleted:true};
      const existing=db.prepare('SELECT payload FROM generated_prompt_archive WHERE id=?').get(item.id);
      if(existing){
        const prior=JSON.parse(existing.payload),outputs=new Map(prior.outputs.map(row=>[row.fileIndex??row.filename,row]));
        for(const output of item.outputs){const key=output.fileIndex??output.filename,previous=outputs.get(key),merged={...previous,...output};if(previous?.assetId&&!output.assetId){merged.assetId=previous.assetId;merged.url=previous.url;}outputs.set(key,merged);}
        const next={...prior,outputs:[...outputs.values()]};if(JSON.stringify(next)!==existing.payload)db.prepare('UPDATE generated_prompt_archive SET payload=? WHERE id=?').run(JSON.stringify(next),item.id);
        return {id:item.id,created:false};
      }
      db.prepare('INSERT OR IGNORE INTO generated_prompt_archive(id,kind,created_at,title,model,positive,negative,payload) VALUES(?,?,?,?,?,?,?,?)').run(item.id,item.kind,item.createdAt,item.title,item.model,item.positive,item.negative,JSON.stringify(item));
      return {id:item.id,created:true};
    },
    get:read,
    list(query={}){
      const values=query instanceof URLSearchParams?Object.fromEntries(query):query;
      if(!plain(values)||Object.keys(values).some(key=>!['offset','limit','q','kind','trashed'].includes(key)))throw fail(400,'Use supported generated prompt filters.');
      const integer=(value,fallback,max)=>{if(value===undefined)return fallback;if(!/^(?:0|[1-9]\d*)$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)>max)throw fail(400,'Choose a valid generated prompt page.');return Number(value);};
      const offset=integer(values.offset,0,10000000),limit=integer(values.limit,48,100),q=text(values.q,500),kind=values.kind||'all';
      if(!limit||!['all','image','video','music','voice','radio'].includes(kind)||values.q!==undefined&&typeof values.q!=='string')throw fail(400,'Choose a supported generated prompt kind and search.');
      if(values.trashed!==undefined&&!['true','false'].includes(values.trashed))throw fail(400,'Choose active or trashed generated prompts.');
      const where=[values.trashed==='true'?'deleted_at IS NOT NULL':'deleted_at IS NULL'],args=[];if(kind!=='all'){where.push('kind=?');args.push(kind);}if(q){where.push("(instr(lower(title||' '||model||' '||positive||' '||negative),lower(?))>0)");args.push(q);}
      const clause=where.length?' WHERE '+where.join(' AND '):'',total=db.prepare('SELECT COUNT(*) AS n FROM generated_prompt_archive'+clause).get(...args).n;
      const rows=db.prepare('SELECT payload,deleted_at FROM generated_prompt_archive'+clause+' ORDER BY created_at DESC,id LIMIT ? OFFSET ?').all(...args,limit,offset).map(row=>({...JSON.parse(row.payload),deletedAt:row.deleted_at||null}));
      return {items:rows.map(item=>({...item,positive:item.positive.slice(0,1200),negative:item.negative.slice(0,400),channels:item.channels.map(channel=>({...channel,text:channel.text.slice(0,400)})),truncated:item.positive.length>1200||item.negative.length>400||item.channels.some(channel=>channel.text.length>400)})),total,offset,limit,activatedAt};
    },
    // One row per distinct prompt: the same kind, words and negative words run
    // again and again (a retry, a re-roll, an AI that keeps generating) read as
    // one prompt with its runs. Edits of a selected area are their own scope.
    groups(query={}){
      const values=query instanceof URLSearchParams?Object.fromEntries(query):query;
      if(!plain(values)||Object.keys(values).some(key=>!['offset','limit','q','scope','trashed'].includes(key)))throw fail(400,'Use supported generated prompt group filters.');
      const integer=(value,fallback,max)=>{if(value===undefined)return fallback;if(!/^(?:0|[1-9]\d*)$/.test(String(value))||!Number.isSafeInteger(Number(value))||Number(value)>max)throw fail(400,'Choose a valid generated prompt page.');return Number(value);};
      const offset=integer(values.offset,0,10000000),limit=integer(values.limit,48,100),q=text(values.q,500),scope=values.scope||'made';
      if(!limit||!SCOPES.includes(scope)||values.q!==undefined&&typeof values.q!=='string')throw fail(400,'Choose a supported generated prompt scope and search.');
      if(values.trashed!==undefined&&!['true','false'].includes(values.trashed))throw fail(400,'Choose active or trashed generated prompts.');
      const base=[values.trashed==='true'?'deleted_at IS NOT NULL':'deleted_at IS NULL'],args=[];
      if(q){base.push("(instr(lower(title||' '||model||' '||positive||' '||negative),lower(?))>0)");args.push(q);}
      const scoped=[...base,scopeClause(scope)].filter(Boolean),clause=' WHERE '+scoped.join(' AND ');
      const total=db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM generated_prompt_archive'+clause+' GROUP BY kind,positive,negative)').get(...args).n;
      const runs=db.prepare('SELECT COUNT(*) AS n FROM generated_prompt_archive'+clause).get(...args).n;
      const counts=Object.fromEntries(SCOPES.map(name=>[name,db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM generated_prompt_archive WHERE '+[...base,scopeClause(name)].filter(Boolean).join(' AND ')+' GROUP BY kind,positive,negative)').get(...args).n]));
      const rows=db.prepare('SELECT payload,deleted_at,MAX(created_at) AS last_at,MIN(created_at) AS first_at,COUNT(*) AS runs FROM generated_prompt_archive'+clause+' GROUP BY kind,positive,negative ORDER BY last_at DESC LIMIT ? OFFSET ?').all(...args,limit,offset);
      const items=rows.map(row=>{const item=JSON.parse(row.payload);return {id:item.id,kind:item.kind,scope:scopeOf(item),title:item.title,model:item.model,createdAt:item.createdAt,submittedAt:item.submittedAt,firstAt:row.first_at,runs:row.runs,positive:item.positive.slice(0,600),negative:item.negative.slice(0,200),outputs:item.outputs.slice(0,4),deletedAt:row.deleted_at||null,truncated:item.positive.length>600||item.negative.length>200};});
      return {items,total,runs,counts,offset,limit,scope,activatedAt};
    },
    // Every run of the prompt one record belongs to, newest first.
    runs(id){
      const item=read(id),rows=db.prepare('SELECT payload,deleted_at FROM generated_prompt_archive WHERE kind=? AND positive=? AND negative=? AND (deleted_at IS NULL)=? ORDER BY created_at DESC,id LIMIT 200').all(item.kind,item.positive,item.negative,item.deletedAt?0:1);
      const total=db.prepare('SELECT COUNT(*) AS n FROM generated_prompt_archive WHERE kind=? AND positive=? AND negative=? AND (deleted_at IS NULL)=?').get(item.kind,item.positive,item.negative,item.deletedAt?0:1).n;
      return {item:{...item,scope:scopeOf(item)},runs:rows.map(row=>{const run=JSON.parse(row.payload);return {id:run.id,title:run.title,model:run.model,createdAt:run.createdAt,submittedAt:run.submittedAt,outputs:run.outputs,provenance:run.provenance,deletedAt:row.deleted_at||null};}),total};
    },
    trash(id){read(id);db.prepare('UPDATE generated_prompt_archive SET deleted_at=COALESCE(deleted_at,?) WHERE id=?').run(new Date(clock()).toISOString(),id);return {item:read(id)};},
    restore(id){read(id);db.prepare('UPDATE generated_prompt_archive SET deleted_at=NULL WHERE id=?').run(id);return {item:read(id)};},
    remove(id){db.exec('BEGIN IMMEDIATE');try{const item=read(id);if(!item.deletedAt)throw fail(409,'Move this generated prompt to Trash before permanently deleting it.');db.prepare('INSERT OR IGNORE INTO generated_prompt_archive_tombstones VALUES(?,?)').run(id,new Date(clock()).toISOString());db.prepare('DELETE FROM generated_prompt_archive WHERE id=?').run(id);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}return {id,deleted:true,outputsPreserved:true};},
    close(){if(!closed){closed=true;db.close();}},
  };
}
