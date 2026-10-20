import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createPromptsService } from '../backend/prompts.mjs';
import { createDraft, draftOutput, composeDraftOutput, draftAiInput, draftNeedsRemix, draftSourceSignature, openReferenceDraft, detachDraftReference, addDraftMaterial, updateDraftMaterial, toggleDraftMaterial, finalizeDraft, finalIsStale, insertMaterial, activateRetainedDraft } from '../src/prompts-core.js';
import { combineReferenceSources, referenceSourcePrompt } from '../src/prompt-reference-core.js';
import { setLocale } from '../src/i18n.js';

const recoveryKey = 'awiw.prompts.recovery.v1';
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
async function until(predicate, message = 'Expected prompt state to settle') { for (let i = 0; i < 200; i++) { if (predicate()) return; await tick(); } assert.ok(predicate(), message); }
const imageSource = (number, patch = {}) => ({ id: `reference_00000000-0000-4000-8000-${String(number).padStart(12, '0')}`, name: `image-${number}.png`, prompt: `A complete description from image ${number}.`, ...patch });
const reference = (sources = [imageSource(1)], combined) => combineReferenceSources(sources, combined);
const material = (sourceType, text, patch = {}) => ({ sourceType, sourceId: `${sourceType}-one`, name: `${sourceType} choice`, text, enabled: true, authoring_format: 'natural', ...patch });
const legacyReference = () => ({ sources: [{ id: imageSource(1).id, name: 'legacy.png', fields: { subject: 'A fox beside a quiet river.', style: 'Graphite drawing.', mood: 'Excluded frightening mood.' } }], fields: { subject: 'A fox beside a quiet river.', style: 'Graphite drawing.', mood: 'Excluded frightening mood.' }, enabled: { mood: false } });

test('registered image analysis opens a separate draft with its source link and preserves the complete authored work',()=>{
 const draft=createDraft({title:'My work',positive:'My exact scene.',negative:'My exclusions.'});addDraftMaterial(draft,material('lighting','My selected material.'));finalizeDraft(draft,{text:'My independent Final.'});const before=structuredClone(draft),state={draft,retainedDrafts:[]},analysis=reference();
 const next=openReferenceDraft(state,analysis,{sourceReference:{type:'gallery',id:'image_original'}});
 assert.deepEqual(next.retainedDrafts[0].draft,before);assert.deepEqual(state.draft,before);assert.deepEqual(next.draft.sourceSnapshot.reference,{type:'gallery',id:'image_original'});assert.equal(next.draft.sourceSnapshot.positive,analysis.prompt);assert.deepEqual(next.draft.materials,[]);assert.equal(next.draft.final,null);
});

test('detaching a legacy reference-only draft materializes enabled source text without loss or duplication', () => {
  const draft = createDraft({ positive: '', negative: 'Keep this negative.', reference: legacyReference() });
  const expected = referenceSourcePrompt(draft.reference);
  assert.equal(draftOutput(draft).positive, ''); assert.ok(composeDraftOutput(draft).positive);
  assert.equal(detachDraftReference(draft), draft);
  assert.equal(draft.reference, null); assert.equal(draftOutput(draft).positive, expected);
  assert.equal(draftOutput(draft).negative, 'Keep this negative.');
  assert.equal(draftOutput(draft).positive.includes('Excluded frightening mood.'), false);
  assert.equal(composeDraftOutput(draft).positive, expected);
  const detached = structuredClone(draft); detachDraftReference(draft); assert.deepEqual(draft, detached);
  const alreadyWritten = createDraft({ positive: expected, reference: legacyReference() });
  detachDraftReference(alreadyWritten); assert.equal(draftOutput(alreadyWritten).positive, expected);
});

