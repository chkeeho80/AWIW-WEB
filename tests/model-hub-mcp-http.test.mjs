import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, writeFile, readFile, rm, readdir, access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../server.mjs';
import {tinyHubCatalog, hubFixtureRevision} from './fixtures/model-hub.mjs';

async function until(read, predicate, {progress} = {}) {
  let value, previousProgress, stalledPolls = 0;
  const started = performance.now();
  while (stalledPolls < 300 && performance.now() - started < 30000) {
    value = await read();
    if (predicate(value)) return value;
    const currentProgress = progress?.(value);
    // Windows publishes each file with a real native rename helper. Sixteen
    // successful publications exceed one short polling window; only advancing
    // bytes/completed files refresh it, and a stalled job still fails promptly.
    if (progress && currentProgress !== previousProgress) stalledPolls = 0;
    else stalledPolls++;
    previousProgress = currentProgress;
    await delay(10);
  }
  assert.fail('The isolated Model Hub HTTP fixture did not settle. Last observed state: ' + JSON.stringify(value));
}
async function fixture(t, {manyFiles = false} = {}) {
  const base = await mkdtemp(path.join(tmpdir(), 'awiw-hub-summary-')), dataDir = path.join(base, 'state'), root = path.join(base, 'ComfyUI');
  await mkdir(path.join(root, 'models'), {recursive: true}); await writeFile(path.join(root, 'main.py'), '# synthetic fixture, never execute');
  await writeFile(path.join(root, 'folder_paths.py'), 'folder_names_and_paths["diffusion_models"] = ([os.path.join(models_dir, "diffusion_models")], supported_pt_extensions)\nfolder_names_and_paths["text_encoders"] = ([os.path.join(models_dir, "text_encoders")], supported_pt_extensions)');
  const {catalog, payloads} = tinyHubCatalog();
  if (manyFiles) {
    const original = catalog.bundles[0].components[0];
    catalog.bundles[0].components = Array.from({length: 16}, (_, index) => {
      const bytes = Buffer.from('isolated weights ' + index), filename = `fixture-${index}.safetensors`, sourcePath = 'diffusion_models/' + filename;
      payloads.set(sourcePath, bytes);
      return {...original, id: 'component-' + index, variants: [{...original.variants[0], filename, path: sourcePath, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')}]};
    });
  }
  catalog.bundles.push({...catalog.bundles[0], id: 'another', name: 'Other official bundle', family: 'Other', components: []});
  const state = {calls: [], download: null, metadata: null}; let app;
  async function open() {
    app = await createApp({dataDir, hashEnrichmentOptions: {idleMs: 60000, pollMs: 60000},
      civitaiOptions: {fetchImpl: async () => { throw new Error('No live Civitai requests in a Model Hub fixture.'); }},
      modelHubOptions: {catalog, fetchImpl: async (url, options = {}) => {
        state.calls.push({url: String(url), options});
        if (String(url).includes('/api/models/')) {
          const metadata = {id: 'Comfy-Org/fixture', sha: hubFixtureRevision, gated: false, siblings: [...payloads].map(([rfilename, data]) => ({rfilename, lfs: {size: data.length, sha256: createHash('sha256').update(data).digest('hex')}}))};
          return state.metadata ? state.metadata(metadata, options) : Response.json(metadata);
        }
        const sourcePath = decodeURI(String(url).split('/resolve/' + hubFixtureRevision + '/')[1]), bytes = payloads.get(sourcePath);
        assert.ok(bytes, 'Only pinned tiny fixture catalog downloads are allowed.');
        return state.download ? state.download(bytes, options) : new Response(bytes, {headers: {'Content-Length': String(bytes.length)}});
      }}});
    await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  }
  await open();
  const send = (url, method = 'GET', body) => new Promise((resolve, reject) => {
    const req = http.request({host: '127.0.0.1', port: app.server.address().port, path: url, method, headers: {'Content-Type': 'application/json', 'X-AWIW-Request': '1'}}, res => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => raw += chunk); res.on('end', () => resolve({status: res.statusCode, body: JSON.parse(raw)}));
    }); req.on('error', reject); req.end(body === undefined ? undefined : JSON.stringify(body));
  });
  const first = (await send('/api/comfy/environments', 'POST', {name: 'First fixture', url: 'http://127.0.0.1:8188/', root})).body;
  const second = (await send('/api/comfy/environments', 'POST', {name: 'Second fixture', url: 'http://127.0.0.1:8189/', root})).body;
  const url = (suffix = '', query = {}) => '/api/comfy/model-hub' + suffix + '?' + new URLSearchParams({view: 'summary', environmentId: first.id, ...query});
  const summary = (suffix = '', body, query = {}) => send(url(suffix, query), body === undefined ? 'GET' : 'POST', body);
  const selection = {bundleId: 'fixture', files: catalog.bundles[0].components.map(component => ({componentId: component.id, variantId: 'default'}))};
  const done = id => until(async () => (await summary('/jobs/' + id)).body.job, job => ['complete', 'failed', 'canceled', 'interrupted'].includes(job.status), {
    progress: job => `${job.completedBytes}:${job.files.filter(file => ['complete', 'existing'].includes(file.status)).length}`,
  });
  t.after(async () => {
    await app.close(); const relative = path.relative(path.resolve(tmpdir()), path.resolve(base));
    assert.ok(relative && !path.isAbsolute(relative) && !relative.startsWith('..') && path.basename(base).startsWith('awiw-hub-summary-')); await rm(base, {recursive: true, force: true});
  });
  return {base, root, dataDir, first, second, state, catalog, payloads, send, url, summary, selection, done, app: () => app,
    reopen: async () => { await app.close(); await open(); }};
}

test('summary catalog and bundle are paged local evidence and preserve raw UI path responses without network or hashing', async t => {
  const f = await fixture(t), local = path.join(f.root, 'models/diffusion_models/fixture.safetensors');
  await mkdir(path.dirname(local)); await writeFile(local, f.payloads.get('diffusion_models/fixture.safetensors'));
  assert.equal(await f.app().modelHub.verifiedHash(local), null);
  const page = await f.summary('/catalog', undefined, {q: 'fixture', family: 'Fixture', limit: '1'});
  assert.equal(page.status, 200); assert.equal(page.body.items.length, 1); assert.equal(page.body.total, 1); assert.equal(page.body.limit, 1); assert.equal(page.body.items[0].availabilityStatus, 'partial');
  assert.equal((await f.summary('/catalog', undefined, {offset: '1', limit: '1'})).body.items[0].id, 'another');
  const detail = (await f.summary('/bundles/fixture')).body.bundle, variant = detail.components[0].variants[0];
  assert.equal(variant.status, 'present'); assert.equal(variant.evidence.filenamePresent, true); assert.equal(variant.evidence.verifiedConfigured, false);
  assert.ok(variant.destinations[0].id); assert.equal(variant.destinations[0].role, 'diffusion_models'); assert.ok(variant.sha256); assert.ok(variant.sizeBytes);
  assert.ok(!JSON.stringify(detail).includes(f.root)); assert.ok(!JSON.stringify(detail).includes('https://')); assert.ok(!('matches' in variant));
  assert.equal(await f.app().modelHub.verifiedHash(local), null, 'A filename or size is never promoted to SHA proof by a read.'); assert.equal(f.state.calls.length, 0);
  const raw = (await f.send('/api/comfy/model-hub?environmentId=' + f.first.id)).body;
  assert.equal(raw.bundles[0].components[0].variants[0].installedPaths[0], local); assert.equal(raw.environment.root, f.root);
});

test('summary validates all query and body fields before review or job side effects', async t => {
  const f = await fixture(t), prefix = '/api/comfy/model-hub';
  for (const route of [
    `${prefix}/catalog?view=summary`, `${prefix}/catalog?view=raw&environmentId=${f.first.id}`,
    f.url('/catalog') + '&view=summary', f.url('/catalog') + '&environmentId=' + f.second.id,
    f.url('/catalog') + '&unknown=1', f.url('/catalog') + '&offset=01', f.url('/catalog') + '&limit=101',
    f.url('/jobs') + '&status=anything', f.url('/jobs') + '&reviewId=invalid',
  ]) assert.equal((await f.send(route)).status, 400, route);
  for (const body of [{...f.selection, environmentId: f.first.id}, {...f.selection, folderPath: f.root}, {...f.selection, files: [...f.selection.files, f.selection.files[0]]},
    {...f.selection, files: [{...f.selection.files[0], sourceUrl: 'https://private.example/'}]}, {...f.selection, files: Array(17).fill(f.selection.files[0])}]) {
    assert.equal((await f.summary('/review', body)).status, 400);
  }
  assert.equal((await f.summary('/review', f.selection, {unknown: '1'})).status, 400);
  assert.equal((await f.summary('/downloads', {reviewId: 'bad'})).status, 400);
  assert.equal((await f.summary('/inventory/check', f.selection)).status, 405);
  assert.equal((await f.summary('/jobs/job_' + 'a'.repeat(8) + '-aaaa-aaaa-aaaa-' + 'a'.repeat(12) + '/retry', {})).status, 405);
  assert.equal(f.state.calls.length, 0); assert.equal((await f.summary('/jobs')).body.total, 0);
  assert.deepEqual(await readdir(path.join(f.root, 'models')), []);
});

test('review includes all sixteen explicit destinations and only pinned official metadata before tiny verified publication', async t => {
  const f = await fixture(t, {manyFiles: true}), reviewed = await f.summary('/review', f.selection);
  assert.equal(reviewed.status, 200); assert.equal(reviewed.body.requiresReview, true); assert.equal(reviewed.body.privatePaths, true); assert.equal(reviewed.body.files.length, 16);
  assert.ok(reviewed.body.files.every(file => file.destination.startsWith(f.root) && /^https:\/\/huggingface\.co\/Comfy-Org\/fixture\/blob\/[a-f0-9]{40}\//.test(file.sourceUrl)));
  assert.ok(!JSON.stringify(reviewed.body).includes('downloadUrl')); assert.ok(!JSON.stringify(reviewed.body).includes('etag'));
  assert.ok(f.state.calls.every(call => call.url.includes('/api/models/'))); assert.deepEqual(await readdir(path.join(f.root, 'models')), []);
  const accepted = await f.summary('/downloads', {reviewId: reviewed.body.reviewId}); assert.equal(accepted.status, 202); assert.equal(accepted.body.job.reviewId, reviewed.body.reviewId);
  const job = await f.done(accepted.body.job.id); assert.equal(job.status, 'complete'); assert.equal(job.files.length, 16); assert.equal(job.totalBytes, reviewed.body.downloadSize); assert.equal(job.completedBytes, job.totalBytes);
  assert.ok(!JSON.stringify(job).includes(f.root)); assert.ok(!JSON.stringify(job).includes('https://'));
  assert.equal(f.state.calls.filter(call => call.url.includes('/resolve/')).length, 16);
  for (const [index, file] of reviewed.body.files.entries()) assert.deepEqual(await readFile(file.destination), f.payloads.get(`diffusion_models/fixture-${index}.safetensors`));
});

test('jobs and review starts are environment scoped; accepted review replay and filtering survive reopen while raw replay keeps 409', async t => {
  const f = await fixture(t), review = (await f.summary('/review', {...f.selection, files: f.selection.files.slice(0, 1)})).body;
  assert.equal((await f.summary('/downloads', {reviewId: review.reviewId}, {environmentId: f.second.id})).status, 404);
  assert.equal(f.state.calls.filter(call => call.url.includes('/resolve/')).length, 0);
  const accepted = (await f.summary('/downloads', {reviewId: review.reviewId})).body.job; await f.done(accepted.id);
  for (const suffix of ['/jobs/' + accepted.id, '/jobs/' + accepted.id + '/cancel']) {
    assert.equal((await f.summary(suffix, suffix.endsWith('/cancel') ? {} : undefined, {environmentId: f.second.id})).status, 404);
  }
  assert.equal((await f.summary('/jobs', undefined, {environmentId: f.second.id})).body.total, 0);
  assert.equal((await f.summary('/jobs', undefined, {reviewId: review.reviewId, status: 'complete', limit: '1'})).body.items[0].id, accepted.id);
  assert.equal((await f.summary('/downloads', {reviewId: review.reviewId})).body.job.id, accepted.id);
  assert.equal((await f.send('/api/comfy/model-hub/downloads', 'POST', {reviewId: review.reviewId})).status, 409);
  await f.reopen();
  assert.equal((await f.summary('/downloads', {reviewId: review.reviewId})).body.job.id, accepted.id);
  assert.equal((await f.summary('/jobs', undefined, {reviewId: review.reviewId})).body.total, 1);
  assert.equal((await f.summary('/downloads', {reviewId: review.reviewId}, {environmentId: f.second.id})).status, 404);
  assert.equal(f.state.calls.filter(call => call.url.includes('/resolve/')).length, 1);
  const raw = (await f.send('/api/comfy/model-hub/jobs')).body.jobs; assert.equal(raw.length, 1); assert.ok(raw[0].files[0].destination.startsWith(f.root)); assert.equal(raw[0].retryMode, 'restart-incomplete-files');
});

test('summary failed review and job errors do not export local paths or provider text and never overwrite a target', async t => {
  const f = await fixture(t), target = path.join(f.root, 'models/diffusion_models/fixture.safetensors');
  await mkdir(path.dirname(target)); await writeFile(target, 'different owner');
  const conflict = await f.summary('/review', {...f.selection, files: f.selection.files.slice(0, 1)});
  assert.equal(conflict.status, 409); assert.equal(conflict.body.error.code, 'destination-conflict'); assert.ok(!JSON.stringify(conflict.body).includes(f.root));
  assert.equal(await readFile(target, 'utf8'), 'different owner'); assert.equal((await f.summary('/jobs')).body.total, 0);
  await rm(target); const review = (await f.summary('/review', {...f.selection, files: f.selection.files.slice(0, 1)})).body;
  await writeFile(target, 'new owner after review'); const accepted = await f.summary('/downloads', {reviewId: review.reviewId}); const job = await f.done(accepted.body.job.id);
  assert.equal(job.status, 'failed'); assert.equal(job.hasError, true); assert.ok(!JSON.stringify(job).includes(f.root)); assert.ok(!('error' in job));
  assert.equal(await readFile(target, 'utf8'), 'new owner after review'); assert.equal(f.state.calls.filter(call => call.url.includes('/resolve/')).length, 0);
  const raw = (await f.send('/api/comfy/model-hub/jobs')).body.jobs[0]; assert.ok(raw.error); assert.equal(raw.files[0].destination, target);
});

test('summary start rejects stale paths and changed verified existing files without accepting a job', async t => {
  const f = await fixture(t), local = path.join(f.root, 'models/diffusion_models/fixture.safetensors'), selected = {...f.selection, files: f.selection.files.slice(0, 1)};
  await mkdir(path.dirname(local)); await writeFile(local, f.payloads.get('diffusion_models/fixture.safetensors'));
  const existing = (await f.summary('/review', selected)).body; assert.equal(existing.files[0].status, 'existing'); assert.equal(existing.downloadSize, 0);
  await writeFile(local, Buffer.alloc(existing.files[0].sizeBytes, 42));
  const changed = await f.summary('/downloads', {reviewId: existing.reviewId}); assert.equal(changed.status, 409); assert.equal(changed.body.error.code, 'review-stale');
  assert.equal((await f.summary('/jobs')).body.total, 0);
  await rm(local); const fresh = (await f.summary('/review', selected)).body;
  await writeFile(path.join(f.root, 'extra_model_paths.yaml'), 'owned:\n  base_path: ' + JSON.stringify(f.root) + '\n  diffusion_models: replacement\n');
  const stale = await f.summary('/downloads', {reviewId: fresh.reviewId}); assert.equal(stale.status, 409); assert.equal(stale.body.error.code, 'review-stale');
  assert.equal((await f.summary('/jobs')).body.total, 0); assert.equal(f.state.calls.filter(call => call.url.includes('/resolve/')).length, 0);
});

test('wrong same-size bytes fail SHA verification and scoped cancellation cleans only the owned incomplete stage', async t => {
  const f = await fixture(t), selected = {...f.selection, files: f.selection.files.slice(0, 1)};
  f.state.download = bytes => new Response(Buffer.alloc(bytes.length, 1));
  const reviewed = (await f.summary('/review', selected)).body, accepted = (await f.summary('/downloads', {reviewId: reviewed.reviewId})).body.job;
  assert.equal((await f.done(accepted.id)).status, 'failed'); assert.deepEqual(await readdir(path.join(f.root, 'models/diffusion_models')), []);
  let canceled = false; f.state.download = () => new Response(new ReadableStream({start(stream) {stream.enqueue(new Uint8Array([1, 2]));}, cancel() {canceled = true;}}));
  const next = (await f.summary('/review', selected)).body, active = (await f.summary('/downloads', {reviewId: next.reviewId})).body.job;
  await until(async () => (await f.summary('/jobs/' + active.id)).body.job, job => job.completedBytes === 2);
  assert.equal((await f.summary('/jobs/' + active.id + '/cancel', {}, {environmentId: f.second.id})).status, 404);
  assert.equal(canceled, false); assert.equal((await f.summary('/jobs/' + active.id + '/cancel', {unexpected: true})).status, 400); assert.equal(canceled, false);
  assert.equal((await f.summary('/jobs/' + active.id + '/cancel', {})).status, 200);
  assert.equal((await f.done(active.id)).status, 'canceled'); assert.equal(canceled, true); assert.deepEqual(await readdir(path.join(f.root, 'models/diffusion_models')), []);
  assert.equal((await f.summary('/jobs', undefined, {status: 'canceled', reviewId: next.reviewId})).body.items[0].id, active.id);
});

test('HTTP review disconnect aborts unaccepted provider work and close interrupts accepted jobs with recoverable reviewId', async t => {
  const f = await fixture(t), selected = {...f.selection, files: f.selection.files.slice(0, 1)}, entered = Promise.withResolvers(); let providerSignal;
  f.state.metadata = async (_metadata, {signal}) => {providerSignal = signal; entered.resolve(); await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true})); signal.throwIfAborted();};
  const req = http.request({host: '127.0.0.1', port: f.app().server.address().port, path: f.url('/review'), method: 'POST', headers: {'Content-Type': 'application/json', 'X-AWIW-Request': '1'}});
  req.on('error', () => {}); req.end(JSON.stringify(selected)); await entered.promise; req.destroy();
  await until(() => providerSignal.aborted, Boolean); assert.equal((await f.summary('/jobs')).body.total, 0); assert.deepEqual(await readdir(path.join(f.root, 'models')), []);
  f.state.metadata = null; let streamCanceled = false;
  f.state.download = () => new Response(new ReadableStream({start(stream) {stream.enqueue(new Uint8Array([1, 2]));}, cancel() {streamCanceled = true;}}));
  const review = (await f.summary('/review', selected)).body, accepted = (await f.summary('/downloads', {reviewId: review.reviewId})).body.job;
  await until(async () => (await f.summary('/jobs/' + accepted.id)).body.job, job => job.completedBytes === 2);
  await f.reopen(); assert.equal(streamCanceled, true);
  const replay = await f.summary('/downloads', {reviewId: review.reviewId}); assert.equal(replay.status, 202); assert.equal(replay.body.job.id, accepted.id); assert.equal(replay.body.job.status, 'interrupted');
  assert.equal((await f.summary('/jobs', undefined, {reviewId: review.reviewId})).body.total, 1); assert.deepEqual(await readdir(path.join(f.root, 'models/diffusion_models')), []);
  await assert.rejects(access(path.join(f.root, 'models/diffusion_models/fixture.safetensors')), {code: 'ENOENT'});
});
