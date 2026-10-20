import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { createAppNativeComposerTools } from '../mcp/app-native-composer-tools.mjs';
import { createComposerTools } from '../mcp/composer-tools.mjs';
import { nativeImageCatalog, nativeImageJob, nativeSourcePage, nativeEditJob, nativeAiRun, nativeAiStatus, nativeVoiceRun } from '../mcp/native-composer-projections.mjs';
import { nativeEditRequestSchema, nativeImageSettingsSchema } from '../backend/native-composer-contracts.mjs';
import { appOperationEffect } from '../mcp/app-operation-policy.mjs';
import { createComfyImageMcp } from '../backend/comfy-image-mcp.mjs';

const environmentId='env', requestId='11111111-1111-4111-8111-111111111111', runId='22222222-2222-4222-8222-222222222222';
const sourceId='edit_33333333-3333-4333-8333-333333333333', common={environmentId};
const image={recipeId:'krea2-turbo',prompt:'A green forest'};
const voice={requestId,kind:'stt',sourceId:runId,settings:{language:'Korean'}};
const inputs={
  image_advanced_catalog:common,image_advanced_prepare:{...common,settings:image},image_advanced_generate:{...common,requestId,settings:image},image_advanced_request_get:{...common,requestId},image_advanced_save:{...common,requestId,fileIndex:0},
  image_edit_native_catalog:common,image_edit_resources:{...common,engine:'native-inpaint'},image_edit_source_prepare:{...common,source:{assetId:'image_original'}},image_edit_cache_transfer:{...common,sourceId},image_edit_region_preview:{...common,sourceId,operation:'modify',maskId:'mask_fixture'},image_edit_segment:{...common,sourceId,points:[{x:1,y:1,label:1}]},image_edit_guide_prepare:{...common,sourceId,mode:'grayscale'},
  image_edit_native_generate:{...common,requestId,settings:{sourceId,engine:'native-inpaint',operation:'modify',maskId:'mask_fixture',replacementPrompt:'A green cup'}},image_edit_native_request_get:{...common,requestId},image_edit_native_job_get:{...common,promptId:'native_job'},image_edit_native_save:{...common,requestId},image_edit_native_result_save:{...common,requestId,promptId:'native_job'},
  image_edit_prompt_status:common,image_edit_prompt_prepare:{...common,sourceId,operation:'modify',replacementPrompt:'초록색으로 바꿔줘'},image_edit_analysis_status:common,image_edit_analyze:{...common,sourceId},image_edit_analysis_get:{...common,runId:'edit_guidance_fixture'},image_edit_analysis_cancel:{...common,runId:'edit_guidance_fixture'},
  image_remix_status:common,image_remix_analyze:{...common,sourceId},image_remix_start:{...common,sourceId,analysisId:'analysis_fixture',keep:['subject'],change:['composition','background','lighting','color','style','mood']},image_remix_get:{runId:'image_remix_fixture'},image_remix_cancel:{runId:'image_remix_fixture'},
  voice_native_catalog:{},voice_sources_list:{},voice_source_get:{sourceId:runId},voice_source_prepare:{source:{assetId:'image_audio'}},voice_native_generate:voice,voice_native_request_get:{requestId},voice_native_save:{requestId,text:'수정한 받아쓰기'},voice_runs_list:{},voice_run_get:{runId},voice_native_result_save:{requestId,runId,text:'직접 고친 문장'},voice_run_cancel:{runId},voice_setup_status:{},voice_setup_start:{kind:'tts',modelId:'qwen3-tts-custom-voice'},
  music_source_prepare:{...common,assetId:'image_original'},music_source_get:{...common,sourceId:'music_source_one'},
  music_native_result_save:{...common,promptId:'native_music',fileIndex:0},
};
test('every native App tool has strict serializable typed arguments, explicit effects and no legacy collisions',async()=>{
  const requests=[],tools=createAppNativeComposerTools({request:async request=>{requests.push(request);return {};}});
  assert.equal(tools.length,Object.keys(inputs).length);
  const legacy=new Set(createComposerTools({}).map(tool=>tool.name));
  for(const tool of tools){
    assert.ok(!legacy.has(tool.name)); assert.ok(tool.appEffect); assert.ok(tool.annotations);
    assert.doesNotThrow(()=>z.toJSONSchema(tool.inputSchema));
    const input=inputs[tool.name.slice(5)];assert.ok(input,tool.name);
    await tool.execute(input);
    assert.equal(requests.length,1,tool.name); const [request]=requests.splice(0);
    assert.match(request.path,/^\/api\//); assert.ok(!Object.keys(request.body||{}).some(key=>['path','url','workflow','graph','endpoint'].includes(key)));
    assert.equal(appOperationEffect(tool).confirmation,tool.name==='awiw_voice_setup_start'?'required':'none');
    await assert.rejects(tool.execute({...input,externalUrl:'https://example.invalid/upload'}));assert.equal(requests.length,0);
  }
});
test('native settings retain full supported processors, masks, references and reject paths/graphs',()=>{
  const settings={...image,width:3072,height:2048,generation:{steps:200,cfg:45,seed:99},loras:[{name:'style/watercolor.safetensors',strengthModel:.6,strengthClip:.8}],includeRefiner:true,refiner:{mode:'polish',strength:.3},includeUpscale:true,upscale:{target:'4k',tileSize:1024,tileOverlap:64},output:{format:'webp',quality:95,embedWorkflow:true}};
  assert.deepEqual(nativeImageSettingsSchema.parse(settings),settings);
  for(const value of [{...settings,output:{subfolder:'../elsewhere'}},{...settings,modelName:'C:\\private\\model.safetensors'},{...settings,loras:[{name:'../private'}]},{...settings,graph:{}}])assert.throws(()=>nativeImageSettingsSchema.parse(value));
  const guided={environmentId,requestId,settings:{sourceId,engine:'native-inpaint',operation:'modify',generationMode:'guided',replacementPrompt:'A green forest',structureGuide:{mode:'grayscale',guideId:'guide_one'}}};
  assert.equal(nativeEditRequestSchema.parse(guided).settings.generationMode,'guided');
  for(const extra of [{maskId:'mask_one'},{maskDataUrl:'data:image/png;base64,AAAA'},{feather:1},{engine:'flux3-reference-edit'}])assert.throws(()=>nativeEditRequestSchema.parse({...guided,settings:{...guided.settings,...extra}}));
  assert.throws(()=>nativeEditRequestSchema.parse({...guided,settings:{...guided.settings,generationMode:'masked',maskId:'mask_one',maskDataUrl:'data:image/png;base64,AAAA'}}));
  const masked={...guided,settings:{sourceId,operation:'modify',engine:'native-inpaint',maskId:'mask_one',replacementPrompt:'A green cup'}};
  for(const extra of [{engine:'flux3-reference-edit',controlStrength:.7},{controlStrength:0},{referenceSourceId:'reference_one'},{operation:'remove',structureGuide:{mode:'grayscale',guideId:'guide_one'}},{replacementPrompt:''},{structureGuide:{mode:'canny',guideId:'guide_one',lowThreshold:.8,highThreshold:.2}}])assert.throws(()=>nativeEditRequestSchema.parse({...masked,settings:{...masked.settings,...extra}}));
  assert.equal(nativeEditRequestSchema.parse({...masked,settings:{...masked.settings,contextPadding:null}}).settings.contextPadding,null);
});
test('native routes preserve source cache, ASR purpose, corrected text and exact native output index',async()=>{
  const requests=[],tools=createAppNativeComposerTools({request:async request=>{requests.push(request);return {};}}),call=async(name,input)=>{await tools.find(tool=>tool.name==='awiw_'+name).execute(input);return requests.pop();};
  assert.deepEqual((await call('voice_native_generate',{...voice,purpose:'reference'})).body,{...voice,purpose:'reference'});
  assert.deepEqual((await call('voice_native_save',inputs.voice_native_save)).body,inputs.voice_native_save);
  assert.deepEqual(await call('voice_runs_list',{offset:10,limit:7}),{path:'/api/voice/runs',query:{view:'summary',offset:10,limit:7}});
  assert.deepEqual(await call('music_native_result_save',inputs.music_native_result_save),{method:'POST',path:'/api/comfy/environments/env/music/jobs/native_music/asset',body:{fileIndex:0}});
  const source={promptId:'native_job',fileIndex:2,sourceEnvironmentId:'other'};
  assert.deepEqual((await call('image_edit_source_prepare',{environmentId,source})).body,source);
  const remix={runId:'remix_run',candidateId:'candidate_one'};
  assert.deepEqual((await call('image_advanced_generate',{...inputs.image_advanced_generate,remix})).body.remix,remix);
});
test('Voice setup approval preparation reads actual safe readiness before any setup call',async()=>{
  const requests=[],tool=createAppNativeComposerTools({request:async request=>{requests.push(request);return request.path.endsWith('catalog')?{tts:{ready:false,modelId:'qwen3-tts-custom-voice',path:'C:\\PRIVATE'},outputDirectory:'C:\\PRIVATE'}:{setup:{status:'idle',error:'PRIVATE'}};}}).find(tool=>tool.name==='awiw_voice_setup_start');
  const review=await tool.prepareApproval(inputs.voice_setup_start);
  assert.deepEqual(requests.map(row=>row.path),['/api/voice/catalog','/api/voice/setup']);assert.ok(requests.every(row=>!row.method));
  assert.doesNotMatch(JSON.stringify(review),/PRIVATE/);assert.deepEqual(review.intent,inputs.voice_setup_start);assert.equal(review.review.catalog.tts.ready,false);
  const count=requests.length;await assert.rejects(tool.prepareApproval({kind:'stt',modelId:'cosyvoice3-0.5b'}));assert.equal(requests.length,count);
});
test('native projections omit graphs, credentials, private filenames, masks and provider errors',()=>{
  const poison={path:'C:\\PRIVATE',outputPath:'C:\\PRIVATE',saveFolder:'C:\\PRIVATE',apiKey:'PRIVATE',token:'PRIVATE',runtime:{path:'C:\\PRIVATE'},error:'C:\\PRIVATE',prompt:{secret:'PRIVATE'},graph:{secret:'PRIVATE'},maskDataUrl:'data:image/png;base64,PRIVATE'};
  for(const value of [nativeEditJob({...poison,promptId:'job',status:'complete',settings:{...poison,sourceId,structureGuide:{guideId:'guide_one',mode:'canny',...poison}},result:{id:'result_one',...poison}},{environmentId}),nativeAiStatus({...poison,models:[{id:'vision',...poison}],groups:[{id:'managed',models:[{id:'vision',...poison}],...poison}]}),nativeAiRun({id:'analysis_one',...poison,analysis:{summary:'A clear image',...poison}}),nativeVoiceRun({id:runId,...poison,settings:{text:'hello',...poison},result:{text:'hello',...poison}})])assert.doesNotMatch(JSON.stringify(value),/PRIVATE|maskDataUrl|saveFolder|apiKey|"runtime"|"graph"/);
});
test('adversarial native catalog/job/source readbacks stay below the SDK result budget',()=>{
  const choices=Array.from({length:200},(_,i)=>'a'.repeat(970)+i+'.safetensors');
  const recipe={id:'fixture',name:'Fixture',modelFields:Object.fromEntries(['modelName','clipName1','clipName2','vaeName'].map(key=>[key,{choices,selected:choices[0]}])),modelChoices:choices,vaeChoices:choices};
  for(const recipeId of [undefined,'fixture']){
    const view=nativeImageCatalog({recipes:Array.from({length:32},(_,i)=>({...recipe,id:i?'fixture_'+i:'fixture'})),options:{loras:choices}},{environmentId,recipeId,choiceField:'modelName',choiceOffset:90,choiceLimit:100});
    assert.ok(Buffer.byteLength(JSON.stringify(view))<512000);if(recipeId){assert.equal(view.recipes[0].modelFields.modelName.choices.length,100);assert.equal(view.recipes[0].modelFields.modelName.choiceCount,200);}
    assert.deepEqual(nativeImageCatalog(view,{environmentId,recipeId,choiceField:'modelName',choiceOffset:90,choiceLimit:100}),view,'HTTP and SDK projections must not apply the page offset twice');
  }
  const job=nativeImageJob({settings:{...image,prompt:'한'.repeat(262144),negativePrompt:'글'.repeat(262144)},outputs:[]},{environmentId,requestId});
  assert.deepEqual(job.settings.truncatedFields,['prompt','negativePrompt']);assert.ok(Buffer.byteLength(JSON.stringify(job))<512000);
  const page=nativeSourcePage({items:Array.from({length:100},()=>({id:runId,referenceText:'음'.repeat(3000)})),total:100});
  assert.equal(page.items[0].referenceText,undefined);assert.ok(Buffer.byteLength(JSON.stringify(page))<512000);
});
test('advanced model catalog bounds its real HTTP DTO before client size limits and preserves full choice counts',async t=>{
  const choices=Array.from({length:2000},(_,i)=>'model_'+i+'a'.repeat(600)+'.safetensors'),owner=createComfyImageMcp({getEnvironment:()=>({id:environmentId}),images:{catalog:async()=>({recipes:[{id:'fixture',name:'Fixture',modelFields:{modelName:{choices,selected:choices[0]}},modelChoices:choices,vaeChoices:choices}],options:{loras:choices,output:{root:'PRIVATE'}}})}});t.after(()=>owner.close());
  const query={recipeId:'fixture',choiceField:'modelName',choiceOffset:'1200',choiceLimit:'30'};
  const reply=await owner.handle({method:'GET',path:'/api/comfy/environments/env/mcp-image-advanced/catalog',query});
  assert.ok(Buffer.byteLength(JSON.stringify(reply))<512000);assert.equal(reply.data.recipes[0].modelFields.modelName.choices[0],choices[1200]);assert.equal(reply.data.recipes[0].modelFields.modelName.choiceCount,2000);assert.doesNotMatch(JSON.stringify(reply),/PRIVATE/);
  const again=nativeImageCatalog(reply.data,{environmentId,...query,choiceOffset:1200,choiceLimit:30});assert.equal(again.recipes[0].modelFields.modelName.choices[0],choices[1200]);
  await assert.rejects(owner.handle({method:'GET',path:'/api/comfy/environments/env/mcp-image-advanced/catalog',query:{...query,choiceLimit:'2000'}}),{statusCode:400});
  await assert.rejects(owner.handle({method:'GET',path:'/api/comfy/environments/env/mcp-image/catalog',query}),{statusCode:400});
});
