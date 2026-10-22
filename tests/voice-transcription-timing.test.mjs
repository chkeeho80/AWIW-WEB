import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceTranscriptionTiming } from '../backend/voice-transcription-timing.mjs';
import { nativeVoiceRun } from '../mcp/native-composer-projections.mjs';
import { spawnSync } from 'node:child_process';

for (const [modelId, reason] of [['qwen3-asr-0.6b', 'forced-aligner-not-configured'], ['whisper-large-v3-turbo', 'timestamp-output-not-enabled']]) {
  test(`${modelId}: a transcript and full duration never become measured speech boundaries`, () => {
    const timing = voiceTranscriptionTiming(modelId);
    const result = nativeVoiceRun({ kind: 'stt', result: { text: '하나. 둘. 셋.', duration: 9, modelId, timing: { ...timing, segments: [{ start: 0, end: 3, text: '하나.' }], privatePath: 'PRIVATE' } } });
    assert.equal(result.result.duration, 9);
    assert.equal(result.result.text, '하나. 둘. 셋.');
    assert.deepEqual(result.result.timing, { status: 'unavailable', unit: 'seconds', scope: 'whole-input-duration-only', durationBasis: 'decoded-samples/sample-rate', segmentTimestamps: false, wordTimestamps: false, accuracy: 'not-measured', reason });
    assert.equal(result.result.timing.segments, undefined);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
    assert.equal(nativeVoiceRun({ kind: 'stt', result: { text: 'legacy', duration: 9, modelId } }).result.timing, undefined, 'historical results are not rewritten into a new measurement');
    assert.equal(nativeVoiceRun({ kind: 'tts', result: { duration: 9, modelId, timing } }).result.timing, undefined);
  });
}

test('unknown runtimes and forged measured timing do not acquire timestamp support', () => {
  assert.equal(voiceTranscriptionTiming('unknown').reason, 'runtime-timing-not-verified');
  const projected = nativeVoiceRun({ kind: 'stt', result: { text: 'x', modelId: 'qwen3-asr-0.6b', timing: { status: 'measured', words: [{ start: 0, end: 1 }] } } });
  assert.equal(projected.result.timing, undefined);
});

test('the CPU-only worker timing boundary matches the service without importing inference packages', () => {
  const code = `import ast,json,pathlib
tree=ast.parse(pathlib.Path('resources/awiw-voice-runtime/worker.py').read_text(encoding='utf-8'))
target=next(node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name=='transcription_timing')
space={'ASR_ID':'qwen3-asr-0.6b'}
exec(compile(ast.Module(body=[target],type_ignores=[]),'worker-timing','exec'),space)
print(json.dumps([space['transcription_timing'](model) for model in ['qwen3-asr-0.6b','whisper-large-v3-turbo']]))`;
  const python = process.env.AWIW_TEST_COMFY_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const run = spawnSync(python, ['-B', '-c', code], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), ['qwen3-asr-0.6b', 'whisper-large-v3-turbo'].map(voiceTranscriptionTiming));
});
