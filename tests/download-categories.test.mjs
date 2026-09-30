import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DOWNLOAD_GROUPS, downloadCategory} from '../src/download-categories.js';
import {FAMILY_ORDER, classifyModelFamily} from '../src/model-families.js';
import {inspectModel} from '../backend/metadata.mjs';

const other = {group:'other', family:'OTHER'};
const checkpointCases = [
  ['SDXL 1.0', 'checkpoints', 'XL'],
  ['Illustrious', 'checkpoints', 'IL'],
  ['Pony V7', 'checkpoints', 'PONY'],
  ['NoobAI', 'checkpoints', 'NAI'],
  ['Anima', 'diffusion', 'ANI'],
  ['Chroma', 'diffusion', 'CHR'],
  ['Ernie', 'diffusion', 'ERN'],
  ['Flux.1 D', 'diffusion', 'F1D'],
  ['Flux.2 Klein 9B-base', 'diffusion', 'F2K'],
  ['Ideogram 4', 'diffusion', 'ID4'],
  ['Krea 2', 'diffusion', 'KR2'],
  ['LTXV2', 'diffusion', 'LTX'],
  ['Qwen Image', 'diffusion', 'QWEN'],
  ['Wan Video 2.2 T2V-A14B', 'diffusion', 'WAN'],
  ['ZImage', 'diffusion', 'ZIB'],
  ['ZImageTurbo', 'diffusion', 'ZIT'],
];

test('provider checkpoints use the same supported checkpoint and diffusion families as Assets', () => {
  for (const [baseModel, group, family] of checkpointCases) {
    assert.deepEqual(downloadCategory({type:'Checkpoint', baseModel}, {type:'Model'}), {group, family}, baseModel);
  }
});

test('LoRA, LoCon, and DoRA retain adapter families including Flux variants unavailable to diffusion', () => {
  const families = [...checkpointCases.map(([base, , family]) => [base, family]),
    ['Flux.1 Krea', 'F1K'], ['Flux.1 Schnell', 'F1S'], ['Flux.2 Dev', 'F2D']];
  for (const type of ['LoRA', 'LoCon', 'DoRA']) for (const [baseModel, family] of families) {
    assert.deepEqual(downloadCategory({type, baseModel}, {type:'Model'}), {group:'loras', family}, `${type}: ${baseModel}`);
    assert.deepEqual(downloadCategory({type:'Checkpoint', baseModel}, {type}), {group:'loras', family}, `file ${type}: ${baseModel}`);
  }
});

test('an explicit Diffusion Model file takes precedence over the provider model type', () => {
  for (const type of ['Checkpoint', 'LoRA', 'LoCon', 'DoRA', 'Diffusion Model']) {
    assert.deepEqual(downloadCategory({type, baseModel:'Anima'}, {type:'Diffusion Model'}), {group:'diffusion', family:'ANI'}, type);
    assert.deepEqual(downloadCategory({type, baseModel:'SDXL 1.0'}, {type:'Diffusion Model'}), other, `${type}: unsupported diffusion family`);
  }
  for (const type of ['Diffusion', 'Diffusion Model', 'diffusion_model']) {
    assert.deepEqual(downloadCategory({type, baseModel:'Krea 2'}, {type:'Model'}), {group:'diffusion', family:'KR2'});
  }
});

test('component and auxiliary files stay in central Other even under a known provider model', () => {
  for (const type of ['VAE', 'Training Data', 'TrainingData', 'Text Encoder', 'Config', 'Negative', 'Other']) {
    for (const modelType of ['Checkpoint', 'LoRA']) {
      assert.deepEqual(downloadCategory({type:modelType, baseModel:'SDXL 1.0'}, {type}), other, `${modelType}: ${type}`);
    }
  }
  for (const type of ['VAE', 'TextualInversion', 'Hypernetwork', 'Controlnet', 'Upscaler', 'Other', '']) {
    assert.deepEqual(downloadCategory({type, baseModel:'SDXL 1.0'}, {type:'Model'}), other, type);
  }
});

