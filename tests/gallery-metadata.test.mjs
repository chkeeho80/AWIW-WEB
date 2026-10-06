import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,open,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { GALLERY_METADATA_REVISION,normalizeGeneration,normalizeCachedGeneration,generationModelReferences,readImageMetadata } from '../backend/gallery-metadata.mjs';

const chunk=(name,data)=>{const head=Buffer.alloc(8),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);head.write(name,4);return Buffer.concat([head,data,tail]);};
function png(textChunks=[]){const header=Buffer.alloc(13);header.writeUInt32BE(512);header.writeUInt32BE(768,4);header[8]=8;header[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),...textChunks,chunk('IEND',Buffer.alloc(0))]);}
async function inspect(t,bytes,options){const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-meta-'));t.after(()=>rm(dir,{recursive:true,force:true}));const path=join(dir,'test.png');await writeFile(path,bytes);const file=await open(path);try{return await readImageMetadata(file,bytes.length,options);}finally{await file.close();}}

test('A1111 preserves prompt text, negative text, named LoRA hints and generation facts',()=>{
 const result=normalizeGeneration({parameters:'a rainy street, <lora:city.v2:0.7>\nNegative prompt: blurry, low detail\nSteps: 24, Sampler: Euler a, CFG scale: 7, Seed: 0, Size: 512x768, Model: photo.v4, Model hash: 123456789a, Lora hashes: "city.v2: abcdef1234"'});
 assert.equal(result.positive,'a rainy street, <lora:city.v2:0.7>');assert.equal(result.negative,'blurry, low detail');
 assert.equal(result.parameters.find(x=>x.label==='Seed').value,'0');assert.equal(result.references.find(x=>x.kind==='checkpoint').name,'photo.v4');assert.equal(result.references.find(x=>x.hash==='ABCDEF1234').name,'city.v2');
 assert.equal(result.references.find(x=>x.kind==='checkpoint').algorithm,'AUTOV2');assert.equal(result.references.find(x=>x.hash==='ABCDEF1234').algorithm,'');
});
test('only A1111 Model hash provenance labels ten hex characters as AutoV2',()=>{
 assert.equal(GALLERY_METADATA_REVISION,2);
 for(const hash of ['abcdef12','a'.repeat(12),'b'.repeat(64)])assert.equal(normalizeGeneration({parameters:`a landscape\nSteps: 4, Model hash: ${hash}`}).references[0].algorithm,'');
 assert.equal(normalizeGeneration({civitai:JSON.stringify({resources:[{type:'checkpoint',name:'unknown',hash:'123456789a'}]})}).references[0].algorithm,'');
});
test('structured Civitai resources preserve full AIR and model/version/file identity',()=>{
 const result=normalizeGeneration({civitai:JSON.stringify({resources:[{name:'portrait',type:'LORA',air:'urn:air:sdxl:lora:civitai:123@456',fileId:789,hashes:{SHA256:'a'.repeat(64)}}]})});
 assert.equal(result.references.length,1);const ref=result.references[0];assert.equal(ref.kind,'lora');assert.equal(ref.air,'urn:air:sdxl:lora:civitai:123@456');assert.equal(ref.modelId,'123');assert.equal(ref.versionId,'456');assert.equal(ref.fileId,'789');assert.deepEqual(ref.hashes,[{algorithm:'SHA256',digest:'A'.repeat(64)}]);
});
test('Comfy reads terminal sampler prompts and only output-reachable model references',()=>{
 const prompt={'1':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'scene.safetensors'}},'2':{class_type:'CLIPTextEncode',inputs:{text:'sunlit forest',clip:['1',1]}},'3':{class_type:'CLIPTextEncode',inputs:{text:'blur',clip:['1',1]}},'4':{class_type:'KSampler',inputs:{model:['1',0],positive:['2',0],negative:['3',0],seed:42,steps:20,cfg:6}},'5':{class_type:'VAEDecode',inputs:{samples:['4',0],vae:['1',2]}},'6':{class_type:'SaveImage',inputs:{images:['5',0]}},'7':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'unused.safetensors'}}};
 const result=normalizeGeneration({prompt:JSON.stringify(prompt),workflow:JSON.stringify({nodes:[{id:1}]})});assert.equal(result.source,'ComfyUI API graph');assert.equal(result.metadataFormat,'comfy-api');assert.equal(result.positive,'sunlit forest');assert.equal(result.negative,'blur');assert.equal(result.references.length,1);assert.equal(result.references[0].name,'scene.safetensors');assert.equal(result.workflow.nodes[0].id,1);assert.deepEqual(result.promptGraph,prompt);
});
test('ambiguous Comfy terminal samplers are not reported as one guessed prompt',()=>{
 const result=normalizeGeneration({prompt:JSON.stringify({'1':{class_type:'CLIPTextEncode',inputs:{text:'first'}},'2':{class_type:'KSampler',inputs:{positive:['1',0],steps:12}},'3':{class_type:'CLIPTextEncode',inputs:{text:'second'}},'4':{class_type:'KSampler',inputs:{positive:['3',0],steps:24}}})});assert.equal(result.positive,'');assert.equal(result.parameters.length,0);
});
test('Comfy structured and numbered LoRA loaders exclude disabled and zero-strength entries',()=>{
 const result=normalizeGeneration({prompt:JSON.stringify({'1':{class_type:'Power Lora Loader (rgthree)',inputs:{lora_1:{on:true,lora:'active.safetensors',strength:0.8},lora_2:{on:false,lora:'disabled.safetensors',strength:1},lora_3:{on:true,lora:'zero.safetensors',strength:0},lora_stack:[['stack.safetensors',0.5,0.5],['zero-stack.safetensors',0,0]]}},'2':{class_type:'LoraLoader',inputs:{lora_name:'off.safetensors',strength_model:0,strength_clip:0}}})});
 assert.deepEqual(result.references.map(r=>r.name),['active.safetensors','stack.safetensors']);
});

