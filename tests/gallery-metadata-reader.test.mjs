import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,open,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {deflateSync} from 'node:zlib';
import {createImageMetadataReader} from '../backend/gallery-metadata-reader.mjs';

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'awiw-worker-')),file=join(dir,'sample.png');
  const head=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,2,0,0,0,3,8,2,0,0,0,0,0,0,0]);
  const value=Buffer.concat([Buffer.from('parameters\0\0'),deflateSync(Buffer.from('soft light, coast\nSteps: 20, Seed: 42'))]),chunk=Buffer.alloc(8);chunk.writeUInt32BE(value.length);chunk.write('zTXt',4);
  const data=Buffer.concat([head,chunk,value,Buffer.alloc(4),Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])]);await writeFile(file,data);
  const handle=await open(file,'r'),reader=createImageMetadataReader({maxPending:5});
  t.after(async()=>{await reader.close();await handle.close();assert.ok(resolve(dir).startsWith(resolve(tmpdir())+sep));await rm(dir,{recursive:true,force:true});});
  return{handle,reader,size:data.length};
}
test('Metadata is parsed by the worker from the authorized descriptor without taking handle ownership',async t=>{
  const f=await fixture(t),result=await f.reader.read(f.handle,f.size,{filename:'sample.png'});
  assert.equal(result.positive,'soft light, coast');assert.equal(result.parameters.find(p=>p.label==='Seed').value,'42');assert.equal(result.width,2);
  assert.equal((await f.handle.stat()).size,f.size);
});
test('Visible metadata requests overtake pending background work; overload and shutdown settle every request',async t=>{
  const f=await fixture(t),order=[];
  const task=(name,priority)=>f.reader.read(f.handle,f.size,{}, {priority}).then(()=>order.push(name));
  await Promise.all([task('active','background'),task('background','background'),task('visible','foreground')]);
  assert.deepEqual(order,['active','visible','background']);
  const pending=Array.from({length:5},()=>f.reader.read(f.handle,f.size));
  const settled=Promise.allSettled(pending);
  await assert.rejects(f.reader.read(f.handle,f.size),e=>e.statusCode===429);
  await f.reader.close();assert.equal((await settled).length,5);
  assert.equal((await f.handle.stat()).size,f.size);
  await assert.rejects(f.reader.read(f.handle,f.size),/closed/);
});
