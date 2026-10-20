import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderGalleryPostprocessing } from '../src/gallery-postprocessing.js';
import { setLocale } from '../src/i18n.js';

const sourceId='image_85e09318-25d8-4e3d-b576-9253a7f3a9ab';
const originalId='image_b5e09318-25d8-4e3d-b576-9253a7f3a9ab';
const savedId='image_35e09318-25d8-4e3d-b576-9253a7f3a9ab';
function documentFor(html){return new JSDOM(html).window.document;}

test('finishing details show dimensions, original source and chosen LUT independently of generation metadata',()=>{
  setLocale('en');const original={positive:'Unchanged generation text',parameters:[{label:'Seed',value:12}]};
  const detail={id:savedId,mediaType:'image',width:960,height:640,metadata:original,originalMetadata:original,postprocessing:{operation:'basic-image-edit',engine:'Filerobot',sourceAssetId:sourceId,originalAssetId:originalId,lut:{name:'Evening.cube',title:'Warm evening',strength:.65}}};
  const before=structuredClone(detail),html=renderGalleryPostprocessing(detail),doc=documentFor(html);
  assert.equal(doc.querySelector('summary').textContent,'Editing & finishing');assert.equal(doc.querySelector('[data-g-expansion]').dataset.gExpansion,'postprocessing');assert.match(doc.body.textContent,/960 × 640/);assert.match(doc.body.textContent,/Warm evening/);assert.match(doc.body.textContent,/65%/);assert.match(doc.body.textContent,/Filerobot/);
  assert.deepEqual([...doc.querySelectorAll('a')].map(node=>node.getAttribute('href')),[`#assets/images?asset=${sourceId}`,`#assets/images?asset=${originalId}`]);
  assert.doesNotMatch(html,/Original generation data|Unchanged generation text|Seed/);assert.deepEqual(detail,before);
});

test('HDR details describe the saved original and explicitly identify the SDR editing preview',()=>{
  setLocale('en');const detail={id:savedId,mediaType:'image',width:1280,height:720,format:'avif',postprocessing:{type:'hdr',colorSpace:'HLG / BT.2020',bitDepth:10,format:'avif',targetNits:650,sourceAssetId:sourceId}};
  const html=renderGalleryPostprocessing(detail),doc=documentFor(html);assert.match(doc.body.textContent,/HLG \/ BT\.2020/);assert.match(doc.body.textContent,/10-bit/);assert.match(doc.body.textContent,/AVIF/);assert.match(doc.body.textContent,/650 nits/);assert.match(doc.body.textContent,/Thumbnails and further editing use an SDR preview/);assert.match(doc.body.textContent,/saved original retains HDR/);
  setLocale('ko');const korean=documentFor(renderGalleryPostprocessing(detail));assert.equal(korean.querySelector('summary').textContent,'편집·후보정');assert.match(korean.body.textContent,/10비트/);assert.match(korean.body.textContent,/650니트/);assert.doesNotMatch(korean.body.textContent,/galleryPostprocessing\./);setLocale('en');
});

test('postprocessing text is escaped and arbitrary source URLs cannot become links',()=>{
  setLocale('en');const html=renderGalleryPostprocessing({id:savedId,width:10,height:20,postprocessing:{engine:'<img src=x onerror=alert(1)>',sourceAssetId:'javascript:alert(1)',lut:{name:'<script>alert(1)</script>',strength:1}}});
  const doc=documentFor(html);assert.equal(doc.querySelectorAll('img,script,a').length,0);assert.match(doc.body.textContent,/<img src=x onerror=alert\(1\)>/);assert.match(doc.body.textContent,/<script>alert\(1\)<\/script>/);assert.match(doc.body.textContent,/100%/);
});

test('ordinary generation records, audio and video never acquire an editing section or guessed finishing facts',()=>{
  assert.equal(renderGalleryPostprocessing({id:savedId,width:1280,height:720,metadata:{positive:'A prompt'}}),'');
  assert.equal(renderGalleryPostprocessing({id:savedId,mediaType:'video',postprocessing:{engine:'Filerobot'}}),'');
  assert.equal(renderGalleryPostprocessing({id:savedId,mediaType:'audio',postprocessing:{engine:'Filerobot'}}),'');
  const html=renderGalleryPostprocessing({id:savedId,postprocessing:{type:'hdr',colorSpace:'HDR',bitDepth:2,targetNits:Infinity,lut:{name:'Selected.cube',strength:-1}}});
  assert.doesNotMatch(html,/2-bit|Infinity|LUT strength|Target brightness/);
});