// Anonymous analogue of a graph containing RAW, depth, detail, and final outputs.
// Prompt widget previews deliberately contain stale strings and must not be used.
function multiOutputGraph(){
 const n=(class_type,inputs)=>({class_type,inputs});
 return {
  model:n('CheckpointLoaderSimple',{ckpt_name:'landscape.safetensors'}),
  loras:n('Lora Loader (LoraManager)',{model:['model',0],clip:['model',1],text:'<lora:unused:1>',loras:{__value__:[{name:'unused.safetensors',active:false,strength:1}]}}),
  original:n('PrimitiveStringMultiline',{value:'NOTE quiet  woodland, DRAFT bright sky'}),
  strip:n('StringStrip',{input_string:['original',0],strings_to_remove:'NOTE\nDRAFT',match_case:false,match_whole_string:true,preserve_punctuation:true,remove_extra_spaces:true}),
  replace:n('StringMultiReplace',{input_string:['strip',0],replacement_pairs:'woodland::forest',replacement_delimiter:'::',match_case:false,match_whole_string:false,preserve_punctuation:true,remove_extra_spaces:true,sort_by_length:true,use_regex:false}),
  triggers:n('TriggerWord Toggle (LoraManager)',{orinalMessage:'',toggle_trigger_words:{__value__:[]},trigger_words:['loras',2],group_mode:true,allow_strength_adjustment:false}),
  empty:n('PrimitiveStringMultiline',{value:''}),
  concat:n('DynamicStringConcat',{input_1:['triggers',0],input_2:['empty',0],separator:',',ignore_empty:true,strip_whitespace:true,prefix:'',suffix:'',template:''}),
  triggerReplace:n('StringMultiReplace',{input_string:['concat',0],replacement_pairs:'old::new',replacement_delimiter:'::',use_regex:false}),
  positive:n('Prompt (LoraManager)',{text:['replace',0],clip:['loras',1],trigger_words1:['triggerReplace',0]}),
  stale:n('easy showAnything',{anything:['positive',1],text:'a stale unrelated display string'}),
  negativeText:n('PrimitiveStringMultiline',{value:'blur, low detail\n'}),
  negative:n('CLIPTextEncode',{text:['negativeText',0],clip:['loras',1]}),
  seed:n('Seed (rgthree)',{seed:12345}),steps:n('Int Literal (Image Saver)',{int:16}),cfg:n('Cfg Literal (Image Saver)',{cfg:2}),sampler:n('Sampler Selector (Image Saver)',{sampler_name:'lcm'}),scheduler:n('Scheduler Selector (Image Saver)',{scheduler:'normal'}),
  sample:n('KSamplerAdvanced',{model:['loras',0],positive:['positive',0],negative:['negative',0],noise_seed:['seed',0],steps:['steps',0],cfg:['cfg',0],sampler_name:['sampler',0],scheduler:['scheduler',0]}),
  decode:n('VAEDecode',{samples:['sample',0],vae:['model',2]}),
  raw:n('SaveImage',{images:['decode',0],filename_prefix:'images/2026-01-01/example_RAW'}),
  preview:n('PreviewImage',{images:['decode',0]}),
  postVae:n('VAELoader',{vae_name:'depth-only.safetensors'}),
  encode:n('VAEEncode',{pixels:['decode',0],vae:['postVae',0]}),
  lotus:n('LotusSampler',{samples:['encode',0],seed:999}),
  depth:n('VAEDecode',{samples:['lotus',0],vae:['postVae',0]}),
  control:n('ControlNetApplyAdvanced',{positive:['positive',0],negative:['negative',0],image:['depth',0]}),
  detail:n('DetailerForEach',{image:['decode',0],positive:['control',0],negative:['control',1],steps:20,cfg:8,seed:99999,denoise:0.45,sampler_name:'euler',scheduler:'normal'}),
  final:n('SaveImage',{images:['detail',0],filename_prefix:'images/example_FINAL'}),
  unused:n('CLIPTextEncode',{text:'this unconnected prompt must stay out'}),
 };
}
test('PNG filename selects its RAW generation, resolves custom text and linked settings, and excludes postprocess assets',async t=>{
 const graph=multiOutputGraph();
 const result=await inspect(t,png([chunk('tEXt',Buffer.from('prompt\0'+JSON.stringify(graph)))]),{filename:'C:\\exports\\example_RAW_00001_.png'});
 assert.equal(result.positive,'quiet forest, bright sky');assert.equal(result.negative,'blur, low detail');
 assert.deepEqual(Object.fromEntries(result.parameters.map(p=>[p.label,p.value])),{Seed:'12345',Steps:'16',CFG:'2',Sampler:'lcm',Scheduler:'normal'});
 assert.deepEqual(result.references.map(r=>r.name),['landscape.safetensors']);
 assert.equal(result.promptGraph.stale.inputs.text,'a stale unrelated display string');
});
test('multiple distinct saved outputs are ambiguous until a filename identifies the output',()=>{
 const graph=multiOutputGraph();
 for(const filename of [undefined,'renamed.png','example_RAW_extra_00001_.png']){
  const result=normalizeGeneration({prompt:graph},{filename});assert.equal(result.positive,'');assert.equal(result.negative,'');assert.deepEqual(result.parameters,[]);
 }
 const result=normalizeGeneration({prompt:graph},{filename:'example_FINAL_00001_.png'});
 assert.equal(result.positive,'quiet forest, bright sky');assert.equal(result.negative,'blur, low detail');
 assert.equal(result.parameters.find(p=>p.label==='Seed').value,'99999');assert.equal(result.parameters.find(p=>p.label==='CFG').value,'8');assert.equal(result.parameters.find(p=>p.label==='Denoise').value,'0.45');
});
test('custom text reconstruction fails closed for unknown operations, regex, cycles and wildcards',()=>{
 for(const mutate of [g=>{g.replace.class_type='UnrecognizedRewrite';},g=>{g.replace.inputs.use_regex=true;},g=>{g.original.inputs.value=['replace',0];},g=>{g.original.inputs.value='__dynamic_prompt__';},g=>{g.loras.inputs.loras.__value__[0].active=true;}]){
  const graph=multiOutputGraph();mutate(graph);const result=normalizeGeneration({prompt:graph},{filename:'example_RAW_00001_.png'});
  assert.equal(result.positive,'');assert.equal(result.negative,'blur, low detail');assert.equal(result.parameters.find(p=>p.label==='Steps').value,'16');
 }
});