test('detaching legacy or modern image provenance retains typed text, disabled units, materials and an existing final', () => {
  for (const inputReference of [legacyReference(), reference()]) {
    const legacy = inputReference.mode !== 'source';
    const draft = createDraft({ positive: 'My manually edited scene.', negative: 'Original negative.', reference: inputReference });
    draft.variants.natural.positive = insertMaterial(draft.variants.natural.positive, 'Private disabled text.', { sourceType: 'library', sourceId: 'private-note', name: 'Private note' });
    draft.variants.natural.positive.units.at(-1).enabled = false;
    addDraftMaterial(draft, material('lighting', 'A deliberate side light.'));
    finalizeDraft(draft, { text: 'My independent existing final.' });
    const before = structuredClone(draft), parked = before.variants.natural.positive.units.find(unit => !unit.enabled);
    const expected = legacy ? 'My manually edited scene.\n\n' + referenceSourcePrompt(before.reference) : 'My manually edited scene.';
    detachDraftReference(draft);
    assert.equal(draft.reference, null); assert.equal(draftOutput(draft).positive, expected);
    assert.deepEqual(draft.variants.natural.positive.units.find(unit => unit.id === parked.id), parked);
    assert.deepEqual(draft.variants.natural.negative, before.variants.natural.negative);
    assert.deepEqual(draft.materials, before.materials); assert.deepEqual(draft.final, before.final);
    if (!legacy) assert.deepEqual(draft.variants, before.variants, 'Modern source text must never be restored over working edits');
    const detached = structuredClone(draft); detachDraftReference(draft); assert.deepEqual(draft, detached);
  }
});

test('image prompt import preserves full text and each original source separately, retaining the previous working draft', () => {
  const prompt = '  달빛 속 고양이 🐈\n\n' + 'The complete scene keeps its spatial relationships. '.repeat(90) + '\n  Exact final spacing.  ';
  const sources = [imageSource(1, { prompt: 'First original image description.' }), imageSource(2, { prompt: 'Second original image description.' })];
  const previous = createDraft({ title: 'Unfinished work', positive: 'My own scene.', negative: 'Keep this negative.' });
  previous.variants.natural.positive = insertMaterial(previous.variants.natural.positive, 'Parked private note.');
  previous.variants.natural.positive.units.at(-1).enabled = false;
  addDraftMaterial(previous, material('lighting', 'A soft backlight.'));
  finalizeDraft(previous, { text: 'My manually edited final.' });
  const original = structuredClone(previous), next = openReferenceDraft({ draft: previous, retainedDrafts: [] }, reference(sources, prompt));
  assert.deepEqual(previous, original, 'Import must not mutate the displaced draft');
  assert.deepEqual(next.retainedDrafts[0].draft, original);
  assert.equal(draftOutput(next.draft).positive, prompt);
  assert.equal(composeDraftOutput(next.draft).positive, prompt, 'Source provenance must not append an extra copy of image descriptions');
  assert.equal(draftAiInput(next.draft).positive, prompt);
  assert.equal(draftAiInput(next.draft).composition, undefined, 'A source alone does not manufacture remix instructions');
  assert.deepEqual(next.draft.reference.sources, sources);
  assert.equal(next.draft.reference.mode, 'source'); assert.equal(next.draft.reference.prompt, prompt);
  assert.equal(next.draft.sourceSnapshot.positive, prompt);
  assert.equal(draftNeedsRemix(next.draft), false);
});

test('AI remix gets the complete base once and separate active materials without rewriting original provenance', () => {
  const source = reference([imageSource(1, { prompt: 'BASE: A red fox sits beside a quiet river.' })]);
  const draft = openReferenceDraft({ draft: createDraft(), retainedDrafts: [] }, source).draft;
  const original = structuredClone(draft.reference), snapshot = structuredClone(draft.sourceSnapshot);
  addDraftMaterial(draft, material('styles', 'A restrained graphite drawing.'));
  addDraftMaterial(draft, material('lighting', 'A strong sidelight.'));
  addDraftMaterial(draft, material('mood', 'A frightening atmosphere.', { enabled: false }));
  const input = draftAiInput(draft);
  assert.equal(input.positive, source.prompt);
  assert.equal(input.positive.split('BASE:').length - 1, 1);
  assert.equal(composeDraftOutput(draft).positive.split('BASE:').length - 1, 1);
  assert.equal(input.composition.basePrompt, source.prompt);
  assert.equal(input.composition.style.text, 'A restrained graphite drawing.');
  assert.deepEqual(input.composition.overrides.map(item => [item.category, item.text]), [['lighting', 'A strong sidelight.']]);
  assert.equal(input.sourceSignature, draftSourceSignature(draft));
  assert.deepEqual(draft.reference, original); assert.deepEqual(draft.sourceSnapshot, snapshot);
  assert.equal(draftNeedsRemix(draft), true);
  finalizeDraft(draft, { text: 'A graphite fox beside a river, lit strongly from the side.' });
  assert.equal(finalIsStale(draft), false);
  updateDraftMaterial(draft, draft.materials.find(item => item.sourceType === 'lighting').id, { text: 'Even diffuse light.' });
  assert.equal(finalIsStale(draft), true); assert.equal(draftOutput(draft).positive, source.prompt);
  for (const item of draft.materials) toggleDraftMaterial(draft, item.id, false);
  assert.equal(draftNeedsRemix(draft), false); assert.equal(draftAiInput(draft).composition, undefined);
});

