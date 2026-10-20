import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { videoFixtureSchemas } from './helpers/comfy-video-fixture.mjs';
import { h3FixtureChoices, h3FixtureModels } from './helpers/comfy-video-h3-fixture.mjs';
import { h3RefFixtureSchemas } from './helpers/comfy-video-h3-ref-fixture.mjs';
import { selectVideoModelChoice, videoModelChoices, videoModelFields, videoComposerCatalog, videoComposerModelRecipes, videoComposerInputModes, videoComposerRecipeForMode } from '../src/composer-video-models.js';

const recipes = () => inspectVideoCatalog({ schemas: videoFixtureSchemas() }).recipes;
const recipe = family => recipes().find(item => item.family === family);
const settings = item => ({ models: { ...item.defaults.models }, generateAudio: item.defaults.generateAudio });

test('missing H3 audio weights cannot advertise a ready audio preset or current selection', () => {
  const schemas = h3RefFixtureSchemas();
  h3FixtureChoices(schemas, 'VAELoader', 'vae_name', [h3FixtureModels.vae]);
  for (const item of inspectVideoCatalog({ schemas }).recipes.filter(item => item.family === 'h3')) {
    const draft = { ...settings(item), models: { ...item.defaults.models, audioVae: h3FixtureModels.audioVae } };
    const result = videoModelChoices(item, draft);
    assert.equal(result.current.ready, false);
    assert.equal(result.current.status, 'unavailable');
    assert.ok(result.current.missingFields.includes('audioVae'));
    assert.equal(result.choices[0].ready, false);
    assert.equal(selectVideoModelChoice(item, draft, 'catalog-default'), null);
    assert.equal(videoModelChoices(item, { ...draft, generateAudio: false }).current.ready, true);
  }
});

test('single Video Composer retains native Ref2VA while one H3 model option exposes text, image and reference inputs', () => {
  const catalog = { recipes: recipes(), options: { loras: ['scene.safetensors'] } };
  const snapshot = structuredClone(catalog), result = videoComposerCatalog(catalog);
  assert.deepEqual(result.recipes.map(item => item.id), catalog.recipes.map(item => item.id));
  assert.notEqual(result.recipes, catalog.recipes);
  const modelOptions = videoComposerModelRecipes(result), fl = result.recipes.find(item => item.id === 'minimax-h3'), ref = result.recipes.find(item => item.id === 'minimax-h3-ref2va');
  assert.ok(modelOptions.includes(fl)); assert.ok(!modelOptions.includes(ref));
  assert.equal(modelOptions.filter(item => item.family === 'h3').length, 1);
  for (const selected of [fl, ref]) {
    assert.deepEqual(videoComposerInputModes(selected, result), ['text', 'image', 'reference']);
    for (const mode of ['text', 'image']) assert.equal(videoComposerRecipeForMode(selected, mode, result), fl);
    assert.equal(videoComposerRecipeForMode(selected, 'reference', result), ref);
    assert.equal(videoComposerRecipeForMode(selected, 'unsupported', result), undefined);
  }
  assert.equal(result.options, catalog.options); assert.deepEqual(catalog, snapshot, 'Reading input/model choices must not modify the shared catalog.');
});

test('input modes and model options do not invent a missing H3 recipe or alter other model families', () => {
  const catalog = { recipes: recipes() }, fl = catalog.recipes.find(item => item.id === 'minimax-h3'), ref = catalog.recipes.find(item => item.id === 'minimax-h3-ref2va');
  const onlyFl = { recipes: [fl] }, onlyRef = { recipes: [ref] };
  assert.deepEqual(videoComposerInputModes(fl, onlyFl), ['text', 'image']);
  assert.equal(videoComposerRecipeForMode(fl, 'reference', onlyFl), undefined);
  assert.deepEqual(videoComposerModelRecipes(onlyRef), [ref]);
  assert.deepEqual(videoComposerInputModes(ref, onlyRef), ['reference']);
  assert.equal(videoComposerRecipeForMode(ref, 'image', onlyRef), undefined);
  for (const item of catalog.recipes.filter(item => item.family !== 'h3')) {
    assert.deepEqual(videoComposerInputModes(item, catalog), item.modes);
    for (const mode of item.modes) assert.equal(videoComposerRecipeForMode(item, mode, catalog), item);
  }
});

