import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';

test('Comfy router exposes console record reads without running commands and forwards read cancellation', async t => {
  const dataDir = await realpath(await mkdtemp(join(tmpdir(), 'awiw-console-routing-')));
  const dir = join(dataDir, 'comfy'), root = join(dataDir, 'ComfyUI');
  await mkdir(dir); await mkdir(root);
  await writeFile(join(root, 'main.py'), 'raise RuntimeError("never execute")');
  const environment = { id: 'fixture', clientId: 'client', name: 'Console routing',
    root, url: 'http://127.0.0.1:8188/', token: 'fixture-current-secret' };
  await writeFile(join(dir, 'state.json'), JSON.stringify({ environments: [environment], workflows: [], jobs: [] }));
  await writeFile(join(dir, 'terminal.json'), JSON.stringify({ sessions: [{
    id: 'ended-session', environmentId: environment.id, title: 'Retained session', status: 'ended',
    output: 'Known token=fixture-current-secret\nReady 😀\n',
    history: ['echo token=fixture-current-secret'],
    createdAt: '2026-10-02T00:00:00Z', endedAt: '2026-10-02T00:00:01Z', root,
  }], savedCommands: [] }));
  const service = await createComfyService({ dataDir, resourceMonitor: { snapshot: async () => ({}), close: async () => {} } });
  t.after(async () => {
    await service.close();
    const child = relative(await realpath(tmpdir()), await realpath(dataDir));
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(dataDir, { recursive: true, force: true });
  });
  const before = await readFile(join(dir, 'terminal.json'), 'utf8');
  const path = `/api/comfy/environments/${environment.id}/terminal/mcp`;
  const call = (suffix, options = {}) => service.handle({ method: 'GET', path: path + suffix,
    body: {}, query: new URLSearchParams(), ...options });
  const list = (await call('/sessions')).data;
  assert.equal(list.environmentId, environment.id);
  assert.doesNotMatch(JSON.stringify(list), /fixture-current-secret|"(?:root|python|cwd|pid|output|command|history)"\s*:/);
  const output = (await call('/sessions/ended-session/output')).data;
  assert.equal(output.environmentId, environment.id);
  assert.equal(JSON.stringify(output).includes('fixture-current-secret'), false);
  assert.ok(JSON.stringify(output).includes('Ready 😀'));
  const status = code => error => error.statusCode === code;
  await assert.rejects(call('/sessions', { query: new URLSearchParams({ command: 'echo forbidden' }) }), status(400));
  await assert.rejects(call('/sessions', { method: 'POST', body: { action: 'create' } }), status(405));
  const cancellation = new AbortController(); cancellation.abort();
  await assert.rejects(call('/sessions', { signal: cancellation.signal }), status(499));
  assert.equal(await readFile(join(dir, 'terminal.json'), 'utf8'), before);
  const browser = (await service.handle({ method: 'GET', path: `/api/comfy/environments/${environment.id}/terminal`,
    body: {}, query: new URLSearchParams() })).data;
  assert.equal(browser.session.output.includes('fixture-current-secret'), true, 'The existing local UI retains its original output.');
  assert.equal(browser.session.status, 'ended');
  assert.equal(browser.sessions.length, 1);
});
