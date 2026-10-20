import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createImageEditPromptAssistService } from '../backend/image-edit-prompt-assist.mjs';

const GIB=1024**3;
const image=background=>sharp({create:{width:80,height:40,channels:3,background}}).png().toBuffer();
const request={sourceId:'source1',maskId:'mask1',engine:'flux3-reference-edit',operation:'modify',replacementPrompt:'주전자를 청록색으로',scenePrompt:'',maskExpansion:3,feather:1,contextPadding:null};
async function fixture(t,{vision=true,generate,readMemory,isComfyBusy,readPromptContext}={}){
  const calls=[],source=await image('#aaaabb'),mask=await image('#ffffff');
  let sourceBuffer=source,maskBuffer=mask;
  const runtime={status:async()=>({status:'ready',selectedModelIds:['writer'],runtime:{installed:true},models:[{id:'writer',installed:true,bytes:GIB},
    ...(vision?[{id:'vision',name:'Installed vision',installed:true,bytes:2*GIB,vision:{installed:true,bytes:GIB}}]:[])]}),
    generate:async body=>{calls.push(body);await body.beforeLoad?.({modelBytes:2*GIB,signal:body.signal});return generate?generate(body):{replacementPrompt:'Change the teapot to turquoise, preserving its handle, the table and the window light. Match the contact shadow.',scenePrompt:''};}};
  const service=createImageEditPromptAssistService({runtime,getEnvironment:()=>{},readMemory:readMemory||(()=>({freeBytes:16*GIB,totalBytes:32*GIB})),isComfyBusy,
    readPromptContext:readPromptContext||(async(env,body)=>({source:{id:body.sourceId,buffer:sourceBuffer,width:80,height:40,name:'source.png'},mask:{id:body.maskId,buffer:maskBuffer},fullMaskBuffer:maskBuffer,
      crop:{x:0,y:0,width:80,height:40},selectionBounds:{x:0,y:0,width:80,height:40},controls:{maskExpansion:body.maskExpansion??3,feather:body.feather??1,contextPadding:body.contextPadding??null}}))});
  t.after(()=>service.close());
  return{service,calls,setSource:buffer=>{sourceBuffer=buffer;},setMask:buffer=>{maskBuffer=buffer;}};
}

test('image-aware preparation uses the installed vision projector once and preserves source and selection provenance',async t=>{
  const f=await fixture(t),preview=await f.service.prepare('env',request);
  assert.equal(preview.method,'local-ai-vision');assert.equal(preview.modelId,'vision');assert.equal(preview.version,2);
  assert.equal(f.calls.length,1);const call=f.calls[0];assert.equal(call.cpuOnly,true);assert.equal(call.unloadAfter,true);assert.equal(call.maxTokens,1000);
  assert.equal(call.samplingProfile,'grounded');assert.match(call.messages[0].content,/at most 100 English words in total/);assert.match(call.messages[0].content,/shorter instructions are welcome/);
  assert.equal(call.messages[1].content.filter(item=>item.type==='image_url').length,2);
  assert.match(call.messages[0].content,/contact, shadows and connections/);assert.match(call.messages[0].content,/LOCATION ONLY/);
  assert.match(call.messages[0].content,/direct, concrete editing instruction/);assert.doesNotMatch(call.messages[0].content,/full caption of the completed/);
  assert.match(preview.context.sourceDigest,/^[a-f0-9]{64}$/);assert.match(preview.context.maskDigest,/^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(preview).includes('data:image'),false);
  const resolved=await f.service.resolve('env',{...request,preparedId:preview.preparedId});assert.equal(resolved.replacementPrompt,preview.prepared.replacementPrompt);
  assert.equal(f.calls.length,1,'resolving only verifies immutable assets; it never adds a review inference');
});

test('prepared instructions cannot cross changed source pixels, selected pixels, controls, text, engine or reference',async t=>{
  const f=await fixture(t),preview=await f.service.prepare('env',request),ready={...request,preparedId:preview.preparedId};
  for(const patch of [{sourceId:'source2'},{maskExpansion:4},{feather:2},{contextPadding:64},{referenceSourceId:'reference2'}])await assert.rejects(f.service.resolve('env',{...ready,...patch}),{code:'edit_prompt_stale'});
  for(const patch of [{replacementPrompt:'주전자를 빨갛게'},{engine:'reference-edit'}])assert.throws(()=>f.service.resolve('env',{...ready,...patch}),{code:'edit_prompt_stale'});
  f.setSource(await image('#445566'));await assert.rejects(f.service.resolve('env',ready),{code:'edit_prompt_stale'});
  const g=await fixture(t),other=await g.service.prepare('env',request);g.setMask(await image('#000000'));
  await assert.rejects(g.service.resolve('env',{...request,preparedId:other.preparedId}),{code:'edit_prompt_stale'});
});

test('selection binding uses canonical pixels rather than PNG ancillary encoding',async t=>{
  const f=await fixture(t),preview=await f.service.prepare('env',request);
  const same=await sharp(await image('#ffffff')).png({compressionLevel:1}).toBuffer();f.setMask(same);
  assert.equal((await f.service.resolve('env',{...request,maskId:'same-pixels-different-record',preparedId:preview.preparedId})).replacementPrompt,preview.prepared.replacementPrompt);
});