test('reopening the same image source retains current edits while different image identities stay separate', () => {
  const first = reference([imageSource(1, { name: 'same-name.png', prompt: 'The same generated description.' })]);
  let state = openReferenceDraft({ draft: createDraft(), retainedDrafts: [] }, first);
  state.draft.variants.natural.positive.units[0].text = 'Edited working version.';
  addDraftMaterial(state.draft, material('styles', 'Preserved selected style.'));
  const working = structuredClone(state.draft);
  assert.equal(openReferenceDraft(state, first), state);
  const second = reference([imageSource(2, { name: 'same-name.png', prompt: 'The same generated description.' })]);
  const next = openReferenceDraft(state, second);
  assert.equal(next.draft.reference.sources[0].id, second.sources[0].id, 'Same filename/text must not discard the newly selected image identity');
  assert.deepEqual(next.retainedDrafts[0].draft, working);
  const restored = activateRetainedDraft(next, next.retainedDrafts[0].id);
  assert.deepEqual(restored.draft, working); assert.equal(restored.retainedDrafts[0].draft.reference.sources[0].id, second.sources[0].id);
});

test('source prompts, material choices, retained draft and final survive the real SQLite save/reopen/export path', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-source-remix-storage-'));
  let service = await createPromptsService({ dataDir });
  t.after(async () => { service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const call = async (method, route, body) => (await service.handle({ method, path: '/api/prompts/' + route, body })).data;
  const first = await call('GET', 'state');
  first.state.draft = createDraft({ positive: 'Earlier source text.', negative: 'Earlier negative.' });
  const next = openReferenceDraft(first.state, reference([imageSource(1), imageSource(2)], 'Full combined source prompt.\nIt remains editable.'));
  addDraftMaterial(next.draft, material('colors', 'Muted blue and warm beige.', { strength: 'blend' }));
  finalizeDraft(next.draft, { text: 'A deliberately revised final prompt.' });
  const saved = await call('PUT', 'state', { revision: first.revision, state: next });
  assert.deepEqual(saved.state.draft, next.draft); assert.deepEqual(saved.state.retainedDrafts, next.retainedDrafts);
  service.close(); service = await createPromptsService({ dataDir });
  const reloaded = await call('GET', 'state'), exported = await call('GET', 'export');
  assert.deepEqual(reloaded.state.draft, next.draft); assert.deepEqual(exported.state.draft.reference, next.draft.reference);
  assert.deepEqual(exported.state.retainedDrafts, next.retainedDrafts);
  assert.equal(draftAiInput(reloaded.state.draft).positive, next.draft.reference.prompt);
  assert.equal(finalIsStale(reloaded.state.draft), false);
});

async function uiFixture(t, { withMaterial = true } = {}) {
  const { createPrompts } = await import('../src/prompts.js');
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-source-remix-ui-'));
  const service = await createPromptsService({ dataDir });
  const call = async (method, route, body) => (await service.handle({ method, path: '/api/prompts/' + route, body })).data;
  const saved = await call('GET', 'state'), catalog = await call('GET', 'catalog');
  saved.state = openReferenceDraft(saved.state, reference([imageSource(1, { prompt: 'A full source scene of a fox by a river.\nKeep the surroundings.' })]));
  if (withMaterial) addDraftMaterial(saved.state.draft, material('styles', catalog.styles[0].natural.join('\n'), { sourceId: catalog.styles[0].id, name: catalog.styles[0].name }));
  await call('PUT', 'state', saved);
  const dom = new JSDOM('<main></main>', { url: 'http://localhost:4173/#composer/prompt', pretendToBeVisual: true });
  const keys = ['window', 'document', 'navigator', 'AbortController', 'CustomEvent', 'localStorage', 'fetch'];
  const originals = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of ['window', 'document', 'navigator', 'AbortController', 'CustomEvent', 'localStorage']) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const host = document.querySelector('main'), calls = [], toasts = [], runs = [], clipboard = [];
  Object.defineProperty(dom.window.navigator, 'clipboard', { configurable: true, value: { async writeText(value) { clipboard.push(value); } } });
  globalThis.fetch = async (url, options = {}) => {
    const route = String(url).slice('/api/prompts/'.length), method = options.method || 'GET', body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ route, method, body });
    if (route === 'ai/status') return Response.json({ runtime: { ready: true, status: 'ready', models: [] }, activeRun: null });
    if (route === 'ai/runs' && method === 'GET') return Response.json({ runs });
    if (route === 'ai/runs' && method === 'POST') {
      const candidates = body.kind === 'draft' ? ['one', 'two', 'three'].map((id, index) => ({ id: `candidate-${id}`, label: `Independent source ${index + 1}`, status: 'ready', positive: `Independent source prompt ${index + 1} about a lighthouse.`, negative: '', validation: { valid: true, issues: [] } })) : [{ id: 'candidate-one', label: 'Remixed fox', status: 'ready', positive: 'The finished fox scene combines the chosen materials.', negative: '', validation: { valid: true, issues: [] } }];
      const run = { id: `run-${runs.length + 1}`, kind: body.kind, status: 'complete', phase: 'complete', createdAt: new Date().toISOString(), input: body, candidates };
      runs.unshift(run); return Response.json({ run });
    }
    if (route.startsWith('ai/runs/')) return Response.json({ run: runs.find(run => run.id === route.slice('ai/runs/'.length)) });
    assert.ok(!route.startsWith('ai/'), 'Unexpected AI API ' + route);
    return Response.json(await call(method, route, body));
  };
  setLocale('en');
  const ui = createPrompts({ icon: () => '', escapeHtml: escape, toast: value => toasts.push(value), navigate() {} });
  ui.mount(host, 'prompt');
  const current = () => JSON.parse(dom.window.localStorage.getItem(recoveryKey)).state;
  await until(() => host.querySelector('[data-p-source="positive"]'));
  await settle();
  t.after(async () => {
    ui.unmount(); await until(() => !JSON.parse(dom.window.localStorage.getItem(recoveryKey) || '{}').dirty);
    setLocale('en'); dom.window.close(); for (const [key, descriptor] of originals) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    service.close(); await rm(dataDir, { recursive: true, force: true });
  });
  return { host, ui, dom, calls, runs, current, catalog, toasts, clipboard,
    async openLeaf(leaf) { ui.unmount(); host.innerHTML = ui.render(leaf); ui.mount(host, leaf); await settle(); },
    async click(action, value, ai = false) { const key = ai ? 'pAiAction' : 'pAction', valueKey = ai ? 'pAiValue' : 'pValue', selector = ai ? '[data-p-ai-action]' : '[data-p-action]'; const button = [...host.querySelectorAll(selector)].find(node => node.dataset[key] === action && (value === undefined || node.dataset[valueKey] === value)); assert.ok(button, action); assert.equal(button.disabled, false, action + ' must be available'); button.click(); await settle(); },
  };
}

