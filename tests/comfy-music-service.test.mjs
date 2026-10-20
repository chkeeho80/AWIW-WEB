import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createComfyMusicService } from '../backend/comfy-music-service.mjs';
import { musicFixtureSchemas, musicFixtureSettings } from './helpers/comfy-music-fixture.mjs';
import { aceRepaintFixtureSchemas, aceRepaintFixtureSettings, aceRepaintFixtureSource } from './helpers/comfy-ace-repaint-fixture.mjs';

function fixture(t, options = {}) {
  const schemas = options.schemas ?? musicFixtureSchemas();
  const environment = { id: 'studio', url: 'http://127.0.0.1:8188' };
  const connection = options.connection ?? { connection: 'connected' };
  const posted = [], requests = [], jobReads = [];
  const service = createComfyMusicService({
    getEnvironment(id) { if (id !== environment.id) throw Object.assign(new Error('Unknown environment'), { statusCode: 404 }); return environment; },
    check: async () => connection,
    request: async (env, path) => { requests.push(path); await options.beforeCatalog?.(); return structuredClone(schemas); },
    submit: async (env, body) => { posted.push(structuredClone(body)); return { promptId: 'song-1', job: { promptId: 'song-1', status: 'queued' } }; },
    listJobs: async id => { jobReads.push(['list', id]); return { items: [{ promptId: 'song-1', origin: 'music', settings: musicFixtureSettings() }] }; },
    getJob: async (id, promptId) => { jobReads.push(['get', id, promptId]); return { promptId, origin: 'music', settings: musicFixtureSettings() }; },
    sources: options.sources,
  });
  t.after(() => service.close());
  const call = (action, method = 'GET', body) => service.handle({ path: `/api/comfy/environments/studio/music/${action}`, method, body });
  return { service, schemas, connection, posted, requests, jobReads, call };
}

