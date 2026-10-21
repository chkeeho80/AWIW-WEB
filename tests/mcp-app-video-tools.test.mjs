import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';
import { createAppVideoTools } from '../mcp/app-video-tools.mjs';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { createComfyVideoPromptService } from '../backend/comfy-video-prompt-service.mjs';
import { createComfyVideoSources } from '../backend/comfy-video-sources.mjs';
import { normalizeVideoIdeasInput, normalizeVideoIdeasRevisionInput } from '../backend/video-ideas.mjs';
import { createComfyVideoJobAssets } from '../backend/comfy-video-job-assets.mjs';
import { createMcpOperations } from '../backend/mcp-operations.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { videoPromptFixtureSchemas, videoPromptFixtureSettings } from './helpers/comfy-video-prompt-fixture.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath, workspaceRoot } from '../tools/development-paths.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';

const projectId = '11111111-1111-4111-8111-111111111111';
const exportId = '22222222-2222-4222-8222-222222222222';
const ref = { environmentId: 'env', projectId, revision: 1 };
const draft = { recipeId: 'minimax-h3', mode: 'text', prompt: '햇살이 비치는 서점에서 고양이가 창가로 천천히 걸어간다.', width: 640, height: 384, frames: 121, fps: 24, seed: 0, steps: 4, cfg: 1, generateAudio: true,
  samplingProfileId: 'lightx2v-fl2va-v1.2-4step', decodingProfileId: 'lightvae-lite-int8', models: { primary: 'H3/h3-int8.safetensors', vae: 'H3/vae.safetensors', videoDecoder: 'LightVAE/decoder.safetensors' }, output: { folder: 'AWIW/Video', format: 'mp4', embedWorkflow: true } };
const scene = (id, changes={}) => ({ id, name: id, settings: structuredClone(draft), random: false, ...changes });
const toolsFor = http => new Map(createAppVideoTools(http).map(tool => [tool.name.replace('awiw_app_video_', ''), tool]));
const call = (tools, name, args, options) => tools.get(name).execute(args, options);
const ownerProject = changes => ({ id: projectId, environmentId: 'env', name: 'Saved work', revision: 1, scenes: [{ ...scene('scene-one'), candidates: [] }], clips: [], timeline: [], exports: [], ...changes });
const lookup = (response={ready:true}) => ({ calls: [], async request(request, options) { this.calls.push({request, options}); return request.method === 'POST' || /projects$/.test(request.path) === false ? structuredClone(response) : {items:[]}; } });

test('all Video tools have exact named routes, effects and JSON schemas; sensitive actions retain approval', () => {
  const tools = createAppVideoTools(lookup());
  assert.equal(tools.length, 34); assert.equal(new Set(tools.map(tool=>tool.name)).size, tools.length);
  for (const tool of tools) {
    assert.match(tool.name,/^awiw_app_video_[a-z_]+$/); assert.doesNotThrow(()=>z.toJSONSchema(tool.inputSchema));
    assert.deepEqual(Object.keys(tool.appEffect).sort(),['action','confirmation','domain','summary']);
    assert.equal(tool.appEffect.domain,'video'); assert.ok(['none','required'].includes(tool.appEffect.confirmation));
  }
  const byName=toolsFor(lookup());
  for (const name of ['project_delete','take_remove','export_save','export_delete']) {
    assert.equal(byName.get(name).appEffect.confirmation,'required',name); assert.equal(typeof byName.get(name).prepareApproval,'function',name);
  }
  for (const name of ['project_save','project_create','project_generate','project_export','result_save','export_save_default','export_restore']) assert.equal(byName.get(name).appEffect.confirmation,'none',name);
  for (const name of ['project_create','project_generate','project_export','ideas_generate','prompt_assist_generate']) {
    assert.equal(byName.get(name).annotations.idempotentHint,false); assert.match(byName.get(name).description,/uncertain|unknown/);
  }
});

