import test from 'node:test';
import assert from 'node:assert/strict';
import {relatedModelTarget,relatedPreviewUrl,renderRelatedAssetCard,handleRelatedPreviewError} from '../src/related-assets.js';

const remote={modelId:12,versionId:34};

test('related model targets prioritize a unique confirmed local resource over provider and weak candidates',()=>{
 for(const confidence of ['exact','resource']){
  const local={id:'local-model',name:'Confirmed local model',confidence};
  const weak={id:'similar-name',name:'Unverified filename',confidence:'candidate'};
  for(const candidates of [[local,weak],[weak,local]]){
   const result=relatedModelTarget({remote,candidates});
   assert.equal(result.local,local);assert.equal(result.target,local.id);assert.equal(result.state,'local');assert.equal(result.remoteVersion,'34');assert.deepEqual(result.candidates,candidates);
  }
 }
});

test('one unverified candidate never becomes the related model card target',()=>{
 const candidate={id:'filename-match',name:'Filename match',confidence:'candidate',basis:'AutoV2'};
 for(const provider of [remote,undefined]){
  const result=relatedModelTarget({remote:provider,candidates:[candidate]});
  assert.equal(result.state,'review');assert.equal(result.local,null);assert.equal(result.target,provider?'civitai:34':'');assert.deepEqual(result.candidates,[candidate]);
 }
});

test('multiple confirmed local IDs remain explicit review choices in either order',()=>{
 const candidates=[{id:'first',confidence:'exact'},{id:'second',confidence:'resource'}];
 for(const order of [candidates,candidates.toReversed()])for(const provider of [remote,undefined]){
  const result=relatedModelTarget({remote:provider,candidates:order});
  assert.equal(result.local,null);assert.equal(result.state,'review');assert.equal(result.target,provider?'civitai:34':'');assert.equal(result.candidates.length,2);
 }
});

test('repeated candidate IDs are deduplicated without losing their strongest confirmation',()=>{
 const exact={id:'local-model',name:'Confirmed name',confidence:'exact'},weak={id:'local-model',name:'Filename',confidence:'candidate'};
 for(const candidates of [[exact,weak],[weak,exact],[exact,exact]]){
  const result=relatedModelTarget({candidates});assert.equal(result.candidates.length,1);assert.equal(result.local?.confidence,'exact');assert.equal(result.target,'local-model');assert.equal(result.state,'local');
 }
});

test('remote targets require a positive safe integer version ID and valid local records',()=>{
 for(const versionId of [34,'34']){
  const result=relatedModelTarget({remote:{versionId},candidates:[null,{}, {id:''},{id:5},{id:'civitai:34',confidence:'exact'}]});
  assert.deepEqual(result,{local:null,candidates:[],remoteVersion:'34',target:'civitai:34',state:'remote'});
 }
 for(const versionId of [undefined,null,'',0,-1,1.5,'3e2','34/other','034',Number.MAX_SAFE_INTEGER+1]){
  const result=relatedModelTarget({remote:{versionId}});assert.equal(result.remoteVersion,'');assert.equal(result.target,'');assert.equal(result.state,'unresolved');
 }
 assert.deepEqual(relatedModelTarget(),{local:null,candidates:[],remoteVersion:'',target:'',state:'unresolved'});
});

test('related card previews accept only application media routes',()=>{
 for(const path of ['/api/models/local/preview','/api/civitai/media/cached','/api/gallery/images/image_1/thumbnail'])assert.equal(relatedPreviewUrl(path),path);
 for(const path of [null,{},'','javascript:alert(1)','data:image/svg+xml,<svg>','https://example.com/image.png','//example.com/image.png','/untrusted/image.png'])assert.equal(relatedPreviewUrl(path),'');
});

test('compact related cards escape model text and use one named navigation button',()=>{
 const unsafe='<img src=x onerror="alert(1)"> & \'name\'';
 const html=renderRelatedAssetCard({title:unsafe,subtitle:unsafe,status:unsafe,state:'review',preview:'/api/civitai/media/cover?name="test"',badge:unsafe,actionAttributes:'data-g-action="model" data-value="civitai:34"',actionLabel:'View '+unsafe});
 assert.match(html,/class="asset-related-card/);assert.match(html,/data-related-state="review"/);assert.match(html,/class="asset-related-cover"/);assert.match(html,/class="asset-related-caption"/);
 assert.equal((html.match(/<button\b/g)||[]).length,1);assert.match(html,/aria-label="View &lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; &#39;name&#39;"/);assert.doesNotMatch(html,/<img src=x/);assert.match(html,/src="\/api\/civitai\/media\/cover\?name=&quot;test&quot;"/);
 assert.doesNotMatch(html,/download|triggerWords|Model ID|Version ID|File ID/);
 const unidentified=renderRelatedAssetCard({title:'Unknown model',state:'unresolved',status:'Not identified',preview:'https://example.com/image.png'});
 assert.doesNotMatch(unidentified,/<button\b|<img\b|https:\/\//);assert.match(unidentified,/asset-related-placeholder/);assert.match(unidentified,/Not identified/);
});

test('a missing related thumbnail reveals its placeholder without changing unrelated images',()=>{
 const placeholder={hidden:true},image={hidden:false,hasAttribute:name=>name==='data-related-preview',parentElement:{querySelector:selector=>selector==='.asset-related-placeholder'?placeholder:null}};
 assert.equal(handleRelatedPreviewError({target:image}),true);assert.equal(image.hidden,true);assert.equal(placeholder.hidden,false);
 const ordinary={hidden:false,hasAttribute:()=>false};assert.equal(handleRelatedPreviewError({target:ordinary}),false);assert.equal(ordinary.hidden,false);
 assert.doesNotThrow(()=>handleRelatedPreviewError({target:{hasAttribute:()=>true}}),'An image removed during navigation has no parent to update');
});
