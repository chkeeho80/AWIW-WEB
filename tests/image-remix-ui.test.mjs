import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as delay } from 'node:timers/promises';
import { createImageRemixAssistant, restoreImageRemix } from '../src/image-remix.js';
import { setLocale } from '../src/i18n.js';

const analysisModel = { id: 'vision-ai', name: 'Image reader', provider: 'managed', available: true, canAnalyze: true, canRemix: false };
const remixModel = { id: 'writer-ai', name: 'Remix writer', provider: 'managed', available: true, canAnalyze: false, canRemix: true };
const nativeModel = { id: 'comfy-te-native', name: 'Native text encoder', provider: 'comfy', available: true, canAnalyze: true, canRemix: true, experimental: true };
const source = id => ({ id, name: id + '.png', width: 640, height: 480, url: '/api/comfy/environments/env/video/sources/' + id + '/file' });
const asset = id => ({ id, file: id + '.png', mediaType: 'image', format: 'png', availability: 'available', width: 640, height: 480 });
const active = run => ['queued', 'running'].includes(run?.status);
async function until(check) { for (let n = 0; n < 100; n++) { if (check()) return; await delay(5); } assert.fail('The Image Remix fixture did not settle.'); }
function fixture(t, options = {}) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost:4173' }), root = dom.window.document.querySelector('main');
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
  const context = { workId: 'work-one', environmentId: 'env', prompt: 'Original positive', negativePrompt: 'Original negative', disabled: false }, calls = [], applied = [], records = new Map();
  let serial = 0, updates = 0;
  const info = { groups: [{ id: 'managed', models: [analysisModel, remixModel] }, { id: 'comfy', models: [nativeModel] }], models: [analysisModel, remixModel, nativeModel], analysisModelId: 'vision-ai', remixModelId: 'writer-ai', analysisReady: true, remixReady: true };
  const fetcher = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined; calls.push({ url, init, body });
    if (options.fetcher) { const result = await options.fetcher(url, init, body); if (result) return result; }
    if (url.startsWith('/api/gallery/images?')) return Response.json({ items: [asset('image-one'), asset('image-two')], total: 2 });
    if (url.endsWith('/video/sources')) { assert.ok(Object.keys(body).every(key => ['assetId', 'dataUrl', 'name'].includes(key))); return Response.json({ source: source(body.assetId || 'local-image') }); }
    if (url.startsWith('/api/image/remix/status')) return Response.json({ ...info, runs: [...records.values()].map(({ analysis, candidates, ...row }) => ({ ...row, candidateCount: candidates?.length || 0 })), activeRun: [...records.values()].find(active) || null });
    if (url === '/api/image/remix/analyze' || url === '/api/image/remix/runs') {
      const kind = url.endsWith('/analyze') ? 'analysis' : 'remix', run = { id: 'run-' + ++serial, kind, status: 'queued', input: body, source: source(body.sourceId), analysis: null, candidates: [], createdAt: new Date().toISOString() }; records.set(run.id, run); return Response.json({ run }, { status: 202 });
    }
    const match = url.match(/\/runs\/([^/]+)(\/cancel)?$/);
    if (match) { const run = records.get(match[1]); assert.ok(run, 'Only a fixture-owned AI job can be read or canceled'); if (match[2]) run.status = 'canceled'; return Response.json({ run }); }
    throw new Error('Unexpected Remix fixture request ' + url);
  };
  const ui = createImageRemixAssistant({ fetcher, getContext: () => context, applyPrompt: value => { applied.push(value); Object.assign(context, value); return true; }, onChange: () => updates++, pollMs: 100000 });
  ui.mount(root);
  const click = selector => { const button = root.querySelector(selector); assert.ok(button, selector); button.click(); };
  const open = async () => { const panel = root.querySelector('[data-im-panel]'); panel.open = true; panel.dispatchEvent(new dom.window.Event('toggle')); await until(() => root.querySelector('[data-im-model=analysis]').value === 'vision-ai'); };
  const choose = async id => { if (root.querySelector('[data-im-picker]').hidden) click('[data-im-action=replace]'); click('[data-ies-action=assets]'); await until(() => root.querySelector('[data-ies-choose="' + id + '"]')); click('[data-ies-choose="' + id + '"]'); await until(() => ui.exportState().source?.id === id && !ui.busy()); };
  const complete = async kind => {
    const run = [...records.values()].findLast(row => row.kind === kind); assert.ok(run); run.status = 'complete'; run.completedStages = run.totalStages = 2;
    if (kind === 'analysis') run.analysis = { prompt: 'A glass bird against a plain background.', traits: { subject: 'glass bird' }, source: run.source, model: { id: run.input.modelId, name: 'Image reader' } };
    else run.candidates = [1, 2, 3].map(n => ({ id: 'candidate-' + n, title: 'Idea ' + n, summary: 'A new treatment ' + n, keep: run.input.keep, change: run.input.change, positivePrompt: 'A glass bird in a rainy neon city, version ' + n }));
    await ui.refresh(); return run;
  };
  const analyze = async () => { click('[data-im-action=analyze]'); await until(() => [...records.values()].some(run => run.kind === 'analysis')); await until(() => !ui.exportState().request); return complete('analysis'); };
  const remix = async () => { click('[data-im-action=suggest]'); await until(() => [...records.values()].some(run => run.kind === 'remix')); await until(() => !ui.exportState().request); return complete('remix'); };
  t.after(() => { ui.unmount(); dom.window.close(); setLocale('en'); });
  return { ui, root, dom, context, calls, applied, records, info, click, open, choose, complete, analyze, remix, updates: () => updates };
}