test('Compose randomization and restoration change materials while keeping the full image source and snapshot', async t => {
  const f = await uiFixture(t), before = f.current().draft, original = { reference: before.reference, sourceSnapshot: before.sourceSnapshot, positive: draftOutput(before).positive };
  const style = before.materials.find(item => item.sourceType === 'styles');
  await f.click('material-lock', 'styles'); await f.click('randomize');
  let state = f.current();
  assert.deepEqual(state.draft.materials.find(item => item.sourceType === 'styles'), style);
  assert.deepEqual(state.draft.reference, original.reference); assert.deepEqual(state.draft.sourceSnapshot, original.sourceSnapshot);
  assert.equal(draftOutput(state.draft).positive, original.positive); assert.equal(state.randomizer.history.length, 1);
  const first = structuredClone(state.randomizer.history[0]);
  await f.click('randomize'); state = f.current(); assert.equal(state.randomizer.history.length, 2);
  await f.click('random-history'); await f.click('random-restore', first.id);
  state = f.current(); assert.deepEqual(state.draft.materials, first.materials); assert.deepEqual(state.draft.reference, original.reference);
  assert.equal(draftOutput(state.draft).positive, original.positive);
});

test('Finalize with materials opens remix setup and only an explicit candidate application creates Final', async t => {
  const f = await uiFixture(t), before = structuredClone(f.current().draft), input = draftAiInput(before);
  await f.click('finalize');
  assert.equal(f.host.querySelector('[data-p-ai-dialog="candidates"]').open, true);
  assert.equal(f.host.querySelector('[data-p-ai-action="edit-operation"][data-p-ai-value="remix"]').getAttribute('aria-pressed'), 'true');
  assert.equal(f.current().draft.final, null); assert.equal(f.calls.some(call => call.route === 'ai/runs' && call.method === 'POST'), false);
  await f.click('refine', undefined, true);
  const sent = f.calls.find(call => call.route === 'ai/runs' && call.method === 'POST').body;
  assert.equal(sent.operation, 'remix'); assert.equal(sent.positive, draftOutput(before).positive);
  assert.equal(sent.composition.basePrompt, sent.positive); assert.equal(sent.sourceSignature, input.sourceSignature);
  assert.equal(sent.positive.includes(before.materials[0].text), false, 'Material instructions must not already be appended to the base input');
  assert.equal(f.current().draft.final, null);
  await f.click('apply', 'candidate-one', true);
  const after = f.current().draft;
  assert.equal(after.final.text, f.runs[0].candidates[0].positive); assert.equal(finalIsStale(after), false);
  assert.equal(draftOutput(after).positive, draftOutput(before).positive); assert.deepEqual(after.reference, before.reference);
  assert.deepEqual(after.materials, before.materials); assert.deepEqual(after.sourceSnapshot, before.sourceSnapshot);
});