test('unresolved conditioning never erases embedded generation parameters',()=>{
 const graph=multiOutputGraph();graph.replace.class_type='UnrecognizedRewrite';
 const result=normalizeGeneration({UserComment:'executed watercolor forest\nNegative prompt: blur, low detail\nSteps: 16, Seed: 12345',prompt:graph},{filename:'example_RAW_00001_.png'});
 assert.equal(result.positive,'executed watercolor forest');assert.equal(result.negative,'blur, low detail');
 assert.equal(result.promptGraph,graph);
});

function nativePromptGraph(inputs={}){
 return {
  encoder:{class_type:'Anythingwhatiwant_PromptEncoder',inputs:{positive_prompt:'a quiet lake',negative_prompt:'noise',negative_mode:'normal',...inputs}},
  sampler:{class_type:'Anythingwhatiwant_SamplerStudio',inputs:{positive:['encoder',0],negative:['encoder',1],steps:8}},
  decode:{class_type:'Anythingwhatiwant_VAEDecodeStudio',inputs:{samples:['sampler',0]}},
  archive:{class_type:'Anythingwhatiwant_GenerationArchive',inputs:{images:['decode',0]}},
 };
}

test('native PromptEncoder follows effective inputs and LoRA joins without guessing generated text',()=>{
 const linked=nativePromptGraph({positive_in:['text',0],lora_prompt:', watercolor',generator_enabled:false});
 linked.text={class_type:'PrimitiveStringMultiline',inputs:{value:'고요한 호수 🌲,'}};
 assert.equal(normalizeGeneration({prompt:linked}).positive,'고요한 호수 🌲, watercolor');
 const disabled=nativePromptGraph({lora_prompt:['unknown',0],lora_prompt_enabled:false});
 disabled.unknown={class_type:'CustomPromptGenerator',inputs:{text:'stale preview'}};
 assert.equal(normalizeGeneration({prompt:disabled}).positive,'a quiet lake');
 disabled.encoder.inputs.lora_prompt_enabled=true;
 assert.equal(normalizeGeneration({prompt:disabled}).positive,'');
 disabled.encoder.inputs.positive_in=['unknown',0];disabled.encoder.inputs.lora_prompt_enabled=false;
 assert.equal(normalizeGeneration({prompt:disabled}).positive,'');
 const empty=nativePromptGraph({positive_in:'',negative_in:''});
 assert.equal(normalizeGeneration({prompt:empty}).positive,'');assert.equal(normalizeGeneration({prompt:empty}).negative,'');
 const zero=nativePromptGraph({negative_mode:'zero_out'});
 assert.equal(normalizeGeneration({prompt:zero}).negative,'');
 zero.sampler.inputs.negative=['encoder',3];
 assert.equal(normalizeGeneration({prompt:zero}).negative,'noise','Explicit string output remains text even when conditioning is zeroed');
});

