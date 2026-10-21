import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {setImmediate as tick} from 'node:timers/promises';
import {createGallery,galleryBaseModelCode,galleryGenerationParameters,galleryVideoDuration} from '../src/gallery.js';
import {setLocale} from '../src/i18n.js';

const decode=value=>value.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
async function until(predicate){for(let n=0;n<100&&!predicate();n++)await tick();assert.ok(predicate(),'The Gallery interaction did not finish.');}
const videoLayoutCss=['styles','models','gallery','asset-detail'].map(name=>readFileSync(new URL(`../src/${name}.css`,import.meta.url),'utf8')).join('\n');
function styledGallery(html){return new JSDOM(`<html><head><style>${videoLayoutCss}</style></head><body>${html}</body></html>`,{url:'http://127.0.0.1:4173/'});}

test('image editor receives registered identity only and excludes unavailable images and video',async t=>{
 const edits=[];
 const f=await setup(t,{count:3,itemOverrides:{1:{mediaType:'video',format:'webm'},2:{availability:'missing'}},callbacks:{openImage:value=>edits.push(value)}});
 await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'edit-image')?.label,'Edit image');
 f.root.click('edit-image');assert.deepEqual(edits,[{assetId:'image_0',name:'fixture-0.png'}]);
 for(const id of ['image_1','image_2']){await f.ui.open(id,{navigate:false});assert.equal(folderControl(f.root,'edit-image'),undefined);f.root.click('edit-image');}
 assert.equal(edits.length,1);assert.ok(f.calls.every(call=>call.method==='GET'),'Opening the editor cannot mutate or upload the original');
});

test('Create video hands off an available Gallery image identity and excludes videos and missing files',async t=>{
 const videos=[];
 const f=await setup(t,{count:3,itemOverrides:{1:{mediaType:'video',format:'webm'},2:{availability:'missing'}},callbacks:{openVideo:value=>videos.push(value)}});
 await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'create-video')?.label,'Create video');
 f.root.click('create-video');assert.deepEqual(videos,[{assetId:'image_0',name:'fixture-0.png'}]);
 for(const id of ['image_1','image_2']){await f.ui.open(id,{navigate:false});assert.equal(folderControl(f.root,'create-video'),undefined);f.root.click('create-video');}
 assert.equal(videos.length,1);assert.ok(f.calls.every(call=>call.method==='GET'),'Preparing a Video draft must not mutate, upload or generate from the Gallery file');
});

test('Analyze image hands off original registered identity even without generation text and excludes unsupported media',async t=>{
 const opened=[];
 const f=await setup(t,{count:6,metadataOverride:{status:'none',positive:'',negative:''},itemOverrides:{1:{mediaType:'video',format:'mp4'},2:{availability:'missing'},3:{mediaType:'audio',format:'wav'},4:{format:'avif'},5:{availability:'unverified'}},callbacks:{openPromptReference:value=>opened.push(value)}});
 await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'analyze-image')?.label,'Analyze image');assert.equal(folderControl(f.root,'prompt'),undefined);
 f.root.click('analyze-image');await until(()=>opened.length===1);assert.deepEqual(opened,[{assetId:'image_0',name:'fixture-0.png'}]);
 for(const id of ['image_1','image_2','image_3','image_4','image_5']){await f.ui.open(id,{navigate:false});assert.equal(folderControl(f.root,'analyze-image'),undefined,id);f.root.click('analyze-image');}
 assert.equal(opened.length,1);assert.ok(f.calls.every(call=>call.method==='GET'),'Gallery does not upload, analyze, mutate or generate on the handoff itself');
 setLocale('ko');await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'analyze-image')?.label,'이미지 분석');assert.doesNotMatch(f.ui.render(),/gallery\.analyzeImage/);
});

const archivedImageSettings=()=>({recipeId:'flux3-image-klein',prompt:'The complete recorded scene caption.',negativePrompt:'',
 modelName:'flux3/flux3-image-klein-int8-convrot.safetensors',clipName1:'flux3/qwen3vl_4b_int8_convrot.safetensors',clipName2:'',vaeName:'flux3/flux2-vae.safetensors',width:1280,height:768,
 generation:{seed:73,steps:16,cfg:1,sampler:'euler',scheduler:'simple'},loras:[],output:{format:'png',quality:95,pngCompression:4,embedWorkflow:true,subfolder:'AWIW/Flux3Klein/2026-10-17'},includeRefiner:false,includeUpscale:false});
test('saved AWIW image authoring settings have a separate reuse action without changing Edit or Video handoffs',async t=>{
 const settings=archivedImageSettings(),before=structuredClone(settings),opened=[],edits=[],videos=[];
 const workflow={nodes:[],extra:{awiw_composer:{version:1,kind:'image',settings}}};
 const f=await setup(t,{count:1,annotated:true,detailResponses:{image_0:{metadata:{positive:'Locally edited prompt must not replace the executed caption',workflow}}},callbacks:{openImageSettings:value=>opened.push(value),openImage:value=>edits.push(value),openVideo:value=>videos.push(value)}});
 await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'create-image-settings')?.label,'Use generation settings');
 assert.ok(folderControl(f.root,'edit-image'));assert.ok(folderControl(f.root,'create-video'));
 f.root.click('create-image-settings');await until(()=>opened.length===1);
 assert.deepEqual(opened[0],{assetId:'image_0',name:'fixture-0.png',generation:{version:1,kind:'image',settings:before}});
 opened[0].generation.settings.prompt='A new draft caption';opened[0].generation.settings.generation.seed=999;
 f.root.click('create-image-settings');await until(()=>opened.length===2);assert.deepEqual(opened[1].generation.settings,before);
 f.root.click('edit-image');f.root.click('create-video');assert.deepEqual(edits,[{assetId:'image_0',name:'fixture-0.png'}]);assert.deepEqual(videos,edits);
 assert.deepEqual(settings,before);assert.ok(f.calls.every(call=>call.method==='GET'));
 setLocale('ko');assert.match(f.ui.render(),/생성 설정 사용/);assert.doesNotMatch(f.ui.render(),/gallery\.useImageSettings/);
});

test('image settings reuse rejects unknown or malformed authoring records and never infers settings from generic graphs',async t=>{
 const settings=archivedImageSettings(),record={version:1,kind:'image',settings},opened=[];
 const records=[{...record,version:2},{...record,kind:'image-edit'},{...record,settings:[]},{...record,settings:{recipeId:'flux3-image-klein'}},
  {...record,settings:{...settings,generation:{...settings.generation,seed:'73'}}},{...record,settings:{...settings,output:[]}},
  {...record,settings:{...settings,clipName1:null}},{...record,settings:{...settings,loras:[{name:'broken.safetensors',strengthModel:'one',strengthClip:1}]}}];
 const details=Object.fromEntries(records.map((entry,index)=>['image_'+index,{metadata:{workflow:{nodes:[],extra:{awiw_composer:entry}}}}]));
 details.image_8={metadata:{promptGraph:{extra:{awiw_composer:record}},positive:settings.prompt}};
 details.image_9={metadata:{workflow:{nodes:[],extra:{awiw_composer:record}}}};
 details.image_10={metadata:{workflow:{nodes:[],extra:{awiw_composer:record}}}};
 details.image_11={metadata:{positive:settings.prompt,parameters:[{label:'Model',value:settings.modelName}]}};
 const f=await setup(t,{count:12,detailResponses:details,itemOverrides:{9:{availability:'missing'},10:{mediaType:'video',format:'mp4'}},callbacks:{openImageSettings:value=>opened.push(value)}});
 for(let index=0;index<12;index++){await f.ui.open('image_'+index,{navigate:false});assert.equal(folderControl(f.root,'create-image-settings'),undefined,'image_'+index);f.root.click('create-image-settings');}
 assert.deepEqual(opened,[]);assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('registered music hands off only its asset identity to the music video composer',async t=>{
 const opened=[];
 const f=await setup(t,{count:4,itemOverrides:{0:{mediaType:'audio',format:'flac',file:'song.flac'},1:{mediaType:'audio',format:'wav',availability:'missing'},2:{mediaType:'video',format:'mp4'}},callbacks:{openMusicVideo:value=>opened.push(value)}});
 await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'create-music-video')?.label,'Create music video');
 f.root.click('create-music-video');await until(()=>opened.length===1);
 assert.deepEqual(opened,[{assetId:'image_0'}],'Actual lyrics, style and duration are resolved by the backend, not copied from the current screen.');
 for(const id of ['image_1','image_2','image_3']){await f.ui.open(id,{navigate:false});assert.equal(folderControl(f.root,'create-music-video'),undefined);f.root.click('create-music-video');}
 assert.equal(opened.length,1);assert.ok(f.calls.every(call=>call.method==='GET'));
 setLocale('ko');await f.ui.open('image_0',{navigate:false});assert.match(f.ui.render(),/뮤직비디오 만들기/);
});

test('completed music video assets reopen their original music video work without changing existing video actions',async t=>{
 const opened=[],musicVideo={workId:'music_video_work_1',source:{assetId:'original_song'}};
 const f=await setup(t,{count:4,itemOverrides:{0:{mediaType:'video',format:'mp4',file:'song-video.mp4'},1:{mediaType:'video',format:'mp4',availability:'missing'},2:{mediaType:'video',format:'mp4'}},detailResponses:{image_0:{musicVideo},image_1:{musicVideo},image_2:{metadata:{musicVideo}}},callbacks:{openMusicVideoWork:id=>opened.push(id),sendVideo(){}}});
 await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'music-video-work')?.label,'Open music video work');
 assert.ok(folderControl(f.root,'send-video'),'The ordinary existing video action remains available.');
 f.root.click('music-video-work');await until(()=>opened.length===1);assert.deepEqual(opened,['music_video_work_1']);
 for(const id of ['image_1','image_2','image_3']){await f.ui.open(id,{navigate:false});assert.equal(folderControl(f.root,'music-video-work'),undefined);f.root.click('music-video-work');}
 assert.equal(opened.length,1);assert.ok(f.calls.every(call=>call.method==='GET'));
 setLocale('ko');await f.ui.open('image_0',{navigate:false});assert.match(f.ui.render(),/뮤직비디오 작업 열기/);
});

test('existing videos open a single-video work by registered identity without sending still images or missing files',async t=>{
 const sent=[];
 const f=await setup(t,{count:3,itemOverrides:{0:{mediaType:'video',format:'webm'},1:{mediaType:'video',format:'webm',availability:'missing'}},callbacks:{sendVideo:value=>sent.push(value)}});
 await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'send-video')?.label,'Open video');
 f.root.click('send-video');await until(()=>sent.length===1);
 assert.deepEqual(sent,[{assetId:'image_0',name:'fixture-0.png',mediaType:'video'}]);
 for(const id of ['image_1','image_2']){await f.ui.open(id,{navigate:false});assert.equal(folderControl(f.root,'send-video'),undefined);f.root.click('send-video');}
 assert.equal(sent.length,1);assert.ok(f.calls.every(call=>call.method==='GET'));
 setLocale('ko');await f.ui.open('image_0',{navigate:false});assert.match(f.ui.render(),/영상 열기/);assert.doesNotMatch(f.ui.render(),/영상 컴포저로 보내기/);
});

test('retired voice-video integration is absent while ordinary video and transcription actions remain',async t=>{
 const sent=[],transcribed=[],retired=[];
 const voiceVideo={version:1,videoAssetId:'image_original_video',audioAssetId:'image_original_voice',settings:{offset:0,volumeDb:0,originalVolumeDb:-12,originalMuted:false}};
 const f=await setup(t,{count:2,itemOverrides:{0:{mediaType:'audio',format:'wav',file:'voice.wav'},1:{mediaType:'video',format:'mp4',file:'saved-voiced-render.mp4'}},detailResponses:{image_1:{voiceVideo}},callbacks:{openVoice:value=>transcribed.push(value),sendVideo:value=>sent.push(value),openVoiceVideo:value=>retired.push(value)}});
 await f.ui.open('image_0',{navigate:false});assert.ok(folderControl(f.root,'voice-stt'));
 assert.equal(folderControl(f.root,'voice-video'),undefined);assert.equal(folderControl(f.root,'voice-video-reuse'),undefined);
 f.root.click('voice-video');f.root.click('voice-video-reuse');f.root.click('voice-stt');await until(()=>transcribed.length===1);
 await f.ui.open('image_1',{navigate:false});assert.ok(folderControl(f.root,'send-video'));
 assert.equal(folderControl(f.root,'voice-video'),undefined);assert.equal(folderControl(f.root,'voice-video-reuse'),undefined);
 f.root.click('voice-video');f.root.click('voice-video-reuse');f.root.click('send-video');await until(()=>sent.length===1);
 assert.deepEqual(retired,[]);assert.deepEqual(sent,[{assetId:'image_1',name:'saved-voiced-render.mp4',mediaType:'video'}]);
 assert.ok(f.calls.every(call=>call.method==='GET'),'removing this integration cannot alter saved files or their metadata');
});

test('saved video settings open a separate generation recipe without mutating the asset or its source settings',async t=>{
 const opened=[],settings={preset:'h3-4step',prompt:'A kite crosses the sky',width:832,height:480,seconds:10,loras:[{name:'turbo.safetensors',weight:1}],audio:{enabled:true}};
 const before=structuredClone(settings),generation={environmentId:'environment-1',promptId:'prompt-2',fileIndex:0,settings};
 const f=await setup(t,{count:1,itemOverrides:{0:{mediaType:'video',format:'mp4',file:'kite.mp4'}},detailResponses:{image_0:{videoGeneration:generation}},callbacks:{openVideoSettings:value=>opened.push(value),sendVideo(){}}});
 await f.ui.open('image_0',{navigate:false});
 assert.equal(folderControl(f.root,'create-video-settings')?.label,'Create with these settings');
 assert.equal(folderControl(f.root,'send-video')?.label,'Open video','Opening this video stays separate from reusing generation settings');
 const document=new JSDOM(f.ui.render()).window.document;
 assert.ok(document.querySelector('.asset-detail-tool-group [data-g-action="create-video-settings"]'),'Reuse belongs to the existing authoring tool group');
 f.root.click('create-video-settings');await until(()=>opened.length===1);
 assert.deepEqual(opened[0],{assetId:'image_0',name:'kite.mp4',environmentId:'environment-1',promptId:'prompt-2',fileIndex:0,settings:before});
 opened[0].settings.prompt='Changed in a new draft';opened[0].settings.loras[0].weight=.25;opened[0].settings.audio.enabled=false;
 f.root.click('create-video-settings');await until(()=>opened.length===2);
 assert.deepEqual(opened[1].settings,before,'A draft cannot modify settings kept in the Gallery detail cache');
 assert.deepEqual(settings,before);assert.ok(f.calls.every(call=>call.method==='GET'),'Reusing settings cannot alter the asset or submit generation');
 setLocale('ko');assert.match(f.ui.render(),/이 설정으로 새 영상/);assert.doesNotMatch(f.ui.render(),/gallery\.createVideoSettings/);
});