const mappings = [
  ['projects_list', {}, 'GET', '/api/comfy/video/projects', {includeDeleted:'false'}],
  ['projects_list', {environmentId:'env',includeDeleted:true}, 'GET', '/api/comfy/environments/env/video/projects', {includeDeleted:'true'}],
  ['guidance', {environmentId:'env'}, 'GET', '/api/comfy/environments/env/video/guidance'],
  ['storage', {environmentId:'env',models:[{role:'videoDecoder',name:'LightVAE/decoder.safetensors'}]}, 'POST', '/api/comfy/environments/env/video/storage'],
  ['source_prepare', {environmentId:'env',assetId:'image-one'}, 'POST', '/api/comfy/environments/env/video/sources'],
  ['source_prepare', {environmentId:'env',promptId:'job-one',fileIndex:0}, 'POST', '/api/comfy/environments/env/video/sources'],
  ['source_prepare', {environmentId:'env',sourceId:'source-one'}, 'POST', '/api/comfy/environments/env/video/sources'],
  ['audio_probe', {environmentId:'env',source:{kind:'asset',assetId:'music-one'},sourceRevision:'a'.repeat(64)}, 'POST', '/api/comfy/environments/env/video/audio/probe'],
  ['upscale_catalog', {environmentId:'env'}, 'GET', '/api/comfy/environments/env/video/upscale/catalog'],
  ['result_save', {environmentId:'env',promptId:'native-one',fileIndex:0}, 'POST', '/api/comfy/environments/env/video/jobs/native-one/asset'],
  ['ideas_status', {environmentId:'env'}, 'GET', '/api/video/ideas/status', {environmentId:'env'}],
  ['ideas_get', {runId:'writing-one'}, 'GET', '/api/video/ideas/runs/writing-one'],
  ['ideas_cancel', {runId:'writing-one'}, 'POST', '/api/video/ideas/runs/writing-one/cancel'],
  ['prompt_assist_catalog', {environmentId:'env'}, 'GET', '/api/comfy/environments/env/video/prompt-assist/catalog'],
  ['prompt_assist_get', {environmentId:'env',promptId:'motion-one'}, 'GET', '/api/comfy/environments/env/video/prompt-assist/jobs/motion-one'],
  ['prompt_assist_cancel', {environmentId:'env',promptId:'motion-one'}, 'POST', '/api/comfy/environments/env/video/prompt-assist/jobs/motion-one/cancel'],
];
for (const [name,input,method,path,query] of mappings) test(`${name} binds its fixed native owner route (${path})`, async()=>{
  const http=lookup(),tools=toolsFor(http),signal=new AbortController().signal;
  await call(tools,name,input,{signal}); assert.equal(http.calls.length,1);
  const actual=http.calls[0]; assert.equal(actual.request.method||'GET',method); assert.equal(actual.request.path,path); assert.deepEqual(actual.request.query,query); assert.equal(actual.options.signal,signal);
  if(method==='POST'&&name==='storage') assert.deepEqual(actual.request.body,{models:input.models});
  if(method==='POST'&&name==='result_save') assert.deepEqual(actual.request.body,{fileIndex:0});
});

const attacks = [
  ['project_get',{...ref,path:'/api/settings'}], ['project_get',{...ref,projectId:'../secret'}],
  ['project_create',{environmentId:'env',scenes:[scene('one',{renderer:{engine:'h3-relay'}})]}],
  ['project_create',{environmentId:'env',scenes:[scene('one',{candidates:[{promptId:'forged'}]})]}],
  ['project_create',{environmentId:'env',scenes:[scene('one',{settings:{...draft,graph:{nodes:[]}}})]}],
  ['project_create',{environmentId:'env',scenes:[scene('one',{settings:{...draft,models:{primary:'C:\\models\\h3.safetensors'}}})]}],
  ['project_create',{environmentId:'env',scenes:[scene('one',{settings:{...draft,output:{folder:'../outside'}}})]}],
  ['project_save',{...ref,clips:[{id:'clip',source:{kind:'asset',assetId:'video',url:'https://example.com/a.mp4'}}]}],
  ['project_save',{...ref,audioTrack:{source:{kind:'asset',assetId:'audio'},sourceInfo:{revision:'a'.repeat(64),duration:99}}}],
  ['project_save',{...ref,timeline:[{id:'clip',source:{kind:'job',promptId:'job',fileIndex:0},sourceInfo:{revision:'v1',duration:99}}]}],
  ['project_save',{...ref,executionBinding:{}}], ['project_generate',{...ref,sceneIds:['one'],requestId:projectId}],
  ['project_export',{...ref,outputPath:'C:\\outside\\a.mp4'}], ['project_export',{...ref,upscale:{engine:'shell',command:'echo bad'}}],
  ['export_save',{...ref,exportId,saveFolder:'https://example.com'}], ['export_save',{...ref,exportId,saveFolder:'C:\\outside\\..\\other'}],
  ['source_prepare',{environmentId:'env',dataUrl:'data:image/png;base64,YQ=='}], ['source_prepare',{environmentId:'env',url:'http://localhost/private'}],
  ['source_prepare',{environmentId:'env',assetId:'image',sourceId:'source'}], ['source_prepare',{environmentId:'env',assetId:'../private'}],
  ['audio_probe',{environmentId:'env',source:{kind:'file',path:'C:\\audio.wav'}}],
  ['storage',{environmentId:'env',settings:draft}], ['storage',{environmentId:'env',models:[{role:'primary',name:'https://example.com/h3'}]}],
  ['result_save',{environmentId:'env',promptId:'job',fileIndex:0,path:'C:\\file.mp4'}],
  ['prompt_assist_generate',{environmentId:'env',settings:{sourceId:'source',graph:{}}}],
  ['prompt_assist_generate',{environmentId:'env',settings:{sourceId:'source',durationSeconds:0}}],
];
for(const[name,input]of attacks)test(`${name} refuses ${JSON.stringify(input).slice(0,90)} before HTTP`,async()=>{
  const http=lookup(),tools=toolsFor(http);await assert.rejects(call(tools,name,input));assert.equal(http.calls.length,0);
});

