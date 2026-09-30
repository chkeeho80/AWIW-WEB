import {promises as fs, constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';

// Developer maintenance, deliberately not an application API. Only exact, explicitly
// listed verification jobs are eligible. Never inspect credentials or asset/draft DBs.
const digest=value=>createHash('sha256').update(value).digest('hex');
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const patterns={promptAiJobIds:new RegExp('^prompt_ai_'+uuid+'$'),referenceAnalysisIds:new RegExp('^analysis_'+uuid+'$'),referenceThumbnailIds:new RegExp('^reference_'+uuid+'$')};
const terminal=new Set(['complete','completed','failed','canceled','cancelled','interrupted','partial']);
const specs=[
 {key:'promptAi',relative:'prompt-ai.sqlite3',table:'prompt_ai_runs',columns:['id','status','created_at','updated_at','payload']},
 {key:'references',relative:'prompt-references/references.sqlite3',table:'jobs',columns:['id','payload']},
 {key:'activity',relative:'activity.sqlite3',table:'activity',columns:['id','domain','action','status','created_at','updated_at','finished_at','dismissed_at','search','summary','detail']},
];
export const verificationActivityId=(kind,id)=>digest(`${kind}:${id}`).slice(0,32);
export function validateVerificationManifest(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!patterns[key]))throw new Error('Manifest must contain only explicit verification ID lists.');
 const result={};
 for(const [key,pattern] of Object.entries(patterns)){
  const ids=value[key]??[];
  if(!Array.isArray(ids)||ids.length>100||ids.some(id=>typeof id!=='string'||!pattern.test(id))||new Set(ids).size!==ids.length)throw new Error(`Invalid or duplicate IDs in ${key}.`);
  result[key]=[...ids].sort();
 }
 if(!result.promptAiJobIds.length&&!result.referenceAnalysisIds.length)throw new Error('At least one explicit job ID is required.');
 if(result.referenceThumbnailIds.length&&!result.referenceAnalysisIds.length)throw new Error('Thumbnail deletion requires its explicit analysis ID.');
 return result;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function inside(root,target){const rel=path.relative(root,target);return rel!==''&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel);}
async function regularPath(file,{directory=false,optional=false}={}){
 const resolved=path.resolve(file);let stat;
 try{stat=await fs.lstat(resolved);}catch(error){if(optional&&error.code==='ENOENT')return null;throw error;}
 if(stat.isSymbolicLink()||(directory?!stat.isDirectory():!stat.isFile()))throw new Error('Maintenance paths must be regular local files/directories.');
 const actual=await fs.realpath(resolved);
 if(path.relative(actual,resolved)!=='')throw new Error('Maintenance paths must not traverse a junction or symbolic link.');
 return stat;
}
async function durableWrite(file,value){const handle=await fs.open(file,'wx');try{await handle.writeFile(value);await handle.sync();}finally{await handle.close();}}
async function readRegular(file){await regularPath(file);const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));try{return await handle.readFile();}finally{await handle.close();}}
function schema(db,spec,prefix='main'){
 const columns=db.prepare(`PRAGMA ${prefix}.table_info(${spec.table})`).all().map(row=>row.name);
 if(!same(columns,spec.columns))throw new Error(`Unexpected ${spec.key} table structure; review the script before proceeding.`);
}
function job(row,id){
 const payload=JSON.parse(row.payload);
 if(payload.id!==id||!terminal.has(payload.status)||(row.status&&!terminal.has(row.status)))throw new Error(`Job ${id} is active, invalid, or not terminal; wait for it to finish.`);
 return payload;
}
function activityIds(manifest){return [...manifest.promptAiJobIds.map(id=>verificationActivityId('prompt-ai',id)),...manifest.referenceAnalysisIds.map(id=>verificationActivityId('prompt-reference',id))].sort();}
function validateOwnership(db,manifest,records,prefix='main'){
 const selected=new Set(manifest.referenceAnalysisIds),thumbs=new Set(manifest.referenceThumbnailIds),owned=new Set();
 for(const row of records){for(const source of job(row,row.id).sources||[])if(thumbs.has(source.id))owned.add(source.id);}
 for(const id of thumbs)if(!owned.has(id))throw new Error(`Thumbnail ${id} does not belong to a selected analysis.`);
 // Only examine IDs in other records, never export or print unrelated job content.
 for(const row of db.prepare(`SELECT id,payload FROM ${prefix}.jobs`).all()){
  if(selected.has(row.id))continue;
  if((JSON.parse(row.payload).sources||[]).some(source=>thumbs.has(source.id)))throw new Error('A selected thumbnail is referenced by another analysis; no cleanup is allowed.');
 }
}
async function dataPaths(dataDir){
 const root=path.resolve(dataDir);await regularPath(root,{directory:true});
 for(const spec of specs)await regularPath(path.join(root,spec.relative));
 return root;
}
function summary(snapshot){return{dataDir:snapshot.dataDir,promptAiJobs:snapshot.records.promptAi.length,referenceAnalyses:snapshot.records.references.length,activityRecords:snapshot.records.activity.length,thumbnails:snapshot.thumbnails.filter(item=>item.sha256).length,manifest:snapshot.manifest};}