test('video settings reuse excludes ordinary files, unavailable media, still images and absent settings',async t=>{
 const opened=[],generation={environmentId:'environment-1',promptId:'prompt-2',fileIndex:0,settings:{preset:'h3-4step',prompt:'A kite'}};
 const f=await setup(t,{count:7,itemOverrides:{0:{mediaType:'video',format:'mp4'},1:{mediaType:'video',format:'mp4',availability:'missing'},3:{mediaType:'video',format:'mp4'},4:{mediaType:'video',format:'mp4'},5:{mediaType:'video',format:'mp4'},6:{mediaType:'video',format:'mp4'}},detailResponses:{
  image_1:{videoGeneration:generation},image_2:{videoGeneration:generation},image_3:{videoGeneration:{...generation,settings:null}},image_4:{videoGeneration:{...generation,settings:[]}},image_5:{videoGeneration:{...generation,settings:{}}},image_6:{metadata:{videoGeneration:generation,positive:'Embedded metadata is not verified provenance'}}
 },callbacks:{openVideoSettings:value=>opened.push(value)}});
 for(let index=0;index<7;index++){
  await f.ui.open('image_'+index,{navigate:false});assert.equal(folderControl(f.root,'create-video-settings'),undefined,'image_'+index);
  f.root.click('create-video-settings');
 }
 assert.deepEqual(opened,[]);assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('metadata workflow action is available only for images with generation data and no embedded graph',async t=>{
 const drafts=[],workflows=[];
 const f=await setup(t,{count:5,annotated:false,relations:[],itemOverrides:{4:{mediaType:'video',format:'webm'}},detailResponses:{
  image_1:{metadata:{status:'not_found',positive:'',negative:'',parameters:[],references:[]},originalMetadata:{status:'not_found',parameters:[],references:[]}},
  image_2:{metadata:{positive:'From workflow',workflow:{nodes:[{id:1,type:'Fixture'}]}}},
  image_3:{metadata:{positive:'From graph',promptGraph:{1:{class_type:'Fixture',inputs:{}}}}},
 },callbacks:{openMetadataWorkflow:value=>drafts.push(value),openWorkflow:value=>workflows.push(value)}});
 await f.ui.open('image_0',{navigate:false});
 assert.equal(folderControl(f.root,'metadata-workflow')?.label,'Create workflow from metadata');
 f.root.click('metadata-workflow');assert.equal(drafts.length,1);
 for(const id of ['image_1','image_2','image_3','image_4']){
  await f.ui.open(id,{navigate:false});assert.equal(folderControl(f.root,'metadata-workflow'),undefined,id);
  f.root.click('metadata-workflow');assert.equal(drafts.length,1,'Unavailable actions cannot create a draft');
  if(id==='image_2'){assert.ok(folderControl(f.root,'workflow'));f.root.click('workflow');assert.equal(workflows.at(-1).format,'comfy-ui');}
  if(id==='image_3'){assert.ok(folderControl(f.root,'graph'));f.root.click('graph');assert.equal(workflows.at(-1).format,'comfy-api');}
 }
 assert.ok(f.calls.every(call=>call.method==='GET'),'Preparing a draft cannot alter image files or local metadata');
});

test('metadata workflow action and its review explanation are localized in Korean',async t=>{
 const f=await setup(t,{callbacks:{openMetadataWorkflow(){}}});
 await f.ui.open('image_0',{navigate:false});setLocale('ko');
 const markup=f.ui.render();assert.match(markup,/메타데이터로 워크플로 만들기/);assert.match(markup,/프롬프트, 모델, 생성 설정을 검토/);
 assert.doesNotMatch(markup,/gallery\.metadataWorkflow/);
});

test('metadata workflow uses saved prompt edits and confirmed cached model files without waiting for hydration',async t=>{
 const drafts=[],reference={kind:'checkpoint',name:'Original checkpoint'},lora={kind:'lora',name:'Original style'};
 const model={id:'model_1',file:'renamed-checkpoint.safetensors',name:'Confirmed checkpoint',availability:'available',base:'SDXL',baseConfidence:'declared'};
 const f=await setup(t,{annotated:true,generationReferences:[reference,lora],metadataOverride:{references:[reference,lora],raw:{resources:[{type:'lora',name:'Original style',weight:0.35}]}},
  relations:[{reference,candidates:[{id:model.id,confidence:'exact',basis:'SHA256'}]},{reference:lora,candidates:[]}],modelDetails:{[model.id]:model},callbacks:{openMetadataWorkflow:draft=>drafts.push(draft)}});
 f.holds.add('/api/models/model_1');await f.ui.open('image_0',{navigate:false});await until(()=>f.pending.has('/api/models/model_1'));
 const calls=f.calls.length;f.root.click('metadata-workflow');
 assert.equal(drafts.length,1,'The action must remain immediate while background model hydration is pending');
 assert.equal(f.calls.length,calls,'Preparing metadata cannot start a model lookup or another request');
 assert.equal(drafts[0].prompt,'Locally edited positive');assert.equal(drafts[0].negativePrompt,'Original negative');
 assert.deepEqual(drafts[0].source,{id:'image_0',file:'fixture-0.png'});
 assert.equal(drafts[0].modelName,'Original checkpoint');assert.equal(drafts[0].recipeId,'');
 assert.deepEqual(drafts[0].loras,[{sourceName:'Original style',name:'Original style',strengthModel:0.35,strengthClip:0.35}]);
 await f.release('/api/models/model_1');f.root.click('metadata-workflow');
 assert.equal(drafts[1].modelName,'renamed-checkpoint.safetensors');assert.equal(drafts[1].recipeId,'sdxl-checkpoint');
 assert.equal(f.calls.filter(call=>call.path==='/api/models/model_1').length,1);
 assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('missing filenames resolve quietly into an internal details and download card, preserving edits',async t=>{
 const reference={kind:'lora',name:'Fanta_B'},pending={reference,referenceKey:'fanta',canLink:true,candidates:[],status:'unresolved',filenameLookup:{status:'idle',key:'lora:fanta_b'}};
 const ready={...pending,status:'matched',filenameLookup:{...pending.filenameLookup,status:'matched'},remote:{modelId:12,versionId:34,fileId:56,name:'Fanta B',type:'LORA',basis:'filename',confidence:'resource',previewUrl:'/api/civitai/media/fanta'}};
 const f=await setup(t,{relations:[pending],generationReferences:[reference],modelLookupResponse:{relations:[{...pending,filenameLookup:{...pending.filenameLookup,status:'searching'}}]}});
 f.holds.add('/api/gallery/images/image_0/model-lookup');f.root.click('inspect','image_0');
 await until(()=>f.pending.has('/api/gallery/images/image_0/model-lookup'));
 assert.ok(f.root.html.includes('Original positive &lt;source&gt;'));assert.ok(!f.root.html.includes('Loading details…'));
 assert.ok(f.root.html.includes('Waiting for filename lookup'));
 await f.release('/api/gallery/images/image_0/model-lookup');assert.ok(f.root.html.includes('Searching Civitai by filename'));
 f.root.click('edit');f.root.input(f.root.editor,'Unsaved prompt');f.root.editor.selectionStart=3;f.root.editor.selectionEnd=8;f.root.editor.focus();
 f.detailResponses.image_0={relations:[ready]};await f.timer(1500);
 assert.ok(f.root.html.includes('Fanta B'));assert.ok(f.root.html.includes('Not in library · filename match'));assert.ok(f.root.html.includes('Details &amp; download'));
 assert.equal(f.root.editor.value,'Unsaved prompt');assert.equal(f.root.editor.selectionStart,3);assert.equal(f.root.editor.selectionEnd,8);
 f.root.click('model','civitai:34');assert.equal(f.models.at(-1),'civitai:34');
 assert.equal(f.calls.filter(call=>call.path.endsWith('/model-lookup')).length,1);assert.ok(!f.calls.some(call=>call.path.includes('/downloads')));
});

test('an automatic filename lookup cannot restore a closed image',async t=>{
 const reference={kind:'lora',name:'Fanta_B'},relation={reference,candidates:[],filenameLookup:{status:'idle'}};
 const f=await setup(t,{relations:[relation],modelLookupResponse:{relations:[{...relation,filenameLookup:{status:'matched'},remote:{versionId:34,name:'Fanta B'}}]}});
 f.holds.add('/api/gallery/images/image_0/model-lookup');f.root.click('inspect','image_0');await until(()=>f.pending.has('/api/gallery/images/image_0/model-lookup'));
 await f.ui.closeDetail();await f.release('/api/gallery/images/image_0/model-lookup');
 assert.equal(f.ui.hasDetail(),false);assert.ok(!f.root.html.includes('Fanta B'));assert.ok(![...f.timers.values()].some(timer=>timer.ms===1500));
});

// A small DOM surface tracks actual node lifetimes. Background refresh must
// update the listing without replacing the workspace detail or its fields.
class Surface{
 html='';listeners=new Map();dialogs=[];expansions=[];fullRenders=0;partialRenders=0;closes=0;
 get innerHTML(){return this.html;}
 set innerHTML(value){
  this.html=value;this.fullRenders++;
  this.dialogs=[...value.matchAll(/<dialog\b([^>]*)>/g)].map(match=>({
   dataset:{gDialog:match[1].match(/data-g-dialog="([^"]+)"/)?.[1],gImageId:match[1].match(/data-g-image-id="([^"]+)"/)?.[1]},
   open:false,events:new Map(),showModal(){this.open=true;},close:()=>{this.closes++;},
   addEventListener(name,handler){this.events.set(name,handler);},cancel(){let prevented=false;this.events.get('cancel')?.({preventDefault(){prevented=true;}});return prevented;},
  }));
  this.expansions=[...value.matchAll(/data-g-expansion="([^"]+)"/g)].map(match=>({dataset:{gExpansion:match[1]},open:false}));
  this.detail=value.includes('data-asset-detail=')?{dataset:{assetId:decode(value.match(/data-asset-id="([^"]+)"/)?.[1]||'')}}:null;
  this.browser={scrollTop:0,scrollLeft:0};
  this.scope=Object.assign(this.fragment('gallery-scope','aside'),{scrollTop:0,scrollLeft:0});
  this.results={scrollTop:0,scrollLeft:0};
  this.related=this.detail?{scrollTop:0,open:true}:null;
  this.visual=this.detail?{scrollTop:0}:null;
  this.content=value.includes('class="gallery-inspector-content"')?{scrollTop:0}:null;
  this.editor=value.includes('data-g-edit')?{
   name:'positive',value:decode(value.match(/<textarea name="positive"[^>]*>([\s\S]*?)<\/textarea>/)?.[1]||''),selectionStart:0,selectionEnd:0,scrollTop:0,
   hasAttribute:()=>false,closest:selector=>selector==='[data-g-edit]'?{}:null,
   focus(){globalThis.document.activeElement=this;},setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;},
  }:null;
 }
 contains(){return true;}
 fragment(name,tag){const surface=this;return{set outerHTML(value){
  const start=surface.html.match(new RegExp('<'+tag+'\\b[^>]*class="[^"]*\\b'+name+'\\b[^"]*"'))?.index??-1;let depth=0,end=-1;
  for(const match of surface.html.matchAll(new RegExp('</?'+tag+'\\b[^>]*>','g'))){if(match.index<start)continue;depth+=match[0].startsWith('</')?-1:1;if(depth===0){end=match.index+match[0].length;break;}}
  assert.ok(start>=0&&end>start);surface.html=surface.html.slice(0,start)+value+surface.html.slice(end);surface.partialRenders++;
 }};}
 querySelector(selector){
  if(selector==='.gallery-main')return this.fragment('gallery-main','section');
  if(selector==='.gallery-library-header')return this.fragment('gallery-library-header','div');
  if(selector==='.gallery-scope')return this.scope;
  if(selector==='.asset-navigation-content')return this.scope;
  if(selector==='.asset-library-scroll')return this.results;
  if(selector==='.gallery-inspector-content'||selector==='.asset-detail-content')return this.content;
  if(selector==='[data-asset-detail]')return this.detail;
  if(selector==='.asset-detail-related')return this.related;
  if(selector==='.asset-detail-visual')return this.visual;
  if(selector==='.gallery-browser')return this.browser;
  if(selector==='[data-g-edit] [name="positive"]')return this.editor;
  return null;
 }
 querySelectorAll(selector){if(selector==='dialog[open]')return this.dialogs.filter(d=>d.open);if(selector==='[data-g-dialog]')return this.dialogs;if(selector==='[data-g-expansion]')return this.expansions;if(selector==='[data-g-expansion][open]')return this.expansions.filter(d=>d.open);return[];}
 addEventListener(name,fn,options){const values=this.listeners.get(name)||new Set();values.add(fn);this.listeners.set(name,values);options?.signal?.addEventListener('abort',()=>values.delete(fn),{once:true});}
 emit(name,target,extra={}){for(const fn of this.listeners.get(name)||[])fn({target,preventDefault(){},...extra});}
 click(action,value=''){const button={dataset:{gAction:action,value},closest:()=>null};this.emit('click',{closest:selector=>selector==='[data-g-action]'?button:null});return button;}
 closeDetail(){this.emit('click',{closest:selector=>selector==='[data-asset-close]'?{}:null});}
 key(key,tagName='BUTTON'){this.emit('keydown',{tagName},{key});}
 input(field,value){field.value=value;this.emit('input',field);}
}

async function setup(t,{count=2,watch=false,respectMediaType=false,respectAvailability=false,itemOverrides={},annotated=false,remoteOnly=false,relations=null,generationReferences,modelDetails={},detailResponses={},modelLinkResponse=null,modelLookupResponse=null,metadataOverride={},callbacks={},holdSources=false,sourceOverride={},searchIndex=null,folders=[],additionalSources=[],issues=[],issueResponse={error:''}}={}){
 const keys=['fetch','document','window','navigator','sessionStorage','setTimeout','clearTimeout'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const timers=new Map(),calls=[],searches=[],models=[],modelOptions=[],prompts=[],copies=[],changes=[],navigations=[];let nextTimer=0;
 const holds=new Set(holdSources?['/api/gallery/sources']:[]),pending=new Map();
 const source={id:'source',name:'Fixtures',count,status:'ready',watchEnabled:watch,...sourceOverride};
 const items=Array.from({length:count},(_,index)=>({id:'image_'+index,file:'fixture-'+index+'.png',name:'fixture-'+index,sourceId:'source',sourceName:'Fixtures',format:'png',modified:'2026-09-21T00:00:00Z',size:2048,availability:'available',favorite:false,previewUrl:'/api/gallery/images/image_'+index+'/file',thumbnailUrl:'/api/gallery/images/image_'+index+'/thumbnail',summary:index?{}:{width:1024,height:1536,baseModel:'Illustrious',civitaiStatus:'identified',checkedAt:'2026-09-22T01:00:00Z'}}));
 for(const [index,overrides]of Object.entries(itemOverrides))Object.assign(items[Number(index)],overrides);
 const original={status:'available',source:'A1111 / Forge',positive:'Original positive <source>',negative:'Original negative',width:1024,height:1536,parameters:[{label:'Sampler',value:'DPM++ 2M'},{label:'Steps',value:'28'},{label:'CFG scale',value:'5.5'},{label:'Seed',value:'123456'},{label:'VAE',value:'local.vae'}],references:[{kind:'checkpoint',name:'Embedded filename',algorithm:'AutoV2',hash:'abc123def0'}],raw:{parameters:'Original raw fields'},...metadataOverride};
 const remote={modelId:12,versionId:34,fileId:56,name:'Provider model',version:'v2',type:'Checkpoint',baseModel:'Illustrious',creator:'Creator name',triggerWords:['trigger one','<img onerror="bad">'],previewUrl:'/api/civitai/media/fixture-preview',confidence:'resource',checkedAt:'2026-09-22T01:00:00Z'};
 const detail=id=>({...items.find(item=>item.id===id),width:1024,height:1536,path:'X:/fixtures/'+id+'.png',originalMetadata:original,metadata:{...original,positive:annotated?'Locally edited positive':original.positive},annotation:annotated?{positive:'Locally edited positive',notes:'Local note'}:{},relations:relations??[{reference:original.references[0],remote,candidates:remoteOnly?[]:[{id:'model_1',name:'Local filename candidate',confidence:'candidate',basis:'AutoV2'}],status:'matched'}],generationReferences,collections:[]});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:null,documentElement:{lang:'en'}}});
 Object.defineProperty(globalThis,'window',{configurable:true,value:{scrollX:0,scrollY:0,dispatchEvent(){},scrollTo(x,y){this.scrollX=typeof x==='object'?x.left:x;this.scrollY=typeof x==='object'?x.top:y;}}});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>copies.push(text)}}});
 const storage=new Map();Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)}});
 globalThis.setTimeout=(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
 globalThis.fetch=async(url,options={})=>{
  const parsed=new URL(url,'http://localhost'),method=options.method||'GET',body=options.body?JSON.parse(options.body):undefined;calls.push({path:parsed.pathname,query:parsed.searchParams,method,body});
  if(method!=='GET')assert.equal(options.headers['X-AWIW-Request'],'1');
  if(holds.has(parsed.pathname))await new Promise(resolve=>pending.set(parsed.pathname,resolve));
  if(parsed.pathname==='/api/gallery/sources')return Response.json({items:[source,...additionalSources]});
  if(parsed.pathname==='/api/gallery/preparation/issues'){
   assert.equal(method,'GET');if(issueResponse.error)return Response.json({error:{message:issueResponse.error}},{status:503});
   const mediaType=parsed.searchParams.get('mediaType'),scoped=issues.filter(item=>(!parsed.searchParams.has('sourceId')||item.sourceId===parsed.searchParams.get('sourceId'))&&(!mediaType||(item.mediaType||items.find(asset=>asset.id===item.assetId)?.mediaType||'image')===mediaType));
   const offset=Number(parsed.searchParams.get('offset')),limit=Number(parsed.searchParams.get('limit'));
   return Response.json({items:scoped.slice(offset,offset+limit),total:scoped.length});
  }
  if(/^\/api\/gallery\/sources\/source\/(pause|resume)$/.test(parsed.pathname)){source.progress.status=parsed.pathname.endsWith('/pause')?'paused':'running';return Response.json(source);}
  if(parsed.pathname==='/api/gallery/collections')return Response.json({items:[]});
  if(parsed.pathname==='/api/gallery/batch'){
   assert.equal(method,'POST');assert.equal(body.action,'favorite');
   for(const item of items)if(body.ids.includes(item.id))item.favorite=body.favorite;
   return Response.json({updated:body.ids.length});
  }
  if(parsed.pathname==='/api/gallery/images'){
   const mediaType=parsed.searchParams.get('mediaType'),availability=parsed.searchParams.get('availability'),visible=items.filter(item=>(!respectMediaType||!['image','video','audio'].includes(mediaType)||(item.mediaType||'image')===mediaType)&&(!respectAvailability||!['available','missing'].includes(availability)||item.availability===availability));const offset=Number(parsed.searchParams.get('offset')),limit=Math.min(120,Number(parsed.searchParams.get('limit')));return Response.json({items:visible.slice(offset,offset+limit),total:visible.length,folders,favorites:visible.filter(item=>item.favorite).length,searchIndex});
  }
  const modelId=parsed.pathname.match(/^\/api\/models\/([^/]+)$/)?.[1];
  if(modelId){assert.equal(method,'GET');const model=modelDetails[decodeURIComponent(modelId)];return model===null?Response.json({error:'Model unavailable'},{status:404}):Response.json(model??{id:decodeURIComponent(modelId),name:'Local model title',displayName:'Local model title',metadataSummary:{title:'Local model title',version:'v1'},file:'local-model.safetensors',hasPreview:true,previewRevision:'preview-1',availability:'available'});}
  const linkedImage=parsed.pathname.match(/^\/api\/gallery\/images\/(image_\d+)\/model-links$/)?.[1];
  if(linkedImage){assert.equal(method,'DELETE');assert.ok(modelLinkResponse,'Expected an explicit model-link fixture');return Response.json({...detail(linkedImage),...modelLinkResponse});}
  const lookupImage=parsed.pathname.match(/^\/api\/gallery\/images\/(image_\d+)\/model-lookup$/)?.[1];
  if(lookupImage){assert.equal(method,'POST');assert.ok(modelLookupResponse,'Expected a filename lookup fixture');assert.deepEqual(Object.keys(body),['force']);return Response.json({...detail(lookupImage),...modelLookupResponse});}
  const match=parsed.pathname.match(/^\/api\/gallery\/images\/(image_\d+)(\/resolve)?$/);
  if(match){if(match[2]){assert.equal(method,'POST');assert.deepEqual(body,{},'Lookup sends no image, prompt or metadata payload');}else assert.equal(method,'GET');return detailResponses[match[1]]===null?Response.json({error:{message:'Image no longer registered'}},{status:404}):Response.json({...detail(match[1]),...detailResponses[match[1]]});}
  assert.fail('Unexpected Gallery request: '+method+' '+url);
 };
 setLocale('en');const root=new Surface(),ui=createGallery({openSearch:value=>searches.push(value),openModel:(value,options)=>{models.push(value);modelOptions.push(options);},openPrompt:value=>prompts.push(value),onDetailChange:(value,options)=>changes.push({value,options}),navigate:(...args)=>navigations.push(args),...callbacks});root.innerHTML=ui.render();ui.mount(root);
 t.after(()=>{ui.unmount();setLocale('en');for(const[key,descriptor]of originals)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
 await until(()=>root.html.includes(items[0].file));
 return{root,ui,items,calls,searches,models,modelOptions,prompts,copies,changes,navigations,timers,source,holds,pending,issues,issueResponse,storage,detailResponses,async release(path){const resolve=pending.get(path);assert.ok(resolve,'The held request should have started');pending.delete(path);holds.delete(path);resolve();await tick();},async timer(ms){const entry=[...timers].find(([,timer])=>timer.ms===ms);assert.ok(entry,'Expected a scheduled '+ms+'ms refresh');timers.delete(entry[0]);await entry[1].fn();await tick();}};
}

function folderControl(root,action,value=''){
 return [...root.html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(match=>({
  action:match[1].match(/data-g-action="([^"]+)"/)?.[1],value:decode(match[1].match(/data-value="([^"]*)"/)?.[1]||''),
  pressed:match[1].match(/aria-pressed="([^"]+)"/)?.[1],expanded:match[1].match(/aria-expanded="([^"]+)"/)?.[1],
  controls:match[1].match(/aria-controls="([^"]+)"/)?.[1],
  disabled:/\bdisabled(?:\s|=|$)/.test(match[1]),
  label:decode(match[2].replace(/<[^>]+>/g,'')),
 })).find(button=>button.action===action&&button.value===value);
}

const completedPreparation=()=>({status:'complete',phase:'complete',total:2,indexed:2,startedAt:'2026-09-23T01:00:00Z',updatedAt:'2026-09-23T02:00:00Z',metadata:{completed:2,total:2,failed:0},thumbnails:{completed:1,total:2,failed:0,skipped:1},search:{completed:2,total:2,failed:0}});
const skippedPreview=(overrides={})=>({id:'preview-0',assetId:'image_0',file:'large-image.png',relativePath:'Paintings/large-image.png',sourceId:'source',sourceName:'Fixtures',stage:'thumbnails',status:'skipped',reasonCode:'thumbnail-input-limit',error:'Thumbnail input exceeds 64 MiB.',size:Math.round(74.77*1048576),limitBytes:64*1048576,...overrides});
const resultsCalls=f=>f.calls.filter(call=>call.path==='/api/gallery/preparation/issues');

test('Gallery starts with large portraits and keeps a chosen compact view through background updates',async t=>{
 const f=await setup(t,{watch:true});await tick();assert.match(f.root.html,/class="gallery-grid large"/);
 assert.equal(folderControl(f.root,'view','large')?.pressed,'true');
 f.root.click('view','small');assert.match(f.root.html,/class="gallery-grid small"/);assert.equal(folderControl(f.root,'view','small')?.pressed,'true');
 f.items[0].favorite=true;await f.timer(3000);assert.match(f.root.html,/class="gallery-grid small"/);
 f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));f.root.closeDetail();await tick();assert.match(f.root.html,/class="gallery-grid small"/);
});