test('native runtime parameters retain effective prompts instead of authoring widgets and tags',()=>{
 const graph=nativePromptGraph({positive_prompt:'authoring widget, <lora:style:1>',negative_prompt:'unused widget',negative_mode:'zero_out'});
 const result=normalizeGeneration({UserComment:'executed generated lake\nSteps: 8, Seed: 42',prompt:graph,anythingwhatiwant_generation_archive:JSON.stringify({schema_version:1,fields:{positive_prompt:{value:'executed generated lake',status:'RESOLVED_OVERRIDE'}}})});
 assert.equal(result.positive,'executed generated lake');assert.equal(result.negative,'');
});

test('cached native prompts recover from preserved text without replacing curated facts or mutating the cache',()=>{
 const graph=nativePromptGraph({positive_in:['unknown',0],negative_mode:'zero_out'});
 graph.unknown={class_type:'CustomPromptGenerator',inputs:{text:'stale preview'}};
 const raw={prompt:JSON.stringify(graph),UserComment:'실제로 생성한 호수 🌲\nNegative prompt: noise\nSteps: 8, Seed: 42'};
 const workflow={nodes:[{type:'Anythingwhatiwant_PromptEncoder'}]};
 const cached={status:'available',metadataFormat:'comfy-api',source:'ComfyUI API graph',positive:'',negative:'curated negative',parameters:[{label:'Steps',value:'99'}],references:[],promptGraph:graph,workflow,raw};
 const before=JSON.stringify(cached),fixed=normalizeCachedGeneration(cached);
 assert.equal(fixed.positive,'실제로 생성한 호수 🌲');assert.equal(fixed.negative,'curated negative');
 assert.equal(fixed.parameters.find(p=>p.label==='Steps').value,'99');
 assert.equal(fixed.parameters.find(p=>p.label==='Seed').value,'42');
 assert.equal(fixed.raw,raw);assert.equal(fixed.promptGraph,graph);assert.equal(fixed.workflow,workflow);
 assert.equal(JSON.stringify(cached),before);assert.equal(normalizeCachedGeneration(fixed),fixed);
 const curated={...cached,positive:'curated positive'};
 assert.equal(normalizeCachedGeneration(curated).positive,'curated positive');
});
test('Unicode whole-word stripping and literal replacement preserve punctuation and dollar/backslash text',()=>{
 const graph=multiOutputGraph();graph.original.inputs.value='삭제 숲, 삭제하지마 caption';graph.strip.inputs.strings_to_remove='삭제';graph.replace.inputs.replacement_pairs='caption::$&\\literal';
 const result=normalizeGeneration({prompt:graph},{filename:'example_RAW_00001_.png'});
 assert.equal(result.positive,'숲, 삭제하지마 $&\\literal');
});
test('same generation shared by save/preview outputs remains unambiguous without filename',()=>{
 const graph=multiOutputGraph();delete graph.final;graph.loras.inputs.loras.__value__.push({name:'active.safetensors',active:true,strength:0.6});
 // Explicit prompt/trigger strings avoid requiring a lookup of active LoRA metadata.
 graph.positive.inputs.trigger_words1='painted';
 const result=normalizeGeneration({prompt:graph});assert.equal(result.positive,'painted, quiet forest, bright sky');assert.equal(result.parameters.find(p=>p.label==='Seed').value,'12345');assert.deepEqual(result.references.map(r=>r.name),['landscape.safetensors','active.safetensors']);
});
test('PNG tEXt and compressed Unicode metadata are extracted without reading pixel chunks',async t=>{
 const bytes=png([chunk('tEXt',Buffer.from('parameters\0a mountain\nSteps: 15, Seed: 123')),chunk('zTXt',Buffer.concat([Buffer.from('civitai\0\0'),deflateSync(Buffer.from(JSON.stringify({resources:[{modelVersionId:42,name:'한글 모델',type:'lora'}]})))]))]);
 const result=await inspect(t,bytes);assert.equal(result.width,512);assert.equal(result.height,768);assert.equal(result.positive,'a mountain');assert.equal(result.references[0].name,'한글 모델');assert.equal(result.references[0].versionId,'42');
});
test('bounded metadata rejects oversized decompression and malformed PNG chunks',async t=>{
 const bomb=png([chunk('zTXt',Buffer.concat([Buffer.from('parameters\0\0'),deflateSync(Buffer.alloc(1024*1024+1,65))]))]);assert.equal((await inspect(t,bomb)).status,'invalid');
 const bad=png();bad.writeUInt32BE(0xffffffff,33);assert.equal((await inspect(t,bad)).status,'invalid');
});
test('JPEG EXIF UserComment extracts A1111 data and WebP reads EXIF with correct dimensions',async t=>{
 const comment=Buffer.from('ASCII\0\0\0a calm lake\nSteps: 10, Seed: 88');const tiff=Buffer.alloc(26+comment.length);tiff.write('II');tiff.writeUInt16LE(42,2);tiff.writeUInt32LE(8,4);tiff.writeUInt16LE(1,8);tiff.writeUInt16LE(0x9286,10);tiff.writeUInt16LE(7,12);tiff.writeUInt32LE(comment.length,14);tiff.writeUInt32LE(26,18);comment.copy(tiff,26);
 const app=Buffer.concat([Buffer.from('Exif\0\0'),tiff]),appLength=Buffer.alloc(2);appLength.writeUInt16BE(app.length+2);
 const jpg=Buffer.concat([Buffer.from([255,216,255,225]),appLength,app,Buffer.from([255,217])]);assert.equal((await inspect(t,jpg)).positive,'a calm lake');
 const wc=(name,data)=>{const h=Buffer.alloc(8);h.write(name);h.writeUInt32LE(data.length,4);return Buffer.concat([h,data,Buffer.alloc(data.length%2)]);};const dimensions=Buffer.alloc(10);dimensions.writeUIntLE(799,4,3);dimensions.writeUIntLE(599,7,3);const payload=Buffer.concat([Buffer.from('WEBP'),wc('VP8X',dimensions),wc('EXIF',tiff)]),riff=Buffer.alloc(8);riff.write('RIFF');riff.writeUInt32LE(payload.length,4);
 const result=await inspect(t,Buffer.concat([riff,payload]));assert.equal(result.format,'WebP');assert.equal(result.width,800);assert.equal(result.height,600);assert.equal(result.positive,'a calm lake');
});

