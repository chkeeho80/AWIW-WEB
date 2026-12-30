import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {recycleFile} from './recycle-file.mjs';
import { fileSignature as signature, fileIdentity as identity, caseKey as fold } from './file-paths.mjs';
import { fail as appFail } from './app-error.mjs';
import { troubleText } from './file-trouble.mjs';

const fail = (code,message) => appFail(code, message);
const equal=(a,b)=>fold(path.resolve(a))===fold(path.resolve(b));
const text=(v)=>typeof v==='string'&&v.length>0&&v.length<200&&!/[\u0000-\u001f]/.test(v);
async function absent(file){try{await fs.lstat(file);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}}

// Only a reviewed, indexed regular file is accepted; never recurse or follow links.
async function inspectFile(asset){
  if(!path.isAbsolute(asset.root)||!path.isAbsolute(asset.path))throw fail(409,'The indexed file path is invalid.');
  const relative=path.relative(fold(asset.root),fold(asset.path));
  if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw fail(409,'The file is outside its registered folder.');
  const parents=[];let current=path.dirname(asset.path);
  while(true){
    const stat=await fs.lstat(current,{bigint:true});
    if(!stat.isDirectory()||stat.isSymbolicLink())throw fail(409,'Linked or redirected folders cannot be deleted from here.');
    parents.push({path:current,identity:identity(stat)});
    if(current===path.dirname(current))break;current=path.dirname(current);
  }
  const stat=await fs.lstat(asset.path,{bigint:true});
  if(!stat.isFile()||stat.isSymbolicLink()||!equal(await fs.realpath(asset.path),asset.path))throw fail(409,'Only regular asset files can be deleted.');
  if(signature(stat)!==asset.signature)throw fail(409,'The file changed since it was indexed. Rescan it before deleting.');
  return {parents,signature:signature(stat),sizeBytes:Number(stat.size)};
}

