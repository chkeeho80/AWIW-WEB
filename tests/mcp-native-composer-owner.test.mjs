import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import sharp from 'sharp';
import { ensureDevelopmentDirectory, assertUnlinkedPath } from '../tools/development-paths.mjs';
import { createAppNativeComposerTools } from '../mcp/app-native-composer-tools.mjs';
import { createComfyImageService } from '../backend/comfy-image-service.mjs';
import { createComfyImageMcp } from '../backend/comfy-image-mcp.mjs';
import { createComfyImageEditService } from '../backend/comfy-image-edit-service.mjs';
import { createMcpImageEditSave } from '../backend/mcp-image-edit-save.mjs';
import { createMcpComposers } from '../backend/mcp-composers.mjs';
import { createVoiceService } from '../backend/voice-service.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';
import { createImageEditPromptAssistService } from '../backend/image-edit-prompt-assist.mjs';
import { createComfyVideoJobAssets } from '../backend/comfy-video-job-assets.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { createImageEditGuidanceService } from '../backend/image-edit-guidance.mjs';
import { createImageRemixService } from '../backend/image-remix.mjs';

const environmentId='env',requestId='11111111-1111-4111-8111-111111111111';
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const finalizers=new Map();
const cleanup=(folder,fn)=>finalizers.get(folder).push(fn);
async function directory(t){const base=await ensureDevelopmentDirectory(process.cwd(),'mcp-composer-management-2026-10-19','isolated');const folder=await fs.mkdtemp(path.join(base,'native-'));finalizers.set(folder,[]);t.after(async()=>{for(const fn of finalizers.get(folder).toReversed())await fn();finalizers.delete(folder);await assertUnlinkedPath(base,folder);await fs.rm(folder,{recursive:true});assert.equal(await fs.stat(folder).then(()=>true,error=>error.code==='ENOENT'?false:Promise.reject(error)),false);});return folder;}
async function toolsFor(owners){const requests=[];return {requests,tools:createAppNativeComposerTools({async request(request){requests.push(structuredClone(request));for(const owner of owners()){const result=await owner?.handle?.({...request,method:request.method||'GET',query:request.query||{}});if(result)return result.data;}throw new Error('Unhandled native fixture route '+request.path);}})};}
async function call(f,name,input){const tool=f.tools.find(tool=>tool.name==='awiw_'+name);assert.ok(tool,name);return tool.execute(input);}
const png=(width=128,height=128,background={r:30,g:90,b:160,alpha:.6})=>sharp({create:{width,height,channels:4,background}}).png().toBuffer();
const wav=()=>{const value=Buffer.alloc(44+1600);value.write('RIFF');value.writeUInt32LE(value.length-8,4);value.write('WAVEfmt ',8);value.writeUInt32LE(16,16);value.writeUInt16LE(1,20);value.writeUInt16LE(1,22);value.writeUInt32LE(8000,24);value.writeUInt32LE(16000,28);value.writeUInt16LE(2,32);value.writeUInt16LE(16,34);value.write('data',36);value.writeUInt32LE(1600,40);return value;};
async function terminal(get){const deadline=Date.now()+5000;while(Date.now()<deadline){const value=await get();if(!['submitting','queued','running'].includes(value.status)){assert.equal(value.status,'complete',JSON.stringify(value));return value;}await pause(2);}assert.fail('Fixture did not complete.');}

