import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePrompt, renderPrompt, rebuildPrompt, reconcilePrompt, reconcileEnabledPrompt, insertMaterial, createDraft, switchFormat, draftOutput, weightText, replaceDraftChannel, openImportedDraft, activateRetainedDraft, draftHasContent, RETAINED_DRAFT_LIMIT, composeDraftOutput, addDraftMaterial, updateDraftMaterial, toggleDraftMaterial, removeDraftMaterial, finalizeDraft, finalIsStale, draftSourceSignature, PROMPT_TEXT_LIMIT } from '../src/prompts-core.js';

test('Tags preserve exact punctuation and do not split nested, escaped or quoted commas', () => {
  const text = '  portrait, (red, blue:1.2), <lora:name:0.8>, "two, words", woman\'s hair, escaped\\,comma, ,  ';
  const parsed = parsePrompt(text, 'tags');
  assert.equal(parsed.units.length, 6); assert.equal(renderPrompt(parsed), text);
  assert.deepEqual(parsed.diagnostics, ['emptySegments']);
  const malformed = parsePrompt('portrait, (unfinished, other', 'tags');
  assert.equal(malformed.units.length, 1); assert.equal(malformed.units[0].kind, 'raw');
  assert.equal(renderPrompt(malformed), 'portrait, (unfinished, other');
});

test('editing enabled Tags preserves parked text, provenance and duplicate identities without resurrecting off units', () => {
  const parsed=insertMaterial(parsePrompt('same, same, other','tags'),'style',{sourceType:'styles',sourceId:'style-1',name:'Style'});
  parsed.units[0].enabled=false;parsed.units[3].enabled=false;
  const disabled=structuredClone([parsed.units[0],parsed.units[3]]),enabledId=parsed.units[1].id;
  const edited=reconcileEnabledPrompt(parsed,' same, added, other  ');
  assert.equal(renderPrompt(edited),' same, added, other  ');assert.equal(edited.units[0].id,enabledId);
  assert.deepEqual(edited.units.slice(-2),disabled);assert.equal(parsed.units.length,4,'the old state remains undoable');
  const explicitlyAdded=reconcileEnabledPrompt(edited,'same, style, other');
  assert.equal(renderPrompt(explicitlyAdded),'same, style, other');assert.equal(explicitlyAdded.units.find(u=>u.text==='style'&&u.enabled).provenance,null,'typing a duplicate does not consume the parked material');
  assert.deepEqual(explicitlyAdded.units.filter(u=>!u.enabled),disabled);
  const cleared=reconcileEnabledPrompt(edited,'');assert.equal(renderPrompt(cleared),'');assert.deepEqual(cleared.units,disabled);
  cleared.units[0].enabled=true;assert.equal(renderPrompt(cleared),'same','reenabling after a cleared source has no generated leading comma');
});

test('Natural source edits and explicit Tags parsing preserve disabled material and original snapshots', () => {
  const parsed=insertMaterial(parsePrompt('Scene.'),'Lighting.',{sourceType:'styles',sourceId:'lighting',name:'Lighting'});parsed.units[0].enabled=false;
  const edited=reconcileEnabledPrompt(parsed,'Cool lighting.');assert.equal(renderPrompt(edited),'Cool lighting.');assert.equal(edited.units[0].id,parsed.units[1].id);assert.equal(edited.units[0].provenance.insertedText,'Lighting.');assert.deepEqual(edited.units[1],parsed.units[0]);
  const draft=createDraft({positive:'first, second'});switchFormat(draft,'tags');let tags=draft.variants.tags.positive;tags=insertMaterial(tags,'parked',{sourceType:'library',sourceId:'parked'});tags.units[1].enabled=false;
  const split=reconcileEnabledPrompt(tags,renderPrompt(tags),{reparse:true});assert.equal(renderPrompt(split),'first, second');assert.equal(split.units.filter(u=>u.enabled).length,2);assert.deepEqual(split.units.at(-1),tags.units[1]);
});

test('phrase replacement changes only the chosen channel and retains independent format and handoff context', () => {
  const draft=createDraft({title:'Working',positive:'Natural scene',negative:'Natural negative',source:'image.png',sourceSnapshot:{source:'image.png',positive:'Original positive',negative:'Original negative',reference:null}});switchFormat(draft,'tags');draft.variants.tags.positive=parsePrompt('tag, other','tags');
  const next=replaceDraftChannel(draft,'  watermark, signature ',{channel:'negative',authoringFormat:'tags',sourceType:'library',sourceId:'phrase',name:'No signature'});
  assert.deepEqual(next.variants.natural,draft.variants.natural);assert.deepEqual(next.variants.tags.positive,draft.variants.tags.positive);assert.deepEqual(next.sourceSnapshot,draft.sourceSnapshot);assert.equal(next.title,'Working');assert.equal(draftOutput(next).negative,'  watermark, signature ');assert.equal(next.variants.tags.negative.units[0].provenance.sourceId,'phrase');
  assert.throws(()=>replaceDraftChannel(draft,'wrong',{channel:'negative',authoringFormat:'natural'}),/Switch/);assert.equal(draftOutput(draft).negative,'Natural negative');
});

