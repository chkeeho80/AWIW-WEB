import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {resolveHubModelPaths,parseHubModelYaml} from '../backend/comfy-model-hub-paths.mjs';
import {createHubFixture} from './fixtures/model-hub.mjs';

test('native patch and preview roles use declared folders and typed extra paths',async t=>{
  const f=await createHubFixture(t);
  const declaration=role=>`folder_names_and_paths["${role}"] = ([os.path.join(models_dir, "${role}")], supported_pt_extensions)\n`;
  await writeFile(path.join(f.root,'folder_paths.py'),declaration('model_patches')+declaration('vae_approx'));
  await writeFile(path.join(f.root,'extra_model_paths.yaml'),'extra:\n  model_patches: additional/patches\n  vae_approx: additional/previews\n');
  const result=await resolveHubModelPaths(f.context);
  assert.deepEqual(result.folders.model_patches.map(item=>item.path),[path.join(f.root,'models/model_patches'),path.join(f.root,'additional/patches')]);
  assert.deepEqual(result.folders.vae_approx.map(item=>item.path),[path.join(f.root,'models/vae_approx'),path.join(f.root,'additional/previews')]);
});

test('model paths use declared categories and canonical destination while retaining old aliases',async t=>{
  const f=await createHubFixture(t),result=await resolveHubModelPaths(f.context);assert.deepEqual(result.folders.diffusion_models.map(d=>d.path),[path.join(f.root,'models/diffusion_models'),path.join(f.root,'models/unet')]);assert.deepEqual(result.folders.checkpoints,[]);
});
test('models-directory replaces the original root while automatic and selected YAML add typed destinations',async t=>{
  const f=await createHubFixture(t),replacement=path.join(f.base,'replacement'),extra=path.join(f.base,'extra');await mkdir(replacement);await mkdir(extra);f.context.launchConfig.modelsDirectory=replacement;
  await writeFile(path.join(f.root,'extra_model_paths.yaml'),`automatic:\n  base_path: ${JSON.stringify(extra.replaceAll('\\','/'))}\n  clip: encoders\n  diffusion_models: |\n    first\n    second\n`);
  const yaml=path.join(f.base,'another.yaml');await writeFile(yaml,'custom:\n  base_path: extra\n  is_default: true\n  vae: vae\n');f.context.launchConfig.extraModelPathsConfigs=[yaml];
  const result=await resolveHubModelPaths(f.context);assert.ok(result.folders.diffusion_models.every(d=>!d.path.startsWith(path.join(f.root,'models'))));assert.equal(result.folders.vae[0].path,path.join(extra,'vae'));assert.ok(result.folders.text_encoders.some(d=>d.path===path.join(extra,'encoders')));
});
test('base-directory is respected and a models-directory override remains authoritative',async t=>{
  const f=await createHubFixture(t);f.context.launchConfig.advancedArguments='--base-directory "'+f.base+'"';let result=await resolveHubModelPaths(f.context);assert.equal(result.folders.vae[0].path,path.join(f.base,'models/vae'));f.context.launchConfig.modelsDirectory=path.join(f.base,'alternate');result=await resolveHubModelPaths(f.context);assert.equal(result.folders.vae[0].path,path.join(f.base,'alternate/vae'));
});
test('unparsed YAML, unresolved variables and Python expressions fail visibly instead of guessing a folder',async t=>{
  const f=await createHubFixture(t),yaml=path.join(f.root,'extra_model_paths.yaml');
  for(const source of ['config:\n  vae: [a, b]\n','config:\n  base_path: $AWIW_MISSING_HUB_TEST_VARIABLE\n  vae: a\n','config:\n  vae: a\n  vae: b\n']){await writeFile(yaml,source);await assert.rejects(resolveHubModelPaths(f.context));}
  assert.throws(()=>parseHubModelYaml('invalid inline: {}'));
});
test('extra YAML changes are part of review identity even when the environment settings object stays the same',async t=>{
  const f=await createHubFixture(t),file=path.join(f.root,'extra_model_paths.yaml');await writeFile(file,'extra:\n  vae: ./first\n');const before=await resolveHubModelPaths(f.context);await writeFile(file,'extra:\n  vae: ./second\n');const after=await resolveHubModelPaths(f.context);assert.notEqual(before.fingerprint,after.fingerprint);
});