test('advanced image uses the real native compiler, retains LoRA/refiner/upscale/output and stable save across restart',async t=>{
  const folder=await directory(t),output=path.join(folder,'output'),statePath=path.join(folder,'jobs.json');await fs.mkdir(path.join(output,'MCP Images'),{recursive:true});await fs.writeFile(path.join(output,'MCP Images','image.webp'),await sharp(await png()).webp().toBuffer());
  let state={jobs:[]},mcp;const submitted=[],indexed=[],remixes=[];const schemas=imageFixtureSchemas(),snapshot=imageFixtureSnapshot();
  const getEnvironment=id=>{assert.equal(id,environmentId);return {id,url:'http://localhost:8188'};},persist=()=>fs.writeFile(statePath,JSON.stringify(state));
  const images=createComfyImageService({getEnvironment,check:async()=>({connection:'connected'}),request:async(_,route)=>route==='object_info'?schemas:snapshot,
    resolveRemixProvenance:async(env,reference,prompt)=>{remixes.push({env,reference,prompt});return {runId:reference.runId,candidateId:reference.candidateId};},
    submit:async(_,body)=>{assert.ok(body.jobReservation);await body.assertExecutionAdmission();assert.equal(JSON.parse(await fs.readFile(statePath,'utf8')).jobs[0].mcpImageDispatchPrepared,true);submitted.push(body);Object.assign(body.jobReservation,{promptId:'native_image',status:'complete',outputsFinalized:true,settings:body.image.settings,recipeId:body.image.recipeId,files:[{filename:'image.webp',subfolder:'MCP Images',kind:'images',type:'output'}]});await persist();return {prompt_id:'native_image'};},
    getJob:async(_,id)=>state.jobs.find(job=>job.promptId===id),listJobs:async()=>({items:[]})});
  const options={images,getEnvironment,getState:()=>state,saveState:persist,getOutputLocation:async()=>({root:output,browseable:true}),indexImage:async(file,options)=>{indexed.push({file,options});return {assetId:'image_native',sourceId:'source_native'};}};
  mcp=createComfyImageMcp(options);cleanup(folder,()=>mcp.close());const f=await toolsFor(()=>[mcp]);
  const settings={recipeId:'sdxl-checkpoint',prompt:'A watercolor forest',width:1024,height:1024,modelName:'sdxl.safetensors',generation:{seed:42,steps:25,cfg:6,sampler:'heun',scheduler:'normal'},loras:[{name:'watercolor.safetensors',strengthModel:.7,strengthClip:.4}],includeRefiner:true,refiner:{mode:'polish',strength:.3},includeUpscale:true,upscale:{target:'2k',tileSize:1024,tileOverlap:64},output:{format:'webp',quality:94,embedWorkflow:true}};
  const catalog=await call(f,'image_advanced_catalog',{environmentId,recipeId:settings.recipeId,choiceField:'loras'});assert.ok(catalog.options.loras.includes('watercolor.safetensors'));assert.equal(catalog.recipes[0].optionalRefiner,true);assert.equal(catalog.recipes[0].optionalUpscale,true);
  const prepared=await call(f,'image_advanced_prepare',{environmentId,settings});assert.equal(prepared.prepared,true);assert.equal(submitted.length,0);assert.equal(prepared.settings.output.format,'webp');
  const input={environmentId,requestId,settings,remix:{runId:'image_remix_one',candidateId:'candidate_one'}};
  const generated=await call(f,'image_advanced_generate',input);assert.equal(generated.status,'complete');assert.equal(submitted.length,1);assert.equal(generated.settings.loras[0].strengthModel,.7);assert.deepEqual(generated.settings.remix,input.remix);
  const types=Object.values(submitted[0].prompt).map(row=>row.class_type);for(const name of ['LoRAStudio','ImageRefiner','UpscaleStudio'])assert.ok(types.includes('Anythingwhatiwant_'+name),name);
  assert.equal(submitted[0].image.settings.output.format,'webp');assert.equal(submitted[0].image.settings.output.subfolder,'MCP Images');assert.equal(remixes.length,1);
  const saved=await call(f,'image_advanced_save',{environmentId,requestId,fileIndex:0});assert.equal(saved.asset.assetId,'image_native');
  await mcp.close();state=JSON.parse(await fs.readFile(statePath,'utf8'));mcp=createComfyImageMcp(options);
  assert.equal((await call(f,'image_advanced_generate',input)).promptId,'native_image');assert.equal(submitted.length,1);
  assert.equal((await call(f,'image_advanced_request_get',{environmentId,requestId})).asset.assetId,'image_native');
  await assert.rejects(mcp.get(environmentId,requestId),{statusCode:404});await assert.rejects(mcp.generate(environmentId,{requestId:randomUUID(),settings}),{statusCode:400});
  await assert.rejects(call(f,'image_advanced_generate',{...input,remix:{...input.remix,candidateId:'changed'}}),{statusCode:409});
});