test('source changes during inference fail once without emitting a usable prepared ID or retrying',async t=>{
  let f;f=await fixture(t,{generate:async()=>{f.setSource(await image('#110011'));return{replacementPrompt:'A turquoise teapot.',scenePrompt:''};}});
  await assert.rejects(f.service.prepare('env',request),{code:'edit_prompt_stale'});assert.equal(f.calls.length,1);
});

test('manual editing of prepared English binds the current image and selection without loading any model',async t=>{
  const f=await fixture(t),preparedReplacementPrompt='Change the teapot to turquoise. Keep the table and the entire handle.';
  const preview=await f.service.prepare('env',{...request,mode:'manual',preparedReplacementPrompt,preparedScenePrompt:''});
  assert.equal(preview.method,'manual');assert.equal(f.calls.length,0);assert.equal((await f.service.resolve('env',{...request,preparedId:preview.preparedId})).replacementPrompt,preparedReplacementPrompt);
});

test('no vision projector falls back honestly to the existing text translation, not fictional image analysis',async t=>{
  const f=await fixture(t,{vision:false}),status=await f.service.status('env');assert.equal(status.available,true);assert.equal(status.vision.available,false);
  const preview=await f.service.prepare('env',request);assert.equal(preview.method,'local-ai');assert.ok(preview.context);
  assert.equal(f.calls[0].modelId,'writer');assert.equal(typeof f.calls[0].messages[1].content,'string');
});

test('remove accepts a short Korean request or no written caption and grounds the selected content',async t=>{
  const f=await fixture(t,{generate:async()=>({replacementPrompt:'Remove the selected teapot. Reconstruct the visible wooden tabletop and its perspective, preserving the cup and wall.',scenePrompt:''})});
  for(const replacementPrompt of ['선택한 주전자만 지워줘','']){
    const preview=await f.service.prepare('env',{...request,operation:'remove',replacementPrompt});assert.equal(preview.original.replacementPrompt,replacementPrompt);assert.equal(preview.method,'local-ai-vision');assert.match(preview.prepared.replacementPrompt,/Remove/);
  }
  const g=await fixture(t,{vision:false});const fallback=await g.service.prepare('env',{...request,operation:'remove',replacementPrompt:''});
  assert.equal(g.calls.length,0);assert.equal(fallback.method,'passthrough');assert.match(fallback.prepared.replacementPrompt,/Remove the selected content/);
  assert.equal(g.service.resolve('env',{...request,operation:'remove',replacementPrompt:'Remove only the selected cup.'}).replacementPrompt,'Remove only the selected cup.');
  assert.throws(()=>g.service.resolve('env',{...request,operation:'remove',replacementPrompt:'선택한 컵만 지워줘'}),{code:'edit_translation_required'});
});

test('Union removal can prepare only the completed retained scene; guided generation never inspects the edit source',async t=>{
  const f=await fixture(t,{generate:async()=>({replacementPrompt:'',scenePrompt:'The wooden tabletop continues across the cleared area in the original window light.'})});
  const preview=await f.service.prepare('env',{...request,engine:'native-inpaint',operation:'remove',replacementPrompt:''});assert.equal(preview.prepared.replacementPrompt,'');assert.match(preview.prepared.scenePrompt,/tabletop/);
  const g=await fixture(t,{readPromptContext:()=>{throw new Error('Independent guided generation must not inspect source identity');},generate:async()=>({replacementPrompt:'A turquoise teapot.',scenePrompt:''})});
  const guided=await g.service.prepare('env',{...request,engine:'native-inpaint',generationMode:'guided'});assert.equal(guided.method,'local-ai');assert.equal(guided.context,undefined);
});

test('image preparation accounts for the projector reserve and checks native generation before loading',async t=>{
  let reads=0;const f=await fixture(t,{readMemory:()=>({freeBytes:++reads<2?16*GIB:5*GIB,totalBytes:32*GIB})});
  await assert.rejects(f.service.prepare('env',request),{code:'prompt_assist_memory_low'});assert.equal(f.calls.length,1);
  const g=await fixture(t,{isComfyBusy:async()=>true});await assert.rejects(g.service.prepare('env',request),{code:'prompt_assist_comfy_busy'});assert.equal(g.calls.length,0);
});

test('image grounding preserves quoted Korean lettering and rejects altered literals without another attempt',async t=>{
  const f=await fixture(t,{generate:async()=>({replacementPrompt:'Place [[AWIW_LITERAL_0]] on the visible teapot. Preserve the handle and existing contact shadow.',scenePrompt:''})});
  const preview=await f.service.prepare('env',{...request,replacementPrompt:'주전자에 "한 칸 더"라고 적어줘'});assert.match(preview.prepared.replacementPrompt,/"한 칸 더"/);assert.equal(f.calls.length,1);
  const g=await fixture(t);await assert.rejects(g.service.prepare('env',{...request,replacementPrompt:'주전자에 "한 칸 더"라고 적어줘'}),{code:'edit_literal_changed'});assert.equal(g.calls.length,1);
});