async function fixture(t){
  const directory=await ensureDevelopmentDirectory(workspaceRoot,'mcp-composer-management-2026-10-19','tests',randomUUID());
  const records=new Map(),submissions=[],mediaCalls=[],exports=new Map(),requests=[],assets=new Map(),audioRevision='a'.repeat(64);let count=0,autoComplete=true,loseReply=false;
  const fail=(statusCode,message)=>Object.assign(Error(message),{statusCode});
  const options={directory:join(directory,'projects'),pollMs:5,getEnvironment(id){if(!['env','other'].includes(id))throw fail(404,'Unknown environment');return{id};},
    async generate(env,{settings}){const promptId='generated-'+ ++count;submissions.push(structuredClone(settings));const job={promptId,environmentId:env,origin:'composer-video',status:autoComplete?'complete':'queued',outputsFinalized:autoComplete,settings:structuredClone(settings),files:autoComplete?[{filename:promptId+'.mp4',url:'/api/video/'+promptId,mimeType:'video/mp4',duration:5}]:[]};records.set(promptId,job);return{job:structuredClone(job),settings,graph:{nodes:[]}};},
    async getJob(env,id){const row=records.get(id);if(!row||row.environmentId!==env)throw fail(404,'Foreign native job');return structuredClone(row);},
    async cancelJob(env,id){const row=records.get(id);if(!row||row.environmentId!==env)throw fail(404,'Foreign native job');row.status='canceled';row.outputsFinalized=true;mediaCalls.push(['cancel',env,id]);return{job:structuredClone(row)};},
    sources:{async source(env,body){assert.match(body.dataUrl,/^data:image\/png/);return{id:'frame-source'};}},
    media:{async probe(env,{source}){if(source.kind==='asset'&&!assets.has(source.assetId))throw fail(404,'Unknown asset');return{duration:5,width:640,height:384,fps:24,mimeType:'video/mp4',filename:'source.mp4',url:'/api/video/source',revision:'v1'};},
      async probeAudio(env,{source,sourceRevision}){if(source.assetId!=='music-one')throw fail(404,'Unknown audio');if(sourceRevision&&sourceRevision!==audioRevision)throw fail(409,'Audio changed');return{duration:12,filename:'music.wav',mimeType:'audio/wav',url:'/api/audio/music',revision:audioRevision};},
      async frame(){return{dataUrl:'data:image/png;base64,YQ==',name:'frame.png'};},
      async export(env,input){mediaCalls.push(['export',env,structuredClone({...input,signal:undefined})]);const value={id:input.exportId,environmentId:env,projectId:input.projectId,url:'/api/export/'+input.exportId,filename:'assembled.mp4',duration:5,width:640,height:384,fps:24,fileAvailable:true,storagePath:join(directory,'private-cache.mp4')};exports.set(value.id,value);return structuredClone(value);},
      async get(env,id){const row=exports.get(id);if(!row||row.environmentId!==env)throw fail(404,'Foreign export');return structuredClone(row);},
      async saveFilm(env,id,{folder}={}){const row=exports.get(id);if(!row||row.environmentId!==env)throw fail(404,'Foreign export');mediaCalls.push(['save',id,folder]);Object.assign(row,{assetId:'image-saved-export',saveFolder:folder,outputPath:join(folder||directory,'saved.mp4'),saveStatus:'complete'});return structuredClone(row);},
      async trashExport(env,id){const row=exports.get(id);mediaCalls.push(['delete',id]);row.deletedAt='2026-10-19T00:00:00Z';row.fileAvailable=false;return structuredClone(row);},
      async restoreExport(env,id){const row=exports.get(id);mediaCalls.push(['restore',id]);row.deletedAt=null;row.fileAvailable=true;return structuredClone(row);},
    },
  };
  let service=await createComfyVideoProjects(options);
  const http={async request(request,callOptions={}){callOptions.signal?.throwIfAborted();requests.push(structuredClone(request));const result=await service.handle({...request,method:request.method||'GET',query:new URLSearchParams(request.query||{})});if(!result)throw Error('Unexpected owner route '+request.path);if(loseReply&&request.method==='POST'){loseReply=false;throw fail(502,'Lost response after owner commit');}return result.data;}};
  t.after(async()=>{await service.close();await assertUnlinkedPath(workspaceRoot,directory);await rm(directory,{recursive:true,force:true});});
  return{directory,http,tools:toolsFor(http),requests,submissions,mediaCalls,records,exports,assets,get service(){return service;},async restart(){await service.close();service=await createComfyVideoProjects(options);},setAutoComplete(value){autoComplete=value;},loseNextReply(){loseReply=true;},async native(id,env='env'){return(await service.handle({method:'GET',path:`/api/comfy/environments/${env}/video/projects/${id}`})).data;}};
}
const reference=value=>({environmentId:value.environmentId,projectId:value.id,revision:value.revision});
async function settled(f,id){for(let n=0;n<300;n++){const value=await f.native(id);if(!['running','stopping'].includes(value.run?.status)&&!value.exports.some(item=>item.status==='exporting'))return value;await new Promise(resolve=>setTimeout(resolve,5));}throw Error('Video owner did not settle');}

test('real Video owner saves/reopens native settings across restart, preserves UI edits and rejects stale revision',async t=>{
  const f=await fixture(t),input={environmentId:'env',name:'한국어 수동 작업',scenes:[scene('one')],saveKind:'manual'};
  const created=await call(f.tools,'project_create',input);assert.equal(created.revision,1);input.scenes[0].settings.prompt='caller mutation';
  const opened=await call(f.tools,'project_get',{environmentId:'env',projectId:created.id});assert.equal(opened.scenes.items[0].settings.prompt,draft.prompt);
  const saved=await call(f.tools,'project_save',{...reference(created),name:'Saved title',saveKind:'manual'});assert.equal(saved.revision,2);
  assert.deepEqual((await f.native(created.id)).scenes.map(row=>row.settings),[draft],'omitted arrays preserve the current single scene');
  await assert.rejects(call(f.tools,'project_save',{...reference(created),name:'stale'}),{statusCode:409});assert.equal((await f.native(created.id)).name,'Saved title');
  await f.restart();const reopened=await call(f.tools,'project_get',{environmentId:'env',projectId:created.id});assert.equal(reopened.name,'Saved title');assert.deepEqual(reopened.scenes.items[0].settings,draft);
  const ui=await f.service.save('env',created.id,{revision:reopened.revision,name:'UI edit stays',saveKind:'manual'});
  await assert.rejects(call(f.tools,'project_save',{...reference(reopened),name:'overwrite UI'}),{statusCode:409});assert.equal((await f.native(created.id)).name,ui.name);assert.equal(f.submissions.length,0);
});

