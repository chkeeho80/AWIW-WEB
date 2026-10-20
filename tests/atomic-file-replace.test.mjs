import test from 'node:test';
import assert from 'node:assert/strict';
import { replaceAtomicFile } from '../backend/atomic-file-replace.mjs';

test('temporary sharing locks retry only the same rename after the existing bounded delays', async () => {
  const codes = ['EPERM', 'EACCES', 'EBUSY'], calls = [], waits = [], trace = [];
  await replaceAtomicFile('staged.json', 'saved.json', {
    beforeAttempt: () => trace.push('guard'),
    async rename(...paths) {
      calls.push(paths); trace.push('rename');
      if (calls.length <= codes.length) throw Object.assign(new Error('Locked'), { code: codes[calls.length - 1] });
    },
    wait: async ms => { waits.push(ms); trace.push('wait'); },
  });
  assert.deepEqual(calls, Array.from({ length: 4 }, () => ['staged.json', 'saved.json']));
  assert.deepEqual(waits, [10, 20, 40]);
  assert.deepEqual(trace, ['guard', 'rename', 'wait', 'guard', 'rename', 'wait', 'guard', 'rename', 'wait', 'guard', 'rename']);
});

test('exhausted sharing locks stop after six attempts and return the actual final error unchanged', async () => {
  const errors = Array.from({ length: 6 }, (_, index) => Object.assign(new Error('Locked attempt ' + index), { code: 'EPERM' }));
  const calls = [], waits = []; let guards = 0;
  await assert.rejects(replaceAtomicFile('staged.json', 'saved.json', {
    beforeAttempt: () => { guards++; },
    async rename(...paths) { calls.push(paths); throw errors[calls.length - 1]; },
    wait: async ms => { waits.push(ms); },
  }), error => error === errors.at(-1));
  assert.equal(guards, 6);
  assert.deepEqual(calls, Array.from({ length: 6 }, () => ['staged.json', 'saved.json']));
  assert.deepEqual(waits, [10, 20, 40, 80, 160]);
});

test('non-lock errors propagate immediately without waiting or another rename', async () => {
  for (const code of ['ENOSPC', 'ENOENT', 'EXDEV', undefined]) {
    const error = Object.assign(new Error('Replacement refused'), { code });
    let attempts = 0, guards = 0, waits = 0;
    await assert.rejects(replaceAtomicFile('staged.json', 'saved.json', {
      beforeAttempt: () => { guards++; },
      async rename() { attempts++; throw error; },
      wait: async () => { waits++; },
    }), cause => cause === error);
    assert.equal(attempts, 1); assert.equal(guards, 1); assert.equal(waits, 0);
  }
});

test('an ownership guard error cannot be retried even when its code resembles a sharing lock', async () => {
  const error = Object.assign(new Error('Target ownership changed'), { code: 'EPERM' });
  let attempts = 0, waits = 0;
  await assert.rejects(replaceAtomicFile('staged.json', 'saved.json', {
    beforeAttempt: () => { throw error; },
    async rename() { attempts++; }, wait: async () => { waits++; },
  }), cause => cause === error);
  assert.equal(attempts, 0); assert.equal(waits, 0);
});

test('ownership is checked again after a wait and can refuse the next rename', async () => {
  const stale = Object.assign(new Error('Target changed while locked'), { code: 'EBUSY' });
  let attempts = 0, guards = 0; const waits = [];
  await assert.rejects(replaceAtomicFile('staged.json', 'saved.json', {
    beforeAttempt: () => { if (++guards === 2) throw stale; },
    async rename() { attempts++; throw Object.assign(new Error('Temporary lock'), { code: 'EACCES' }); },
    wait: async ms => { waits.push(ms); },
  }), cause => cause === stale);
  assert.equal(guards, 2); assert.equal(attempts, 1); assert.deepEqual(waits, [10]);
});