export async function prepareVerificationCleanup({dataDir,manifest,evidenceDir}){
 const ids=validateVerificationManifest(manifest),root=await dataPaths(dataDir),evidence=path.resolve(evidenceDir);
 if(evidence===root||inside(root,evidence)||inside(evidence,root))throw new Error('Evidence must be outside application data and must not contain it.');
 const records={};
 for(const spec of specs){
  const db=new DatabaseSync(path.join(root,spec.relative),{readOnly:true});
  try{
   schema(db,spec);const expected=spec.key==='promptAi'?ids.promptAiJobIds:spec.key==='references'?ids.referenceAnalysisIds:activityIds(ids);
   records[spec.key]=expected.map(id=>db.prepare(`SELECT * FROM ${spec.table} WHERE id=?`).get(id)).filter(Boolean).map(row=>({...row}));
   if(spec.key!=='activity'){
    if(records[spec.key].length!==expected.length)throw new Error(`One or more selected ${spec.key} jobs are missing; review the explicit manifest.`);
    for(const row of records[spec.key])job(row,row.id);
   }else if(records.activity.some(row=>row.domain!=='prompts'||row.action!=='ai'||!terminal.has(row.status)))throw new Error('Activity identity does not match completed prompt verification.');
   if(spec.key==='references')validateOwnership(db,ids,records.references);
  }finally{db.close();}
 }
 const thumbnails=[];
 for(const id of ids.referenceThumbnailIds){
  const relativePath=`prompt-references/${id}.jpg`,file=path.join(root,relativePath),stat=await regularPath(file,{optional:true});
  const bytes=stat?await readRegular(file):null;
  thumbnails.push({id,relativePath,backupFile:id+'.jpg',size:bytes?.length||0,sha256:bytes?digest(bytes):null,bytes});
 }
 // Creating an existing archive is forbidden: a previous verified backup stays intact.
 await regularPath(path.dirname(evidence),{directory:true});await fs.mkdir(evidence);await regularPath(evidence,{directory:true});
 const snapshot={version:1,preparedAt:new Date().toISOString(),dataDir:root,manifest:ids,records,thumbnails:thumbnails.map(({bytes,...item})=>item)};
 for(const item of thumbnails)if(item.bytes)await durableWrite(path.join(evidence,item.backupFile),item.bytes);
 const serialized=JSON.stringify(snapshot,null,2)+'\n';await durableWrite(path.join(evidence,'snapshot.json'),serialized);await durableWrite(path.join(evidence,'snapshot.sha256'),digest(serialized)+'\n');
 await durableWrite(path.join(evidence,'README.md'),'# Verification cleanup evidence\n\nOnly explicitly listed developer verification jobs are copied here. `snapshot.json` preserves the complete selected SQLite rows, including generated text. Thumbnail files are byte-for-byte copies. This preparation did not modify application data. Keep this local evidence folder until cleanup has been checked. It contains no credential database export.\n\nApply requires the stopped server and the unchanged rows/files recorded in this snapshot. A receipt records completed deletions. The three SQLite files may use WAL, so power-loss atomicity across databases is not claimed; the exact-row backup supports inspection/recovery and a retry tolerates already absent rows.\n');
 return{status:'prepared',evidenceDir:evidence,...summary(snapshot)};
}