test('real shared Video saved work list includes environments, archive/restore and duplicate preserve original data',async t=>{
  const f=await fixture(t),created=await call(f.tools,'project_create',{environmentId:'env',name:'Original',scenes:[scene('one')]});
  await call(f.tools,'project_create',{environmentId:'other',name:'Other environment',scenes:[scene('other')]});
  const duplicate=await call(f.tools,'project_duplicate',{...reference(created),name:'Copy'});assert.notEqual(duplicate.id,created.id);assert.equal((await f.native(created.id)).name,'Original');
  let listed=await call(f.tools,'projects_list',{});assert.equal(listed.total,3);assert.deepEqual(new Set(listed.items.map(row=>row.environmentId)),new Set(['env','other']));
  const prepared=await f.tools.get('project_delete').prepareApproval(reference(created));assert.equal(prepared.project.id,created.id);assert.deepEqual(prepared.sceneIds,['one']);assert.equal(prepared.generatedAssetsPreserved,true);
  const removed=await call(f.tools,'project_delete',reference(created));assert.ok(removed.deletedAt);
  assert.equal((await call(f.tools,'projects_list',{})).total,2);listed=await call(f.tools,'projects_list',{includeDeleted:true});assert.equal(listed.total,3);
  const archived=listed.items.find(row=>row.id===created.id);await call(f.tools,'project_restore',reference(archived));await f.restart();assert.equal((await f.native(created.id)).deletedAt,null);
});

test('native generation retains immutable take settings when current scene settings change and unknown replies are inspected without resubmission',async t=>{
  const f=await fixture(t),created=await call(f.tools,'project_create',{environmentId:'env',scenes:[scene('one')]});
  f.loseNextReply();await assert.rejects(call(f.tools,'project_generate',{...reference(created),sceneIds:['one']}),/Lost response/);
  let native=await settled(f,created.id);assert.equal(f.submissions.length,1);assert.equal(native.scenes[0].candidates.length,1);const original=structuredClone(native.scenes[0].candidates[0].settings);
  await f.restart();const inspect=await call(f.tools,'scene_get',{environmentId:'env',projectId:created.id,sceneId:'one'});assert.equal(inspect.candidateCount,1);assert.equal(f.submissions.length,1,'read/restart never resubmit an uncertain native run');
  await call(f.tools,'project_save',{...reference(native),scenes:[scene('one',{settings:{...draft,prompt:'새 장면 설정',decodingProfileId:'standard',models:{primary:'H3/h3.safetensors'}}})]});
  native=await f.native(created.id);assert.equal(native.scenes[0].settings.prompt,'새 장면 설정');assert.deepEqual(native.scenes[0].candidates[0].settings,original);
  await assert.rejects(call(f.tools,'project_save',{...reference(native),scenes:[scene('one',{selectedCandidateId:'forged'})]}),{statusCode:400});
});

test('native source revisions, audio mix and trims are revalidated rather than trusting caller media metadata',async t=>{
  const f=await fixture(t);f.assets.set('video-one',true);
  let value=await call(f.tools,'project_create',{environmentId:'env',scenes:[scene('one')],timeline:[{id:'clip',source:{kind:'asset',assetId:'video-one'},trimStart:1,trimEnd:4}],audioTrack:{source:{kind:'asset',assetId:'music-one'},trimStart:2,trimEnd:8,offset:1,volumeDb:-8,originalMuted:true}});
  let native=await f.native(value.id);assert.equal(native.timeline[0].sourceInfo.revision,'v1');assert.equal(native.audioTrack.sourceInfo.revision,'a'.repeat(64));
  await assert.rejects(call(f.tools,'project_save',{...reference(native),timeline:[{id:'clip',source:{kind:'asset',assetId:'missing'},sourceInfo:{revision:'v1'}}]}),{statusCode:409});
  await assert.rejects(call(f.tools,'project_save',{...reference(native),timeline:[{id:'clip',source:{kind:'asset',assetId:'video-one'},trimEnd:6}]}),{statusCode:400});
  await assert.rejects(call(f.tools,'project_save',{...reference(native),audioTrack:{source:{kind:'asset',assetId:'music-one'},sourceInfo:{revision:'b'.repeat(64)}}}),{statusCode:409});
  assert.deepEqual((await f.native(value.id)).audioTrack,native.audioTrack);assert.equal(f.submissions.length,0);
});

