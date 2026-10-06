import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp,rm,writeFile,readdir,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,relative,isAbsolute } from 'node:path';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';
import { createStudioDraftLibrary } from '../backend/civitai-studio-library.mjs';

const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
async function fixture(t,{detail,client}={}){
 const dir=await mkdtemp(join(tmpdir(),'awiw-studio-operations-'));
 const service=await createCivitaiStudioService({dataDir:dir,client:client||{request:async()=>{throw Error('No remote call expected.');}},galleryProvider:()=>({detail:detail||(async galleryId=>({id:galleryId,file:galleryId+'.png',width:512,height:512,metadata:{positive:'local prompt',references:[]}}))})});
 const db=new DatabaseSync(join(dir,'studio.sqlite3'));
 t.after(async()=>{await service.close();db.close();const scope=relative(tmpdir(),dir);assert.ok(scope&&!isAbsolute(scope)&&!scope.startsWith('..'));await rm(dir,{recursive:true,force:true});});
 return {dir,db,service,op:service.operations};
}
const article=op=>op.createDraft({kind:'article',title:'Local article',content:'Article body'});
const attachment=(op,draft,name='notes.txt')=>op.addDraftAttachment({draftId:draft.id,revision:draft.revision,name,base64:Buffer.from(name).toString('base64')});
const failReviews=db=>db.exec("CREATE TRIGGER reject_review_delete BEFORE DELETE ON reviews BEGIN SELECT RAISE(ABORT,'review cleanup failed'); END;");

test('Studio common operations are frozen, snapshot accepted inputs and return detached local drafts',async t=>{
 const {op}=await fixture(t);assert.ok(Object.isFrozen(op));assert.equal(Object.keys(op).length,26);
 const input={kind:'article',title:'Accepted title',content:'Accepted body'};
 const creating=op.createDraft(input);input.title='later mutation';const draft=await creating;
 assert.equal(draft.title,'Accepted title');draft.title='returned mutation';draft.images.push({galleryId:'foreign'});
 const stored=await op.getDraft({draftId:draft.id});assert.equal(stored.title,'Accepted title');assert.equal(stored.images.length,0);
 const patch={draftId:draft.id,revision:stored.revision,title:'Saved title'};const saving=op.saveDraft(patch);patch.title='later patch';
 const saved=await saving;assert.equal(saved.title,'Saved title');assert.equal(saved.revision,2);
});

test('invalid Studio action objects, signals, prototype ratings and non-JSON metadata never publish edits',async t=>{
 const {op}=await fixture(t);const draft=await op.createDraft({imageIds:['image_one']});
 for(const input of [null,[],1,new Date()])await assert.rejects(op.createDraft(input),error=>error.statusCode===400);
 await assert.rejects(op.listDrafts({}, {signal:{}}),error=>error.statusCode===400);
 for(const rating of ['constructor','__proto__','toString',{}])await assert.rejects(op.saveDraft({draftId:draft.id,revision:draft.revision,rating}),error=>error.statusCode===400);
 const cycle={};cycle.self=cycle;
 for(const meta of [cycle,{seed:1n}])await assert.rejects(op.saveDraft({draftId:draft.id,revision:draft.revision,images:[{...draft.images[0],meta}]}),error=>error.statusCode===400);
 await assert.rejects(op.createDraft({template:{id:'bad'}}),error=>error.statusCode===400);
 assert.equal((await op.getDraft({draftId:draft.id})).revision,draft.revision);
 assert.equal((await op.listDrafts()).items.length,1);
});

test('pre-cancelled local actions reject before Gallery access or draft insertion',async t=>{
 let reads=0;const {op}=await fixture(t,{detail:async()=>{reads++;throw Error('unexpected');}}),controller=new AbortController();controller.abort();
 await assert.rejects(op.createDraft({imageIds:['image_one']},{signal:controller.signal}),error=>error.statusCode===499);
 assert.equal(reads,0);assert.equal((await op.listDrafts()).items.length,0);
});

