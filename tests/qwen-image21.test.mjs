import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBase } from '../backend/metadata-sources.mjs';
import { classifyModelFamily, FAMILY_ORDER } from '../src/model-families.js';
import { readModelMetadata } from '../src/model-metadata.js';
import { createMetadataWorkflowDraft } from '../src/comfy-metadata-workflow.js';

test('Qwen Image 2.1 metadata stays distinct from earlier Qwen, with separate asset filters',()=>{
  for(const name of ['Qwen Image 2.1','qwen_image_2.1','Qwen-Image-2.1','qwen_image21']) {
    assert.equal(normalizeBase(name),'Qwen Image 2.1');
    const family=classifyModelFamily({group:'loras',path:'models/style.safetensors',metadata:{baseModel:name}});
    assert.equal(family.family,'QWEN21');
    const fields=readModelMetadata({metadata:{'modelspec.architecture':name}}).sections.flatMap(s=>s.rows);
    assert.equal(fields.find(row=>row.labelKey==='architecture').value,'Qwen Image 2.1');
  }
  assert.equal(normalizeBase('QWEN21',{folderAlias:true}),'Qwen Image 2.1');
  assert.equal(normalizeBase('qwen_image_fp8_e4m3fn'),'Qwen Image');
  assert.equal(classifyModelFamily({group:'diffusion',path:'models/QWEN/old.safetensors'}).family,'QWEN');
  assert.equal(classifyModelFamily({group:'diffusion',path:'models/QWEN21/new.safetensors'}).family,'QWEN21');
  assert.ok(FAMILY_ORDER.diffusion.includes('QWEN')&&FAMILY_ORDER.diffusion.includes('QWEN21'));
});

test('only declared 2.1 or exact official weights select its metadata recipe, never generic Qwen',()=>{
  const image=(name,baseModel)=>({metadata:{positive:'test',parameters:[]},relations:[{reference:{kind:'diffusion',name},remote:{baseModel}}]});
  assert.equal(createMetadataWorkflowDraft(image('models/qwen_image_2.1_int8_convrot.safetensors')).recipeId,'qwen-image-2.1');
  assert.equal(createMetadataWorkflowDraft(image('renamed.safetensors','Qwen Image 2.1')).recipeId,'qwen-image-2.1');
  assert.equal(createMetadataWorkflowDraft(image('qwen_image_fp8_e4m3fn.safetensors','Qwen Image')).recipeId,'');
  assert.equal(createMetadataWorkflowDraft(image('qwen_image_2.1_unknown.safetensors')).recipeId,'');
});