test('parameters serialization describes the data format, not the generating application',()=>{
 const parameters='a quiet landscape\nNegative prompt: blur\nSteps: 12, Seed: 5, Model: landscape';
 const text=normalizeGeneration({UserComment:parameters});
 assert.equal(text.source,'Generation parameters');assert.equal(text.metadataFormat,'parameters-text');
 assert.doesNotMatch(text.source,/A1111|Forge|ComfyUI/);
 const workflow=normalizeGeneration({parameters,workflow:JSON.stringify({nodes:[{id:1,type:'SaveImage'}]})});
 assert.equal(workflow.source,'ComfyUI workflow');assert.equal(workflow.metadataFormat,'comfy-workflow');assert.equal(workflow.positive,'a quiet landscape');
 const invalid=normalizeGeneration({parameters,workflow:'{"a":"not a workflow"}'});assert.equal(invalid.metadataFormat,'parameters-text');
});

test('generation assets use input and node roles, not the shared safetensors extension',()=>{
 const graph={
  checkpoint:{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'base.safetensors'}},
  diffusion:{class_type:'DiffusionModelLoader',inputs:{model_name:'diffusion.safetensors'}},
  studio:{class_type:'CustomModelStudio',inputs:{checkpoint_name:'second.safetensors',diffusion_name:'another.safetensors',secondary_diffusion_name:'refiner.safetensors'}},
  lora:{class_type:'LoraLoader',inputs:{lora_name:'style.safetensors'}},
  vae:{class_type:'VAELoader',inputs:{model_name:'support.safetensors'}},
  text:{class_type:'CLIPLoader',inputs:{model_name:'text.safetensors'}},
  upscale:{class_type:'UpscaleModelLoader',inputs:{model_name:'upscale.safetensors'}},
  control:{class_type:'ControlNetLoader',inputs:{model_name:'guide.safetensors'}},
  unknown:{class_type:'CustomUnknownLoader',inputs:{model_name:'unclassified.safetensors'}},
 };
 const metadata=normalizeGeneration({prompt:JSON.stringify(graph)});
 const kinds=Object.fromEntries(metadata.references.map(ref=>[ref.name,ref.kind]));
 assert.deepEqual(kinds,{'base.safetensors':'checkpoint','diffusion.safetensors':'diffusion','second.safetensors':'checkpoint','another.safetensors':'diffusion','refiner.safetensors':'diffusion','style.safetensors':'lora','support.safetensors':'vae','text.safetensors':'text_encoder','upscale.safetensors':'upscaler','guide.safetensors':'controlnet','unclassified.safetensors':'model'});
 assert.deepEqual(generationModelReferences(metadata).map(ref=>ref.name),['base.safetensors','diffusion.safetensors','second.safetensors','another.safetensors','refiner.safetensors','style.safetensors','unclassified.safetensors']);
});

