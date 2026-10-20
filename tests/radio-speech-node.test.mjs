import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

test('optional Radio node validation, isolated worker lifecycle and CPU audio mixing',t=>{
  const python=process.env.AWIW_TEST_COMFY_PYTHON || (process.platform==='win32'&&existsSync('C:/ComfyUI/venv/Scripts/python.exe')?'C:/ComfyUI/venv/Scripts/python.exe':process.platform==='win32'?'python':'python3');
  const result=spawnSync(python,['-B',path.resolve('tests/radio-speech-node.py')],{cwd:path.resolve('.'),env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'},encoding:'utf8',timeout:90000,maxBuffer:2*1024*1024});
  assert.equal(result.error,undefined,result.error?.message);
  assert.equal(result.status,0,[result.stdout,result.stderr].join('\n'));
  assert.match(result.stderr,/OK/);
  const skipped = /OK \(skipped=(\d+)\)/.exec(result.stderr)?.[1];
  if (skipped) t.diagnostic(`Radio Python contract has ${skipped} internal skips. CPU audio contracts are NOT verified; run npm run test:python:native with an existing Torch/torchaudio test runtime.`);
});
