import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { musicFixtureSchemas } from './helpers/comfy-music-fixture.mjs';
import { compileRadioVoicePreview,inspectRadioCatalog } from '../backend/comfy-radio-workflow.mjs';
import { createComfyRadioService } from '../backend/comfy-radio-service.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { createActivityService } from '../backend/activity.mjs';
import { createComfyExecutionAdapter } from '../backend/comfy-execution-adapter.mjs';
import { createExecutionEnvironmentManager } from '../backend/execution-environments.mjs';

const MODEL='Qwen3-TTS-12Hz-1.7B-CustomVoice';
function schemas(){return {...musicFixtureSchemas(),
  AWIWRadioSpeech:{input:{required:{model:[[MODEL],{}],language:[['Korean','English'],{}],script_json:['STRING',{}],seed:['INT',{min:0,max:Number.MAX_SAFE_INTEGER}]}},output:['AUDIO']},
  PreviewAudio:{input:{required:{audio:['AUDIO']}},output:['AUDIO'],output_node:true,python_module:'comfy_extras.nodes_audio'},
};}
const body=()=>({requestId:'preview-one',model:MODEL,language:'Korean',character:{id:'host',name:'해설',speaker:'sohee',instruct:'밝고 다정하게',role:'narrator'},text:'우리 이야기를 시작해 볼까요?',seed:42});

test('voice preview compiles the exact selected voice and direction into native temp output, without an episode saver or background',()=>{
  const input=body(),before=structuredClone(input),result=compileRadioVoicePreview({body:input,schemas:schemas()});
  assert.deepEqual(input,before);
  assert.deepEqual(Object.values(result.prompt).map(node=>node.class_type),['AWIWRadioSpeech','PreviewAudio']);
  const speech=result.prompt['1'].inputs,script=JSON.parse(speech.script_json);
  assert.equal(speech.model,MODEL);assert.equal(speech.language,'Korean');assert.equal(speech.seed,42);
  assert.deepEqual(script.cast,[{id:'host',name:'해설',speaker:'sohee',instruct:'밝고 다정하게'}]);
  assert.deepEqual(script.lines,[{id:'voice-preview',castId:'host',text:input.text,pause:0}]);
  assert.equal(result.graph.extra.awiw_composer.kind,'radio-voice-preview');
  assert.equal(result.settings.background,null);assert.equal(result.settings.folder,'');
  assert.ok(result.graph.nodes.length===2);
});

test('voice preview honors live readiness and rejects long text, extra paths/graphs and invalid character inputs',()=>{
  const schema=schemas();assert.equal(inspectRadioCatalog({schemas:schema}).voicePreviewSupported,true);
  for(const patch of [{text:'x'.repeat(241)},{text:' '},{character:{...body().character,speaker:'unknown'}},{folder:'../outside'},{graph:{}}])assert.throws(()=>compileRadioVoicePreview({body:{...body(),...patch},schemas:schema}),error=>error.statusCode===400);
  delete schema.PreviewAudio;assert.equal(inspectRadioCatalog({schemas:schema}).voicePreviewSupported,false);
  assert.throws(()=>compileRadioVoicePreview({body:body(),schemas:schema}),/temporary audio/);
  const missing=schemas();missing.AWIWRadioSpeech.input.required.model[0]=[];
  assert.throws(()=>compileRadioVoicePreview({body:body(),schemas:missing}),/speech environment/);
});