test('cached native edit sources, masks, guides and guided generation keep existing admission and exact materialized save',async t=>{
  const folder=await directory(t),original=await png(),originalBefore=Buffer.from(original),native=[],submissions=[],saves=[];const {schemas,snapshot}=imageEditFixture({nativeInpaint:true});
  const getEnvironment=id=>{assert.ok(['env','other'].includes(id));return {id,url:'http://localhost:8188'};};
  const jobFor=(env,id)=>{const job=native.find(job=>job.environmentId===env&&job.promptId===id);if(!job)throw fail(404,'Not found');return job;};
  const persist=()=>fs.writeFile(path.join(folder,'native.json'),JSON.stringify(native));
  const aiState=()=>({status:'ready',selectedModelIds:['vision'],runtime:{installed:true,path:'PRIVATE'},models:[{id:'vision',name:'Fixture vision',installed:true,bytes:1024,vision:{installed:true,bytes:1024}}]});
  const aiCalls=[];let edits;const assist=createImageEditPromptAssistService({getEnvironment,readPromptContext:(env,body)=>edits.readPromptContext(env,body),readMemory:()=>({freeBytes:32*1024**3,totalBytes:64*1024**3}),runtime:{status:async()=>aiState(),generate:async input=>{aiCalls.push(input);return {replacementPrompt:'A green ceramic cup',scenePrompt:''};}}});cleanup(folder,()=>assist.close());
  edits=await createComfyImageEditService({directory:path.join(folder,'edits'),getEnvironment,check:async()=>({connection:'connected'}),request:async(_,route,options)=>{if(route==='object_info')return schemas;if(route==='anythingwhatiwant/model-studio')return snapshot;if(route==='upload/image')return {name:options.formData.get('image').name,subfolder:'awiw_edits',type:'input'};throw Error(route);},
    readGalleryImage:async id=>{assert.equal(id,'image_original');return {buffer:original,name:'Original.png'};},promptAssist:()=>assist,
    submit:async(env,body)=>{if(body.jobReservation){await body.assertExecutionAdmission();assert.equal(JSON.parse(await fs.readFile(path.join(folder,'native.json'),'utf8')).find(job=>job.requestId===body.jobReservation.requestId).mcpComposerDispatchPrepared,true);}const job=body.jobReservation||{environmentId:env.id};if(!native.includes(job))native.push(job);Object.assign(job,{environmentId:env.id,promptId:'native_edit_'+native.indexOf(job),purpose:body.image.purpose,edit:body.image.edit,status:'complete',outputsFinalized:true,settings:body.image.settings,files:[{filename:'edit.png',type:'output'}]});submissions.push(body);await persist();return {prompt_id:job.promptId};},
    getJob:jobFor,readJobFile:async()=>({buffer:await png(128,128,{r:190,g:40,b:20,alpha:1}),name:'Edited.png'})});cleanup(folder,()=>edits.close());
  const saver=await createMcpImageEditSave({outputDirectory:path.join(folder,'output'),imageEdits:edits,indexImageAsset:async(file)=>{saves.push(file);return {assetId:'image_edited',sourceId:'source_edited'};}});cleanup(folder,()=>saver.close());
  let composers;const admission={reserve:async input=>{const row={environmentId:input.environmentId,requestId:input.requestId,requestFingerprint:input.fingerprint,mcpComposerKind:input.kind};native.push(row);await persist();return row;},persist,find:async input=>native.find(row=>row.environmentId===input.environmentId&&row.requestId===input.requestId&&row.mcpComposerKind===input.kind)};
  const analysis={summary:'An object stands on a clear background.',subjects:{personVisible:false,poseUsable:false,poseEvidence:''},recommendations:[{method:'modify',reason:'An isolated object permits a focused edit.'},{method:'grayscale',reason:'The outline may guide a new image.'}],cautions:[]};
  const guidance=createImageEditGuidanceService({getEnvironment,readSourceImage:edits.readSourceImage,readMemory:()=>({freeBytes:32*1024**3,totalBytes:64*1024**3}),runtime:{status:async()=>aiState(),generate:async()=>analysis}});cleanup(folder,()=>guidance.close());
  const options={directory:path.join(folder,'journal'),imageEdit:{...edits,save:saver.save},nativeAdmission:admission};composers=await createMcpComposers(options);cleanup(folder,()=>composers.close());const f=await toolsFor(()=>[assist,guidance,edits,composers]);
  const source=await call(f,'image_edit_source_prepare',{environmentId,source:{assetId:'image_original'}});assert.equal(source.width,128);
  const mask=Buffer.alloc(128*128);for(let y=40;y<80;y++)for(let x=40;x<80;x++)mask[y*128+x]=255;
  const maskDataUrl='data:image/png;base64,'+(await sharp(mask,{raw:{width:128,height:128,channels:1}}).png().toBuffer()).toString('base64');
  const preview=await call(f,'image_edit_region_preview',{environmentId,sourceId:source.id,maskDataUrl,operation:'modify',maskExpansion:0,feather:0,contextPadding:32});assert.ok(preview.mask.id);assert.ok(preview.crop.width>0);
  const guide=await call(f,'image_edit_guide_prepare',{environmentId,sourceId:source.id,mode:'grayscale'});assert.ok(guide.guide.id);
  const transfer=await call(f,'image_edit_cache_transfer',{environmentId:'other',sourceEnvironmentId:environmentId,sourceId:source.id,maskId:preview.mask.id,guideId:guide.guide.id});assert.ok(transfer.source.id);assert.ok(transfer.mask.id);assert.ok(transfer.guide.id);
  const analyze=await call(f,'image_edit_analyze',{environmentId,sourceId:source.id,language:'en'});const observed=await terminal(()=>call(f,'image_edit_analysis_get',{environmentId,runId:analyze.id}));assert.equal(observed.analysis.summary,analysis.summary);assert.equal(observed.analysis.subjects.personVisible,false);
  const originalInstruction={sourceId:source.id,engine:'native-inpaint',operation:'modify',replacementPrompt:'초록색 컵으로 바꿔줘',maskId:preview.mask.id,maskExpansion:0,feather:0,contextPadding:32};
  const prepared=await call(f,'image_edit_prompt_prepare',{environmentId,...originalInstruction});assert.equal(prepared.method,'local-ai-vision');assert.equal(prepared.prepared.replacementPrompt,'A green ceramic cup');assert.equal(aiCalls.length,1);assert.equal(aiCalls[0].cpuOnly,true);
  const settings={...originalInstruction,preparedId:prepared.preparedId,seed:12,steps:40};
  const generated=await call(f,'image_edit_native_generate',{environmentId,requestId,settings});assert.equal(generated.status,'complete');assert.equal(generated.settings.sourceId,source.id);assert.equal(generated.settings.maskId,preview.mask.id);
  const result=await call(f,'image_edit_native_job_get',{environmentId,promptId:generated.nativeId});assert.ok(result.result.id);
  const actual=await edits.readSourceImage(environmentId,result.result.id);await call(f,'image_edit_native_save',{environmentId,requestId});assert.deepEqual(await fs.readFile(saves[0]),actual.buffer);
  await composers.close();composers=await createMcpComposers(options);assert.equal((await call(f,'image_edit_native_request_get',{environmentId,requestId})).asset.assetId,'image_edited');
  await assert.rejects(composers.get('image-edit',environmentId,requestId),{statusCode:404});
  const guidedId=randomUUID(),guided={sourceId:source.id,generationMode:'guided',engine:'native-inpaint',operation:'modify',replacementPrompt:'A blue ceramic cup on a wooden table',structureGuide:{mode:'grayscale',guideId:guide.guide.id},seed:42,steps:40};
  const generatedGuide=await call(f,'image_edit_native_generate',{environmentId,requestId:guidedId,settings:guided});assert.equal(generatedGuide.status,'complete');assert.equal(submissions.at(-1).image.purpose,'guided');assert.ok(submissions.at(-1).jobReservation);assert.equal(generatedGuide.settings.structureGuide.guideId,guide.guide.id);
  assert.deepEqual(original,originalBefore);assert.equal(submissions.length,2);
  await assert.rejects(call(f,'image_edit_native_generate',{environmentId,requestId:randomUUID(),settings:{...guided,sourceId:transfer.source.id}}),{statusCode:404});
});