test('Gallery places single-image actions outside all three scrolling panes, excludes comparison and labels metadata encoding',async t=>{
 const f=await setup(t,{metadataOverride:{workflow:{nodes:[]},promptGraph:{1:{class_type:'KSampler'}}},callbacks:{openWorkflow(){},openStudio(){}}});
 f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 const detail=f.root.html.slice(f.root.html.indexOf('data-asset-detail="image"'));
 const toolbar=detail.indexOf('class="asset-detail-toolbar"'),grid=detail.indexOf('class="asset-detail-grid"');
 const tools=detail.indexOf('class="gallery-actions gallery-detail-tools"'),hero=detail.indexOf('class="gallery-hero'),facts=detail.indexOf('class="gallery-facts"');
 assert.ok(toolbar>=0&&toolbar<tools&&tools<grid&&grid<hero&&hero<facts,'Image tools must live in the common action row, outside all scrolling content panes');
 for(const action of ['preview','favorite','prompt','workflow','graph','studio','export','clean-copy']){
  const position=detail.indexOf('data-g-action="'+action+'"');assert.ok(position>tools&&position<grid,action+' belongs in the fixed common action area');
 }
 assert.ok(detail.indexOf('data-g-action="previous"')<toolbar&&detail.indexOf('data-g-action="next"')<toolbar,'Image navigation stays in the title header');
 assert.equal((detail.match(/class="gallery-actions gallery-detail-tools"/g)||[]).length,1,'Do not duplicate commands in the image pane');
 assert.doesNotMatch(detail,/data-g-action="(?:compare|compare-selected)"|Compare from this image|Clear comparison/);
 assert.doesNotMatch(detail,/A1111|Forge/);assert.match(detail,/Generation parameters \(text\)/);assert.match(detail,/not which application created the file/);
 assert.match(detail,/Missing models with only a filename are looked up on Civitai automatically/);
 setLocale('ko');assert.doesNotMatch(f.ui.render(),/gallery\.|A1111|Forge/);assert.match(f.ui.render(),/실제 제작 프로그램을 판별한 정보가 아닙니다/);
});

test('Gallery detail toolbar reveals metadata-dependent commands when background preparation completes',async t=>{
 const workflow={nodes:[{id:1,type:'KSampler'}]},opened=[];
 const metadata={status:'not_found',positive:'',negative:'',parameters:[],references:[],raw:{}};
 const f=await setup(t,{watch:true,relations:[],metadataOverride:metadata,callbacks:{openWorkflow:value=>opened.push(value)}});
 f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 assert.ok(folderControl(f.root,'preview'));assert.ok(folderControl(f.root,'favorite','image_0'));
 for(const action of ['prompt','workflow','graph'])assert.equal(folderControl(f.root,action),undefined,'No '+action+' action is offered before that data exists');
 f.detailResponses.image_0={metadata:{...metadata,status:'available',positive:'Prepared prompt',workflow},originalMetadata:{...metadata,status:'available',positive:'Prepared prompt',workflow}};
 f.items[0].summary={...f.items[0].summary,checkedAt:'2026-09-23T12:00:00Z'};
 await f.timer(3000);await until(()=>f.root.html.includes('data-g-action="workflow"'));
 const detail=f.root.html.slice(f.root.html.indexOf('data-asset-detail="image"')),grid=detail.indexOf('class="asset-detail-grid"');
 assert.ok(detail.indexOf('class="asset-detail-toolbar"')<detail.indexOf('data-g-action="workflow"'));
 assert.ok(detail.indexOf('data-g-action="workflow"')<grid,'Newly available commands stay above the panes after a quiet refresh');
 f.root.click('workflow');assert.deepEqual(opened[0].workflow,workflow);assert.equal(opened[0].source.id,'image_0');
 f.root.click('prompt');assert.equal(f.prompts[0].positive,'Prepared prompt');
});

test('Gallery offers no used-model lookup when the image contains only supporting file references',async t=>{
 const f=await setup(t,{relations:[],generationReferences:[],metadataOverride:{references:[{kind:'vae',name:'supporting-vae.safetensors'}]}});
 f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 assert.equal(folderControl(f.root,'resolve'),undefined);assert.doesNotMatch(f.root.html,/data-related-state=/);
 assert.ok(f.calls.every(call=>call.method==='GET'),'Displaying supporting metadata must not perform an external lookup');
});

test('Gallery completed summary closes without removing results, cached cards or a later scan',async t=>{
 const progress=completedPreparation(),f=await setup(t,{watch:true,sourceOverride:{progress},issues:[skippedPreview()]});await tick();
 assert.match(f.root.html,/Library update complete/);assert.ok(folderControl(f.root,'dismiss-scan-summary'));
 assert.match(f.root.html,/1 skipped/);assert.doesNotMatch(f.root.html,/1 failed/);
 f.root.click('dismiss-scan-summary');await tick();
 assert.doesNotMatch(f.root.html,/asset-progress-local-banner/);assert.match(f.root.html,/fixture-0.png/);assert.ok(folderControl(f.root,'scan-results'));
 assert.equal(f.calls.some(call=>call.method!=='GET'),false,'Closing a result summary never deletes records or restarts scans');
 assert.equal(f.storage.size,1);
 progress.updatedAt='2026-09-23T02:10:00Z';await f.timer(3000);
 assert.doesNotMatch(f.root.html,/asset-progress-local-banner/,'A status heartbeat must not reopen an acknowledged result');
 f.root.click('manage');assert.ok(folderControl(f.root,'scan-results','source'),'Results stay reachable from the registered folder');
 f.root.click('close-manage');
 Object.assign(progress,{status:'running',phase:'preparing',startedAt:'2026-09-23T03:00:00Z'});progress.thumbnails={completed:1,total:2,failed:0,skipped:0};await f.timer(3000);
 assert.match(f.root.html,/Updating your library/);assert.equal(folderControl(f.root,'dismiss-scan-summary'),undefined,'An active scan cannot be dismissed as finished');
 assert.equal(f.storage.size,0);
 Object.assign(progress,{status:'complete',phase:'complete'});progress.thumbnails.skipped=1;await f.timer(1000);
 assert.ok(folderControl(f.root,'dismiss-scan-summary'),'A new completed scan has its own summary');
});

test('Gallery successful preparation clears its banner automatically and does not invent issue actions',async t=>{
 const progress=completedPreparation();progress.thumbnails={completed:2,total:2,failed:0,skipped:0};
 const f=await setup(t,{sourceOverride:{progress}});await tick();
 assert.doesNotMatch(f.root.html,/asset-progress-local-banner/);assert.equal(folderControl(f.root,'scan-results'),undefined);assert.equal(folderControl(f.root,'dismiss-scan-summary'),undefined);
 assert.match(f.root.html,/fixture-0.png/);assert.equal(resultsCalls(f).length,0,'Healthy scans do not fetch an unnecessary issues page');
});

function readyMediaProgress(mediaType,total=1){return{status:'complete',phase:'complete',mediaType,discovered:total,total,indexed:total,metadata:{completed:total,total,pending:0},thumbnails:{completed:total,total,pending:0},search:{completed:total,total,pending:0},relations:{completed:total,total,pending:0}};}
const audioPendingProgress=()=>({...readyMediaProgress('audio',2),status:'running',phase:'preparing',metadata:{completed:1,total:2,pending:1},search:{completed:1,total:2,pending:1},relations:{completed:1,total:2,pending:1}});

for(const mediaType of ['image','video'])test(`completed ${mediaType} Assets hides another media type's preparation while shared folder controls stay active`,async t=>{
 const sharedProgress={...audioPendingProgress(),total:300,indexed:300,mediaType:undefined},f=await setup(t,{count:1,callbacks:{mediaType},itemOverrides:{0:{mediaType,format:mediaType==='video'?'mp4':'png'}},sourceOverride:{progress:readyMediaProgress(mediaType),sharedProgress}});await tick();
 assert.doesNotMatch(f.root.html,/asset-progress-local-banner/);assert.equal(folderControl(f.root,'scan-results'),undefined);assert.equal(folderControl(f.root,'dismiss-scan-summary'),undefined);
 assert.ok([...f.timers.values()].some(timer=>timer.ms===1000),'Shared folder controls continue to receive completion updates');
 f.root.click('manage');assert.ok(folderControl(f.root,'pause-scan','source'));assert.equal(folderControl(f.root,'remove','source')?.disabled,true);assert.equal(folderControl(f.root,'scan','source'),undefined);
 assert.match(f.root.html,/Folder update details cover Images, Videos and Music/);
 f.root.click('remove','source');assert.equal(folderControl(f.root,'confirm-remove','source'),undefined,'An unrelated active preparation cannot allow folder unregistration');
 sharedProgress.status='complete';sharedProgress.phase='complete';for(const stage of ['metadata','search','relations'])Object.assign(sharedProgress[stage],{completed:2,pending:0});await f.timer(1000);f.root.click('close-manage');f.root.click('manage');
 assert.equal(folderControl(f.root,'pause-scan','source'),undefined);assert.ok(folderControl(f.root,'scan','source'));assert.equal(folderControl(f.root,'remove','source')?.disabled,false);assert.doesNotMatch(f.root.html,/asset-progress-local-banner/);
});

test('Music preparation banner uses audio counts and clears when the audio stages finish',async t=>{
 const progress={...audioPendingProgress(),total:43290,indexed:3},sharedProgress={...progress},f=await setup(t,{count:1,callbacks:{mediaType:'audio'},itemOverrides:{0:{mediaType:'audio',format:'flac',file:'song.flac'}},sourceOverride:{progress,sharedProgress}});await tick();
 assert.match(f.root.html,/asset-progress-local-banner/);assert.match(f.root.html,/max="2" value="1" aria-label="Metadata"/);assert.doesNotMatch(f.root.html,/File index|43,290|43290|These scan counts cover all media/);
 Object.assign(progress,{status:'complete',phase:'complete'});for(const stage of ['metadata','search','relations'])Object.assign(progress[stage],{completed:2,pending:0});await f.timer(1000);
 assert.doesNotMatch(f.root.html,/asset-progress-local-banner/);assert.match(f.root.html,/song.flac/);
});

for(const mediaType of ['image','video','audio'])test(`${mediaType} Assets explains the shared folder scan while files are being discovered`,async t=>{
 const progress={...readyMediaProgress(mediaType),status:'running',phase:'discovering',scanScope:'shared',discovered:7,total:null,indexed:0},f=await setup(t,{count:1,callbacks:{mediaType},itemOverrides:{0:{mediaType,format:mediaType==='audio'?'flac':mediaType==='video'?'mp4':'png'}},sourceOverride:{status:'scanning',progress,sharedProgress:progress}});await tick();
 assert.match(f.root.html,/7 found/);assert.match(f.root.html,/aria-label="Discovering files"/);assert.match(f.root.html,/Folder discovery and indexing are shared by Images, Videos and Music/);assert.match(f.root.html,/These scan counts cover all media in the folder/);
 setLocale('ko');assert.match(f.ui.render(),/폴더 탐색과 파일 색인은 이미지, 영상, 음악이 공유합니다/);assert.doesNotMatch(f.ui.render(),/gallery\.shared/);
});

test('dedicated media preparation results keep their source filter and exclude other media issues',async t=>{
 const progress={...readyMediaProgress('image'),status:'error',thumbnails:{completed:0,total:1,skipped:1,pending:0}},f=await setup(t,{callbacks:{mediaType:'image'},sourceOverride:{progress,sharedProgress:progress},issues:[skippedPreview(),skippedPreview({id:'audio-issue',assetId:'audio_1',file:'song.flac',mediaType:'audio'})]});await tick();
 f.root.click('dismiss-scan-summary');assert.deepEqual([...f.storage.keys()],['awiw.gallery.image.dismissed-local-summary.v1']);assert.ok(folderControl(f.root,'scan-results'));
 f.root.click('manage');f.root.click('scan-results','source');await until(()=>f.root.html.includes('data-g-issue="preview-0"'));
 assert.equal(resultsCalls(f).at(-1).query.get('sourceId'),'source');assert.equal(resultsCalls(f).at(-1).query.get('mediaType'),'image');assert.doesNotMatch(f.root.html,/song.flac/);
 assert.ok(folderControl(f.root,'review-issue-image','image_0'));assert.ok(folderControl(f.root,'issue-folder-controls','source'));assert.match(f.root.html,/1 \/ 1 items shown/);
});

test('Gallery scan results separate skipped preview limits from actual failures and keep details escaped in both languages',async t=>{
 const issues=[skippedPreview(),skippedPreview({id:'metadata-1',assetId:'image_1',file:'broken <img onerror="bad">.webp',relativePath:'Untrusted/<path>.webp',sourceName:'<folder>',stage:'metadata',status:'failed',reasonCode:'metadata-read-failed',error:'Decoder <img src=x onerror="bad"> & invalid EXIF'})];
 const progress=completedPreparation();progress.metadata={completed:1,total:2,failed:1};
 const f=await setup(t,{sourceOverride:{progress},issues});await tick();
 f.root.click('scan-results');await until(()=>f.root.html.includes('data-g-issue="metadata-1"'));
 assert.equal(f.root.dialogs.find(dialog=>dialog.dataset.gDialog==='issues')?.open,true);
 assert.match(f.root.html,/74\.77 MiB/);assert.match(f.root.html,/64 MiB/);assert.match(f.root.html,/Skipped/);assert.match(f.root.html,/Failed/);
 assert.match(f.root.html,/broken &lt;img onerror=&quot;bad&quot;&gt;\.webp/);assert.match(f.root.html,/Decoder &lt;img src=x onerror=&quot;bad&quot;&gt; &amp; invalid EXIF/);
 assert.match(f.root.html,/Untrusted\/&lt;path&gt;\.webp/);assert.doesNotMatch(f.root.html,/<img\b[^>]*\bonerror=|gallery\.(?:issue|scanResults|loadedScan)/);
 assert.ok(folderControl(f.root,'review-issue-image','image_0'));assert.ok(folderControl(f.root,'issue-folder-controls','source'));
 setLocale('ko');const korean=f.ui.render();assert.match(korean,/건너뜀/);assert.match(korean,/실패/);assert.match(korean,/74\.77 MiB/);assert.doesNotMatch(korean,/gallery\.(?:issue|scanResults|loadedScan)/);
 assert.equal(resultsCalls(f)[0].query.get('limit'),'50');assert.equal(resultsCalls(f)[0].query.get('offset'),'0');assert.equal(resultsCalls(f)[0].query.has('sourceId'),false);
});

test('Gallery folder results are scoped and link directly to the affected image or folder controls',async t=>{
 const f=await setup(t,{sourceOverride:{progress:completedPreparation()},issues:[skippedPreview(),skippedPreview({id:'other',sourceId:'second',file:'other-source.png'})]});await tick();
 f.root.click('manage');f.root.click('scan-results','source');await until(()=>f.root.html.includes('data-g-issue="preview-0"'));
 assert.equal(resultsCalls(f).at(-1).query.get('sourceId'),'source');assert.doesNotMatch(f.root.html,/other-source.png/);assert.equal(f.root.dialogs.some(dialog=>dialog.dataset.gDialog==='manage'),false);
 f.root.click('issue-folder-controls','source');await tick();
 assert.equal(f.root.dialogs.find(dialog=>dialog.dataset.gDialog==='manage')?.open,true);assert.equal(folderControl(f.root,'toggle-source-details','source')?.expanded,'true');assert.equal(f.root.dialogs.some(dialog=>dialog.dataset.gDialog==='issues'),false);
 f.root.click('scan-results','source');await until(()=>f.root.html.includes('data-g-issue="preview-0"'));
 f.root.click('review-issue-image','image_0');await until(()=>f.root.html.includes('Original generation data'));
 assert.equal(f.root.detail?.dataset.assetId,'image_0');assert.equal(f.root.dialogs.some(dialog=>dialog.dataset.gDialog==='issues'),false);
 assert.ok(f.calls.every(call=>call.method==='GET'),'Reviewing results must not trigger a rescan or external metadata lookup');
});

test('Gallery relation preparation errors expose a results action, the correct stage and the recorded failure in both languages',async t=>{
 const progress={...completedPreparation(),status:'error',thumbnails:{completed:2,total:2,failed:0},relations:{completed:1,total:2,failed:1,pending:0}};
 const issue=skippedPreview({id:'relation-0',stage:'relations',status:'failed',reasonCode:'relations-index-failed',error:'Local resolver <unavailable>'});
 const f=await setup(t,{sourceOverride:{progress},issues:[issue]});await tick();assert.ok(folderControl(f.root,'scan-results'),'A relation error alone makes its results reachable');
 f.root.click('scan-results');await until(()=>f.root.html.includes('data-g-issue="relation-0"'));
 assert.match(f.root.html,/model connections could not be prepared/);assert.match(f.root.html,/Local resolver &lt;unavailable&gt;/);assert.doesNotMatch(f.root.html,/assetProgress\.relations|gallery\.issueRelationsFailed/);
 setLocale('ko');const korean=f.ui.render();assert.match(korean,/모델 연결 정보를 준비하지 못했습니다/);assert.doesNotMatch(korean,/assetProgress\.relations|gallery\.issueRelationsFailed/);
});