async function deleteOriginal(file,options){
  if(options.mode==='recycle')return recycleFile(file,options);
  if(options.mode!=='permanent')throw fail(400,'Choose a deletion method.');
  await options.validate();await fs.unlink(file);
}
export async function createAssetDeletionsService({dataDir,library,gallery,assertModelRemovable=()=>{},usesOf=async()=>({uses:[],complete:true}),removeFile=deleteOriginal,clock=()=>Date.now(),onActivity=()=>{}}){
  await fs.mkdir(dataDir,{recursive:true});
  const db=new DatabaseSync(path.join(dataDir,'asset-deletions.sqlite3'), { timeout: 1000 });
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS deletions(id TEXT PRIMARY KEY,payload TEXT NOT NULL);');
  let closed=false;const active=new Map(),reviews=new Set();
  const provider=kind=>kind==='model'?library:gallery;
  const members=op=>op.items||[op];
  const receiptId=(op,index)=>op.items?op.id+':'+index:op.id;
  const expose=(op,review=false)=>({id:op.id,kind:op.kind,assetId:op.assetId,name:op.name,mode:op.mode,deleteMetadata:op.deleteMetadata,status:op.status,files:op.files,...(review&&op.uses?{uses:op.uses,usesComplete:op.usesComplete}:{}),error:op.error||'',createdAt:op.createdAt,updatedAt:op.updatedAt,asset:op.asset||null,items:members(op).map(i=>({kind:i.kind,assetId:i.assetId,name:i.name,status:i.status,files:i.files,error:i.error||'',asset:i.asset||null})),...(review?{nonce:op.nonce,expiresAt:op.expiresAt}:{})});
  const result=op=>({operation:expose(op),asset:op.asset||null,assets:members(op).map(i=>i.asset).filter(Boolean)});
  const save=op=>{op.updatedAt=new Date(clock()).toISOString();db.prepare('INSERT INTO deletions VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(op.id,JSON.stringify(op));if(op.status!=='review')try{onActivity({kind:'asset-deletion',data:expose(op)});}catch{}};
  const load=id=>{const row=db.prepare('SELECT payload FROM deletions WHERE id=?').get(id);if(!row)throw fail(404,'Deletion review not found.');return JSON.parse(row.payload);};
  for(const row of db.prepare('SELECT payload FROM deletions').all()){
    const op=JSON.parse(row.payload);if(op.status==='applying'){
      for(const [index,item] of members(op).entries()){
        const receipt=provider(item.kind).getDeletionReceipt?.(receiptId(op,index));
        if(receipt){item.asset=receipt;item.status=receipt.recordRemoved===op.deleteMetadata?'completed':'partial';if(item.status==='partial')item.error='The file was deleted, but its metadata records were retained.';}
        else if(item.status!=='completed'){item.status='interrupted';item.error='Deletion was interrupted. Check the file and its saved record before trying again.';}
      }
      if(op.items){op.status=op.items.every(i=>i.status==='completed')?'completed':op.items.some(i=>i.asset)?'partial':'interrupted';op.asset=op.items.length===1?op.items[0].asset:null;op.error=op.items.filter(i=>i.error).map(i=>i.name+': '+i.error).join(' ');}save(op);
    }
  }
  function selection(body){
    const items=body.items??[{kind:body.kind,assetId:body.assetId}];
    if(!Array.isArray(items)||!items.length||items.length>1000||items.some(i=>!i||!['model','image'].includes(i.kind)||!text(i.assetId))||new Set(items.map(i=>i.kind+':'+i.assetId)).size!==items.length||typeof body.deleteMetadata!=='boolean')throw fail(400,'Choose unique assets and whether to delete their metadata records (up to 1000 files).');
    if(body.items===undefined&&!['recycle','permanent'].includes(body.mode))throw fail(400,'Choose a deletion method.');
    if(body.items!==undefined&&body.mode!==undefined)throw fail(400,'Choose the deletion method only at final confirmation.');
    return items;
  }
  async function lease(items){
    const releases=[];
    try{for(const kind of ['model','image']){const ids=items.filter(i=>i.kind===kind).map(i=>i.assetId);if(!ids.length)continue;const service=provider(kind);if(service.acquireAssetLease)releases.push(await service.acquireAssetLease(ids));else for(const id of ids)releases.push(await service.acquireDeletionLease(id));}return()=>{for(const release of releases.reverse())release();};}
    catch(error){for(const release of releases.reverse())release();throw error;}
  }
  async function checkedAsset(item){
    const asset=await provider(item.kind).getDeletionAsset(item.assetId);if(item.kind==='model')assertModelRemovable(item.assetId);
    if(asset.availability!=='available')throw fail(409,'The original file is not available. Refresh or rescan the folder first.');
    return{asset,checked:await inspectFile(asset)};
  }
  async function preparedAsset(item){
    const service=provider(item.kind);
    if(typeof service.refreshDeletionAsset!=='function')return checkedAsset(item);
    const before=await service.getDeletionAsset(item.assetId);
    if(before.availability!=='available')throw fail(409,'The original file is not available. Refresh or rescan the folder first.');
    // Refresh selected file facts under the existing lease, before presenting
    // a new review. A replaced file or redirected registration still requires
    // an explicit rescan; refreshing never changes what was selected.
    await service.refreshDeletionAsset(item.assetId);
    const current=await checkedAsset(item),after=current.asset;
    const fileIdentity=value=>typeof value.signature==='string'?value.signature.split(':').slice(0,2).join(':'):null;
    if(before.id!==after.id||before.sourceId!==after.sourceId||!equal(before.path,after.path)||!equal(before.root,after.root)
      ||before.rootIdentity!==after.rootIdentity||!fileIdentity(before)||fileIdentity(before)!==fileIdentity(after))
      throw fail(409,'The selected file or its registered folder changed. Rescan it before deleting.');
    return current;
  }
  async function validate(item){
    const {asset,checked}=await checkedAsset(item);
    if(asset.sourceId!==item.snapshot.sourceId||!equal(asset.path,item.snapshot.path)||!equal(asset.root,item.snapshot.root)||asset.signature!==item.snapshot.signature||JSON.stringify(checked)!==JSON.stringify(item.checked))throw fail(409,'A reviewed file or folder changed. Prepare a new deletion review.');
    return asset;
  }
  async function prepareReview(body,tellUses){
    if(closed)throw fail(503,'The server is stopping.');const chosen=selection(body),release=await lease(chosen);
    try{
      const items=[];for(const selected of chosen){const{asset,checked}=await preparedAsset(selected);items.push({...selected,name:asset.name,status:'review',snapshot:asset,checked,files:[{path:asset.path,role:selected.kind,sizeBytes:checked.sizeBytes}]});}
      if(new Set(items.map(i=>fold(i.snapshot.path))).size!==items.length)throw fail(409,'The same file is registered more than once in this selection.');
      const op={id:randomUUID(),kind:items.every(i=>i.kind===items[0].kind)?items[0].kind:'mixed',assetId:items.length===1?items[0].assetId:null,name:items.length===1?items[0].name:items.length+' assets',deleteMetadata:body.deleteMetadata,mode:body.items===undefined?body.mode:null,status:'review',nonce:randomBytes(32).toString('hex'),expiresAt:clock()+10*60*1000,createdAt:new Date(clock()).toISOString(),files:items.flatMap(i=>i.files)};
      // Only a person or an AI about to delete is told where the files are used; the app's own clean-up has settled that already.
      if(tellUses){const images=items.filter(i=>i.kind==='image').map(i=>i.assetId),found=images.length?await usesOf(images):{uses:[],complete:true};op.uses=found.uses;op.usesComplete=found.complete;}
      if(body.items!==undefined)op.items=items;else Object.assign(op,{snapshot:items[0].snapshot,checked:items[0].checked});
      save(op);return{review:expose(op,true)};
    }finally{release();}
  }
  async function review(body,{tellUses=false}={}){const task=prepareReview(body,tellUses);reviews.add(task);try{return await task;}finally{reviews.delete(task);}}
  async function perform(op,{beforeRemove}={}){
    const items=members(op),release=await lease(items);
    try{
      // All selected files are revalidated under source leases before the first mutation.
      for(const item of items)await validate(item);op.status='applying';save(op);
      for(const [index,item] of items.entries()){
        const service=provider(item.kind),asset=item.snapshot;item.status='applying';save(op);
        try{
          // An owning workflow may recheck its references under the same file
          // lease. This callback is internal only, never accepted from HTTP.
          const checkOwner=async()=>{if(beforeRemove)await beforeRemove({kind:item.kind,assetId:item.assetId,operationId:op.id});};
          await checkOwner();
          await removeFile(asset.path,{mode:op.mode,signature:item.checked.signature,validate:async()=>{await validate(item);await checkOwner();}});
          if(!await absent(asset.path))throw new Error('The file is still present. Its metadata record was not deleted.');
          item.asset=await service.commitDeletion({id:item.assetId,deleteMetadata:op.deleteMetadata,operationId:receiptId(op,index)});item.status='completed';
        }catch(error){
          const gone=await absent(asset.path).catch(()=>false);item.status=gone?'partial':'failed';item.error=troubleText(error);
          // An uncertain OS result never authorizes purging saved metadata.
          if(gone&&!item.asset){try{item.asset=await service.commitDeletion({id:item.assetId,deleteMetadata:false,operationId:receiptId(op,index)});}catch(e){item.error+=' '+e.message;}}
        }
        save(op);
      }
      if(op.items){op.status=items.every(i=>i.status==='completed')?'completed':items.some(i=>i.status==='completed'||i.status==='partial')?'partial':'failed';op.asset=items.length===1?items[0].asset:null;op.error=items.filter(i=>i.error).map(i=>i.name+': '+i.error).join(' ');}
      save(op);return result(op);
    }finally{release();}
  }
  async function apply(body,options={}){
    if(closed)throw fail(503,'The server is stopping.');
    if(!text(body.reviewId)||typeof body.nonce!=='string'||!/^[a-f0-9]{64}$/.test(body.nonce))throw fail(400,'A valid final confirmation is required.');
    const op=load(body.reviewId);if(!timingSafeEqual(Buffer.from(op.nonce,'hex'),Buffer.from(body.nonce,'hex')))throw fail(403,'The deletion confirmation does not match.');
    if(active.has(op.id))return active.get(op.id);if(op.status!=='review')return result(op);
    if(clock()>op.expiresAt)throw fail(409,'This deletion review expired. Confirm the file again.');
    if(op.items){if(!['recycle','permanent'].includes(body.mode))throw fail(400,'Choose Recycle Bin or permanent deletion at final confirmation.');op.mode=body.mode;}
    const promise=perform(op,options);active.set(op.id,promise);try{return await promise;}finally{active.delete(op.id);}
  }
  function readReview(id){
    if(closed)throw fail(503,'The server is stopping.');
    const op=load(id);if(op.status!=='review'||clock()>op.expiresAt)throw fail(409,'This deletion review expired or was already consumed. Prepare a new review only for a new deletion decision.');
    return{review:expose(op,true)};
  }
  return{review,readOperation:id=>result(load(id)),apply,activityOperations:()=>db.prepare('SELECT payload FROM deletions').all().map(r=>JSON.parse(r.payload)).filter(o=>o.status!=='review').map(o=>expose(o)),
    async handle({method,path:route,body}){const selected=route.match(/^\/api\/asset-deletions\/reviews\/([A-Za-z0-9_-]{1,200})$/);if(selected&&method==='GET')return{data:readReview(selected[1])};if(route==='/api/asset-deletions/review'&&method==='POST')return{data:await review(body,{tellUses:true})};if(route==='/api/asset-deletions/apply'&&method==='POST')return{data:await apply(body)};return null;},
    async close(){closed=true;await Promise.allSettled([...active.values(),...reviews]);db.close();}};
}