test('native remix tools use the existing analysis/candidate owner and retain exact provenance after restart',async t=>{
  const folder=await directory(t),buffer=await png();let owner;const sourceId='edit_33333333-3333-4333-8333-333333333333';
  const traits={subject:'A ceramic cup',composition:'A centered composition',background:'a plain room',lighting:'Soft window light',color:'a green and white palette',style:'realistic photography',mood:'a peaceful atmosphere'};
  const analysis={prompt:'A ceramic cup in A centered composition in a plain room. Soft window light creates a green and white palette in realistic photography with a peaceful atmosphere.',traits};
  const candidates=[
    {title:'Night',summary:'Blue moonlit cup',positivePrompt:'A ceramic cup in A centered composition in an observatory with blue moonlight and a silver palette. Distant mountains and midnight stars produce an intriguing mood in realistic photography.'},
    {title:'Garden',summary:'Sunlit garden cup',positivePrompt:'A ceramic cup in A centered composition in a green garden under golden afternoon sunlight, with colorful flowers and warm orange accents forming a cheerful atmosphere in realistic photography.'},
    {title:'Studio',summary:'Geometric studio cup',positivePrompt:'A ceramic cup in A centered composition surrounded by geometric pink and yellow blocks. Bright studio lamps and crisp purple shadows create a playful energetic atmosphere in realistic photography.'},
  ];
  const keep=['subject','composition','style'],change=['background','lighting','color','mood'];let calls=0;
  const options={dataDir:path.join(folder,'remix'),readSourceImage:async(env,id)=>{assert.equal(env,environmentId);assert.equal(id,sourceId);return {buffer,name:'Original.png'};},runtime:{status:async()=>({ready:true,status:'ready',selectedModelIds:['vision'],runtime:{installed:true,path:'PRIVATE'},models:[{id:'vision',name:'Fixture vision',installed:true,vision:{installed:true}}]}),generate:async()=>{calls++;return calls===1?analysis:{candidates:candidates.map(candidate=>({...candidate,keep,change}))};}}};
  owner=await createImageRemixService(options);cleanup(folder,()=>owner.close());const f=await toolsFor(()=>[owner]);
  const queued=await call(f,'image_remix_analyze',{environmentId,sourceId});const analyzed=await terminal(()=>call(f,'image_remix_get',{runId:queued.id}));assert.equal(analyzed.analysis.prompt,analysis.prompt);
  const started=await call(f,'image_remix_start',{environmentId,sourceId,analysisId:analyzed.id,keep,change});const remixed=await terminal(()=>call(f,'image_remix_get',{runId:started.id}));assert.equal(remixed.candidates.length,3);assert.equal(calls,2);
  const candidate=remixed.candidates[0];const provenance=owner.resolveProvenance(environmentId,{runId:remixed.id,candidateId:candidate.id},candidate.positivePrompt);assert.equal(provenance.source.id,sourceId);assert.equal(provenance.candidate.positivePrompt,candidate.positivePrompt);
  await owner.close();owner=await createImageRemixService(options);const recovered=await call(f,'image_remix_get',{runId:remixed.id});assert.deepEqual(recovered.candidates,remixed.candidates);assert.equal(calls,2);assert.doesNotMatch(JSON.stringify(await call(f,'image_remix_status',{environmentId})),/PRIVATE|"runtime"/);
});

