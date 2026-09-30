import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {prepareVerificationCleanup,applyVerificationCleanup,validateVerificationManifest,verificationActivityId} from '../scripts/cleanup-verification-jobs.mjs';

const promptId='prompt_ai_11111111-1111-4111-8111-111111111111',userPromptId='prompt_ai_22222222-2222-4222-8222-222222222222';
const analysisId='analysis_33333333-3333-4333-8333-333333333333',otherAnalysisId='analysis_44444444-4444-4444-8444-444444444444';
const thumbId='reference_55555555-5555-4555-8555-555555555555',otherThumbId='reference_66666666-6666-4666-8666-666666666666';
const manifest={promptAiJobIds:[promptId],referenceAnalysisIds:[analysisId],referenceThumbnailIds:[thumbId]};
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-clean-verification-')),dataDir=path.join(root,'data'),ref=path.join(dataDir,'prompt-references'),evidenceDir=path.join(root,'evidence');await fs.mkdir(ref,{recursive:true});
 const withDb=(file,fn)=>{const db=new DatabaseSync(path.join(dataDir,file));try{return fn(db);}finally{db.close();}};
 withDb('prompt-ai.sqlite3',db=>{
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE prompt_ai_runs(id TEXT PRIMARY KEY,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,payload TEXT NOT NULL)');
  for(const id of [promptId,userPromptId])db.prepare('INSERT INTO prompt_ai_runs VALUES(?,?,?,?,?)').run(id,'complete','created','updated',JSON.stringify({id,status:'complete',input:{positive:'untouched input '+id},candidates:[{text:'output'}]}));
 });
 withDb('prompt-references/references.sqlite3',db=>{db.exec('PRAGMA journal_mode=WAL; CREATE TABLE jobs(id TEXT PRIMARY KEY,payload TEXT NOT NULL)');for(const [id,source] of [[analysisId,thumbId],[otherAnalysisId,otherThumbId]])db.prepare('INSERT INTO jobs VALUES(?,?)').run(id,JSON.stringify({id,status:'complete',sources:[{id:source,fields:{subject:'red ball'}}]}));});
 withDb('activity.sqlite3',db=>{
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE activity(id TEXT PRIMARY KEY,domain TEXT NOT NULL,action TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,finished_at TEXT,dismissed_at TEXT,search TEXT NOT NULL,summary TEXT NOT NULL,detail TEXT NOT NULL); CREATE TABLE activity_state(key TEXT PRIMARY KEY,value TEXT NOT NULL);');
  for(const [kind,id] of [['prompt-ai',promptId],['prompt-ai',userPromptId],['prompt-reference',analysisId],['prompt-reference',otherAnalysisId]])db.prepare('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(verificationActivityId(kind,id),'prompts','ai','complete','created','updated','finished',null,'fixture','{"title":"test"}','{"facts":[]}');
  db.prepare('INSERT INTO activity_state VALUES(?,?)').run('keep','all user preferences');
 });
 await fs.writeFile(path.join(ref,thumbId+'.jpg'),'fixture thumbnail');await fs.writeFile(path.join(ref,otherThumbId+'.jpg'),'user thumbnail');
 await fs.writeFile(path.join(dataDir,'assets.sqlite3'),'Never opened');await fs.writeFile(path.join(dataDir,'credentials.sqlite3'),'Never opened secret');await fs.writeFile(path.join(dataDir,'prompts.sqlite3'),'Never opened drafts');
 const tables=()=>({prompt:withDb('prompt-ai.sqlite3',db=>db.prepare('SELECT * FROM prompt_ai_runs ORDER BY id').all()),references:withDb('prompt-references/references.sqlite3',db=>db.prepare('SELECT * FROM jobs ORDER BY id').all()),activity:withDb('activity.sqlite3',db=>db.prepare('SELECT * FROM activity ORDER BY id').all()),state:withDb('activity.sqlite3',db=>db.prepare('SELECT * FROM activity_state').all())});
 const options={dataDir,evidenceDir,manifest};
 t.after(async()=>{const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('awiw-clean-verification-'));await fs.rm(root,{recursive:true,force:true});});
 return{...options,root,ref,withDb,tables,prepare:()=>prepareVerificationCleanup(options),apply:()=>applyVerificationCleanup({...options,serverStopped:true})};
}
test('prepare backs up exact verification rows; apply removes only them and is safely repeatable',async t=>{
 const f=await fixture(t),before=f.tables();const prepared=await f.prepare();assert.equal(prepared.status,'prepared');assert.deepEqual(f.tables(),before);assert.equal(await fs.readFile(path.join(f.evidenceDir,thumbId+'.jpg'),'utf8'),'fixture thumbnail');
 const done=await f.apply();assert.equal(done.status,'completed');assert.deepEqual(done.deleted.promptAi,[promptId]);assert.deepEqual(done.deleted.references,[analysisId]);assert.equal(done.deleted.activity.length,2);assert.deepEqual(done.deleted.thumbnails,[thumbId]);
 const after=f.tables();assert.deepEqual(after.prompt,before.prompt.filter(row=>row.id!==promptId));assert.deepEqual(after.references,before.references.filter(row=>row.id!==analysisId));assert.deepEqual(after.activity,before.activity.filter(row=>!done.deleted.activity.includes(row.id)));assert.deepEqual(after.state,before.state);
 for(const [name,content] of [['assets.sqlite3','Never opened'],['credentials.sqlite3','Never opened secret'],['prompts.sqlite3','Never opened drafts']])assert.equal(await fs.readFile(path.join(f.dataDir,name),'utf8'),content);
 assert.equal(await fs.readFile(path.join(f.ref,otherThumbId+'.jpg'),'utf8'),'user thumbnail');await assert.rejects(fs.stat(path.join(f.ref,thumbId+'.jpg')),{code:'ENOENT'});
 const retry=await f.apply();assert.deepEqual(retry.deleted.promptAi,[]);assert.deepEqual(retry.alreadyAbsent.promptAi,[promptId]);assert.deepEqual(f.tables(),after);assert.equal((await fs.readdir(f.evidenceDir)).filter(file=>file.startsWith('receipt-')).length,2);
});
test('active or missing selected jobs prevent preparation and leave all records intact',async t=>{
 const f=await fixture(t);f.withDb('prompt-ai.sqlite3',db=>{db.prepare('UPDATE prompt_ai_runs SET status=?,payload=? WHERE id=?').run('running',JSON.stringify({id:promptId,status:'running'}),promptId);});const before=f.tables();
 await assert.rejects(f.prepare(),/not terminal/);assert.deepEqual(f.tables(),before);await assert.rejects(fs.stat(f.evidenceDir),{code:'ENOENT'});
 f.withDb('prompt-ai.sqlite3',db=>db.prepare('DELETE FROM prompt_ai_runs WHERE id=?').run(promptId));await assert.rejects(f.prepare(),/missing/);
});
test('stale selected row rejects all deletions, including already checked databases',async t=>{
 const f=await fixture(t);await f.prepare();f.withDb('activity.sqlite3',db=>db.prepare('UPDATE activity SET detail=? WHERE id=?').run('{"changed":true}',verificationActivityId('prompt-reference',analysisId)));const before=f.tables();await assert.rejects(f.apply(),/changed after preparation/);assert.deepEqual(f.tables(),before);assert.equal(await fs.readFile(path.join(f.ref,thumbId+'.jpg'),'utf8'),'fixture thumbnail');
});
test('a changed thumbnail or corrupt archived thumbnail prevents database deletion',async t=>{
 const f=await fixture(t);await f.prepare();const before=f.tables();await fs.writeFile(path.join(f.ref,thumbId+'.jpg'),'replacement');await assert.rejects(f.apply(),/thumbnail changed/);assert.deepEqual(f.tables(),before);
 await fs.writeFile(path.join(f.ref,thumbId+'.jpg'),'fixture thumbnail');await fs.writeFile(path.join(f.evidenceDir,thumbId+'.jpg'),'corrupt backup');await assert.rejects(f.apply(),/checksum mismatch/);assert.deepEqual(f.tables(),before);
});
test('thumbnail ownership and references from other analyses are checked before deletion',async t=>{
 const f=await fixture(t);await assert.rejects(prepareVerificationCleanup({...f,manifest:{...manifest,referenceThumbnailIds:[otherThumbId]}}),/does not belong/);
 await f.prepare();f.withDb('prompt-references/references.sqlite3',db=>db.prepare('UPDATE jobs SET payload=? WHERE id=?').run(JSON.stringify({id:otherAnalysisId,status:'complete',sources:[{id:thumbId}]}),otherAnalysisId));const before=f.tables();await assert.rejects(f.apply(),/another analysis/);assert.deepEqual(f.tables(),before);
});
test('manifest rejects wildcards, wrong prefixes, duplicate IDs, path injection and unknown keys',()=>{
 for(const value of [{promptAiJobIds:['prompt_ai_*']},{promptAiJobIds:[analysisId]},{...manifest,promptAiJobIds:[promptId,promptId]},{...manifest,referenceThumbnailIds:['../../secret']},{...manifest,all:true},{referenceThumbnailIds:[thumbId]},{}])assert.throws(()=>validateVerificationManifest(value));
});
test('apply requires stopped-server acknowledgement and matching data directory',async t=>{
 const f=await fixture(t);await f.prepare();const before=f.tables();await assert.rejects(applyVerificationCleanup(f),/Stop AWIW/);const other=await fixture(t);await assert.rejects(applyVerificationCleanup({...f,dataDir:other.dataDir,serverStopped:true}),/different data directory/);assert.deepEqual(f.tables(),before);
});
test('an evidence folder cannot be reused or nested in application data',async t=>{
 const f=await fixture(t);await assert.rejects(prepareVerificationCleanup({...f,evidenceDir:path.join(f.dataDir,'evidence')}),/outside application data/);await f.prepare();await assert.rejects(f.prepare(),{code:'EEXIST'});assert.equal(f.tables().prompt.length,2);
});
test('an existing apply lock prevents concurrent cleanup',async t=>{
 const f=await fixture(t);await f.prepare();await fs.writeFile(path.join(f.evidenceDir,'apply.lock'),'other process');const before=f.tables();await assert.rejects(f.apply(),{code:'EEXIST'});assert.deepEqual(f.tables(),before);assert.equal(await fs.readFile(path.join(f.evidenceDir,'apply.lock'),'utf8'),'other process');
});
test('junction/symlink database paths and unexpected schemas are rejected',async t=>{
 const f=await fixture(t);const linked=path.join(f.root,'linked');await fs.symlink(f.dataDir,linked,process.platform==='win32'?'junction':'dir');await assert.rejects(prepareVerificationCleanup({...f,dataDir:linked}),/regular local|junction/);
 f.withDb('activity.sqlite3',db=>db.exec('ALTER TABLE activity ADD COLUMN unexpected TEXT'));await assert.rejects(f.prepare(),/Unexpected activity table structure/);
});