for (const family of ['wan22', 'ltx23']) test(`${family}: installed catalog defaults form one easy preset`, () => {
  const item = recipe(family), draft = settings(item), snapshot = structuredClone(item);
  const result = videoModelChoices(item, draft);
  assert.equal(result.selectedId, 'catalog-default'); assert.equal(result.matchesPreset, true);
  assert.equal(result.choices[0].kind, 'catalog'); assert.equal(result.choices[0].ready, true);
  assert.deepEqual(selectVideoModelChoice(item, draft, 'catalog-default'), item.defaults.models);
  assert.deepEqual(item, snapshot, 'Reading choices must not mutate the live catalog.');
});

for (const id of ['wan22', 'ltx23']) test(`${id}: a known profile id supports older UI catalogs without family`, () => {
  const item = recipe(id); item.id = id; delete item.family;
  const draft = settings(item), result = videoModelChoices(item, draft);
  assert.equal(result.selectedId, 'catalog-default'); assert.equal(result.current.ready, true);
  assert.deepEqual(selectVideoModelChoice(item, draft, 'catalog-default'), item.defaults.models);
});

test('missing family does not infer arbitrary ids or replace an explicitly unknown family', () => {
  for (const extra of [{ id: 'wan22-custom' }, { id: 'ltx23-other' }, { id: 'ltx23', family: 'future' }]) {
    const item = recipe('ltx23'); delete item.family; Object.assign(item, extra);
    assert.deepEqual(videoModelFields(item), []);
    assert.equal(videoModelChoices(item, settings(item)).current.ready, false);
  }
});

test('filename suggestions never become a replacement for absent catalog defaults', () => {
  const item = recipe('wan22'); item.defaults.models.primary = ''; item.defaults.models.secondary = '';
  item.models.primary.push('wan22-custom-high.safetensors'); item.models.secondary.push('wan22-custom-low.safetensors');
  item.suggestedModels = ['wan22-custom-high.safetensors', 'wan22-custom-low.safetensors'];
  const result = videoModelChoices(item, { models: {} });
  assert.equal(result.choices[0].ready, false); assert.deepEqual(result.choices[0].missingFields, ['primary', 'secondary']);
  assert.equal(selectVideoModelChoice(item, {}, 'catalog-default'), null);
});

test('a custom installed combination stays a separate current selection', () => {
  const item = recipe('wan22'), draft = settings(item);
  item.models.primary.push('custom-high.safetensors'); item.models.secondary.push('custom-low.safetensors');
  draft.models.primary = 'custom-high.safetensors'; draft.models.secondary = 'custom-low.safetensors';
  const before = structuredClone(draft), result = videoModelChoices(item, draft);
  assert.equal(result.selectedId, 'current'); assert.equal(result.current.ready, true); assert.equal(result.matchesPreset, false);
  assert.deepEqual(selectVideoModelChoice(item, draft, 'current'), draft.models);
  assert.deepEqual(draft, before);
  assert.equal(Object.hasOwn(result.current, 'verified'), false, 'Installed files do not establish custom compatibility.');
});

test('refresh reports a removed manual file without silently choosing another file', () => {
  const item = recipe('wan22'), draft = settings(item), original = structuredClone(draft.models);
  item.models.primary = item.models.primary.filter(name => name !== draft.models.primary);
  const result = videoModelChoices(item, draft);
  assert.equal(result.current.ready, false); assert.deepEqual(result.current.missingFields, ['primary']);
  assert.equal(selectVideoModelChoice(item, draft, result.selectedId), null);
  assert.deepEqual(draft.models, original);
});

test('uninstalled catalog defaults are not a ready or selectable preset', () => {
  const item = recipe('ltx23'); item.defaults.models.primary = 'not-installed.safetensors';
  assert.equal(videoModelChoices(item, settings(item)).choices[0].ready, false);
  assert.equal(selectVideoModelChoice(item, settings(item), 'catalog-default'), null);
});

test('silent LTX selections do not require or compare the audio VAE', () => {
  const item = recipe('ltx23'), draft = settings(item); draft.generateAudio = false; draft.models.audioVae = '';
  item.models.audioVaes = [];
  const result = videoModelChoices(item, draft);
  assert.equal(result.matchesPreset, true); assert.equal(result.current.ready, true);
  assert.ok(!videoModelFields(item, draft).includes('audioVae'));
});