test('a completed remix result cannot overwrite a different draft opened after the request', async t => {
  const f = await uiFixture(t);
  await f.click('finalize'); await f.click('refine', undefined, true); await f.click('dismiss', undefined, true);
  f.ui.openFromAsset({ positive: 'A different untouched new draft.', source: 'Another source', title: 'New source' }); await settle();
  const newDraft = structuredClone(f.current().draft), retained = structuredClone(f.current().retainedDrafts);
  await f.click('show-results', undefined, true); await f.click('apply', 'candidate-one', true);
  assert.deepEqual(f.current().draft, newDraft); assert.deepEqual(f.current().retainedDrafts, retained);
  assert.equal(f.current().draft.final, null);
  const error = f.host.querySelector('[data-p-ai-dialog="candidates"] [data-p-ai-modal-error]');
  assert.equal(error.hidden, false); assert.match(error.textContent, /changed|different|다른|변경/i);
});

test('Saved draft preview and copy use the exact base prompt while keeping material instructions separately', async t => {
  const f = await uiFixture(t);
  const base = '  ' + draftOutput(f.current().draft).positive + '\n\n직접 편집한 원본 🦊  ';
  const editor = f.host.querySelector('[data-p-source="positive"]'); editor.value = base;
  editor.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); await settle();
  const before = structuredClone(f.current().draft);
  assert.notEqual(composeDraftOutput(before).positive, base, 'The fixture must include active material instructions beyond the base');
  await f.click('save-current');
  const saved = f.current().saved.find(item => item.id === f.current().draft.savedId);
  assert.ok(saved); assert.equal(saved.savedView, 'draft');
  assert.deepEqual(saved.materials, before.materials); assert.deepEqual(saved.reference, before.reference);
  await f.openLeaf('saved');
  const card = f.host.querySelector('.prompt-v2-card'); assert.ok(card);
  assert.equal(card.querySelector('.prompt-v2-preview').textContent, base);
  assert.equal(card.querySelector('.prompt-v2-preview').textContent.includes(before.materials[0].text), false);
  await f.click('saved-copy', saved.id);
  assert.equal(f.clipboard.at(-1), base, 'Copy must preserve exact whitespace and Unicode without appended recipe text');
  assert.notEqual(f.clipboard.at(-1), composeDraftOutput(saved).positive);
});