test('unknown and unsupported families stay in central Other despite misleading filenames and folders', () => {
  for (const baseModel of ['', 'Unknown', 'SD 1.5', 'SD 2.1', 'Unrecognized Future Model']) {
    for (const type of ['Checkpoint', 'LoRA', 'LoCon', 'DoRA', 'Diffusion Model']) {
      for (const name of ['XL.safetensors', 'SDXL_Illustrious_Anima.safetensors', 'LoRA/PONY/weights.safetensors', 'Diffusion/WAN/weights.safetensors']) {
        assert.deepEqual(downloadCategory({type, baseModel, name, path:name, sourceRoot:'XL'}, {type:'Model', name, path:name}), other, `${type}: ${baseModel}: ${name}`);
      }
    }
  }
  for (const baseModel of ['Flux.1 Krea', 'Flux.1 Schnell', 'Flux.2 Dev']) {
    assert.deepEqual(downloadCategory({type:'Checkpoint', baseModel}, {type:'Model', name:'XL.safetensors'}), other, baseModel);
  }
  assert.deepEqual(downloadCategory(), other);
});

test('classification depends on provider metadata rather than any machine or destination folder', () => {
  for (const root of ['C:\\Users\\sample-a\\Models', 'F:\\portable\\weights', '/srv/models', '/mnt/storage/My Models']) {
    const version = {type:'Checkpoint', baseModel:'Anima', path:`${root}/Checkpoints/XL/pony.safetensors`, sourceRoot:root};
    assert.deepEqual(downloadCategory(version, {type:'Model', name:'pony.safetensors', path:version.path}), {group:'diffusion', family:'ANI'});
  }
});

test('normalized provider types and generic model files preserve routing', () => {
  for (const type of ['LoRA', 'lora', ' LO_RA ', 'lo-ra']) {
    for (const fileType of ['', 'Model', 'Pruned Model', 'pruned_model']) {
      assert.deepEqual(downloadCategory({type, baseModel:'SDXL 1.0'}, {type:fileType}), {group:'loras', family:'XL'});
    }
  }
});

test('download destination folders are recognized by the existing Assets metadata classifier', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-download-categories-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const groups = new Map(DOWNLOAD_GROUPS.map(group => [group.id, group]));
  assert.deepEqual([...groups.keys()], ['checkpoints', 'diffusion', 'loras', 'other']);
  const cases = [...checkpointCases.map(([baseModel]) => ({type:'Checkpoint', baseModel})),
    {type:'LoRA', baseModel:'Flux.1 Krea'}, {type:'Checkpoint', baseModel:'Unknown'}];
  for (const [index, version] of cases.entries()) {
    const expected = downloadCategory(version, {type:'Model'});
    assert.ok(groups.has(expected.group));
    if (expected.group !== 'other') assert.ok(FAMILY_ORDER[expected.group].includes(expected.family));
    const folder = path.join(root, groups.get(expected.group).folder, ...(expected.group === 'other' ? [] : [expected.family]));
    await mkdir(folder, {recursive:true});
    const filePath = path.join(folder, `weight-${index}.safetensors`);
    const header = Buffer.from(JSON.stringify({__metadata__:{base_model:version.baseModel}}));
    const prefix = Buffer.alloc(8); prefix.writeBigUInt64LE(BigInt(header.length));
    await writeFile(filePath, Buffer.concat([prefix, header]));
    const model = await inspectModel(filePath, {relativePath:path.relative(root, filePath), sourceRoot:root});
    const classified = classifyModelFamily({...model, path:filePath, sourceRoot:root});
    const category = classified.family === 'OTHER' ? other : {group:model.group, family:classified.family};
    assert.deepEqual(category, expected, `${version.type}: ${version.baseModel}`);
  }
});
