import test from 'node:test';
import assert from 'node:assert/strict';
import {describeHubVariant,describeHubComponent,describeHubBundle} from '../backend/comfy-model-hub-status.mjs';

const spec={id:'official',repo:'Comfy-Org/fixture',filename:'model.safetensors',sizeBytes:31,sha256:'a'.repeat(64)};
const destinations=[{id:'local',path:'C:\\ComfyUI\\models\\diffusion_models'}];
const file=(patch={})=>({path:'C:\\ComfyUI\\models\\diffusion_models\\model.safetensors',sizeBytes:31,sha256:'',match:'filename',named:true,configured:true,source:'configured',...patch});
const variant=(patch={})=>describeHubVariant({spec,found:[],destinations,...patch});
const component=(variants,patch={})=>({id:'model',required:true,defaultVariantId:'small',variants,...patch});

test('renamed size candidates are pending identity checks and never called missing or verified',()=>{
  const result=variant({found:[file({path:'C:\\models\\renamed.safetensors',named:false,match:'candidate'})]});
  assert.equal(result.status,'candidates');assert.equal(result.candidateCount,1);assert.deepEqual(result.verifiedPaths,[]);assert.deepEqual(result.installedPaths,[]);assert.match(result.localReason,/full SHA256/);
});

test('an unverified named file outside the selected role stays visible but is not an available Comfy file',()=>{
  const result=variant({found:[file({configured:false,source:'manual'})]});
  assert.equal(result.status,'candidates');assert.equal(result.candidateCount,1);assert.equal(result.matches[0].configured,false);assert.deepEqual(result.installedPaths,[file().path]);assert.deepEqual(result.verifiedPaths,[]);
});

test('remote lookup failures cannot turn verified local files into missing files or contaminate their local reason',()=>{
  const result=variant({found:[file({match:'sha256',sha256:spec.sha256})],remote:{remoteStatus:'unavailable',error:'Source access failed'}});
  assert.equal(result.status,'verified');assert.equal(result.remoteStatus,'unavailable');assert.equal(result.remoteReason,'Source access failed');assert.equal(result.localReason,'');assert.equal(result.reason,'');
});

test('failed folder inspection is unknown while successful exhaustive inspection can report not found',()=>{
  assert.equal(variant().status,'missing');assert.equal(variant({issues:['Permission denied']}).status,'unknown');assert.equal(variant({destinations:[]}).status,'unknown');
});

test('exact ownership outside a configured role remains distinct from missing files and suggests checking the loader',()=>{
  const result=variant({found:[file({match:'sha256',sha256:spec.sha256,configured:false})]});
  assert.equal(result.status,'outside-paths');assert.equal(result.candidateCount,0);assert.match(result.reason,/required loader/);assert.deepEqual(result.verifiedPaths,[file().path]);
});

test('found differing files are conflicts, while exact configured matches take precedence without hiding the conflict',()=>{
  const mismatch=file({match:'mismatch',sha256:'b'.repeat(64)});
  assert.equal(variant({found:[mismatch]}).status,'conflict');
  const result=variant({found:[mismatch,file({match:'sha256',sha256:spec.sha256})]});
  assert.equal(result.status,'verified');assert.equal(result.matches.length,2);assert.match(result.reason,/will not be overwritten/);
});

test('compatible verified alternatives provide a local preferred variant without requiring every quantization',()=>{
  const result=describeHubComponent(component([{id:'small',status:'missing'},{id:'large',status:'verified'}]));
  assert.equal(result.availabilityStatus,'verified');assert.equal(result.preferredVariantId,'large');assert.deepEqual(result.availableVariantIds,['large']);
  assert.equal(describeHubComponent(component([{id:'small',status:'verified'},{id:'large',status:'verified'}])).preferredVariantId,'small');
});

test('filename-only and unsupported-preset alternatives do not silently replace the default variant',()=>{
  const pending=describeHubComponent(component([{id:'small',status:'missing'},{id:'large',status:'present'}]));
  assert.equal(pending.availabilityStatus,'present');assert.equal(pending.preferredVariantId,'small');
  const manual=describeHubComponent(component([{id:'small',status:'missing'},{id:'large',status:'verified',presetCompatible:false}]));
  assert.equal(manual.availabilityStatus,'verified');assert.equal(manual.preferredVariantId,'small');assert.deepEqual(manual.availableVariantIds,['large']);
});

test('bundle published-file coverage counts alternatives per required component and ignores optional missing files',()=>{
  const result=describeHubBundle({id:'bundle',components:[component([{id:'small',status:'missing'},{id:'large',status:'verified'}]),component([{id:'small',status:'verified'}],{id:'encoder'}),component([{id:'small',status:'missing'}],{id:'optional',required:false})]});
  assert.equal(result.availabilityStatus,'verified');assert.deepEqual(result.availability,{requiredCount:2,verifiedCount:2,foundCount:2,missingComponentIds:[],uncheckedComponentIds:[]});
});

test('partial bundle coverage names the actual missing components while pending identity does not claim absence',()=>{
  const result=describeHubBundle({id:'bundle',components:[component([{id:'small',status:'verified'}]),component([{id:'small',status:'missing'}],{id:'encoder'})]});
  assert.equal(result.availabilityStatus,'partial');assert.deepEqual(result.availability.missingComponentIds,['encoder']);
  const pending=describeHubBundle({id:'bundle',components:[component([{id:'small',status:'candidates'}])]});
  assert.equal(pending.availabilityStatus,'candidates');assert.deepEqual(pending.availability.missingComponentIds,[]);assert.deepEqual(pending.availability.uncheckedComponentIds,['model']);
});
