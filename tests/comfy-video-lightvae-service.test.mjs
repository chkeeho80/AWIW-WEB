import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { h3FixtureChoices, h3FixtureSchemas, h3FixtureSettings } from './helpers/comfy-video-h3-fixture.mjs';

const decoder = 'LightVAE\\lightvae-lite-h3-decoder-int8-convrot.safetensors';
function fixture(t) {
  const schemas = h3FixtureSchemas(), checked = [], submissions = [];
  h3FixtureChoices(schemas, 'VAELoader', 'vae_name', [...schemas.VAELoader.input.required.vae_name[0], decoder]);
  const service = createComfyVideoService({ getEnvironment: id => ({ id }), check: async () => ({ connection: 'connected' }), request: async () => schemas,
    sources: { handle: async () => null, close() {}, get() { throw Error('No source should be read.'); }, upload() { throw Error('No source should be uploaded.'); } },
    storageInspector: { async inspect(environmentId, models) { checked.push({ environmentId, models: structuredClone(models) }); return { models, issues: [] }; } },
    submit: async (environment, body) => { submissions.push(structuredClone(body)); return { job: { environmentId: environment.id, promptId: 'lightvae-result' } }; },
  });
  t.after(() => service.close()); return { service, checked, submissions };
}

test('video storage accepts the installed LightVAE decoder by its native filename without loading it for standard defaults', async t => {
  const f = fixture(t), catalog = await f.service.catalog('env');
  assert.equal(catalog.recipes.find(item => item.id === 'minimax-h3').defaults.decodingProfileId, 'standard');
  assert.equal(f.checked.length, 1); assert.equal(f.checked[0].models.some(item => item.name === decoder), false);
  const result = await f.service.storage('env', { models: [{ role: 'vae', name: decoder }] });
  assert.deepEqual(result.models, [{ role: 'vae', name: decoder }]);
  assert.deepEqual(f.checked[1], { environmentId: 'env', models: result.models });
  await assert.rejects(f.service.storage('env', { models: [{ role: 'vae', name: 'uninstalled-decoder.safetensors' }] }), { statusCode: 400 });
  assert.equal(f.submissions.length, 0);
});

test('video service submits the effective decoding profile and exact decoder as immutable generation provenance', async t => {
  const f = fixture(t), settings = h3FixtureSettings({ decodingProfileId: 'lightvae-lite-int8', models: { videoDecoder: decoder } });
  const result = await f.service.generate('env', { settings });
  const submitted = f.submissions[0].video.settings;
  assert.equal(submitted.decodingProfileId, 'lightvae-lite-int8'); assert.equal(submitted.models.videoDecoder, decoder);
  assert.deepEqual(result.settings, submitted);
  settings.decodingProfileId = 'standard'; settings.models.videoDecoder = 'later-edit.safetensors';
  assert.equal(submitted.decodingProfileId, 'lightvae-lite-int8'); assert.equal(submitted.models.videoDecoder, decoder);
  const decode = Object.values(f.submissions[0].prompt).find(node => node.class_type === 'VAEDecode');
  assert.equal(f.submissions[0].prompt[decode.inputs.vae[0]].inputs.vae_name, decoder);
});
