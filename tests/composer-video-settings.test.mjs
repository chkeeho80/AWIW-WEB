import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreVideoDraft, videoRecipeDraft, videoSamplingInfo } from '../src/composer-video-settings.js';

const defaults = { width: 640, height: 384, frames: 49, fps: 16, steps: 20, cfg: 3.5, memoryMode: 'balanced', models: { primary: 'default-model' } };
const h3 = { id: 'minimax-h3', family: 'h3', modes: ['text', 'image'], defaults };
const reference = { ...h3, id: 'minimax-h3-ref2va', conditioning: 'reference', modes: ['reference'] };

test('recipe switches reuse the selected model/decoder and restore cached ending-image inputs', () => {
  const draft = restoreVideoDraft({ recipeId: h3.id, mode: 'image', sourceId: 'first', lastSourceId: 'old-ending', decodingProfileId: 'lightvae-lite-int8', models: { videoDecoder: 'lightvae.safetensors' } });
  const next = videoRecipeDraft(draft, {
    id: reference.id, previousRecipe: h3, recipe: reference, models: { primary: 'chosen-model', videoDecoder: '' },
    input: { mode: 'reference', sourceId: '', lastSourceId: '', referenceSourceIds: ['reference-one'], refImageSize: 'max' },
  });
  assert.equal(next.decodingProfileId, 'lightvae-lite-int8');
  assert.equal(next.models.videoDecoder, 'lightvae.safetensors');
  assert.equal(next.models.primary, 'chosen-model');
  assert.deepEqual(next.referenceSourceIds, ['reference-one']);
  assert.equal(next.refImageSize, 'max');
  const restored = videoRecipeDraft(next, { id: h3.id, previousRecipe: reference, recipe: h3, input: { mode: 'image', sourceId: 'first', lastSourceId: 'cached-ending' } });
  assert.equal(restored.lastSourceId, 'cached-ending');
  assert.equal(restored.referenceSourceIds, undefined);
  assert.equal(restored.guideSourceId, undefined);
  assert.equal(draft.lastSourceId, 'old-ending', 'transforming a draft does not mutate a stored caller value');
});

test('new reference configurations adopt the first image while a non-H3 switch clears H3-only decoding', () => {
  const draft = restoreVideoDraft({ recipeId: h3.id, mode: 'image', sourceId: 'first-image', decodingProfileId: 'lightvae-lite-int8', models: { videoDecoder: 'decoder' } });
  const next = videoRecipeDraft(draft, { id: reference.id, previousRecipe: h3, recipe: reference, firstSourceId: 'first-image' });
  assert.deepEqual(next.referenceSourceIds, ['first-image']);
  assert.equal(next.sourceId, '');
  const ltx = { id: 'ltx23', family: 'ltx23', modes: ['text', 'image'], defaults, supportsNegativePrompt: false };
  next.negativePrompt = 'Previous negative prompt';
  const other = videoRecipeDraft(next, { id: ltx.id, previousRecipe: reference, recipe: ltx });
  assert.equal(other.decodingProfileId, 'standard');
  assert.equal(other.models.videoDecoder, '');
  assert.equal(other.negativePrompt, '');
});

test('sampling readiness reports the missing dedicated accelerator without rewriting the draft', () => {
  const selected = { ...h3, samplingProfiles: [{ id: 'turbo', available: true, loraRequired: true, loraPattern: 'turbo', matchingLoras: ['turbo.safetensors'], fixedSteps: true, steps: 8 }] };
  const draft = restoreVideoDraft({ recipeId: h3.id, samplingProfileId: 'turbo', steps: 8 });
  const before = structuredClone(draft);
  assert.equal(videoSamplingInfo(draft, selected, key => key, () => '').reason, 'samplingLoraSetup');
  assert.deepEqual(draft, before);
});