test('AI Remix stays collapsed and makes no request before opening; the original source is only imported by verified ID', async t => {
  const f = fixture(t); assert.equal(f.root.querySelector('[data-im-panel]').open, false); assert.equal(f.calls.length, 0);
  await f.open(); await f.choose('image-one');
  assert.deepEqual(f.calls.find(call => call.url.endsWith('/video/sources')).body, { assetId: 'image-one' });
  assert.equal(f.ui.exportState().source.environmentId, 'env'); assert.deepEqual(f.applied, []); assert.ok(!f.calls.some(call => call.url.includes('/generate')));
});
test('analysis and writing models are separate; native compatibility remains an explicit choice', async t => {
  const f = fixture(t); await f.open();
  const analysis = f.root.querySelector('[data-im-model=analysis]'), remix = f.root.querySelector('[data-im-model=remix]');
  assert.equal(analysis.value, 'vision-ai'); assert.equal(remix.value, 'writer-ai'); assert.equal(analysis.querySelector('option[value=writer-ai]').disabled, true);
  assert.equal(analysis.querySelectorAll('optgroup').length, 2); analysis.value = nativeModel.id; analysis.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.equal(f.root.querySelector('[data-im-note=analysis]').hidden, false); assert.equal(f.ui.exportState().analysisModelId, nativeModel.id);
});
test('three remix candidates use a complete exclusive keep/change classification and never apply themselves', async t => {
  const f = fixture(t); await f.open(); await f.choose('image-one'); assert.equal(f.root.querySelector('[data-im-action=suggest]').disabled, true);
  const analysis = await f.analyze(); assert.equal(f.root.querySelector('[data-im-analysis-prompt]').textContent, analysis.analysis.prompt);
  await f.remix(); const body = f.calls.find(call => call.url === '/api/image/remix/runs').body;
  assert.deepEqual(body.keep, ['subject', 'composition', 'style']); assert.deepEqual(body.change, ['background', 'lighting', 'color', 'mood']); assert.equal(body.analysisId, analysis.id);
  assert.equal(f.root.querySelectorAll('.im-card').length, 3); assert.deepEqual(f.applied, []); assert.equal(f.context.prompt, 'Original positive');
});
test('candidate application replaces only positive text; Undo restores both original prompts and removes generation proof', async t => {
  const f = fixture(t); await f.open(); await f.choose('image-one'); await f.analyze(); const run = await f.remix();
  f.click('[data-im-action=apply][data-im-id=candidate-2]'); assert.equal(f.context.prompt, run.candidates[1].positivePrompt); assert.equal(f.context.negativePrompt, 'Original negative');
  assert.deepEqual(f.ui.getGenerationProof(), { runId: run.id, candidateId: 'candidate-2' });
  f.click('[data-im-action=undo]'); assert.equal(f.context.prompt, 'Original positive'); assert.equal(f.context.negativePrompt, 'Original negative'); assert.equal(f.ui.getGenerationProof(), null);
});
test('manual positive or negative edits invalidate Undo while keeping the applied provenance for generation', async t => {
  const f = fixture(t); await f.open(); await f.choose('image-one'); await f.analyze(); const run = await f.remix(); f.click('[data-im-action=apply][data-im-id=candidate-1]');
  f.context.negativePrompt = 'Manually revised negative'; f.ui.sync(); f.click('[data-im-action=undo]');
  assert.equal(f.context.negativePrompt, 'Manually revised negative'); assert.equal(f.ui.exportState().undo, null); assert.deepEqual(f.ui.getGenerationProof(), { runId: run.id, candidateId: 'candidate-1' });
});
test('direction, conditions and models invalidate prior unapplied ideas without discarding the draft', async t => {
  const f = fixture(t); await f.open(); await f.choose('image-one'); await f.analyze(); await f.remix();
  f.click('[data-im-category=style][data-im-choice=change]'); assert.equal(f.root.querySelector('[data-im-action=apply]').disabled, true); assert.equal(f.root.querySelector('[data-im-stale]').hidden, false);
  f.click('[data-im-action=apply]'); assert.equal(f.context.prompt, 'Original positive');
  f.click('[data-im-category=style][data-im-choice=keep]'); assert.equal(f.root.querySelector('[data-im-action=apply]').disabled, false);
  const idea = f.root.querySelector('[data-im-idea]'); idea.focus(); idea.value = 'A snowy forest'; idea.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  assert.equal(f.dom.window.document.activeElement, idea); assert.equal(f.root.querySelector('[data-im-action=apply]').disabled, true);
});
test('source replacement clears old analysis, candidates and proof; a failed import preserves the original source', async t => {
  let fail = false; const f = fixture(t, { fetcher: async (url, init, body) => fail && url.endsWith('/video/sources') && body.assetId === 'image-two' ? Response.json({ error: { message: 'The original changed.' } }, { status: 409 }) : null });
  await f.open(); await f.choose('image-one'); await f.analyze(); await f.remix(); f.click('[data-im-action=apply]'); fail = true;
  f.click('[data-im-action=replace]'); f.click('[data-ies-action=assets]'); await until(() => f.root.querySelector('[data-ies-choose=image-two]')); f.click('[data-ies-choose=image-two]'); await until(() => f.root.textContent.includes('The original changed.'));
  assert.equal(f.ui.exportState().source.id, 'image-one'); assert.ok(f.ui.getGenerationProof()); fail = false; f.click('[data-ies-choose=image-two]'); await until(() => f.ui.exportState().source.id === 'image-two');
  assert.equal(f.ui.exportState().analysisRun, null); assert.equal(f.ui.exportState().remixRun, null); assert.equal(f.ui.getGenerationProof(), null); assert.equal(f.context.negativePrompt, 'Original negative');
});
test('active AI locks reference and authoring conditions and cancels only its durable job', async t => {
  const f = fixture(t); await f.open(); await f.choose('image-one'); f.click('[data-im-action=analyze]'); await until(() => !f.ui.exportState().request && f.ui.busy());
  const run = f.ui.exportState().analysisRun; assert.equal(f.root.querySelector('[data-im-action=replace]').disabled, true); assert.equal(f.root.querySelector('[data-im-idea]').disabled, true);
  f.click('[data-im-action=cancel]'); await until(() => !f.ui.busy()); assert.equal(f.ui.exportState().analysisRun.status, 'canceled'); assert.deepEqual(f.calls.find(call => call.url.endsWith('/cancel')).body, {}); assert.ok(f.calls.find(call => call.url.endsWith('/' + run.id + '/cancel')));
  assert.ok(!f.calls.some(call => call.url.includes('/generate') || call.url.includes('/interrupt')));
});
test('snapshots restore an active durable job and its later result without repeating the POST', async t => {
  const f = fixture(t); await f.open(); await f.choose('image-one'); f.click('[data-im-action=analyze]'); await until(() => !f.ui.exportState().request && f.ui.busy());
  const snapshot = f.ui.exportState(); f.ui.unmount(); f.ui.restoreState(snapshot); f.ui.mount(f.root); await f.complete('analysis');
  await until(() => f.root.querySelector('[data-im-analysis-prompt]').textContent.includes('glass bird')); assert.equal(f.calls.filter(call => call.url === '/api/image/remix/analyze').length, 1);
});
test('restoring another work prevents a delayed old result from entering the new work', async t => {
  let release, held = false; const f = fixture(t, { fetcher: async url => {
    if (held && url.endsWith('/runs/run-1')) { held = false; await new Promise(resolve => { release = resolve; }); return Response.json({ run: { ...f.records.get('run-1'), status: 'complete', analysis: { prompt: 'Old work result' } } }); } return null;
  } });
  await f.open(); await f.choose('image-one'); f.click('[data-im-action=analyze]'); await until(() => !f.ui.exportState().request); held = true; const pending = f.ui.refresh(); await until(() => release);
  f.context.workId = 'work-two'; f.ui.restoreState(null); release(); await pending; assert.equal(f.ui.exportState().source, null); assert.equal(f.ui.exportState().analysisRun, null); assert.deepEqual(f.applied, []);
});
test('source import ignores an old environment reply and never imports to an empty environment', async t => {
  let release; const f = fixture(t, { fetcher: async url => { if (url.endsWith('/video/sources')) { await new Promise(resolve => { release = resolve; }); return Response.json({ source: source('old-source') }); } return null; } });
  await f.open(); f.click('[data-ies-action=assets]'); await until(() => f.root.querySelector('[data-ies-choose=image-one]')); f.click('[data-ies-choose=image-one]'); await until(() => release);
  f.context.environmentId = 'other-env'; f.ui.sync(); release(); await delay(10); assert.equal(f.ui.exportState().source, null); assert.equal(f.ui.busy(), false);
  f.context.environmentId = ''; f.ui.sync(); assert.equal(f.root.querySelector('[data-im-action=analyze]').disabled, true); assert.ok(!f.calls.some(call => call.url.includes('/environments//')));
});
test('local images use the verified source API dataUrl contract without leaking file bytes into saved works', async t => {
  const f = fixture(t); await f.open(); const file = new f.dom.window.File([Uint8Array.from([137, 80, 78, 71])], 'Local.png', { type: 'image/png' });
  const input = f.root.querySelector('[data-ies-file]'); Object.defineProperty(input, 'files', { configurable: true, value: [file] }); input.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => f.ui.exportState().source?.id === 'local-image'); const body = f.calls.find(call => call.url.endsWith('/video/sources')).body;
  assert.deepEqual(body, { dataUrl: 'data:image/png;base64,iVBORw==', name: 'Local.png' }); assert.doesNotMatch(JSON.stringify(f.ui.exportState()), /base64/);
});
test('an accepted request with a lost reply remains pending and recovers its durable job instead of repeating submission', async t => {
  let f; f = fixture(t, { fetcher: async (url, init, body) => {
    if (url === '/api/image/remix/analyze') { f.records.set('lost-reply', { id: 'lost-reply', kind: 'analysis', status: 'queued', input: body, source: source(body.sourceId), analysis: null, candidates: [], createdAt: new Date().toISOString() }); throw new TypeError('The response was lost.'); } return null;
  } });
  await f.open(); await f.choose('image-one'); f.click('[data-im-action=analyze]'); await until(() => f.root.textContent.includes('The response was lost.'));
  assert.ok(f.ui.exportState().request); assert.equal(f.ui.busy(), true); await f.ui.refresh(); assert.equal(f.ui.exportState().analysisRun.id, 'lost-reply'); assert.equal(f.ui.exportState().request, null);
  assert.equal(f.calls.filter(call => call.url === '/api/image/remix/analyze').length, 1);
});
for (const kind of ['analysis', 'remix']) test('lost reply recovers complete ' + kind + ' details from a status summary', async t => {
  let f; f = fixture(t, { fetcher: async (url, init, body) => {
    if (url === (kind === 'analysis' ? '/api/image/remix/analyze' : '/api/image/remix/runs')) {
      const run = { id: 'lost-terminal-' + kind, kind, status: 'complete', input: body, source: source(body.sourceId), analysis: kind === 'analysis' ? { prompt: 'Recovered original analysis' } : null,
        candidates: kind === 'remix' ? [1, 2, 3].map(n => ({ id: 'recovered-' + n, title: 'Recovered idea', summary: 'A complete result', keep: body.keep, change: body.change, positivePrompt: 'Recovered positive ' + n })) : [], createdAt: new Date().toISOString() };
      f.records.set(run.id, run); throw new TypeError('Accepted, but reply lost.');
    } return null;
  } });
  await f.open(); await f.choose('image-one'); if (kind === 'remix') await f.analyze();
  f.click('[data-im-action=' + (kind === 'analysis' ? 'analyze' : 'suggest') + ']'); await until(() => f.root.textContent.includes('Accepted, but reply lost.')); await f.ui.refresh();
  assert.equal(f.ui.exportState().request, null); assert.ok(f.calls.some(call => call.url.endsWith('/runs/lost-terminal-' + kind)));
  if (kind === 'analysis') assert.equal(f.root.querySelector('[data-im-analysis-prompt]').textContent, 'Recovered original analysis');
  else { assert.equal(f.root.querySelectorAll('[data-im-action=apply]').length, 3); f.click('[data-im-action=apply]'); assert.equal(f.context.prompt, 'Recovered positive 1'); }
});
test('a request that never reached the server can be cleared explicitly only after an authoritative empty status refresh', async t => {
  const f = fixture(t, { fetcher: async url => url === '/api/image/remix/analyze' ? Promise.reject(new TypeError('Request did not arrive.')) : null });
  await f.open(); await f.choose('image-one'); f.click('[data-im-action=analyze]'); await until(() => f.root.textContent.includes('Request did not arrive.'));
  assert.equal(f.root.querySelector('[data-im-action=clear-request]').hidden, true); const saved = f.ui.exportState(); f.ui.unmount(); f.ui.restoreState(saved); f.ui.mount(f.root);
  await until(() => !f.root.querySelector('[data-im-action=clear-request]').hidden); f.click('[data-im-action=clear-request]');
  assert.equal(f.ui.busy(), false); assert.equal(f.ui.exportState().request, null); assert.equal(f.ui.exportState().source.id, 'image-one'); assert.equal(f.ui.exportState().analysisRun, null); assert.equal(f.calls.filter(call => call.url === '/api/image/remix/analyze').length, 1);
  assert.equal(f.calls.some(call => call.url.endsWith('/cancel')), false);
});
for (const failure of ['network', 'HTTP']) test('a later ' + failure + ' status failure revokes an earlier admission to clear an unresolved request', async t => {
  let failStatus = false, release; const f = fixture(t, { fetcher: async url => {
    if (url === '/api/image/remix/analyze') throw new TypeError('Request did not arrive.');
    if (failStatus && url.startsWith('/api/image/remix/status')) {
      await new Promise(resolve => { release = resolve; });
      if (failure === 'network') throw new TypeError('Status is unavailable.');
      return Response.json({ error: { message: 'Status is unavailable.' } }, { status: 503 });
    } return null;
  } });
  await f.open(); await f.choose('image-one'); f.click('[data-im-action=analyze]'); await until(() => f.root.textContent.includes('Request did not arrive.'));
  await f.ui.refresh(); assert.equal(f.root.querySelector('[data-im-action=clear-request]').hidden, false);
  failStatus = true; const pending = f.ui.refresh(); await until(() => release);
  assert.equal(f.root.querySelector('[data-im-action=clear-request]').hidden, true);
  release(); await pending;
  assert.equal(f.root.querySelector('[data-im-action=clear-request]').hidden, true); assert.equal(f.ui.busy(), true);
  f.click('[data-im-action=clear-request]'); assert.ok(f.ui.exportState().request); assert.equal(f.ui.exportState().source.id, 'image-one');
  assert.equal(f.calls.filter(call => call.url === '/api/image/remix/analyze').length, 1); assert.equal(f.calls.some(call => call.url.endsWith('/cancel')), false);
});
test('localized category controls expose pressed state and malformed saved sources cannot provide arbitrary URLs', async t => {
  setLocale('ko'); const f = fixture(t); assert.equal(f.root.querySelector('summary').textContent, 'AI 리믹스');
  assert.equal(f.root.querySelector('[data-im-category=subject][data-im-choice=keep]').getAttribute('aria-pressed'), 'true');
  const restored = restoreImageRemix({ source: { id: 'safe', environmentId: 'env', url: 'https://outside/private.png' }, choices: { subject: 'other' } });
  assert.equal(restored.source.url, '/api/comfy/environments/env/video/sources/safe/file'); assert.equal(restored.choices.subject, 'keep'); assert.equal(restoreImageRemix({ source: { id: '../escape', environmentId: 'env' } }).source, null);
});