test('Gallery scan results paginate without losing prior rows and recover from a failed read',async t=>{
 const issues=Array.from({length:52},(_,index)=>skippedPreview({id:'preview-'+index,file:'large-'+index+'.png'}));
 const f=await setup(t,{sourceOverride:{progress:completedPreparation()},issues});await tick();
 f.root.click('scan-results');await until(()=>f.root.html.includes('data-g-issue="preview-49"'));
 assert.equal((f.root.html.match(/data-g-issue="/g)||[]).length,50);assert.ok(folderControl(f.root,'more-scan-results'));assert.doesNotMatch(f.root.html,/data-g-issue="preview-50"/);
 f.issueResponse.error='Results temporarily <unavailable>';f.root.click('more-scan-results');await until(()=>f.root.html.includes('Results temporarily &lt;unavailable&gt;'));
 assert.equal((f.root.html.match(/data-g-issue="/g)||[]).length,50,'A failed next page must retain previously loaded results');assert.ok(folderControl(f.root,'refresh-scan-results'));
 f.issueResponse.error='';f.root.click('more-scan-results');await until(()=>f.root.html.includes('data-g-issue="preview-51"'));
 assert.equal((f.root.html.match(/data-g-issue="/g)||[]).length,52);assert.equal(folderControl(f.root,'more-scan-results'),undefined);assert.doesNotMatch(f.root.html,/Results temporarily/);
 assert.deepEqual(resultsCalls(f).map(call=>call.query.get('offset')),['0','50','50']);
 f.root.click('refresh-scan-results');await until(()=>resultsCalls(f).length===4&&f.root.html.includes('data-g-issue="preview-49"')&&!f.root.html.includes('data-g-issue="preview-51"'));
 assert.equal(resultsCalls(f).at(-1).query.get('offset'),'0');assert.equal((f.root.html.match(/data-g-issue="/g)||[]).length,50);
});

test('a delayed Gallery result response cannot reopen its closed dialog or replace another view',async t=>{
 const f=await setup(t,{sourceOverride:{progress:completedPreparation()},issues:[skippedPreview()]});await tick();
 f.holds.add('/api/gallery/preparation/issues');f.root.click('scan-results');await until(()=>f.pending.has('/api/gallery/preparation/issues'));
 f.root.click('close-issues');f.root.click('inspect','image_1');await until(()=>f.root.html.includes('Original generation data'));
 const renders=f.root.fullRenders,changes=f.changes.length;await f.release('/api/gallery/preparation/issues');await tick();
 assert.equal(f.root.fullRenders,renders);assert.equal(f.changes.length,changes);assert.equal(f.root.detail?.dataset.assetId,'image_1');assert.equal(f.root.dialogs.some(dialog=>dialog.dataset.gDialog==='issues'),false);assert.doesNotMatch(f.root.html,/large-image.png/);
});

test('Gallery folder chevrons reveal indexed descendants without changing the image filter',async t=>{
 const folders=[{sourceId:'source',folder:'Trips\\2026\\Seoul',count:1},{sourceId:'source',folder:'Trips\\2026\\Busan',count:1}];
 const f=await setup(t,{watch:true,sourceOverride:{path:'D:\\Pictures'},folders});await tick();
 const rootKey=JSON.stringify(['source','']),tripsKey=JSON.stringify(['source','Trips']),yearKey=JSON.stringify(['source','Trips\\2026']),seoulKey=JSON.stringify(['source','Trips\\2026\\Seoul']);
 assert.equal(folderControl(f.root,'toggle-folder',rootKey)?.expanded,'false');
 assert.equal(folderControl(f.root,'folder',tripsKey),undefined,'Initially collapsed roots must not render every descendant');
 const before=f.calls.length;
 f.root.click('toggle-folder',rootKey);await tick();
 assert.equal(folderControl(f.root,'toggle-folder',rootKey)?.expanded,'true');
 assert.equal(folderControl(f.root,'toggle-folder',tripsKey)?.expanded,'false');
 assert.ok(folderControl(f.root,'folder',tripsKey));assert.equal(folderControl(f.root,'folder',yearKey),undefined);
 f.root.click('toggle-folder',tripsKey);await tick();
 assert.ok(folderControl(f.root,'folder',yearKey));assert.equal(folderControl(f.root,'folder',seoulKey),undefined);
 assert.equal(f.calls.length,before,'Expanding folder branches is local UI work, not an image search or disk scan');
 f.root.click('folder',yearKey);await tick();
 let query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.get('sourceId'),'source');assert.equal(query.get('folder'),'Trips\\2026');
 assert.equal(folderControl(f.root,'folder',yearKey)?.pressed,'true');
 assert.ok(folderControl(f.root,'folder',seoulKey),'Selecting a parent also reveals its immediate children');
 assert.doesNotMatch(folderControl(f.root,'folder',seoulKey).label,/Trips|2026/,'Rows show their basename, not repeated full paths');
 const baseline=f.calls.length;f.root.click('toggle-folder',rootKey);await tick();
 assert.equal(f.calls.length,baseline);assert.equal(folderControl(f.root,'folder',yearKey),undefined);
 f.root.click('toggle-folder',rootKey);await tick();
 assert.equal(folderControl(f.root,'folder',yearKey)?.pressed,'true','Collapsing the tree must not clear the selected image scope');
 folders.push({sourceId:'source',folder:'Trips\\2026\\Jeju',count:1});f.source.count++;
 await f.timer(3000);
 assert.equal(folderControl(f.root,'toggle-folder',rootKey)?.expanded,'true');
 assert.equal(folderControl(f.root,'toggle-folder',tripsKey)?.expanded,'true');
 assert.equal(folderControl(f.root,'folder',yearKey)?.pressed,'true');
 assert.ok(folderControl(f.root,'folder',JSON.stringify(['source','Trips\\2026\\Jeju'])),'A newly indexed child appears without collapsing the open branch');
 query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.get('folder'),'Trips\\2026');
});

test('Gallery folder navigation scopes identical relative paths by registered source and resets at a root',async t=>{
 const path='50%_!\\Shared',key=id=>JSON.stringify([id,path]);
 const f=await setup(t,{sourceOverride:{path:'D:\\First\\Pictures',name:'Pictures'},additionalSources:[{id:'second',name:'Pictures',path:'D:\\Second\\Pictures',count:3,status:'ready'}],folders:[{sourceId:'source',folder:path,count:2},{sourceId:'second',folder:path,count:3}]});await tick();
 for(const id of ['source','second']){
  f.root.click('source',id);await tick();
  const rootQuery=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
  assert.equal(rootQuery.get('sourceId'),id);assert.equal(rootQuery.get('folder'),'all');
  assert.equal(folderControl(f.root,'toggle-folder',JSON.stringify([id,'']))?.expanded,'true');
  f.root.click('toggle-folder',JSON.stringify([id,'50%_!']));await tick();
  f.root.click('folder',key(id));await tick();
  const query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
  assert.equal(query.get('sourceId'),id);assert.equal(query.get('folder'),path,'Filter punctuation must survive URL encoding exactly');
  assert.equal(folderControl(f.root,'folder',key(id))?.pressed,'true');
 }
 assert.equal(folderControl(f.root,'folder',key('source'))?.pressed,'false','Same relative paths under another source must not also look selected');
 f.root.click('source','source');await tick();
 const query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.get('sourceId'),'source');assert.equal(query.get('folder'),'all');
 assert.equal(folderControl(f.root,'source','source')?.pressed,'true');
 assert.equal(folderControl(f.root,'folder',key('source'))?.pressed,'false');
});

test('Gallery cached images do not wait for a slow source response and update controls do not block browsing',async t=>{
 const f=await setup(t,{holdSources:true,sourceOverride:{progress:{status:'running',phase:'preparing',discovered:40000,indexed:40000,total:40000,metadata:{completed:12500,total:40000,failed:2},thumbnails:{completed:18000,total:40000,failed:1}}}});
 assert.match(f.root.html,/fixture-0.png/);assert.ok(f.pending.has('/api/gallery/sources'));await f.release('/api/gallery/sources');await tick();
 assert.match(f.root.html,/12,502 \/ 40,000/);assert.match(f.root.html,/18,001 \/ 40,000/);assert.match(f.root.html,/2 failed/);assert.match(f.root.html,/1 failed/);assert.ok([...f.timers.values()].some(timer=>timer.ms===1000));
 f.root.click('manage');assert.match(f.root.html,/Pause update/);assert.doesNotMatch(f.root.html,/C:\\\\ComfyUI/);
 f.root.click('pause-scan','source');await until(()=>f.root.html.includes('Library update paused'));assert.match(f.root.html,/fixture-0.png/);assert.equal(f.source.progress.status,'paused');
 f.root.click('resume-scan','source');await until(()=>f.root.html.includes('Updating your library'));assert.equal(f.source.progress.status,'running');
 assert.deepEqual(f.calls.filter(call=>call.method==='POST').map(call=>call.path),['/api/gallery/sources/source/pause','/api/gallery/sources/source/resume']);
 f.items[0].cacheState='stale';await f.timer(1000);assert.match(f.root.html,/Updating · saved preview/);assert.match(f.root.html,/src="\/api\/gallery\/images\/image_0\/thumbnail"/);
});

test('a background source refresh keeps the existing Gallery while its folder check is pending',async t=>{
 const f=await setup(t,{watch:true});await tick();f.holds.add('/api/gallery/sources');const updating=f.timer(3000);await until(()=>f.pending.has('/api/gallery/sources'));
 assert.match(f.root.html,/fixture-0.png/);f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 await f.release('/api/gallery/sources');await updating;assert.match(f.root.html,/data-asset-id="image_0"/);
});

test('search preparation keeps polling an unwatched Gallery without resetting selection, query or detail edits',async t=>{
 const searchIndex={total:40000,completed:10000,pending:30000,failed:0,partial:true};
 const f=await setup(t,{searchIndex});await tick();
 assert.match(f.root.html,/10,000 \/ 40,000 items ready/);assert.match(f.root.html,/Results may expand/);assert.ok([...f.timers.values()].some(timer=>timer.ms===1000));
 f.root.input({hasAttribute:name=>name==='data-g-search',closest:()=>null},'my prompt');await f.timer(220);
 f.root.click('selection-mode');f.root.click('select-loaded');assert.match(f.root.html,/2 selected/);
 searchIndex.completed=15000;searchIndex.pending=25000;await f.timer(1000);assert.match(f.root.html,/2 selected/);assert.equal((f.root.html.match(/data-g-select-image="image_\d+"[^>]* checked/g)||[]).length,2);
 f.root.click('selection-mode');f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 const baseline=f.calls.filter(call=>call.path==='/api/gallery/images/image_0').length,detail=f.root.detail;
 searchIndex.completed=20000;searchIndex.pending=20000;await f.timer(1000);
 assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images/image_0').length,baseline,'Search-only coverage changes must not refetch the detail');assert.equal(f.root.detail,detail);assert.match(f.root.html,/data-g-search value="my prompt"/);assert.match(f.root.html,/20,000 \/ 40,000 items ready/);
 f.root.click('edit');await until(()=>f.root.editor);const editor=f.root.editor;f.root.input(editor,'Keep this unsaved change');editor.focus();editor.selectionStart=5;
 searchIndex.completed=30000;searchIndex.pending=10000;await f.timer(1000);assert.equal(f.root.editor,editor);assert.equal(editor.value,'Keep this unsaved change');assert.equal(editor.selectionStart,5);
 searchIndex.completed=40000;searchIndex.pending=0;searchIndex.partial=false;await f.timer(1000);assert.match(f.root.html,/Search ready/);assert.doesNotMatch(f.root.html,/Results may expand/);assert.equal([...f.timers.values()].filter(timer=>timer.ms===1000).length,0);
 assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images/image_0').length,baseline);
});

test('search coverage distinguishes incomplete, paused and failed preparation without inventing totals',async t=>{
 const searchIndex={total:null,completed:12,pending:1,failed:0,partial:true};
 const f=await setup(t,{searchIndex,sourceOverride:{progress:{status:'paused',phase:'preparing',search:{completed:12,total:null,failed:0}}}});await tick();
 assert.match(f.root.html,/12 items ready · total still being discovered/);assert.match(f.root.html,/Search preparation is paused/);assert.doesNotMatch(f.root.html,/12 \/ 0/);
 Object.assign(searchIndex,{total:15,completed:12,pending:0,failed:3,partial:true});f.source.progress.status='error';await f.timer(1000);
 assert.match(f.root.html,/3 items need attention/);assert.match(f.root.html,/Rescan their folder to retry/);assert.doesNotMatch(f.root.html,/Search ready/);assert.equal([...f.timers.values()].filter(timer=>timer.ms===1000).length,0);
 setLocale('ko');assert.match(f.ui.render(),/항목 3개 확인 필요/);assert.doesNotMatch(f.ui.render(),/gallery\./);
});

test('Gallery minimum dimensions and exact base model survive background updates and clear explicitly',async t=>{
 const searchIndex={total:2,completed:1,pending:1,failed:0,partial:true};
 const f=await setup(t,{searchIndex});await tick();f.root.click('filters');assert.match(f.root.html,/Minimum width/);assert.match(f.root.html,/Base model \(exact\)/);
 for(const [key,value]of [['minWidth','1024'],['minHeight','1536'],['baseModel','Illustrious']]){
  const before=f.calls.length,field={dataset:{gSelect:key},value:'',hasAttribute:()=>false,closest:()=>null,checkValidity:()=>true};
  f.root.input(field,value);assert.equal(f.calls.length,before,'Typing waits for the shared debounce');assert.match(f.ui.render(),/data-g-action="clear-filters" data-value="" >Clear filters/);
  await f.timer(220);assert.ok(f.calls.slice(before).some(call=>call.query.get(key)===value));
  const after=f.calls.length;f.root.emit('change',field);await tick();assert.equal(f.calls.length,after,'Blurring an already applied filter must not issue another request');
 }
 await f.timer(1000);let query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.get('minWidth'),'1024');assert.equal(query.get('minHeight'),'1536');assert.equal(query.get('baseModel'),'Illustrious');assert.match(f.root.html,/data-g-select="baseModel" value="Illustrious"/);
 f.root.click('clear-filters');await tick();query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 for(const key of ['minWidth','minHeight','baseModel'])assert.equal(query.has(key),false);
});

test('filter typing coalesces rapid edits, ignores invalid dimensions and keeps select changes immediate',async t=>{
 const f=await setup(t,{count:1});await tick();assert.match(f.root.html,/>1 item</);assert.doesNotMatch(f.root.html,/>1 items</);f.root.click('filters');
 const field={dataset:{gSelect:'baseModel'},hasAttribute:()=>false,closest:()=>null};let before=f.calls.length;
 for(const value of ['I','Ill','Illustrious'])f.root.input(field,value);
 assert.equal([...f.timers.values()].filter(timer=>timer.ms===220).length,1);await f.timer(220);
 assert.deepEqual(f.calls.slice(before).filter(call=>call.path==='/api/gallery/images').map(call=>call.query.get('baseModel')),['Illustrious']);
 before=f.calls.length;f.root.input({...field,dataset:{gSelect:'minWidth'},checkValidity:()=>false},'-10');await tick();assert.equal(f.calls.length,before);assert.equal([...f.timers.values()].filter(timer=>timer.ms===220).length,0);
 f.root.emit('change',{dataset:{gSelect:'format'},value:'png',hasAttribute:()=>false});await tick();assert.ok(f.calls.slice(before).some(call=>call.query.get('format')==='png'));
});

test('Gallery metadata and workflow selectors apply immediately, persist through paging and clear together',async t=>{
 const f=await setup(t,{count:130,watch:true});await tick();f.root.click('filters');
 assert.match(f.root.html,/aria-label="Generation metadata"/);assert.match(f.root.html,/aria-label="Embedded workflow"/);
 assert.match(f.root.html,/>No metadata<\/option>/);assert.match(f.root.html,/>No workflow or API graph<\/option>/);assert.match(f.root.html,/>Has API graph<\/option>/);
 for(const [key,value]of [['metadata','present'],['workflow','absent']]){
  const field={dataset:{gSelect:key},value,hasAttribute:()=>false,closest:()=>null};
  const before=f.calls.length;f.root.emit('input',field);f.root.emit('change',field);await tick();
  const requests=f.calls.slice(before).filter(call=>call.path==='/api/gallery/images');
  assert.equal(requests.length,1,'Select input/change produces one immediate request');assert.equal(requests[0].query.get(key),value);
  assert.equal([...f.timers.values()].filter(timer=>timer.ms===220).length,0,'Presence selection must not wait for a typing debounce');
 }
 assert.match(f.ui.render(),/data-g-filter-count[^>]*>2<\/span>/);
 f.root.click('more');await tick();let query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.get('metadata'),'present');assert.equal(query.get('workflow'),'absent');assert.equal(query.get('offset'),'60');
 f.root.click('filters');await f.timer(3000);query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.get('metadata'),'present');assert.equal(query.get('workflow'),'absent');
 f.root.click('filters');assert.match(f.root.html,/<option value="present" selected>/);assert.match(f.root.html,/<option value="absent" selected>/);
 f.root.emit('change',{dataset:{gSelect:'workflow'},value:'graph',hasAttribute:()=>false});await tick();
 assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query.get('workflow'),'graph');
 setLocale('ko');assert.match(f.ui.render(),/생성 메타데이터/);assert.match(f.ui.render(),/미확인 \/ 읽기 불가/);assert.doesNotMatch(f.ui.render(),/gallery\.(metadataFilter|workflowFilter|presenceFilter)/);
 f.root.click('clear-filters');await tick();query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.has('metadata'),false);assert.equal(query.has('workflow'),false);assert.match(f.ui.render(),/data-g-filter-count[^>]*hidden[^>]*>0<\/span>/);
});

test('Gallery refreshes presence filter preparation until classification is ready',async t=>{
 const searchIndex={total:2,completed:2,pending:0,failed:0,presencePending:2,partial:true};
 const f=await setup(t,{searchIndex});await tick();
 assert.match(f.root.html,/Preparing metadata and workflow filters for 2 items/);
 f.root.click('filters');f.root.emit('change',{dataset:{gSelect:'metadata'},value:'unknown',hasAttribute:()=>false});await tick();
 searchIndex.presencePending=0;searchIndex.partial=false;await f.timer(1000);
 assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query.get('metadata'),'unknown');
 assert.match(f.root.html,/Search ready/);assert.doesNotMatch(f.root.html,/Preparing metadata and workflow filters/);
 assert.equal([...f.timers.values()].filter(timer=>timer.ms===1000).length,0);
});

for(const [mediaType,format] of [['image','png'],['video','mp4'],['audio','flac']])test(`${mediaType} file status stays in advanced Filters and survives search, paging, folder and selection changes`,async t=>{
 const itemOverrides=Object.fromEntries(Array.from({length:130},(_,index)=>[index,{mediaType,format,file:`fixture-${index}.${format}`,availability:index<60?'available':'missing'}]));
 const f=await setup(t,{count:130,respectMediaType:true,respectAvailability:true,itemOverrides,callbacks:{mediaType}});
 let dom=new JSDOM(f.ui.render()),doc=dom.window.document;
 assert.equal(doc.querySelector('[data-g-action="filters"]').hidden,false,'All three media libraries share the Filters toggle');
 assert.equal(doc.querySelector('[data-g-select="availability"]'),null,'No extra dropdown is added to the one-line toolbar');dom.window.close();
 f.root.click('selection-mode');f.root.click('inspect','image_0');assert.match(f.root.html,/1 selected/);
 f.root.click('filters');
 dom=new JSDOM(f.ui.render());doc=dom.window.document;
 const field=doc.querySelector('#gallery-advanced-filters [data-g-select="availability"]');assert.ok(field);
 assert.deepEqual([...field.options].map(option=>option.value),['','available','missing']);
 assert.equal(doc.querySelector('.asset-browse-controls [data-g-select="availability"]'),null);
 if(mediaType==='audio')assert.equal(doc.querySelector('[data-g-select="minWidth"],[data-g-select="workflow"]'),null,'Music only gains its relevant file status filter');
 dom.window.close();
 f.root.emit('change',{dataset:{gSelect:'availability'},value:'missing',hasAttribute:()=>false});
 await until(()=>f.root.html.includes('data-g-card="image_60"')&&!f.root.html.includes('data-g-card="image_0"'));
 assert.match(f.root.html,/0 selected/);assert.match(f.ui.render(),/data-g-filter-count[^>]*>1<\/span>/);
 assert.equal((f.root.html.match(/data-g-card=/g)||[]).length,60);
 f.root.click('select-loaded');assert.equal(folderControl(f.root,'batch-remove-records')?.disabled,false);
 f.root.click('more');await until(()=>(f.root.html.match(/data-g-card=/g)||[]).length===70);
 f.root.emit('change',{dataset:{gSelect:'sort'},value:'name',hasAttribute:()=>false});await tick();
 f.root.emit('change',{dataset:{gSelect:'format'},value:format,hasAttribute:()=>false});await tick();
 f.root.click('folder',JSON.stringify(['source','album']));await tick();
 f.root.input({dataset:{},hasAttribute:name=>name==='data-g-search',closest:()=>null},'fixture');await f.timer(220);
 const query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 for(const [key,value] of Object.entries({availability:'missing',mediaType,sourceId:'source',folder:'album',q:'fixture',sort:'name',format}))assert.equal(query.get(key),value,key);
 setLocale('ko');assert.match(f.ui.render(),/파일 상태/);assert.doesNotMatch(f.ui.render(),/gallery\.fileStatus/);
 f.root.click('clear-filters');await tick();const cleared=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(cleared.has('availability'),false);assert.equal(cleared.get('sort'),'name');assert.equal(cleared.get('format'),format);assert.equal(cleared.get('folder'),'album');assert.equal(cleared.get('q'),'fixture');
 assert.ok(f.calls.every(call=>call.method==='GET'),'Filter and selection verification never changes an asset record');
});

test('Gallery exposes bulk file actions beside existing selection and only registered folder drop targets',async t=>{
 const f=await setup(t,{count:2,itemOverrides:{1:{availability:'missing'}},folders:[{sourceId:'source',folder:'Art',count:1}]});
 f.root.click('selection-mode');assert.equal(folderControl(f.root,'batch-delete')?.disabled,true);
 f.root.click('inspect','image_0');assert.equal(folderControl(f.root,'batch-delete')?.disabled,false);assert.equal(folderControl(f.root,'batch-move')?.disabled,false);
 f.root.click('inspect','image_1');assert.equal(folderControl(f.root,'batch-delete')?.disabled,true);assert.equal(folderControl(f.root,'batch-move')?.disabled,true);
 assert.match(f.root.html,/data-asset-move-source="source"/);assert.doesNotMatch(f.root.html,/data-asset-move-source="all"/);
 assert.ok(f.calls.every(call=>call.method==='GET'),'Selection cannot delete or move a file');
});

test('Gallery view, selection and labeled filters retain their state while library preparation updates',async t=>{
 const progress={status:'running',phase:'preparing',discovered:3,indexed:3,total:3,metadata:{completed:1,total:3,failed:0},thumbnails:{completed:1,total:3,failed:0}};
 const f=await setup(t,{count:3,watch:true,sourceOverride:{progress}});await tick();
 assert.equal(folderControl(f.root,'view','small')?.pressed,'false');
 assert.equal(folderControl(f.root,'view','large')?.pressed,'true');
 assert.equal(folderControl(f.root,'selection-mode')?.pressed,'false');
 const baseline=f.calls.length;
 f.root.click('view','small');f.root.click('selection-mode');f.root.click('select-loaded');await tick();
 assert.equal(f.calls.length,baseline,'Changing card size and selecting loaded cards do not reload or scan files');
 assert.equal(folderControl(f.root,'view','small')?.pressed,'true');
 assert.equal(folderControl(f.root,'selection-mode')?.pressed,'true');
 assert.equal(folderControl(f.root,'selection-mode')?.label,'Done');
 assert.match(f.root.html,/3 selected/);
 for(const [key,value]of [['format','png'],['sort','name']]){
  f.root.emit('change',{dataset:{gSelect:key},value,hasAttribute:()=>false});await tick();
  assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query.get(key),value);
 }
 assert.match(f.root.html,/0 selected/,'Filtering clears the previous set of selected records');
 f.root.input({hasAttribute:name=>name==='data-g-search',closest:()=>null},'fixture');await f.timer(220);
 f.root.click('select-loaded');const renders=f.root.fullRenders;
 progress.metadata.completed=2;progress.thumbnails.completed=2;await f.timer(1000);
 const query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.get('q'),'fixture');assert.equal(query.get('format'),'png');assert.equal(query.get('sort'),'name');
 assert.match(f.root.html,/data-g-search value="fixture"/);
 assert.match(f.root.html,/<select[^>]*data-g-select="format"[^>]*>[\s\S]*?<option value="png" selected>/);
 assert.match(f.root.html,/<select[^>]*data-g-select="sort"[^>]*>[\s\S]*?<option value="name" selected>/);
 assert.equal(folderControl(f.root,'view','small')?.pressed,'true');assert.match(f.root.html,/3 selected/);
 assert.equal((f.root.html.match(/data-g-select-image="image_\d+"[^>]* checked/g)||[]).length,3);
 assert.equal(f.root.fullRenders,renders,'Preparation updates must not recreate the Gallery or its controls');
 assert.match(f.root.html,/2 \/ 3/,'The library progress header still updates while browsing controls are in use');
 f.root.click('batch-favorite','true');await until(()=>f.root.html.includes('aria-label="Remove favorite"'));
 assert.deepEqual(f.calls.find(call=>call.path==='/api/gallery/batch').body,{ids:['image_0','image_1','image_2'],action:'favorite',favorite:true});
 assert.ok(f.items.every(item=>item.favorite),'The reorganized selection controls still act on the selected images');
 f.root.click('selection-mode');await tick();
 assert.equal(folderControl(f.root,'selection-mode')?.pressed,'false');assert.equal(folderControl(f.root,'selection-mode')?.label,'Select');
 assert.doesNotMatch(f.root.html,/data-g-select-image=/);
});

test('Gallery overlays exactly two selected thumbnails with an accessible divider and no detail or model requests',async t=>{
 const f=await setup(t,{count:3});await tick();const calls=f.calls.length;
 assert.equal(folderControl(f.root,'compare-selected'),undefined,'Comparison starts in the thumbnail selection controls');
 f.root.click('selection-mode');
 assert.equal(folderControl(f.root,'compare-selected')?.disabled,true);assert.match(f.root.html,/0 selected/);
 f.root.click('compare-selected');assert.doesNotMatch(f.root.html,/data-g-dialog="comparison"/);
 f.root.click('inspect','image_0');assert.equal(folderControl(f.root,'compare-selected')?.disabled,true);
 f.root.click('compare-selected');assert.doesNotMatch(f.root.html,/data-g-dialog="comparison"/);
 f.root.click('inspect','image_1');assert.equal(folderControl(f.root,'compare-selected')?.disabled,false);
 f.root.click('inspect','image_2');assert.equal(folderControl(f.root,'compare-selected')?.disabled,true);
 f.root.click('compare-selected');assert.doesNotMatch(f.root.html,/data-g-dialog="comparison"/);
 f.root.click('inspect','image_2');assert.equal(folderControl(f.root,'compare-selected')?.disabled,false);
 window.scrollY=624;f.root.browser.scrollTop=39;f.root.browser.scrollLeft=7;
 f.root.click('compare-selected');await tick();
 const dialog=f.root.dialogs.find(node=>node.dataset.gDialog==='comparison');assert.ok(dialog?.open);
 assert.equal(f.ui.hasDetail(),false);assert.doesNotMatch(f.root.html,/data-asset-detail=/);
 const comparison=f.root.html.slice(f.root.html.indexOf('<dialog'));
 assert.doesNotMatch(comparison,/gallery\.(?:compare|closeComparison)/,'Comparison controls have English labels');
 setLocale('ko');assert.doesNotMatch(f.ui.render(),/gallery\.(?:compare|closeComparison)/,'Comparison controls also have Korean labels');setLocale('en');
 assert.equal((comparison.match(/class="[^"]*\bgallery-comparison-stage\b/g)||[]).length,1,'Both images share one comparison stage');
 assert.equal((comparison.match(/class="[^"]*\bgallery-comparison-layer\b/g)||[]).length,2,'Each complete image has its own overlay layer');
 assert.doesNotMatch(comparison,/gallery-comparison-grid/,'Comparison must not render the former side-by-side grid');
 const divider=comparison.match(/<input\b[^>]*data-g-compare-position[^>]*>/)?.[0];
 assert.ok(divider,'The overlapping images have a position control');
 for(const attribute of ['type="range"','min="0"','max="100"','value="50"'])assert.ok(divider.includes(attribute),'The divider starts centered and supports the full image: '+attribute);
 assert.match(divider,/aria-label="[^\"]+"/,'The native range has an accessible, translated name');
 for(const id of ['image_0','image_1'])assert.match(comparison,new RegExp('src="/api/gallery/images/'+id+'/thumbnail"[^>]*data-g-preview-original="/api/gallery/images/'+id+'/file"'));
 assert.doesNotMatch(comparison,/fixture-2\.png/);assert.deepEqual(f.changes,[]);assert.equal(f.calls.length,calls,'Comparison reuses loaded image records and does not resolve model metadata');
 f.root.key('ArrowRight');assert.equal(f.ui.hasDetail(),false,'Comparison does not drive single-image navigation');
 f.root.click('close-comparison');assert.doesNotMatch(f.root.html,/data-g-dialog="comparison"/);
 assert.match(f.root.html,/2 selected/);assert.equal(folderControl(f.root,'compare-selected')?.disabled,false);
 assert.equal(window.scrollY,624);assert.equal(f.root.browser.scrollTop,39);assert.equal(f.root.browser.scrollLeft,7);
 f.root.click('compare-selected');const reopened=f.root.dialogs.find(node=>node.dataset.gDialog==='comparison');assert.equal(reopened.cancel(),true,'Escape uses the dialog cancel lifecycle');
 assert.doesNotMatch(f.root.html,/data-g-dialog="comparison"/);assert.match(f.root.html,/2 selected/);assert.deepEqual(f.changes,[]);
 f.root.click('selection-mode');f.root.click('inspect','image_2');await until(()=>f.root.html.includes('Original generation data'));
 assert.doesNotMatch(f.root.html,/data-g-action="compare"|gallery-hero comparing|data-g-dialog="comparison"/,'A previous comparison must not pin an image into ordinary detail');
});

