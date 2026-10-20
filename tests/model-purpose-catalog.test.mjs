import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_HUB_CATALOG } from '../backend/comfy-model-hub-catalog.mjs';
import { createModelPurposeCatalog, modelBundlePurposes } from '../backend/model-purpose-catalog.mjs';
import { inspectModelStructure } from '../backend/model-structure.mjs';
import { lotusHeader, samHeader, upsamplerHeader } from './helpers/model-structure-fixtures.mjs';

const catalog = createModelPurposeCatalog();
const variant = id => MODEL_HUB_CATALOG.bundles.find(bundle=>bundle.id===id).components[0].variants[0];

test('existing Hub roles share one purpose vocabulary including music and voice',()=>{
  for (const [id,purpose] of [['flux3-image-klein','image'],['minimax-h3','video'],['ace-step-1.5','music'],['yue2','music'],['cosyvoice3-0.5b','voice'],['qwen3-asr-06b','voice']]) {
    assert.deepEqual(catalog.classify({hashStatus:'ready',hash:variant(id).sha256}).purposes,[purpose],id);
  }
  assert.deepEqual(modelBundlePurposes({id:'seedvr2-core',role:'upscale'}),['image','video']);
  assert.deepEqual(modelBundlePurposes({id:'new-unknown-dependency',role:'dependency'}),[]);
});

test('every published Hub bundle and required or optional file has catalog purpose evidence',()=>{
  for (const bundle of MODEL_HUB_CATALOG.bundles) {
    const expected=modelBundlePurposes(bundle);
    assert.ok(expected.length,`${bundle.id} needs an explicit purpose before publication.`);
    assert.deepEqual(catalog.bundle(bundle.id).purposes,expected);
    for (const component of bundle.components) for (const variant of component.variants) {
      const classified=catalog.classify({hashStatus:'ready',hash:variant.sha256});
      assert.ok(expected.every(purpose=>classified.purposes.includes(purpose)),`${bundle.id}/${component.id}/${variant.id}`);
      assert.ok(classified.purposeEvidence.some(item=>item.bundleId===bundle.id&&item.componentId===component.id&&item.variantId===variant.id));
    }
  }
});

test('shared catalog components retain every declared purpose',()=>{
  const hash='a'.repeat(64);
  const create=(id,role)=>({id,role,components:[{id:'encoder',variants:[{id:'same',sha256:hash}]}]});
  const value=createModelPurposeCatalog({catalog:{bundles:[create('image','generation'),create('video','videoGeneration')]}}).classify({hashStatus:'ready',hash});
  assert.deepEqual(value.purposes,['image','video']);assert.equal(value.purposeEvidence.length,2);
});

test('generic extensions, familiar filenames and stale hashes never infer purpose',()=>{
  for (const filename of ['llm.pt','ace_step_1.5_turbo_aio.safetensors','Qwen3-8B-Q4_K_M.gguf','model.safetensors']) {
    assert.deepEqual(catalog.classify({file:filename,path:'/tts/'+filename}).purposes,['unknown']);
  }
  assert.deepEqual(catalog.classify({hashStatus:'pending',hash:variant('ace-step-1.5').sha256}).purposes,['unknown']);
});

test('established family evidence can classify imported image and video assets',()=>{
  assert.deepEqual(catalog.classify({group:'loras',family:'H3',familySource:'metadata',familyEvidence:'MiniMax H3'}).purposes,['video']);
  assert.deepEqual(catalog.classify({group:'checkpoints',family:'XL',familySource:'tensor'}).purposes,['image']);
  assert.deepEqual(catalog.classify({group:'other',family:'QWEN',familySource:'metadata'}).purposes,['unknown'],'A Qwen family label alone cannot turn an encoder into a local assistant.');
  assert.deepEqual(catalog.classify({group:'checkpoints',family:'XL',familySource:'unknown'}).purposes,['unknown']);
});

test('a new catalog purpose extends descriptors and classification without browser branches',()=>{
  const hash='b'.repeat(64),value=createModelPurposeCatalog({catalog:{purposes:[{id:'spatial',label:'Spatial',translations:{ko:'공간'}}],bundles:[{id:'spatial-model',purposes:['spatial'],components:[{id:'main',variants:[{id:'one',sha256:hash}]}]}]}});
  assert.equal(value.purposes.find(item=>item.id==='spatial').translations.ko,'공간');
  assert.deepEqual(value.classify({hashStatus:'ready',hash}).purposes,['spatial']);
  assert.deepEqual(value.bundle('spatial-model').purposes,['spatial']);
});

test('validated structural proof classifies renamed imports without filename or folder evidence',()=>{
  for (const [header, purpose, role] of [[lotusHeader(),'image','image-processing'],[samHeader(),'image','selection'],[upsamplerHeader(),'video','upscale']]) {
    const structure=inspectModelStructure(header);
    for (const file of ['arbitrary.safetensors','Qwen3-8B.pt']) {
      const result=catalog.classify({file,path:'/unrelated/'+file,group:'other',modelStructure:structure});
      assert.deepEqual(result.purposes,[purpose]);assert.equal(result.modelUsage,role);
      assert.equal(result.purposeEvidence[0].source,'model-structure');
    }
  }
});

test('catalog identity stays authoritative and malformed structure never guesses a purpose',()=>{
  const structure=inspectModelStructure(lotusHeader());
  const identity=catalog.classify({hashStatus:'ready',hash:variant('ace-step-1.5').sha256,modelStructure:structure});
  assert.deepEqual(identity.purposes,['music']);assert.equal(identity.modelUsage,undefined);
  for(const modelStructure of [{...structure,architecture:'pretend'}, {...structure,evidence:structure.evidence.slice(0,1)}, {...structure,source:'metadata'}, {...structure,role:'generation'}]) assert.deepEqual(catalog.classify({modelStructure}).purposes,['unknown']);
});
