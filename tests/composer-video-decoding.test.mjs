import assert from 'node:assert/strict';
import test from 'node:test';
import { videoDecodingSelection, selectVideoDecodingProfile } from '../src/composer-video-decoding.js';
import { restoreVideoDraft } from '../src/composer-video.js';
import { videoModelChoices, videoModelFields } from '../src/composer-video-models.js';

const fastId = 'lightvae-lite-int8';
const decoder = 'LightVAE\\lightvae-lite-h3-decoder-int8-convrot.safetensors';
const alternate = 'Custom\\lightvae-lite-h3-decoder-int8-convrot.safetensors';
const models = { primary: 'h3.safetensors', secondary: '', textEncoder: 'h3-text.safetensors', projection: '', vae: 'h3-video-vae.safetensors', audioVae: '', videoDecoder: decoder };
const recipe = (installed = true) => ({ id: 'minimax-h3', family: 'h3', available: true,
  models: { primary: [models.primary], textEncoders: [models.textEncoder], vaes: [models.vae], videoDecoders: installed ? [decoder, alternate] : [] },
  defaults: { models: { ...models, videoDecoder: installed ? decoder : '' } },
  decodingProfiles: [{ id: 'standard', available: true }, { id: fastId, available: installed }] });

test('legacy drafts restore standard decoding while saved exact and unknown decoder choices remain intact', () => {
  assert.equal(restoreVideoDraft({ recipeId: 'minimax-h3' }).decodingProfileId, 'standard');
  assert.equal(restoreVideoDraft({ recipeId: 'minimax-h3' }).models.videoDecoder, '');
  for (const decodingProfileId of [fastId, 'future-decoder-profile']) {
    const saved = { recipeId: 'minimax-h3', decodingProfileId, models: { ...models, videoDecoder: alternate }, prompt: 'Keep this scene.', seed: 123 };
    const snapshot = structuredClone(saved), restored = restoreVideoDraft(saved, recipe(false));
    assert.equal(restored.decodingProfileId, decodingProfileId); assert.equal(restored.models.videoDecoder, alternate);
    assert.equal(restored.models.vae, models.vae); assert.equal(restored.seed, 123); assert.deepEqual(saved, snapshot);
  }
  assert.equal(restoreVideoDraft({ decodingProfileId: 42 }).decodingProfileId, 'standard');
});

test('standard selection is supported without LightVAE and ignores its unused saved file', () => {
  const current = { decodingProfileId: 'standard', models: { ...models, videoDecoder: 'Missing/old-decoder.safetensors' } };
  const selection = videoDecodingSelection(recipe(false), current);
  assert.equal(selection.supported, true); assert.equal(selection.fast, false); assert.equal(selection.missing, false);
  assert.deepEqual(videoModelFields(recipe(false), current), ['primary', 'textEncoder', 'vae']);
  assert.equal(videoModelChoices(recipe(false), current).current.ready, true);
});

test('deliberate fast selection uses the installed exact default and preserves other settings', () => {
  const current = { models: { ...models, videoDecoder: '' }, prompt: 'Keep my motion.', steps: 4, samplingProfileId: 'my-sampling', generateAudio: false };
  const before = structuredClone(current), next = selectVideoDecodingProfile(recipe(), current, fastId);
  assert.equal(next.decodingProfileId, fastId); assert.equal(next.models.videoDecoder, decoder);
  assert.equal(next.models.vae, models.vae); assert.equal(next.prompt, current.prompt); assert.equal(next.steps, 4);
  assert.equal(next.samplingProfileId, current.samplingProfileId); assert.equal(next.generateAudio, false); assert.deepEqual(current, before);
  next.models.vae = 'Changed'; assert.equal(current.models.vae, models.vae);
});

test('fast selection retains an exact saved decoder and reports its absence without selecting another file', () => {
  const current = { decodingProfileId: fastId, models: { ...models, videoDecoder: alternate } };
  assert.equal(selectVideoDecodingProfile(recipe(), current, fastId).models.videoDecoder, alternate);
  const onlyDefault = recipe(); onlyDefault.models.videoDecoders = [decoder];
  const selection = videoDecodingSelection(onlyDefault, current);
  assert.equal(selection.supported, true); assert.equal(selection.missing, true);
  const choices = videoModelChoices(onlyDefault, current);
  assert.equal(choices.current.ready, false); assert.deepEqual(choices.current.missingFields, ['videoDecoder']);
  assert.equal(current.models.videoDecoder, alternate);
});

test('an unavailable fast option can be chosen for preparation but cannot become ready without its file', () => {
  const missingRecipe = recipe(false), current = { models: { ...models, videoDecoder: '' } };
  const next = selectVideoDecodingProfile(missingRecipe, current, fastId);
  assert.equal(next.decodingProfileId, fastId); assert.equal(next.models.videoDecoder, '');
  assert.equal(videoDecodingSelection(missingRecipe, next).missing, true);
  assert.deepEqual(videoModelChoices(missingRecipe, next).current.missingFields, ['videoDecoder']);
  assert.equal(videoModelChoices(missingRecipe, next).current.ready, false);
  const standard = selectVideoDecodingProfile(missingRecipe, next, 'standard');
  assert.equal(videoModelChoices(missingRecipe, standard).current.ready, true);
});

test('unknown saved decoding profiles stay unsupported and do not silently fall back', () => {
  const current = { decodingProfileId: 'unknown-saved-profile', models: { ...models } };
  const selected = videoDecodingSelection(recipe(), current);
  assert.equal(selected.id, current.decodingProfileId); assert.equal(selected.supported, false);
  assert.equal(videoModelChoices(recipe(), current).current.ready, false);
  assert.equal(selectVideoDecodingProfile(recipe(), current, 'unknown-saved-profile'), null);
});

test('other video model families cannot select the H3 fast decoding option', () => {
  const item = { ...recipe(), id: 'ltx23', family: 'ltx23', decodingProfiles: [] };
  const current = { decodingProfileId: fastId, models: { ...models } };
  assert.equal(videoDecodingSelection(item, current).supported, false);
  assert.equal(selectVideoDecodingProfile(item, current, fastId), null);
  assert.equal(videoModelFields(item, current).includes('videoDecoder'), false);
});