test('manual project export preserves owner delivery, approval displays exact local source/destination and native revision blocks replay',async t=>{
  const f=await fixture(t);f.assets.set('video-one',true);
  const created=await call(f.tools,'project_create',{environmentId:'env',scenes:[scene('one')],timeline:[{id:'clip',source:{kind:'asset',assetId:'video-one'},trimStart:1,trimEnd:4}]});
  f.loseNextReply();await assert.rejects(call(f.tools,'project_export',{...reference(created),format:'mp4',target:'sequence'}),/Lost response/);
  let value=await settled(f,created.id);assert.equal(value.exports.length,1);assert.equal(f.mediaCalls.filter(row=>row[0]==='export').length,1);const record=value.exports[0];
  const args={...reference(value),exportId:record.id,saveFolder:f.directory};
  const prepared=await f.tools.get('export_save').prepareApproval(args);assert.equal(prepared.project.id,value.id);assert.equal(prepared.export.id,record.id);assert.equal(prepared.saveFolder,f.directory);assert.equal(prepared.export.storagePath,join(f.directory,'private-cache.mp4'));assert.equal(f.mediaCalls.filter(row=>row[0]==='save').length,0,'review never writes a copy');
  const saved=await call(f.tools,'export_save',args);assert.equal(f.mediaCalls.filter(row=>row[0]==='save').length,1);assert.equal(saved.exports[0].assetId,'image-saved-export');assert.equal(JSON.stringify(saved).includes('private-cache'),false,'normal tool data excludes private paths');
  await assert.rejects(call(f.tools,'export_save',args),{statusCode:409});assert.equal(f.mediaCalls.filter(row=>row[0]==='save').length,1);
  const deleted=await call(f.tools,'export_delete',{...reference(saved),exportId:record.id});assert.ok(deleted.exports[0].deletedAt);
  const restored=await call(f.tools,'export_restore',{...reference(deleted),exportId:record.id});assert.equal(restored.exports[0].deletedAt,null);await f.restart();assert.equal((await f.native(value.id)).exports.length,1);
  await call(f.tools,'export_save_default',{...reference(restored),exportId:record.id});assert.equal(f.mediaCalls.at(-1)[0],'save');assert.equal(f.mediaCalls.at(-1)[2],undefined,'the normal owner default selects a managed folder without AI-supplied arbitrary output path');
});

test('manual take removal verifies exact native candidate and rejects held Director/MV mutations without posting',async t=>{
  const f=await fixture(t),created=await call(f.tools,'project_create',{environmentId:'env',scenes:[scene('one')]});
  await call(f.tools,'project_generate',{...reference(created),sceneIds:['one']});const value=await settled(f,created.id),promptId=value.scenes[0].candidates[0].promptId;
  const args={...reference(value),sceneId:'one',promptId};const prepared=await f.tools.get('take_remove').prepareApproval(args);assert.equal(prepared.take.promptId,promptId);assert.equal(prepared.generatedFilePreserved,true);
  await call(f.tools,'take_remove',args);assert.equal((await f.native(value.id)).scenes[0].candidates.length,0);assert.ok(f.records.has(promptId),'removing the take catalog does not delete its generated file/job');
  for(const held of [{workspace:'music-video'},{directorVerification:{required:true}},{scenes:[{...scene('one'),renderer:{engine:'h3-relay'},candidates:[]}]}]){
    const requests=[];const tools=toolsFor({async request(request){requests.push(request);return ownerProject(held);}});
    await assert.rejects(call(tools,'project_generate',{...ref,sceneIds:['one']}),{statusCode:409});assert.equal(requests.length,1);assert.equal(requests[0].method,undefined);
  }
});

test('native project stop cancels only its owned run and pre-aborted work never posts',async t=>{
  const f=await fixture(t);f.setAutoComplete(false);const created=await call(f.tools,'project_create',{environmentId:'env',scenes:[scene('one')]});
  await call(f.tools,'project_generate',{...reference(created),sceneIds:['one']});
  for(let n=0;n<100&&!f.submissions.length;n++)await new Promise(resolve=>setTimeout(resolve,5));
  await call(f.tools,'project_stop',{environmentId:'env',projectId:created.id});await settled(f,created.id);assert.equal(f.mediaCalls.filter(row=>row[0]==='cancel').length,1);
  const controller=new AbortController();controller.abort();const before=f.requests.length;await assert.rejects(call(f.tools,'project_get',{environmentId:'env',projectId:created.id},{signal:controller.signal}),{name:'AbortError'});assert.equal(f.requests.length,before);
});

test('actual owner approval binds exact Video work and rejects a changed review before any deletion',async t=>{
  const f=await fixture(t),created=await call(f.tools,'project_create',{environmentId:'env',name:'Exact approved title',scenes:[scene('one')]});
  const owner=await createMcpOperations({directory:join(f.directory,'operations'),getTools:()=>createAppVideoTools(f.http)});
  const operation=async(path,body,method=body?'POST':'GET')=>(await owner.handle({path:'/api/mcp/operations'+path,method,body})).data;
  const wait=async id=>{for(let n=0;n<100;n++){const row=await operation('/'+id);if(!['pending','running'].includes(row.status))return row;await new Promise(resolve=>setTimeout(resolve,5));}throw Error('Approval did not settle');};
  try {
    const operationId=randomUUID();await operation('/request',{operationId,toolName:'awiw_app_video_project_delete',input:reference(created),connectionLabel:'Native Video test'});
    const pending=await operation('/'+operationId);assert.equal(pending.status,'pending');assert.equal(pending.review.project.id,created.id);assert.equal(pending.review.project.name,'Exact approved title');assert.deepEqual(pending.review.sceneIds,['one']);assert.equal((await f.native(created.id)).deletedAt,null);
    const ui=await f.service.save('env',created.id,{revision:created.revision,name:'User changed this in another view'});
    await operation('/'+operationId+'/approve',{digest:pending.digest});const rejected=await wait(operationId);assert.equal(rejected.status,'failed');assert.equal(rejected.error.statusCode,409);assert.equal((await f.native(created.id)).name,ui.name);assert.equal((await f.native(created.id)).deletedAt,null);
    const nextId=randomUUID();await operation('/request',{operationId:nextId,toolName:'awiw_app_video_project_delete',input:reference(ui),connectionLabel:'Native Video test'});
    const exact=await operation('/'+nextId);assert.equal(exact.review.project.name,ui.name);await operation('/'+nextId+'/approve',{digest:exact.digest});assert.equal((await wait(nextId)).status,'completed');assert.ok((await f.service.listAll({includeDeleted:true})).items.find(row=>row.id===created.id).deletedAt);
  } finally {await owner.close();}
});

