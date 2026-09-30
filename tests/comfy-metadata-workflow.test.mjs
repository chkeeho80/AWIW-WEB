import test from 'node:test';
import assert from 'node:assert/strict';
import {createMetadataWorkflowDraft as draft,matchCatalogName as match} from '../src/comfy-metadata-workflow.js';

const relation=(kind,name,extra={})=>({reference:{kind,name},candidates:[],...extra});
function image(patch={}){
  const metadata={positive:'  밤바다 🌊\nsoft light  ',negative:'blur, noise',references:[],raw:{},parameters:[
    {label:'Seed',value:'0'},{label:'Steps',value:'20'},{label:'CFG',value:'7.5'},
    {label:'Sampler',value:'DPM++ 2M Karras'},{label:'Size',value:'832x1216'},
  ]};
  return {id:'image',file:'source.jpg',width:1664,height:2432,metadata,originalMetadata:structuredClone(metadata),relations:[relation('checkpoint','folder/base.safetensors',{remote:{baseModel:'SDXL 1.0'}})],...patch};
}

test('metadata reconstruction preserves Unicode, negative conditioning, zero seed and generation size without touching source',()=>{
  const source=image(),before=structuredClone(source),value=draft(source);
  assert.equal(value.recipeId,'sdxl-checkpoint');assert.equal(value.modelName,'folder/base.safetensors');
  assert.equal(value.prompt,source.metadata.positive);assert.equal(value.negativePrompt,'blur, noise');
  assert.deepEqual(value.generation,{seed:0,steps:20,cfg:7.5,sampler:'dpmpp_2m',scheduler:'karras'});
  assert.deepEqual([value.width,value.height],[832,1216]);assert.deepEqual(source,before);
});
test('only unambiguous native catalog names can be selected; traversal and alternate file extensions are not guessed',()=>{
  const choices=['a/base.safetensors','b/base.safetensors','c/unique.safetensors','foo.gguf'];
  assert.equal(match('A\\BASE.safetensors',choices),choices[0]);
  assert.equal(match('base',choices),'');assert.equal(match('old/unique',choices),choices[2]);
  for(const value of ['../unique','C:\\unique.safetensors','/unique','foo.safetensors','a/../base.safetensors'])assert.equal(match(value,choices),'');
  assert.equal(match('base',['base.safetensors','BASE.safetensors']),'');
});
test('model family is never inferred from a LoRA, folder, summary or ambiguous local candidates',()=>{
  const source=image({summary:{baseModel:'SDXL'},relations:[relation('checkpoint','SDXL/model.safetensors',{candidates:[{id:'base',confidence:'candidate'}]}),relation('lora','style',{remote:{baseModel:'SDXL'}})]});
  let value=draft(source,{models:[{id:'base',file:'base.safetensors',availability:'available',base:'SDXL',baseConfidence:'inferred'}]});
  assert.equal(value.recipeId,'');assert.ok(value.notices.some(n=>n.code==='recipeUnknown'));
  source.relations[0].candidates=[{id:'base',confidence:'exact'}];
  value=draft(source,{models:[{id:'base',file:'base.safetensors',availability:'available',base:'SDXL',baseConfidence:'inferred'}]});
  assert.equal(value.recipeId,'');
});
test('a confirmed local renamed model uses its actual filename and declared architecture',()=>{
  const source=image({relations:[relation('checkpoint','original.safetensors',{candidates:[{id:'base',confidence:'exact'}]})]});
  const value=draft(source,{models:[{id:'base',file:'renamed.safetensors',availability:'available',base:'SD1.5',baseConfidence:'declared'}]});
  assert.equal(value.recipeId,'sd15-checkpoint');assert.equal(value.modelName,'renamed.safetensors');
});
test('unsupported specialized architectures and multiple base models require explicit selection',()=>{
  for(const baseModel of ['Flux.1 D','SDXL Turbo','SDXL Lightning','SD 2.1','SD3.5'])assert.equal(draft(image({relations:[relation('checkpoint','base',{remote:{baseModel}})]})).recipeId,'');
  const value=draft(image({relations:[relation('checkpoint','base'),relation('diffusion','other')]}));
  assert.equal(value.modelName,'');assert.ok(value.notices.some(n=>n.code==='multipleModels'));
  assert.equal(draft(image({relations:[relation('diffusion','KR2\\krea2_turbo_bf16.safetensors')]})).recipeId,'krea2-turbo');
});
test('exact official Qwen 2.1 BF16 and INT8 model filenames identify the same recipe through nested paths',()=>{
  for(const name of ['QWEN\\qwen_image_2.1_bf16.safetensors','QWEN/official/QWEN_IMAGE_2.1_BF16.SAFETENSORS','qwen_image_2.1_int8_convrot.safetensors']){
    const source=image({relations:[relation('diffusion',name)]}),before=structuredClone(source);
    const value=draft(source);
    assert.equal(value.recipeId,'qwen-image-2.1');assert.equal(value.modelName,name);
    assert.equal(value.notices.some(n=>n.code==='recipeUnknown'),false);
    assert.deepEqual(source,before);
  }
});
test('Qwen 2.1 filename inference excludes old Qwen, encoders, VAEs, custom suffixes and conflicting base models',()=>{
  for(const name of ['qwen_image_bf16.safetensors','qwen_image_fp8_e4m3fn.safetensors','qwen3vl_8b_bf16.safetensors','qwen_image_2.1_vae_bf16.safetensors','qwen_image_2.1_bf16_custom.safetensors','qwen_image_2.10_bf16.safetensors']){
    assert.equal(draft(image({relations:[relation('diffusion',name)]})).recipeId,'',name);
  }
  const value=draft(image({relations:[relation('diffusion','qwen_image_2.1_bf16.safetensors'),relation('diffusion','qwen_image_bf16.safetensors')]}));
  assert.equal(value.recipeId,'');assert.equal(value.modelName,'');assert.ok(value.notices.some(n=>n.code==='multipleModels'));
  assert.equal(draft(image({relations:[relation('lora','qwen_image_2.1_bf16.safetensors')]})).recipeId,'');
});
test('unsafe integer seeds and unsupported source settings are reported without rounding or silent application',()=>{
  const source=image();source.metadata.parameters=[{label:'Seed',value:'18446744073709551615'},{label:'Steps',value:'NaN'},{label:'CFG',value:'Infinity'},{label:'Sampler',value:'Unknown sampler'},{label:'Denoise',value:'0.45'},{label:'Clip skip',value:'2'},{label:'Size',value:'2730x4096'}];
  const value=draft(source);
  assert.equal(value.generation.seed,undefined);assert.equal(value.generation.steps,undefined);assert.equal(value.width,2730);
  assert.equal(value.generation.sampler,'Unknown sampler');assert.equal(value.generation.denoise,undefined);
  for(const code of ['invalidSetting','denoiseUnsupported','clipSkipUnsupported'])assert.ok(value.notices.some(n=>n.code===code));
  assert.ok(value.notices.some(n=>n.value==='18446744073709551615'));
  assert.equal(value.dimensionsOrigin,'generation');assert.equal(value.notices.some(n=>n.code==='invalidSetting'&&n.field==='resolution'),false,'Large source dimensions are usable recommendation evidence');
});
test('valid output dimensions are labeled as image size rather than claimed original latent dimensions',()=>{
  const source=image({width:1024,height:1536});source.metadata.parameters=[];
  const value=draft(source);assert.equal(value.height,1536);
  assert.deepEqual([value.sourceWidth,value.sourceHeight,value.dimensionsOrigin],[1024,1536,'image']);
  assert.ok(value.notices.some(n=>n.code==='sourceDimensions'));assert.ok(value.notices.some(n=>n.code==='missingSetting'&&n.field==='seed'));
});
test('seed values respect the native Seed Memory widget limit without clamping',()=>{
  const source=image();
  for(const value of [2**50,2**50+1]){
    source.metadata.parameters=[{label:'Seed',value:String(value)}];
    const result=draft(source);
    assert.equal(result.generation.seed,value===2**50?value:undefined);
    assert.equal(result.notices.some(n=>n.code==='invalidSetting'&&n.field==='seed'),value>2**50);
  }
});
test('LoRA tags become model rows with separate weights and are removed from conditioning text',()=>{
  const source=image();source.metadata.positive='train <lora:water:0.7:0.4>, <lora:ink:-0.2> sunset';
  const value=draft(source);
  assert.equal(value.prompt,'train ,  sunset');
  assert.deepEqual(value.loras.map(r=>[r.name,r.strengthModel,r.strengthClip]),[['water',0.7,0.4],['ink',-0.2,-0.2]]);
  assert.ok(value.notices.some(n=>n.code==='localEdits'));
});
test('archive resource weights override tags and preserve zero values and distinct CLIP weight',()=>{
  const source=image();source.metadata.positive='train <lora:water:0.7>';
  source.relations.push(relation('lora','loras/water.safetensors'));
  source.originalMetadata.raw={anythingwhatiwant_generation_archive:JSON.stringify({resources:[{type:'lora',filename:'loras/water.safetensors',strength_model:0,strength_clip:0.25}]})};
  const value=draft(source);assert.equal(value.loras.length,1);
  assert.deepEqual([value.loras[0].strengthModel,value.loras[0].strengthClip],[0,0.25]);
});
test('Civitai resource weight can match by version ID without using its display title as a filename',()=>{
  const source=image();source.relations.push({...relation('lora','my_file.safetensors'),reference:{kind:'lora',name:'my_file.safetensors',versionId:'123'}});
  source.originalMetadata.raw={resources:[{type:'lora',name:'Display title',modelVersionId:123,weight:0.8}]};
  const value=draft(source);assert.equal(value.loras.length,1);assert.equal(value.loras[0].name,'my_file.safetensors');assert.equal(value.loras[0].strengthModel,0.8);
});
test('missing or conflicting LoRA strengths stay unknown rather than defaulting to one',()=>{
  const source=image();source.relations.push(relation('lora','style'));
  let value=draft(source);assert.equal(value.loras[0].strengthModel,null);assert.ok(value.notices.some(n=>n.code==='loraWeightsMissing'));
  source.metadata.positive='<lora:style:0.5> <lora:style:0.9>';
  value=draft(source);assert.equal(value.loras[0].strengthModel,null);assert.ok(value.notices.some(n=>n.code==='ambiguousLoraWeights'));
});
test('an original external VAE reference is retained independently of the generating model list',()=>{
  const source=image();source.originalMetadata.references=[{kind:'vae',name:'external.vae.safetensors'}];
  assert.equal(draft(source).vaeName,'external.vae.safetensors');
});
test('a generic model reference uses an explicitly resolved LoRA role rather than becoming a checkpoint',()=>{
  const ref=relation('model','style.safetensors',{remote:{type:'LORA',baseModel:'SDXL'}});
  let value=draft(image({relations:[ref]}));
  assert.equal(value.modelName,'');assert.equal(value.recipeId,'');assert.equal(value.loras[0].name,'style.safetensors');
  ref.remote=null;ref.candidates=[{id:'style',confidence:'exact'}];
  value=draft(image({relations:[ref]}),{models:[{id:'style',file:'style.safetensors',availability:'available',kind:'lora',base:'SDXL',baseConfidence:'declared'}]});
  assert.equal(value.modelName,'');assert.equal(value.loras.length,1);
});
test('identical model filenames with conflicting explicit version IDs remain ambiguous',()=>{
  const refs=['SDXL','SD1.5'].map((baseModel,index)=>({...relation('checkpoint','same.safetensors',{remote:{baseModel}}),reference:{kind:'checkpoint',name:'same.safetensors',versionId:String(index+1)}}));
  const value=draft(image({relations:refs}));
  assert.equal(value.modelName,'');assert.equal(value.recipeId,'');assert.ok(value.notices.some(n=>n.code==='multipleModels'));
});
test('nested parameters, typeless known resources and AIR identities recover exact LoRA weights',()=>{
  const source=image();source.relations.push({...relation('lora','actual.safetensors'),reference:{kind:'lora',name:'actual.safetensors',versionId:'123'}});
  for(const raw of [
    {parameters:JSON.stringify({resources:[{type:'lora',name:'actual.safetensors',weight:0.6}]})},
    {civitai:JSON.stringify({resources:[{name:'Display name',modelVersionId:123,weight:0.6},{name:'Unknown model',modelVersionId:222,weight:1}]})},
    {resources:[{type:'LORA',name:'Display name',air:'urn:air:sdxl:lora:civitai:12@123',weight:0.6}]},
  ]){
    source.originalMetadata.raw=raw;const value=draft(source);
    assert.equal(value.loras.length,1);assert.equal(value.loras[0].name,'actual.safetensors');assert.equal(value.loras[0].strengthModel,0.6);
  }
});
test('LoRA version conflicts cannot borrow the other version strength through a matching filename',()=>{
  const source=image();source.relations.push({...relation('lora','same.safetensors'),reference:{kind:'lora',name:'same.safetensors',versionId:'123'}});
  source.originalMetadata.raw={resources:[{type:'LORA',name:'same.safetensors',modelVersionId:456,weight:0.9}]};
  const value=draft(source);assert.equal(value.loras.length,1);assert.equal(value.loras[0].strengthModel,null);assert.ok(value.notices.some(n=>n.code==='ambiguousLoraWeights'));
});
