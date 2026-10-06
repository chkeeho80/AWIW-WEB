import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLibrary } from '../backend/library.mjs';

test('source modification ranges use indexed file dates for the selected asset scope', async t => {
  const root=await mkdtemp(path.join(tmpdir(),'awiw-source-modified-'));
  const library=await createLibrary({dataDir:root}),db=new DatabaseSync(path.join(root,'library.sqlite3'));
  t.after(async()=>{db.close();await library.close();assert.equal(path.dirname(root),tmpdir());assert.ok(path.basename(root).startsWith('awiw-source-modified-'));await rm(root,{recursive:true,force:true});});
  const source=db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status,last_scan_at) VALUES(?,?,?,?,?,'ready','2099-12-31T00:00:00.000Z')");
  for(const id of ['mixed','empty']){const folder=path.join(root,id);source.run(id,folder,folder.toLowerCase(),id,'fixture');}
  const file=db.prepare(`INSERT INTO models(id,source_id,relative_path,relative_key,name,file,folder,extension,size_bytes,modified_at,signature,group_id,kind,base,format,seen_token,component_kind) VALUES(?,'mixed',?,?,?,?,'','.safetensors',256,?,'fixture','other','Other','Unknown','safetensors','fixture',?)`);
  for(const [id,date,kind] of [['old-model','2025-01-01T00:00:00.000Z',''],['new-model','2026-01-01T00:00:00.000Z',''],['older-component','2024-01-01T00:00:00.000Z','vae'],['newer-component','2027-01-01T00:00:00.000Z','model-patch']])file.run(id,id+'.safetensors',id+'.safetensors',id,id+'.safetensors',date,kind);
  const range=scope=>{const row=library.listSources({scope}).find(item=>item.id==='mixed');return{count:row.modelCount,latest:row.latestModified,oldest:row.oldestModified};};
  assert.deepEqual(range('all'),{count:4,latest:'2027-01-01T00:00:00.000Z',oldest:'2024-01-01T00:00:00.000Z'});
  assert.deepEqual(range('models'),{count:2,latest:'2026-01-01T00:00:00.000Z',oldest:'2025-01-01T00:00:00.000Z'});
  assert.deepEqual(range('components'),{count:2,latest:'2027-01-01T00:00:00.000Z',oldest:'2024-01-01T00:00:00.000Z'});
  const empty=library.listSources({scope:'models'}).find(item=>item.id==='empty');
  assert.equal(empty.latestModified,null);assert.equal(empty.oldestModified,null);
  assert.equal(library.listSources({scope:'components'}).some(item=>item.id==='empty'),false);
});
