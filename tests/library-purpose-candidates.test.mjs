import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLibrary } from '../backend/library.mjs';

test('bounded purpose lookup returns cached summary evidence and signature without loading raw metadata',async t=>{
  const temporary=await fs.realpath(tmpdir()),root=await fs.mkdtemp(path.join(temporary,'awiw-library-purpose-'));
  const library=await createLibrary({dataDir:root}),db=new DatabaseSync(path.join(root,'library.sqlite3'));
  t.after(async()=>{db.close();await library.close();const relative=path.relative(temporary,root);assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(root).startsWith('awiw-library-purpose-'));await fs.rm(root,{recursive:true,force:true});});
  const source=path.join(root,'models');db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status) VALUES('fixture',?,?, 'fixture','fixture','ready')").run(source,source.toLowerCase());
  const insert=db.prepare(`INSERT INTO models(id,source_id,relative_path,relative_key,name,file,folder,extension,size_bytes,modified_at,signature,group_id,kind,base,format,seen_token,family,metadata_details,metadata,hash,hash_status)
    VALUES(?,'fixture',?,?,?,?,'nested','.safetensors',256,'2026-01-01','saved-signature','diffusion','Diffusion','Unknown','safetensors','fixture','ANI',?,'{"raw":"large private tensor metadata"}',?,'ready')`);
  for(const id of ['custom','unrelated'])insert.run(id,'nested/'+id+'.safetensors','nested/'+id+'.safetensors',id,id+'.safetensors',JSON.stringify({familySource:'tensor',familyEvidence:'architecture-key',metadataSummary:{title:id}}),'a'.repeat(64));
  const [item]=library.findModelPurposeCandidates({names:['nested\\CUSTOM.safetensors']});
  assert.ok(item);assert.equal(item.id,'custom');assert.equal(item.path,path.join(source,'nested','custom.safetensors'));assert.equal(item.signature,'saved-signature');assert.equal(item.sha256,'a'.repeat(64));assert.equal(item.family,'ANI');assert.equal(item.familySource,'tensor');assert.equal(item.summary,true);assert.equal(item.metadata,undefined);assert.equal(JSON.stringify(item).includes('large private tensor metadata'),false);
  assert.deepEqual(library.findModelPurposeCandidates({names:[]}),[]);
  assert.throws(()=>library.findModelPurposeCandidates({names:Array(2049).fill('x')}),{statusCode:400});
  const plan=db.prepare('EXPLAIN QUERY PLAN SELECT id FROM models WHERE file COLLATE NOCASE IN (?)').all('custom.safetensors');assert.ok(plan.some(row=>row.detail.includes('models_file_name')));
  db.prepare("UPDATE models SET availability='missing' WHERE id='custom'").run();assert.deepEqual(library.findModelPurposeCandidates({names:['custom.safetensors']}),[]);
});
