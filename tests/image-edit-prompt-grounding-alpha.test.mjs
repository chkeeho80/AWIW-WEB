import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { createComfyImageEditService } from '../backend/comfy-image-edit-service.mjs';
import { createImageEditPromptAssistService } from '../backend/image-edit-prompt-assist.mjs';
import { compileEditWorkflow } from '../backend/comfy-image-edit-workflow.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

const GIB = 1024 ** 3;
const dataUrl = buffer => 'data:image/png;base64,' + buffer.toString('base64');
const digest = buffer => createHash('sha256').update(buffer).digest('hex');
const png = (width = 80, height = 40, background = '#aaaaaa') => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
const canonicalMask = buffer => sharp(buffer).flatten({ background: '#000000' }).toColourspace('srgb').extractChannel(0).raw().toBuffer();
const selected = (x, y) => x >= 25 && x < 40 && y >= 12 && y < 28;

async function alphaMask({ alpha = 255, hiddenRgb = 255, compressionLevel = 6 } = {}) {
  const data = Buffer.alloc(80 * 40 * 4);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 80; x++) {
    const p = (y * 80 + x) * 4;
    data[p] = data[p + 1] = data[p + 2] = selected(x, y) ? 255 : hiddenRgb;
    data[p + 3] = selected(x, y) ? alpha : 0;
  }
  return sharp(data, { raw: { width: 80, height: 40, channels: 4 } }).png({ compressionLevel }).toBuffer();
}

async function editService(t) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-edit-context-'));
  const service = await createComfyImageEditService({ directory,
    getEnvironment: id => { assert.ok(['one', 'two'].includes(id)); return { id }; },
    check: () => { throw new Error('Reading prompt context must not inspect or call ComfyUI'); },
    request: () => { throw new Error('Reading prompt context must not upload or query ComfyUI'); },
    submit: () => { throw new Error('Reading prompt context must not submit generation'); },
  });
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const source = await service.source('one', { imageDataUrl: dataUrl(await png()) });
  const other = await service.source('one', { imageDataUrl: dataUrl(await png(80, 40, '#555555')) });
  const mask = await alphaMask();
  return { service, directory, source, other, mask,
    body: { sourceId: source.id, maskDataUrl: dataUrl(mask), operation: 'modify', maskExpansion: 0, feather: 0, contextPadding: 32 } };
}

test('reading a raw prompt context is immutable and never persists selection records or invokes ComfyUI', async t => {
  const f = await editService(t), before = (await readdir(f.directory)).sort();
  const first = await f.service.readPromptContext('one', f.body);
  assert.equal(first.source.id, f.source.id); assert.equal(first.mask.sourceId, f.source.id);
  assert.equal(first.mask.id, ''); assert.equal(first.mask.digest, digest(f.mask));
  assert.deepEqual((await readdir(f.directory)).sort(), before, 'inspection creates no PNG mask or artifact');
  const sourceBytes = Buffer.from(first.source.buffer), rawMask = Buffer.from(first.mask.buffer), fullMask = Buffer.from(first.fullMaskBuffer);
  first.source.buffer.fill(0); first.mask.buffer.fill(0); first.fullMaskBuffer.fill(0); first.crop.width = 1;
  const next = await f.service.readPromptContext('one', f.body);
  assert.deepEqual(next.source.buffer, sourceBytes); assert.deepEqual(next.mask.buffer, rawMask); assert.deepEqual(next.fullMaskBuffer, fullMask);
  assert.notEqual(next.crop.width, 1, 'callers cannot mutate future computed regions');
  assert.deepEqual((await readdir(f.directory)).sort(), before);
});

test('cached prompt masks stay environment and source bound, and invalid raw masks cannot create artifacts', async t => {
  const f = await editService(t);
  const preview = await f.service.regionPreview('one', f.body);
  const body = { ...f.body, maskId: preview.mask.id }; delete body.maskDataUrl;
  const context = await f.service.readPromptContext('one', body);
  assert.equal(context.mask.id, preview.mask.id); assert.equal(context.mask.sourceId, f.source.id);
  const before = (await readdir(f.directory)).sort();
  await assert.rejects(f.service.readPromptContext('one', { ...body, sourceId: f.other.id }), { statusCode: 409 });
  await assert.rejects(f.service.readPromptContext('two', body), { statusCode: 404 });
  const target = await f.service.source('two', { sourceId: f.source.id, sourceEnvironmentId: 'one' });
  const afterTransfer = (await readdir(f.directory)).sort();
  await assert.rejects(f.service.readPromptContext('two', { ...body, sourceId: target.id }), { statusCode: 404 }, 'a target source does not authorize an origin mask');
  await assert.rejects(f.service.readPromptContext('one', { ...f.body, maskDataUrl: dataUrl(await png(79, 40, '#ffffff')) }), { statusCode: 400 });
  await assert.rejects(f.service.readPromptContext('one', { ...f.body, maskId: preview.mask.id }), { statusCode: 400 });
  await assert.rejects(f.service.readPromptContext('one', { sourceId: f.source.id, operation: 'modify' }), { statusCode: 400 });
  assert.deepEqual((await readdir(f.directory)).sort(), afterTransfer);
  assert.ok(afterTransfer.length > before.length, 'only the explicit source transfer created a new cached image');
});