test('project/scene pages report omitted data and neither expose graphs nor silently rewrite off-page rows',async()=>{
  const value=ownerProject({scenes:Array.from({length:40},(_,index)=>({...scene('scene-'+index),candidates:Array.from({length:12},(_,n)=>({promptId:'native-'+n,settings:draft,graph:{secret:'not for tool'},files:[{url:'/api/video/native',storagePath:'private'}]}))})),clips:Array.from({length:100},(_,n)=>({id:'clip-'+n})),timeline:[]});
  const tools=toolsFor({async request(){return structuredClone(value);}});
  const page=await call(tools,'project_get',{environmentId:'env',projectId,sceneOffset:12,sceneLimit:4,clipOffset:20,clipLimit:10});assert.equal(page.scenes.total,40);assert.equal(page.scenes.items.length,4);assert.equal(page.scenes.items[0].id,'scene-12');assert.equal(page.clips.total,100);
  const detail=await call(tools,'scene_get',{environmentId:'env',projectId,sceneId:'scene-1',offset:3,limit:2});assert.equal(detail.candidateCount,12);assert.deepEqual(detail.candidates.map(row=>row.promptId),['native-3','native-4']);assert.equal(detail.candidates[0].graph,undefined);assert.equal(detail.candidates[0].files[0].storagePath,undefined);
});

test('MCP rejects new Arrange authoring and keeps existing multi-clip work readable and exportable without conversion',async t=>{
  const f=await fixture(t);f.assets.set('video-one',true);f.assets.set('video-two',true);
  const clips=[{id:'a',source:{kind:'asset',assetId:'video-one'},trimStart:1,trimEnd:3},{id:'b',source:{kind:'asset',assetId:'video-two'},trimStart:0,trimEnd:2}];
  // The shared owner is still the trusted multi-scene substrate. This record
  // represents an already saved Arrange work, not a new public authoring path.
  const legacy=await f.service.create('env',{name:'Existing sequence',scenes:[scene('one'),scene('two')],timeline:clips});
  const before=await f.native(legacy.id),posts=()=>f.requests.filter(row=>row.method==='POST').length;
  const opened=await call(f.tools,'project_get',{environmentId:'env',projectId:legacy.id});assert.equal(opened.scenes.total,2);assert.equal(opened.timeline.total,2);
  const count=posts();
  for(const [name,args] of [['project_save',{...reference(legacy),name:'Changed'}],['project_duplicate',reference(legacy)],['project_generate',{...reference(legacy),sceneIds:['one']}],['take_remove',{...reference(legacy),sceneId:'one',promptId:'unused'}]]){
    await assert.rejects(call(f.tools,name,args),{statusCode:409});
  }
  assert.equal(posts(),count,'rejected legacy edits never reach the mutation owner');
  for(const args of [{environmentId:'env',scenes:[scene('one'),scene('two')]},{environmentId:'env',timeline:clips},{environmentId:'env',clips:[{id:'bin',source:{kind:'asset',assetId:'video-one'}}]},{environmentId:'env',scenes:[scene('one',{continuation:{timelineId:'a'}})]}])await assert.rejects(call(f.tools,'project_create',args));
  assert.equal(posts(),count,'no new Arrange record is submitted');
  await call(f.tools,'project_export',{...reference(legacy),target:'sequence',format:'mp4'});const exported=await settled(f,legacy.id);
  assert.deepEqual(exported.scenes,before.scenes);assert.deepEqual(exported.timeline,before.timeline);assert.deepEqual(f.mediaCalls.find(row=>row[0]==='export')[2].clips.map(row=>row.source),before.timeline.map(row=>row.source));
  const receipt=exported.exports[0];await call(f.tools,'export_save_default',{...reference(exported),exportId:receipt.id});
  await f.restart();assert.deepEqual((await f.native(legacy.id)).timeline,before.timeline);
});

