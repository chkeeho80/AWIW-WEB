import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { adaptH3RelaySource, H3_RELAY_REVISION, installH3RelayAdapter } from '../backend/comfy-h3-relay-install.mjs';

const resourcesRoot = fileURLToPath(new URL('../resources/', import.meta.url));
const sequenceSource = join(resourcesRoot, 'h3-relay-adapter', 'sequence.py');
const localPython = fileURLToPath(new URL('../runtimes/native/ComfyUI/venv/Scripts/python.exe', import.meta.url));
const python = process.env.AWIW_TEST_COMFY_PYTHON || process.env.AWIW_TEST_PYTHON
  || (existsSync(localPython) ? localPython : process.platform === 'win32' ? 'python' : 'python3');

// CPU-only execution: run the actual stdlib-only sequence module, never the
// ComfyUI extension entrypoint or the external sampler/model loaders.
function runPython(t, script, payload, args = []) {
  const result = spawnSync(python, ['-B', '-X', 'utf8', '-c', script, ...args], {
    input: JSON.stringify(payload), encoding: 'utf8', windowsHide: true,
    timeout: 15000, maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (result.error?.code === 'ENOENT') { t.skip('Python is required for the CPU-only Relay adapter contract.'); return null; }
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout);
}

const selectedFiles = Object.freeze({ clip_name: 'text/qwen-h3-selected.safetensors',
  vae_name: 'video/h3-selected.safetensors', audio_vae_name: 'audio/h3-selected.safetensors', clip_device: 'cpu' });
const sequence = ({ accepted = true, configured = true } = {}) => ({
  format: 'h3_steer_sequence_v1', run_name: 'awiw_original_run', global_prompt: 'Fixed film identity.\n한글 소재.',
  width: 512, height: 768,
  model_cache_tag: 'selected-model-lora-attention-identity', generation_fingerprint: 'original-settings-fingerprint',
  h3_context_frames: 18, h3_sampler: 'euler', h3_scheduler: 'simple', h3_spectrum_enabled: false,
  shots: accepted ? [{ id: 'shot_001', seed: '18446744073709551615', prompt: 'Original authored direction.\r\n', length: 243 }] : [],
  segments: accepted ? [{ index: 1, id: 'shot_001', revision: 'accepted-revision',
    enhanced_segment: 'cache://h3_relay/awiw_original_run/raw/segments/clip_0001.accepted-revision.mp4',
    enhanced_segment_sha256: 'original-preview-hash', h3_segment: {
      checkpoint: 'cache://h3_chains/awiw_original_run/checkpoints/clip_0001.accepted-revision.safetensors',
      checkpoint_sha256: 'original-checkpoint-hash', generated_audio: 'cache://h3_chains/awiw_original_run/generated_audio/clip_0001.accepted-revision.wav',
      history_hash: 'original-history-hash', delivered_frames: 243,
    } }] : [],
  total_enhanced_frames: accepted ? 243 : 0,
  ...(configured ? { awiw_model_files: { ...selectedFiles } } : {}),
});

const configureScript = String.raw`
import copy, json, runpy, sys
configure = runpy.run_path(sys.argv[1])["configure_sequence"]
request = json.load(sys.stdin)
original = request["sequence"]
before = copy.deepcopy(original)
try:
    configured = configure(original, **request["options"])
    result = {"configured": copy.deepcopy(configured), "sameObject": configured is original,
              "sameSegments": configured.get("segments") is original.get("segments")}
    if request.get("mutateBranch"):
        configured["segments"][0]["revision"] = "rejected-branch-take"
        configured["segments"][0]["h3_segment"]["checkpoint"] = "branch-only-path"
        configured["shots"][0]["prompt"] = "branch-only-direction"
        configured["awiw_model_files"]["clip_name"] = "branch-only-model"
    result["original"] = original
    result["originalUnchanged"] = original == before
except Exception as error:
    result = {"error": {"type": type(error).__name__, "message": str(error)},
              "original": original, "originalUnchanged": original == before}
print(json.dumps(result, ensure_ascii=True))
`;
const configureOptions = extra => ({ run_name: 'awiw_independent_attempt_2', ...selectedFiles, width: 512, height: 768, ...extra });
function configure(t, input, options = configureOptions(), extra = {}) {
  return runPython(t, configureScript, { sequence: input, options, ...extra }, [sequenceSource]);
}

test('an independent branch deep-copies accepted history and retains its exact old artifact paths and revisions', t => {
  const original = sequence(), result = configure(t, original, configureOptions(), { mutateBranch: true });
  if (!result) return;
  assert.equal(result.sameObject, false); assert.equal(result.sameSegments, false);
  assert.equal(result.originalUnchanged, true); assert.deepEqual(result.original, original);
  assert.deepEqual(result.configured, { ...original, run_name: 'awiw_independent_attempt_2', awiw_model_files: selectedFiles });
  assert.equal(result.configured.segments[0].h3_segment.checkpoint, original.segments[0].h3_segment.checkpoint);
  assert.equal(result.configured.generation_fingerprint, original.generation_fingerprint);
});

test('an empty sequence may select its components, while an accepted unconfigured history cannot invent their identity', t => {
  const empty = sequence({ accepted: false, configured: false });
  const first = configure(t, empty); if (!first) return;
  assert.deepEqual(first.configured.awiw_model_files, selectedFiles);
  assert.deepEqual(first.original, empty); assert.equal(first.originalUnchanged, true);
  const accepted = sequence({ configured: false }), rejection = configure(t, accepted);
  assert.equal(rejection.error.type, 'ValueError'); assert.match(rejection.error.message, /accepted history.*different model components/);
  assert.deepEqual(rejection.original, accepted);
});

for (const [field, replacement] of Object.entries({ clip_name: 'other-text.safetensors', vae_name: 'other-video.safetensors',
  audio_vae_name: 'other-audio.safetensors', clip_device: 'default' })) {
  test(`accepted history rejects a changed ${field} without mutating the predecessor`, t => {
    const original = sequence(), result = configure(t, original, configureOptions({ [field]: replacement }));
    if (!result) return;
    assert.equal(result.error.type, 'ValueError'); assert.match(result.error.message, /accepted history.*different model components/);
    assert.equal(result.originalUnchanged, true); assert.deepEqual(result.original, original);
  });
}

test('accepted history rejects same-run continuation and changed canvas without mutating its predecessor', t => {
  for (const [options, message] of [
    [configureOptions({ run_name: 'awiw_original_run' }), /independent run/],
    [configureOptions({ width: 544 }), /different canvas dimensions/],
    [configureOptions({ height: 800 }), /different canvas dimensions/],
  ]) {
    const original = sequence(), result = configure(t, original, options); if (!result) return;
    assert.equal(result.error.type, 'ValueError'); assert.match(result.error.message, message);
    assert.equal(result.originalUnchanged, true); assert.deepEqual(result.original, original);
  }
  const empty = sequence({ accepted: false });
  const first = configure(t, empty, configureOptions({ run_name: 'awiw_original_run' }));
  assert.equal(first.error, undefined, 'The first shot may keep its newly started sequence run.');
});

test('the required canvas rejects invalid integer dimensions and cannot be omitted', t => {
  for (const dimensions of [{ width: 513 }, { height: null }, { width: 512.5 }, { width: true }, { height: 0 }]) {
    const original = sequence(), result = configure(t, original, configureOptions(dimensions)); if (!result) return;
    assert.equal(result.error.type, 'ValueError'); assert.match(result.error.message, /valid H3 Relay canvas dimensions/);
    assert.equal(result.originalUnchanged, true);
  }
  for (const key of ['width', 'height']) {
    const options = configureOptions(); delete options[key];
    const result = configure(t, sequence(), options); if (!result) return;
    assert.equal(result.error.type, 'TypeError'); assert.match(result.error.message, new RegExp(key));
    assert.equal(result.originalUnchanged, true);
  }
});

test('invalid sequence, unowned run namespace, missing components and unsupported device are rejected before branching', t => {
  const cases = [
    [{ ...sequence(), format: 'another-format' }, configureOptions(), /valid H3 Relay sequence/],
    [sequence(), configureOptions({ run_name: 'somebody_else' }), /AWIW-owned/],
    [sequence(), configureOptions({ run_name: 'awiw_..\/outside' }), /AWIW-owned/],
    [sequence(), configureOptions({ clip_name: '' }), /Select all H3 Relay model components/],
    [sequence(), configureOptions({ clip_device: 'cuda' }), /valid text encoder device/],
  ];
  for (const [original, options, message] of cases) {
    const result = configure(t, original, options); if (!result) return;
    assert.equal(result.error.type, 'ValueError'); assert.match(result.error.message, message);
    assert.equal(result.originalUnchanged, true); assert.deepEqual(result.original, original);
  }
});

// A transport-only loader body with the pinned source spellings. Its nodes are
// inert Python objects; evaluating it proves selection routing without models.
const sourceFixture = String.raw`# SPDX-License-Identifier: GPL-3.0-only
def unrelated_loader(graph):
    h3_clip = graph.node("CLIPLoader", "OtherText")
    h3_clip.set_input("clip_name", "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors")
    h3_clip.set_input("device", "default")

class MiniMaxH3SteerableSegment:
    def build(self, sequence, graph):
        h3_clip = graph.node("CLIPLoader", "H3Text")
        h3_clip.set_input("clip_name", "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors")
        h3_clip.set_input("type", "minimax")
        h3_clip.set_input("device", "default")
        h3_vae = graph.node("VAELoader", "H3VideoVAE")
        h3_vae.set_input("vae_name", "minimax_h3_video_vae_fp16.safetensors")
        h3_audio_vae = graph.node("VAELoader", "H3AudioVAE")
        h3_audio_vae.set_input("vae_name", "minimax_h3_audio_vae_fp32.safetensors")
`;

test('the patch routes all four model selections, preserves unrelated source and is byte-idempotent', t => {
  const adapted = adaptH3RelaySource(sourceFixture);
  assert.equal(adaptH3RelaySource(adapted), adapted);
  assert.equal(adapted.slice(0, adapted.indexOf('class MiniMaxH3SteerableSegment')),
    sourceFixture.slice(0, sourceFixture.indexOf('class MiniMaxH3SteerableSegment')));
  assert.match(adapted, /^# SPDX-License-Identifier: GPL-3.0-only/);
  const result = runPython(t, String.raw`
import json, sys
request = json.load(sys.stdin)
class Node:
    def __init__(self): self.inputs = {}
    def set_input(self, key, value): self.inputs[key] = value
class Graph:
    def __init__(self): self.nodes = {}
    def node(self, kind, name):
        node = Node(); self.nodes[name] = node; return node
namespace = {}
exec(request["source"], namespace)
def build(sequence):
    graph = Graph(); namespace["MiniMaxH3SteerableSegment"]().build(sequence, graph)
    return {name: node.inputs for name, node in graph.nodes.items()}
print(json.dumps({"selected": build({"awiw_model_files": request["selected"]}), "defaults": build({})}))
`, { source: adapted, selected: selectedFiles });
  if (!result) return;
  assert.deepEqual(result.selected, { H3Text: { clip_name: selectedFiles.clip_name, type: 'minimax', device: 'cpu' },
    H3VideoVAE: { vae_name: selectedFiles.vae_name }, H3AudioVAE: { vae_name: selectedFiles.audio_vae_name } });
  assert.deepEqual(result.defaults, { H3Text: { clip_name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', type: 'minimax', device: 'default' },
    H3VideoVAE: { vae_name: 'minimax_h3_video_vae_fp16.safetensors' }, H3AudioVAE: { vae_name: 'minimax_h3_audio_vae_fp32.safetensors' } });
});

test('absent, moved or duplicate generator loader contracts are refused instead of partially adapting them', () => {
  assert.throws(() => adaptH3RelaySource(sourceFixture.replace('class MiniMaxH3SteerableSegment:', 'class AnotherGenerator:')), /generator was not found/);
  assert.throws(() => adaptH3RelaySource(sourceFixture.replace('h3_vae.set_input("vae_name", "minimax_h3_video_vae_fp16.safetensors")',
    'h3_vae.set_input("vae_name", "unknown-video.safetensors")')), /source differs/);
  const duplicated = sourceFixture + '\n        h3_vae.set_input("vae_name", "minimax_h3_video_vae_fp16.safetensors")\n';
  assert.throws(() => adaptH3RelaySource(duplicated), /source differs/);
});

test('a mixed patched and original loader is source drift rather than an idempotent installation', () => {
  const mixed = adaptH3RelaySource(sourceFixture) + '\n        h3_vae.set_input("vae_name", "minimax_h3_video_vae_fp16.safetensors")\n';
  assert.throws(() => adaptH3RelaySource(mixed), /duplicate or mixed loader contracts/);
});

async function installationFixture(t, { head = H3_RELAY_REVISION, source = sourceFixture } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-relay-adapter-test-')));
  t.after(async () => {
    const temp = await realpath(tmpdir());
    assert.ok(resolve(base).startsWith(resolve(temp) + sep));
    await rm(base, { recursive: true, force: true });
  });
  const root = join(base, 'ComfyUI'), relay = join(root, 'custom_nodes', 'h3-relay');
  const sourcePath = join(relay, 'h3_relay', 'vendor', 'context_loop', 'chain_nodes.py');
  await mkdir(dirname(sourcePath), { recursive: true }); await mkdir(join(relay, '.git'));
  await writeFile(join(relay, '.git', 'HEAD'), head + '\n'); await writeFile(sourcePath, source);
  return { root, relay, sourcePath, adapter: join(root, 'custom_nodes', 'AWIWH3RelayAdapter') };
}

test('a pinned detached installation patches once, preserves the revision and copies the actual adapter byte-for-byte', async t => {
  const f = await installationFixture(t);
  const first = await installH3RelayAdapter({ root: f.root, resourcesRoot });
  assert.deepEqual(first, { revision: H3_RELAY_REVISION, patched: true, adapter: f.adapter });
  const patched = await readFile(f.sourcePath, 'utf8'); assert.equal(patched, adaptH3RelaySource(sourceFixture));
  assert.equal(await readFile(join(f.relay, '.git', 'HEAD'), 'utf8'), H3_RELAY_REVISION + '\n');
  for (const name of ['__init__.py', 'sequence.py'])
    assert.deepEqual(await readFile(join(f.adapter, name)), await readFile(join(resourcesRoot, 'h3-relay-adapter', name)));
  const oldTime = new Date('2000-01-01T00:00:00.000Z'); await utimes(f.sourcePath, oldTime, oldTime);
  const second = await installH3RelayAdapter({ root: f.root, resourcesRoot });
  assert.equal(second.patched, false); assert.equal(await readFile(f.sourcePath, 'utf8'), patched);
  assert.equal((await stat(f.sourcePath)).mtimeMs, oldTime.getTime(), 'An idempotent install must not rewrite the external source.');
});

test('an unpinned revision or unresolved branch HEAD cannot modify the source or publish an adapter', async t => {
  assert.equal(H3_RELAY_REVISION, '924dfa94c280278abcd4bd62ebaae96fe4b10c7a');
  for (const head of ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'ref: refs/heads/main']) {
    const f = await installationFixture(t, { head });
    await assert.rejects(installH3RelayAdapter({ root: f.root, resourcesRoot }), /pinned H3 Relay revision/);
    assert.equal(await readFile(f.sourcePath, 'utf8'), sourceFixture); assert.equal(existsSync(f.adapter), false);
  }
});

test('even a pinned HEAD cannot publish an adapter when the generator source contract has drifted', async t => {
  const source = sourceFixture.replace('h3_vae.set_input("vae_name", "minimax_h3_video_vae_fp16.safetensors")',
    'h3_vae.set_input("vae_name", "unexpected-video.safetensors")');
  const f = await installationFixture(t, { source });
  await assert.rejects(installH3RelayAdapter({ root: f.root, resourcesRoot }), /source differs/);
  assert.equal(await readFile(f.sourcePath, 'utf8'), source); assert.equal(existsSync(f.adapter), false);
});