async function grounding(t) {
  let mask = await alphaMask(), source = await png();
  // Keep the effective region constant to isolate the raw-selection fingerprint.
  // In real processing a grow operation can cover a small raw-mask difference.
  const fullMask = await png(80, 40, '#ffffff'), calls = [];
  const service = createImageEditPromptAssistService({ getEnvironment: () => {},
    readMemory: () => ({ freeBytes: 16 * GIB, totalBytes: 32 * GIB }),
    runtime: { status: async () => ({ status: 'ready', runtime: { installed: true }, selectedModelIds: ['vision'], models: [
      { id: 'vision', installed: true, bytes: GIB, vision: { installed: true, bytes: GIB } },
    ] }), generate: async body => { calls.push(body); await body.beforeLoad?.({ modelBytes: GIB, signal: body.signal });
      return { replacementPrompt: 'Make the selected vase turquoise, preserving the surrounding wall and table.', scenePrompt: '' }; } },
    readPromptContext: async (env, body) => ({ source: { id: body.sourceId, buffer: source, width: 80, height: 40 }, mask: { buffer: mask },
      fullMaskBuffer: fullMask, crop: { x: 0, y: 0, width: 80, height: 40 }, selectionBounds: { x: 25, y: 12, width: 15, height: 16 },
      controls: { maskExpansion: 3, feather: 1, contextPadding: null } }),
  });
  t.after(() => service.close());
  return { service, calls, mask, source, setMask: value => { mask = value; }, setSource: value => { source = value; },
    request: { sourceId: 'source1', maskDataUrl: dataUrl(mask), engine: 'flux3-reference-edit', operation: 'modify', replacementPrompt: 'Make the vase turquoise.', scenePrompt: '' } };
}

test('image-aware selection fingerprints and overlays use alpha-composited mask pixels, not hidden white RGB', async t => {
  const f = await grounding(t), prepared = await f.service.prepare('one', f.request);
  assert.equal(prepared.context.maskDigest, digest(await canonicalMask(f.mask)));
  const images = f.calls[0].messages[1].content.filter(item => item.type === 'image_url').map(item => Buffer.from(item.image_url.url.split(',')[1], 'base64'));
  assert.equal(images.length, 2);
  const [source, selectedImage] = await Promise.all(images.map(buffer => sharp(buffer).toColourspace('srgb').removeAlpha().raw().toBuffer()));
  assert.equal(source.length, 80 * 40 * 3); assert.equal(selectedImage.length, source.length);
  const outside = (3 * 80 + 3) * 3, inside = (20 * 80 + 32) * 3;
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(source[outside + c] - selectedImage[outside + c]) < 8, 'transparent white RGB must not tint unselected background');
  assert.ok(selectedImage[inside] > source[inside] + 15, 'the selected region is visibly marked in the grounding overlay');
});

test('alpha-only raw selection changes invalidate prepared prompts even if the grown effective region remains identical', async t => {
  const f = await grounding(t), prepared = await f.service.prepare('one', f.request);
  const changed = await alphaMask({ alpha: 100 }); f.setMask(changed);
  await assert.rejects(f.service.resolve('one', { ...f.request, maskDataUrl: dataUrl(changed), preparedId: prepared.preparedId }), { code: 'edit_prompt_stale' });
  assert.equal(f.calls.length, 1, 'rejecting a changed selection does not silently re-infer');
});

test('invisible mask RGB and PNG encoding changes do not invalidate the same canonical selection', async t => {
  const f = await grounding(t), prepared = await f.service.prepare('one', f.request);
  const same = await alphaMask({ hiddenRgb: 0, compressionLevel: 1 }); f.setMask(same);
  const resolved = await f.service.resolve('one', { ...f.request, maskDataUrl: dataUrl(same), preparedId: prepared.preparedId });
  assert.equal(resolved.replacementPrompt, prepared.prepared.replacementPrompt); assert.equal(f.calls.length, 1);
  f.setSource(await png(80, 40, '#888888'));
  await assert.rejects(f.service.resolve('one', { ...f.request, preparedId: prepared.preparedId }), { code: 'edit_prompt_stale' });
});

test('FLUX.3 Remove accepts an explicit prepared removal instruction without requiring a separate full-scene field', () => {
  const inventory = imageEditFixture({ flux3: true, qwen: false });
  const replacementPrompt = 'Remove the selected cup and continue the visible wooden tabletop, keeping its grain and window light.';
  const result = compileEditWorkflow({ ...inventory, engine: 'flux3-reference-edit', operation: 'remove', replacementPrompt, scenePrompt: '',
    sourceFile: 'awiw_edits/source.png', cropFile: 'awiw_edits/crop.png', maskFile: 'awiw_edits/mask.png', crop: { x: 0, y: 0, width: 80, height: 40 },
    seed: 12, filenamePrefix: 'AWIW/Edits/RemoveContext' });
  const encoder = Object.values(result.prompt).find(node => node.class_type === 'CLIPTextEncode');
  assert.equal(encoder.inputs.text, replacementPrompt); assert.equal(result.settings.replacementPrompt, replacementPrompt);
  assert.equal(result.settings.scenePrompt, ''); assert.equal(result.settings.steps, 16);
  assert.equal(result.graph.extra.awiw_composer.settings.replacementPrompt, replacementPrompt);
});