test('native motion assistant compiles actual schemas, preserves settings and never exposes raw execution graphs',async t=>{
  const posted=[],events=[],schemas=videoPromptFixtureSchemas();
  const service=createComfyVideoPromptService({getEnvironment:environmentId=>({id:environmentId}),request:async()=>schemas,check:async()=>({connection:'connected'}),sources:{async get(env,sourceId){if(sourceId!=='source-1')throw Object.assign(Error('Unknown source'),{statusCode:404});},async upload(env,sourceId){events.push([env,sourceId]);return'awiw_video_inputs/source.png';}},submit:async(env,body)=>{posted.push(structuredClone(body));return{job:{promptId:'motion-one',origin:'composer-video-prompt',status:'queued'}};},getJob:async(env,id)=>({environmentId:env,promptId:id,origin:'composer-video-prompt',status:'complete',suggestion:'The camera follows a walking subject.'}),cancelJob:async(env,id)=>({requested:true,job:{environmentId:env,promptId:id,status:'canceled'}})});
  t.after(()=>service.close());const tools=toolsFor({async request(request){const response=await service.handle({...request,method:request.method||'GET'});assert.ok(response);return response.data;}}),settings=videoPromptFixtureSettings();
  assert.equal((await call(tools,'prompt_assist_catalog',{environmentId:'studio'})).ready,true);
  const prepared=await call(tools,'prompt_assist_prepare',{environmentId:'studio',settings});assert.equal(prepared.graph,undefined);assert.equal(prepared.prompt,undefined);assert.equal(posted.length,0);
  const generated=await call(tools,'prompt_assist_generate',{environmentId:'studio',settings});assert.equal(generated.job.promptId,'motion-one');assert.equal(posted.length,1);assert.deepEqual(posted[0].promptAssist.settings,settings);assert.equal(generated.graph,undefined);
  assert.match((await call(tools,'prompt_assist_get',{environmentId:'studio',promptId:'motion-one'})).suggestion,/camera/);
  await assert.rejects(call(tools,'prompt_assist_generate',{environmentId:'studio',settings:{...settings,sourceId:'foreign'}}),{statusCode:404});assert.equal(posted.length,1);assert.equal(events.length,2);
});

test('native Video image sources persist actual registered image bytes and enforce cached-source environment ownership across restart',async t=>{
  const directory=await ensureDevelopmentDirectory(workspaceRoot,'mcp-composer-management-2026-10-19','tests',randomUUID());
  const png=await sharp({create:{width:48,height:32,channels:3,background:'#445566'}}).png().toBuffer(),reads=[],uploads=[];
  const options={directory,getEnvironment:id=>({id}),request:async(env,path,body)=>{uploads.push([env,path,body]);throw Error('Preparing a source must not contact Comfy');},readGalleryImage:async assetId=>{reads.push(assetId);if(assetId!=='image-one')throw Object.assign(Error('Unknown asset'),{statusCode:404});return{buffer:png,name:'Existing image.png'};},readJobFile:async(env,promptId,fileIndex)=>{if(env!=='env'||promptId!=='image-job'||fileIndex!==0)throw Object.assign(Error('Foreign generated image'),{statusCode:404});return{buffer:png,name:'Generated image.png'};}};
  let owner=await createComfyVideoSources(options);const tools=toolsFor({async request(request){const response=await owner.handle({...request,method:request.method||'GET'});assert.ok(response);return response.data;}});
  t.after(async()=>{await owner.close();await assertUnlinkedPath(workspaceRoot,directory);await rm(directory,{recursive:true,force:true});});
  const created=await call(tools,'source_prepare',{environmentId:'env',assetId:'image-one'});assert.equal(created.width,48);assert.equal(created.height,32);assert.match(created.id,/^edit_/);assert.deepEqual((await owner.read('env',created.id)).buffer,png);
  await owner.close();owner=await createComfyVideoSources(options);assert.deepEqual(await call(tools,'source_prepare',{environmentId:'env',sourceId:created.id}),created);
  await assert.rejects(call(tools,'source_prepare',{environmentId:'other',sourceId:created.id}),{statusCode:404});
  const generated=await call(tools,'source_prepare',{environmentId:'env',promptId:'image-job',fileIndex:0});assert.notEqual(generated.id,created.id);assert.deepEqual((await owner.read('env',generated.id)).buffer,png);
  await assert.rejects(call(tools,'source_prepare',{environmentId:'other',promptId:'image-job',fileIndex:0}),{statusCode:404});assert.deepEqual(reads,['image-one']);assert.equal(uploads.length,0);
});

test('single-scene ideas adapters preserve native context and normalized revision contract without an extra writer or retry loop',async()=>{
  const requests=[],input={environmentId:'env',projectId,sceneId:'one',recipeId:'minimax-h3',mode:'text',duration:10.04,includeAudio:false,language:'Korean',idea:'고양이가 창가로 걸어간다',prompt:''};
  const tools=toolsFor({async request(request){requests.push(structuredClone(request));const normalized=request.path.endsWith('/revisions')?normalizeVideoIdeasRevisionInput(request.body):normalizeVideoIdeasInput(request.body,{allowEmpty:request.path.endsWith('/runs')});return{run:{id:'writing-one',status:'queued',input:normalized}};}});
  for(const name of ['ideas_generate','ideas_prompt']){const response=await call(tools,name,input);assert.equal(response.run.input.projectId,projectId);assert.equal(response.run.input.sceneId,'one');assert.equal(response.run.input.idea,input.idea);assert.equal(response.run.input.includeAudio,false);}
  const revision={...input,baseRunId:'writing-one',candidateId:'candidate-one',instruction:'카메라를 고정해줘'};delete revision.idea;delete revision.prompt;
  const response=await call(tools,'ideas_revise',revision);assert.equal(response.run.input.operation,'revision');assert.equal(response.run.input.instruction,revision.instruction);
  assert.deepEqual(requests.map(row=>row.path),['/api/video/ideas/runs','/api/video/ideas/prompts','/api/video/ideas/revisions']);assert.equal(requests.length,3);
  await assert.rejects(call(tools,'ideas_generate',{...input,mode:'image'}),{statusCode:400});assert.equal(requests.length,4,'the native owner is the authority for model/context compatibility');
});

