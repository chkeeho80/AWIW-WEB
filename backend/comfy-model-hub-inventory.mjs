import {createHash} from 'node:crypto';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {inventoryHubFiles,hubComponentDirectory} from './comfy-model-hub-paths.mjs';
import {containsPath,inspectDownloadDirectory,assertDownloadDirectory,pathKey,validateDownloadPath} from './download-routing.mjs';
import {validModelRoleEvidence} from './model-role-evidence.mjs';

const signature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
const fail=(message)=>Object.assign(new Error(message),{statusCode:409,code:'inventory-unavailable'});
const validHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/i.test(value);

// A SHA cached by Assets or the Hub is usable only for the same unchanged file.
// Names and sizes narrow candidates but never establish model identity.
export function createHubInventory({db,getLocalModels=async()=>[],onVerified=async()=>{},roleEvidenceForHash=()=>[],clock=()=>Date.now()}){
  db.exec('CREATE TABLE IF NOT EXISTS local_files(path TEXT PRIMARY KEY,data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS inventory_folders(environment_id TEXT NOT NULL,path TEXT NOT NULL,PRIMARY KEY(environment_id,path));');
  const manualFolders=id=>db.prepare('SELECT path FROM inventory_folders WHERE environment_id=? ORDER BY rowid').all(id);
  async function verifiedHash(file){
    const row=db.prepare('SELECT data FROM local_files WHERE path=?').get(pathKey(file));if(!row)return null;
    const cached=JSON.parse(row.data);if(!validHash(cached.sha256))return null;
    await inspectDownloadDirectory(path.dirname(file));
    const stat=await fs.lstat(file,{bigint:true});if(!stat.isFile()||stat.isSymbolicLink()||signature(stat)!==cached.signature)return null;
    const roleEvidence=validModelRoleEvidence([...validModelRoleEvidence(cached.roleEvidence,{sha256:cached.sha256}),...validModelRoleEvidence(roleEvidenceForHash(cached.sha256),{sha256:cached.sha256})],{sha256:cached.sha256});
    return {path:file,signature:cached.signature,sha256:cached.sha256,sizeBytes:Number(stat.size),roleEvidence};
  }
  async function remember(file,sha256){
    const row=db.prepare('SELECT data FROM local_files WHERE path=?').get(pathKey(file.path)),cached=row?JSON.parse(row.data):null;
    const previous=cached?.signature===file.signature&&cached.sha256===sha256?validModelRoleEvidence(cached.roleEvidence,{sha256}):[];
    const roleEvidence=validModelRoleEvidence([...validModelRoleEvidence(file.roleEvidence,{sha256}),...validModelRoleEvidence(roleEvidenceForHash(sha256),{sha256}),...previous],{sha256});
    db.prepare('INSERT INTO local_files VALUES(?,?) ON CONFLICT(path) DO UPDATE SET data=excluded.data').run(pathKey(file.path),JSON.stringify({signature:file.signature,sha256,roleEvidence,checkedAt:new Date(clock()).toISOString()}));
    await onVerified({...file,sha256,roleEvidence});return sha256;
  }
  async function addFolder(id,folder,signal){
    signal?.throwIfAborted();
    const normalized=validateDownloadPath(folder),checked=await inspectDownloadDirectory(normalized);
    signal?.throwIfAborted();
    if(checked.absent.length)throw fail('Choose an existing folder to look for owned model files.');
    if(manualFolders(id).length>=12&&!manualFolders(id).some(item=>pathKey(item.path)===pathKey(normalized)))throw fail('Up to twelve additional folders can be searched for this installation.');
    db.prepare('INSERT OR IGNORE INTO inventory_folders VALUES(?,?)').run(id,normalized);
  }
  async function collect(ctx,chosen,signal){
    signal?.throwIfAborted();
    const variants=chosen.components.flatMap(c=>c.variants),sizes=variants.map(v=>v.sizeBytes).filter(Number.isFinite),sha256s=variants.map(v=>v.sha256).filter(validHash),out=new Map(),issues=[];
    for(const role of new Set(chosen.components.map(c=>c.role))){
      const relevant=chosen.components.filter(c=>c.role===role).flatMap(c=>c.variants);
      out.set(role,await inventoryHubFiles(ctx.folders[role]||[],relevant.map(v=>v.filename),{sizeBytes:relevant.map(v=>v.sizeBytes),signal}));
    }
    const manual=manualFolders(ctx.environment.id),extra=await inventoryHubFiles(manual.map(folder=>({...folder,id:'manual:'+pathKey(folder.path)})),variants.map(v=>v.filename),{sizeBytes:sizes,signal});
    let library=[];try{signal?.throwIfAborted();library=await getLocalModels({sha256s,sizeBytes:sizes,signal});signal?.throwIfAborted();if(!Array.isArray(library))library=[];}catch(error){signal?.throwIfAborted();if(error.name==='AbortError'||error.code==='ABORT_ERR')throw error;issues.push('Asset identity lookup failed: '+error.message);}
    return {roles:out,manual,extra,library,issues};
  }
  async function inspectCandidate(index,file,signal){
    // Catalog variants often share an encoder or VAE. Coalesce only concurrent
    // reads within this inventory operation; completed results are discarded so
    // an explicit check still sees file replacement and newly verified hashes.
    const tasks=index.inspectionTasks??=new Map(),key=pathKey(file.path),previous=tasks.get(key);
    if(previous&&previous.signal===signal)return previous.task;
    const record={signal,task:null};
    record.task=(async()=>{
      signal?.throwIfAborted();await inspectDownloadDirectory(path.dirname(file.path));signal?.throwIfAborted();
      const stat=await fs.lstat(file.path,{bigint:true});signal?.throwIfAborted();return stat;
    })().finally(()=>{if(tasks.get(key)===record)tasks.delete(key);});
    tasks.set(key,record);return record.task;
  }
  async function candidates(ctx,component,spec,index,signal){
    signal?.throwIfAborted();
    const selected=new Map(),folders=ctx.folders[component.role]||[];
    const add=(file,source)=>{
      signal?.throwIfAborted();
      if(typeof file.path!=='string'||!path.isAbsolute(file.path))return;
      // A snapshot's configs/tokenizer weights must keep their exact filenames
      // and relative layout; an unrelated renamed JSON is not an installed part.
      if(component.directory&&!folders.some(folder=>pathKey(file.path)===pathKey(path.join(hubComponentDirectory(folder.path,component),spec.filename))))return;
      const named=path.basename(file.path).toLowerCase()===spec.filename.toLowerCase();
      if(!named&&file.sizeBytes!==spec.sizeBytes&&file.sha256!==spec.sha256)return;
      const key=pathKey(file.path),previous=selected.get(key);
      selected.set(key,{...previous,...file,source:previous?.source==='configured'?'configured':source,configured:folders.some(folder=>containsPath(folder.path,file.path)),named});
    };
    for(const file of index.roles.get(component.role)?.files||[])add(file,'configured');
    for(const file of index.extra.files)add(file,'manual');
    for(const file of index.library)add(file,'library');
    const results=[];
    for(const file of selected.values()){
      try{
        const stat=await inspectCandidate(index,file,signal);if(!stat.isFile()||stat.isSymbolicLink())continue;
        const current=signature(stat),sizeBytes=Number(stat.size),cachedRow=db.prepare('SELECT data FROM local_files WHERE path=?').get(pathKey(file.path)),cached=cachedRow?JSON.parse(cachedRow.data):null;
        const sha256=validHash(file.sha256)&&file.signature===current?file.sha256.toLowerCase():cached?.signature===current&&validHash(cached.sha256)?cached.sha256:'';
        const match=sha256&&sizeBytes===spec.sizeBytes&&sha256===spec.sha256?'sha256':file.named&&(sha256||sizeBytes!==spec.sizeBytes)?'mismatch':file.named?'filename':sha256?'different':'candidate';
        results.push({...file,sizeBytes,signature:current,sha256,match});
      }catch(error){signal?.throwIfAborted();if(error.name==='AbortError'||error.code==='ABORT_ERR')throw error;index.issues.push('Could not inspect '+file.path+': '+error.message);}
    }
    return results;
  }
  async function verify(file,signal){
    signal?.throwIfAborted();
    const directory=await inspectDownloadDirectory(path.dirname(file.path)),before=await fs.lstat(file.path,{bigint:true});
    signal?.throwIfAborted();
    if(!before.isFile()||before.isSymbolicLink()||signature(before)!==file.signature)throw fail('An owned file changed before verification: '+file.path);
    if(file.sha256)return remember(file,file.sha256);
    const handle=await fs.open(file.path,'r'),hash=createHash('sha256'),buffer=Buffer.alloc(4*1024*1024);let count=0;
    try{
      await assertDownloadDirectory(directory);if(signature(await handle.stat({bigint:true}))!==file.signature)throw fail('The model file changed during verification.');
      while(true){signal?.throwIfAborted();const {bytesRead}=await handle.read(buffer,0,buffer.length,null);if(!bytesRead)break;count+=bytesRead;if(count>file.sizeBytes)throw fail('The model file changed during verification.');hash.update(buffer.subarray(0,bytesRead));}
      signal?.throwIfAborted();await assertDownloadDirectory(directory);
      if(count!==file.sizeBytes||signature(await handle.stat({bigint:true}))!==file.signature||signature(await fs.lstat(file.path,{bigint:true}))!==file.signature)throw fail('The model file changed during verification.');
      signal?.throwIfAborted();
      return await remember(file,hash.digest('hex'));
    }finally{await handle.close();}
  }
  async function verifyPath(file,expected,signal,hint){
    signal?.throwIfAborted();const stat=await fs.lstat(file,{bigint:true});signal?.throwIfAborted();if(!stat.isFile()||stat.isSymbolicLink()||Number(stat.size)!==expected.sizeBytes)return null;
    const current=signature(stat),row=db.prepare('SELECT data FROM local_files WHERE path=?').get(pathKey(file)),cached=row?JSON.parse(row.data):null;
    const sha256=hint?.signature===current&&validHash(hint.sha256)?hint.sha256:cached?.signature===current&&validHash(cached.sha256)?cached.sha256:'';
    const digest=await verify({path:file,sizeBytes:Number(stat.size),signature:current,sha256},signal);
    if(digest!==expected.sha256)return null;
    return {dev:Number(stat.dev),ino:Number(stat.ino),size:Number(stat.size),modified:Number(stat.mtimeNs)/1e6,signature:current};
  }
  function summary(ctx,index){return {configSource:ctx.configSource||'preset',presetName:ctx.presetName||'',extraConfigFiles:ctx.extraConfigFiles||[],folders:Object.entries(ctx.folders).flatMap(([role,folders])=>folders.map(folder=>({...folder,role,configured:true}))),manualFolders:index.manual,warnings:[...new Set([...index.issues,...index.extra.issues,...[...index.roles.values()].flatMap(value=>value.issues)])]};}
  return {addFolder,collect,candidates,verify,verifyPath,verifiedHash,summary};
}
