import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {createComfyTerminal} from '../backend/comfy-terminal.mjs';
import {createAtomicStateStore} from '../backend/atomic-state-store.mjs';

const stamp = '2026-10-02T00:00:00.000Z';
const status = code => error => error.statusCode === code;
const deferred = () => {let resolve; const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
async function fixture(t,{sessions = Array.from({length:4},(_,i)=>({id:`record-${i}`,environmentId:'env-one',title:`Console ${i}`,status:'ended',
  createdAt:stamp,endedAt:stamp,output:`retained ${i} 🌿\n`,history:[`echo ${i}`],sequence:i})),savedCommands = [{id:'command-one',environmentId:'env-one',name:'Report',command:'echo saved'},{id:'command-other',environmentId:'env-two',name:'Other',command:'echo other'}]} = {}) {
  const base=await mkdtemp(join(tmpdir(),'awiw-terminal-mcp-')),dir=join(base,'data');await mkdir(dir);
  await writeFile(join(dir,'terminal.json'),JSON.stringify({sessions,savedCommands}));
  const environments=new Map([['env-one',{id:'env-one',name:'One',root:join(base,'ComfyUI'),python:join(base,'python.exe'),url:'http://127.0.0.1:8188/',token:'current-private-token'}],
    ['env-two',{id:'env-two',name:'Two',root:join(base,'Other'),url:'http://127.0.0.1:8288/'}]]);
  const controls={saveGate:null,saveFailure:null,onSave:null,getEnvGate:null,spawned:0,raw:null};
  const service=await createComfyTerminal({dir,getEnv:async id=>{
    if(controls.getEnvGate)await controls.getEnvGate.promise;
    const environment=environments.get(id);if(!environment)throw Object.assign(new Error('Private unknown path C:\\secret\\root'),{statusCode:404});return environment;
  },spawnShell:async()=>{controls.spawned++;throw new Error('MCP records must not create a shell');},createStateStore:options=>{
    controls.raw=options.initialState;const store=createAtomicStateStore(options);
    return{flush:store.flush,save:async value=>{
      const snapshot=structuredClone(value);if(controls.onSave)await controls.onSave(snapshot);
      if(controls.saveGate)await controls.saveGate.promise;
      if(controls.saveFailure){const error=controls.saveFailure;controls.saveFailure=null;throw error;}
      await store.save(snapshot);
    }};
  }});
  t.after(async()=>{controls.saveGate=null;controls.getEnvGate=null;controls.onSave=null;await service.close();assert.equal(controls.spawned,0);
    assert.ok(resolve(base).startsWith(resolve(tmpdir())+sep));await rm(base,{recursive:true,force:true});});
  const route=(suffix,environmentId='env-one')=>`/api/comfy/environments/${environmentId}/terminal/mcp/${suffix}`;
  const call=async(suffix,{method='GET',body={},query,environmentId='env-one',signal}={})=>(await service.handle({method,path:route(suffix,environmentId),body,query,signal})).data;
  return{service,controls,environments,call,route,readStored:async()=>JSON.parse(await readFile(join(dir,'terminal.json'),'utf8'))};
}

test('bounded session and command metadata are environment-owned and never include transcripts or shell paths',async t=>{
  const f=await fixture(t);const rows=await f.call('sessions',{query:{limit:2}});
  assert.equal(rows.total,4);assert.equal(rows.sessions.length,2);assert.equal(rows.hasMore,true);assert.match(rows.revision,/^[a-f0-9]{64}$/);
  const next=await f.call('sessions',{query:{offset:2,limit:2,revision:rows.revision}});assert.equal(next.hasMore,false);
  assert.equal(next.sessions[0].sessionId,'record-2');assert.equal(next.sessions[0].canRemove,true);assert.equal(next.sessions[0].canRestore,false);
  assert.doesNotMatch(JSON.stringify(rows),/retained [0-9]|echo [0-9]|python\.exe|ComfyUI|current-private-token/);
  assert.equal((await f.call('sessions',{environmentId:'env-two'})).total,0);
  await assert.rejects(f.call('sessions/record-0',{environmentId:'env-two'}),status(404));
  const commands=await f.call('saved-commands');assert.equal(commands.total,1);assert.equal('command' in commands.commands[0],false);
  assert.equal((await f.call('saved-commands/command-one')).command,'echo saved');
  assert.equal(Object.keys(f.service.operations).length,10);assert.equal(Object.keys(f.service.mcpOperations).length,9);
});

test('whole retained transcripts and history are scrubbed before paging, with explicit paths allowed only in content',async t=>{
  const f=await fixture(t);const record=f.controls.raw.sessions[0];
  record.title='--token hidden-label C:\\private\\node-folder';
  record.output='prefix --token "never-leak-this-secret"\nBearer another-private-token\necho current-private-token\nC:\\private\\data\n🌿 end';
  record.history=['echo safe','curl --token "history-secret"','echo current-private-token','cd C:\\private\\data'];
  const whole=await f.call('sessions/record-0/output',{query:{limit:16000}});assert.equal(whole.complete,true);
  assert.doesNotMatch(whole.text,/never-leak|another-private|current-private/);assert.match(whole.text,/C:\\private\\data/);
  let text='',offset=0;
  do {const page=await f.call('sessions/record-0/output',{query:{offset,limit:7,...(offset?{revision:whole.revision}:{})}});text+=page.text;offset=page.nextOffset;
    if(!page.hasMore)break;
  }while(offset<whole.totalLength);
  assert.equal(text,whole.text);
  const history=await f.call('sessions/record-0/history',{query:{limit:2}});
  const rest=await f.call('sessions/record-0/history',{query:{offset:2,limit:2,revision:history.revision}});
  assert.doesNotMatch(JSON.stringify([history,rest]),/history-secret|current-private-token/);assert.equal(rest.entries[1].index,3);
  const metadata=await f.call('sessions/record-0');assert.doesNotMatch(metadata.title,/hidden-label|private|node-folder/);assert.match(metadata.title,/\[path\]/);
});

test('UTF-16 output pages preserve complete characters and report retained loss separately from completion',async t=>{
  const f=await fixture(t);const record=f.controls.raw.sessions[0];record.output='A🌿B';record.outputTruncated=true;record.status='running';
  const first=await f.call('sessions/record-0/output',{query:{limit:2}});assert.equal(first.text,'A');assert.equal(first.nextOffset,1);
  assert.equal(first.retainedTruncated,true);assert.equal(first.complete,false);
  const second=await f.call('sessions/record-0/output',{query:{offset:1,limit:2,revision:first.revision}});assert.equal(second.text,'🌿');assert.equal(second.nextOffset,3);
  await assert.rejects(f.call('sessions/record-0/output',{query:{offset:2,limit:2,revision:first.revision}}),status(400));
  await assert.rejects(f.call('sessions/record-0/output',{query:{offset:1,limit:1,revision:first.revision}}),status(400));
  record.output='\udc00retained';const normalized=await f.call('sessions/record-0/output');assert.equal(normalized.text,'retained');assert.equal(normalized.retainedTruncated,true);
});

test('raw record, text overwrite, truncation and credential changes invalidate continuation snapshots',async t=>{
  const f=await fixture(t);const listing=await f.call('sessions',{query:{limit:1}}),output=await f.call('sessions/record-0/output',{query:{limit:1}});
  f.controls.raw.sessions[0].output='different';
  await assert.rejects(f.call('sessions',{query:{offset:1,limit:1,revision:listing.revision}}),status(409));
  await assert.rejects(f.call('sessions/record-0/output',{query:{offset:1,revision:output.revision}}),status(409));
  const fresh=await f.call('sessions/record-0');f.controls.raw.sessions[0].outputTruncated=true;
  await assert.rejects(f.call('sessions/record-0/history',{query:{revision:fresh.revision}}),status(409));
  const current=await f.call('sessions/record-0');f.environments.get('env-one').token='rotated-private-token';
  await assert.rejects(f.call('sessions/record-0/output',{query:{revision:current.revision}}),status(409));
});

test('HTTP and direct operations reject unsupported fields, malformed IDs and revisions without evaluating getters',async t=>{
  const f=await fixture(t);for(const id of ['env-one%00','env-one%2Fsecret','env-one%0A','%']) await assert.rejects(f.call('sessions',{environmentId:id}),status(400));
  for(const query of [{offset:1},{limit:0},{limit:101},{offset:100001},{root:'private'},new URLSearchParams('limit=1&limit=2'),{revision:'a'.repeat(64)+'\n'}])
    await assert.rejects(f.call('sessions',{query}),status(400));
  for(const body of [null,[],{expectedRevision:'a'.repeat(64)+'\n'},{expectedRevision:'a'.repeat(64),command:'echo run'}])
    await assert.rejects(f.call('sessions/record-0/remove',{method:'POST',body}),status(400));
  await assert.rejects(f.call('sessions',{body:{action:'command'}}),status(400));
  await assert.rejects(f.call('sessions/record-0/output',{method:'POST'}),status(405));
  await assert.rejects(f.call('saved-commands/command-one/restore',{method:'POST'}),status(405));
  let invoked=0;const body={};Object.defineProperty(body,'offset',{enumerable:true,get(){invoked++;return 0;}});
  await assert.rejects(f.service.mcpOperations.listSessions('env-one',body),status(400));assert.equal(invoked,0);
  await assert.rejects(f.service.mcpOperations.getSession('env-one',{sessionId:'record-0\n'}),status(400));
});

test('CAS record removal and restoration persist tombstones without changing transcript history or running commands',async t=>{
  const f=await fixture(t);const original=await f.call('sessions/record-0'),before=await f.readStored();
  const removed=await f.call('sessions/record-0/remove',{method:'POST',body:{expectedRevision:original.revision}});
  assert.equal(removed.removed,true);assert.equal(removed.canRestore,true);assert.equal((await f.call('sessions')).total,3);
  assert.equal((await f.call('sessions',{query:{includeRemoved:true}})).total,4);
  assert.equal((await f.call('sessions/record-0/output')).text,before.sessions[0].output);
  await assert.rejects(f.call('sessions/record-0/restore',{method:'POST',body:{expectedRevision:original.revision}}),status(409));
  const restored=await f.call('sessions/record-0/restore',{method:'POST',body:{expectedRevision:removed.revision}});assert.equal(restored.removed,false);
  const after=await f.readStored();assert.equal(after.sessions[0].output,before.sessions[0].output);assert.deepEqual(after.sessions[0].history,before.sessions[0].history);
  const command=await f.call('saved-commands/command-one');const receipt=await f.call('saved-commands/command-one/remove',{method:'POST',body:{expectedRevision:command.revision}});
  assert.equal(receipt.removed,true);assert.equal((await f.call('saved-commands')).total,0);
  assert.equal((await f.call('saved-commands',{environmentId:'env-two'})).total,1);
});

test('active sessions cannot be removed even when a caller supplies a current revision',async t=>{
  const f=await fixture(t);f.controls.raw.sessions[0].status='running';const current=await f.call('sessions/record-0');
  assert.equal(current.canRemove,false);await assert.rejects(f.call('sessions/record-0/remove',{method:'POST',body:{expectedRevision:current.revision}}),status(409));
  assert.equal((await f.call('sessions/record-0')).removed,false);
});

test('queued CAS changes reserve the environment, recheck at commit and cannot expose failed transient edits',async t=>{
  const f=await fixture(t);const current=await f.call('sessions/record-0'),entered=deferred(),gate=deferred();let once=true;
  f.controls.saveGate=gate;f.controls.onSave=()=>{if(once){once=false;entered.resolve();}};
  f.controls.saveFailure=new Error('C:\\private\\save-token');
  const removal=f.call('sessions/record-0/remove',{method:'POST',body:{expectedRevision:current.revision}});await entered.promise;
  assert.equal(f.service.isBusy('env-one'),true);assert.equal(f.service.isActive('env-one'),true);
  let readFinished=false;const pendingRead=f.call('sessions/record-0').then(value=>{readFinished=true;return value;});await Promise.resolve();assert.equal(readFinished,false);
  gate.resolve();await assert.rejects(removal,error=>error.statusCode===500&&!/private|save-token/.test(error.message));
  assert.equal((await pendingRead).removed,false);assert.equal((await f.readStored()).sessions[0].removedAt,undefined);assert.equal(f.service.isBusy('env-one'),false);
  f.controls.saveGate=null;f.controls.onSave=null;
});

test('a private registration change during persistence rolls back only the changed record and preserves concurrent output',async t=>{
  const f=await fixture(t);const current=await f.call('sessions/record-0');let once=true;
  f.controls.onSave=()=>{if(once){once=false;f.environments.get('env-one').token='changed-during-save';f.controls.raw.sessions[1].output+='new concurrent output';}};
  await assert.rejects(f.call('sessions/record-0/remove',{method:'POST',body:{expectedRevision:current.revision}}),status(409));
  const state=await f.readStored();assert.equal(state.sessions[0].removedAt,undefined);assert.match(state.sessions[1].output,/new concurrent output/);
  assert.equal(f.service.isBusy('env-one'),false);f.controls.onSave=null;
});

test('competing record removals recheck their expected revision at queue head',async t=>{
  const f=await fixture(t);const current=await f.call('sessions/record-0');
  const outcomes=await Promise.allSettled([f.call('sessions/record-0/remove',{method:'POST',body:{expectedRevision:current.revision}}),
    f.call('sessions/record-0/remove',{method:'POST',body:{expectedRevision:current.revision}})]);
  assert.equal(outcomes.filter(value=>value.status==='fulfilled').length,1);assert.equal(outcomes.find(value=>value.status==='rejected').reason.statusCode,409);
  assert.equal(f.service.isBusy('env-one'),false);
});

test('canceled reads retain owner drainage and close remains idempotent without opening a shell',async t=>{
  const f=await fixture(t),gate=deferred(),controller=new AbortController();f.controls.getEnvGate=gate;
  const pending=f.call('sessions',{signal:controller.signal});controller.abort();await assert.rejects(pending,status(499));
  let closed=false;const closing=f.service.close();assert.equal(closing,f.service.close());closing.then(()=>{closed=true;});await Promise.resolve();assert.equal(closed,false);
  await assert.rejects(f.call('sessions'),status(503));gate.resolve();await closing;assert.equal(closed,true);f.controls.getEnvGate=null;
});

test('unsupported stored statuses fail a bounded read instead of claiming a session ended',async t=>{
  const f=await fixture(t);f.controls.raw.sessions[0].status='unexpected-future-status';
  await assert.rejects(f.call('sessions/record-0'),status(500));
});

test('maximum-size CJK history pages remain below the MCP byte limit without shortening retained commands',async t=>{
  const command='界'.repeat(8192);
  const f=await fixture(t,{sessions:[{id:'record-0',environmentId:'env-one',title:'Long history',status:'ended',createdAt:stamp,endedAt:stamp,
    output:'',history:Array(100).fill(command)}]});
  const page=await f.call('sessions/record-0/history');
  assert.equal(page.total,100);assert.equal(page.limit,20);assert.equal(page.entries.length,20);assert.equal(page.hasMore,true);
  assert.ok(Buffer.byteLength(JSON.stringify(page))<512000);
  assert.ok(page.entries.every(entry=>entry.text===command&&entry.textTruncated===false));
  const continued=await f.call('sessions/record-0/history',{query:{offset:20,limit:20,revision:page.revision}});
  assert.equal(continued.entries[0].index,20);assert.ok(Buffer.byteLength(JSON.stringify(continued))<512000);
  await assert.rejects(f.call('sessions/record-0/history',{query:{limit:21}}),status(400));
});