test('Gallery clears thumbnail comparison selections when search or filter scope changes',async t=>{
 const f=await setup(t,{count:3});f.root.click('selection-mode');f.root.click('inspect','image_0');f.root.click('inspect','image_1');
 assert.equal(folderControl(f.root,'compare-selected')?.disabled,false);
 f.root.input({hasAttribute:name=>name==='data-g-search',closest:()=>null},'fixture-2');await f.timer(220);
 assert.match(f.root.html,/0 selected/);assert.equal(folderControl(f.root,'compare-selected')?.disabled,true);
 f.root.click('inspect','image_0');f.root.click('inspect','image_1');f.root.emit('change',{dataset:{gSelect:'format'},value:'png',hasAttribute:()=>false});await tick();
 assert.match(f.root.html,/0 selected/);assert.equal(folderControl(f.root,'compare-selected')?.disabled,true);
});

test('Gallery background updates retain the open comparison surface instead of resetting its divider',async t=>{
 const f=await setup(t,{watch:true});await tick();f.root.click('selection-mode');f.root.click('select-loaded');f.root.click('compare-selected');
 const dialog=f.root.dialogs.find(node=>node.dataset.gDialog==='comparison'),renders=f.root.fullRenders;
 assert.ok(dialog?.open);
 f.items[0].favorite=true;await f.timer(3000);
 assert.equal(f.root.dialogs.find(node=>node.dataset.gDialog==='comparison'),dialog,'The active overlay and its position control survive folder refreshes');
 assert.equal(f.root.fullRenders,renders,'Refreshing cached Gallery records must not rebuild an active comparison');
 assert.equal(dialog.open,true);assert.equal(f.ui.hasDetail(),false);assert.deepEqual(f.changes,[]);
});

test('Gallery comparison closes on workspace unmount without creating image history or reopening on mount',async t=>{
 const f=await setup(t);f.root.click('selection-mode');f.root.click('select-loaded');f.root.click('compare-selected');
 assert.ok(f.root.dialogs.find(node=>node.dataset.gDialog==='comparison')?.open);
 f.ui.unmount();assert.doesNotMatch(f.ui.render(),/data-g-dialog="comparison"/);
 f.root.innerHTML=f.ui.render();f.ui.mount(f.root);await tick();
 assert.doesNotMatch(f.root.html,/data-g-dialog="comparison"|data-asset-detail=/);assert.deepEqual(f.changes,[]);
});

test('advanced Gallery filters keep their values when collapsed and expose a translated disclosure state',async t=>{
 const f=await setup(t,{watch:true});await tick();
 let toggle=folderControl(f.root,'filters');
 assert.equal(toggle?.expanded,'false');assert.ok(toggle.controls,'The disclosure must name its controlled filter panel');
 f.root.click('filters');await tick();toggle=folderControl(f.root,'filters');
 assert.equal(toggle.expanded,'true');assert.ok(f.root.html.includes('id="'+toggle.controls+'"'));
 for(const [key,value]of [['minWidth','1024'],['baseModel','Pony']]){
  f.root.input({dataset:{gSelect:key},hasAttribute:()=>false,closest:()=>null,checkValidity:()=>true},value);await f.timer(220);
 }
 const before=f.calls.length;f.root.click('filters');await tick();
 assert.equal(f.calls.length,before,'Collapsing filters only hides their fields');assert.equal(folderControl(f.root,'filters')?.expanded,'false');
 assert.match(f.root.html,/<span[^>]*data-g-filter-count[^>]*>2<\/span>/,'The collapsed filter button still reveals that two constraints are active');
 await f.timer(3000);let query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.get('minWidth'),'1024');assert.equal(query.get('baseModel'),'Pony');
 f.root.click('filters');await tick();assert.match(f.root.html,/data-g-select="minWidth" value="1024"/);assert.match(f.root.html,/data-g-select="baseModel" value="Pony"/);
 setLocale('ko');f.root.innerHTML=f.ui.render();
 assert.match(f.root.html,/미디어 형식/);assert.match(f.root.html,/미디어 정렬/);assert.equal(folderControl(f.root,'view','small')?.label,'작게');assert.equal(folderControl(f.root,'view','large')?.label,'크게');
 assert.equal(folderControl(f.root,'filters')?.expanded,'true');assert.doesNotMatch(f.root.html,/gallery\./);
 f.root.click('clear-filters');await tick();query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;
 assert.equal(query.has('minWidth'),false);assert.equal(query.has('baseModel'),false);
 assert.match(f.root.html,/<span[^>]*data-g-filter-count[^>]*hidden[^>]*>0<\/span>/,'Clearing the constraints also clears their visible count');
});

test('clearing filters then immediately clearing the query rejects old results before the next debounce',async t=>{
 const f=await setup(t,{count:3});await tick();const search={hasAttribute:name=>name==='data-g-search',closest:()=>null};
 f.root.input(search,'50%_!');await f.timer(220);f.root.click('filters');
 const model={dataset:{gSelect:'baseModel'},hasAttribute:()=>false,closest:()=>null};f.root.input(model,'Pony');await f.timer(220);
 f.holds.add('/api/gallery/images');const renders=f.root.fullRenders;f.root.click('clear-filters');await until(()=>f.pending.has('/api/gallery/images'));
 assert.equal(f.root.fullRenders,renders,'A list filter action must not rebuild the input surface');
 f.root.input(search,'');await f.release('/api/gallery/images');assert.match(f.ui.render(),/data-g-search value=""/);
 await f.timer(220);const query=f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query;assert.equal(query.get('q'),'');assert.equal(query.has('baseModel'),false);assert.match(f.root.html,/data-g-search value=""/);assert.equal((f.root.html.match(/data-g-card=/g)||[]).length,3);
});

test('complete search records still explain unread metadata and stop promising progress after preparation fails',async t=>{
 const searchIndex={total:40000,completed:40000,pending:0,failed:0,partial:true,metadataPending:19000};
 const f=await setup(t,{searchIndex,sourceOverride:{progress:{status:'running',phase:'preparing',metadata:{completed:21000,total:40000,failed:0},search:{completed:40000,total:40000,failed:0}}}});await tick();
 assert.match(f.root.html,/40,000 \/ 40,000 items ready/);assert.match(f.root.html,/Metadata pending for 19,000 items/);assert.doesNotMatch(f.root.html,/>Search ready</);assert.match(f.root.html,/Results may expand/);
 setLocale('ko');assert.match(f.ui.render(),/항목 19,000개의 메타데이터 준비 대기/);setLocale('en');
 f.source.progress.status='error';f.source.progress.metadata.failed=3;searchIndex.metadataPending=3;searchIndex.metadataFailed=3;await f.timer(1000);
 assert.match(f.root.html,/Metadata unavailable for 3 items/);assert.match(f.root.html,/Search needs attention/);assert.match(f.root.html,/Rescan their folder to retry/);assert.doesNotMatch(f.root.html,/Results may expand|Metadata pending/);assert.equal([...f.timers.values()].filter(timer=>timer.ms===1000).length,0);
});

test('prepared metadata refreshes an open Gallery detail once while unsaved edits defer the refresh',async t=>{
 const f=await setup(t,{watch:true});f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 const count=()=>f.calls.filter(call=>call.path==='/api/gallery/images/image_0').length;
 const baseline=count();f.items[0].summary={...f.items[0].summary,checkedAt:'2026-09-22T04:00:00Z',baseModel:'Pony'};await f.timer(3000);assert.equal(count(),baseline+1);
 await f.timer(3000);assert.equal(count(),baseline+1,'The same ready metadata is not repeatedly fetched');
 f.root.click('edit');await until(()=>f.root.editor);const editor=f.root.editor;f.root.input(editor,'Keep my unsaved prompt');f.items[0].summary={...f.items[0].summary,checkedAt:'2026-09-22T05:00:00Z'};await f.timer(3000);assert.equal(count(),baseline+1);assert.equal(f.root.editor,editor);assert.equal(editor.value,'Keep my unsaved prompt');
 f.root.click('cancel-edit');await f.timer(3000);assert.equal(count(),baseline+2);
});

test('a delayed quiet Gallery detail update cannot replace a new selected image',async t=>{
 const f=await setup(t,{watch:true});f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 f.holds.add('/api/gallery/images/image_0');f.items[0].summary={...f.items[0].summary,checkedAt:'2026-09-22T06:00:00Z'};const updating=f.timer(3000);await until(()=>f.pending.has('/api/gallery/images/image_0'));
 f.root.click('inspect','image_1');await until(()=>f.root.html.includes('data-asset-id="image_1"'));await f.release('/api/gallery/images/image_0');await updating;assert.match(f.root.html,/data-asset-id="image_1"/);
});

test('Gallery uses explicit family metadata and groups only primary generation facts',()=>{
 assert.equal(galleryBaseModelCode('Illustrious'),'IL');assert.equal(galleryBaseModelCode('Flux.2 Klein 9B'),'F2K');assert.equal(galleryBaseModelCode('Pony'),'PONY');assert.equal(galleryBaseModelCode('portrait_Pony_v3.safetensors'),'');assert.equal(galleryBaseModelCode(undefined),'');
 const input=[{label:'Sampler name',value:'Euler'},{label:'Noise seed',value:'0'},{label:'Steps',value:0},{label:'CFG scale',value:'4'},{label:'Schedule type',value:'Karras'},{label:'Model',value:'Local model'},{label:'Seed',value:'second sampler seed'}];
 const result=galleryGenerationParameters(input);assert.deepEqual(result.primary.map(item=>item.label),['Steps','CFG','Seed','Sampler','Scheduler']);assert.equal(result.primary[0].value,0);assert.equal(result.primary[2].value,'0');assert.deepEqual(result.extra,input.slice(5));assert.equal(input[0].label,'Sampler name');
});

test('Gallery keeps original prompts and local edits while related cards summarize the model match',async t=>{
 const f=await setup(t,{annotated:true});assert.match(f.root.html,/1024 × 1536<\/span>/);
 assert.doesNotMatch(f.root.html,/gallery-family|gallery-lookup-state/,'Image cards must not look as though an image was synchronized with Civitai');assert.doesNotMatch(f.root.html,/gallery\.lookup/);
 f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 const html=f.root.html;assert.ok(html.indexOf('Original generation data')<html.indexOf('Local edits applied'));assert.ok(html.indexOf('Local edits applied')<html.indexOf('gallery-relations'));assert.match(html,/Original positive &lt;source&gt;/);assert.match(html,/Locally edited positive/);assert.match(html,/Additional generation fields \(1\)/);assert.match(html,/Lookup used models/);assert.match(html,/data-related-state="review"/);assert.match(html,/Check match/);assert.match(html,/Possible local matches \(1\)/);assert.match(html,/\/api\/civitai\/media\/fixture-preview/);
 const related=html.slice(html.indexOf('class="gallery-relations"'));assert.doesNotMatch(related,/Creator name|trigger one|&lt;img onerror|Matching file bytes|Confirmed file match|Confirmed file ID|Model ID|Version ID|File ID/,'Related cards leave provider metadata in the model detail');
 f.root.click('model','civitai:34');f.root.click('model','model_1');f.root.click('prompt');f.root.click('copy','original-positive');await tick();
 assert.deepEqual(f.searches,[]);assert.deepEqual(f.models,['civitai:34','model_1']);assert.equal(f.prompts[0].positive,'Locally edited positive');assert.deepEqual(f.prompts[0].sourceReference,{type:'gallery',id:'image_0'});assert.deepEqual(f.copies,['Original positive <source>']);
 f.root.click('resolve');await until(()=>f.calls.some(call=>call.path.endsWith('/resolve')));await until(()=>!f.root.html.includes('Looking up used models…'));
 assert.deepEqual(f.calls.filter(call=>call.method!=='GET').map(({path,body})=>({path,body})),[{path:'/api/gallery/images/image_0/resolve',body:{}}]);
 setLocale('ko');assert.match(f.ui.render(),/Civitai에서 사용모델 조회/);assert.match(f.ui.render(),/원본 생성 정보/);assert.doesNotMatch(f.ui.render(),/gallery\./);
});