test('grounding sees the actual generation crop and same-crop selection, excluding off-crop scene content',async t=>{
  const crop={x:30,y:10,width:20,height:16},pixels=Buffer.alloc(80*40*3),maskPixels=Buffer.alloc(80*40);
  for(let y=0;y<40;y++)for(let x=0;x<80;x++){
    const inside=x>=crop.x&&x<crop.x+crop.width&&y>=crop.y&&y<crop.y+crop.height,p=(y*80+x)*3;
    pixels[p]=inside?50:250;pixels[p+1]=inside?100:10;pixels[p+2]=inside?150:10;
    if(x>=38&&x<44&&y>=14&&y<22)maskPixels[y*80+x]=255;
  }
  const source=await sharp(pixels,{raw:{width:80,height:40,channels:3}}).png().toBuffer(),mask=await sharp(maskPixels,{raw:{width:80,height:40,channels:1}}).png().toBuffer();
  const f=await fixture(t,{readPromptContext:async(env,body)=>({source:{id:body.sourceId,buffer:source,width:80,height:40},mask:{buffer:mask},fullMaskBuffer:mask,crop,selectionBounds:{x:8,y:4,width:6,height:8},controls:{maskExpansion:0,feather:0,contextPadding:32}})});
  const prepared=await f.service.prepare('env',request),call=f.calls[0],user=JSON.parse(call.messages[1].content[0].text);
  assert.deepEqual(user.editingCropSize,{width:20,height:16});assert.equal(user.sourceSize,undefined);assert.deepEqual(user.selection.boundsWithinCrop,{x:8,y:4,width:6,height:8});
  assert.match(call.messages[0].content,/first image is the actual crop/);assert.match(call.messages[0].content,/SAME CROP/);assert.match(call.messages[0].content,/Both output fields are scoped ONLY/);assert.match(call.messages[0].content,/do not describe or request reconstruction of the whole source scene, off-crop/);assert.match(call.messages[0].content,/not a caption of the whole source/);
  const images=call.messages[1].content.filter(value=>value.type==='image_url').map(value=>Buffer.from(value.image_url.url.split(',')[1],'base64'));
  for(const buffer of images){const metadata=await sharp(buffer).metadata();assert.equal(metadata.width,20);assert.equal(metadata.height,16);}
  const [original,overlay]=await Promise.all(images.map(buffer=>sharp(buffer).removeAlpha().toColourspace('srgb').raw().toBuffer()));
  const outside=(2*20+2)*3,selected=(8*20+10)*3;
  assert.ok(Math.abs(original[outside]-50)<8&&Math.abs(original[outside+1]-100)<8&&Math.abs(original[outside+2]-150)<8,'the red scene outside the crop never enters the image sent to vision');
  for(let c=0;c<3;c++)assert.ok(Math.abs(original[outside+c]-overlay[outside+c])<10,'unselected crop surroundings remain untinted');
  assert.ok(overlay[selected]>original[selected]+20,'selection overlay uses crop-relative pixels');
  assert.equal(prepared.context.width,80);assert.equal(prepared.context.height,40);assert.deepEqual(prepared.context.crop,crop);assert.match(prepared.context.cropDigest,/^[a-f0-9]{64}$/);assert.match(prepared.context.sourceDigest,/^[a-f0-9]{64}$/);assert.match(prepared.context.effectiveMaskDigest,/^[a-f0-9]{64}$/);
});

test('grounding rejects fractional, negative, empty or out-of-bounds crops with one stable read-failure code',async t=>{
  const source=await image('#aaaaaa'),mask=await image('#ffffff');let crop={x:0,y:0,width:80,height:40},bounds={x:0,y:0,width:1,height:1},invalidBytes=false,readError=false;
  const f=await fixture(t,{readPromptContext:async(env,body)=>{if(readError)throw Object.assign(new Error('Source missing'),{statusCode:404});return{source:{id:body.sourceId,buffer:invalidBytes?Buffer.from('not-an-image'):source,width:80,height:40},mask:{buffer:mask},fullMaskBuffer:mask,crop,selectionBounds:bounds,controls:{}};}});
  for(const invalid of [{x:.5,y:0,width:20,height:20},{x:-1,y:0,width:20,height:20},{x:0,y:0,width:0,height:20},{x:70,y:0,width:20,height:20},{x:0,y:30,width:20,height:20},null]){
    crop=invalid;await assert.rejects(f.service.prepare('env',request),{statusCode:400,code:'invalid_edit_prompt_context'});
  }
  crop={x:20,y:10,width:20,height:20};bounds={x:19,y:0,width:2,height:2};await assert.rejects(f.service.prepare('env',request),{code:'invalid_edit_prompt_context'});
  bounds={x:0,y:0,width:2,height:2};invalidBytes=true;await assert.rejects(f.service.prepare('env',request),{code:'invalid_edit_prompt_context'});
  invalidBytes=false;readError=true;await assert.rejects(f.service.prepare('env',request),{statusCode:404,code:'invalid_edit_prompt_context'});assert.equal(f.calls.length,0,'invalid context never reaches inference');
});