test('source handoff retains edited drafts separately, reopens the same source, and refuses capacity without deleting work', () => {
  const original=createDraft({positive:'parked original'});original.variants.natural.positive.units[0].enabled=false;assert.equal(draftHasContent(original),true);
  let state={draft:original,retainedDrafts:[],saved:[]};const input={source:'image.png',positive:'Image positive',negative:'Image negative',sourceReference:{type:'gallery',id:'image-id'}};
  state=openImportedDraft(state,input);assert.equal(state.retainedDrafts.length,1);assert.deepEqual(state.saved,[]);assert.deepEqual(state.draft.sourceSnapshot.reference,input.sourceReference);
  const heldId=state.retainedDrafts[0].id;state.draft.variants.natural.positive=reconcileEnabledPrompt(state.draft.variants.natural.positive,'Edited from image');
  state=activateRetainedDraft(state,heldId);assert.equal(renderPrompt(state.draft.variants.natural.positive),'');assert.deepEqual(state.draft,original);
  state=openImportedDraft(state,input);assert.equal(draftOutput(state.draft).positive,'Edited from image');assert.equal(state.draft.sourceSnapshot.positive,'Image positive');assert.equal(openImportedDraft(state,input),state,'same active source is a no-op');
  for(let n=state.retainedDrafts.length;n<RETAINED_DRAFT_LIMIT;n++)state=openImportedDraft(state,{source:'another'+n,positive:'prompt'+n});
  const before=structuredClone(state);assert.throws(()=>openImportedDraft(state,{source:'full',positive:'not opened'}),error=>error.code==='draft_limit');assert.deepEqual(state,before);
});
test('disabling, selecting, rearranging and deleting preserve deliberate output semantics', () => {
  const parsed = parsePrompt('  a,  b,\nc  ', 'tags');
  parsed.units[1].enabled = false;
  assert.equal(renderPrompt(parsed), '  a, c  ');
  assert.equal(renderPrompt(parsed, { all: true }), '  a,  b,\nc  ');
  assert.equal(renderPrompt(parsed, { selected: parsed.units.map(u => u.id) }), 'a,  b,\nc');
  const reordered = rebuildPrompt(parsed, [parsed.units[2], parsed.units[0], parsed.units[1]]);
  assert.equal(renderPrompt(reordered), '  c, a  ');
  assert.equal(renderPrompt(rebuildPrompt(parsed, [], {})), '');
  const clean = rebuildPrompt(parsed, parsed.units, { clean: true });
  assert.equal(renderPrompt(clean), 'a, c');
});
test('material insertion snapshots provenance and format variants stay independent', () => {
  const draft = createDraft({ positive: 'A quiet room.', negative: 'text', source: 'image.png' });
  draft.variants.natural.positive = insertMaterial(draft.variants.natural.positive, 'Warm light.', { sourceType: 'style', sourceId: 'one', name: 'Warm' });
  const added = draft.variants.natural.positive.units[1];
  assert.equal(added.provenance.insertedText, 'Warm light.');
  switchFormat(draft, 'tags');
  assert.equal(draft.variants.tags.positive.units[0].kind, 'raw');
  assert.equal(draftOutput(draft).positive, 'A quiet room.\nWarm light.');
  draft.variants.tags.positive.units[0].text = 'new tag';
  switchFormat(draft, 'natural');
  assert.equal(draftOutput(draft).positive, 'A quiet room.\nWarm light.');
  assert.equal(draftOutput(draft).negative, 'text');
});
test('source reconciliation retains unchanged disabled units and weights do not rewrite LoRA syntax', () => {
  const parsed = parsePrompt('a, b', 'tags'); parsed.units[0].enabled = false;
  const next = reconcilePrompt(parsed, 'a, b, new');
  assert.equal(next.units[0].id, parsed.units[0].id); assert.equal(next.units[0].enabled, false);
  assert.equal(renderPrompt(next), 'b, new');
  assert.equal(weightText('portrait', .1), '(portrait:1.1)');
  assert.equal(weightText('(portrait:1.1)', -.1), 'portrait');
  assert.equal(weightText('<lora:name:0.8>', .1), '<lora:name:0.8>');
  assert.equal(weightText('(nested (group):1.2)', .1), '(nested (group):1.2)');
  const natural = insertMaterial(parsePrompt('Room.'), 'Warm light.', { name: 'Warm', sourceType: 'style' });
  natural.units[0].enabled = false;
  const edited = reconcilePrompt(natural, 'Room.\nCool light.');
  assert.equal(edited.units.length, 2); assert.equal(edited.units[0].enabled, false);
  assert.equal(edited.units[1].provenance.insertedText, 'Warm light.');
  assert.equal(renderPrompt(edited), 'Cool light.');
});

