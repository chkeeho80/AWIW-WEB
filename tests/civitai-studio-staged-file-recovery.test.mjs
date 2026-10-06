import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const exec = promisify(execFile), cwd = fileURLToPath(new URL('../', import.meta.url));
// FileHandle faults run in an isolated Node process. Other tests and real
// product services never share this deliberately failing fs.open wrapper.
const script = String.raw`
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStudioDraftLibrary } from './backend/civitai-studio-library.mjs';
const scenario=process.argv[1],dataDir=await fs.mkdtemp(path.join(tmpdir(),'awiw-studio-staged-file-'));
const library=await createStudioDraftLibrary({dataDir,galleryProvider:()=>null});
const originalOpen=fs.open;
try{
 const source=await library.create({kind:'article',title:'Preserve source',content:'Existing body'});
 const bytes=Buffer.from('original staged text');
 if(scenario==='duplicate'){
  let draft=library.load(source.id);
  await library.addAttachment(draft,{revision:draft.revision,name:'one.txt',base64:bytes.toString('base64')});
  draft=library.load(source.id);
  await library.addAttachment(draft,{revision:draft.revision,name:'two.txt',base64:bytes.toString('base64')});
 }
 const beforeDrafts=library.db.prepare('SELECT * FROM drafts ORDER BY id').all();
 const beforeAssets=library.db.prepare('SELECT * FROM assets ORDER BY id').all();
 const beforeFiles=(await fs.readdir(library.mediaDir)).sort();
 let created=0,foreignPath;
 fs.open=async function(filename,flags,...args){
  if(flags!=='wx'||path.dirname(String(filename))!==library.mediaDir)return originalOpen.call(this,filename,flags,...args);
  if(scenario==='collision'){
   const concurrent=await originalOpen.call(this,filename,flags,...args);
   await concurrent.writeFile('belongs to another creator');await concurrent.close();foreignPath=filename;
   throw Object.assign(new Error('exclusive create collision'),{code:'EEXIST'});
  }
  const handle=await originalOpen.call(this,filename,flags,...args);created++;
  if(scenario==='partial'||created===2){
   const write=handle.writeFile.bind(handle);
   handle.writeFile=async value=>{await write(Buffer.from(value).subarray(0,4));throw Object.assign(new Error('simulated partial disk write'),{code:'ENOSPC'});};
  }
  return handle;
 };
 if(scenario==='duplicate')await assert.rejects(library.duplicate(library.load(source.id),{readAttachment:async()=>bytes}),error=>error.code==='ENOSPC');
 else await assert.rejects(library.addAttachment(library.load(source.id),{revision:source.revision,name:'new.txt',base64:bytes.toString('base64')}),error=>error.code===(scenario==='collision'?'EEXIST':'ENOSPC'));
 fs.open=originalOpen;
 assert.deepEqual(library.db.prepare('SELECT * FROM drafts ORDER BY id').all(),beforeDrafts);
 assert.deepEqual(library.db.prepare('SELECT * FROM assets ORDER BY id').all(),beforeAssets);
 const afterFiles=(await fs.readdir(library.mediaDir)).sort();
 if(scenario==='collision'){
  assert.equal(afterFiles.length,beforeFiles.length+1);
  assert.equal(await fs.readFile(foreignPath,'utf8'),'belongs to another creator');
 }else assert.deepEqual(afterFiles,beforeFiles);
 for(const file of beforeFiles)assert.deepEqual(await fs.readFile(path.join(library.mediaDir,file)),bytes);
 if(scenario==='duplicate')assert.equal(created,2,'Exercise cleanup of both a completed copy and a partial copy.');
 console.log(JSON.stringify({scenario,preserved:true}));
}finally{
 fs.open=originalOpen;library.close();
 assert.equal(path.dirname(dataDir),tmpdir());assert.ok(path.basename(dataDir).startsWith('awiw-studio-staged-file-'));
 await fs.rm(dataDir,{recursive:true,force:true});
}
`;

for (const [scenario, description] of [
  ['partial', 'attachment partial disk write removes its own file without changing draft or assets'],
  ['duplicate', 'duplicate partial disk write removes all new copies and retains source attachments'],
  ['collision', 'exclusive attachment create failure never removes a file it did not create']
]) test(description, async () => {
  const { stdout } = await exec(process.execPath, ['--input-type=module', '-e', script, scenario], { cwd, timeout: 10_000, maxBuffer: 1_048_576 });
  assert.deepEqual(JSON.parse(stdout.trim()), { scenario, preserved: true });
});
