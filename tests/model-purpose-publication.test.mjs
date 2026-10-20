import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHubFixture } from './fixtures/model-hub.mjs';
import { createModelPurposeCatalog } from '../backend/model-purpose-catalog.mjs';
import { hubBundleSummary, hubBundleDetail } from '../backend/comfy-model-hub-projections.mjs';

test('full Hub catalog and allowlisted summaries share Assets purpose classification',async t=>{
  const f=await createHubFixture(t);
  const full=await f.call();
  assert.deepEqual(full.bundles[0].purposes,['image']);
  const summary=await f.call('',undefined,{environmentId:'fixture',view:'summary'});
  assert.deepEqual(summary.items[0].purposes,['image']);
  const bundle={...full.bundles[0],purposes:['image','video','bad/value',null,'all']};
  assert.deepEqual(hubBundleSummary(bundle).purposes,['image','video']);
  assert.deepEqual(hubBundleDetail(bundle).purposes,['image','video']);
});

test('verified Hub publication carries the same catalog purpose evidence used by model assets',async t=>{
  const f=await createHubFixture(t),review=await f.call('/review',f.request);
  await f.call('/downloads',{reviewId:review.reviewId});await f.until(jobs=>jobs[0]?.status==='complete');
  assert.equal(f.published.length,2);
  const registry=createModelPurposeCatalog({catalog:f.catalog});
  for(const publication of f.published)for(const proof of publication.files){
    assert.deepEqual(proof.purposes,['image']);assert.ok(['model','encoder'].includes(proof.componentId));assert.equal(proof.variantId,'default');
    assert.deepEqual({purposes:proof.purposes,purposeEvidence:proof.purposeEvidence},registry.classify({hashStatus:'ready',hash:proof.sha256}));
    assert.equal(proof.purposeEvidence[0].bundleId,'fixture');
  }
});

test('reusing existing verified Hub files still registers Assets without another transfer',async t=>{
  const f=await createHubFixture(t);
  for(const [relative,data] of f.payloads){const filename=path.join(f.root,'models',relative);await mkdir(path.dirname(filename),{recursive:true});await writeFile(filename,data);}
  const review=await f.call('/review',f.request);
  assert.equal(review.downloadSize,0);assert.ok(review.files.every(file=>file.status==='existing'));
  assert.equal(f.published.length,0,'Reading and reviewing existing files must not register assets.');
  await f.call('/downloads',{reviewId:review.reviewId});await f.until(jobs=>jobs[0]?.status==='complete');
  assert.equal(f.published.length,2,'Skipped transfers still publish both files to the asset owner.');
  assert.equal(f.calls.some(call=>call.url.includes('/resolve/')),false);
  for(const publication of f.published)for(const file of publication.files){
    const expected=review.files.find(item=>item.destination===file.path);
    assert.ok(expected);assert.equal(file.sha256,expected.sha256);assert.equal(file.sizeBytes,expected.sizeBytes);assert.deepEqual(file.purposes,['image']);
  }
});

test('explicit existing-file verification registers manually downloaded files while GET and review do not',async t=>{
  const f=await createHubFixture(t);
  for(const [relative,data] of f.payloads){const filename=path.join(f.root,'models',relative);await mkdir(path.dirname(filename),{recursive:true});await writeFile(filename,data);}
  await f.call();const review=await f.call('/review',f.request);
  assert.equal(review.downloadSize,0);assert.equal(f.published.length,0);
  const checked=await f.call('/inventory/check',f.request);
  assert.equal(checked.bundle.availabilityStatus,'verified');assert.equal(f.published.length,2);
  assert.deepEqual(checked.inventory.warnings,[]);
  for(const publication of f.published)for(const proof of publication.files){assert.deepEqual(proof.purposes,['image']);assert.equal(proof.signature,(await f.service().verifiedHash(proof.path)).signature);}
  await f.call();await f.call('/review',f.request);assert.equal(f.published.length,2,'Subsequent reads and reviews cannot register assets.');
  assert.equal(f.calls.some(call=>call.url.includes('/resolve/')),false);
});

test('existing-file verification never registers filename mismatches or exact files outside configured paths',async t=>{
  const f=await createHubFixture(t),component=f.catalog.bundles[0].components[0],variant=component.variants[0],configured=path.join(f.root,'models/diffusion_models',variant.filename),outside=path.join(f.base,'outside');
  await mkdir(path.dirname(configured),{recursive:true});await writeFile(configured,Buffer.alloc(variant.sizeBytes,9));
  await mkdir(outside);await writeFile(path.join(outside,variant.filename),f.payloads.get(variant.path));
  const checked=await f.call('/inventory/check',{...f.request,files:f.request.files.slice(0,1),folderPath:outside});
  const found=checked.bundle.components[0].variants[0];
  assert.equal(found.status,'outside-paths');assert.ok(found.matches.some(file=>file.match==='sha256'&&!file.configured));assert.ok(found.matches.some(file=>file.match==='mismatch'&&file.configured));
  assert.equal(f.published.length,0);
});

test('one explicit verification registers a shared configured file once across selected components',async t=>{
  const f=await createHubFixture(t),[first,second]=f.catalog.bundles[0].components;
  second.role=first.role;second.variants[0]={...first.variants[0]};
  const variant=first.variants[0],filename=path.join(f.root,'models/diffusion_models',variant.filename);
  await mkdir(path.dirname(filename),{recursive:true});await writeFile(filename,f.payloads.get(variant.path));
  const checked=await f.call('/inventory/check',f.request);
  assert.equal(checked.bundle.availabilityStatus,'verified');assert.equal(f.published.length,1);assert.equal(f.published[0].files[0].path,filename);
});