test('Studio staging rejects non-image Gallery assets and does not consume a local draft',async t=>{
 const {op}=await fixture(t,{detail:async galleryId=>({id:galleryId,file:'track.wav',mediaType:'audio',metadata:{}})});
 await assert.rejects(op.createDraft({imageIds:['music_one']}),error=>error.statusCode===400);
 const draft=await article(op);await assert.rejects(op.addDraftImages({draftId:draft.id,revision:draft.revision,imageIds:['music_one']}),error=>error.statusCode===400);
 assert.equal((await op.listDrafts()).items.length,1);assert.deepEqual(await op.getDraft({draftId:draft.id}),draft);
});

test('saving a revision and invalidating review receipts commits together and failures remain retryable',async t=>{
 const {op,db}=await fixture(t);const draft=await article(op),review=await op.reviewDraft({draftId:draft.id});failReviews(db);
 await assert.rejects(op.saveDraft({draftId:draft.id,revision:draft.revision,title:'Failed title'}),/review cleanup failed/);
 assert.deepEqual(await op.getDraft({draftId:draft.id}),draft);assert.equal(db.prepare('SELECT nonce FROM reviews').get().nonce,review.nonce);
 db.exec('DROP TRIGGER reject_review_delete');const saved=await op.saveDraft({draftId:draft.id,revision:draft.revision,title:'Retry title'});
 assert.equal(saved.revision,draft.revision+1);assert.equal(db.prepare('SELECT count(*) AS n FROM reviews').get().n,0);
});

test('attachment staging rolls back both asset and revision and removes its own file on failed commit',async t=>{
 const {op,db,dir}=await fixture(t);const draft=await article(op);await op.reviewDraft({draftId:draft.id});failReviews(db);
 await assert.rejects(attachment(op,draft),/review cleanup failed/);
 assert.equal(db.prepare('SELECT count(*) AS n FROM assets').get().n,0);
 assert.deepEqual(await readdir(join(dir,'studio-attachments')),[]);assert.deepEqual(await op.getDraft({draftId:draft.id}),draft);
 db.exec('DROP TRIGGER reject_review_delete');const saved=await attachment(op,draft);assert.equal(saved.attachments.length,1);assert.equal(saved.revision,2);
});

test('removing an attachment keeps its row and bytes when revision commit fails, then retries cleanly',async t=>{
 const {op,db,dir}=await fixture(t);const draft=await attachment(op,await article(op));await op.reviewDraft({draftId:draft.id});failReviews(db);
 const id=draft.attachments[0].id;
 await assert.rejects(op.removeAttachment({assetId:id}),/review cleanup failed/);
 assert.deepEqual(await op.getDraft({draftId:draft.id}),draft);assert.equal((await readFile(join(dir,'studio-attachments',id))).toString(),'notes.txt');
 db.exec('DROP TRIGGER reject_review_delete');const next=await op.removeAttachment({assetId:id});assert.equal(next.attachments.length,0);
 await assert.rejects(readFile(join(dir,'studio-attachments',id)),error=>error.code==='ENOENT');
});

test('draft removal and cascading attachments roll back if review deletion fails',async t=>{
 const {op,db,dir}=await fixture(t);const draft=await attachment(op,await article(op));await op.reviewDraft({draftId:draft.id});failReviews(db);
 await assert.rejects(op.removeDraft({draftId:draft.id}),/review cleanup failed/);
 assert.deepEqual(await op.getDraft({draftId:draft.id}),draft);assert.equal((await readdir(join(dir,'studio-attachments'))).length,1);
 db.exec('DROP TRIGGER reject_review_delete');assert.deepEqual(await op.removeDraft({draftId:draft.id}),{removed:true});
 assert.equal((await op.listDrafts()).items.length,0);assert.deepEqual(await readdir(join(dir,'studio-attachments')),[]);
});

test('invalid imports do not consume a draft slot or leave a partially imported document',async t=>{
 const {op}=await fixture(t);const document={format:'awiw-web-studio-v1',kind:'article',title:'Import',content:'Body',images:[],tags:[],rating:'PG'};
 for(const overrides of [{rating:'invalid'},{tags:['valid',null]},{images:[null]},{kind:'invalid'}])await assert.rejects(op.importDraft({document:{...document,...overrides}}),error=>error.statusCode===400);
 assert.equal((await op.listDrafts()).items.length,0);
 const imported=await op.importDraft({document});assert.equal(imported.title,'Import');assert.equal(imported.revision,2);
});

