import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, appendFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { inspectLtxAudioModels } from '../backend/comfy-video-audio-models.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-audio-headers-'));
  t.after(async () => { assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  const write = async (name, header) => {
    const path = join(directory, name), data = Buffer.from(JSON.stringify(header)), prefix = Buffer.alloc(8); prefix.writeBigUInt64LE(BigInt(data.length));
    await writeFile(path, Buffer.concat([prefix, data])); return path;
  };
  return { directory, write };
}

test('LTX audio preflight verifies prefixed joint model and standalone audio VAE headers without tensor payloads', async t => {
  const f = await fixture(t), primaryPath = await f.write('model.safetensors', { 'model.diffusion_model.audio_adaln_single.linear.weight': { dtype: 'BF16', shape: [1], data_offsets: [0, 2] } });
  const audioVaePath = await f.write('audio.safetensors', { 'vocoder.vocoder.resblocks.0.convs1.0.weight': { dtype: 'BF16', shape: [1], data_offsets: [0, 2] } });
  assert.deepEqual(await inspectLtxAudioModels({ primaryPath, audioVaePath }), { model: 'verified', vae: 'verified' });
  await appendFile(primaryPath, 'arbitrary tensor body is never loaded');
  assert.deepEqual(await inspectLtxAudioModels({ primaryPath, audioVaePath }), { model: 'verified', vae: 'verified' });
});

test('local video-only weights and a video VAE fail audio preflight and cached capabilities track file replacement', async t => {
  const f = await fixture(t), primaryPath = await f.write('model.safetensors', { 'audio_adaln_single.linear.weight': {} });
  assert.equal((await inspectLtxAudioModels({ primaryPath })).model, 'verified');
  await f.write('model.safetensors', { 'video_only.weight': {} });
  await assert.rejects(inspectLtxAudioModels({ primaryPath }), /no LTX audio branch/);
  const audioVaePath = await f.write('video-vae.safetensors', { 'decoder.conv_out.weight': {} });
  await assert.rejects(inspectLtxAudioModels({ audioVaePath }), /not an LTX audio VAE/);
});

test('unresolved remote or unsupported model files remain explicitly unknown', async t => {
  const f = await fixture(t);
  assert.deepEqual(await inspectLtxAudioModels({}), { model: 'unknown', vae: 'unknown' });
  assert.deepEqual(await inspectLtxAudioModels({ primaryPath: join(f.directory, 'missing.safetensors'), audioVaePath: join(f.directory, 'model.bin') }), { model: 'unknown', vae: 'unknown' });
});

test('malformed and unbounded safetensors headers are rejected without reading an asserted huge body', async t => {
  const f = await fixture(t), primaryPath = join(f.directory, 'bad.safetensors');
  const enormous = Buffer.alloc(8); enormous.writeBigUInt64LE(2n ** 63n); await writeFile(primaryPath, enormous);
  await assert.rejects(inspectLtxAudioModels({ primaryPath }), /validated safely/);
  await writeFile(primaryPath, 'short'); await assert.rejects(inspectLtxAudioModels({ primaryPath }), /invalid safetensors header/);
  await f.write('bad.safetensors', []); await assert.rejects(inspectLtxAudioModels({ primaryPath }), /invalid safetensors header/);
});
