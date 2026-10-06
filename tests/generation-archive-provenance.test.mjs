import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

for (const name of ['provenance', 'model-files']) {
  test(`Generation Archive ${name} behavior`, () => {
    const python = process.env.AWIW_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const result = spawnSync(python, ['-B', fileURLToPath(new URL(`./test-generation-archive-${name}-behavior.py`, import.meta.url))], {
      encoding: 'utf8', windowsHide: true, timeout: 60000,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
  });
}
