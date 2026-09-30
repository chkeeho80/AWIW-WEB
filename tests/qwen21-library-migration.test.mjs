import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createLibrary } from '../backend/library.mjs';

test('Qwen Image 2.1 migration reclassifies cached evidence without opening assets or losing identity', async t => {
  const root = await fs.mkdtemp(path.join(tmpdir(),'awiw-qwen21-migration-'));
  let library = await createLibrary({dataDir:root});
  t.after(async()=>{
    await library.close();
    const relative=path.relative(path.resolve(tmpdir()),path.resolve(root));
    assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(root).startsWith('awiw-qwen21-migration-'));
    await fs.rm(root,{recursive:true,force:true});
  });
  await library.close();
  const db = new DatabaseSync(path.join(root,'library.sqlite3'));
  // This root and all model files deliberately do not exist: migration is cache only.
  db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status) VALUES(?,?,?,?,?,'ready')").run('source',path.join(root,'absent-loras'),path.join(root,'absent-loras'),'LoRAs','old-root');
  const rows = [
    ['upgrade-qwen','QWEN','new.safetensors','Qwen Image 2.1',{}],
    ['upgrade-other','OTHER','unknown.safetensors','Qwen Image 2.1',{}],
    ['folder-priority','QWEN',path.join('QWEN','old.safetensors'),'Qwen Image 2.1',{familySource:'folder'}],
    ['original-qwen','QWEN','legacy.safetensors','Qwen Image',{}],
    ['manual-family','QWEN','manual.safetensors','Qwen Image 2.1',{familySource:'manual'}],
    ['user-family','OTHER','custom.safetensors','Qwen Image 2.1',{familySource:'user'}],
  ];
  for(const [id,family,file,base,details] of rows){
    db.prepare(`INSERT INTO models(id,source_id,relative_path,relative_key,name,file,folder,extension,size_bytes,modified_at,signature,group_id,kind,base,format,seen_token,family,metadata_details,metadata,hash,hash_status,hash_profile_version)
      VALUES(?,'source',?,?,?,?,?,'safetensors',2,'2026-01-01','old-file','loras','LoRA',?,'safetensors','legacy',?,?,?,?,'ready',1)`)
      .run(id,file,file,id,path.basename(file),path.dirname(file),base,family,JSON.stringify({metadataSummary:{baseModel:base},notes:'keep notes',...details}),JSON.stringify({base_model:base,annotation:'original'}),'a'.repeat(64));
  }
  db.prepare('DELETE FROM library_migrations WHERE name=?').run('qwen-image-21-family-v1');
  db.close();
  library=await createLibrary({dataDir:root});
  for(const id of ['upgrade-qwen','upgrade-other']){
    const model=library.getModel(id);
    assert.equal(model.family,'QWEN21');assert.equal(model.familySource,'metadata');
    assert.equal(model.hash,'a'.repeat(64));assert.equal(model.notes,'keep notes');
    assert.equal(model.metadata.annotation,'original');assert.equal(model.sourceId,'source');
  }
  for(const [id,family] of rows.slice(2))assert.equal(library.getModel(id).family,family);
  await library.close();
  const after=new DatabaseSync(path.join(root,'library.sqlite3'));
  assert.equal(after.prepare('SELECT count(*) AS n FROM library_migrations WHERE name=?').get('qwen-image-21-family-v1').n,1);
  const migrated=after.prepare('SELECT id,family,metadata_details FROM models ORDER BY id').all();
  after.close();
  library=await createLibrary({dataDir:root});
  await library.close();
  const repeated=new DatabaseSync(path.join(root,'library.sqlite3'));
  assert.deepEqual(repeated.prepare('SELECT id,family,metadata_details FROM models ORDER BY id').all(),migrated);
  repeated.close();
});
