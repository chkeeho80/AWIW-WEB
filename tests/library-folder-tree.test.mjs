import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLibrary } from '../backend/library.mjs';

async function fixture(t){
  const root=await mkdtemp(path.join(tmpdir(),'awiw-model-folders-'));
  const library=await createLibrary({dataDir:root}),db=new DatabaseSync(path.join(root,'library.sqlite3'));
  t.after(async()=>{db.close();await library.close();assert.equal(path.dirname(root),tmpdir());assert.ok(path.basename(root).startsWith('awiw-model-folders-'));await rm(root,{recursive:true,force:true});});
  const source=db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status,last_scan_at) VALUES(?,?,?,?,?,'ready','2099-12-31')");
  for(const id of ['one','two']){const folder=path.join(root,id);source.run(id,folder,folder.toLowerCase(),id,'fixture');}
  const insert=db.prepare(`INSERT INTO models(id,source_id,relative_path,relative_key,name,file,folder,extension,size_bytes,modified_at,signature,group_id,kind,base,format,seen_token,component_kind) VALUES(?,?,?,?,?,?,?,'.safetensors',256,?,'fixture','loras','LoRA','Unknown','safetensors','fixture',?)`);
  const add=(id,folder,{sourceId='one',modified='2026-01-01T00:00:00.000Z',kind=''}={})=>{const file=id+'.safetensors',relative=path.join(folder,file);insert.run(id,sourceId,relative,relative.toLowerCase(),id,file,folder,modified,kind);};
  add('root','');add('parent','Portrait',{modified:'2024-01-01T00:00:00.000Z'});add('child',path.join('Portrait','Child'),{modified:'2026-10-01T00:00:00.000Z'});
  add('prefix-sibling','Portrait-extra');add('other-source',path.join('Portrait','Child'),{sourceId:'two'});
  add('component',path.join('Portrait','Child'),{kind:'adapter',modified:'2030-01-01T00:00:00.000Z'});
  for(const [id,folder]of [['literal','Style_%!'],['wildcard-decoy','StyleXY'],['all-folder','all'],['unicode',path.join('🎨 Portrait','Child')]])add(id,folder);
  const list=query=>library.listModels({scope:'models',sort:'name',...query}),ids=query=>list(query).items.map(item=>item.id);
  return{library,db,add,list,ids};
}

test('model folder navigation retains all scoped direct-folder facets while results drill into a source subtree',async t=>{
  const f=await fixture(t),all=f.list(),before=f.db.prepare('SELECT total_changes() AS n').get().n;
  assert.deepEqual(f.ids({sourceId:'one',folder:'Portrait'}),['child','parent']);
  const selected=f.list({sourceId:'one',folder:'Portrait',q:'child',limit:1,offset:0});
  assert.equal(selected.total,1);assert.equal(selected.facets.total,1);
  assert.deepEqual(selected.facets.folders,all.facets.folders,'Searching, selecting and paging must not prune the navigation tree.');
  assert.deepEqual(f.list({group:'other',status:'missing',metadata:'synced',q:'no match',limit:1,offset:1}).facets.folders,all.facets.folders);
  const child=all.facets.folders.find(row=>row.sourceId==='one'&&row.folder===path.join('Portrait','Child'));
  assert.deepEqual(child,{sourceId:'one',folder:path.join('Portrait','Child'),count:1,latestModified:'2026-10-01T00:00:00.000Z',oldestModified:'2026-10-01T00:00:00.000Z'});
  assert.equal(f.db.prepare('SELECT total_changes() AS n').get().n,before,'Read projection must not alter assets.');
});

test('model folder matching preserves literal names, path boundaries and same-named roots on other sources',async t=>{
  const f=await fixture(t);
  assert.deepEqual(f.ids({sourceId:'one',folder:'Style_%!'}),['literal']);
  assert.deepEqual(f.ids({sourceId:'one',folder:'all'}),['all-folder']);
  assert.deepEqual(f.ids({sourceId:'one',folder:'🎨 Portrait'}),['unicode']);
  assert.deepEqual(f.ids({sourceId:'two',folder:'Portrait'}),['other-source']);
  assert.deepEqual(f.ids({sourceId:'one',folder:'Portrait'}),['child','parent']);
  assert.equal(f.list({sourceId:'one',folder:''}).total,8);
  assert.deepEqual(f.list({folder:''}),f.list());
  if(process.platform==='win32')assert.deepEqual(f.ids({sourceId:'one',folder:'portrait/child'}),['child']);
  for(const folder of [null,[],42,'../outside',path.resolve('absolute-models'),'Portrait'+path.sep+'..'+path.sep+'Child','a\0b'])assert.throws(()=>f.list({folder}),issue=>issue.statusCode===400);
});

test('model folder facets isolate components and update after indexed file moves without a navigation cache',async t=>{
  const f=await fixture(t),before=f.list().facets.folders;
  const components=f.library.listModels({scope:'components'});
  assert.equal(components.total,1);assert.equal(components.facets.folders.length,1);assert.equal(components.facets.folders[0].latestModified,'2030-01-01T00:00:00.000Z');
  f.db.prepare('UPDATE models SET folder=?,relative_path=?,relative_key=? WHERE id=?').run('Moved','Moved'+path.sep+'child.safetensors','moved'+path.sep+'child.safetensors','child');
  assert.deepEqual(f.ids({sourceId:'one',folder:'Portrait'}),['parent']);assert.deepEqual(f.ids({sourceId:'one',folder:'Moved'}),['child']);
  const after=f.list().facets.folders;assert.notDeepEqual(after,before);
  assert.equal(after.some(row=>row.sourceId==='one'&&row.folder===path.join('Portrait','Child')),false);
  assert.equal(after.find(row=>row.folder==='Moved').count,1);
});
