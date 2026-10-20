import { promises as fs, constants, watch as watchFilesystem } from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { MODEL_EXTENSIONS } from './metadata.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const unverifiedRecovery = message => Object.assign(fail(409,message),{modelFileUnverified:true});
const key = value => path.resolve(value).toLocaleLowerCase('en-US');
const inside = (root, file) => { const rel = path.relative(key(root), key(file)); return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)); };
const signature = stat => [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
const identity = stat => [stat.dev,stat.ino].map(String).join(':');
const contentFacts = stat => [stat.dev,stat.ino,stat.size,stat.mtimeNs].map(String).join(':');
const factsFromSignature = value => typeof value==='string'&&value.split(':').length>=4?value.split(':').slice(0,4).join(':'):'';
const now = () => new Date().toISOString();
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const checkedText = (value, name, max = 1000) => { if (typeof value !== 'string' || !value || value.length > max || /[\u0000-\u001f]/.test(value)) throw fail(400, `Invalid ${name}.`); return value; };
const statOrNull = async file => { try { return await fs.lstat(file, { bigint:true }); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
// Shared by the asset operation service; these checks do not mutate files.
export {checkedPath as inspectOperationPath,fingerprint as sampleOperationFile,fullDigest as digestOperationFile};
export const MODEL_COMPANION_SUFFIXES = Object.freeze(['.preview.png','.preview.jpg','.preview.jpeg','.preview.webp','.png','.jpg','.jpeg','.webp','.civitai.info','.metadata.json','.civitai.info.json']);
const companionSuffixes = extension => [...MODEL_COMPANION_SUFFIXES,extension+'.civitai.info',extension+'.metadata.json'];

async function checkedPath(file, directory = false) {
  const resolved = path.resolve(file), info = await fs.lstat(resolved, { bigint:true });
  if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile())) throw fail(409, 'Symbolic links, junctions and non-regular files cannot be changed.');
  if (key(await fs.realpath(resolved)) !== key(resolved)) throw fail(409, 'A path resolves through a symbolic link or junction.');
  // Check each existing parent too: a link may resolve back to a lexically identical path.
  let parent = path.dirname(resolved);
  while (parent !== path.dirname(parent)) { if ((await fs.lstat(parent)).isSymbolicLink()) throw fail(409, 'A parent folder is a symbolic link or junction.'); parent = path.dirname(parent); }
  return info;
}
async function fingerprint(file) {
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const before = await handle.stat({ bigint:true }); if (!before.isFile()) throw fail(409, 'The file is not regular.');
    const size = Number(before.size), hash = createHash('sha256'); hash.update(String(size));
    for (const offset of [...new Set([0,Math.max(0,Math.floor(size/2)-32768),Math.max(0,size-65536)])]) {
      const buffer = Buffer.alloc(Math.min(65536,size-offset)), result = await handle.read(buffer,0,buffer.length,offset); hash.update(buffer.subarray(0,result.bytesRead));
    }
    if (signature(await handle.stat({ bigint:true })) !== signature(before)) throw fail(409,'The model changed while its review was prepared.');
    return hash.digest('hex');
  } finally { await handle.close(); }
}
async function fullDigest(file) {
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try { const hash = createHash('sha256'); for await (const chunk of handle.createReadStream({ autoClose:false })) hash.update(chunk); return hash.digest('hex'); }
  finally { await handle.close(); }
}
function renameStem(value, extension) {
  checkedText(value, 'new filename', 250);
  if (value !== value.trim() || value.endsWith('.') || /[<>:"/\\|?*]/.test(value) || /^(con|prn|aux|nul|clock\$|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value) || value === '.' || value === '..') throw fail(400,'Choose a filename without reserved characters or trailing spaces/dots.');
  if ([...MODEL_EXTENSIONS].some(ext => value.toLowerCase().endsWith(ext))) throw fail(400,'Enter the new filename without the model extension.');
  if (value.length + extension.length > 255) throw fail(400,'The new filename is too long.'); return value;
}
async function namespace(folder) {
  await checkedPath(folder,true); const result = new Map();
  for (const name of await fs.readdir(folder)) { const folded = name.toLocaleLowerCase('en-US'); if (result.has(folded)) throw fail(409,'The folder has ambiguous case-insensitive filenames.'); result.set(folded,path.join(folder,name)); }
  return result;
}
async function vacant(file, allowed = new Set()) {
  const existing = (await namespace(path.dirname(file))).get(path.basename(file).toLocaleLowerCase('en-US'));
  if (existing && !allowed.has(key(existing))) throw fail(409,`A destination already exists: ${path.basename(file)}`);
}

export async function createModelActionsService({ dataDir, library, io = fs, onActivity = () => {} }) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  if (!path.isAbsolute(dataDir)) throw fail(400,'Model action data directory must be absolute.');
  await fs.mkdir(dataDir,{recursive:true}); await checkedPath(dataDir,true);
  const quarantine = path.join(dataDir,'model-quarantine'); await fs.mkdir(quarantine,{recursive:true}); await checkedPath(quarantine,true);
  const db = new DatabaseSync(path.join(dataDir,'model-actions.sqlite3'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS model_operations(id TEXT PRIMARY KEY,status TEXT NOT NULL,payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS model_watches(source_id TEXT PRIMARY KEY,enabled INTEGER NOT NULL,debounce_ms INTEGER NOT NULL);');
  const watchers = new Map(), active = new Set(); let closed = false;
  function save(op) { op.updatedAt = now(); db.prepare('INSERT INTO model_operations VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,payload=excluded.payload').run(op.id,op.status,JSON.stringify(op)); onActivity({kind:'model-operation',data:exposed(op)}); }
  function load(id) { const row = db.prepare('SELECT payload FROM model_operations WHERE id=?').get(id); if (!row) throw fail(404,'Model operation was not found.'); return JSON.parse(row.payload); }
  function readReview(id) { if(closed)throw fail(503,'Model actions are closing.');const op=load(id);if(op.status!=='review'||Date.parse(op.expiresAt)<Date.now())throw fail(409,'This model review expired or was already consumed. Prepare a new review only for a new file change.');return {review:exposed(op,true)}; }
  function exposed(op, review = false) {
    return { id:op.id,status:op.status,action:op.action,modelId:op.modelId,createdAt:op.createdAt,updatedAt:op.updatedAt,expiresAt:op.expiresAt,files:op.files.map(f=>({from:f.from,to:f.to,role:f.role,sizeBytes:f.sizeBytes,mode:f.mode||'move'})),preservedShared:op.preservedShared||[],warnings:op.warnings||[],error:op.error||'',restorationOf:op.restorationOf||null,canRestore:['committed','interrupted','recovery_required'].includes(op.status) && op.action!=='restore',...(review?{nonce:op.nonce}:{}) };
  }
  const sources = () => library.listSources();
  function source(id) { const value = sources().find(s=>s.id===id); if (!value) throw fail(404,'The model folder is no longer registered.'); return value; }
  async function lease(ids) { if (typeof library.acquireSourceLease !== 'function') throw fail(501,'The model library does not support coordinated file actions.'); await library.yieldBackgroundHashes?.(); return library.acquireSourceLease([...new Set(ids)]); }
  async function anchors(paths) { const values = []; for (const file of [...new Set(paths)]) { const info = await checkedPath(file,true); values.push({path:file,identity:identity(info)}); } return values; }
  async function validateAnchors(op) { for (const anchor of op.anchors) if (identity(await checkedPath(anchor.path,true)) !== anchor.identity) throw fail(409,'A reviewed folder was replaced. Prepare a new review.'); }
  async function inventories(folders) { const result=[];for(const folder of [...new Set(folders)])result.push({folder,names:[...(await namespace(folder)).keys()].sort()});return result; }
  async function member(root,file) { if (!inside(root,file)) throw fail(400,'The selected path is outside its registered folder.'); return checkedPath(file); }
  async function review(body) {
    if (!object(body) || !['rename','move','quarantine'].includes(body.action)) throw fail(400,'Choose rename, move or quarantine.');
    const initial = library.getFileActionModel(checkedText(body.modelId,'model identifier',160)), model = initial.model, origin = source(model.sourceId);
    const target = body.action === 'move' ? source(checkedText(body.targetSourceId,'target source identifier',160)) : origin;
    const release = await lease([origin.id,target.id]);
    try {
      const snapshot = library.getFileActionModel(model.id);
      if (snapshot.model.availability !== 'available') throw fail(409,'Scan this model successfully before changing its files.');
      const info = await member(origin.path,model.path);
      if (signature(info)!==snapshot.signature) throw fail(409,'The model changed since it was indexed. Rescan before preparing an action.');
      const id = randomUUID(), fromFolder = path.dirname(model.path), originalStem = path.basename(model.path,path.extname(model.path)), newStem = body.action==='rename' ? renameStem(body.newName,model.extension) : originalStem;
      let folder = fromFolder;
      if (body.action==='move') {
        const relative = body.targetFolder ?? ''; if (typeof relative!=='string' || relative.length>2000 || path.isAbsolute(relative) || /(^|[\\/])\.\.([\\/]|$)/.test(relative) || relative.includes('\0')) throw fail(400,'Target folder must be relative to a registered model source.');
        folder = path.resolve(target.path,relative); if (!inside(target.path,folder)) throw fail(400,'The target folder is outside the registered source.'); await checkedPath(folder,true);
      }
      if (body.action==='quarantine') { if (sources().some(s=>inside(s.path,quarantine))) throw fail(409,'Quarantine must be outside all registered model folders.'); folder = path.join(quarantine,id); }
      const destination = path.join(folder,newStem+model.extension);
      if (key(destination)===key(model.path)) throw fail(400,'Choose a different name or folder. Case-only renames are not supported.');
      const entries = await namespace(fromFolder), siblingModels = [...entries.values()].filter(file=>key(file)!==key(model.path)&&MODEL_EXTENSIONS.has(path.extname(file).toLowerCase())&&path.basename(file,path.extname(file)).toLocaleLowerCase('en-US')===originalStem.toLocaleLowerCase('en-US'));
      const shared = siblingModels.length>0, files = [], preservedShared = [], warnings=[];
      const candidates = [{file:model.path,suffix:model.extension,role:'model'}];
      for (const suffix of companionSuffixes(model.extension)) { const file=entries.get((originalStem+suffix).toLocaleLowerCase('en-US')); if (!file) continue; await member(origin.path,file); if (shared&&MODEL_COMPANION_SUFFIXES.includes(suffix)) preservedShared.push(file); else candidates.push({file,suffix:path.basename(file).slice(-suffix.length),role:'companion'}); }
      if (shared && preservedShared.length && body.action==='move') throw fail(409,'Companion files are shared with another same-name model. Rename the model first, or move that shared set manually.');
      if (preservedShared.length) warnings.push('Shared companion files will stay with the other same-name model.');
      if (body.action!=='quarantine') {
        const destinationEntries = await namespace(folder);
        for (const file of destinationEntries.values()) if (MODEL_EXTENSIONS.has(path.extname(file).toLowerCase()) && path.basename(file,path.extname(file)).toLowerCase()===newStem.toLowerCase() && key(file)!==key(model.path)) throw fail(409,'Another model already owns the destination filename stem.');
        for (const suffix of companionSuffixes(model.extension)) { const file=destinationEntries.get((newStem+suffix).toLowerCase()); if (file && !candidates.some(c=>key(c.file)===key(file))) throw fail(409,'An existing companion file already owns the destination stem.'); }
      }
      for (const candidate of candidates) {
        const stat=await member(origin.path,candidate.file), to=path.join(folder,newStem+candidate.suffix);
        if (body.action!=='quarantine') await vacant(to);
        files.push({from:candidate.file,to,role:candidate.role,sizeBytes:Number(stat.size),signature:signature(stat),facts:contentFacts(stat),fingerprint:await fingerprint(candidate.file),phase:'planned'});
      }
      const op={id,nonce:randomBytes(24).toString('hex'),status:'review',action:body.action,modelId:model.id,sourceIds:[...new Set([origin.id,target.id])],originSourceId:origin.id,targetSourceId:target.id,indexPreviousPath:model.path,files,preservedShared,warnings,namespaces:await inventories([fromFolder,...(body.action==='quarantine'?[]:[folder])]),anchors:await anchors([origin.path,target.path,fromFolder,body.action==='quarantine'?quarantine:folder]),createdAt:now(),expiresAt:new Date(Date.now()+10*60*1000).toISOString()};
      save(op); return {review:exposed(op,true)};
    } finally { release(); }
  }
  async function validateFile(file, expectedSignature, expectedFingerprint) {
    const stat=await checkedPath(file);
    if (expectedSignature && signature(stat)!==expectedSignature) throw fail(409,'A reviewed file changed. Prepare a new review.');
    if (expectedFingerprint && await fingerprint(file)!==expectedFingerprint) throw fail(409,'A reviewed file no longer matches its content sample.');
    return stat;
  }
  async function prepareTransfer(file, op) {
    await validateFile(file.from,file.signature,file.fingerprint); await vacant(file.to);
    try { await io.link(file.from,file.to); file.transfer='link'; }
    catch (error) {
      if (!['EXDEV','ENOTSUP','EOPNOTSUPP','EPERM'].includes(error.code)) throw error;
      // Exclusive copy leaves the source untouched until every transfer is ready.
      const input=await fs.open(file.from,constants.O_RDONLY|(constants.O_NOFOLLOW||0)); let output;
      try {
        const before=await input.stat({bigint:true}); if(signature(before)!==file.signature) throw fail(409,'The source changed before copying.');
        output=await fs.open(file.to,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW||0),0o600);
        file.transfer='copy'; file.phase='copying'; file.createdIdentity=identity(await output.stat({bigint:true})); save(op);
        const hash=createHash('sha256'),buffer=Buffer.allocUnsafe(1024*1024); let total=0;
        while(true) { const {bytesRead}=await input.read(buffer,0,buffer.length,null); if(!bytesRead)break; hash.update(buffer.subarray(0,bytesRead)); let offset=0; while(offset<bytesRead){const {bytesWritten}=await output.write(buffer,offset,bytesRead-offset,null);if(!bytesWritten)throw fail(500,'The destination stopped accepting data.');offset+=bytesWritten;}total+=bytesRead; }
        await output.sync();
        if(total!==Number(before.size)||signature(await input.stat({bigint:true}))!==file.signature)throw fail(409,'The source changed during the copy.');
        file.digest=hash.digest('hex');
        await fs.utimes(file.to,Number(before.atimeNs)/1e9,Number(before.mtimeNs)/1e9);
      } finally { await input.close(); await output?.close(); }
      if(await fullDigest(file.to)!==file.digest)throw fail(409,'The copied destination failed integrity verification.');
    }
    const sourceStat=await checkedPath(file.from),destinationStat=await checkedPath(file.to);
    if(contentFacts(sourceStat)!==file.facts||await fingerprint(file.to)!==file.fingerprint)throw fail(409,'The source or destination changed during the transfer.');
    if(file.transfer==='link'&&identity(sourceStat)!==identity(destinationStat))throw fail(409,'The linked destination identity changed.');
    file.createdIdentity=identity(destinationStat);file.preparedSource=signature(sourceStat);file.preparedDestination=signature(destinationStat);file.phase='prepared';save(op);
  }
  async function removeOwnedDuplicate(file) {
    const sourceStat=await checkedPath(file.from),destinationStat=await checkedPath(file.to);
    if(signature(sourceStat)!==file.signature || signature(destinationStat)!==file.targetSignature || await fullDigest(file.from)!==await fullDigest(file.to))throw fail(409,'The duplicate recovery file changed.');
    await io.unlink(file.from); // Both full contents were verified equal; target remains.
  }
  async function recoveryOriginal(file, info) {
    const stat=info||await checkedPath(file.from),expected=file.facts||factsFromSignature(file.signature);
    // Link creation and unlinking can change ctime; identity, size and mtime must still match.
    if(!expected||contentFacts(stat)!==expected||await fingerprint(file.from)!==file.fingerprint)throw unverifiedRecovery('The original file changed after the operation was reviewed.');
    return stat;
  }
  async function recoveryDestination(file, info) {
    const stat=info||await checkedPath(file.to);
    if(file.createdIdentity&&identity(stat)!==file.createdIdentity)throw unverifiedRecovery('The interrupted destination was replaced.');
    if(file.finalSignature) {
      if(signature(stat)!==file.finalSignature)throw unverifiedRecovery('A transferred file changed. Prepare recovery after resolving that file.');
    } else {
      // A crash can occur after source unlink but before finalSignature is journaled.
      // A sample is insufficient evidence for retaining computed hashes in that case.
      const expected=factsFromSignature(file.preparedDestination)||(file.transfer==='link'?file.facts||factsFromSignature(file.signature):'');
      if(!expected||contentFacts(stat)!==expected)throw unverifiedRecovery('The interrupted destination changed or its complete transfer was not recorded.');
    }
    if(await fingerprint(file.to)!==file.fingerprint||file.digest&&await fullDigest(file.to)!==file.digest)throw unverifiedRecovery('A transferred file no longer matches its recorded content.');
    return stat;
  }
  async function rollback(op) {
    const problems=[];
    for(const file of [...op.files].reverse()) {
      if(file.mode==='removeDuplicate')continue;
      try {
        let original=await statOrNull(file.from),destination=await statOrNull(file.to),restoredFacts='';
        if(!destination) { if(!original)throw fail(409,'Both copies are missing.');await recoveryOriginal(file);continue; }
        if(file.createdIdentity && identity(destination)!==file.createdIdentity)throw fail(409,'The created destination was replaced; it was preserved.');
        if(!file.createdIdentity && file.phase==='planned') {
          if(original && identity(original)===identity(destination))file.createdIdentity=identity(destination);
          else throw fail(409,'Destination ownership could not be established; it was preserved.');
        }
        if(!original) {
          destination=await recoveryDestination(file);
          const reverse={from:file.to,to:file.from,role:file.role,sizeBytes:Number(destination.size),signature:signature(destination),facts:contentFacts(destination),fingerprint:await fingerprint(file.to),phase:'planned'};
          await prepareTransfer(reverse,{...op,id:op.id,files:op.files});
          original=await checkedPath(file.from);
          restoredFacts=factsFromSignature(reverse.preparedDestination);
          if(await fingerprint(file.from)!==file.fingerprint)throw fail(409,'Rollback copy did not match.');
        }
        // Partial cross-volume copies are disposable only while original is intact.
        if(restoredFacts) {if(contentFacts(original)!==restoredFacts||await fingerprint(file.from)!==file.fingerprint)throw fail(409,'The restored original changed during rollback.');}
        else await recoveryOriginal(file);
        destination=await checkedPath(file.to);if(identity(destination)!==file.createdIdentity)throw fail(409,'Destination ownership changed during rollback.');
        await io.unlink(file.to);file.phase='rolled_back';
      } catch(error) { problems.push(`${path.basename(file.from)}: ${error.message}`); }
    }
    if(!problems.length) {
      try {
        const model=op.files.find(f=>f.role==='model');
        if(model&&sources().some(s=>inside(s.path,model.from))) {const stat=await checkedPath(model.from);await library.commitFileAction({operationId:op.id+':rollback',action:'restore',modelId:op.modelId,previousPath:op.indexPreviousPath,path:model.from,sourceId:op.originSourceId,signature:signature(stat)});}
        if(op.restorationOf){const original=load(op.restorationOf);for(const file of original.files){const stat=await statOrNull(file.to);if(stat)file.finalSignature=signature(stat);}save(original);}
      }
      catch(error) { problems.push('Files restored; index refresh failed: '+error.message); }
    }
    return problems;
  }
  async function apply(body) {
    const op=load(checkedText(body?.reviewId,'review identifier',160));
    const supplied=typeof body?.nonce==='string'?Buffer.from(body.nonce):Buffer.alloc(0),expected=Buffer.from(op.nonce);
    if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))throw fail(403,'This action needs its exact review confirmation token.');
    if(op.status==='committed'||op.status==='restored')return {operation:exposed(op)};
    if(op.status!=='review'||Date.parse(op.expiresAt)<Date.now())throw fail(409,'This review expired or was already consumed. Prepare a new review.');
    const release=await lease(op.sourceIds);let began=false;
    try {
      await validateAnchors(op);
      for(const inventory of op.namespaces||[])if(JSON.stringify([...(await namespace(inventory.folder)).keys()].sort())!==JSON.stringify(inventory.names))throw fail(409,'The folder contents changed after review. Prepare a new review.');
      const indexed=library.getFileActionModel(op.modelId);if(key(indexed.model.path)!==key(op.indexPreviousPath))throw fail(409,'The indexed model location changed after review.');
      for(const file of op.files) {await validateFile(file.from,file.signature,file.fingerprint);if(file.mode==='removeDuplicate')await validateFile(file.to,file.targetSignature);else if(op.action!=='quarantine')await vacant(file.to);}
      if(op.action==='quarantine') { if(sources().some(s=>inside(s.path,quarantine)))throw fail(409,'Quarantine is now inside a registered source.');await fs.mkdir(path.dirname(op.files[0].to));await checkedPath(path.dirname(op.files[0].to),true); }
      op.status='applying';save(op);began=true;
      for(const file of op.files)if(file.mode!=='removeDuplicate')await prepareTransfer(file,op);
      await validateAnchors(op);
      for(const file of op.files)if(file.mode!=='removeDuplicate') { await validateFile(file.from,file.preparedSource,file.fingerprint);await validateFile(file.to,file.preparedDestination,file.fingerprint); }
      for(const file of op.files) {
        if(file.mode==='removeDuplicate')await removeOwnedDuplicate(file);
        else { await validateFile(file.from,file.preparedSource,file.fingerprint);await checkedPath(path.dirname(file.to),true);await io.unlink(file.from); }
        file.phase='moved';file.finalSignature=signature(await checkedPath(file.to));save(op);
      }
      const model=op.files.find(f=>f.role==='model'),finalPath=model?.to||op.finalModelPath;
      const finalStat=await checkedPath(finalPath);
      await library.commitFileAction({operationId:op.id,action:op.action,modelId:op.modelId,previousPath:op.indexPreviousPath,path:finalPath,sourceId:op.targetSourceId,signature:signature(finalStat)});
      for(const file of op.files)file.finalSignature=signature(await checkedPath(file.to));
      op.status='committed';op.error='';save(op);
      if(op.restorationOf){const original=load(op.restorationOf);original.status='restored';save(original);}
      return {operation:exposed(op)};
    } catch(error) {
      if(began) {
        const receipt=library.getFileActionReceipt?.(op.id);
        if(receipt?.committed){op.status='committed';op.error='';save(op);return {operation:exposed(op)};}
        const problems=await rollback(op);op.status=problems.length?'recovery_required':'rolled_back';op.error=[error.message,...problems].join(' ');if(problems.length)library.invalidateFileActionModel?.(op.modelId,op.error);save(op);
      } else {op.status='stale';op.error=error.message;save(op);}
      throw fail(error.statusCode||409,op.error||error.message);
    } finally {release();}
  }
  async function restoreReview(body) {
    const original=load(checkedText(body?.operationId,'operation identifier',160));
    if(!['committed','interrupted','recovery_required'].includes(original.status)||original.action==='restore')throw fail(409,'This operation is not available for restore.');
    const indexed=library.getFileActionModel(original.modelId),origin=source(original.originSourceId),current=source(indexed.model.sourceId),release=await lease([origin.id,current.id]);
    try {
      const files=[],warnings=[];
      for(const file of original.files) {
        const before=await statOrNull(file.from),after=await statOrNull(file.to);
        if(before&&after&&original.status==='committed')throw fail(409,'The original destination is occupied. Restore never overwrites files.');
        if(before&&after) {
          await recoveryOriginal(file);await checkedPath(file.to);
          if(file.createdIdentity&&identity(after)!==file.createdIdentity)throw fail(409,'The interrupted destination was replaced.');
          if(await fullDigest(file.from)!==await fullDigest(file.to))throw fail(409,'Two different copies remain. Keep both and resolve them before recovery.');
          files.push({from:file.to,to:file.from,role:file.role,mode:'removeDuplicate',sizeBytes:Number(after.size),signature:signature(after),targetSignature:signature(before),fingerprint:await fingerprint(file.to),phase:'planned'});
        } else if(after) {
          const info=await recoveryDestination(file);
          await vacant(file.from);
          files.push({from:file.to,to:file.from,role:file.role,sizeBytes:Number(info.size),signature:signature(info),facts:contentFacts(info),fingerprint:file.fingerprint,phase:'planned'});
        } else if(before) {if(original.status==='committed')throw fail(409,'The transferred file is missing.');await recoveryOriginal(file);}
        else throw fail(409,'A transfer file is missing from both recorded locations.');
      }
      if(!files.length)warnings.push('The files are already back. This operation will repair only the index.');
      const id=randomUUID(),finalModelPath=original.files.find(f=>f.role==='model').from;
      const op={id,nonce:randomBytes(24).toString('hex'),status:'review',action:'restore',restorationOf:original.id,modelId:original.modelId,sourceIds:[...new Set([origin.id,current.id])],originSourceId:current.id,targetSourceId:origin.id,indexPreviousPath:indexed.model.path,finalModelPath,files,preservedShared:[],warnings,namespaces:await inventories(files.flatMap(f=>[path.dirname(f.from),path.dirname(f.to)])),anchors:await anchors([origin.path,current.path,...files.flatMap(f=>[path.dirname(f.from),path.dirname(f.to)])]),createdAt:now(),expiresAt:new Date(Date.now()+10*60*1000).toISOString()};
      save(op);return {review:exposed(op,true)};
    } catch(error) {if(error.modelFileUnverified)library.invalidateFileActionModel?.(original.modelId,error.message);throw error;}
    finally {release();}
  }
  // Filesystem notifications refresh only the affected index scope. Unchanged
  // model content and hashes are reused by the library; no periodic full scan.
  function watchSnapshot(entry) {return {enabled:Boolean(entry?.enabled),watching:Boolean(entry?.handle),status:entry?.status||'off',error:entry?.error||''};}
  function publishWatch(id,entry) {library.setSourceWatchState?.(id,watchSnapshot(entry));}
  function background(task) {active.add(task);task.catch(()=>{}).finally(()=>active.delete(task));return task;}
  function stopWatch(id) { const value=watchers.get(id);if(value){watchers.delete(id);value.handle?.close();clearTimeout(value.timer);clearTimeout(value.reconnectTimer);}publishWatch(id,null); }
  function scheduleWatch(id,entry,delay=entry.debounceMs) {clearTimeout(entry.timer);entry.timer=setTimeout(()=>void background(runWatch(id)),delay);entry.timer.unref?.();}
  function queueScan(id, filename) {
    const entry=watchers.get(id);if(!entry||closed)return;entry.pending=true;entry.lastEventAt=now();clearTimeout(entry.timer);
    // A missing/overflow filename means the watcher cannot name a safe scope.
    if(filename==null||!String(filename))entry.fullScan=true;
    else if(!entry.fullScan){entry.paths.add(String(filename));if(entry.paths.size>1024){entry.fullScan=true;entry.paths.clear();}}
    scheduleWatch(id,entry);publishWatch(id,entry);
  }
  async function runWatch(id) {
    const entry=watchers.get(id);if(!entry||closed||!entry.pending)return;
    let current;try{current=source(id);}catch{stopWatch(id);return;}
    if(current.userPaused||library.isSourceBusy(id)){entry.status=current.userPaused?'paused':'waiting';publishWatch(id,entry);scheduleWatch(id,entry,1000);return;}
    // Take one batch before the asynchronous launch. Events that arrive during
    // validation or launch remain queued for the next batch instead of vanishing.
    const fullScan=entry.fullScan,paths=[...entry.paths];entry.pending=false;entry.paths.clear();entry.fullScan=false;
    try {
      await checkedPath(current.path,true);if(closed||watchers.get(id)!==entry)return;
      await library.scanSource(id,fullScan?{trigger:'watch'}:{paths,trigger:'watch'});if(closed||watchers.get(id)!==entry)return;
      entry.status=entry.handle?'watching':'error';entry.lastScanRequestedAt=now();if(entry.handle)entry.error='';publishWatch(id,entry);
    } catch(error) {
      if(closed||watchers.get(id)!==entry)return;
      entry.pending=true;entry.fullScan ||= fullScan;for(const filename of paths)entry.paths.add(filename);
      entry.error=error.message;entry.status=error.statusCode===409?'waiting':'error';publishWatch(id,entry);
      if(error.statusCode===404){stopWatch(id);return;}scheduleWatch(id,entry,error.statusCode===409?1000:30000);
    }
  }
  function watchFailed(id,entry,error) {
    if(closed||watchers.get(id)!==entry)return;
    entry.handle?.close();entry.handle=null;entry.status='error';entry.error=error.message;publishWatch(id,entry);
    clearTimeout(entry.reconnectTimer);entry.reconnectTimer=setTimeout(()=>void background(attachWatch(id,entry,true)),30000);entry.reconnectTimer.unref?.();
  }
  async function attachWatch(id,entry,reconcile) {
    try {
      const root=source(id).path;await checkedPath(root,true);if(closed||watchers.get(id)!==entry)return;
      entry.handle=watchFilesystem(root,{recursive:true,persistent:false},(_event,filename)=>queueScan(id,filename));
      entry.handle.on('error',error=>watchFailed(id,entry,error));entry.status='watching';entry.error='';publishWatch(id,entry);
      if(reconcile)queueScan(id,null);
    }catch(error){watchFailed(id,entry,error);}
  }
  async function startWatch(setting,{reconcile=false}={}) {
    stopWatch(setting.source_id);if(!setting.enabled)return;
    const entry={enabled:true,debounceMs:setting.debounce_ms,status:'starting',error:'',pending:false,paths:new Set(),fullScan:false};watchers.set(setting.source_id,entry);publishWatch(setting.source_id,entry);
    await attachWatch(setting.source_id,entry,reconcile);
  }
  function settingFor(id) {
    // Absence means the old opt-in UI was never configured. Preserve explicit
    // disables while making every newly registered source watched by default.
    db.prepare('INSERT OR IGNORE INTO model_watches(source_id,enabled,debounce_ms) VALUES(?,1,1500)').run(id);
    return db.prepare('SELECT * FROM model_watches WHERE source_id=?').get(id);
  }
  function watchState() {return {items:sources().map(s=>{const setting=db.prepare('SELECT * FROM model_watches WHERE source_id=?').get(s.id),entry=watchers.get(s.id);return {sourceId:s.id,...watchSnapshot(entry),enabled:Boolean(setting?.enabled),debounceMs:setting?.debounce_ms||1500,pending:entry?.pending||false,lastEventAt:entry?.lastEventAt||null,lastScanRequestedAt:entry?.lastScanRequestedAt||null};})};}
  for(const row of db.prepare("SELECT payload FROM model_operations WHERE status='applying'").all()) {const op=JSON.parse(row.payload);op.status=library.getFileActionReceipt?.(op.id)?.committed?'committed':'interrupted';op.error=op.status==='interrupted'?'The process stopped during this operation. Review recovery before continuing.':'';save(op);}
  // Server startup already reconciles cached library rows in the background.
  // Attach listeners first so edits during that reconciliation are not missed.
  for(const item of sources())await startWatch(settingFor(item.id));
  const unsubscribe=library.subscribe?.(event=>{
    if(closed)return;
    if(event.type==='source-added')void background(startWatch(settingFor(event.sourceId)));
    if(event.type==='source-removed'){stopWatch(event.sourceId);db.prepare('DELETE FROM model_watches WHERE source_id=?').run(event.sourceId);}
  });
  return {
    readReview,
    async handle({method,path:route,body}) {
      if(route!=='/api/model-actions'&&!route.startsWith('/api/model-actions/'))return null;
      if(closed)throw fail(503,'Model actions are closing.');
      const selected=route.match(/^\/api\/model-actions\/reviews\/([A-Za-z0-9_-]{1,200})$/);
      if(selected&&method==='GET')return {data:readReview(selected[1])};
      if(route==='/api/model-actions/review'&&method==='POST')return {data:await review(body)};
      if(route==='/api/model-actions/restore/review'&&method==='POST')return {data:await restoreReview(body)};
      if(route==='/api/model-actions/apply'&&method==='POST'){const task=apply(body);active.add(task);try{return {data:await task};}finally{active.delete(task);}}
      if(route==='/api/model-actions/operations'&&method==='GET')return {data:{items:db.prepare("SELECT payload FROM model_operations WHERE status<>'review' ORDER BY rowid DESC LIMIT 100").all().map(row=>exposed(JSON.parse(row.payload)))}};
      if(route==='/api/model-actions/watch'&&method==='GET')return {data:watchState()};
      if(route==='/api/model-actions/watch'&&method==='PUT') {
        const id=checkedText(body?.sourceId,'source identifier',160);source(id);if(typeof body.enabled!=='boolean')throw fail(400,'Watch enabled must be true or false.');
        const delay=body.debounceMs??1500;if(!Number.isInteger(delay)||delay<250||delay>30000)throw fail(400,'Watch debounce must be between 250 and 30000 milliseconds.');
        const wasEnabled=Boolean(db.prepare('SELECT enabled FROM model_watches WHERE source_id=?').get(id)?.enabled);
        db.prepare('INSERT INTO model_watches VALUES(?,?,?) ON CONFLICT(source_id) DO UPDATE SET enabled=excluded.enabled,debounce_ms=excluded.debounce_ms').run(id,body.enabled?1:0,delay);await startWatch({source_id:id,enabled:body.enabled,debounce_ms:delay},{reconcile:body.enabled&&!wasEnabled});return {data:watchState()};
      }
      throw fail(404,'Model action endpoint not found.');
    },
    assertSourceRemovable(id){
      const pending=db.prepare("SELECT payload FROM model_operations WHERE status IN ('committed','interrupted','recovery_required','applying')").all().map(row=>JSON.parse(row.payload));
      if(pending.some(op=>op.sourceIds?.includes(id)&&(op.action==='quarantine'||['interrupted','recovery_required','applying'].includes(op.status))))throw fail(409,'Restore quarantined models or complete file recovery in Recovery before removing this folder.');
    },
    assertModelRecordRemovable(id){
      const pending=db.prepare("SELECT payload FROM model_operations WHERE status IN ('committed','interrupted','recovery_required','applying')").all().map(row=>JSON.parse(row.payload));
      if(pending.some(op=>op.modelId===id&&(op.action==='quarantine'||['interrupted','recovery_required','applying'].includes(op.status))))throw fail(409,'Restore this quarantined model or complete file recovery in Recovery before removing its record.');
    },
    activityOperations:()=>db.prepare('SELECT payload FROM model_operations WHERE status<>?').all('review').map(r=>exposed(JSON.parse(r.payload))),
    sourceRemoved(id){stopWatch(id);db.prepare('DELETE FROM model_watches WHERE source_id=?').run(id);},
    async close(){closed=true;unsubscribe?.();for(const id of watchers.keys())stopWatch(id);await Promise.allSettled([...active]);db.close();},
  };
}