test('native Video result save uses exact existing local bytes and durable Gallery identity after a lost receipt and restart',async t=>{
  const directory=await ensureDevelopmentDirectory(workspaceRoot,'mcp-composer-management-2026-10-19','tests',randomUUID()),output=join(directory,'output');await mkdir(output);
  const filename='existing.mp4',file=join(output,filename);
  await promisify(execFile)(ffmpeg,['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=4','-t','0.5','-c:v','libx264','-pix_fmt','yuv420p','-threads','1',file],{windowsHide:true,timeout:10000});
  const bytes=await readFile(file);
  let gallery=await createGalleryService({dataDir:join(directory,'gallery'),preparationDelayMs:60000}),lost=true;
  const job={environmentId:'env',promptId:'native-one',origin:'composer-video',status:'complete',outputsFinalized:true,recipeId:draft.recipeId,settings:structuredClone(draft),files:[{filename,type:'output',url:'/api/native/video'}]};
  const create=()=>createComfyVideoJobAssets({getJob:async(env,id)=>env==='env'&&id==='native-one'?structuredClone(job):null,getOutputLocation:async()=>({browseable:true,root:output}),indexVideo:(...args)=>gallery.indexSavedFilm(...args),onRegistration:async(env,id,index,receipt)=>{job.assetRegistrations={...job.assetRegistrations,[index]:receipt};}});
  let owner=create();const tools=toolsFor({async request(request){const value=await owner.handle({...request,method:request.method||'GET'});assert.ok(value);if(lost){lost=false;throw Error('Lost receipt after actual native save');}return value.data;}});
  t.after(async()=>{await owner.close();await gallery.close();await assertUnlinkedPath(workspaceRoot,directory);await rm(directory,{recursive:true,force:true});});
  const args={environmentId:'env',promptId:'native-one',fileIndex:0};await assert.rejects(call(tools,'result_save',args),/Lost receipt/);const assetId=job.assetRegistrations[0].assetId;assert.ok(assetId);assert.equal(gallery.listImages({mediaType:'video'}).total,1);
  await owner.close();await gallery.close();gallery=await createGalleryService({dataDir:join(directory,'gallery'),preparationDelayMs:60000});owner=create();const repeated=await call(tools,'result_save',args);assert.equal(repeated.assetId,assetId);assert.equal(gallery.listImages({mediaType:'video'}).total,1);assert.deepEqual((await gallery.detail(assetId)).videoGeneration.settings,draft);assert.deepEqual(await readFile(file),bytes);
  job.purpose='director-shot';await assert.rejects(call(tools,'result_save',args),{statusCode:404});assert.equal(gallery.listImages({mediaType:'video'}).total,1);
});

for(const[era,mode]of[['legacy','legacy'],['modern',{pin:'2026-07-28'}]])test(`Video ${era} SDK discovers native tools, preserves save revisions and gates exact file actions`,async t=>{
  const f=await fixture(t),client=new Client({name:'native-video-owner-fixture',version:'1'},{versionNegotiation:{mode}}),servers=[];
  const pending=[],http={async request(request,options){if(request.path==='/api/mcp/operations/request'){pending.push(request.body);return{operationId:request.body.operationId,status:'pending',executed:false};}return f.http.request(request,options);}};
  const createServer=()=>{const server=createAwiwMcpServer({http,profile:'partner',capabilities:['app-use'],connectionLabel:'Video owner fixture'});servers.push(server);return server;};let handler;
  t.after(async()=>{await client.close();await handler?.close();await Promise.allSettled(servers.map(server=>server.close()));});
  if(era==='legacy'){const[ct,st]=InMemoryTransport.createLinkedPair();await createServer().connect(st);await client.connect(ct);}else{handler=createMcpHandler(createServer,{legacy:'reject',responseMode:'json'});await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp-image'),{fetch:async(url,init)=>handler.fetch(new Request(url,init))}));}
  const names=[];let cursor;
  do {const page=await client.listTools(cursor?{cursor}:{});names.push(...page.tools.map(row=>row.name));cursor=page.nextCursor;}while(cursor);
  assert.ok(names.includes('awiw_app_video_project_get'),'root must integrate createAppVideoTools for SDK proof');
  const invoke=async(name,args)=>{const response=await client.callTool({name:'awiw_app_video_'+name,arguments:args});assert.notEqual(response.isError,true,JSON.stringify(response));return response.structuredContent.data;};
  const created=await invoke('project_create',{environmentId:'env',name:'SDK work',scenes:[scene('one')]});const opened=await invoke('project_get',{environmentId:'env',projectId:created.id});assert.deepEqual(opened.scenes.items[0].settings,draft);
  const saved=await invoke('project_save',{...reference(created),name:'SDK saved'});assert.equal(saved.revision,created.revision+1);
  const conflict=await client.callTool({name:'awiw_app_video_project_save',arguments:{...reference(created),name:'stale'}});assert.equal(conflict.isError,true);assert.equal((await f.native(created.id)).name,'SDK saved');
  const response=await invoke('project_delete',{approvalRequestId:randomUUID(),arguments:reference(saved)});assert.equal(response.status,'pending');assert.equal(pending.length,1);assert.equal((await f.native(created.id)).deletedAt,null,'tool request cannot approve its own deletion');assert.deepEqual(pending[0].input,reference(saved));
});