test('Generate three independent source candidates omits current image composition and signature from the request', async t => {
  const f = await uiFixture(t), before = structuredClone(f.current().draft);
  assert.ok(before.reference?.sources.length); assert.ok(before.materials.length);
  f.host.querySelector('[data-p-ai-idea]').open = true;
  const topic = f.host.querySelector('[data-p-ai-field="topic"]'); topic.value = 'A lighthouse on a calm coast';
  topic.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  await f.click('generate', undefined, true);
  const sent = f.calls.find(call => call.route === 'ai/runs' && call.method === 'POST').body;
  assert.equal(sent.kind, 'draft'); assert.equal(sent.topic, 'A lighthouse on a calm coast');
  for (const key of ['positive', 'composition', 'basePrompt', 'sourceSignature']) assert.equal(Object.hasOwn(sent, key), false, `A new source request must omit ${key}`);
  assert.equal(f.host.querySelectorAll('.p-ai-candidates > .p-ai-card').length, 3);
  assert.deepEqual(f.current().draft, before, 'Generating independent candidates must leave the current source and materials untouched');
  await f.click('apply', 'candidate-two', true);
  const state = f.current();
  assert.equal(draftOutput(state.draft).positive, 'Independent source prompt 2 about a lighthouse.');
  assert.equal(state.draft.reference, null); assert.deepEqual(state.draft.materials, []);
  assert.deepEqual(state.retainedDrafts.at(-1).draft, before);
});

test('a material-only recipe disables Draft and Saved copy but remains saveable and eligible for AI remix', async t => {
  const f = await uiFixture(t);
  const editor = f.host.querySelector('[data-p-source="positive"]'); editor.value = '';
  editor.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); await settle();
  const recipe = structuredClone(f.current().draft);
  assert.equal(draftOutput(recipe).positive, ''); assert.ok(composeDraftOutput(recipe).positive.trim());
  let copy = f.host.querySelector('[data-p-action="copy-current"]');
  assert.equal(copy.disabled, true);
  copy.click(); copy.dispatchEvent(new f.dom.window.MouseEvent('click', { bubbles: true })); await settle();
  assert.deepEqual(f.clipboard, [], 'Even a stale or synthetic copy action must not erase the clipboard');
  assert.equal(f.host.querySelector('[data-p-action="save-current"]').disabled, false);
  assert.equal(f.host.querySelector('[data-p-action="finalize"]').disabled, false);
  await f.click('save-current'); const savedId = f.current().draft.savedId;
  assert.deepEqual(f.current().saved.find(item => item.id === savedId).materials, recipe.materials);
  await f.openLeaf('saved');
  copy = f.host.querySelector('[data-p-action="saved-copy"]'); assert.equal(copy.disabled, true);
  copy.click(); copy.dispatchEvent(new f.dom.window.MouseEvent('click', { bubbles: true })); await settle();
  assert.deepEqual(f.clipboard, []);
  await f.click('saved-open', savedId); await f.click('finalize');
  assert.equal(f.host.querySelector('[data-p-ai-action="edit-operation"][data-p-ai-value="remix"]').getAttribute('aria-pressed'), 'true');
  await f.click('refine', undefined, true);
  const request = f.calls.find(call => call.route === 'ai/runs' && call.method === 'POST').body;
  assert.equal(request.operation, 'remix'); assert.ok(request.positive.trim());
  assert.equal(request.composition.style.text, recipe.materials[0].text);
  assert.equal(draftOutput(f.current().draft).positive, '');
});

test('whitespace-only Draft copy stays disabled and becomes available when actual base text is entered', async t => {
  const f = await uiFixture(t);
  let editor = f.host.querySelector('[data-p-source="positive"]'); editor.value = ' \n  \t';
  editor.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); await settle();
  assert.equal(f.host.querySelector('[data-p-action="copy-current"]').disabled, true);
  assert.equal(f.host.querySelector('[data-p-action="save-current"]').disabled, false);
  const base = '  A real editable source.\n';
  editor = f.host.querySelector('[data-p-source="positive"]'); editor.value = base;
  editor.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); await settle();
  assert.equal(f.host.querySelector('[data-p-action="copy-current"]').disabled, false);
  await f.click('copy-current'); assert.equal(f.clipboard.at(-1), base);
});
