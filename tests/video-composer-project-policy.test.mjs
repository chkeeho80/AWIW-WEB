import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import { assertVideoComposerCreate, assertVideoComposerAuthoring, videoComposerLegacyReadOnly, handleVideoComposerProjects } from '../backend/video-composer-project-policy.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath, workspaceRoot } from '../tools/development-paths.mjs';

const draft={recipeId:'ltx23',prompt:'A paper boat floats on a pond.',width:640,height:384,frames:49,fps:24};
const scene=id=>({id,name:id,settings:structuredClone(draft),random:false,candidates:[]});
const source={kind:'asset',assetId:'video-one'};
const single=()=>({scenes:[scene('one')],clips:[],timeline:[]});

test('classification follows authoring structure and preserves many generated takes as one video',()=>{
  const value=single();value.scenes[0].candidates=Array.from({length:30},(_,n)=>({promptId:'take-'+n}));
  assert.equal(videoComposerLegacyReadOnly(value),false);
  for(const patch of [{scenes:[scene('one'),scene('two')]},{timeline:[{source},{source}]},{clips:[{source},{source}]},{scenes:[{...scene('one'),continuation:{sceneId:'earlier'}}]},{scenes:[{...scene('one'),renderer:{engine:'h3-relay'}}]},{workspace:'music-video'},{musicVideo:{workId:'mv'}},{directorVerification:{required:true}}])assert.equal(videoComposerLegacyReadOnly({...value,...patch}),true);
});

test('single-video public authoring keeps one trim/audio source and exact recorded bin while rejecting replacement/assembly',()=>{
  const project={...single(),clips:[{id:'bin',name:'One video',source,sourceInfo:{revision:'v1',duration:5},addedAt:'old'}]};
  assert.doesNotThrow(()=>assertVideoComposerCreate({scenes:[scene('one')],timeline:[{id:'one',source,trimStart:1,trimEnd:3}]}));
  assert.doesNotThrow(()=>assertVideoComposerAuthoring(project,{scenes:[scene('one')],clips:[{id:'bin',name:'One video',source,sourceInfo:{revision:'v1'}}],timeline:[{id:'one',source,trimStart:2,trimEnd:4}],audioTrack:null}));
  for(const body of [{clips:[]},{clips:[{id:'bin',name:'One video',source,refreshSource:true}]},{scenes:[scene('other')]},{timeline:[{source},{source}]},{scenes:[{...scene('one'),continuation:{sceneId:'old'}}]}])assert.throws(()=>assertVideoComposerAuthoring(project,body),{code:'video_arrange_retired'});
  assert.throws(()=>assertVideoComposerAuthoring(project,{sceneIds:['other']},'generate'),{code:'video_arrange_retired'});
});

test('malformed public authoring stays a validation error instead of a server error',()=>{
  for(const body of [null,[],{scenes:[null]},{scenes:'scene'},{clips:[null]},{clips:{}},{timeline:[null]},{timeline:{}}]){
    assert.throws(()=>assertVideoComposerCreate(body),{statusCode:400});
    assert.throws(()=>assertVideoComposerAuthoring(single(),body),{statusCode:400});
  }
});

test('public bridge blocks edits but forwards legacy reading, stop and delivery to the unchanged owner',async()=>{
  const legacy={...single(),scenes:[scene('one'),scene('two')]},calls=[];
  const owner={async get(){return legacy;},async handle(request){calls.push(request);return{data:'owner'};}};
  const base='/api/comfy/environments/env/video/projects';
  for(const action of ['save','duplicate','generate','takes/remove'])await assert.rejects(handleVideoComposerProjects(owner,{method:'POST',path:base+'/work/'+action,body:{revision:1}}),{code:'video_arrange_retired'});
  await assert.rejects(handleVideoComposerProjects(owner,{method:'POST',path:base,body:{scenes:[scene('one'),scene('two')]}}),{code:'video_arrange_retired'});
  assert.equal(calls.length,0);
  for(const [method,suffix]of[['GET','/work'],['POST','/work/stop'],['POST','/work/export'],['POST','/work/exports/export/save'],['POST','/work/exports/export/cancel']])assert.deepEqual(await handleVideoComposerProjects(owner,{method,path:base+suffix,body:{revision:1}}),{data:'owner'});
  assert.equal(calls.length,5);
});

test('actual Comfy HTTP boundary is single-video while trusted project methods and persisted legacy records remain multi-scene',async t=>{
  const parent=await ensureDevelopmentDirectory(workspaceRoot,'tests','arrange-retirement'),directory=await mkdtemp(join(parent,'http-'));
  const service=await createComfyService({dataDir:directory});
  t.after(async()=>{await service.close();await assertUnlinkedPath(workspaceRoot,directory);await rm(directory,{recursive:true,force:true});});
  const env=(await service.handle({method:'POST',path:'/api/comfy/environments',body:{name:'Isolated fixture',url:'http://127.0.0.1:8188'}})).data;
  const owner=service.videos.projects,base=`/api/comfy/environments/${env.id}/video/projects`;
  const legacy=await owner.create(env.id,{name:'Existing saved sequence',scenes:[scene('one'),scene('two')]});
  await assert.rejects(service.handle({method:'POST',path:base,body:{scenes:[scene('one'),scene('two')]}}),{code:'video_arrange_retired'});
  for(const body of [null,{clips:[null]},{scenes:[null]},{timeline:[null]}])await assert.rejects(service.handle({method:'POST',path:base,body}),{statusCode:400});
  for(const action of ['save','duplicate','generate','takes/remove'])await assert.rejects(service.handle({method:'POST',path:base+'/'+legacy.id+'/'+action,body:{revision:legacy.revision,sceneIds:['one'],sceneId:'one',promptId:'unused'}}),{code:'video_arrange_retired'});
  const opened=(await service.handle({method:'GET',path:base+'/'+legacy.id})).data;assert.deepEqual(opened.scenes,legacy.scenes);assert.equal(opened.revision,legacy.revision);
  const updated=await owner.save(env.id,legacy.id,{revision:legacy.revision,name:'Trusted owner retains its contract'});assert.equal(updated.scenes.length,2);
  const created=(await service.handle({method:'POST',path:base,body:{scenes:[scene('single')]}})).data;
  const saved=(await service.handle({method:'POST',path:base+'/'+created.id+'/save',body:{revision:created.revision,name:'Single saved',scenes:[scene('single')],clips:[],timeline:[]}})).data;
  assert.equal(saved.name,'Single saved');assert.equal(saved.scenes.length,1);
});