async function temporaryOutput(t) {
  const root = await mkdtemp(join(tmpdir(), 'awiw-music-service-'));
  assert.ok(resolve(root).startsWith(resolve(tmpdir()) + '\\') || resolve(root).startsWith(resolve(tmpdir()) + '/'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
const connectionAt = root => ({ connection: 'connected', system: { system: {
  os: process.platform, argv: [join(root, 'main.py'), '--output-directory', root],
} } });

test('Music service catalog uses native object_info and exposes the live output directory', async t => {
  const root = await temporaryOutput(t), f = fixture(t, { connection: connectionAt(root) });
  const { data } = await f.call('catalog');
  assert.equal(data.ready, true); assert.deepEqual(data.formats, ['flac', 'mp3']);
  assert.equal(data.options.output.root, root); assert.equal(data.options.output.browseable, true);
  assert.deepEqual(f.requests, ['object_info']); assert.equal(f.posted.length, 0);
  f.schemas.CheckpointLoaderSimple.input.required.ckpt_name[0] = [];
  assert.equal((await f.service.catalog('studio')).ready, false);
});

test('prepare checks the save folder and generate submits only freshly compiled immutable Music metadata', async t => {
  const root = await temporaryOutput(t), f = fixture(t, { connection: connectionAt(root) });
  const settings = { ...musicFixtureSettings(), folder: 'Songs/Draft' };
  const prepared = (await f.call('prepare', 'POST', { settings })).data;
  assert.equal(f.posted.length, 0); assert.equal(prepared.outputPrefix, 'Songs/Draft/AWIW_Music');
  assert.deepEqual(await readdir(join(root, 'Songs', 'Draft')), [], 'exclusive preflight write probe was removed');
  const generated = await f.call('generate', 'POST', { settings, prompt: { unsafe: {} }, graph: { unsafe: true } });
  assert.equal(generated.status, 202); assert.equal(generated.data.promptId, 'song-1');
  assert.equal(f.posted.length, 1); assert.deepEqual(f.posted[0].music, { settings, recipeId: 'yue2' });
  assert.equal(f.posted[0].prompt.unsafe, undefined); assert.equal(f.posted[0].graph.unsafe, undefined);
  settings.style = 'Changed after generation';
  assert.notEqual(f.posted[0].music.settings.style, settings.style);
  delete f.schemas.YuE2GenerateMusic;
  await assert.rejects(f.call('generate', 'POST', { settings }), error => error.code === 'music_setup_required');
  assert.equal(f.posted.length, 1, 'fresh catalog validation prevents stale prepared submission');
  assert.equal(f.service.isPreparing(), false);
});

test('invalid settings, missing models, offline runtimes and unsaveable folders never reach submission', async t => {
  const f = fixture(t);
  for (const values of [{ steps: 0 }, { maxDuration: 1000 }, { folder: '../escape' }, { format: 'wav' }, { planning: 'invalid' }]) {
    await assert.rejects(f.service.generate('studio', { settings: { ...musicFixtureSettings(), ...values } }), error => error.statusCode === 400);
  }
  f.schemas.CheckpointLoaderSimple.input.required.ckpt_name[0] = [];
  await assert.rejects(f.service.generate('studio', { settings: musicFixtureSettings() }), error => error.code === 'music_model_required');
  f.connection.connection = 'offline';
  await assert.rejects(f.service.generate('studio', { settings: musicFixtureSettings() }), error => error.statusCode === 409 && /Launcher/.test(error.message));
  assert.equal(f.posted.length, 0); assert.equal(f.service.isPreparing(), false);
  const root = await temporaryOutput(t), outputFile = join(root, 'output-file'); await writeFile(outputFile, 'not a directory');
  const blocked = fixture(t, { connection: connectionAt(outputFile) });
  await assert.rejects(blocked.service.generate('studio', { settings: musicFixtureSettings() }), error => error.statusCode === 409 && /music cannot be saved/i.test(error.message) && !/video/i.test(error.message));
  assert.equal(blocked.posted.length, 0);
  const folderRoot = join(root, 'real-output'); await mkdir(folderRoot); await writeFile(join(folderRoot, 'Songs'), 'not a directory');
  const badChild = fixture(t, { connection: connectionAt(folderRoot) });
  await assert.rejects(badChild.service.generate('studio', { settings: { ...musicFixtureSettings(), folder: 'Songs/Draft' } }), error => error.statusCode === 409);
  assert.equal(badChild.posted.length, 0);
});

test('Music job operations use owned lifecycle adapters even while offline', async t => {
  const f = fixture(t); f.connection.connection = 'offline';
  assert.equal((await f.call('jobs')).data.items[0].origin, 'music');
  assert.equal((await f.call('jobs/song%2D1')).data.promptId, 'song-1');
  assert.deepEqual(f.jobReads, [['list', 'studio'], ['get', 'studio', 'song-1']]);
  assert.deepEqual(f.requests, []);
  await assert.rejects(f.call('jobs/song-1', 'POST'), error => error.statusCode === 405);
  await assert.rejects(f.call('catalog/song-1'), error => error.statusCode === 405);
  assert.equal(await f.service.handle({ path: '/api/comfy/environments/studio/video/catalog', method: 'GET' }), null);
  await assert.rejects(f.service.handle({ path: '/api/comfy/environments/missing/music/jobs', method: 'GET' }), error => error.statusCode === 404);
});

test('preparing state covers all concurrent operations and close waits for them', async t => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const f = fixture(t, { beforeCatalog: () => gate });
  const first = f.service.generate('studio', { settings: musicFixtureSettings() });
  const second = f.service.prepare('studio', { settings: musicFixtureSettings() });
  assert.equal(f.service.isPreparing('studio'), true); assert.equal(f.service.isPreparing('different'), false);
  const closing = f.service.close(); let closed = false; closing.then(() => { closed = true; });
  assert.equal(f.service.close(), closing);
  await assert.rejects(f.service.catalog('studio'), error => error.statusCode === 503);
  assert.equal(closed, false); release();
  await Promise.all([first, second, closing]);
  assert.equal(closed, true); assert.equal(f.service.isPreparing(), false); assert.equal(f.posted.length, 1);
});

test('Music Repaint preparation pins current registered audio and keeps source/settings in the existing owned submission', async t => {
  const root = await temporaryOutput(t), source = aceRepaintFixtureSource(), calls = [];
  const sources = { readiness: async () => ({ ready: true }),
    source: async (id, body) => { calls.push(['source', id, body]); return source; }, get: async (id, sourceId) => { assert.equal(sourceId, source.id); return source; },
    stage: async (id, assetId, environment, connection, options) => { calls.push(['stage', id, assetId, options.expectedRevision]); await options.beforeMutation(); return source; } };
  const f = fixture(t, { schemas: aceRepaintFixtureSchemas(), sources, connection: connectionAt(root) });
  const imported = await f.call('sources', 'POST', { assetId: source.assetId }); assert.equal(imported.status, 201); assert.equal(imported.data.revision, source.revision);
  assert.equal((await f.call('sources/' + source.id)).data.assetId, source.assetId);
  assert.equal((await f.service.catalog('studio')).recipes[1].repaint.ready, true);
  const settings = aceRepaintFixtureSettings(); delete settings.sourceRevision;
  const prepared = await f.service.prepare('studio', { settings }); assert.equal(prepared.settings.sourceRevision, source.revision);
  const result = await f.service.generate('studio', { settings }); assert.equal(result.promptId, 'song-1'); assert.equal(f.posted.length, 1);
  assert.equal(f.posted[0].music.settings.sourceRevision, source.revision); assert.equal(f.posted[0].music.settings.taskType, 'repaint');
  assert.equal(f.posted[0].graph.extra.awiw_composer.source.assetId, source.assetId);
  assert.ok(Object.values(f.posted[0].prompt).some(node => node.class_type === 'AWIWACEStep15SpliceAudio'));
  assert.equal(calls.filter(call => call[0] === 'stage').length, 2);
  assert.equal(settings.sourceRevision, undefined, 'preparation does not mutate the authoring draft');
});

test('Music Repaint refuses unavailable runtime, source binding and stale revisions before native submission', async t => {
  let staged = 0;
  const sources = { readiness: async () => ({ ready: true }), stage: async () => { staged++; throw Object.assign(Error('The original Music audio changed.'), { statusCode: 409 }); } };
  const f = fixture(t, { schemas: aceRepaintFixtureSchemas(), sources });
  await assert.rejects(f.service.generate('studio', { settings: aceRepaintFixtureSettings() }), error => error.statusCode === 409 && /changed/.test(error.message));
  assert.equal(f.posted.length, 0); assert.equal(staged, 1);
  delete f.schemas.AWIWACEStep15EditBridge;
  await assert.rejects(f.service.generate('studio', { settings: aceRepaintFixtureSettings() }), error => error.statusCode === 409);
  assert.equal(staged, 1, 'missing runtime does not import into native input'); assert.equal(f.posted.length, 0);
  const unavailable = fixture(t, { schemas: aceRepaintFixtureSchemas(), sources: { readiness: async () => ({ ready: false, reason: 'Local input unavailable.' }), stage: async () => { throw Error('must not stage'); } } });
  assert.equal((await unavailable.service.catalog('studio')).recipes[1].repaint.ready, false);
  assert.equal((await unavailable.service.catalog('studio')).recipes[1].repaint.reason, 'Local input unavailable.');
  await assert.rejects(unavailable.service.generate('studio', { settings: aceRepaintFixtureSettings() }), error => error.statusCode === 409 && /Local input/.test(error.message));
  assert.equal(unavailable.posted.length, 0);
});

test('first-use Repaint stages a new source before reading dynamic LoadAudio choices and never compiles its stale catalog', async t => {
  const root = await temporaryOutput(t), source = aceRepaintFixtureSource(), schemas = aceRepaintFixtureSchemas();
  const input = join(root, 'input'); await mkdir(join(input, 'nested'), { recursive: true });
  await writeFile(join(input, 'nested', 'previous.flac'), 'Nested files are not visible to native LoadAudio.');
  const enumerate = async () => { schemas.LoadAudio.input.required.audio[1].options = (await readdir(input, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.flac')).map(entry => entry.name).sort(); };
  const sources = { readiness: async () => ({ ready: true }), stage: async () => {
    assert.deepEqual(schemas.LoadAudio.input.required.audio[1].options, [], 'the flat source did not exist in the initial native catalog');
    await writeFile(join(input, source.file), 'Registered source bytes; not generated.'); return source;
  } };
  const f = fixture(t, { schemas, sources, connection: connectionAt(root), beforeCatalog: enumerate });
  const prepared = await f.service.prepare('studio', { settings: aceRepaintFixtureSettings() });
  assert.equal(Object.values(prepared.prompt).find(node => node.class_type === 'LoadAudio').inputs.audio, source.file);
  assert.deepEqual(f.requests, ['object_info', 'object_info']); assert.equal(f.posted.length, 0);
  await rm(join(input, source.file));
  await f.service.generate('studio', { settings: aceRepaintFixtureSettings() });
  assert.equal(f.posted.length, 1, 'first-use input registration does not require a second user generation request');
});

test('a runtime contract that disappears while staging is rejected from the refreshed catalog before submission', async t => {
  const schemas = aceRepaintFixtureSchemas(), source = aceRepaintFixtureSource();
  const f = fixture(t, { schemas, sources: { readiness: async () => ({ ready: true }), stage: async () => {
    delete schemas.AWIWACEStep15EditBridge; return source;
  } } });
  await assert.rejects(f.service.generate('studio', { settings: aceRepaintFixtureSettings() }), error => error.code === 'music_repaint_unavailable');
  assert.deepEqual(f.requests, ['object_info', 'object_info']); assert.equal(f.posted.length, 0);
});
