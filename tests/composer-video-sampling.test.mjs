import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectVideoCatalog, normalizeVideoSettings } from '../backend/comfy-video-workflow.mjs';
import { samplingLoraMatches, samplingProfileLoras } from '../src/composer-video-sampling.js';
import { h3FixtureChoices } from './helpers/comfy-video-h3-fixture.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings, refTurboFile } from './helpers/comfy-video-h3-ref-fixture.mjs';

const turboId = 'lightx2v-ref2va-4step';
const fileName = refTurboFile.split('/').at(-1);
const installedFiles = [`Accelerators/Ref2VA/${fileName}`, `Video/production/${fileName}`];
const styleNames = ['Styles/soft-light.safetensors', 'turbo/styles/film-grain.safetensors'];
const clone = value => structuredClone(value);
const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
function catalog({ files = installedFiles, shift = true, styles = styleNames } = {}) {
  const schemas = h3RefFixtureSchemas();
  for (const node of ['LoraLoader', 'LoraLoaderModelOnly']) h3FixtureChoices(schemas, node, 'lora_name', [...styles, ...files]);
  if (!shift) delete schemas.MiniMaxH3SigmaShift;
  const recipe = inspectVideoCatalog({ schemas }).recipes.find(item => item.id === 'minimax-h3-ref2va');
  return { schemas, recipe, profile: recipe.samplingProfiles.find(item => item.id === turboId) };
}
const styleRows = () => [
  { name: styleNames[0], strengthModel: .75, strengthClip: .25, phase: 'both' },
  { name: styleNames[1], strengthModel: -.4, strengthClip: .9, phase: 'both' },
];
const dedicated = name => ({ name, strengthModel: 1, strengthClip: 0, phase: 'both' });

test('sampling profile connects the installed full catalog path and produces backend-valid dedicated weights', () => {
  const { schemas, recipe, profile } = catalog(), rows = styleRows();
  const before = clone({ recipe, rows }); freeze(recipe); freeze(rows);
  assert.deepEqual(profile.matchingLoras, installedFiles);
  const result = samplingProfileLoras(recipe, rows, turboId);
  assert.deepEqual(result, [dedicated(installedFiles[0]), ...before.rows]);
  assert.notEqual(result[0].name, fileName, 'The installed subfolder is part of the executable file identity.');
  const normalized = normalizeVideoSettings(h3RefFixtureSettings({ samplingProfileId: turboId, loras: result }), schemas);
  assert.deepEqual(normalized.loras, result);
  assert.deepEqual({ recipe, rows }, before);
});

test('sampling profile retains an existing installed matching path instead of replacing it with the first catalog file', () => {
  const { recipe } = catalog();
  const rows = [styleRows()[0], dedicated(installedFiles[1]), styleRows()[1]], before = clone(rows);
  freeze(recipe); freeze(rows);
  const result = samplingProfileLoras(recipe, rows, turboId);
  assert.deepEqual(result, [dedicated(installedFiles[1]), before[0], before[2]]);
  assert.deepEqual(rows, before);
});

test('sampling profile repairs hidden text weight, model weight and phase while deduplicating only its dedicated accelerator', () => {
  const { recipe } = catalog();
  const styles = styleRows(), rows = [styles[0], { name: installedFiles[1], strengthModel: .8, strengthClip: 1, phase: 'high' }, styles[1],
    { name: installedFiles[0], strengthModel: 2, strengthClip: -1, phase: 'low' }, dedicated(installedFiles[1])];
  const before = clone(rows); freeze(recipe); freeze(rows);
  const result = samplingProfileLoras(recipe, rows, turboId);
  assert.deepEqual(result, [dedicated(installedFiles[1]), styles[0], styles[1]]);
  assert.equal(result.filter(row => samplingLoraMatches(recipe.samplingProfiles[1], row)).length, 1);
  assert.deepEqual(rows, before);
});

