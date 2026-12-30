import {promises as fs,constants} from 'node:fs';
import path from 'node:path';
import {randomUUID,randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {MODEL_EXTENSIONS} from './metadata.mjs';
import {MODEL_COMPANION_SUFFIXES,inspectOperationPath,sampleOperationFile,digestOperationFile} from './model-actions.mjs';
import { containsPath as inside, fileSignature as signature, fileIdentity as identity, fileContentSignature as facts } from './file-paths.mjs';
import { fail } from './app-error.mjs';
import { troubleText } from './file-trouble.mjs';

const key=p=>path.resolve(p).toLowerCase();
const exists=async file=>{try{return await fs.lstat(file,{bigint:true});}catch(e){if(e.code==='ENOENT')return null;throw e;}};
const text=v=>typeof v==='string'&&v.length>0&&v.length<200&&!/[\u0000-\u001f]/.test(v);
const relativeFolder=value=>{if(typeof value!=='string'||value.length>2000||path.isAbsolute(value)||/(^|[\\/])\.\.([\\/]|$)/.test(value)||/[\u0000-\u001f]/.test(value))throw fail(400,'Choose a folder inside a registered source.');return value;};
async function namespace(folder){await inspectOperationPath(folder,true);const names=new Map();for(const name of await fs.readdir(folder)){const k=name.toLowerCase();if(names.has(k))throw fail(409,'This folder contains ambiguous filenames.');names.set(k,path.join(folder,name));}return names;}
async function vacant(file){if((await namespace(path.dirname(file))).has(path.basename(file).toLowerCase()))throw fail(409,'A destination file already exists: '+path.basename(file));}
async function inspectAnchor(file){const stat=await fs.lstat(file,{bigint:true});if(!stat.isDirectory()||stat.isSymbolicLink())throw fail(409,'A reviewed folder was redirected.');return stat;}
async function anchors(paths){const result=new Map();for(const target of paths){let current=target;while(true){if(!result.has(key(current)))result.set(key(current),{path:current,identity:identity(await inspectAnchor(current))});if(current===path.dirname(current))break;current=path.dirname(current);}}return [...result.values()];}

/** UI, HTTP and future automation adapters share these reviewed operations. */
// onFilesMoved([{from,to}]) lets the records that point at a file by its place (a ComfyUI job's result, a canvas's made
// files) follow it, so a result moved in the library is not taken for deleted.
export async function createAssetMovesService({dataDir,library,gallery,assertModelRemovable=()=>{},io=fs,clock=()=>Date.now(),onActivity=()=>{},onFilesMoved=async()=>{}}){
  await fs.mkdir(dataDir,{recursive:true});const db=new DatabaseSync(path.join(dataDir,'asset-moves.sqlite3'), { timeout: 1000 });
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS moves(id TEXT PRIMARY KEY,payload TEXT NOT NULL);');
  let closed=false;const active=new Map(),reviews=new Set(),provider=kind=>kind==='model'?library:gallery;
  const expose=(op,review=false)=>({id:op.id,kind:op.kind,name:op.name,status:op.status,createdAt:op.createdAt,updatedAt:op.updatedAt,destination:op.destination,files:op.items.flatMap(i=>i.files.map(f=>({from:f.from,to:f.to,role:f.role,sizeBytes:f.sizeBytes}))),items:op.items.map(i=>({kind:i.kind,assetId:i.assetId,name:i.name,status:i.status,error:i.error||'',asset:i.asset||null,files:i.files.map(f=>({from:f.from,to:f.to,role:f.role,sizeBytes:f.sizeBytes}))})),warnings:op.warnings||[],error:op.error||'',...(review?{nonce:op.nonce,expiresAt:op.expiresAt}:{})});
  const result=op=>({operation:expose(op),assets:op.items.map(i=>i.asset).filter(Boolean)});
  const save=op=>{op.updatedAt=new Date(clock()).toISOString();db.prepare('INSERT INTO moves VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(op.id,JSON.stringify(op));if(op.status!=='review')try{onActivity({kind:'asset-move',data:expose(op)});}catch{}};
  // Records that point at a moved file by its place follow it; a failure there is noted, the move itself stands.
  async function follow(op){const moved=op.items.filter(i=>i.status==='completed').flatMap(i=>i.files.map(f=>({from:f.from,to:f.to})));
    if(moved.length)try{await onFilesMoved(moved);}catch(error){op.followError=String(error?.message||error).slice(0,500);}}
  const load=id=>{const row=db.prepare('SELECT payload FROM moves WHERE id=?').get(id);if(!row)throw fail(404,'Move review not found.');return JSON.parse(row.payload);};
  const receipt=(kind,id)=>{try{return kind==='model'?library.getFileActionReceipt(id)?.model:gallery.getMoveReceipt(id);}catch{return null;}};
  function source(kind,id){const s=provider(kind).listSources().find(s=>s.id===id);if(!s)throw fail(404,'The destination folder is no longer registered.');return s;}
  async function destinations({kind,sourceId,relativePath='',folder}={}){
    if(!['model','image'].includes(kind))throw fail(400,'Choose Models or Gallery.');const sources=provider(kind).listSources().map(({id,name,path})=>({id,name,path}));
    if(!sourceId)return{sources,sourceId:null,relativePath:'',folders:[]};
    const s=source(kind,sourceId),relative=relativeFolder(folder??relativePath),full=path.resolve(s.path,relative);if(!inside(s.path,full))throw fail(400,'The destination is outside its registered folder.');await inspectOperationPath(full,true);
    const folders=[];for(const entry of await fs.readdir(full,{withFileTypes:true})){if(!entry.isDirectory()||entry.isSymbolicLink())continue;const target=path.join(full,entry.name);try{await inspectOperationPath(target,true);folders.push({name:entry.name,relativePath:path.relative(s.path,target),path:target});}catch{}}
    folders.sort((a,b)=>a.name.localeCompare(b.name));return{sources,sourceId,relativePath:path.relative(s.path,full),folders};
  }
  async function lease(items,target){const service=provider(items[0].kind);if(!service.acquireAssetLease)throw fail(501,'This asset library does not support coordinated moves.');return service.acquireAssetLease(items.map(i=>i.assetId),{sourceIds:[target.sourceId]});}
  async function validateAnchors(op){for(const anchor of op.anchors)if(identity(await inspectAnchor(anchor.path))!==anchor.identity)throw fail(409,'A reviewed folder was replaced. Prepare a new move review.');}
  async function reviewFiles(item,folder){
    const asset=item.snapshot,names=await namespace(path.dirname(asset.path)),extension=path.extname(asset.path),stem=path.basename(asset.path,extension),candidates=[{file:asset.path,role:item.kind}];
    if(item.kind==='model'){
      const suffixes=[...MODEL_COMPANION_SUFFIXES,extension+'.civitai.info',extension+'.metadata.json'];
      const siblings=[...names.values()].filter(file=>key(file)!==key(asset.path)&&MODEL_EXTENSIONS.has(path.extname(file).toLowerCase())&&path.basename(file,path.extname(file)).toLowerCase()===stem.toLowerCase());
      for(const suffix of suffixes){const file=names.get((stem+suffix).toLowerCase());if(!file)continue;if(siblings.length&&MODEL_COMPANION_SUFFIXES.includes(suffix))throw fail(409,'Companion files are shared with another same-name model. Move that shared set manually.');candidates.push({file,role:'companion'});}
      const targetNames=await namespace(folder);for(const file of targetNames.values())if(MODEL_EXTENSIONS.has(path.extname(file).toLowerCase())&&path.basename(file,path.extname(file)).toLowerCase()===stem.toLowerCase())throw fail(409,'A model with this filename stem already exists at the destination.');
      for(const suffix of suffixes)if(targetNames.has((stem+suffix).toLowerCase()))throw fail(409,'A companion file already owns this destination filename.');
    }
    const files=[];for(const c of candidates){const info=await inspectOperationPath(c.file);if(!inside(asset.root,c.file))throw fail(409,'A companion is outside its registered folder.');const to=path.join(folder,path.basename(c.file));await vacant(to);files.push({from:c.file,to,role:c.role,signature:signature(info),facts:facts(info),sizeBytes:Number(info.size),fingerprint:await sampleOperationFile(c.file),phase:'planned'});}return files;
  }
  async function prepareReview(body){
    if(closed)throw fail(503,'The server is stopping.');const selected=body.items,target=body.destination;
    if(!Array.isArray(selected)||!selected.length||selected.length>1000||selected.some(i=>!i||!['model','image'].includes(i.kind)||!text(i.assetId))||selected.some(i=>i.kind!==selected[0].kind)||new Set(selected.map(i=>i.assetId)).size!==selected.length||!text(target?.sourceId))throw fail(400,'Choose up to 1000 unique assets from one library and a registered destination.');
    const kind=selected[0].kind,s=source(kind,target.sourceId),relative=relativeFolder(target.relativePath??target.folder??''),folder=path.resolve(s.path,relative);if(!inside(s.path,folder))throw fail(400,'The destination is outside its registered folder.');
    const release=await lease(selected,target);try{
      const items=[];for(const choice of selected){const snapshot=await provider(kind).getDeletionAsset(choice.assetId);if(kind==='model')assertModelRemovable(choice.assetId);if(snapshot.availability!=='available')throw fail(409,'Verify the asset folder before moving files.');
        const info=await inspectOperationPath(snapshot.path);if(signature(info)!==snapshot.signature)throw fail(409,'A file changed since its folder was scanned.');const to=path.join(folder,path.basename(snapshot.path));if(key(snapshot.path)===key(to))throw fail(400,'Choose a different destination folder.');provider(kind).assertMoveDestination?.({sourceId:s.id,path:to,id:choice.assetId});
        const item={...choice,name:snapshot.name,snapshot,status:'review'};item.files=await reviewFiles(item,folder);items.push(item);}
      const files=items.flatMap(i=>i.files);if(new Set(files.map(f=>key(f.to))).size!==files.length||new Set(files.map(f=>key(f.from))).size!==files.length)throw fail(409,'Selected files have conflicting names or shared companions.');
      const op={id:randomUUID(),nonce:randomBytes(32).toString('hex'),kind,name:items.length===1?items[0].name:items.length+' assets',status:'review',items,inventories:await Promise.all([...new Set(items.map(i=>path.dirname(i.snapshot.path)))].map(async folder=>({folder,names:[...(await namespace(folder)).keys()].sort()}))),destination:{sourceId:s.id,relativePath:relative,path:folder,name:s.name},anchors:await anchors([...items.map(i=>i.snapshot.root),...files.map(f=>path.dirname(f.from)),s.path,folder]),warnings:[],createdAt:new Date(clock()).toISOString(),expiresAt:clock()+600000};save(op);return{review:expose(op,true)};
    }finally{release();}
  }
  async function review(body){const promise=prepareReview(body);reviews.add(promise);try{return await promise;}finally{reviews.delete(promise);}}
  async function validateFile(file){const info=await inspectOperationPath(file.from);if(signature(info)!==file.signature||await sampleOperationFile(file.from)!==file.fingerprint)throw fail(409,'A reviewed file changed. Prepare a new move review.');}
  async function transfer(file,op){
    await validateAnchors(op);await validateFile(file);await vacant(file.to);
    try{await io.link(file.from,file.to);file.transfer='link';file.createdIdentity=identity(await inspectOperationPath(file.to));save(op);}
    catch(error){if(!['EXDEV','ENOTSUP','EOPNOTSUPP','EPERM'].includes(error.code))throw error;
      const input=await fs.open(file.from,constants.O_RDONLY|(constants.O_NOFOLLOW||0));let output;file.transfer='copy';save(op);
      try{const before=await input.stat({bigint:true});if(signature(before)!==file.signature)throw fail(409,'The source changed before copying.');output=await fs.open(file.to,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW||0),0o600);file.createdIdentity=identity(await output.stat({bigint:true}));file.phase='copying';save(op);
        const hash=createHash('sha256'),buffer=Buffer.allocUnsafe(1024*1024);let total=0;while(true){const {bytesRead}=await input.read(buffer,0,buffer.length,null);if(!bytesRead)break;hash.update(buffer.subarray(0,bytesRead));let offset=0;while(offset<bytesRead){const {bytesWritten}=await output.write(buffer,offset,bytesRead-offset,null);if(!bytesWritten)throw fail(500,'The destination stopped accepting data.');offset+=bytesWritten;}total+=bytesRead;}
        await output.sync();if(total!==Number(before.size)||signature(await input.stat({bigint:true}))!==file.signature)throw fail(409,'The source changed during copying.');file.digest=hash.digest('hex');await fs.utimes(file.to,Number(before.atimeNs)/1e9,Number(before.mtimeNs)/1e9);
      }finally{await input.close();await output?.close();}
      if(await digestOperationFile(file.to)!==file.digest)throw fail(409,'Destination verification failed.');
    }
    await validateAnchors(op);const original=await inspectOperationPath(file.from),destination=await inspectOperationPath(file.to);
    if(facts(original)!==file.facts||await sampleOperationFile(file.to)!==file.fingerprint||identity(destination)!==file.createdIdentity||file.transfer==='link'&&identity(original)!==identity(destination))throw fail(409,'A source or destination changed during the transfer.');
    file.preparedSource=signature(original);file.preparedDestination=signature(destination);file.phase='prepared';save(op);
  }
  async function commit(item,op,index,target,operationId=op.id+':'+index){
    const main=item.files[0],info=await inspectOperationPath(target),service=provider(item.kind),sourceId=key(target)===key(main.from)?item.snapshot.sourceId:op.destination.sourceId;
    if(item.kind==='model'){const model=await service.commitFileAction({operationId,action:'move',modelId:item.assetId,previousPath:item.snapshot.path,path:target,sourceId,signature:signature(info)});return{kind:'model',...model};}
    return service.commitMove({id:item.assetId,operationId,previousPath:item.snapshot.path,path:target,sourceId,signature:signature(info)});
  }
  // Closed between making the destination and writing down which file it is: a link to the original, or a copy still empty, is ours.
  const ours=(file,original,destination)=>file.createdIdentity?identity(destination)===file.createdIdentity:!!original&&(identity(destination)===identity(original)||file.transfer==='copy'&&destination.size===0n);
  async function rollback(item,op,index,{record=true}={}){
    const errors=[];for(const file of [...item.files].reverse()){try{
      await validateAnchors(op);let original=await exists(file.from),destination=await exists(file.to);
      if(!destination){if(!original)throw fail(409,'Both copies are missing.');continue;}
      if(!ours(file,original,destination))throw fail(409,'Destination ownership is uncertain; it was preserved.');
      if(!original){if(await sampleOperationFile(file.to)!==file.fingerprint||file.digest&&await digestOperationFile(file.to)!==file.digest)throw fail(409,'The destination changed; it was preserved.');
        try{await io.link(file.to,file.from);}catch(e){if(!['EXDEV','ENOTSUP','EOPNOTSUPP','EPERM'].includes(e.code))throw e;await fs.copyFile(file.to,file.from,constants.COPYFILE_EXCL);if(await digestOperationFile(file.from)!==await digestOperationFile(file.to))throw fail(409,'Restoring the original copy could not be verified.');}
        original=await inspectOperationPath(file.from);
      }else if(facts(original)!==file.facts||await sampleOperationFile(file.from)!==file.fingerprint)throw fail(409,'The original changed; both copies were preserved.');
      const final=await inspectOperationPath(file.to);if(identity(final)!==identity(destination))throw fail(409,'The destination was replaced; it was preserved.');await io.unlink(file.to);file.phase='rolled_back';save(op);
    }catch(e){errors.push(path.basename(file.from)+': '+troubleText(e));}}
    if(!errors.length&&record){try{await commit(item,op,index,item.files[0].from,op.id+':rollback:'+index);}catch(e){errors.push('Files restored but the index could not be refreshed: '+e.message);}}
    return errors;
  }
  async function perform(op){
    const release=await lease(op.items,op.destination);try{
      await validateAnchors(op);for(const inventory of op.inventories||[])if(JSON.stringify([...(await namespace(inventory.folder)).keys()].sort())!==JSON.stringify(inventory.names))throw fail(409,'Source folder contents changed after review. Prepare a new move review.');for(const item of op.items){const current=await provider(item.kind).getDeletionAsset(item.assetId);if(current.path!==item.snapshot.path||current.signature!==item.snapshot.signature)throw fail(409,'An asset changed after review.');if(item.kind==='model')assertModelRemovable(item.assetId);provider(item.kind).assertMoveDestination?.({sourceId:op.destination.sourceId,path:item.files[0].to,id:item.assetId});for(const file of item.files){await validateFile(file);await vacant(file.to);}}
      op.status='applying';save(op);
      // Prepare all destinations while every original remains present.
      try{for(const item of op.items)for(const file of item.files)await transfer(file,op);}
      catch(error){for(const [index,item] of op.items.entries()){const errors=await rollback(item,op,index);item.status=errors.length?'partial':'failed';item.error=troubleText(error)+(errors.length?' '+errors.join(' '):'');}op.status=op.items.some(i=>i.status==='partial')?'partial':'failed';op.error=error.message;save(op);return result(op);}
      for(const [index,item] of op.items.entries()){
        try{
          item.status='applying';save(op);await validateAnchors(op);
          for(const file of item.files){const original=await inspectOperationPath(file.from),destination=await inspectOperationPath(file.to);if(signature(original)!==file.preparedSource||signature(destination)!==file.preparedDestination||await sampleOperationFile(file.to)!==file.fingerprint)throw fail(409,'A file changed before the move finished.');}
          for(const file of item.files){await validateAnchors(op);if(signature(await inspectOperationPath(file.from))!==file.preparedSource||signature(await inspectOperationPath(file.to))!==file.preparedDestination)throw fail(409,'A source or destination changed before removal.');await io.unlink(file.from);file.phase='moved';file.finalSignature=signature(await inspectOperationPath(file.to));save(op);}
          item.asset=await commit(item,op,index,item.files[0].to);item.status='completed';save(op);
        }catch(error){const errors=await rollback(item,op,index);item.status=errors.length?'partial':'failed';item.error=troubleText(error)+(errors.length?' '+errors.join(' '):'');save(op);}
      }
      op.status=op.items.every(i=>i.status==='completed')?'completed':op.items.some(i=>i.status==='completed'||i.status==='partial')?'partial':'failed';op.error=op.items.filter(i=>i.error).map(i=>i.name+': '+i.error).join(' ');await follow(op);save(op);return result(op);
    }finally{release();}
  }
  // AWIW was closed during a move. Where the originals were already being removed every copy had been checked, so the move is
  // finished; otherwise the files go back. Runs before a folder is read, so the record still points at the first place.
  async function recover(item,op,index){
    let release=null;try{release=await lease([item],op.destination);}catch{/* A record that cannot be held now is found again when its folder is read. */}
    try{
      await validateAnchors(op);const places=[];for(const file of item.files)places.push({file,original:await exists(file.from),destination:await exists(file.to)});
      if(release&&places.some(p=>!p.original)&&places.every(p=>p.destination))try{
        for(const {file,destination} of places)if(identity(destination)!==file.createdIdentity||await sampleOperationFile(file.to)!==file.fingerprint)throw fail(409,'The destination changed; it was preserved.');
        for(const {file,original} of places)if(original){if(signature(await inspectOperationPath(file.from))!==file.preparedSource)throw fail(409,'The original changed; both copies were preserved.');await io.unlink(file.from);}
        item.asset=await commit(item,op,index,item.files[0].to);item.status='completed';return;
      }catch{/* It cannot be finished: the files go back. */}
      const errors=await rollback(item,op,index,{record:!!release});if(errors.length)throw fail(409,errors.join(' '));
      item.status='failed';item.error='AWIW was closed during this move. The file is back in its first folder.';
    }catch(error){item.status='interrupted';item.error='AWIW was closed during this move and it could not be put right yet. It is tried again at the next start. '+troubleText(error);}
    finally{release?.();}
  }
  for(const row of db.prepare('SELECT payload FROM moves').all()){
    const op=JSON.parse(row.payload);if(!['applying','interrupted'].includes(op.status))continue;
    for(const [index,item] of op.items.entries()){if(['completed','failed'].includes(item.status))continue;const saved=receipt(item.kind,op.id+':'+index);if(saved){item.asset={kind:item.kind,...saved};item.status='completed';}else await recover(item,op,index);}
    const some=status=>op.items.some(i=>i.status===status);op.status=some('interrupted')?'interrupted':!some('failed')?'completed':some('completed')?'partial':'failed';op.error=op.items.filter(i=>i.error).map(i=>i.name+': '+i.error).join(' ');
    await follow(op);save(op);
  }
  async function apply(body){
    if(closed)throw fail(503,'The server is stopping.');if(!text(body?.reviewId)||typeof body.nonce!=='string'||!/^[a-f0-9]{64}$/.test(body.nonce))throw fail(400,'A valid move confirmation is required.');const op=load(body.reviewId);
    if(!timingSafeEqual(Buffer.from(op.nonce,'hex'),Buffer.from(body.nonce,'hex')))throw fail(403,'The move confirmation does not match.');if(active.has(op.id))return active.get(op.id);if(op.status!=='review')return result(op);if(clock()>op.expiresAt)throw fail(409,'This move review expired.');
    const promise=perform(op);active.set(op.id,promise);try{return await promise;}finally{active.delete(op.id);}
  }
  function readReview(id){if(closed)throw fail(503,'The server is stopping.');const op=load(id);if(op.status!=='review'||clock()>op.expiresAt)throw fail(409,'This move review expired or was already consumed. Prepare a new review only for a new move decision.');return{review:expose(op,true)};}
  return{review,apply,destinations,activityOperations:()=>db.prepare('SELECT payload FROM moves').all().map(r=>JSON.parse(r.payload)).filter(o=>o.status!=='review').map(o=>expose(o)),async handle({method,path:route,body,query={}}){const selected=route.match(/^\/api\/asset-moves\/reviews\/([A-Za-z0-9_-]{1,200})$/);if(selected&&method==='GET')return{data:readReview(selected[1])};if(route==='/api/asset-moves/destinations'&&method==='GET')return{data:await destinations(query instanceof URLSearchParams?Object.fromEntries(query):query)};if(route==='/api/asset-moves/review'&&method==='POST')return{data:await review(body)};if(route==='/api/asset-moves/apply'&&method==='POST')return{data:await apply(body)};return null;},async close(){closed=true;await Promise.allSettled([...active.values(),...reviews]);db.close();}};
}