test('embedded resource categories correct generic models and keep support roles out of model lookup',()=>{
 const resources=[
  {type:'model',filename:'anonymous.safetensors',folder:'diffusion_models',hashes:{SHA256:'a'.repeat(64)}},
  {type:'model',filename:'reconstruction.safetensors',folder:'vae'},
  {type:'model',filename:'large.safetensors',folder:'upscale_models'},
  {type:'model',filename:'text.safetensors',folder:'text_encoders'},
  {type:'TextualInversion',filename:'embedding.safetensors'},
  {type:'IPAdapter',filename:'adapter.safetensors'},
  {type:'LoCon',filename:'style.safetensors'},
  {type:'model',filename:'unknown.safetensors',folder:'D:\\someone\\diffusion_models'},
 ];
 const result=normalizeGeneration({archive:JSON.stringify({resources})});
 assert.deepEqual(result.references.map(ref=>ref.kind),['diffusion','vae','upscaler','text_encoder','embedding','adapter','lora','model']);
 assert.equal(result.references[0].hash,'A'.repeat(64));
 assert.deepEqual(generationModelReferences(result).map(ref=>ref.kind),['diffusion','lora','model']);
});

test('cached metadata gets corrected without changing cached prompts, graphs, raw fields or input',()=>{
 const raw={UserComment:'a saved prompt\nSteps: 15, Seed: 7',anythingwhatiwant_generation_archive:JSON.stringify({resources:[{type:'model',filename:'scene.safetensors',folder:'diffusion_models'},{type:'model',filename:'support.safetensors',folder:'vae'}]})};
 const original={status:'available',source:'A1111 / Forge',positive:'already reconstructed prompt',negative:'cached negative',parameters:[{label:'Seed',value:'7'}],references:[{kind:'model',name:'scene.safetensors'},{kind:'model',name:'support.safetensors'}],raw};
 const before=JSON.stringify(original),normalized=normalizeCachedGeneration(original);
 assert.equal(JSON.stringify(original),before);assert.equal(normalized.source,'Generation parameters');assert.equal(normalized.metadataFormat,'parameters-text');assert.equal(normalized.raw,raw);assert.equal(normalized.positive,original.positive);assert.equal(normalized.parameters,original.parameters);
 assert.deepEqual(normalized.references.map(ref=>ref.kind),['diffusion','vae']);
 assert.equal(normalizeCachedGeneration(normalized),normalized);
 const graph={one:{class_type:'UNETLoader',inputs:{unet_name:'scene.safetensors'}}},workflow={nodes:[{id:1}]};
 const graphCached=normalizeCachedGeneration({...original,promptGraph:graph,workflow});
 assert.equal(graphCached.metadataFormat,'comfy-api');assert.equal(graphCached.promptGraph,graph);assert.equal(graphCached.workflow,workflow);
 const noRaw=normalizeCachedGeneration({source:'A1111 / Forge',references:[{kind:'vae',name:'support.safetensors'}]});
 assert.equal(noRaw.metadataFormat,'parameters-text');assert.deepEqual(generationModelReferences(noRaw),[]);
});
