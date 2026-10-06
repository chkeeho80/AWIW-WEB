import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, open, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import { compileEditWorkflow } from '../backend/comfy-image-edit-workflow.mjs';
import { normalizeGeneration, normalizeCachedGeneration, generationModelReferences, readImageMetadata } from '../backend/gallery-metadata.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

function edit(engine, operation = 'modify', referenceFile) {
  return compileEditWorkflow({ ...imageEditFixture({ nativeInpaint: true }), engine, operation,
    sourceFile: 'awiw_edits/source.png', cropFile: 'awiw_edits/crop.png', maskFile: 'awiw_edits/mask.png',
    crop: { x: 0, y: 0, width: 512, height: 512 }, replacementPrompt: 'A blue ceramic vase',
    scenePrompt: 'A quiet room with warm window light', ...(referenceFile ? { referenceFile } : {}),
    seed: 19, steps: 40, filenamePrefix: 'AWIW/Edits/Metadata-check' });
}
const typed = (prompt, name) => Object.values(prompt).find(node => node.class_type === name);
const parameters = metadata => Object.fromEntries(metadata.parameters.map(value => [value.label, value.value]));

async function embeddedEdit(t, compiled) {
  const original = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#999' } }).png().toBuffer();
  const chunks = Object.entries({ prompt: compiled.prompt, workflow: compiled.graph }).map(([name, graph]) => {
    const data = Buffer.from(name + '\0' + JSON.stringify(graph)), chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length, 0); chunk.write('tEXt', 4); data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4); return chunk;
  });
  const bytes = Buffer.concat([original.subarray(0, -12), ...chunks, original.subarray(-12)]);
  const directory = await mkdtemp(join(tmpdir(), 'awiw-edit-metadata-'));
  t.after(async () => { assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const filePath = join(directory, 'Metadata-check_00001_.png'); await writeFile(filePath, bytes);
  const file = await open(filePath);
  try { return await readImageMetadata(file, bytes.length, { filename: 'Metadata-check_00001_.png' }); }
  finally { await file.close(); }
}

for (const engine of ['reference-edit', 'native-inpaint']) test(`Gallery reads real embedded ${engine} edit text and generation facts`, async t => {
  const compiled = edit(engine), encoded = typed(compiled.prompt, 'TextEncodeQwenImage21').inputs;
  encoded.negative_prompt = 'blur, jagged seams';
  // Disconnected metadata decoys must not replace the file's output path.
  compiled.prompt.unused = { class_type: 'ModelPatchLoader', inputs: { name: 'Unused/unrelated.safetensors' } };
  const result = await embeddedEdit(t, compiled);
  assert.equal(result.status, 'available'); assert.equal(result.metadataFormat, 'comfy-api');
  assert.equal(result.positive, encoded.prompt); assert.equal(result.negative, encoded.negative_prompt);
  assert.deepEqual(parameters(result), { Seed: '19', Steps: '40', CFG: '1', Sampler: 'euler',
    Scheduler: engine === 'native-inpaint' ? 'Manual sigmas' : 'simple', ...(engine === 'reference-edit' ? { Denoise: '1' } : {}) });
  assert.deepEqual(result.promptGraph, compiled.prompt); assert.deepEqual(result.workflow, compiled.graph);
  const patches = result.references.filter(reference => reference.kind === 'adapter');
  assert.deepEqual(patches.map(reference => reference.name), engine === 'native-inpaint'
    ? ['Qwen/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors'] : []);
  assert.equal(result.references.some(reference => reference.name.includes('unrelated')), false);
  assert.equal(generationModelReferences(result).some(reference => reference.kind === 'adapter'), false,
    'a support patch must not become another generation base model');
});

test('reference-image insertion metadata retains requested content and the visual-reference instruction', () => {
  const compiled = edit('reference-edit', 'add', 'awiw_edits/target-reference.png');
  const result = normalizeGeneration({ prompt: compiled.prompt, workflow: compiled.graph });
  assert.match(result.positive, /A blue ceramic vase/);
  assert.match(result.positive, /<image2>/); assert.doesNotMatch(result.positive, /<image3>|selection mask/i);
  assert.match(result.positive, /A quiet room with warm window light/);
  assert.equal(result.promptGraph, compiled.prompt); assert.equal(result.workflow, compiled.graph);
});

test('Qwen text resolution follows positive and negative ports without evaluating latent output as text', () => {
  const compiled = edit('native-inpaint'), encoder = typed(compiled.prompt, 'TextEncodeQwenImage21');
  const id = Object.entries(compiled.prompt).find(([, node]) => node === encoder)[0];
  compiled.prompt.text = { class_type: 'PrimitiveString', inputs: { value: 'Repair the selected fingers' } };
  encoder.inputs.prompt = ['text', 0]; encoder.inputs.negative_prompt = 'distorted fingers';
  const sampled = typed(compiled.prompt, 'SamplerCustom');
  const ordinary = normalizeGeneration({ prompt: compiled.prompt });
  assert.equal(ordinary.positive, 'Repair the selected fingers'); assert.equal(ordinary.negative, 'distorted fingers');
  sampled.inputs.positive = [id, 2];
  const latent = normalizeGeneration({ prompt: compiled.prompt });
  assert.equal(latent.positive, ''); assert.equal(latent.negative, 'distorted fingers');
});

test('unsupported or malformed schedules never acquire guessed steps from a node title or unrelated widgets', () => {
  for (const change of [
    node => { node.class_type = 'UnknownSchedule'; node._meta = { title: 'ManualSigmas 40 steps' }; },
    node => { node.inputs.sigmas = '1, 1e-3, 0'; },
    node => { node.inputs.sigmas = '1, NaN, 0'; },
    node => { node.inputs.sigmas = '1, .5, .6, 0'; },
    node => { node.inputs.sigmas = '1, -1, 0'; },
    node => { node.inputs.sigmas = '1, 0; run external code'; },
    node => { node.inputs.sigmas = '0'; },
  ]) {
    const compiled = edit('native-inpaint'); change(typed(compiled.prompt, 'ManualSigmas'));
    const result = normalizeGeneration({ prompt: compiled.prompt });
    assert.equal(parameters(result).Steps, undefined); assert.equal(parameters(result).Scheduler, undefined);
    assert.equal(parameters(result).Sampler, 'euler'); assert.match(result.positive, /A blue ceramic vase/);
  }
  const compiled = edit('native-inpaint'); typed(compiled.prompt, 'KSamplerSelect').class_type = 'UnknownSampler';
  assert.equal(parameters(normalizeGeneration({ prompt: compiled.prompt })).Sampler, undefined);
});

test('literal manual sigma lists resolve bounded primitive inputs but unknown computation stays in the preserved graph', () => {
  const compiled = edit('native-inpaint'), schedule = typed(compiled.prompt, 'ManualSigmas');
  compiled.prompt.sigmaText = { class_type: 'PrimitiveString', inputs: { value: '1, .5, 0' } };
  schedule.inputs.sigmas = ['sigmaText', 0];
  assert.equal(parameters(normalizeGeneration({ prompt: compiled.prompt })).Steps, '2');
  compiled.prompt.sigmaText.class_type = 'ExecutePython';
  const result = normalizeGeneration({ prompt: compiled.prompt });
  assert.equal(parameters(result).Steps, undefined); assert.equal(result.promptGraph, compiled.prompt);
});

test('ModelPatchLoader support-role parsing preserves filenames and excludes patches from generation model lookup', () => {
  const result = normalizeGeneration({ prompt: {
    patch: { class_type: 'ModelPatchLoader', inputs: { name: 'Family/custom-support.safetensors' } },
    other: { class_type: 'ArbitraryNode', inputs: { name: 'Family/unverified.safetensors' } },
  }, resources: [{ folder: 'model_patches', name: 'Known/another-support.safetensors' }] });
  assert.deepEqual(result.references.map(({ kind, name }) => ({ kind, name })), [
    { kind: 'adapter', name: 'Family/custom-support.safetensors' }, { kind: 'adapter', name: 'Known/another-support.safetensors' },
  ]);
  assert.deepEqual(generationModelReferences(result), []);
});

for (const engine of ['reference-edit', 'native-inpaint']) test(`already cached ${engine} graphs recover missing edit facts without reading source files`, () => {
  const compiled = edit(engine), encoder = typed(compiled.prompt, 'TextEncodeQwenImage21');
  encoder.inputs.negative_prompt = 'blur, jagged seams';
  const fresh = normalizeGeneration({ prompt: compiled.prompt, workflow: compiled.graph });
  const cached = { ...fresh, positive: '', negative: '',
    parameters: fresh.parameters.filter(fact => ['Seed', 'CFG'].includes(fact.label)),
    references: fresh.references.filter(ref => ref.kind !== 'adapter'),
    annotations: { favorite: true, note: 'Keep this result' }, method: 'preserved edit provenance' };
  const before = JSON.stringify(cached), result = normalizeCachedGeneration(cached);
  assert.equal(JSON.stringify(cached), before, 'repair does not mutate the cached record');
  assert.equal(result.positive, fresh.positive); assert.equal(result.negative, fresh.negative);
  assert.deepEqual(parameters(result), parameters(fresh)); assert.deepEqual(result.references, fresh.references);
  assert.equal(result.raw, cached.raw); assert.equal(result.promptGraph, cached.promptGraph); assert.equal(result.workflow, cached.workflow);
  assert.equal(result.annotations, cached.annotations); assert.equal(result.method, cached.method);
  assert.equal(normalizeCachedGeneration(result), result, 'fully recovered cached facts remain unchanged');
});

test('cached Qwen repairs preserve nonempty curated text, facts and reference annotations', () => {
  const compiled = edit('native-inpaint'), fresh = normalizeGeneration({ prompt: compiled.prompt, workflow: compiled.graph });
  const seed = { label: 'Seed', value: '999', note: 'User annotation' };
  const emptySampler = { label: 'Sampler', value: '', note: 'Keep this note' };
  const references = fresh.references.filter(ref => ref.kind !== 'adapter').map(ref => ({ ...ref, hash: 'A'.repeat(64), note: 'Matched locally' }));
  const cached = { ...fresh, source: 'Curated generation source', positive: 'My edited description', negative: 'My edited negative',
    parameters: [seed, { label: 'Steps', value: '17' }, { label: 'CFG', value: '3' }, emptySampler,
      { label: 'Custom setting', value: 'Do not remove' }], references, annotations: { reviewed: true } };
  const result = normalizeCachedGeneration(cached);
  assert.equal(result.positive, cached.positive); assert.equal(result.negative, cached.negative); assert.equal(result.source, cached.source);
  assert.equal(result.parameters[0], seed); assert.deepEqual(result.parameters.find(value => value.label === 'Sampler'), { ...emptySampler, value: 'euler' });
  assert.deepEqual(parameters(result), { Seed: '999', Steps: '17', CFG: '3', Sampler: 'euler', 'Custom setting': 'Do not remove', Scheduler: 'Manual sigmas' });
  assert.deepEqual(result.references.slice(0, references.length), references);
  assert.equal(result.references.length, fresh.references.length, 'known names are not duplicated just because the cached match has richer metadata');
  assert.equal(result.references.at(-1).kind, 'adapter'); assert.equal(result.annotations, cached.annotations);
  assert.equal(result.promptGraph, compiled.prompt); assert.equal(result.workflow, compiled.graph);
});

test('Qwen repair can use preserved raw JSON when a cached graph field is absent', () => {
  const compiled = edit('native-inpaint'), raw = { Prompt: JSON.stringify(compiled.prompt), workflow: JSON.stringify(compiled.graph) };
  const cached = { metadataFormat: 'comfy-api', status: 'available', source: 'ComfyUI API graph', positive: '', negative: '',
    parameters: [], references: [], promptGraph: null, workflow: compiled.graph, raw };
  const result = normalizeCachedGeneration(cached);
  assert.match(result.positive, /A blue ceramic vase/); assert.equal(parameters(result).Steps, '40');
  assert.equal(result.promptGraph, cached.promptGraph); assert.equal(result.workflow, cached.workflow); assert.equal(result.raw, raw);
});

test('unknown and ordinary current-format cached graphs stay untouched, including Qwen name decoys', () => {
  for (const graph of [
    { text: { class_type: 'CLIPTextEncode', inputs: { text: 'A standard image' } }, sample: { class_type: 'KSampler', inputs: { positive: ['text', 0], steps: 20 } } },
    { text: { class_type: 'UnknownEncoder', inputs: { text: 'Do not guess' }, _meta: { title: 'TextEncodeQwenImage21' } }, sample: { class_type: 'UnknownSampler', inputs: { positive: ['text', 0], steps: 20 } } },
  ]) {
    const raw = { prompt: JSON.stringify(graph) }, cached = { metadataFormat: 'comfy-api', positive: '', negative: '', parameters: [], references: [], promptGraph: graph, raw };
    assert.equal(normalizeCachedGeneration(cached), cached);
  }
  const compiled = edit('native-inpaint'); typed(compiled.prompt, 'TextEncodeQwenImage21').class_type = 'UnknownEncoder';
  const cached = { ...normalizeGeneration({ prompt: compiled.prompt }), positive: '', parameters: [] };
  assert.equal(normalizeCachedGeneration(cached), cached);
});