test('sampling ownership uses the exact basename and preserves ordinary styles in turbo folders with their order, weights and phases', () => {
  const { recipe, profile } = catalog();
  const styles = [
    { name: 'H3/turbo/styles/portrait-grade.safetensors', strengthModel: .6, strengthClip: -.2, phase: 'low' },
    { name: 'Styles/turbo-lights.safetensors', strengthModel: -1.2, strengthClip: .33, phase: 'high' },
    { name: 'Styles/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors.notes.safetensors', strengthModel: .1, strengthClip: 0, phase: 'both' },
  ];
  const rows = [styles[0], dedicated(installedFiles[0]), styles[1], styles[2]], before = clone(rows);
  freeze(recipe); freeze(rows);
  assert.ok(styles.every(row => !samplingLoraMatches(profile, row)));
  assert.equal(samplingLoraMatches(profile, { name: `Windows\\Video\\${fileName.toUpperCase()}` }), true);
  assert.deepEqual(samplingProfileLoras(recipe, rows, turboId), [dedicated(installedFiles[0]), ...styles]);
  assert.deepEqual(rows, before);
  assert.equal(samplingLoraMatches({ ...profile, loraPattern: '[' }, styles[0]), false);
  assert.equal(samplingLoraMatches({ ...profile, loraRequired: false }, dedicated(installedFiles[0])), false);
});

for (const profileId of ['base', '']) test(`switching to ${profileId || 'custom'} removes only the profile-owned accelerator and leaves style rows intact`, () => {
  const { recipe } = catalog(), styles = styleRows();
  const rows = [styles[0], dedicated(installedFiles[1]), styles[1]], before = clone(rows);
  freeze(recipe); freeze(rows);
  const result = samplingProfileLoras(recipe, rows, profileId);
  assert.deepEqual(result, styles); assert.deepEqual(rows, before);
  result[0].strengthModel = 9;
  assert.equal(rows[0].strengthModel, styles[0].strengthModel, 'The returned draft rows must not alias the saved input.');
});

test('missing installed accelerator never invents a bare file name or deletes existing draft LoRAs', () => {
  const { recipe, profile } = catalog({ files: [] });
  assert.equal(profile.available, false); assert.deepEqual(profile.matchingLoras, []); assert.equal(profile.loraFileName, fileName);
  const rows = [...styleRows(), { name: `EarlierInstall/${fileName}`, strengthModel: .3, strengthClip: 1, phase: 'both' }], before = clone(rows);
  freeze(recipe); freeze(rows);
  const result = samplingProfileLoras(recipe, rows, turboId);
  assert.deepEqual(result, before); assert.notEqual(result, rows); assert.notEqual(result[0], rows[0]);
  assert.deepEqual(rows, before);
  const inconsistent = clone(recipe); inconsistent.samplingProfiles[1].available = true;
  assert.deepEqual(samplingProfileLoras(freeze(inconsistent), rows, turboId), before, 'No installed path also blocks insertion when availability metadata is incomplete.');
});

test('an unavailable profile preserves the draft even when its matching file exists but required nodes are missing', () => {
  const { recipe, profile } = catalog({ shift: false });
  assert.equal(profile.available, false); assert.ok(profile.missingNodes.includes('MiniMaxH3SigmaShift')); assert.deepEqual(profile.matchingLoras, installedFiles);
  const rows = [styleRows()[0], { name: installedFiles[1], strengthModel: .5, strengthClip: 1, phase: 'high' }], before = clone(rows);
  freeze(recipe); freeze(rows);
  assert.deepEqual(samplingProfileLoras(recipe, rows, turboId), before);
  assert.deepEqual(rows, before);
});

test('an earlier uninstalled matching path is replaced by a real installed catalog identity without losing the styles', () => {
  const { recipe } = catalog(), styles = styleRows();
  const rows = [styles[0], dedicated(`OldEnvironment/${fileName}`), styles[1]], before = clone(rows);
  freeze(recipe); freeze(rows);
  assert.deepEqual(samplingProfileLoras(recipe, rows, turboId), [dedicated(installedFiles[0]), ...styles]);
  assert.deepEqual(rows, before);
});

test('sixteen styles plus a required accelerator fail atomically; fifteen styles plus it remain valid', () => {
  const { recipe } = catalog();
  const rows = Array.from({ length: 16 }, (_, index) => ({ name: `Styles/style-${index}.safetensors`, strengthModel: index / 20, strengthClip: 0, phase: 'both' }));
  const before = clone({ recipe, rows }); freeze(recipe); freeze(rows);
  assert.throws(() => samplingProfileLoras(recipe, rows, turboId), { code: 'sampling_lora_limit' });
  assert.deepEqual({ recipe, rows }, before, 'An overflow must not drop styles or partially add an accelerator to the saved input.');
  const fits = samplingProfileLoras(recipe, rows.slice(0, 15), turboId);
  assert.equal(fits.length, 16); assert.deepEqual(fits, [dedicated(installedFiles[0]), ...before.rows.slice(0, 15)]);
  assert.deepEqual(samplingProfileLoras(recipe, rows, 'base'), before.rows);
});