test('watch polling keeps all loaded pages, the workspace detail and unsaved editor nodes',async t=>{
 const f=await setup(t,{count:181,watch:true});
 for(const expected of [120,180]){f.root.click('more');await until(()=>(f.root.html.match(/data-g-card=/g)||[]).length===expected);}
 f.root.click('inspect','image_130');await until(()=>f.root.html.includes('Original generation data'));f.root.click('edit');await until(()=>f.root.editor);
 const detail=f.root.detail,editor=f.root.editor,content=f.root.content,expansion=f.root.expansions.find(node=>node.dataset.gExpansion==='file');
 f.root.input(editor,'Unsaved editor text with cursor');editor.selectionStart=8;editor.selectionEnd=14;editor.scrollTop=45;editor.focus();content.scrollTop=217;expansion.open=true;
 const baseline={full:f.root.fullRenders,partial:f.root.partialRenders,close:f.root.closes,detailCalls:f.calls.filter(call=>call.path==='/api/gallery/images/image_130').length};
 f.items[0].favorite=true;const before=f.calls.length;await f.timer(3000);
 assert.equal((f.root.html.match(/data-g-card=/g)||[]).length,180);assert.equal(f.root.detail,detail);assert.equal(f.root.editor,editor);assert.equal(f.root.content,content);assert.equal(editor.value,'Unsaved editor text with cursor');assert.equal(editor.selectionStart,8);assert.equal(editor.selectionEnd,14);assert.equal(editor.scrollTop,45);assert.equal(content.scrollTop,217);assert.equal(expansion.open,true);assert.equal(f.root.fullRenders,baseline.full);assert.equal(f.root.closes,baseline.close);assert.ok(f.root.partialRenders>baseline.partial);
 assert.deepEqual(f.calls.slice(before).filter(call=>call.path==='/api/gallery/images').map(call=>[call.query.get('offset'),call.query.get('limit')]),[['0','120'],['120','60']]);
 assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images/image_130').length,baseline.detailCalls,'A watcher must not refetch and reset the open editor');
 const writes=f.root.partialRenders;await f.timer(3000);assert.equal(f.root.partialRenders,writes,'Unchanged polling must leave the whole DOM alone');
 f.root.click('cancel-edit');await tick();const start=f.calls.length;
 f.root.input({hasAttribute:name=>name==='data-g-search',closest:()=>null},'new query');await f.timer(220);
 assert.equal((f.root.html.match(/data-g-card=/g)||[]).length,60,'A user search starts a new pagination window');assert.equal(f.calls.slice(start).find(call=>call.path==='/api/gallery/images').query.get('q'),'new query');
});

test('opening an image renders the shared three-column detail with its cached thumbnail before metadata arrives',async t=>{
 const f=await setup(t);const origin=f.root.click('inspect','image_0');
 assert.equal(f.ui.hasDetail(),true);
 assert.match(f.root.html,/<div class="asset-browser gallery-browser"[^>]* hidden inert aria-hidden="true">/);
 assert.match(f.root.html,/<section class="asset-detail" data-asset-detail="image" data-asset-id="image_0"/);
 assert.match(f.root.html,/<img data-asset-image src="\/api\/gallery\/images\/image_0\/thumbnail"/);
 assert.doesNotMatch(f.root.html,/<dialog/,'The detail is a workspace, with no modal or backdrop');
 assert.deepEqual(f.changes,[{value:{type:'image',id:'image_0'},options:{origin}}]);
 await until(()=>f.root.html.includes('Original generation data'));
 const visual=f.root.html.indexOf('data-asset-hero'),content=f.root.html.indexOf('class="asset-detail-content"'),related=f.root.html.indexOf('class="asset-detail-related"');
 assert.ok(visual<content&&content<related);
 for(const label of ['Original generation data','Collection membership','Local file','Original embedded fields'])assert.ok(f.root.html.indexOf(label)>content&&f.root.html.indexOf(label)<related,label+' belongs in the center column');
 assert.ok(f.root.html.indexOf('class="gallery-relations"')>related,'Used model evidence belongs in the right column');
 assert.match(f.root.html,/<img data-asset-image src="\/api\/gallery\/images\/image_0\/thumbnail"[^>]*data-g-preview-original="\/api\/gallery\/images\/image_0\/file"/,'Metadata does not replace the cached thumbnail before the full original is decoded');
 f.root.click('preview');assert.match(f.root.html,/<div><img src="\/api\/gallery\/images\/image_0\/file"/,'The explicit full preview still uses the original');
});

test('Gallery only formats raw embedded fields when their disclosure opens and retains them through redraws',async t=>{
 const f=await setup(t);await f.ui.open('image_0',{navigate:false});await tick();
 assert.doesNotMatch(f.root.html,/Original raw fields/,'Closed raw metadata is not serialized into the initial detail DOM');
 const raw=f.root.expansions.find(node=>node.dataset.gExpansion==='raw'),content={textContent:''};raw.querySelector=()=>content;raw.open=true;f.root.emit('toggle',raw);
 assert.deepEqual(JSON.parse(content.textContent),{parameters:'Original raw fields'});
 f.root.click('preview');assert.match(f.root.html,/data-g-expansion="raw" open/);assert.match(f.root.html,/Original raw fields/);
 const closed=f.root.expansions.find(node=>node.dataset.gExpansion==='raw');closed.open=false;f.root.emit('toggle',closed);f.root.click('close-preview');assert.doesNotMatch(f.root.html,/Original raw fields/);
 await f.ui.open('image_1',{navigate:false});assert.doesNotMatch(f.root.html,/Original raw fields/,'A new asset starts with raw fields collapsed');
});

test('Close restores the loaded browser position and history restore does not create navigation entries',async t=>{
 const f=await setup(t,{count:75});f.root.click('more');await until(()=>(f.root.html.match(/data-g-card=/g)||[]).length===75);
 f.root.input({hasAttribute:name=>name==='data-g-search',closest:()=>null},'fixture');await f.timer(220);
 f.root.click('more');await until(()=>(f.root.html.match(/data-g-card=/g)||[]).length===75);
 window.scrollY=762;f.root.browser.scrollTop=41;f.root.scope.scrollTop=184;f.root.results.scrollTop=1072;f.root.click('inspect','image_72');await until(()=>f.root.html.includes('Original generation data'));
 assert.equal(window.scrollY,0);f.root.closeDetail();await until(()=>!f.ui.hasDetail());await tick();
 assert.equal(window.scrollY,762);assert.equal(f.root.browser.scrollTop,41);assert.equal((f.root.html.match(/data-g-card=/g)||[]).length,75);assert.match(f.root.html,/data-g-search value="fixture"/);assert.doesNotMatch(f.root.html,/gallery-browser" hidden/);assert.equal(f.changes.at(-1).value,null);
 assert.equal(f.root.scope.scrollTop,184);assert.equal(f.root.results.scrollTop,1072);
 const changeCount=f.changes.length;await f.ui.open('image_72',{history:false,navigate:false});assert.equal(f.navigations.length,0);assert.equal(f.changes.length,changeCount);assert.equal(f.ui.hasDetail(),true);
 await f.ui.closeDetail({history:false});assert.equal(f.changes.length,changeCount);assert.equal(f.ui.hasDetail(),false);assert.equal(window.scrollY,762);
 f.ui.unmount();window.scrollY=0;f.root.innerHTML=f.ui.render();f.ui.mount(f.root);await tick();
 assert.equal(window.scrollY,762,'Returning from another workspace restores the browser position');assert.match(f.root.html,/data-g-search value="fixture"/);assert.equal((f.root.html.match(/data-g-card=/g)||[]).length,75);
 assert.equal(f.root.scope.scrollTop,184);assert.equal(f.root.results.scrollTop,1072);
});

test('Gallery retains independent category and result scroll across full redraws, while new filters reset only the results',async t=>{
 const f=await setup(t,{count:75});f.root.scope.scrollTop=153;f.root.results.scrollTop=811;
 const previousPane=f.root.results;f.root.click('view','small');
 assert.notEqual(f.root.results,previousPane,'A full redraw creates replacement panes');
 assert.equal(f.root.scope.scrollTop,153);assert.equal(f.root.results.scrollTop,811);
 f.root.click('selection-mode');assert.equal(f.root.scope.scrollTop,153);assert.equal(f.root.results.scrollTop,811);
 f.root.click('filters');assert.equal(f.root.scope.scrollTop,153);assert.equal(f.root.results.scrollTop,811);
 f.root.click('more');await until(()=>(f.root.html.match(/data-g-card=/g)||[]).length===75);
 assert.equal(f.root.scope.scrollTop,153);assert.equal(f.root.results.scrollTop,811);
 f.root.input({hasAttribute:name=>name==='data-g-search',closest:()=>null},'fixture');await f.timer(220);
 assert.equal(f.root.scope.scrollTop,153,'Search leaves the category tree in place');assert.equal(f.root.results.scrollTop,0);
 f.root.results.scrollTop=401;f.root.click('source','source');await tick();
 assert.equal(f.root.scope.scrollTop,153);assert.equal(f.root.results.scrollTop,0,'Choosing another scope starts results at the top');
});

test('related model previews carry their origin into local and remote model details',async t=>{
 const f=await setup(t,{remoteOnly:true});await f.ui.open('image_0',{navigate:false});
 assert.ok(folderControl(f.root,'model','civitai:34'));assert.match(f.root.html,/data-related-state="remote"/);assert.match(f.root.html,/Not in library/);
 const related=f.root.html.slice(f.root.html.indexOf('class="gallery-relations"'));assert.doesNotMatch(related,/data-g-action="(?:remote-model|download)"/,'The related card opens the cached AWIW detail without a search or download action');
 const origin=f.root.click('model','civitai:34');
 assert.deepEqual(f.models,['civitai:34']);assert.deepEqual(f.modelOptions,[{origin,fromDetail:true}]);
 assert.deepEqual(f.searches,[]);assert.ok(f.calls.every(call=>call.method==='GET'&&!call.path.startsWith('/api/civitai/')),'Opening an image reads cached relations without automatic remote lookup');
});

test('name-only missing model cards offer explicit Civitai candidate search without an identifier lookup or download',async t=>{
 const reference={kind:'lora',name:'Old model <unknown>.safetensors'};
 const f=await setup(t,{generationReferences:[reference],metadataOverride:{references:[reference]},relations:[{reference,referenceKey:'ref-old',canLink:true,remote:null,candidates:[],status:'unresolved'}],detailResponses:{image_0:{modelLinksRevision:'revision-old'}}});
 await f.ui.open('image_0',{navigate:false});
 assert.equal(folderControl(f.root,'find-model','ref-old')?.label,'Search Civitai');
 assert.equal(folderControl(f.root,'resolve'),undefined,'A filename alone must not offer a hash/AIR lookup that does nothing');
 assert.equal(folderControl(f.root,'unlink-model','ref-old'),undefined);assert.match(f.root.html,/Old model &lt;unknown&gt;\.safetensors/);
 assert.ok(f.calls.every(call=>call.method==='GET'&&!call.path.startsWith('/api/civitai/')),'Opening an old image does not send names remotely or start a download');
 assert.deepEqual(f.models,[]);
 setLocale('ko');assert.match(f.ui.render(),/Civitai 검색/);assert.doesNotMatch(f.ui.render(),/gallery\.searchModelName/);
});

test('linked missing model cards open the internal model detail for file selection before any download',async t=>{
 const reference={kind:'checkpoint',name:'Original model.safetensors'},remote={versionId:73,name:'Resolved model',version:'v1'};
 const f=await setup(t,{generationReferences:[reference],relations:[{reference,remote,candidates:[],referenceKey:'ref-73',canLink:true,userLink:{versionId:73},status:'matched'}],detailResponses:{image_0:{modelLinksRevision:'revision-73'}}});
 await f.ui.open('image_0',{navigate:false});const related=f.root.html.slice(f.root.html.indexOf('class="gallery-relations"'));
 assert.match(related,/Linked by you · Not in library/);assert.match(related,/Details &amp; download/);assert.equal(folderControl(f.root,'find-model','ref-73')?.label,'Change link');assert.equal(folderControl(f.root,'unlink-model','ref-73')?.label,'Unlink');
 const origin=f.root.click('model','civitai:73');await tick();assert.deepEqual(f.models,['civitai:73']);assert.deepEqual(f.modelOptions,[{fromDetail:true,origin}]);
 assert.ok(f.calls.every(call=>!call.path.includes('/download')&&call.method==='GET'),'Card action navigates to version details and never downloads automatically');
});

test('removing a manually confirmed model link uses the image revision and restores its unresolved card',async t=>{
 const reference={kind:'lora',name:'Old style.safetensors'},key='ref-style';
 const unresolved={reference,referenceKey:key,canLink:true,remote:null,candidates:[],status:'unresolved'};
 const f=await setup(t,{relations:[{...unresolved,remote:{versionId:8,name:'Linked style'},userLink:{versionId:8}}],generationReferences:[reference],detailResponses:{image_0:{modelLinksRevision:'revision-before'}},modelLinkResponse:{modelLinksRevision:'revision-after',relations:[unresolved]}});
 await f.ui.open('image_0',{navigate:false});f.root.click('unlink-model',key);await until(()=>folderControl(f.root,'find-model',key)?.label==='Search Civitai');
 const writes=f.calls.filter(call=>call.method!=='GET');assert.equal(writes.length,1);assert.equal(writes[0].path,'/api/gallery/images/image_0/model-links');assert.equal(writes[0].method,'DELETE');assert.deepEqual(writes[0].body,{referenceKey:key,modelLinksRevision:'revision-before'});
 assert.equal(folderControl(f.root,'unlink-model',key),undefined);assert.match(f.root.html,/Not identified/);assert.doesNotMatch(f.root.html,/Linked by you/);
 assert.match(f.root.html,/Original positive &lt;source&gt;/,'Removing a connection must leave original generation metadata intact');
});

test('confirmed related model cards use the local title, thumbnail and detail target',async t=>{
 const f=await setup(t,{relations:[{reference:{name:'Embedded filename',hash:'abc123'},remote:{versionId:34,name:'Remote title',previewUrl:'/api/civitai/media/remote-cover'},candidates:[{id:'model_1',name:'Local filename',confidence:'exact',basis:'SHA256'}]}]});
 await f.ui.open('image_0',{navigate:false});await until(()=>f.root.html.includes('Local model title'));
 const related=f.root.html.slice(f.root.html.indexOf('class="gallery-relations"'));
 assert.match(related,/data-related-state="local"/);assert.match(related,/In library/);assert.match(related,/src="\/api\/models\/model_1\/preview(?:[?"][^>]*)?/);assert.match(related,/Local model title/);
 assert.ok(folderControl(f.root,'model','model_1'));assert.equal(folderControl(f.root,'model','civitai:34'),undefined);assert.doesNotMatch(related,/Possible local matches|Remote title|Embedded filename|abc123|Download/);
 const origin=f.root.click('model','model_1');assert.deepEqual(f.models,['model_1']);assert.deepEqual(f.modelOptions,[{origin,fromDetail:true}]);assert.deepEqual(f.searches,[]);
 assert.equal(f.calls.filter(call=>call.path==='/api/models/model_1').length,1);assert.ok(f.calls.every(call=>call.method==='GET'&&!call.path.startsWith('/api/civitai/')),'Local thumbnail hydration must not trigger Civitai synchronization');
});

test('unique filename matches show the owned preview and open local details without search or download actions',async t=>{
 const reference={kind:'checkpoint',name:'SDXL\\ApexBlend_v10.safetensors'};
 const f=await setup(t,{generationReferences:[reference],relations:[{reference,referenceKey:'filename-ref',canLink:true,candidates:[{id:'model_1',name:'apexblend_v10',confidence:'resource',basis:'filename'}],status:'matched'}]});
 await f.ui.open('image_0',{navigate:false});await until(()=>f.root.html.includes('Local model title'));
 const related=f.root.html.slice(f.root.html.indexOf('class="gallery-relations"'));
 assert.match(related,/data-related-state="local"/);assert.match(related,/In library · filename match/);assert.match(related,/\/api\/models\/model_1\/preview/);
 assert.doesNotMatch(related,/Possible local matches|Details &amp; download|Search Civitai/);assert.equal(folderControl(f.root,'find-model','filename-ref'),undefined);
 f.root.click('model','model_1');assert.deepEqual(f.models,['model_1']);assert.ok(f.calls.every(c=>c.method==='GET'&&!c.path.startsWith('/api/civitai/')));
 setLocale('ko');assert.match(f.ui.render(),/보유 모델 · 파일명 일치/);
});

test('a short hash corroborated by the owned Civitai file uses the owned thumbnail rather than the download detail',async t=>{
 const reference={kind:'checkpoint',name:'ApexBlend_v10.safetensors',hash:'68396603ee',algorithm:'AUTOV2'};
 const f=await setup(t,{generationReferences:[reference],relations:[{reference,remote:{versionId:34,name:'ApexBlend'},candidates:[{id:'model_1',name:'apexblend_v10',confidence:'resource',basis:'AutoV2 + Civitai SHA256'}],status:'matched'}]});
 await f.ui.open('image_0',{navigate:false});await until(()=>f.root.html.includes('Local model title'));
 const related=f.root.html.slice(f.root.html.indexOf('class="gallery-relations"'));
 assert.match(related,/In library/);assert.match(related,/\/api\/models\/model_1\/preview/);assert.doesNotMatch(related,/Possible local matches|Details &amp; download|filename match/);
 assert.ok(folderControl(f.root,'model','model_1'));assert.equal(folderControl(f.root,'model','civitai:34'),undefined);
});

test('ambiguous related models show named candidate choices without selecting the first local file',async t=>{
 const f=await setup(t,{relations:[{reference:{name:'Ambiguous embedded model'},remote:{versionId:34,name:'Remote title',previewUrl:'/api/civitai/media/remote-cover'},candidates:[{id:'first',name:'First local file',confidence:'exact'},{id:'second',name:'Second local file',confidence:'exact'}]}]});
 await f.ui.open('image_0',{navigate:false});
 const related=f.root.html.slice(f.root.html.indexOf('class="gallery-relations"')),disclosure=related.indexOf('<details');
 assert.match(related,/data-related-state="review"/);assert.match(related,/Check match/);assert.match(related,/Possible local matches \(2\)/);assert.ok(disclosure>0);assert.doesNotMatch(related.slice(0,disclosure),/data-value="(?:first|second)"/,'The primary card must not pick a local match from an ambiguous set');
 assert.ok(folderControl(f.root,'model','civitai:34'));for(const [id,name] of [['first','First local file'],['second','Second local file']]){const choice=folderControl(f.root,'model',id);assert.ok(choice);assert.match(choice.label,/View candidate/);assert.ok(choice.label.includes(name));}
 assert.deepEqual(f.models,[]);assert.equal(f.calls.some(call=>call.path.startsWith('/api/models/')),false,'Candidate thumbnails are not fetched as confirmed matches');
 f.root.click('model','civitai:34');f.root.click('model','second');assert.deepEqual(f.models,['civitai:34','second']);assert.deepEqual(f.searches,[]);
});

