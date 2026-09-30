import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPromptsService, normalizePromptsState } from '../backend/prompts.mjs';
import { createDraft, renderPrompt, insertMaterial, switchFormat, openImportedDraft, reconcileEnabledPrompt, addDraftMaterial, updateDraftMaterial, composeDraftOutput, finalizeDraft, finalIsStale, PROMPT_TEXT_LIMIT } from '../src/prompts-core.js';
async function fixture(t) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-prompts-')); let service = await createPromptsService({ dataDir });
  t.after(async () => { service.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { call: (method, route, body) => service.handle({ method, path: '/api/prompts/' + route, body }).then(r => r.data), restart: async () => { service.close(); service = await createPromptsService({ dataDir }); } };
}
const portable = state => ({ format: 'awiw-prompts', schema_version: 1, state });
test('SQLite restores draft variants, disabled units, provenance and collections after restart', async t => {
  const f = await fixture(t), first = await f.call('GET', 'state');
  first.state.draft = createDraft({ title: '한국어 title', positive: 'a, b', authoring_format: 'tags' });
  const tags = first.state.draft.variants.tags;
  tags.positive.units[0].enabled = false;
  tags.negative = insertMaterial(tags.negative, 'watermark', { sourceType: 'library', sourceId: 'negative', name: 'Clean' });
  switchFormat(first.state.draft, 'natural');
  first.state.library.push({ id: 'phrase', title: 'Exact', text: '  exact\ntext, ', authoring_format: 'natural', favorite: true, tags: ['light'] });
  first.state.saved.push({ id: 'saved', ...structuredClone(first.state.draft) });
  first.state.boards[0].cards.push({ id: 'card', title: 'Idea', content: 'hello', authoring_format: 'tags' });
  const written = await f.call('PUT', 'state', first); assert.equal(written.revision, 1);
  await f.restart(); const restored = await f.call('GET', 'state');
  assert.deepEqual(restored, written); assert.equal(renderPrompt(restored.state.draft.variants.tags.positive), 'b');
  assert.equal(restored.state.draft.variants.tags.negative.units[0].provenance.sourceId, 'negative');
  assert.equal(restored.state.library[0].text, '  exact\ntext, ');
});

test('retained handoff drafts and exact source copies survive restart and portable import without touching Saved', async t => {
  const f=await fixture(t),initial=await f.call('GET','state');initial.state.draft=createDraft({title:'Original work',positive:'Do not replace'});
  let state=openImportedDraft(initial.state,{title:'Image',source:'image.png',positive:'Original from image',negative:'Original negative',sourceReference:{type:'gallery',id:'fixture-image'}});
  state.draft.variants.natural.positive=reconcileEnabledPrompt(state.draft.variants.natural.positive,'Edited image prompt');
  const written=await f.call('PUT','state',{revision:initial.revision,state});await f.restart();assert.deepEqual(await f.call('GET','state'),written);assert.equal(written.state.saved.length,0);assert.equal(written.state.retainedDrafts[0].draft.title,'Original work');
  const exported=await f.call('GET','export'),other=await fixture(t);const imported=await other.call('POST','import',{document:exported});assert.equal(imported.state.draft.sourceSnapshot.positive,'Original from image');assert.equal(renderPrompt(imported.state.draft.variants.natural.positive),'Edited image prompt');assert.deepEqual(imported.state.retainedDrafts,written.state.retainedDrafts);
  const invalid=structuredClone(written);invalid.state.draft.sourceSnapshot.reference={type:'file-path',id:'C:\\secret'};await assert.rejects(f.call('PUT','state',invalid),{statusCode:400});assert.deepEqual(await f.call('GET','state'),written);
});

test('import keeps a disabled-only active draft and preserves overflowing retained drafts as explicit imported Saved entries', async t => {
  const f=await fixture(t),first=await f.call('GET','state');first.state.draft=createDraft({positive:'disabled but valuable'});first.state.draft.variants.natural.positive.units[0].enabled=false;
  first.state.retainedDrafts=Array.from({length:7},(_,n)=>({id:'held'+n,draft:createDraft({title:'Held '+n,positive:'current '+n})}));await f.call('PUT','state',first);
  const document=portable(normalizePromptsState({draft:createDraft({positive:'incoming active'}),retainedDrafts:[{id:'incoming',draft:createDraft({title:'Incoming held',negative:'negative-only'})}]}));
  const merged=await f.call('POST','import',{document});assert.equal(merged.state.draft.variants.natural.positive.units[0].text,'disabled but valuable');assert.equal(merged.state.draft.variants.natural.positive.units[0].enabled,false);assert.equal(merged.state.retainedDrafts.length,7);assert.ok(merged.state.saved.some(item=>item.title==='Incoming held'));assert.ok(merged.state.saved.some(item=>renderPrompt(item.variants.natural.positive)==='incoming active'));
});
test('stale browser revision cannot overwrite newer edits and invalid state is atomic', async t => {
  const f = await fixture(t), first = await f.call('GET', 'state');
  const next = structuredClone(first); next.state.draft.title = 'Newest';
  await f.call('PUT', 'state', next);
  await assert.rejects(f.call('PUT', 'state', first), error => error.statusCode === 409);
  const invalid = await f.call('GET', 'state'); invalid.state.draft.variants.natural.positive.boundaries = [];
  await assert.rejects(f.call('PUT', 'state', invalid), error => error.statusCode === 400);
  assert.equal((await f.call('GET', 'state')).state.draft.title, 'Newest');
});
test('legacy browser migration merges once without replacing current draft or conflicting identifiers', async t => {
  const f = await fixture(t), first = await f.call('GET', 'state'); first.state.draft = createDraft({ title: 'Current', positive: 'kept' });
  first.state.library = [{ id: 'same', title: 'Current phrase', text: 'keep', authoring_format: 'natural' }];
  await f.call('PUT', 'state', first);
  const document = { format: 'awiw-browser-prompts-v2', state: { draft: { title: 'Old draft', positive: '원문', negative: '', authoring_format: 'tags' }, library: [{ id: 'same', title: 'Old phrase', text: 'from browser', authoring_format: 'natural' }], boards: [{ id: 'board', name: '메모', cards: [{ id: 'card', title: 'card', content: 'words', color: 'sky' }] }] } };
  const result = await f.call('POST', 'import', { document, token: 'browser-v2-test' });
  assert.equal(result.state.draft.title, 'Current'); assert.equal(result.state.saved[0].title, 'Old draft');
  assert.equal(result.state.library.length, 2); assert.notEqual(result.state.library[0].id, result.state.library[1].id);
  const again = await f.call('POST', 'import', { document, token: 'browser-v2-test' });
  assert.equal(again.alreadyImported, true); assert.deepEqual(again.state, result.state); assert.equal(again.revision, result.revision);
});
test('Desktop Prompt Library and portable exports import exact text and malformed files do not partially apply', async t => {
  const f = await fixture(t), desktop = { schema_version: 1, revision: 2, items: [{ item_id: 'prompt_library_item_1234', title: 'Example', text: ' leading, (red, blue:1.2)\n', authoring_format: 'tags' }] };
  const imported = await f.call('POST', 'import', { document: desktop });
  assert.equal(imported.state.library[0].text, desktop.items[0].text);
  const exported = await f.call('GET', 'export'); assert.equal(exported.format, 'awiw-prompts');
  const invalid = structuredClone(exported); invalid.state.library.push({ id: 'bad', title: 'Broken', text: 12 });
  await assert.rejects(f.call('POST', 'import', { document: invalid }), error => error.statusCode === 400);
  assert.deepEqual((await f.call('GET', 'state')).state, imported.state);
  await f.call('POST', 'import', { document: exported });
  assert.equal((await f.call('GET', 'state')).state.library.length, 1);
});
test('catalog exposes all real Desktop resources and bounded input rejects duplicate IDs', async t => {
  const f = await fixture(t), catalog = await f.call('GET', 'catalog');
  assert.equal(catalog.styles.length, 286); assert.equal(catalog.colors.length, 12);
  assert.ok(catalog.styles.every(s => s.preview && s.natural.length && s.tags.length));
  assert.ok(catalog.colors.every(c => ['hint','blend','theme'].every(k => c.strengths[k].natural.length && c.strengths[k].tags.length)));
  const state = normalizePromptsState({}); state.library = [{ id: 'duplicate', title: 'A', text: 'x', authoring_format: 'tags' }, { id: 'duplicate', title: 'B', text: 'y', authoring_format: 'tags' }];
  assert.throws(() => normalizePromptsState(state), /Duplicate/);
});

test('Compose ingredients, editable Final and Saved identity roundtrip through restart, retained drafts and portable export', async t => {
  const f = await fixture(t), first = await f.call('GET', 'state');
  const draft = createDraft({ title: 'Current work', positive: 'Room.', negative: 'legacy exclusion', savedId: 'saved-one' });
  addDraftMaterial(draft, { sourceType: 'styles', sourceId: 'style-one', name: 'Lighting', text: 'Warm light.' });
  addDraftMaterial(draft, { sourceType: 'colors', sourceId: 'color-one', name: 'Blue', text: 'Blue palette.', strength: 'theme', enabled: false });
  finalizeDraft(draft); draft.final.text = 'A warmly lit room, personally edited.';
  first.state.draft = draft; first.state.saved = [{ id: 'saved-one', ...structuredClone(draft), tags: ['test'] }];
  first.state.retainedDrafts = [{ id: 'held-one', draft: structuredClone(draft) }];
  first.state.library.push({ id: 'legacy-library', title: 'Keep legacy', text: 'Exact fragment.' });
  first.state.boards[0].cards.push({ id: 'legacy-card', title: 'Keep card', content: 'Original note.' });
  const written = await f.call('PUT', 'state', first); await f.restart();
  assert.deepEqual(await f.call('GET', 'state'), written);
  for (const restored of [written.state.draft, written.state.saved[0], written.state.retainedDrafts[0].draft]) {
    assert.deepEqual(restored.materials, draft.materials); assert.deepEqual(restored.final, draft.final);
    assert.equal(restored.savedId, 'saved-one'); assert.equal(composeDraftOutput(restored).negative, 'legacy exclusion');
    assert.equal(finalIsStale(restored), false);
  }
  const other = await fixture(t), imported = await other.call('POST', 'import', { document: await f.call('GET', 'export') });
  for (const key of ['draft','saved','retainedDrafts','library','favorites']) assert.deepEqual(imported.state[key], written.state[key]);
  assert.deepEqual(imported.state.boards.flatMap(board => board.cards), written.state.boards.flatMap(board => board.cards));
  updateDraftMaterial(imported.state.draft, draft.materials[0].id, { text: 'Cool light.' });
  const changed = await other.call('PUT', 'state', imported); await other.restart();
  const restored = await other.call('GET', 'state'); assert.deepEqual(restored, changed);
  assert.equal(finalIsStale(restored.state.draft), true); assert.equal(finalIsStale(restored.state.saved[0]), false);
  assert.equal(restored.state.draft.final.text, draft.final.text);
});

test('invalid Compose materials and Final snapshots cannot partially overwrite stored work', async t => {
  const f = await fixture(t), first = await f.call('GET', 'state');
  addDraftMaterial(first.state.draft, { sourceType: 'styles', sourceId: 'style-one', text: 'Safe material.' }); finalizeDraft(first.state.draft);
  const good = await f.call('PUT', 'state', first);
  const invalidChanges = [
    draft => { draft.materials[0].sourceType = 'unsupported'; },
    draft => { draft.materials[0].enabled = 'yes'; },
    draft => { draft.materials[0].strength = 'arbitrary'; },
    draft => { draft.materials.push({ ...draft.materials[0], id: 'duplicate-source' }); },
    draft => { draft.materials.push({ ...draft.materials[0], sourceId: 'duplicate-instance' }); },
    draft => { draft.final.sourceSignature = 'invented'; },
    draft => { draft.final.text = 123; },
    draft => { draft.savedId = {}; },
    draft => { draft.savedView = 'wrong'; },
    draft => { draft.materials[0].text = 'x'.repeat(PROMPT_TEXT_LIMIT); draft.variants.natural.positive = createDraft({ positive: 'overflow' }).variants.natural.positive; },
  ];
  for (const change of invalidChanges) {
    const bad = structuredClone(good); change(bad.state.draft);
    await assert.rejects(f.call('PUT', 'state', bad), { statusCode: 400 }); assert.deepEqual(await f.call('GET', 'state'), good);
  }
});

test('legacy drafts acquire empty Compose fields while flat new drafts keep their materials and Final', () => {
  const old = normalizePromptsState({ draft: { positive: 'Original', negative: 'Keep negative' } }).draft;
  assert.deepEqual(old.materials, []); assert.equal(old.final, null); assert.equal(old.savedId, null); assert.equal(composeDraftOutput(old).negative, 'Keep negative');
  addDraftMaterial(old, { sourceType: 'colors', sourceId: 'blue', text: 'Blue.', strength: 'hint' }); finalizeDraft(old);
  const flat = normalizePromptsState({ draft: { positive: 'Original', negative: 'Keep negative', materials: old.materials, final: old.final, savedId: 'saved' } }).draft;
  assert.deepEqual(flat.materials, old.materials); assert.deepEqual(flat.final, old.final); assert.equal(flat.savedId, 'saved'); assert.equal(finalIsStale(flat), false);
});

test('portable Saved ID conflicts remap editing links so imported drafts cannot overwrite an unrelated Saved prompt', async t => {
  const f = await fixture(t), first = await f.call('GET', 'state');
  first.state.saved = [{ id: 'same-id', ...createDraft({ positive: 'Local work', savedId: 'same-id' }) }];
  const local = await f.call('PUT', 'state', first);
  const importedDraft = createDraft({ positive: 'Imported work', savedId: 'same-id' });
  addDraftMaterial(importedDraft, { sourceType: 'styles', sourceId: 'imported-style', text: 'Imported material.' }); finalizeDraft(importedDraft);
  const document = portable(normalizePromptsState({ draft: importedDraft, saved: [{ id: 'same-id', ...structuredClone(importedDraft) }], retainedDrafts: [{ id: 'held', draft: structuredClone(importedDraft) }] }));
  const merged = await f.call('POST', 'import', { document });
  assert.deepEqual(merged.state.saved[0], local.state.saved[0]);
  const newSaved = merged.state.saved.find(item => item.id !== 'same-id'); assert.ok(newSaved);
  assert.equal(merged.state.draft.savedId, newSaved.id); assert.equal(merged.state.retainedDrafts[0].draft.savedId, newSaved.id); assert.equal(newSaved.savedId, newSaved.id);
  assert.deepEqual(merged.state.draft.final, importedDraft.final); assert.deepEqual(merged.state.draft.materials, importedDraft.materials);
});

test('Saved selection distinguishes Draft from Final across restart and export without deleting either version', async t => {
  const f = await fixture(t), first = await f.call('GET', 'state');
  const draft = createDraft({ positive: 'Current draft.' }); finalizeDraft(draft, { text: 'Different final.' });
  first.state.draft = draft;
  first.state.saved = [{ id: 'saved-draft', ...structuredClone(draft), savedId: 'saved-draft', savedView: 'draft' }, { id: 'saved-final', ...structuredClone(draft), savedId: 'saved-final', savedView: 'final' }];
  const written = await f.call('PUT', 'state', first); await f.restart(); assert.deepEqual(await f.call('GET', 'state'), written);
  const other = await fixture(t), imported = await other.call('POST', 'import', { document: await f.call('GET', 'export') });
  assert.deepEqual(imported.state.saved.map(item => item.savedView), ['draft','final']);
  for (const item of imported.state.saved) { assert.equal(composeDraftOutput(item).positive, 'Current draft.'); assert.equal(item.final.text, 'Different final.'); }
  const legacy = structuredClone(draft); delete legacy.savedView;
  assert.equal(normalizePromptsState({ draft: legacy }).draft.savedView, 'final', 'missing legacy selection follows the previous Final-first presentation');
  assert.equal(normalizePromptsState({ draft: { positive: 'Old draft.' } }).draft.savedView, 'draft');
});