test('preview admission is deduplicated by environment/request and never invokes output preflight or registered background staging',async t=>{
  const submitted=[];let release,entered;const gate=new Promise(resolve=>release=resolve),ready=new Promise(resolve=>entered=resolve);
  const service=createComfyRadioService({getEnvironment:id=>({id}),check:async()=>({connection:'connected'}),request:async()=>{entered();await gate;return schemas();},submit:async(environment,input)=>{submitted.push(input);return {job:{promptId:'voice-one',origin:'composer-radio-preview'}};},listPreviewJobs:async()=>({items:[]}),audioAssets:{stage:()=>assert.fail('preview must not stage a background')}});t.after(()=>service.close());
  const input=body(),first=service.handle({method:'POST',path:'/api/comfy/environments/env/radio/voice-previews',body:input});await ready;input.character.instruct='Later edit';input.text='Changed';
  const second=service.handle({method:'POST',path:'/api/comfy/environments/env/radio/voice-previews',body:body()});release();
  const [a,b]=await Promise.all([first,second]);assert.equal(a.status,202);assert.deepEqual(a,b);assert.equal(submitted.length,1);
  assert.equal(submitted[0].radio,undefined);assert.equal(submitted[0].radioPreview.settings.cast[0].instruct,'밝고 다정하게');assert.equal(submitted[0].radioPreview.requestId,'preview-one');
});

test('owned preview results stay out of episode history and Assets, use recorded temp playback, cancel by prompt and survive restart',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'awiw-radio-preview-')),records={},pending=new Set();let count=0,service,assetLinks=0;const calls=[];
  const remote=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost'),chunks=[];for await(const chunk of req)chunks.push(chunk);
    const input=chunks.length?JSON.parse(Buffer.concat(chunks)):null;calls.push({path:url.pathname,input});res.setHeader('Content-Type','application/json');const send=value=>res.end(JSON.stringify(value));
    if(url.pathname==='/system_stats')return send({system:{comfyui_version:'fixture'},devices:[]});
    if(url.pathname==='/object_info')return send(schemas());
    if(url.pathname==='/prompt'){const promptId='voice-'+(++count);pending.add(promptId);return send({prompt_id:promptId});}
    if(url.pathname==='/queue')return send({queue_running:[],queue_pending:[...pending].map((id,index)=>[index,id])});
    if(url.pathname.startsWith('/history')){const id=url.pathname.split('/')[2];return send(id?records[id]?{[id]:records[id]}:{}:records);}
    if(url.pathname.endsWith('/cancel')){pending.delete(url.pathname.split('/')[3]);return send({cancelled:true});}
    if(url.pathname==='/view'){assert.equal(url.searchParams.get('type'),'temp');res.setHeader('Content-Type','audio/flac');return res.end(Buffer.concat([Buffer.from('fLaC'),Buffer.alloc(128)]));}
    res.statusCode=404;send({});
  });await listenForFetch(remote);
  t.after(async()=>{await service?.close();remote.closeAllConnections();await new Promise(resolve=>remote.close(resolve));await rm(directory,{recursive:true,force:true});});
  const create=()=>createComfyService({dataDir:directory,indexMusicAsset:()=>{assetLinks++;},indexVideoAsset:()=>{assetLinks++;}});service=await create();
  const environment=(await service.handle({method:'POST',path:'/api/comfy/environments',body:{name:'Preview fixture',url:`http://127.0.0.1:${remote.address().port}`}})).data;
  const base=`/api/comfy/environments/${environment.id}`,call=(suffix,input)=>service.handle({method:input?'POST':'GET',path:base+suffix,body:input});
  const submitted=await call('/radio/voice-previews',body());assert.equal(submitted.data.job.origin,'composer-radio-preview');assert.equal(submitted.data.job.purpose,'voice-preview');assert.equal(submitted.data.job.previewRequestId,'preview-one');
  records['voice-1']={status:{completed:true,status_str:'success',messages:[]},outputs:{'2':{audio:[{filename:'preview.flac',subfolder:'',type:'temp'}]}}};pending.delete('voice-1');
  const detail=(await call('/radio/voice-previews/voice-1')).data;assert.equal(detail.status,'complete');assert.equal(detail.files[0].type,'temp');assert.equal(detail.assetRegistrations,undefined);
  assert.deepEqual((await call('/radio/jobs')).data.items,[]);
  await assert.rejects(call('/radio/jobs/voice-1'),error=>error.statusCode===404);
  await assert.rejects(call('/radio/jobs/voice-1/asset',{fileIndex:0}),error=>error.statusCode===404);
  const output=await service.handle({method:'GET',path:base+'/output',query:new URLSearchParams({promptId:'voice-1',index:'0'})});assert.equal(output.file.mime,'audio/flac');await output.file.handle.close();
  const canceled=await call('/radio/voice-previews',{...body(),requestId:'preview-two'});await call('/cancel',{promptId:canceled.data.job.promptId});
  assert.equal((await call('/radio/voice-previews/voice-2')).data.status,'canceled');assert.equal(calls.some(call=>call.path==='/interrupt'),false);
  await service.close();service=await create();
  const recovered=await call('/radio/voice-previews',body());assert.equal(recovered.data.job.promptId,'voice-1');assert.equal(count,2,'same request is recovered rather than regenerated after restart');
  const state=JSON.parse(await readFile(join(directory,'comfy','state.json'),'utf8'));assert.deepEqual(state.jobs.map(job=>job.origin),['composer-radio-preview','composer-radio-preview']);assert.equal(assetLinks,0);
});

