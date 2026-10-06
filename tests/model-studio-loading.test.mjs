import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('native Model Studio omits replaced checkpoint components and preserves native loader contracts', t => {
  const python = process.env.AWIW_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const result = spawnSync(python, ['-B', fileURLToPath(new URL('./test_model_studio_loading.py', import.meta.url))], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (result.error?.code === 'ENOENT') return t.skip('Python is required for CPU node fixture checks.');
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stderr, /Ran 16 tests/);
  assert.match(result.stderr, /OK/);
});