test('LTX audio selections require an installed audio VAE and native audio support', () => {
  const item = recipe('ltx23'), draft = settings(item); draft.models.audioVae = '';
  assert.deepEqual(videoModelChoices(item, draft).current.missingFields, ['audioVae']);
  item.audioSupport = { available: false, reason: 'Audio nodes are unavailable.' };
  const result = videoModelChoices(item, settings(item));
  assert.equal(result.current.status, 'unavailable'); assert.equal(result.current.reason, 'Audio nodes are unavailable.');
  assert.equal(selectVideoModelChoice(item, settings(item), 'catalog-default'), null);
});

test('Wan cannot use the same file for both noise experts', () => {
  const item = recipe('wan22'), draft = settings(item); draft.models.secondary = draft.models.primary;
  item.models.secondary.push(draft.models.primary);
  const result = videoModelChoices(item, draft);
  assert.equal(result.current.ready, false); assert.deepEqual(result.current.conflictingFields, ['primary', 'secondary']);
});

test('an unavailable profile remains unavailable even when every model file exists', () => {
  const item = recipe('wan22'); item.available = false; item.reason = 'Update ComfyUI: WanImageToVideo.';
  const result = videoModelChoices(item, settings(item));
  assert.equal(result.current.status, 'unavailable'); assert.equal(result.current.reason, item.reason);
  assert.equal(selectVideoModelChoice(item, settings(item), 'catalog-default'), null);
});

test('unknown and absent profiles expose no ready preset', () => {
  for (const item of [undefined, {}, { family: 'future', available: true, models: {}, defaults: {} }]) {
    const result = videoModelChoices(item);
    assert.equal(result.current.ready, false); assert.equal(result.choices[0].ready, false);
    assert.equal(selectVideoModelChoice(item, {}, 'catalog-default'), null);
    assert.equal(selectVideoModelChoice(item, {}, 'unknown'), null);
  }
});

test('choice results cannot mutate the source draft or subsequent inspection', () => {
  const item = recipe('wan22'), draft = settings(item), selected = selectVideoModelChoice(item, draft, 'catalog-default');
  selected.primary = 'changed';
  const result = videoModelChoices(item, draft); result.current.models.primary = 'changed-again';
  assert.equal(draft.models.primary, item.defaults.models.primary);
  assert.equal(videoModelChoices(item, draft).current.models.primary, item.defaults.models.primary);
});

test('H3 Base uses its native three model roles and adds audio VAE only for sound', () => {
  const models={primary:'h3.safetensors',textEncoder:'gemma-h3.safetensors',vae:'h3-video-vae.safetensors',audioVae:'h3-audio-vae.safetensors'};
  const item={id:'minimax-h3',family:'h3',available:true,models:{primary:[models.primary],textEncoders:[models.textEncoder],vaes:[models.vae],audioVaes:[]},defaults:{models},audioSupport:{available:true}};
  const silent={models:{...models,audioVae:''},generateAudio:false};
  assert.deepEqual(videoModelFields(item,silent),['primary','textEncoder','vae']);
  assert.equal(videoModelChoices(item,silent).current.ready,true);
  const audio={...silent,generateAudio:true};
  assert.deepEqual(videoModelChoices(item,audio).current.missingFields,['audioVae']);
  item.models.audioVaes=[models.audioVae];audio.models.audioVae=models.audioVae;
  assert.equal(videoModelChoices(item,audio).current.ready,true);
  item.audioSupport.available=false;
  assert.equal(videoModelChoices(item,audio).current.ready,false);
  assert.equal(videoModelChoices(item,silent).current.ready,true);
  delete item.family;assert.deepEqual(videoModelFields(item,silent),['primary','textEncoder','vae']);
});

test('known Ref2VA catalogs without family retain H3 model roles when restored', () => {
  const item = recipes().find(recipe => recipe.id === 'minimax-h3-ref2va');
  delete item.family;
  assert.deepEqual(videoModelFields(item, { generateAudio: false }), ['primary', 'textEncoder', 'vae']);
  assert.deepEqual(videoModelFields(item, { generateAudio: true }), ['primary', 'textEncoder', 'vae', 'audioVae']);
  item.family = 'future';
  assert.deepEqual(videoModelFields(item, { generateAudio: true }), [], 'An explicitly unknown family must not be overridden by the fallback.');
});