test('unverified and unidentified related models remain honest, escaped and free of download actions',async t=>{
 const f=await setup(t,{relations:[{reference:{name:'Unverified <model>'},candidates:[{id:'candidate',name:'Candidate <img onerror="bad">',confidence:'candidate'}]},{reference:{name:'Unknown <img src=x onerror="bad">'},candidates:[]},{reference:{name:'Metadata name'},remote:{versionId:34,name:'Provider <img onerror="bad">',previewUrl:'https://untrusted.example/preview.jpg'},candidates:[]}]});
 await f.ui.open('image_0',{navigate:false});const related=f.root.html.slice(f.root.html.indexOf('class="gallery-relations"'));
 assert.match(related,/data-related-state="review"/);assert.match(related,/data-related-state="unresolved"/);assert.match(related,/data-related-state="remote"/);assert.match(related,/Check match/);assert.match(related,/Not identified/);assert.match(related,/Not in library/);
 assert.match(related,/Candidate &lt;img onerror=&quot;bad&quot;&gt;/);assert.match(related,/Unknown &lt;img src=x onerror=&quot;bad&quot;&gt;/);assert.match(related,/Provider &lt;img onerror=&quot;bad&quot;&gt;/);assert.doesNotMatch(related,/<img\b[^>]*\bonerror=|https:\/\/untrusted|data-g-action="download"|>Download</);
 assert.deepEqual(f.models,[]);assert.ok(folderControl(f.root,'model','civitai:34'));assert.equal(f.calls.some(call=>call.path.startsWith('/api/models/')),false);
 const first=related.slice(0,related.indexOf('<details'));assert.doesNotMatch(first,/data-g-action="model"/,'An unverified resource without provider identity has no implied main target');
});

