import test from 'node:test';
import assert from 'node:assert/strict';
import {recommendWorkflowResolution as recommend,workflowUpscaleDimensions as upscale,isWorkflowDimension} from '../src/comfy-workflow-resolution.js';
import {createMetadataWorkflowDraft} from '../src/comfy-metadata-workflow.js';

test('metadata-only large exports retain source size and receive a portrait base recommendation',()=>{
 const source={width:2730,height:4096,metadata:{parameters:[]}},before=structuredClone(source);
 const draft=createMetadataWorkflowDraft(source),result=recommend({...draft,recipeId:'krea2-turbo'});
 assert.deepEqual([draft.sourceWidth,draft.sourceHeight],[2730,4096]);
 assert.deepEqual([result.width,result.height,result.origin,result.exact],[1024,1536,'image',false]);
 assert.deepEqual(source,before);
 assert.deepEqual([recommend({...draft,recipeId:'sd15-checkpoint'}).width,recommend({...draft,recipeId:'sd15-checkpoint'}).height],[512,768]);
});

test('recorded generation dimensions take precedence over upscaled file size',()=>{
 const draft=createMetadataWorkflowDraft({width:3328,height:4864,metadata:{parameters:[{label:'Size',value:'832x1216'}]}});
 const result=recommend({...draft,recipeId:'sdxl-checkpoint'});
 assert.deepEqual([result.width,result.height,result.origin,result.exact],[832,1216,'generation',true]);
 assert.deepEqual([result.sourceWidth,result.sourceHeight],[3328,4864]);
});

test('recommendations retain portrait/landscape ratios, fit node bounds, and have stable defaults',()=>{
 for(const [width,height]of [[8192,8192],[4096,2730],[2730,4096],[3840,2160],[2160,3840],[128,128],[40000,200],[200,40000]]){
  const result=recommend({sourceWidth:width,sourceHeight:height,recipeId:'sdxl-checkpoint'});
  assert.ok(isWorkflowDimension(result.width)&&isWorkflowDimension(result.height));
  assert.equal(Math.sign(result.width-result.height),Math.sign(width-height));
  if(Math.max(width,height)/Math.min(width,height)<=3)assert.ok(Math.abs(Math.log(result.width/result.height/(width/height)))<0.05);
 }
 assert.deepEqual(recommend({defaultWidth:512,defaultHeight:512}),{width:512,height:512,exact:true,origin:'default'});
 assert.deepEqual(recommend({sourceWidth:NaN,sourceHeight:4096,defaultWidth:0,defaultHeight:Infinity}),{width:1024,height:1024,exact:true,origin:'default'});
});

test('target resolution is the long edge and never silently downsizes',()=>{
 assert.deepEqual(upscale(1024,1536,'2k'),{width:1365,height:2048,longEdge:2048,scale:2048/1536});
 assert.deepEqual(upscale(1536,1024,'4k'),{width:4096,height:2731,longEdge:4096,scale:4096/1536});
 assert.equal(upscale(2048,1024,'2k'),null);
 assert.equal(upscale(2730,4096,'4k'),null);
 assert.equal(upscale(NaN,1024,'4k'),null);
 assert.equal(upscale(1024,1024,'8k'),null);
});

test('malformed generation size falls back to known file dimensions while retaining its notice',()=>{
 const draft=createMetadataWorkflowDraft({width:2730,height:4096,metadata:{parameters:[{label:'Size',value:'-20xNaN'}]}});
 assert.equal(draft.dimensionsOrigin,'image');assert.equal(draft.width,2730);
 assert.ok(draft.notices.some(n=>n.field==='resolution'&&n.code==='invalidSetting'));
 assert.deepEqual([recommend(draft).width,recommend(draft).height],[1024,1536]);
});