test('Compose materials can be combined and removed without deleting matching words from the base or final', () => {
  const draft = createDraft({ positive: 'Warm light. A room.', negative: 'legacy negative' });
  const base = structuredClone(draft.variants);
  addDraftMaterial(draft, { sourceType: 'styles', sourceId: 'warm', name: 'Warm', text: 'Warm light.' });
  const instance = draft.materials[0].id;
  addDraftMaterial(draft, { sourceType: 'styles', sourceId: 'warm', name: 'Duplicate', text: 'Changed catalog text.' });
  assert.equal(draft.materials.length, 1); assert.equal(draft.materials[0].id, instance);
  assert.equal(composeDraftOutput(draft).positive, 'Warm light. A room.\nWarm light.');
  assert.equal(composeDraftOutput(draft).negative, 'legacy negative'); assert.deepEqual(draft.variants, base);
  finalizeDraft(draft, { text: 'A room bathed in warm light.' }); const final = structuredClone(draft.final);
  removeDraftMaterial(draft, instance);
  assert.equal(composeDraftOutput(draft).positive, 'Warm light. A room.'); assert.deepEqual(draft.variants, base);
  assert.deepEqual(draft.final, final); assert.equal(finalIsStale(draft), true);
});

test('Final snapshots track assembled input and format, not titles or edits to the final itself', () => {
  const draft = createDraft({ positive: 'Room.' });
  assert.deepEqual(draft.materials, []); assert.equal(draft.final, null); assert.equal(draft.savedId, null); assert.equal(draft.savedView, 'draft'); assert.equal(finalIsStale(draft), false);
  addDraftMaterial(draft, { sourceType: 'colors', sourceId: 'blue', name: 'Blue', text: 'Cool blue.', strength: 'blend' });
  const instance = draft.materials[0].id; finalizeDraft(draft);
  const signature = draftSourceSignature(draft); assert.equal(draft.final.text, 'Room.\nCool blue.'); assert.equal(finalIsStale(draft), false);
  draft.title = 'Renamed'; draft.final.text = 'Personally polished final.';
  assert.equal(draftSourceSignature(draft), signature); assert.equal(finalIsStale(draft), false);
  toggleDraftMaterial(draft, instance); assert.equal(composeDraftOutput(draft).positive, 'Room.'); assert.equal(finalIsStale(draft), true);
  toggleDraftMaterial(draft, instance, true); assert.equal(finalIsStale(draft), false);
  updateDraftMaterial(draft, instance, { text: 'Strong blue.', strength: 'theme' }); assert.equal(finalIsStale(draft), true);
  assert.equal(draft.final.text, 'Personally polished final.'); finalizeDraft(draft); assert.equal(finalIsStale(draft), false);
  switchFormat(draft, 'tags'); assert.equal(finalIsStale(draft), true);
  assert.equal(composeDraftOutput(draft).positive, 'Room., Strong blue.', 'a format mismatch does not silently hide selected materials');
  assert.equal(draft.final.text, 'Room.\nStrong blue.');
});

test('material and final-only working drafts are retained, and invalid material edits are atomic', () => {
  const draft = createDraft();
  addDraftMaterial(draft, { sourceType: 'styles', sourceId: 'one', name: 'Only material', text: 'Material.', enabled: false });
  assert.equal(draftHasContent(draft), true);
  const state = openImportedDraft({ draft, retainedDrafts: [] }, { positive: 'AI rewrite', source: 'AI' });
  assert.deepEqual(state.retainedDrafts[0].draft, draft); assert.deepEqual(state.draft.materials, []);
  const finalOnly = createDraft(); finalizeDraft(finalOnly, { text: 'Saved result.' }); assert.equal(draftHasContent(finalOnly), true);
  const before = structuredClone(draft);
  assert.throws(() => updateDraftMaterial(draft, draft.materials[0].id, { enabled: 'yes' }), /enabled/); assert.deepEqual(draft, before);
  assert.throws(() => addDraftMaterial(draft, { sourceType: 'colors', sourceId: 'oversized', text: 'x'.repeat(PROMPT_TEXT_LIMIT), enabled: false }), /too large/); assert.deepEqual(draft, before);
  const withBase = createDraft({ positive: 'x'.repeat(PROMPT_TEXT_LIMIT) });
  assert.throws(() => addDraftMaterial(withBase, { sourceType: 'styles', sourceId: 'overflow', text: 'x' }), /assembled/); assert.deepEqual(withBase.materials, []);
});
