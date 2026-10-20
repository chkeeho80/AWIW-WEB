import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGeneration, normalizeCachedGeneration, generationModelReferences } from '../backend/gallery-metadata.mjs';

const node = (class_type, inputs) => ({ class_type, inputs });
const parameters = value => Object.fromEntries(value.parameters.map(fact => [fact.label, fact.value]));
function editGraph() {
  return {
    model: node('UNETLoader', { unet_name: 'Flux3/flux3-image-klein-int8-convrot.safetensors', weight_dtype: 'default' }),
    clip: node('CLIPLoader', { clip_name: 'Flux3/qwen3vl_4b_int8_convrot.safetensors', type: 'flux3', device: 'default' }),
    vae: node('VAELoader', { vae_name: 'Flux3/flux2-vae.safetensors' }),
    caption: node('CLIPTextEncode', { clip: ['clip', 0], text: 'A turquoise teapot labeled "한걸음" beside a red cup on a wooden table by an open window.' }),
    zero: node('ConditioningZeroOut', { conditioning: ['caption', 0] }),
    source: node('LoadImage', { image: 'edits/source.png' }),
    second: node('LoadImage', { image: 'edits/visual-reference.png' }),
    references: node('ReferenceMultiLatent', { positive: ['caption', 0], negative: ['zero', 0], vae: ['vae', 0],
      resolution: 'resize', 'resolution.megapixels': 1, 'images.image0': ['source', 0], 'images.image1': ['second', 0] }),
    sampler: node('KSampler', { model: ['model', 0], positive: ['references', 0], negative: ['references', 1], latent_image: ['references', 2],
      seed: 0, steps: 16, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 }),
    decode: node('VAEDecode', { samples: ['sampler', 0], vae: ['vae', 0] }),
    save: node('SaveImage', { images: ['decode', 0], filename_prefix: 'AWIW/Edits/Flux3' }),
    unused: node('UNETLoader', { unet_name: 'unrelated.safetensors' }),
  };
}

test('FLUX.3 reference edit metadata follows native conditioning ports and preserves exact generation facts', () => {
  const prompt = editGraph(), before = structuredClone(prompt), workflow = { nodes: [], extra: { awiw_composer: { kind: 'image-edit' } } };
  const result = normalizeGeneration({ prompt, workflow });
  assert.equal(result.positive, prompt.caption.inputs.text); assert.equal(result.negative, '');
  assert.deepEqual(parameters(result), { Seed: '0', Steps: '16', CFG: '1', Sampler: 'euler', Scheduler: 'simple', Denoise: '1' });
  assert.deepEqual(result.references.map(({ kind, name }) => ({ kind, name })), [
    { kind: 'diffusion', name: prompt.model.inputs.unet_name },
    { kind: 'text_encoder', name: prompt.clip.inputs.clip_name },
    { kind: 'vae', name: prompt.vae.inputs.vae_name },
  ]);
  assert.deepEqual(generationModelReferences(result).map(ref => ref.name), [prompt.model.inputs.unet_name]);
  assert.equal(result.promptGraph, prompt); assert.equal(result.workflow, workflow); assert.deepEqual(prompt, before);
});

test('ReferenceMultiLatent negative fallback and latent output are resolved according to native port semantics', () => {
  const prompt = editGraph(); delete prompt.references.inputs.negative;
  let result = normalizeGeneration({ prompt });
  assert.equal(result.negative, prompt.caption.inputs.text, 'without negative conditioning the native node returns positive');
  prompt.sampler.inputs.positive = ['references', 2];
  result = normalizeGeneration({ prompt });
  assert.equal(result.positive, '', 'an empty latent must never be presented as a caption');
  assert.equal(result.negative, prompt.caption.inputs.text);
  prompt.sampler.inputs.negative = ['zero', 1];
  assert.equal(normalizeGeneration({ prompt }).negative, '', 'ConditioningZeroOut has no second text output');
});

test('unknown conditioning nodes, forged titles, cycles and unsupported caption computation remain unresolved', () => {
  for (const change of [
    prompt => { prompt.references.class_type = 'UnknownReferences'; prompt.references._meta = { title: 'ReferenceMultiLatent' }; },
    prompt => { prompt.references.inputs.positive = ['references', 0]; },
    prompt => { prompt.caption.class_type = 'ExecutePython'; },
    prompt => { prompt.caption.inputs.text = ['untrusted', 0]; prompt.untrusted = node('TextGenerate', { text: 'Invented widget preview' }); },
  ]) {
    const prompt = editGraph(); change(prompt);
    const result = normalizeGeneration({ prompt });
    assert.equal(result.positive, ''); assert.equal(result.promptGraph, prompt);
    assert.equal(parameters(result).Steps, '16');
  }
});

test('cached FLUX.3 edit records recover only missing facts while preserving curated text and source provenance', () => {
  const prompt = editGraph(), raw = { prompt: JSON.stringify(prompt) }, annotations = { note: 'Keep edited result' };
  const cached = { metadataFormat: 'comfy-api', positive: '', negative: '', parameters: [{ label: 'Seed', value: '99' }],
    references: [], promptGraph: prompt, raw, annotations };
  const before = structuredClone(cached), result = normalizeCachedGeneration(cached);
  assert.equal(result.positive, prompt.caption.inputs.text); assert.equal(parameters(result).Seed, '99'); assert.equal(parameters(result).Steps, '16');
  assert.equal(result.references.length, 3); assert.equal(result.raw, raw); assert.equal(result.promptGraph, prompt); assert.equal(result.annotations, annotations);
  assert.deepEqual(cached, before); assert.equal(normalizeCachedGeneration(result), result);
  const curated = { ...result, positive: 'A user-curated caption.' };
  assert.equal(normalizeCachedGeneration(curated), curated);
});

test('CLIPLoader uses its native clip_name role without reclassifying arbitrary node widgets', () => {
  const prompt = editGraph(); prompt.unused = node('ArbitraryNode', { clip_name: 'decoy.safetensors' });
  prompt.caption.inputs.extra = ['unused', 0];
  const result = normalizeGeneration({ prompt });
  assert.equal(result.references.some(ref => ref.name === 'decoy.safetensors'), false);
  assert.equal(result.references.find(ref => ref.kind === 'text_encoder').name, prompt.clip.inputs.clip_name);
});