test('Voice cached reference ASR, corrected transcript, Cosy generation and native saves reuse the real owner across restart',async t=>{
  const folder=await directory(t),audio=path.join(folder,'reference.wav');await fs.writeFile(audio,wav());let voice,composers;const transcribed=[],synthesized=[],saved=[],indexed=[];let loseSave=true;
  const runtime={inspect:async()=>({tts:{ready:true,modelId:'qwen3-tts-custom-voice'},cosy:{ready:true,modelId:'cosyvoice3-0.5b'},stt:{ready:true,modelId:'qwen3-asr-0.6b'}}),synthesize:async input=>{synthesized.push(input);await fs.writeFile(input.outputPath,wav());return {outputPath:input.outputPath,duration:1,sampleRate:24000,samples:24000,modelId:input.modelId};},transcribe:async input=>{transcribed.push(input);return {text:'자동 참조 받아쓰기',language:'Korean',duration:4,modelId:input.modelId};}};
  const voiceOptions={directory:path.join(folder,'voice'),outputDirectory:path.join(folder,'output'),presetDirectory:path.join(folder,'presets'),runtime,
    resolveAudioAsset:async id=>{assert.equal(id,'image_reference_audio');return {path:audio,filename:'Korean male.wav',mimeType:'audio/wav',assertCurrent:async()=>{}};},
    indexMusicAsset:async file=>{indexed.push(file);return {assetId:'image_speech'};},saveTranscript:async value=>{saved.push(value);return {type:'voice-work',workId:'voice-transcript-'+value.runId,route:'#composer/voice'};}};
  voice=await createVoiceService(voiceOptions);const options=()=>({directory:path.join(folder,'journal'),voice:{...voice,save:async(...args)=>{const receipt=await voice.save(...args);if(loseSave){loseSave=false;throw fail(502,'Simulated lost save reply');}return receipt;}}});
  composers=await createMcpComposers(options());cleanup(folder,async()=>{await composers.close();await voice.close();});const f=await toolsFor(()=>[composers,voice]);
  const source=(await call(f,'voice_source_prepare',{source:{assetId:'image_reference_audio'}})).source;
  const page=await call(f,'voice_sources_list',{});assert.equal(page.items.length,1);assert.equal(page.items[0].id,source.id);assert.equal((await call(f,'voice_source_get',{sourceId:source.id})).source.assetId,'image_reference_audio');
  await call(f,'voice_native_generate',{requestId,kind:'stt',purpose:'reference',sourceId:source.id,settings:{modelId:'qwen3-asr-0.6b',language:'Korean'}});
  const done=await terminal(()=>call(f,'voice_native_request_get',{requestId}));assert.equal(done.outputs[0].text,'자동 참조 받아쓰기');assert.equal(transcribed[0].maxDuration,30);assert.equal(transcribed[0].purpose,'reference');
  const saveInput={requestId,text:'사용자가 수정한 참조 음성 문장',name:'수정된 받아쓰기'};
  await assert.rejects(call(f,'voice_native_save',saveInput),{statusCode:502});assert.equal(saved.length,1);assert.equal(saved[0].text,saveInput.text);
  await composers.close();await voice.close();voice=await createVoiceService(voiceOptions);composers=await createMcpComposers(options());
  const savedWork=await call(f,'voice_native_save',saveInput);assert.equal(savedWork.work.workId,'voice-transcript-'+requestId);assert.equal(savedWork.work.text,saveInput.text);assert.equal(savedWork.work.url,'#composer/voice');assert.equal(savedWork.asset,undefined);assert.equal(saved.length,1);
  assert.deepEqual((await call(f,'voice_native_request_get',{requestId})).work,savedWork.work);
  const savedRun=await call(f,'voice_run_get',{runId:requestId});assert.equal(savedRun.work.workId,savedWork.work.workId);assert.equal(savedRun.asset,undefined);
  const savedRuns=await call(f,'voice_runs_list',{});assert.equal(savedRuns.items[0].work.workId,savedWork.work.workId);assert.equal(savedRuns.items[0].work.text,undefined);
  await assert.rejects(call(f,'voice_native_save',{...saveInput,text:'다른 문장'}),{statusCode:409});
  const speechId=randomUUID(),speech={requestId:speechId,kind:'tts',referenceSourceId:source.id,settings:{modelId:'cosyvoice3-0.5b',language:'Korean',text:'새로운 한국어 음성을 만듭니다.',referenceText:saveInput.text,seed:12}};
  await call(f,'voice_native_generate',speech);await terminal(()=>call(f,'voice_native_request_get',{requestId:speechId}));assert.equal(synthesized.length,1);assert.equal(synthesized[0].referenceText,saveInput.text);assert.ok(synthesized[0].referencePath);
  assert.equal((await call(f,'voice_native_save',{requestId:speechId})).asset.assetId,'image_speech');assert.equal(indexed.length,1);assert.deepEqual(await fs.readFile(indexed[0]),wav());
  const runs=await call(f,'voice_runs_list',{limit:1});assert.equal(runs.total,2);assert.equal(runs.items.length,1);assert.equal(runs.items[0].settings,undefined);assert.doesNotMatch(JSON.stringify(await call(f,'voice_run_get',{runId:speechId})),/outputPath|saveFolder|referencePath|mcpRequestFingerprint/);
  const uiRun=await voice.submit({kind:'stt',sourceId:source.id,settings:{language:'Korean'}});await terminal(()=>voice.get(uiRun.id));const uiSave={requestId:randomUUID(),runId:uiRun.id,text:'UI에서 시작한 받아쓰기도 저장'};
  const receipt=await call(f,'voice_native_result_save',uiSave);assert.equal(receipt.work.workId,'voice-transcript-'+uiRun.id);assert.equal(receipt.work.text,uiSave.text);assert.equal(receipt.asset,undefined);assert.equal(saved.length,2);assert.equal(transcribed.at(-1).maxDuration,600);
  await assert.rejects(call(f,'voice_native_result_save',{...uiSave,text:'원래 수락한 문장과 다름'}),{statusCode:409});
  const racing=await voice.submit({kind:'stt',sourceId:source.id,settings:{language:'Korean'}});await terminal(()=>voice.get(racing.id));
  const intents=[{requestId:randomUUID(),runId:racing.id,text:'첫 번째로 확정한 받아쓰기'},{requestId:randomUUID(),runId:racing.id,text:'두 번째의 서로 다른 받아쓰기'}];
  const results=await Promise.allSettled(intents.map(input=>call(f,'voice_native_result_save',input)));assert.equal(results.filter(row=>row.status==='fulfilled').length,1);assert.equal(results.filter(row=>row.status==='rejected'&&row.reason.statusCode===409).length,1);
  const winner=results.findIndex(row=>row.status==='fulfilled'),loser=1-winner;const racedNative=await call(f,'voice_run_get',{runId:racing.id});assert.equal(racedNative.savedTranscript.text,intents[winner].text);
  const failedReceipt=await call(f,'voice_native_request_get',{requestId:intents[loser].requestId}).catch(error=>{assert.equal(error.statusCode,404);return null;});if(failedReceipt){assert.equal(failedReceipt.saveConflict,true);assert.equal(failedReceipt.asset,undefined);assert.equal(failedReceipt.work,undefined);}
  assert.equal(saved.length,3);
  await assert.rejects(composers.get('voice',undefined,speechId),{statusCode:404});assert.deepEqual(await fs.readFile(audio),wav());
});