test('a failed local card hydration preserves the confirmed model navigation and the image detail',async t=>{
 const f=await setup(t,{relations:[{reference:{name:'Embedded model'},candidates:[{id:'missing-preview',name:'Saved local title',confidence:'resource'}]}],modelDetails:{'missing-preview':null}});
 await f.ui.open('image_0',{navigate:false});await tick();
 assert.match(f.root.html,/Original generation data/);assert.match(f.root.html,/data-related-state="local"/);assert.match(f.root.html,/Saved local title/);assert.ok(folderControl(f.root,'model','missing-preview'));assert.doesNotMatch(f.root.html,/Model unavailable/);
 f.root.click('model','missing-preview');assert.deepEqual(f.models,['missing-preview']);assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('delayed related model hydration cannot restore a previously selected image',async t=>{
 const relations=[{reference:{name:'Embedded model'},candidates:[{id:'model_1',name:'Saved local title',confidence:'exact'}]}],f=await setup(t,{relations});
 f.holds.add('/api/models/model_1');await f.ui.open('image_0',{navigate:false});await until(()=>f.pending.has('/api/models/model_1'));
 relations.length=0;await f.ui.open('image_1',{navigate:false});assert.equal(f.root.detail?.dataset.assetId,'image_1');const changes=f.changes.length;
 await f.release('/api/models/model_1');
 assert.equal(f.root.detail?.dataset.assetId,'image_1');assert.equal(f.changes.length,changes);assert.doesNotMatch(f.root.html,/Local model title|Saved local title/,'A late thumbnail response must not inject the previous image relation into the new detail');
});

test('closing an image while its local model preview is pending leaves the Gallery browser open',async t=>{
 const f=await setup(t,{relations:[{reference:{name:'Embedded model'},candidates:[{id:'model_1',name:'Saved local title',confidence:'resource'}]}]});
 f.holds.add('/api/models/model_1');await f.ui.open('image_0',{navigate:false});await until(()=>f.pending.has('/api/models/model_1'));
 await f.ui.closeDetail();assert.equal(f.ui.hasDetail(),false);const renders=f.root.fullRenders,changes=f.changes.length;
 await f.release('/api/models/model_1');
 assert.equal(f.ui.hasDetail(),false);assert.equal(f.root.fullRenders,renders);assert.equal(f.changes.length,changes);assert.doesNotMatch(f.root.html,/data-asset-detail=|Local model title/);assert.match(f.root.html,/fixture-0.png/);
});

test('finishing related model hydration preserves an active prompt draft and its cursor',async t=>{
 const f=await setup(t,{relations:[{reference:{name:'Embedded model'},candidates:[{id:'model_1',name:'Saved local title',confidence:'exact'}]}]});
 f.holds.add('/api/models/model_1');await f.ui.open('image_0',{navigate:false});await until(()=>f.pending.has('/api/models/model_1'));
 f.root.click('edit');await until(()=>f.root.editor);const editor=f.root.editor;f.root.input(editor,'Keep this unsaved prompt');editor.focus();editor.selectionStart=5;editor.selectionEnd=9;editor.scrollTop=34;const renders=f.root.fullRenders;
 await f.release('/api/models/model_1');
 assert.equal(f.root.editor,editor);assert.equal(editor.value,'Keep this unsaved prompt');assert.equal(editor.selectionStart,5);assert.equal(editor.selectionEnd,9);assert.equal(editor.scrollTop,34);assert.equal(document.activeElement,editor);assert.equal(f.root.fullRenders,renders,'A completed model preview must not replace active editor nodes');
 f.root.click('cancel-edit');await until(()=>f.root.html.includes('Local model title'));assert.equal(f.calls.filter(call=>call.path==='/api/models/model_1').length,1,'Completed hydration is reused after the editor closes');
});

test('history return from a model detail preserves the original Gallery browser position without a mount scroll jump',async t=>{
 const f=await setup(t);window.scrollY=937;f.root.browser.scrollTop=53;f.root.browser.scrollLeft=11;f.root.scope.scrollTop=127;f.root.results.scrollTop=954;
 f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 assert.equal(window.scrollY,0);f.ui.unmount();
 // The app has returned from another module and has mounted Gallery at the
 // detail position. It restores the image before the mount microtask runs.
 window.scrollY=0;f.root.innerHTML=f.ui.render();f.ui.mount(f.root);
 const restore=f.ui.open('image_0',{history:false,navigate:false,restoring:true});await tick();
 assert.equal(f.ui.hasDetail(),true);assert.equal(window.scrollY,0,'Queued list restoration must skip the already reopened detail');
 await restore;assert.equal(f.changes.length,1,'History restoration must not push another entry');
 await f.ui.closeDetail({history:false});
 assert.equal(window.scrollY,937,'The other workspace position must not replace the saved Gallery list position');
 assert.equal(f.root.browser.scrollTop,53);assert.equal(f.root.browser.scrollLeft,11);
 assert.equal(f.root.scope.scrollTop,127);assert.equal(f.root.results.scrollTop,954,'The original results pane position survives detail history hydration');
});

test('Back from a related model immediately restores complete image information and panel position before its refresh returns',async t=>{
 const f=await setup(t,{remoteOnly:true}),path='/api/gallery/images/image_0';
 await f.ui.open('image_0',{navigate:false});
 f.root.content.scrollTop=241;f.root.related.scrollTop=63;f.root.related.open=false;f.root.visual.scrollTop=27;
 f.root.expansions.find(node=>node.dataset.gExpansion==='file').open=true;
 const raw=f.root.expansions.find(node=>node.dataset.gExpansion==='raw');raw.open=true;raw.querySelector=()=>({textContent:''});f.root.emit('toggle',raw);
 f.root.click('model','civitai:34');assert.deepEqual(f.models,['civitai:34']);
 f.ui.unmount();f.ui.unmount(); // The app may tear down once more when the Gallery mounts.
 f.root.innerHTML=f.ui.render();f.ui.mount(f.root);f.holds.add(path);
 const changes=f.changes.length,restoring=f.ui.open('image_0',{navigate:false,history:false,restoring:true});
 assert.ok(f.pending.has(path),'The fresh read is deliberately unresolved');
 assert.equal(f.root.detail?.dataset.assetId,'image_0');assert.match(f.root.html,/Original generation data|Original positive &lt;source&gt;/);
 assert.match(f.root.html,/Provider model/);assert.match(f.root.html,/Original raw fields/);
 assert.doesNotMatch(f.root.html,/class="asset-detail-loading"/,'Cached detail must not be hidden behind another loading screen');
 assert.equal(f.root.content.scrollTop,241);assert.equal(f.root.related.scrollTop,63);assert.equal(f.root.visual.scrollTop,27);assert.equal(f.root.related.open,false);
 assert.equal(f.root.expansions.find(node=>node.dataset.gExpansion==='file').open,true);assert.equal(f.root.expansions.find(node=>node.dataset.gExpansion==='raw').open,true);
 assert.equal(f.changes.length,changes,'A history return must not create another navigation entry');
 f.detailResponses.image_0={originalMetadata:{positive:'Newly saved generation information',negative:'',parameters:[],references:[],raw:{}},metadata:{positive:'Newly saved generation information'},relations:[]};
 await f.release(path);await restoring;
 assert.match(f.root.html,/Newly saved generation information/);assert.doesNotMatch(f.root.html,/class="asset-detail-loading"/);
 assert.equal(f.root.content.scrollTop,241);assert.equal(f.root.related.scrollTop,63);assert.equal(f.root.related.open,false);assert.equal(f.changes.length,changes);
});

test('a never-opened image still reports loading during a history restore instead of showing another cached image',async t=>{
 const f=await setup(t),path='/api/gallery/images/image_1';await f.ui.open('image_0',{navigate:false});f.ui.unmount();
 f.root.innerHTML=f.ui.render();f.ui.mount(f.root);f.holds.add(path);
 const restoring=f.ui.open('image_1',{navigate:false,history:false,restoring:true});
 assert.equal(f.root.detail?.dataset.assetId,'image_1');assert.match(f.root.html,/class="asset-detail-loading"/);
 assert.doesNotMatch(f.root.html,/Original generation data/);assert.match(f.root.html,/image_1\/thumbnail/);
 await f.release(path);await restoring;assert.match(f.root.html,/Original generation data/);assert.doesNotMatch(f.root.html,/class="asset-detail-loading"/);
});

test('a delayed history refresh cannot reopen a closed image or replace the next image',async t=>{
 const f=await setup(t),path='/api/gallery/images/image_0';await f.ui.open('image_0',{navigate:false});await f.ui.closeDetail({history:false});
 for(const leave of ['close','next']){
  f.holds.add(path);const restoring=f.ui.open('image_0',{navigate:false,history:false,restoring:true});assert.doesNotMatch(f.root.html,/class="asset-detail-loading"/);
  if(leave==='close')await f.ui.closeDetail({history:false});else await f.ui.open('image_1',{navigate:false,history:false});
  const renders=f.root.fullRenders,changes=f.changes.length;
  await f.release(path);await restoring;
  assert.equal(f.root.fullRenders,renders,'A stale refresh must not redraw the current screen');assert.equal(f.changes.length,changes);
  if(leave==='close'){assert.equal(f.ui.hasDetail(),false);assert.doesNotMatch(f.root.html,/data-asset-detail=/);}else assert.equal(f.root.detail?.dataset.assetId,'image_1');
 }
});

test('a history refresh preserves an active prompt editor and unsaved changes',async t=>{
 const f=await setup(t),path='/api/gallery/images/image_0';await f.ui.open('image_0',{navigate:false});await f.ui.closeDetail({history:false});
 f.holds.add(path);const restoring=f.ui.open('image_0',{navigate:false,history:false,restoring:true});
 f.root.click('edit');const editor=f.root.editor;f.root.input(editor,'Keep this unsaved return draft');editor.focus();editor.selectionStart=7;editor.selectionEnd=12;editor.scrollTop=35;
 f.detailResponses.image_0={metadata:{positive:'Replacement server prompt',negative:'',parameters:[],references:[]}};const renders=f.root.fullRenders;
 await f.release(path);await restoring;
 assert.equal(f.root.editor,editor);assert.equal(editor.value,'Keep this unsaved return draft');assert.equal(editor.selectionStart,7);assert.equal(editor.selectionEnd,12);assert.equal(editor.scrollTop,35);assert.equal(document.activeElement,editor);assert.equal(f.root.fullRenders,renders);
 assert.doesNotMatch(f.root.html,/Replacement server prompt|class="asset-detail-loading"/);
 f.ui.unmount();f.root.innerHTML=f.ui.render();f.ui.mount(f.root);f.holds.add(path);
 const again=f.ui.open('image_0',{navigate:false,history:false,restoring:true});assert.equal(f.root.editor?.value,'Keep this unsaved return draft','Returning again must preserve the same unfinished edit');
 await f.release(path);await again;assert.equal(f.root.editor?.value,'Keep this unsaved return draft');
});

test('a confirmed missing image invalidates restored information so a later return cannot present it as available',async t=>{
 const f=await setup(t),path='/api/gallery/images/image_0';await f.ui.open('image_0',{navigate:false});await f.ui.closeDetail({history:false});
 f.detailResponses.image_0=null;f.holds.add(path);const restoring=f.ui.open('image_0',{navigate:false,history:false,restoring:true});
 assert.match(f.root.html,/Original generation data/);await f.release(path);await restoring;
 assert.match(f.root.html,/Image no longer registered/);assert.doesNotMatch(f.root.html,/Original generation data/);
 await f.ui.closeDetail({history:false});f.holds.add(path);const retry=f.ui.open('image_0',{navigate:false,history:false,restoring:true});
 assert.match(f.root.html,/class="asset-detail-loading"/);assert.doesNotMatch(f.root.html,/Original generation data/);
 await f.release(path);await retry;assert.match(f.root.html,/Image no longer registered/);
});

test('workspace detail retains keyboard navigation, preview dialog and disclosure position',async t=>{
 const f=await setup(t);f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 f.root.content.scrollTop=88;f.root.related.scrollTop=37;f.root.related.open=false;f.root.expansions.find(node=>node.dataset.gExpansion==='file').open=true;
 f.root.click('preview');assert.equal(f.root.content.scrollTop,88);assert.equal(f.root.related.scrollTop,37);assert.equal(f.root.related.open,false);assert.equal(f.root.expansions.find(node=>node.dataset.gExpansion==='file').open,true);
 f.root.click('close-preview');assert.equal(f.root.content.scrollTop,88);assert.equal(f.root.related.scrollTop,37);assert.equal(f.root.expansions.find(node=>node.dataset.gExpansion==='file').open,true);
 f.root.key('ArrowRight');await until(()=>f.root.detail?.dataset.assetId==='image_1'&&f.root.html.includes('Original generation data'));
 assert.doesNotMatch(f.root.html,/gallery-hero comparing|data-g-dialog="comparison"/);
 f.root.click('preview');assert.equal(f.root.dialogs[0]?.dataset.gDialog,'preview');assert.equal(f.root.dialogs[0]?.open,true);
 f.root.key('ArrowLeft');assert.equal(f.root.detail.dataset.assetId,'image_1','Preview mode owns its keyboard');f.root.click('close-preview');
 f.root.key('ArrowLeft','TEXTAREA');assert.equal(f.root.detail.dataset.assetId,'image_1','Editing a field must not change the image');
 f.root.key('ArrowLeft');await until(()=>f.root.detail?.dataset.assetId==='image_0'&&f.root.html.includes('Original generation data'));
 f.root.key('Escape');await until(()=>!f.ui.hasDetail());await tick();assert.equal(f.changes.at(-1).value,null);
});

test('a pending cross-workspace open uses its options after mounting and closing before metadata completes stays closed',async t=>{
 const f=await setup(t);f.ui.unmount();f.ui.open('image_1',{history:false,navigate:false});assert.equal(f.ui.hasDetail(),false);
 f.root.innerHTML=f.ui.render();f.ui.mount(f.root);await until(()=>f.root.detail?.dataset.assetId==='image_1'&&f.root.html.includes('Original generation data'));
 assert.equal(f.changes.length,0);assert.equal(f.navigations.length,0);await f.ui.closeDetail({history:false});
 f.root.click('inspect','image_0');const closing=f.ui.closeDetail({history:false});await closing;await tick();assert.equal(f.ui.hasDetail(),false);assert.doesNotMatch(f.root.html,/data-asset-detail=/,'A late detail response must not reopen the image');
});
test('Gallery video cards use cached posters and lazy hover sources, with format, duration and ordinary metadata states',async t=>{
 const f=await setup(t,{itemOverrides:{0:{file:'clip.mp4',format:'mp4',mediaType:'video',duration:65.6,videoUrl:'/api/gallery/images/image_0/file',metadataStatus:'not_found',hasWorkflow:false,hasPromptGraph:false}}});
 const card=f.root.html.match(/<article[^>]+data-g-card="image_0"[\s\S]*?<\/article>/)?.[0];
 assert.ok(card);assert.match(card,/data-asset-video="hover"/);assert.match(card,/data-video-src="\/api\/gallery\/images\/image_0\/file"/);
 assert.match(card,/<video[^>]*preload="none"[^>]*muted loop/);assert.doesNotMatch(card,/<video[^>]*\ssrc=/);assert.match(card,/class="asset-video-poster" src="\/api\/gallery\/images\/image_0\/thumbnail"/);
 assert.doesNotMatch(card,/<img[^>]+src="[^"]+\/file"/);assert.match(card,/>MP4</);assert.match(card,/▶ 1:05/);assert.match(card,/>No metadata</);assert.match(card,/>No workflow</);assert.doesNotMatch(card,/Unreadable|Unsupported/);
 assert.equal(galleryVideoDuration(3665.2),'1:01:05');assert.equal(galleryVideoDuration(undefined),'');
 f.items[0].thumbnailUrl='';f.root.click('view','small');assert.doesNotMatch(f.root.html,/<img[^>]+src="\/api\/gallery\/images\/image_0\/file"/);assert.match(f.root.html,/asset-video-placeholder/);
});

test('Gallery video detail and full preview have explicit controls and exclude image-only actions',async t=>{
 const studios=[],workflows=[];
 const f=await setup(t,{itemOverrides:{0:{file:'clip.webm',format:'webm',mediaType:'video',summary:{duration:12.3},videoUrl:'/api/gallery/images/image_0/file'}},metadataOverride:{workflow:{nodes:[]}},callbacks:{openStudio:value=>studios.push(value),openWorkflow:value=>workflows.push(value)}});
 f.root.click('inspect','image_0');await until(()=>f.root.html.includes('Original generation data'));
 const detail=f.root.html.slice(f.root.html.indexOf('data-asset-detail="video"'));
 assert.match(detail,/<span class="eyebrow">VIDEO<\/span>/);assert.match(detail,/<video[^>]*data-asset-video="detail"[^>]*preload="none"[^>]*controls/);assert.doesNotMatch(detail,/<video[^>]*\ssrc=|autoplay|data-g-preview-original/);assert.match(detail,/data-video-play/);assert.match(detail,/>0:12</);
 assert.match(detail,/<a class="button" data-g-download-video href="\/api\/gallery\/images\/image_0\/file" download="clip.webm">Download original video<\/a>/);
 assert.equal(folderControl(f.root,'clean-copy'),undefined);assert.equal(folderControl(f.root,'studio'),undefined);assert.ok(folderControl(f.root,'workflow'));
 f.root.click('workflow');assert.equal(workflows.length,1);f.root.click('studio');assert.equal(studios.length,0);
 f.root.click('preview');const preview=f.root.html.slice(f.root.html.indexOf('<dialog class="gallery-full-preview'));
 assert.match(preview,/gallery-video-full/);assert.match(preview,/<video[^>]*controls/);assert.doesNotMatch(preview,/data-g-action="zoom"|<img[^>]+src="[^"]+\/file"|autoplay/);
 assert.match(preview,/data-g-download-video href="\/api\/gallery\/images\/image_0\/file" download="clip.webm"/);
 assert.equal((f.root.html.match(/data-g-download-video/g)||[]).length,2,'Detail and full preview each expose the same original download');
 setLocale('ko');f.root.innerHTML=f.ui.render();assert.match(f.root.html,/영상 재생/);assert.match(f.root.html,/코덱/);assert.doesNotMatch(f.root.html,/gallery\./);
 assert.equal((f.root.html.match(/>영상 원본 저장<\/a>/g)||[]).length,2);
});

test('Gallery video cards, portrait/landscape/square details and full preview keep media sizing off their Play icons',async t=>{
 const sizes=[[512,768],[1920,1080],[512,512]],overrides=Object.fromEntries(sizes.map(([width,height],index)=>[index,{file:`clip-${index}.mp4`,mediaType:'video',format:'mp4',width,height}]));
 const f=await setup(t,{count:3,itemOverrides:overrides,detailResponses:Object.fromEntries(sizes.map(([width,height],index)=>['image_'+index,{width,height}])),callbacks:{icon:name=>`<img class="icon" src="/icons/${name}.svg" alt="">`}});
 const measure=(html,check)=>{const dom=styledGallery(html);try{check(dom.window.document,node=>dom.window.getComputedStyle(node));}finally{dom.window.close();}};
 measure(f.root.html,(doc,style)=>{
  const card=doc.querySelector('[data-g-card="image_0"]'),poster=card.querySelector('.asset-video-poster'),placeholder=card.querySelector('.asset-video-placeholder>.icon');
  assert.equal(style(poster).width,'100%');assert.equal(style(poster).height,'100%');assert.equal(style(poster).objectFit,'cover');
  assert.equal(style(placeholder).width,'22px');assert.equal(style(placeholder).height,'22px');
 });
 for(let index=0;index<sizes.length;index++){
  await f.ui.open('image_'+index,{navigate:false});
  measure(f.root.html,(doc,style)=>{
   const detail=doc.querySelector('[data-asset-detail="video"]'),holder=detail.querySelector('.gallery-video-detail'),poster=holder.querySelector('.asset-video-poster'),video=holder.querySelector('video'),play=holder.querySelector('[data-video-play]>.icon'),placeholder=holder.querySelector('.asset-video-placeholder>.icon');
   assert.equal(holder.style.aspectRatio,'','asset dimensions must not override the resizable detail canvas');
   assert.equal(style(holder).aspectRatio,'auto');assert.equal(style(holder).width,'100%');assert.equal(style(holder).height,'100%');assert.equal(style(holder).minHeight,'0px');assert.equal(style(holder).maxHeight,'100%');
   for(const media of [poster,video]){assert.equal(style(media).width,'100%');assert.equal(style(media).height,'100%');assert.equal(style(media).objectFit,'contain');}
   assert.equal(style(play).width,'14px');assert.equal(style(play).height,'14px');assert.equal(style(placeholder).width,'22px');assert.equal(style(placeholder).height,'22px');
   assert.equal(video.getAttribute('preload'),'none');assert.equal(video.hasAttribute('src'),false,'a correctly sized thumbnail does not eagerly load the video');
  });
 }
 f.root.click('preview');measure(f.root.html,(doc,style)=>{
  const full=doc.querySelector('.gallery-full-preview .gallery-video-full'),play=full.querySelector('[data-video-play]>.icon'),placeholder=full.querySelector('.asset-video-placeholder>.icon');
  assert.equal(style(full).height,'100%');assert.equal(style(full).width,'100%');assert.equal(style(full).maxHeight,'none');assert.equal(style(full).aspectRatio,'auto');
  assert.equal(style(full.querySelector('.asset-video-poster')).objectFit,'contain');assert.equal(style(full.querySelector('video')).objectFit,'contain');
  assert.equal(style(play).width,'14px');assert.equal(style(play).height,'14px');assert.equal(style(placeholder).width,'22px');assert.equal(style(placeholder).height,'22px');
 });
});

test('video original download retains escaped filenames and prefers the video URL with a preview fallback',async t=>{
 const filename='한글 "원본" & 영상.mkv',url='/api/gallery/images/image_1/file?revision=1&original=1';
 const f=await setup(t,{count:3,itemOverrides:{
  1:{file:filename,mediaType:'video',format:'mkv',videoUrl:url,previewUrl:'/wrong-preview'},
  2:{file:'fallback.avi',mediaType:'video',format:'avi',videoUrl:'',previewUrl:'/api/gallery/images/image_2/file'},
 }});
 await f.ui.open('image_1',{navigate:false});
 let link=f.root.html.match(/<a class="button" data-g-download-video href="([^"]*)" download="([^"]*)">/);
 assert.ok(link);assert.equal(decode(link[1]),url);assert.equal(decode(link[2]),filename);
 assert.doesNotMatch(f.root.html,/<a[^>]*href="\/wrong-preview"/);
 await f.ui.open('image_2',{navigate:false});f.root.click('preview');
 assert.equal((f.root.html.match(/data-g-download-video href="\/api\/gallery\/images\/image_2\/file" download="fallback.avi"/g)||[]).length,2);
 assert.ok(f.calls.every(call=>call.method==='GET'),'Downloading is a native file link, without metadata edits or transcoding');
});

test('original video download is absent for images, unavailable files and videos without a verified URL',async t=>{
 const f=await setup(t,{count:4,itemOverrides:{
  1:{mediaType:'video',format:'mp4',availability:'missing',videoUrl:'/api/gallery/images/image_1/file'},
  2:{mediaType:'video',format:'mp4',availability:'unverified',videoUrl:'/api/gallery/images/image_2/file'},
  3:{mediaType:'video',format:'mp4',videoUrl:'',previewUrl:''},
 }});
 for(const id of ['image_0','image_1','image_2','image_3']){
  await f.ui.open(id,{navigate:false});assert.doesNotMatch(f.root.html,/data-g-download-video/,id);
  f.root.click('preview');assert.doesNotMatch(f.root.html,/data-g-download-video/,id+' full preview');f.root.click('close-preview');
 }
});

test('Gallery can filter videos and mixed selection cannot invoke image comparison or image draft',async t=>{
 const studios=[];const f=await setup(t,{count:3,itemOverrides:{1:{file:'clip.mp4',format:'mp4',mediaType:'video'}},callbacks:{openStudio:value=>studios.push(value)}});
 f.root.emit('change',{dataset:{gSelect:'mediaType'},value:'video',hasAttribute:()=>false});await tick();
 assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images').at(-1).query.get('mediaType'),'video');
 for(const format of ['mp4','webm','mov','m4v','mkv','avi'])assert.match(f.root.html,new RegExp('<option value="'+format+'"'));
 f.root.click('selection-mode');f.root.click('inspect','image_0');f.root.click('inspect','image_1');
 assert.equal(folderControl(f.root,'compare-selected').disabled,true);assert.equal(folderControl(f.root,'batch-studio').disabled,true);
 f.root.click('compare-selected');f.root.click('batch-studio');assert.equal(studios.length,0);assert.doesNotMatch(f.root.html,/data-g-dialog="comparison"/);
 f.root.click('inspect','image_1');f.root.click('inspect','image_2');assert.equal(folderControl(f.root,'compare-selected').disabled,false);assert.equal(folderControl(f.root,'batch-studio').disabled,false);f.root.click('batch-studio');assert.deepEqual(studios[0].imageIds,['image_0','image_2']);
});


for(const mediaType of ['image','video'])test(`dedicated ${mediaType} Assets view keeps paging, search and batch actions within its fixed media type`,async t=>{
 const overrides=Object.fromEntries(Array.from({length:130},(_,index)=>[index,{mediaType:index%2?(mediaType==='video'?'image':'video'):mediaType,format:index%2?(mediaType==='video'?'png':'mp4'):(mediaType==='video'?'mp4':'png')}]));
 const f=await setup(t,{count:130,respectMediaType:true,itemOverrides:overrides,callbacks:{mediaType,openStudio(){}}});
 assert.doesNotMatch(f.root.html,/data-g-select="mediaType"/);
 assert.match(f.root.html,new RegExp(mediaType==='video'?'All videos':'All images'));
 assert.doesNotMatch(f.root.html,new RegExp('<option value="'+(mediaType==='video'?'png':'mp4')+'"'));
 assert.doesNotMatch(f.root.html,/data-g-card="image_1"/);
 f.root.click('more');await until(()=>(f.root.html.match(/data-g-card=/g)||[]).length===65);
 f.root.emit('change',{dataset:{gSelect:'sort'},value:'name',hasAttribute:()=>false});await tick();
 f.root.input({dataset:{},hasAttribute:name=>name==='data-g-search',closest:()=>null},'fixture');await f.timer(220);
 f.root.click('favorites');await tick();
 f.root.emit('change',{dataset:{gSelect:'mediaType'},value:'all',hasAttribute:()=>false});await tick();
 for(const call of f.calls.filter(call=>['/api/gallery/images','/api/gallery/sources','/api/gallery/collections'].includes(call.path)))assert.equal(call.query.get('mediaType'),mediaType,call.path);
 f.root.click('selection-mode');f.root.click('select-loaded');f.root.click('batch-favorite','true');await until(()=>f.calls.some(call=>call.path==='/api/gallery/batch'));
 const batch=f.calls.find(call=>call.path==='/api/gallery/batch').body;
 assert.ok(batch.ids.length);assert.ok(batch.ids.every(id=>f.items.find(item=>item.id===id).mediaType===mediaType));
 if(mediaType==='video'){assert.equal(folderControl(f.root,'compare-selected'),undefined);assert.equal(folderControl(f.root,'batch-studio'),undefined);}
 await f.ui.open('image_0');assert.deepEqual(f.navigations.at(-1),['assets',mediaType==='video'?'videos':'images']);assert.equal(f.changes.at(-1).value.type,mediaType);
 setLocale('ko');assert.doesNotMatch(f.ui.render(),/gallery\.(?:image|video)\./);
});

test('video assets expose probed FPS and audio while keeping unknown audio distinct from silence',async t=>{
 const f=await setup(t,{callbacks:{mediaType:'video'},itemOverrides:{
  0:{file:'audio.mp4',mediaType:'video',format:'mp4',frameRate:23.976,hasAudio:true},
  1:{file:'unknown.mp4',mediaType:'video',format:'mp4',frameRate:null,hasAudio:null},
 }});
 const markup=f.root.html;assert.match(markup,/23.98 FPS/);assert.match(markup,/With audio/);
 const unknown=markup.match(/<article[^>]+data-g-card="image_1"[\s\S]*?<\/article>/)?.[0];assert.ok(unknown);assert.doesNotMatch(unknown,/With audio|Silent|FPS/);
 await f.ui.open('image_0',{navigate:false});assert.match(f.root.html,/<dt>Frame rate<\/dt><dd>23.98 FPS/);assert.match(f.root.html,/<dt>Audio<\/dt><dd>With audio/);
 f.items[1].hasAudio=false;await f.ui.open('image_1',{navigate:false});assert.match(f.root.html,/<dt>Audio<\/dt><dd>Silent/);
});


test('unscoped shared scan results close before routing an affected file to its actual media category',async t=>{
 const opened=[];
 const f=await setup(t,{callbacks:{openMedia:(id,options)=>{
  assert.equal(f.root.dialogs.some(dialog=>dialog.dataset.gDialog==='issues'),false);
  opened.push({id,options});
 }},sourceOverride:{progress:completedPreparation()},issues:[skippedPreview({assetId:'image_1',file:'video.mp4'})],itemOverrides:{1:{mediaType:'video',format:'mp4'}}});
 f.root.click('scan-results');await until(()=>f.root.html.includes('data-g-issue="preview-0"'));
 const detailCalls=f.calls.filter(call=>call.path==='/api/gallery/images/image_1').length;
 f.root.click('review-issue-image','image_1');await until(()=>opened.length===1);
 assert.equal(opened[0].id,'image_1');assert.equal(f.ui.hasDetail(),false);
 assert.equal(f.calls.filter(call=>call.path==='/api/gallery/images/image_1').length,detailCalls,'The shared media router owns lookup and category selection');
});

for(const mediaType of ['image','video'])test(`a wrong-type direct detail in ${mediaType} Assets redirects before displaying media`,async t=>{
 const actualType=mediaType==='image'?'video':'image',opened=[];
 const f=await setup(t,{respectMediaType:true,callbacks:{mediaType,openMedia:(id,options)=>opened.push({id,options})},itemOverrides:{
  0:{mediaType,format:mediaType==='video'?'mp4':'png'},1:{mediaType:actualType,format:actualType==='video'?'mp4':'png'},
 }});
 await f.ui.open('image_1',{navigate:false,history:false,restoring:true});
 assert.deepEqual(opened,[{id:'image_1',options:{navigate:false,history:false,restoring:true,mediaType:actualType,replace:true}}]);
 assert.equal(f.ui.hasDetail(),false);assert.doesNotMatch(f.root.html,/data-asset-detail=/);
 assert.equal(f.changes.length,0,'An invalid direct URL must not add an extra history entry in the wrong category');
});


test('Music assets are scoped audio players and open their exact recipe without image-only actions',async t=>{
 const opened=[],settings={style:'Warm piano <b>pop</b>',lyrics:'[Verse]\nPaper boats',seed:42,steps:32,planning:'full',format:'flac'};
 const f=await setup(t,{count:1,itemOverrides:{0:{mediaType:'audio',format:'flac',file:'song.flac',name:'song',duration:20,audio:{title:'Paper boats',sampleRate:48000,channels:2}}},metadataOverride:{music:{settings},audio:{duration:20,sampleRate:48000,channels:2},references:[]},relations:[],callbacks:{mediaType:'audio',openMusic:data=>opened.push(data),openRadio(){assert.fail('Music cannot become a Radio recipe');},openImage(){assert.fail('Audio cannot become an image edit');},openVideo(){assert.fail('Audio cannot become a video starting image');},openStudio(){assert.fail('Audio cannot become Civitai images');}}});
 assert.match(f.ui.render(),/gallery-audio-grid/);assert.match(f.ui.render(),/<audio controls preload="none"/);assert.doesNotMatch(f.ui.render(),/gallery-cover/);
 assert.ok(f.calls.filter(c=>['/api/gallery/sources','/api/gallery/images','/api/gallery/collections'].includes(c.path)).every(c=>c.query.get('mediaType')==='audio'));
 await f.ui.open('image_0',{navigate:false});assert.match(f.ui.render(),/Explore music/);assert.match(f.ui.render(),/Warm piano &lt;b&gt;pop&lt;\/b&gt;/);
 for(const action of ['edit-image','create-video','studio','clean-copy','metadata-workflow'])assert.equal(folderControl(f.root,action),undefined);
 assert.ok(folderControl(f.root,'music'));assert.equal(folderControl(f.root,'radio'),undefined);f.root.click('radio');f.root.click('music');await until(()=>opened.length===1);
 assert.deepEqual(opened,[{settings,sourceReference:{type:'gallery',id:'image_0'}}]);assert.equal(f.changes.at(-1).value.type,'audio');
 setLocale('ko');assert.match(f.ui.render(),/음악 컴포저에서 사용/);assert.doesNotMatch(f.ui.render(),/gallery\.audio/);
});

test('ordinary audio has playback and download but no invented generation recipe',async t=>{
 const f=await setup(t,{count:1,itemOverrides:{0:{mediaType:'audio',format:'wav',file:'recording.wav'}},metadataOverride:{music:null,audio:{duration:4,sampleRate:44100,channels:1}},callbacks:{mediaType:'audio',openMusic(){assert.fail('No recipe to reuse');},openRadio(){assert.fail('No Radio recipe to reuse');}}});
 await f.ui.open('image_0',{navigate:false});assert.equal(folderControl(f.root,'music'),undefined);assert.equal(folderControl(f.root,'radio'),undefined);f.root.click('radio');assert.match(f.ui.render(),/no recognized Music Composer recipe/);assert.match(f.ui.render(),/download="recording.wav"/);
});

test('Radio audio shows its cast and dialogue and reopens the exact recipe only in Experimental Radio Drama',async t=>{
 const opened=[],settings={model:'Qwen3-TTS-1.7B-CustomVoice',language:'Korean',cast:[{id:'narrator',name:'Narrator <script>',speaker:'sohee',instruct:'Quiet <b>delivery</b>'},{id:'guest',name:'Guest',speaker:'ryan',instruct:''}],lines:[{id:'line-1',castId:'narrator',text:'Welcome <img src=x onerror=bad>',pause:.4},{id:'line-2',castId:'guest',text:'Hello!',pause:0}],seed:0,format:'flac',folder:'AWIW/Radio',background:{assetId:'bgm-original',filename:'Quiet <sea>.flac',revision:'asset-revision',volumeDb:-18,loop:true}};
 const before=structuredClone(settings),f=await setup(t,{count:1,itemOverrides:{0:{mediaType:'audio',format:'flac',file:'episode.flac',audio:{title:'Last train'}}},metadataOverride:{radio:{settings},music:{settings:{style:'Wrong music style',lyrics:'Wrong music lyrics'}},audio:{title:'Last train',duration:14,sampleRate:24000,channels:1},references:[]},relations:[],callbacks:{mediaType:'audio',openRadio:data=>opened.push(data),openMusic(){assert.fail('Radio must not open in Music Composer');}}});
 await f.ui.open('image_0',{navigate:false});const markup=f.ui.render();
 assert.match(markup,/Explore radio drama/);assert.match(markup,/Radio drama generation settings/);assert.match(markup,/Narrator &lt;script&gt;/);assert.match(markup,/Quiet &lt;b&gt;delivery&lt;\/b&gt;/);assert.match(markup,/Welcome &lt;img src=x onerror=bad&gt;/);assert.match(markup,/Guest: Hello!/);assert.match(markup,/Pause after: 0.4 seconds/);assert.match(markup,/Quiet &lt;sea&gt;.flac/);assert.match(markup,/-18 dB/);assert.match(markup,/<dt>Seed<\/dt><dd>0<\/dd>/);
 assert.doesNotMatch(markup,/Wrong music|Musical style|<h4>Lyrics/);assert.equal(folderControl(f.root,'music'),undefined);assert.equal(folderControl(f.root,'radio')?.label,'Use in Experimental Radio Drama');
 f.root.click('music');f.root.click('radio');await until(()=>opened.length===1);
 assert.deepEqual(opened,[{settings,title:'Last train',sourceReference:{type:'gallery',id:'image_0'}}]);assert.deepEqual(settings,before);assert.ok(f.calls.every(call=>call.method==='GET'),'Opening saved Radio settings performs no asset mutation or generation');
 setLocale('ko');assert.match(f.ui.render(),/라디오 드라마 살펴보기/);assert.match(f.ui.render(),/배역과 목소리/);assert.match(f.ui.render(),/대사 뒤 쉬는 시간: 0.4초/);assert.match(f.ui.render(),/실험실 라디오 드라마에서 사용/);assert.doesNotMatch(f.ui.render(),/gallery\.radio/);
});

test('Radio settings remain inspectable without a composer callback and preserve non-looping background metadata',async t=>{
 const settings={model:'custom-voice',language:'English',cast:[{id:'host',name:'Host',speaker:'ryan',instruct:''}],lines:[{id:'line',castId:'host',text:'Stay tuned.',pause:1}],seed:13,format:'wav',background:{assetId:'background-1',volumeDb:0,loop:false}};
 const f=await setup(t,{count:1,itemOverrides:{0:{mediaType:'audio',format:'wav',file:'radio.wav'}},metadataOverride:{radio:{settings},audio:{duration:3},references:[]},relations:[],callbacks:{mediaType:'audio',openMusic(){assert.fail('Radio does not use Music Composer');}}});
 await f.ui.open('image_0',{navigate:false});assert.match(f.ui.render(),/Host: Stay tuned\./);assert.match(f.ui.render(),/background-1/);assert.match(f.ui.render(),/0 dB/);assert.match(f.ui.render(),/<dt>Background loop<\/dt><dd>Disabled<\/dd>/);assert.match(f.ui.render(),/saved settings/);assert.equal(folderControl(f.root,'radio'),undefined);assert.equal(folderControl(f.root,'music'),undefined);
});
