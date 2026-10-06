import test from 'node:test';
import assert from 'node:assert/strict';
import { createCivitaiOwnedFilesIndex, decorateCivitaiOwnedFiles } from '../backend/civitai-owned-files.mjs';

const sha = 'A'.repeat(64);
const local = (id, fields = {}) => ({
  id, path: `/models/${id}.safetensors`, availability: 'available',
  hashStatus: 'ready', hashes: [{ algorithm: 'SHA256', digest: sha, status: 'ready' }],
  ...fields,
});
const version = (files = [{ id: 1, hashes: { SHA256: sha } }]) => ({
  id: 10, triggerWords: ['original'], images: [{ url: 'preview' }], files,
});

test('owned files require currently available, complete verified SHA256 evidence and retain all copies', () => {
  const models = [
    local('first'),
    local('second', { hashes: [{ algorithm: 'sha-256', digest: sha.toLowerCase() }] }),
    local('legacy', { hashes: [], hash: sha.toLowerCase() }),
    local('missing', { availability: 'missing' }),
    local('pending', { hashStatus: 'pending', hash: sha }),
    local('error', { hashStatus: 'error' }),
    local('pending-row', { hashes: [{ algorithm: 'SHA256', digest: sha, status: 'pending' }], hash: sha }),
    local('weak', { hashes: [{ algorithm: 'AutoV2', digest: sha.slice(0, 10) }] }),
    local('malformed', { hashes: [{ algorithm: 'SHA256', digest: sha.slice(0, 63) }] }),
    local('conflicting-legacy', { hashes: [{ algorithm: 'SHA256', digest: 'B'.repeat(64) }], hash: sha }),
  ];
  const decorated = decorateCivitaiOwnedFiles(version(), createCivitaiOwnedFilesIndex(models));
  assert.deepEqual(decorated.files[0].ownedIds, ['first', 'second', 'legacy']);
  assert.deepEqual(decorated.files[0].ownedCopies, models.slice(0, 3).map(({ id, path }) => ({ id, path })));
});

test('provider files match only exact SHA256, replacing obsolete ownership on every output', () => {
  const files = [
    { id: 1, hashes: { SHA256: sha.toLowerCase() } },
    { id: 2, hashes: { AutoV2: sha.slice(0, 10) }, ownedIds: ['obsolete'], ownedCopies: [{ id: 'obsolete', path: '/old' }] },
    { id: 3, hashes: { SHA256: 'B'.repeat(64) } },
    { id: 4, name: 'first.safetensors', hashes: {} },
    { id: 5, hashes: { SHA256: sha.slice(0, 12) } },
  ];
  const result = decorateCivitaiOwnedFiles(version(files), createCivitaiOwnedFilesIndex([local('first')]));
  assert.deepEqual(result.files.map(file => file.ownedIds), [['first'], [], [], [], []]);
  assert.deepEqual(result.files.slice(1).map(file => file.ownedCopies), [[], [], [], []]);
});

test('index snapshots and decorated catalog records do not share mutable inputs or output arrays', () => {
  const model = local('first'), input = version();
  const index = createCivitaiOwnedFilesIndex([model]);
  model.path = '/moved';
  model.hashes[0].digest = 'B'.repeat(64);
  const result = decorateCivitaiOwnedFiles(input, index);
  result.files[0].ownedIds.push('caller');
  result.files[0].ownedCopies[0].path = '/caller';
  result.files[0].hashes.SHA256 = 'C'.repeat(64);
  result.images[0].url = 'caller';
  result.triggerWords.push('caller');
  const again = decorateCivitaiOwnedFiles(input, index);
  assert.deepEqual(again.files[0].ownedIds, ['first']);
  assert.deepEqual(again.files[0].ownedCopies, [{ id: 'first', path: '/models/first.safetensors' }]);
  assert.equal(again.files[0].hashes.SHA256, sha);
  assert.deepEqual(again.images, [{ url: 'preview' }]);
  assert.deepEqual(again.triggerWords, ['original']);
  assert.equal(input.files[0].ownedIds, undefined);
  assert.equal(index.get(sha)[0].path, '/models/first.safetensors');
});

test('fresh indexes observe moved, missing, pending and newly verified local copies', () => {
  const models = [local('first'), local('second', { hashStatus: 'pending' })];
  let result = decorateCivitaiOwnedFiles(version(), createCivitaiOwnedFilesIndex(models));
  assert.deepEqual(result.files[0].ownedIds, ['first']);
  models[0].availability = 'missing';
  models[1].hashStatus = 'ready';
  models[1].path = '/new/location.safetensors';
  result = decorateCivitaiOwnedFiles(version(), createCivitaiOwnedFilesIndex(models));
  assert.deepEqual(result.files[0].ownedCopies, [{ id: 'second', path: '/new/location.safetensors' }]);
});

test('a multi-version batch projects each local model once instead of rescanning it per file', () => {
  let reads = 0;
  const models = Array.from({ length: 582 }, (_, i) => ({
    ...local(String(i), { hashes: [{ algorithm: 'SHA256', digest: i.toString(16).padStart(64, '0') }] }),
    get availability() { reads++; return 'available'; },
  }));
  const index = createCivitaiOwnedFilesIndex(models);
  assert.equal(reads, 582);
  for (let i = 0; i < 60; i++) {
    const result = decorateCivitaiOwnedFiles(version([{ id: i, hashes: { SHA256: i.toString(16).padStart(64, '0') } }]), index);
    assert.deepEqual(result.files[0].ownedIds, [String(i)]);
  }
  assert.equal(reads, 582, 'Decorating versions must not enumerate local evidence again.');
});