test('native Music save uses the actual existing result indexer, preserves original bytes and recorded settings',async t=>{
  const folder=await directory(t),output=path.join(folder,'output');await fs.mkdir(output);const file=path.join(output,'music.wav');await fs.writeFile(file,wav());const original=await fs.readFile(file);
  const gallery=await createGalleryService({dataDir:path.join(folder,'gallery'),preparationDelayMs:60000});cleanup(folder,()=>gallery.close());
  const job={environmentId,promptId:'native_music',origin:'composer-music',status:'complete',outputsFinalized:true,recipeId:'ace-step-1.5',settings:{recipeId:'ace-step-1.5',style:'Korean rock',lyrics:'너에게 달려가',format:'wav',seed:42},files:[{filename:'music.wav',type:'output'}]};let indexes=0;
  const owner=createComfyVideoJobAssets({kind:'music',getJob:async(env,id)=>env===environmentId&&id===job.promptId?job:null,getOutputLocation:async()=>({root:output,browseable:true}),indexVideo:async(...args)=>{indexes++;return gallery.indexGeneratedMusic(...args);},onRegistration:async(_,__,index,receipt)=>{job.assetRegistrations={...job.assetRegistrations,[index]:receipt};}});cleanup(folder,()=>owner.close());
  const f=await toolsFor(()=>[owner]);const input={environmentId,promptId:job.promptId,fileIndex:0};const receipt=await call(f,'music_native_result_save',input);assert.ok(receipt.assetId);assert.equal(receipt.path,undefined);assert.equal((await call(f,'music_native_result_save',input)).assetId,receipt.assetId);assert.equal(indexes,2);assert.equal(gallery.listImages({mediaType:'audio'}).total,1);
  assert.deepEqual((await gallery.detail(receipt.assetId)).musicGeneration.settings,job.settings);assert.deepEqual(await fs.readFile(file),original);
  await assert.rejects(call(f,'music_native_result_save',{...input,environmentId:'other'}),{statusCode:404});
});
