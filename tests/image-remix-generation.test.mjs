import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyImageService } from '../backend/comfy-image-service.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';

const settings=()=>({recipeId:'sdxl-checkpoint',modelName:'sdxl.safetensors',prompt:'A red robot under neon light.',negativePrompt:'blur',
  generation:{seed:42,steps:12,cfg:6,sampler:'euler',scheduler:'normal'},output:{format:'webp',quality:92,pngCompression:4,embedWorkflow:true,subfolder:''}});
function fixture(resolveRemixProvenance){
  const posted=[],reads=[],environment={id:'fixture-env',url:'http://127.0.0.1:9'};
  const service=createComfyImageService({getEnvironment:id=>{assert.equal(id,environment.id);return environment;},
    check:async()=>({connection:'connected'}),request:async(_env,path)=>{reads.push(path);return path==='object_info'?imageFixtureSchemas():imageFixtureSnapshot();},
    submit:async(_env,body)=>{posted.push(body);return{prompt_id:'fixture-output'};},listJobs:async()=>[],getJob:async()=>null,resolveRemixProvenance});
  return{service,posted,reads};
}
test('Image generation stores verified remix provenance in both job settings and embedded workflow, preserving selected diffusion settings',async()=>{
  const reference={runId:'image_remix_recorded',candidateId:'image_candidate_recorded'},draft=settings(),calls=[];
  const provenance={version:1,...reference,analysisId:'analysis-recorded',source:{id:'owned-source',environmentId:'fixture-env',sha256:'a'.repeat(64)},
    sourcePrompt:'A red robot on an oak desk.',keep:['subject'],change:['background'],model:{id:'writer',provider:'managed'},
    candidate:{id:reference.candidateId,title:'Neon city',positivePrompt:draft.prompt},positivePrompt:draft.prompt,promptEdited:false};
  const f=fixture(async(...args)=>{calls.push(args);return provenance;}),result=await f.service.generate('fixture-env',{settings:draft,remix:reference});
  assert.deepEqual(calls,[['fixture-env',reference,draft.prompt]]);assert.equal(f.posted.length,1);
  assert.deepEqual(result.settings.remix,provenance);assert.deepEqual(f.posted[0].image.settings.remix,provenance);
  assert.deepEqual(result.graph.extra.awiw_composer.settings.remix,provenance);
  for(const field of ['modelName','negativePrompt','generation','output'])assert.deepEqual(result.settings[field],draft[field]);
  assert.equal(draft.remix,undefined);provenance.source.sha256='changed';assert.equal(result.settings.remix.source.sha256,'a'.repeat(64));
});
test('Client-supplied remix details and unverifiable references cannot reach ComfyUI generation',async()=>{
  const f=fixture(async()=>{throw Object.assign(Error('Candidate belongs to another environment'),{statusCode:409});});
  await assert.rejects(f.service.generate('fixture-env',{settings:settings(),remix:{runId:'recorded',candidateId:'recorded',sourcePrompt:'spoof'}}),{statusCode:400});
  await assert.rejects(f.service.generate('fixture-env',{settings:settings(),remix:{runId:'recorded',candidateId:'recorded'}}),{statusCode:409});
  assert.equal(f.posted.length,0);assert.equal(f.reads.length,0);
});
test('Ordinary image generation retains its existing prompt and workflow without a remix reference',async()=>{
  const f=fixture(()=>{throw Error('No remix verification should run');}),result=await f.service.generate('fixture-env',{settings:settings()});
  assert.equal(f.posted.length,1);assert.equal(result.settings.prompt,settings().prompt);
  assert.equal(result.settings.remix,undefined);assert.equal(result.graph.extra.awiw_composer.settings.remix,undefined);
});