async function loadSnapshot(evidence){
 await regularPath(evidence,{directory:true});const serialized=await readRegular(path.join(evidence,'snapshot.json'));
 if(digest(serialized)!==(await readRegular(path.join(evidence,'snapshot.sha256'))).toString().trim())throw new Error('Evidence snapshot checksum mismatch.');
 const snapshot=JSON.parse(serialized);if(snapshot.version!==1)throw new Error('Unsupported evidence format.');
 const manifest=validateVerificationManifest(snapshot.manifest);if(!same(manifest,snapshot.manifest))throw new Error('Invalid evidence manifest.');
 const expected={promptAi:manifest.promptAiJobIds,references:manifest.referenceAnalysisIds,activity:activityIds(manifest)};
 for(const spec of specs){
  const rows=snapshot.records?.[spec.key];
  if(!Array.isArray(rows)||new Set(rows.map(row=>row.id)).size!==rows.length||rows.some(row=>!expected[spec.key].includes(row.id)||!same(Object.keys(row),spec.columns)))throw new Error('Evidence row allowlist or schema mismatch.');
  if(spec.key!=='activity'&&rows.length!==expected[spec.key].length)throw new Error('Evidence must preserve every selected job.');
  for(const row of rows)if(spec.key!=='activity')job(row,row.id);else if(row.domain!=='prompts'||row.action!=='ai'||!terminal.has(row.status))throw new Error('Evidence activity identity mismatch.');
 }
 if(!Array.isArray(snapshot.thumbnails)||snapshot.thumbnails.length!==manifest.referenceThumbnailIds.length||new Set(snapshot.thumbnails.map(item=>item.id)).size!==snapshot.thumbnails.length)throw new Error('Invalid evidence thumbnails.');
 for(const item of snapshot.thumbnails){
  if(!manifest.referenceThumbnailIds.includes(item.id)||item.relativePath!==`prompt-references/${item.id}.jpg`||item.backupFile!==item.id+'.jpg')throw new Error('Evidence thumbnail path is outside its exact allowlist.');
  if(item.sha256){const copy=await readRegular(path.join(evidence,item.backupFile));if(digest(copy)!==item.sha256||copy.length!==item.size)throw new Error('Archived thumbnail checksum mismatch.');}
 }
 return snapshot;
}

