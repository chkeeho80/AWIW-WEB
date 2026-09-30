import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createCivitaiSourceSync} from '../backend/civitai-source-sync.mjs';

test('legacy queue migration rechecks ambiguous old hash messages once without treating them as no-match or enabling disabled folders',async t=>{
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE source_sync_items(asset_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,revision TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued',outcome TEXT NOT NULL DEFAULT '',cached INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',preview_error TEXT NOT NULL DEFAULT '',retry_at INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL);`);
  const errors=[['exact','The returned files do not identify one exact match for this hash.',''],['preview','The preview could not be downloaded.','The preview could not be downloaded.'],['unknown','A previous connection failed.','']];
  for(const [id,error,preview]of errors)db.prepare("INSERT INTO source_sync_items(asset_id,source_id,revision,state,error,preview_error,updated_at) VALUES(?,'folder','old','error',?,?,'2026-01-01T00:00:00Z')").run(id,error,preview);
  let queries=0;const library={listSources:()=>[{id:'folder',name:'A user folder',status:'ready',civitaiAutoSync:false}],getModel:id=>({id,file:id+'.safetensors'})};
  const sync=createCivitaiSourceSync({db,library,syncOne:()=>{queries++;throw Error('A read must not start remote synchronization.');}});
  t.after(async()=>{await sync.close();db.close();});
  assert.ok(db.prepare('PRAGMA table_info(source_sync_items)').all().some(column=>column.name==='failure_phase'));
  const result=sync.failures();assert.equal(result.total,2);assert.deepEqual(Object.fromEntries(result.items.map(item=>[item.assetId,item.phase])),{preview:'thumbnail',unknown:'sync'});
  assert.deepEqual(result.items.map(item=>item.error),errors.slice(1).map(row=>row[1]));
  const recheck=db.prepare("SELECT * FROM source_sync_items WHERE asset_id='exact'").get();
  assert.equal(recheck.state,'queued');assert.equal(recheck.reason_code,'legacy-hash-recheck');assert.equal(recheck.outcome,'');assert.equal(recheck.error,'');
  await sync.waitForIdle();assert.equal(queries,0);assert.equal(db.prepare("SELECT COUNT(*) AS n FROM source_sync_items WHERE state='error'").get().n,2);
});
