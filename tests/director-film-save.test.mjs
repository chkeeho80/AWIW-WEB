import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, open, readFile, readdir, rm, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createDirectorFilmSave } from '../backend/director-film-save.mjs';

async function fixture(t, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-director-film-save-'));
  const source = join(directory, 'assembled.mp4'), output = join(directory, 'chosen');
  await writeFile(source, 'fixture film bytes'); await mkdir(output);
  const calls = [], assets = new Map(); let failIndex = false;
  const gallery = {
    async indexSavedFilm(path, value) {
      calls.push({ path, value });
      if (failIndex) throw new Error('Asset index temporarily unavailable');
      if (!assets.has(path)) assets.set(path, 'image_' + randomUUID());
      return { path, assetId: assets.get(path), sourceId: 'folder' };
    },
    async refreshSavedFilm(path) { calls.push({ missing: path }); },
  };
  const options = { directory: join(directory, 'private', 'films'), appRoot: join(directory, 'app'), gallery, ...overrides };
  let service = await createDirectorFilmSave(options);
  const record = { id: randomUUID(), projectId: randomUUID(), environmentId: 'env', name: 'Paper boat film', format: 'mp4', clips: [{ source: { kind: 'job', promptId: 'take-1', fileIndex: 0 }, sourceRevision: 'a'.repeat(64) }] };
  t.after(async () => { assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { directory, source, output, record, calls, options, get service() { return service; },
    save: folder => service.save(record, { folder, open: async () => ({ handle: await open(source, 'r') }) }),
    failIndex(value) { failIndex = value; }, async restart() { service = await createDirectorFilmSave(options); } };
}

test('Director film saves into a visible default folder with provenance and survives retry and restart', async t => {
  const f = await fixture(t), saved = await f.save();
  assert.equal(saved.saveFolder, join(f.directory, 'app', 'output', 'comfy', 'Director'));
  assert.match(saved.outputPath, /Paper boat film - [a-f0-9]{8}\.mp4$/);
  assert.equal(saved.saveStatus, 'saved'); assert.equal(saved.outputAvailable, true);
  assert.equal(await readFile(saved.outputPath, 'utf8'), 'fixture film bytes');
  assert.deepEqual(f.calls[0].value.film, { projectId: f.record.projectId, exportId: f.record.id, environmentId: 'env', clips: f.record.clips });
  await f.restart();
  const repeated = await f.service.save(f.record, { open: () => { throw new Error('An existing saved film must not be copied again'); } });
  assert.equal(repeated.outputPath, saved.outputPath); assert.equal(repeated.assetId, saved.assetId);
  assert.deepEqual(await readdir(saved.saveFolder), [saved.outputPath.split(/[\\/]/).at(-1)]);
});

test('music video saves use their own visible folder and preserve music rather than Director provenance', async t => {
  const f = await fixture(t, { kind: 'music-video' });
  f.record.name = 'Recorded song music video'; f.record.musicVideo = { workId: 'music_work_1',
    source: { assetId: 'song_1', duration: 12, revision: 'd'.repeat(64), lyrics: 'Original recorded lyrics', style: 'Warm acoustic pop', settings: { recipeId: 'ace-step-1.5', seed: 135 } },
    visualDirection: 'Bright scenes throughout the song', scenes: [{ id: 'scene_1', settings: { recipeId: 'minimax-h3', samplingProfileId: 'lightx2v-4step-v1.2', steps: 4 }, selectedCandidateId: 'take-1' }] };
  const saved = await f.save(); assert.equal(saved.saveFolder, join(f.directory, 'app', 'output', 'comfy', 'Music Videos'));
  assert.equal(saved.saveStatus, 'saved'); assert.equal(f.calls[0].value.film, undefined);
  assert.deepEqual(f.calls[0].value.musicVideo, { ...f.record.musicVideo, projectId: f.record.projectId, exportId: f.record.id, environmentId: 'env', clips: f.record.clips });
  await f.restart(); const repeated = await f.service.save(f.record, { open: () => { throw new Error('Do not duplicate saved music video bytes'); } });
  assert.equal(repeated.outputPath, saved.outputPath); assert.equal(repeated.assetId, saved.assetId); assert.equal((await readdir(saved.saveFolder)).length, 1);
  assert.equal(f.calls.at(-1).value.musicVideo.source.settings.recipeId, 'ace-step-1.5');
});

test('removed video narration save kind cannot create a new saver', async () => {
  await assert.rejects(createDirectorFilmSave({kind:'voice-video'}), {statusCode:500});
});

test('an indexing failure retains the exact saved path and retries without creating another film', async t => {
  const f = await fixture(t); f.failIndex(true);
  await assert.rejects(f.save(f.output), /temporarily unavailable/);
  const failed = await f.service.view(f.record);
  assert.equal(failed.saveStatus, 'failed'); assert.equal(failed.outputAvailable, true);
  assert.match(failed.saveError, /temporarily unavailable/); assert.equal((await readdir(f.output)).length, 1);
  f.failIndex(false); await f.restart();
  const saved = await f.save(f.output);
  assert.equal(saved.outputPath, failed.outputPath); assert.equal(saved.saveStatus, 'saved'); assert.equal(saved.saveError, undefined);
  assert.equal((await readdir(f.output)).length, 1);
});

test('film deletion quarantines every tracked output copy and restore keeps the same asset identity', async t => {
  const f = await fixture(t), first = await f.save(), second = await f.save(f.output);
  const deleted = await f.service.trash(f.record);
  assert.equal(deleted.saveStatus, 'deleted'); assert.ok(deleted.deletedAt); assert.equal(deleted.outputAvailable, false);
  for (const path of [first.outputPath, second.outputPath]) await assert.rejects(readFile(path), { code: 'ENOENT' });
  await f.restart(); const restored = await f.service.restore(f.record);
  assert.equal(restored.deletedAt, null); assert.equal(restored.saveStatus, 'saved'); assert.equal(restored.assetId, second.assetId);
  for (const path of [first.outputPath, second.outputPath]) assert.equal(await readFile(path, 'utf8'), 'fixture film bytes');
  assert.equal((await readdir(f.options.directory)).filter(file => file.includes('.trash-')).length, 0);
});

test('changed saved files and occupied restore destinations are preserved without overwriting', async t => {
  const f = await fixture(t), saved = await f.save(f.output);
  await writeFile(saved.outputPath, 'changed by user');
  await assert.rejects(f.service.trash(f.record), { statusCode: 409 });
  await assert.rejects(f.save(f.output), { statusCode: 409 });
  assert.equal(await readFile(saved.outputPath, 'utf8'), 'changed by user');
  assert.equal((await readdir(f.output)).length, 1);
  await unlink(saved.outputPath); const replacement = await f.save(f.output);
  await f.service.trash(f.record); await writeFile(replacement.outputPath, 'another film');
  await assert.rejects(f.service.restore(f.record), { statusCode: 409 });
  assert.equal(await readFile(replacement.outputPath, 'utf8'), 'another film');
  assert.equal((await f.service.view(f.record)).saveStatus, 'deleted');
  await unlink(replacement.outputPath); await f.service.restore(f.record);
  assert.equal(await readFile(replacement.outputPath, 'utf8'), 'fixture film bytes');
});

test('film journals refuse another project and arbitrary private or missing output folders', async t => {
  const f = await fixture(t); await f.save(f.output);
  await assert.rejects(f.service.trash({ ...f.record, projectId: randomUUID() }), { statusCode: 404 });
  const other = { ...f.record, id: randomUUID() };
  await assert.rejects(f.service.save(other, { folder: f.options.directory, open: async () => ({ handle: await open(f.source, 'r') }) }), { statusCode: 400 });
  await assert.rejects(f.service.save(other, { folder: join(f.directory, 'missing'), open: async () => ({ handle: await open(f.source, 'r') }) }), { code: 'ENOENT' });
  assert.equal((await readdir(f.output)).length, 1);
});

test('modified recovery files cannot be restored as the original saved film', async t => {
  const f = await fixture(t), saved = await f.save(f.output); await f.service.trash(f.record);
  const recovery = (await readdir(f.options.directory)).find(file => file.includes('.trash-'));
  await writeFile(join(f.options.directory, recovery), 'changed recovery bytes');
  await assert.rejects(f.service.restore(f.record), { statusCode: 409 });
  await assert.rejects(readFile(saved.outputPath), { code: 'ENOENT' });
  assert.equal(await readFile(join(f.options.directory, recovery), 'utf8'), 'changed recovery bytes');
  assert.equal((await f.service.view(f.record)).saveStatus, 'deleted');
});
