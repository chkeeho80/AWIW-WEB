import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { createApp } from '../server.mjs';

test('Music authoring shares the local runtime and exposes durable candidates through the guarded API', async t => {
  const directory=await mkdtemp(join(tmpdir(),'awiw-music-ai-http-'));
  let calls=0,closed=0;
  const runtime={
    async status(){return{ready:true,selectedModelIds:['writer','reviewer'],models:[{id:'writer',installed:true},{id:'reviewer',installed:true}]};},
    async generate(input){assert.equal(input.modelId,'writer');calls++;const lines=[['A paper boat follows the winding stream','Morning finds us by the harbor'],['The window keeps a picture of the rain','Let every distant lantern shine'],['I fold tomorrow into a letter','New wings are waking in the garden']][calls-1];return{title:'Paper boats '+calls,style:'Acoustic folk',lyrics:'[Verse]\n'+lines[0]+'\n[Chorus]\n'+lines[1],summary:'A gentle original song.'};},
    async close(){closed++;},
  };
  const app=await createApp({dataDir:directory,promptAiOptions:{runtime}});
  t.after(async()=>{await app.close();assert.equal(closed,1);assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));await rm(directory,{recursive:true,force:true});});
  await new Promise(done=>app.server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+app.server.address().port;
  const input={kind:'draft',style:'Acoustic folk',materials:{theme:'Paper boats returning home',language:'en'}};
  const blocked=await fetch(base+'/api/music/ai/runs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  assert.equal(blocked.status,403);await blocked.arrayBuffer();assert.equal(calls,0);
  const response=await fetch(base+'/api/music/ai/runs',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(input)});
  assert.equal(response.status,202);const initial=await response.json();
  let result;
  for(let n=0;n<100;n++){result=await(await fetch(base+'/api/music/ai/runs/'+initial.id)).json();if(!['queued','running'].includes(result.status))break;await tick();}
  assert.equal(result.status,'complete');assert.equal(result.candidates.length,3);assert.equal(calls,3);
  assert.ok(result.candidates.every(candidate=>candidate.status==='ready'&&candidate.lyrics.includes('[Verse]')));
  const status=await(await fetch(base+'/api/music/ai/status')).json();assert.equal(status.runs[0].id,initial.id);assert.equal(status.runtime.ready,true);
  const history=app.activity.store.list({scope:'music-ai',view:'history'});assert.equal(history.total,1);assert.equal(history.items[0].route,'#composer/music');
  await app.musicAi.close();assert.equal(closed,0,'Music must not terminate the shared Prompt runtime');
});

test('Music idea requests expose complete lyrics with bounded materials through the guarded writing route', async t => {
  const directory=await mkdtemp(join(tmpdir(),'awiw-music-idea-http-'));
  let calls=0;
  const concepts=[['A train before sunrise','One more station'],['A letter in a garden','Let the seeds remember'],['An empty room becomes a home','Leave a light inside']];
  const lyrics=['[Verse]\nSilver tracks hum under sleepy shoes\nThe carriage opens onto rising dawn\n[Chorus]\nOne more station\nI step beyond the map I used to know','[Verse]\nWinter letters fold around a waiting seed\nRoots unwind the words I never sent\n[Chorus]\nLet the seeds remember\nA page unfolds its branches into spring','[Verse]\nI paint a yellow doorway in the empty hall\nFresh laughter shakes the dust from every chair\n[Chorus]\nLeave a light inside\nTonight these walls can shelter someone new'];
  const runtime={
    async status(){return{ready:true,selectedModelIds:['writer'],models:[{id:'writer',installed:true}]};},
    async generate(input){assert.equal(input.schema.required.includes('lyrics'),true);const lyric=lyrics[calls],[theme,keyphrase]=concepts[calls++];return{title:theme,style:'Acoustic folk, gentle vocals, 84 BPM',summary:'A hopeful everyday story',lyrics:lyric,materials:{theme,keyphrase,mood:'hopeful',viewpoint:'first',progression:'journey',repetition:'hook',language:'en'}};},
    async close(){},
  };
  const app=await createApp({dataDir:directory,promptAiOptions:{runtime}});
  t.after(async()=>{await app.close();assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));await rm(directory,{recursive:true,force:true});});
  await new Promise(done=>app.server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+app.server.address().port;
  const input={kind:'ideas',materials:{language:'en'}};
  const response=await fetch(base+'/api/music/ai/runs',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(input)});
  assert.equal(response.status,202);const initial=await response.json();let result;
  for(let n=0;n<100;n++){result=await(await fetch(base+'/api/music/ai/runs/'+initial.id)).json();if(!['queued','running'].includes(result.status))break;await tick();}
  assert.equal(result.kind,'ideas');assert.equal(result.status,'complete');assert.equal(calls,3);
  assert.deepEqual(result.candidates.map(candidate=>candidate.approachId),['scene','story','metaphor']);
  assert.ok(result.candidates.every(candidate=>candidate.lyrics.includes('[Verse]')&&candidate.lyrics.includes(candidate.materials.keyphrase)&&candidate.materials.language==='en'));
});

