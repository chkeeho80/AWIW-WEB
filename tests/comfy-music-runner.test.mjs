import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import fixtureSchemas from './fixtures/comfy-music-schemas.json' with { type: 'json' };
import { aceMusicFixtureSchemas, aceMusicFixtureSettings } from './helpers/comfy-ace-music-fixture.mjs';

for (const engine of [
  { name: 'YuE2', id: 'yue2', schemas: () => structuredClone(fixtureSchemas) },
  { name: 'ACE-Step 1.5', id: 'ace-step-1.5', schemas: aceMusicFixtureSchemas, settings: aceMusicFixtureSettings },
]) test(`${engine.name} executes through the shared owned-job lifecycle and keeps playable output and exact settings across restart`, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-music-runner-'));
  const schemas = engine.schemas();
  const sockets = [], previousWebSocket = globalThis.WebSocket, posted = [], records = {};
  globalThis.WebSocket = class extends EventTarget {
    readyState = 1;
    constructor() { super(); sockets.push(this); }
    close() { this.readyState = 3; }
    emit(type, data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, data }) })); }
  };
  const bytes = Buffer.concat([Buffer.from('fLaC'),Buffer.alloc(2*1024*1024,0x61)]); let outputReads = 0;
  const remote = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    res.setHeader('Content-Type', 'application/json');
    const reply = value => res.end(JSON.stringify(value));
    if (url.pathname === '/system_stats') return reply({ system: { comfyui_version: 'fixture' }, devices: [] });
    if (url.pathname === '/object_info') return reply(schemas);
    if (url.pathname === '/prompt') { posted.push(body); return reply({ prompt_id: 'music-1', number: 1 }); }
    if (url.pathname === '/queue') return reply({ queue_running: [], queue_pending: records['music-1'] ? [] : [[1, 'music-1']] });
    if (url.pathname.startsWith('/history')) { const id = url.pathname.split('/')[2]; return reply(id ? records[id] ? { [id]: records[id] } : {} : records); }
    if (url.pathname === '/view') { outputReads++; assert.equal(url.searchParams.get('filename'), 'song.flac'); res.setHeader('Content-Type', 'audio/flac'); return res.end(bytes); }
    res.statusCode = 404; reply({});
  });
  await listenForFetch(remote);
  let service = await createComfyService({ dataDir: directory });
  t.after(async () => {
    await service.close(); globalThis.WebSocket = previousWebSocket;
    remote.closeAllConnections(); await new Promise(done => remote.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    await rm(directory, { recursive: true, force: true });
  });
  const env = (await service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Music fixture', url: `http://127.0.0.1:${remote.address().port}` } })).data;
  const base = `/api/comfy/environments/${env.id}`;
  const call = (suffix, body) => service.handle({ method: body ? 'POST' : 'GET', path: base + suffix, body });
  const catalog = (await call('/music/catalog')).data;
  assert.equal(catalog.recipes.find(recipe => recipe.id === engine.id).ready, true);
  const settings = { ...(engine.settings?.() ?? catalog.defaults), style: 'Gentle piano pop, warm vocal', lyrics: '[Verse]\nA paper boat goes home\n[Chorus]\nAcross the river glow', maxDuration: 20 };
  const submitted = await call('/music/generate', { settings });
  assert.equal(submitted.status, 202);
  assert.equal(submitted.data.job.origin, 'composer-music');
  assert.equal(submitted.data.recipeId, engine.id);
  assert.equal(posted[0].extra_data.extra_pnginfo.workflow.extra.awiw_composer.recipeId, engine.id);
  assert.ok(posted[0].extra_data.extra_pnginfo.workflow.nodes.length);
  settings.lyrics = 'This later edit is not the generation recipe';
  sockets.at(-1).emit('execution_start', { prompt_id: 'music-1', timestamp: Date.parse('2026-09-28T00:00:00Z') });
  records['music-1'] = { status: { completed: true, status_str: 'success', messages: [
    ['execution_start', { timestamp: Date.parse('2026-09-28T00:00:00Z') }],
    ['execution_success', { timestamp: Date.parse('2026-09-28T00:00:20Z') }],
  ] }, outputs: { '8': { audio: [{ filename: 'song.flac', subfolder: 'AWIW/Music', type: 'output' }] } } };
  const list = (await call('/music/jobs')).data.items;
  assert.equal(list[0].status, 'complete'); assert.equal(list[0].graph, undefined);
  assert.equal(list[0].files.length, 1); assert.equal(list[0].files[0].kind, 'audio');
  assert.match(list[0].settings.lyrics, /paper boat/);
  assert.equal(list[0].recipeId, engine.id);
  const detail = (await call('/music/jobs/music-1')).data;
  assert.ok(detail.graph.nodes.length); assert.ok(detail.progress);
  assert.equal(detail.startedAt, '2026-09-28T00:00:00.000Z');
  await assert.rejects(call('/image/jobs/music-1'), error => error.statusCode === 404);
  await assert.rejects(call('/music/jobs/not-owned'), error => error.statusCode === 404);
  const query = new URLSearchParams({ promptId: 'music-1', index: '0' });
  const outputs = await Promise.all(['GET','HEAD','GET'].map(method=>service.handle({ method, path: base + '/output', query })));
  for(const output of outputs){
    assert.equal(output.file.mime, 'audio/flac');
    assert.deepEqual(await output.file.handle.readFile(), bytes); await output.file.handle.close();
  }
  assert.equal(outputReads,1,'Concurrent first playback, metadata and download requests share one complete upstream transfer');
  assert.deepEqual((await readdir(join(directory,'comfy','results'))).filter(name=>name.startsWith('.output-download-')),[]);
  await service.close(); service = await createComfyService({ dataDir: directory });
  const restored = (await call('/music/jobs/music-1')).data;
  assert.equal(restored.settings.lyrics, detail.settings.lyrics);
  assert.equal(restored.recipeId, engine.id);
  if (engine.id === 'ace-step-1.5') {
    assert.equal(restored.settings.recipeId, engine.id);
    assert.equal(restored.settings.bpm, 120);
    assert.equal(restored.settings.language, 'en');
    assert.ok(Object.values(restored.prompt).some(node => node.class_type === 'TextEncodeAceStepAudio1.5'));
    assert.ok(!Object.values(restored.prompt).some(node => node.class_type === 'YuE2GenerateMusic'));
  }
  assert.deepEqual(restored.files, detail.files);
  const cached = await service.handle({ method: 'GET', path: base + '/output', query });
  assert.deepEqual(await cached.file.handle.readFile(), bytes); await cached.file.handle.close();
  assert.equal(outputReads, 1, 'Recorded audio cache survives restart without new remote reads');
  const saved = JSON.parse(await readFile(join(directory, 'comfy/state.json'), 'utf8'));
  assert.equal(saved.jobs[0].origin, 'composer-music');
});