export async function applyVerificationCleanup({dataDir,evidenceDir,serverStopped=false}){
 if(serverStopped!==true)throw new Error('Stop AWIW first and explicitly acknowledge --server-stopped.');
 const evidence=path.resolve(evidenceDir),snapshot=await loadSnapshot(evidence),root=await dataPaths(dataDir);
 if(root!==snapshot.dataDir||evidence===root||inside(root,evidence)||inside(evidence,root))throw new Error('Evidence belongs to a different data directory.');
 // A local lock protects against two copies of this script. Server shutdown is still
 // mandatory: SQLite locking alone does not prevent application lifecycle changes.
 const lock=await fs.open(path.join(evidence,'apply.lock'),'wx');
 const receipt={version:1,startedAt:new Date().toISOString(),status:'applying',deleted:{promptAi:[],references:[],activity:[],thumbnails:[]},alreadyAbsent:{promptAi:[],references:[],activity:[],thumbnails:[]}};
 let db=null,transaction=false;
 try{
  db=new DatabaseSync(path.join(root,specs[0].relative));
  db.prepare('ATTACH DATABASE ? AS refs').run(path.join(root,specs[1].relative));db.prepare('ATTACH DATABASE ? AS activity_db').run(path.join(root,specs[2].relative));
  const aliases=['main','refs','activity_db'];for(let i=0;i<specs.length;i++)schema(db,specs[i],aliases[i]);
  db.exec('BEGIN IMMEDIATE');transaction=true;
  for(let index=0;index<specs.length;index++){
   const spec=specs[index],prefix=aliases[index],selected=snapshot.records[spec.key];
   for(const original of selected){const current=db.prepare(`SELECT * FROM ${prefix}.${spec.table} WHERE id=?`).get(original.id);if(current&&!same({...current},original))throw new Error(`Selected ${spec.key} record changed after preparation; no cleanup was applied.`);}
   // An activity row absent at preparation must not silently appear and be deleted.
   if(spec.key==='activity')for(const id of activityIds(snapshot.manifest))if(!selected.some(row=>row.id===id)&&db.prepare(`SELECT 1 FROM ${prefix}.${spec.table} WHERE id=?`).get(id))throw new Error('Activity was recorded after preparation; prepare a fresh snapshot.');
  }
  validateOwnership(db,snapshot.manifest,snapshot.records.references,'refs');
  for(const item of snapshot.thumbnails){
   const file=path.join(root,item.relativePath),stat=await regularPath(file,{optional:true});
   if(stat&&(!item.sha256||digest(await readRegular(file))!==item.sha256))throw new Error('A selected thumbnail changed after preparation; no cleanup was applied.');
  }
  for(let index=0;index<specs.length;index++){
   const spec=specs[index];
   for(const original of snapshot.records[spec.key]){const result=db.prepare(`DELETE FROM ${aliases[index]}.${spec.table} WHERE id=?`).run(original.id);receipt[result.changes?'deleted':'alreadyAbsent'][spec.key].push(original.id);}
  }
  db.exec('COMMIT');transaction=false;
  for(const item of snapshot.thumbnails){
   const file=path.join(root,item.relativePath),stat=await regularPath(file,{optional:true});
   if(!stat){receipt.alreadyAbsent.thumbnails.push(item.id);continue;}
   if(!item.sha256||digest(await readRegular(file))!==item.sha256)throw new Error('Thumbnail changed during cleanup. Database cleanup finished; inspect the retained thumbnail and evidence.');
   await fs.unlink(file);receipt.deleted.thumbnails.push(item.id);
  }
  receipt.status='completed';receipt.finishedAt=new Date().toISOString();
 }catch(error){
  if(transaction){try{db.exec('ROLLBACK');}catch{}for(const key of ['promptAi','references','activity'])receipt.deleted[key]=[];}
  receipt.status='failed';receipt.error=error.message;receipt.finishedAt=new Date().toISOString();throw error;
 }finally{
  db?.close();await lock.close();
  try{await durableWrite(path.join(evidence,`receipt-${Date.now()}-${randomUUID()}.json`),JSON.stringify(receipt,null,2)+'\n');}finally{await fs.unlink(path.join(evidence,'apply.lock'));}
 }
 return{status:'completed',evidenceDir:evidence,...summary(snapshot),deleted:receipt.deleted,alreadyAbsent:receipt.alreadyAbsent};
}

async function cli(){
 const [command,...args]=process.argv.slice(2),options={};
 for(let i=0;i<args.length;i++){
  const key=args[i];if(!['--data-dir','--manifest','--evidence-dir','--server-stopped'].includes(key)||key in options)throw new Error('Unknown or repeated option.');
  if(key==='--server-stopped'){options[key]=true;continue;}
  if(!args[i+1]||args[i+1].startsWith('--'))throw new Error('Missing option value.');options[key]=args[++i];
 }
 if(!['prepare','apply'].includes(command)||!options['--data-dir']||!options['--evidence-dir'])throw new Error('Use prepare --data-dir PATH --manifest JSON --evidence-dir NEW_DIRECTORY, then apply --data-dir PATH --evidence-dir DIRECTORY --server-stopped.');
 const shared={dataDir:options['--data-dir'],evidenceDir:options['--evidence-dir']};
 if(command==='prepare'){
  if(!options['--manifest']||options['--server-stopped'])throw new Error('Prepare requires --manifest and does not accept apply options.');
  console.log(JSON.stringify(await prepareVerificationCleanup({...shared,manifest:JSON.parse(await fs.readFile(options['--manifest'],'utf8'))}),null,2));
 }else{
  if(options['--manifest'])throw new Error('Apply uses the already archived exact manifest; do not pass --manifest.');
  console.log(JSON.stringify(await applyVerificationCleanup({...shared,serverStopped:options['--server-stopped']}),null,2));
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)cli().catch(error=>{console.error(error.message);process.exitCode=1;});