test('Tasks labels a voice audition separately and routes it back to Radio',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'awiw-radio-preview-activity-'));const service=await createActivityService({dataDir:directory,pollMs:3600000});t.after(async()=>{service.close();await rm(directory,{recursive:true,force:true});});
  service.capture({kind:'comfy-job',data:{id:'preview',promptId:'preview',environmentId:'env',kind:'execution',origin:'composer-radio-preview',name:'Voice preview · 해설',status:'running',submittedAt:new Date().toISOString()}});
  const item=service.store.list({}).items[0];assert.ok(item);assert.equal(item.titleEn,'Voice preview · 해설');assert.equal(item.titleKo,'목소리 미리듣기');assert.equal(item.route,'#director/radio');
});

test('an unconfirmed native preview keeps its execution reservation and cannot dispatch again before or after restart',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'awiw-preview-admission-'));let service,manager,dispatches=0;
  const remote=createServer(async(req,res)=>{for await(const chunk of req){}res.setHeader('Content-Type','application/json');
    if(req.url==='/object_info')return res.end(JSON.stringify(schemas()));
    if(req.url==='/system_stats')return res.end(JSON.stringify({system:{comfyui_version:'fixture'},devices:[]}));
    if(req.url==='/queue')return res.end(JSON.stringify({queue_pending:[],queue_running:[]}));
    if(req.url==='/prompt'){dispatches++;req.socket.destroy();return;}
    if(req.url.startsWith('/history'))return res.end('{}');res.statusCode=404;res.end('{}');
  });await listenForFetch(remote);
  t.after(async()=>{await service?.close();await manager?.close();remote.closeAllConnections();await new Promise(resolve=>remote.close(resolve));await rm(directory,{recursive:true,force:true});});
  service=await createComfyService({dataDir:directory});
  const environment=(await service.handle({method:'POST',path:'/api/comfy/environments',body:{name:'Preview admission',url:`http://127.0.0.1:${remote.address().port}`}})).data;
  const attach=async()=>{manager=await createExecutionEnvironmentManager({dataDir:directory,adapters:{comfy:createComfyExecutionAdapter({comfy:service})}});service.attachExecutionManager(manager);await manager.refresh();};await attach();
  const call=input=>service.handle({method:'POST',path:`/api/comfy/environments/${environment.id}/radio/voice-previews`,body:input});
  await assert.rejects(call({...body(),text:''}),error=>error.statusCode===400);assert.equal(dispatches,0);assert.deepEqual((await manager.listOperations({reconcile:false})).items,[]);
  await assert.rejects(call(body()));assert.equal(dispatches,1);const reserved=(await manager.listOperations({reconcile:false})).items[0];assert.equal(reserved.phase,'reserved');assert.equal(reserved.consumer,'composer-radio-preview');
  await assert.rejects(call(body()));assert.equal(dispatches,1,'the same unconfirmed request cannot be redispatched in this server session');
  await service.close();await manager.close();service=await createComfyService({dataDir:directory});await attach();
  await assert.rejects(call(body()),error=>error.code==='execution_environment_busy');assert.equal(dispatches,1);assert.equal((await manager.listOperations({reconcile:false})).items[0].phase,'reconciliation-required');
});