test('duplicate preparation cannot leave a draft or copied files when a later source attachment changed',async t=>{
 const {op,dir}=await fixture(t);let draft=await attachment(op,await article(op),'one.txt');draft=await attachment(op,draft,'two.txt');
 const originalFiles=await readdir(join(dir,'studio-attachments'));await writeFile(join(dir,'studio-attachments',draft.attachments[1].id),'tampered');
 await assert.rejects(op.duplicateDraft({draftId:draft.id}),error=>error.statusCode===409);
 assert.equal((await op.listDrafts()).items.length,1);assert.deepEqual((await readdir(join(dir,'studio-attachments'))).sort(),originalFiles.sort());
});

test('duplicate draft and attachment rows commit together and failed insertion removes only copied files',async t=>{
 const {op,db,dir}=await fixture(t);const draft=await attachment(op,await article(op));const files=await readdir(join(dir,'studio-attachments'));
 db.exec("CREATE TRIGGER reject_copy BEFORE INSERT ON assets BEGIN SELECT RAISE(ABORT,'copy insert failed'); END;");
 await assert.rejects(op.duplicateDraft({draftId:draft.id}),/copy insert failed/);
 assert.equal((await op.listDrafts()).items.length,1);assert.deepEqual(await readdir(join(dir,'studio-attachments')),files);
 db.exec('DROP TRIGGER reject_copy');const copy=await op.duplicateDraft({draftId:draft.id});assert.notEqual(copy.id,draft.id);assert.equal(copy.attachments.length,1);assert.notEqual(copy.attachments[0].id,draft.attachments[0].id);
});

test('concurrent direct mutations retain the same draft ownership lock as HTTP',async t=>{
 const started=deferred(),finish=deferred();const {op}=await fixture(t,{detail:async galleryId=>{started.resolve();await finish.promise;return {id:galleryId,file:'test.png',metadata:{}};}});
 const draft=await article(op),adding=op.addDraftImages({draftId:draft.id,revision:draft.revision,imageIds:['image_one']});await started.promise;
 await assert.rejects(op.saveDraft({draftId:draft.id,revision:draft.revision,title:'Conflicting edit'}),error=>error.statusCode===409);
 finish.resolve();const next=await adding;assert.equal(next.images.length,1);assert.equal(next.title,draft.title);
});

test('close is idempotent, rejects new work and drains an accepted local draft before closing SQLite',async t=>{
 const started=deferred(),finish=deferred();const {op,service}=await fixture(t,{detail:async galleryId=>{started.resolve();await finish.promise;return {id:galleryId,file:'test.png',metadata:{}};}});
 const accepted=op.createDraft({imageIds:['image_one']});await started.promise;
 let completed=false;const closing=service.close();assert.equal(service.close(),closing);closing.then(()=>completed=true);
 await assert.rejects(op.listDrafts(),error=>error.statusCode===503);await new Promise(resolve=>setImmediate(resolve));assert.equal(completed,false);
 finish.resolve();const draft=await accepted;assert.equal(draft.images.length,1);await closing;
});

test('a late ignored-abort category response cannot update settings during service close',async t=>{
 const started=deferred(),finish=deferred();const {op,service,db}=await fixture(t,{client:{request:async(_route,{signal})=>{started.resolve(signal);return finish.promise;}}});
 const query=op.refreshCategories();const rejected=assert.rejects(query,error=>error.statusCode===499);const signal=await started.promise;
 const closing=service.close();assert.equal(signal.aborted,true);finish.resolve({result:{data:{json:{items:[{id:1,name:'late'}]}}}});
 await rejected;await closing;assert.equal(db.prepare("SELECT count(*) AS n FROM settings WHERE key='categories'").get().n,0);
});

test('async activity observer failures cannot reject a committed checkpoint or escape as unhandled rejection',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'awiw-studio-observer-'));const library=await createStudioDraftLibrary({dataDir:dir,galleryProvider:()=>null,onActivity:()=>Promise.reject(Error('observer offline'))});
 t.after(async()=>{library.close();const scope=relative(tmpdir(),dir);assert.ok(scope&&!scope.startsWith('..'));await rm(dir,{recursive:true,force:true});});
 const draft=await library.create({kind:'article'});draft.state='partial';library.save(draft);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(library.load(draft.id).state,'partial');
});
