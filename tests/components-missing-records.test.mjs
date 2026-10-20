import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server.mjs';
import {listenForFetch} from './helpers/fetch-safe-listener.mjs';

test('an externally moved Component is removable through the shared record endpoint without modifying the unregistered backup',async t=>{
  const temporary=await fs.realpath(tmpdir()),root=await fs.realpath(await fs.mkdtemp(path.join(temporary,'awiw-cmr-'))),folder=path.join(root,'registered','vae'),backupFolder=path.join(root,'unregistered backup');
  await fs.mkdir(folder,{recursive:true});await fs.mkdir(backupFolder);
  const original=path.join(folder,'moved.pt'),backup=path.join(backupFolder,'moved.pt'),kept=path.join(folder,'kept.pt');
  const contents=Buffer.alloc(256,7);await fs.writeFile(original,contents);await fs.writeFile(kept,'another component');
  let app;t.after(async()=>{await app?.close();const relative=path.relative(temporary,root);assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('awiw-cmr-'));await fs.rm(root,{recursive:true,force:true});});
  app=await createApp({dataDir:path.join(root,'data'),civitaiOptions:{fetchImpl:()=>{throw new Error('External requests are not used in this fixture.');}}});
  app.library.canStartBackgroundHash=()=>false;
  await listenForFetch(app.server);const base='http://127.0.0.1:'+app.server.address().port;
  const request=async(route,{method='GET'}={})=>{const response=await fetch(base+route,{method,headers:{'X-AWIW-Request':'1','Content-Type':'application/json'},...(method==='GET'?{}:{body:'{}'})});return{status:response.status,body:await response.json()};};
  const source=await app.library.addSource(folder);await app.modelActions.handle({method:'PUT',path:'/api/model-actions/watch',body:{sourceId:source.id,enabled:false}});
  const scan=async()=>{await app.library.scanSource(source.id);assert.equal((await app.library.waitForScan(source.id)).status,'ready');};
  await scan();let listing=(await request('/api/components')).body;assert.equal(listing.total,2);const item=listing.items.find(item=>item.file==='moved.pt');assert.equal(item.componentKind,'vae');
  await fs.rename(original,backup);await scan();listing=(await request('/api/components')).body;assert.equal(listing.items.find(value=>value.id===item.id).availability,'missing');assert.equal(app.library.listSources().some(source=>source.path===backupFolder),false);
  const before=await fs.stat(backup,{bigint:true}),result=await request('/api/models/'+encodeURIComponent(item.id)+'/record',{method:'DELETE'});assert.equal(result.status,200);assert.deepEqual(result.body,{removed:true,id:item.id});
  assert.equal((await request('/api/components')).body.total,1);assert.equal((await request('/api/models/'+item.id)).status,404);assert.deepEqual(await fs.readFile(backup),contents);const after=await fs.stat(backup,{bigint:true});assert.equal(after.ino,before.ino);assert.equal(after.mtimeNs,before.mtimeNs);assert.equal(await fs.readFile(kept,'utf8'),'another component');
});