test('Music refinement accepts a Korean draft above 8KB while byte and character limits remain enforced', async t => {
  const directory=await mkdtemp(join(tmpdir(),'awiw-music-large-writing-http-'));
  let calls=0;
  const runtime={
    async status(){return{ready:true,selectedModelIds:['writer'],models:[{id:'writer',installed:true}]};},
    async generate(){calls++;return{title:'돌아오는 길',style:'Acoustic folk, warm vocals',lyrics:'[Verse]\n지나간 하루를 창가에 내려놓고\n새로운 아침을 향해 걸어가\n[Chorus]\n우리의 길에 작은 빛을 남겨 줘',summary:'후렴을 짧게 다듬은 가사'};},
    async close(){},
  };
  const app=await createApp({dataDir:directory,promptAiOptions:{runtime}});
  t.after(async()=>{await app.close();assert.ok(resolve(directory).startsWith(resolve(tmpdir())+sep));await rm(directory,{recursive:true,force:true});});
  await new Promise(done=>app.server.listen(0,'127.0.0.1',done));
  const base='http://127.0.0.1:'+app.server.address().port;
  const lyrics='[Verse]\n'+'늦은 기차 창가에 앉아 익숙한 거리를 바라보며 내일을 기다려\n'.repeat(180)+'\n[Chorus]\n집으로 돌아오는 길에 불빛을 남겨 줘';
  const input={kind:'refine',style:'Acoustic folk',lyrics,materials:{theme:'늦은 기차로 돌아오는 길',language:'ko'},direction:'후렴을 짧게 다듬어 줘'};
  const body=JSON.stringify(input);assert.ok(lyrics.length<16000);assert.ok(Buffer.byteLength(body)>8192);
  const post=value=>fetch(base+'/api/music/ai/runs',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(value)});
  const response=await post(input);assert.equal(response.status,202);const initial=await response.json();let result;
  for(let n=0;n<100;n++){result=await(await fetch(base+'/api/music/ai/runs/'+initial.id)).json();if(!['queued','running'].includes(result.status))break;await tick();}
  assert.equal(result.status,'complete');assert.equal(result.input.lyrics,lyrics,'Accepted Korean writing must not be truncated');assert.equal(result.candidates[0].status,'ready');assert.equal(calls,1);

  const overCharacters=await post({...input,lyrics:'가'.repeat(16001)});assert.equal(overCharacters.status,400);assert.match((await overCharacters.json()).error.message,/16000/);assert.equal(calls,1);
  const overBytes=await post({...input,extra:'x'.repeat(256*1024)});assert.equal(overBytes.status,413);assert.match((await overBytes.json()).error.message,/too large/);assert.equal(calls,1,'Oversized requests must not start inference');
  const unrelated=await fetch(base+'/api/music/ai/runs/'+initial.id+'/cancel',{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify({extra:'x'.repeat(9000)})});
  assert.equal(unrelated.status,413,'The larger body limit applies only to Music writing submission');await unrelated.arrayBuffer();
  assert.equal((await(await fetch(base+'/api/music/ai/status')).json()).runs.length,1);
});
