import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSET_FOLDER_SORTS, createAssetFolderSort, sortAssetFolders } from '../src/asset-folder-sort.js';

const rows = [{ id: 'z', name: 'Folder 10', count: 8 }, { id: 'b', name: 'Folder 2', count: 8 }, { id: 'a', name: 'Archive', count: 1 }];

test('folder ordering is natural, nonmutating and deterministic for item-count ties', () => {
  const before = structuredClone(rows);
  assert.deepEqual(sortAssetFolders(rows).map(row => row.id), ['a', 'b', 'z']);
  assert.deepEqual(sortAssetFolders(rows, { sort: 'name-desc' }).map(row => row.id), ['z', 'b', 'a']);
  assert.deepEqual(sortAssetFolders(rows, { sort: 'count-desc' }).map(row => row.id), ['b', 'z', 'a']);
  assert.deepEqual(sortAssetFolders(rows, { sort: 'count' }).map(row => row.id), ['a', 'b', 'z']);
  assert.deepEqual(rows, before);
  assert.deepEqual(sortAssetFolders([{ name: 'Same', path: '/z' }, { name: 'Same', path: '/a' }]).map(row => row.path), ['/a', '/z']);
});

test('folder sorting preferences survive recreation and remain separate for each library', () => {
  const records = new Map(), storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) };
  for (const [index, key] of ['models', 'images', 'videos', 'music'].entries()) createAssetFolderSort({ key, storage }).set(ASSET_FOLDER_SORTS[index]);
  for (const [index, key] of ['models', 'images', 'videos', 'music'].entries()) assert.equal(createAssetFolderSort({ key, storage }).value, ASSET_FOLDER_SORTS[index]);
  const images = createAssetFolderSort({ key: 'images', storage }); images.set('count-desc');
  assert.equal(createAssetFolderSort({ key: 'videos', storage }).value, 'count-desc');
  assert.equal(createAssetFolderSort({ key: 'music', storage }).value, 'count');
  images.set('invalid'); assert.equal(images.value, 'name');
  records.set('awiw.asset-folder-sort.images', 'invalid'); assert.equal(createAssetFolderSort({ key: 'images', storage }).value, 'name');
});

test('blocked preference storage does not prevent folder sorting or rendering', () => {
  const sort = createAssetFolderSort({ key: 'images', storage: { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } } });
  assert.equal(sort.value, 'name'); sort.set('count-desc'); assert.equal(sort.value, 'count-desc');
  assert.deepEqual(sort.sort(rows).map(row => row.id), ['b', 'z', 'a']);
  assert.match(sort.render(), /aria-label="Sort folders"/);
  assert.match(sort.render(), /value="count-desc" selected/);
});

test('a denied localStorage getter also falls back to an in-memory preference', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  try { const sort = createAssetFolderSort({ key: 'models' }); assert.equal(sort.value, 'name'); sort.set('name-desc'); assert.equal(sort.value, 'name-desc'); }
  finally { if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else delete globalThis.localStorage; }
});

test('folder modification order uses file timestamps, keeps unknown dates last and breaks ties naturally', () => {
  const folders = [
    { id: 'unknown', name: 'A unknown', lastScanAt: '2099-01-01' },
    { id: 'old', name: 'Old', latestModified: '2025-03-01', oldestModified: '2020-01-01', lastScanAt: '2099-01-01' },
    { id: 'b', name: 'Folder 10', latestModified: '2026-03-01', oldestModified: '2024-01-01' },
    { id: 'a', name: 'Folder 2', latestModified: '2026-03-01', oldestModified: '2024-01-01' },
  ];
  assert.deepEqual(sortAssetFolders(folders, { sort: 'recent' }).map(row => row.id), ['a', 'b', 'old', 'unknown']);
  assert.deepEqual(sortAssetFolders(folders, { sort: 'oldest' }).map(row => row.id), ['old', 'a', 'b', 'unknown']);
  const storage = new Map(), sort = createAssetFolderSort({ key: 'images', storage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) } });
  sort.set('recent'); assert.match(sort.render(), /value="recent" selected/); assert.match(sort.render(), /Most recent file modification/);
  sort.set('oldest'); assert.equal(createAssetFolderSort({ key: 'images', storage: { getItem: key => storage.get(key) } }).value, 'oldest');
});
