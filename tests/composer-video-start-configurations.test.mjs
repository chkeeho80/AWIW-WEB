import test from 'node:test';
import assert from 'node:assert/strict';
import { videoStartConfigurations } from '../src/composer-video-start-configurations.js';
import { inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { h3RefFixtureSchemas } from './helpers/comfy-video-h3-ref-fixture.mjs';
import { h3FixtureChoices } from './helpers/comfy-video-h3-fixture.mjs';

const v12='H3/minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors';
const ref='H3/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors';
function catalog(){const schemas=h3RefFixtureSchemas();for(const type of ['LoraLoader','LoraLoaderModelOnly'])h3FixtureChoices(schemas,type,'lora_name',[v12,ref]);return inspectVideoCatalog({schemas});}

test('only fully installed compatible configurations are proposed for new work without mutating catalog defaults',()=>{
  const input=catalog(),before=structuredClone(input),choices=videoStartConfigurations(input);
  assert.equal(choices.length,2);assert.deepEqual(input,before);
  assert.deepEqual(choices.map(item=>item.settings.samplingProfileId),['lightx2v-fl2va-v1.2-4step','lightx2v-ref2va-4step']);
  for(const choice of choices){assert.equal(choice.settings.steps,4);assert.equal(choice.settings.loras.length,1);assert.deepEqual(choice.settings.loras[0],{name:choice.recipeId==='minimax-h3'?v12:ref,strengthModel:1,strengthClip:0,phase:'both'});assert.equal(choice.settings.prompt,'');}
  assert.deepEqual(videoStartConfigurations(input,{existingWork:true}),[]);
  assert.equal(input.recipes.find(item=>item.id==='minimax-h3').defaults.steps,20,'Base remains a separate unchanged model choice');
});

test('missing required nodes, encoders, VAE, or dedicated acceleration files never produce a ready suggestion',()=>{
  for(const missing of ['nodes','textEncoder','vae','accelerator']){
    const input=catalog(),recipe=input.recipes.find(item=>item.id==='minimax-h3');input.recipes=[recipe];
    if(missing==='nodes')recipe.available=false;
    if(missing==='textEncoder')recipe.models.textEncoders=[];
    if(missing==='vae')recipe.models.vaes=[];
    if(missing==='accelerator')recipe.samplingProfiles.find(item=>item.loraRequired).matchingLoras=[];
    assert.deepEqual(videoStartConfigurations(input),[],missing);
  }
  const input=catalog(),recipe=input.recipes.find(item=>item.id==='minimax-h3');input.recipes=[recipe];recipe.defaults.generateAudio=true;recipe.models.audioVaes=[];
  assert.deepEqual(videoStartConfigurations(input),[],'Audio-enabled configurations require the installed audio VAE too');
});

test('an accelerator selects only its exact supported installed checkpoint and never guesses a model path',()=>{
  const input=catalog(),recipe=input.recipes.find(item=>item.id==='minimax-h3');input.recipes=[recipe];
  const supported=recipe.defaults.models.primary;recipe.models.primary.push('Other/h3_unverified.safetensors');recipe.defaults.models.primary='Other/h3_unverified.safetensors';
  const [choice]=videoStartConfigurations(input);assert.equal(choice.settings.models.primary,supported);assert.equal(recipe.defaults.models.primary,'Other/h3_unverified.safetensors');
  recipe.models.primary=recipe.models.primary.filter(name=>name!==supported);assert.deepEqual(videoStartConfigurations(input),[]);
});
