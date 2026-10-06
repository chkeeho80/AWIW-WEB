import test from 'node:test';
import assert from 'node:assert/strict';
import { buildModelsFolderTree, modelFolderAncestorKeys, modelFolderContext, modelFolderTreeKey } from '../src/models-folder-tree.js';

test('Models folders group registered roots by physical drive and retain independent source identities', () => {
  const sources = [
    { id: 'd10', name: 'Models 10', path: 'D:\\Models 10', modelCount: 3 },
    { id: 'c', name: 'Models', path: 'C:/Models', modelCount: 2 },
    { id: 'd2', name: 'Models 2', path: 'd:/Models 2', modelCount: 4 },
    { id: 'other', name: 'Models', path: 'C:/Other/Models', modelCount: 1 },
  ];
  const tree = buildModelsFolderTree(sources);
  assert.deepEqual(tree.map(drive => [drive.name, drive.count]), [['C:', 3], ['D:', 7]]);
  assert.deepEqual(tree[1].children.map(root => root.sourceId), ['d2', 'd10']);
  assert.deepEqual(tree[0].children.map(root => [root.name, root.fullPath]), [['Models', 'C:/Models'], ['Models', 'C:/Other/Models']]);
  assert.notEqual(modelFolderTreeKey('c', 'Shared'), modelFolderTreeKey('other', 'Shared'));
});

test('Models reconstructs missing intermediate folders and rolls direct counts and asset dates into ancestors', () => {
  const sources = [{ id: 'source', name: 'Models', path: 'D:/Models', modelCount: 99 }];
  const folders = [
    { sourceId: 'source', folder: '', count: 2, latestModified: '2025-01-01', oldestModified: '2025-01-01' },
    { sourceId: 'source', folder: 'Parent', count: 1, latestModified: '2024-01-01', oldestModified: '2024-01-01' },
    { sourceId: 'source', folder: 'Parent\\Branch\\Leaf', count: 4, latestModified: '2026-01-01', oldestModified: '2020-01-01' },
    { sourceId: 'source', folder: 'Parent\\Other', count: 3, latestModified: '2023-01-01', oldestModified: '2021-01-01' },
    { sourceId: 'unknown', folder: 'Ignored', count: 8 },
  ];
  const before = structuredClone({ sources, folders }), [drive] = buildModelsFolderTree(sources, folders);
  const root = drive.children[0], parent = root.children[0], branch = parent.children[0];
  assert.equal(drive.count, 10); assert.equal(root.count, 10); assert.equal(root.directCount, 2);
  assert.equal(parent.count, 8); assert.equal(parent.directCount, 1); assert.equal(branch.count, 4); assert.equal(branch.directCount, 0);
  assert.equal(branch.path, 'Parent\\Branch'); assert.equal(branch.fullPath, 'D:/Models/Parent/Branch');
  assert.equal(branch.children[0].path, 'Parent\\Branch\\Leaf'); assert.equal(branch.children[0].directCount, 4);
  for (const node of [drive, root, parent, branch]) {
    assert.equal(node.latestModified, '2026-01-01'); assert.equal(node.oldestModified, '2020-01-01');
  }
  assert.deepEqual({ sources, folders }, before, 'Cached backend objects are not mutated');
});

test('Models groups UNC shares and POSIX roots while preserving native relative paths', () => {
  const sources = [
    { id: 'share', name: 'Shared', path: '\\\\NAS\\Models', modelCount: 2 },
    { id: 'share2', name: 'More', path: '//nas/models/More', modelCount: 1 },
    { id: 'posix', name: 'Local', path: '/home/models', modelCount: 3 },
  ];
  const tree = buildModelsFolderTree(sources, [
    { sourceId: 'share', folder: 'A\\Leaf', count: 2 },
    { sourceId: 'share2', folder: 'A\\Leaf', count: 1 },
    { sourceId: 'posix', folder: 'literal\\name/Leaf', count: 3 },
  ]);
  const shared = tree.find(drive => drive.id === '//nas/models'), posix = tree.find(drive => drive.id === '/');
  assert.equal(shared.children.length, 2); assert.equal(shared.count, 3);
  assert.equal(shared.children.find(root => root.sourceId === 'share').children[0].children[0].fullPath, '\\\\NAS\\Models\\A\\Leaf');
  assert.equal(posix.children[0].children[0].name, 'literal\\name');
  assert.equal(posix.children[0].children[0].children[0].path, 'literal\\name/Leaf');
  assert.deepEqual(modelFolderAncestorKeys(sources[2], 'literal\\name/Leaf'), [
    modelFolderTreeKey('posix'), modelFolderTreeKey('posix', 'literal\\name'), modelFolderTreeKey('posix', 'literal\\name/Leaf'),
  ]);
  assert.equal(modelFolderContext(sources[2], 'literal\\name/Leaf'), 'Local / literal\\name / Leaf');
  assert.equal(modelFolderContext(sources[0], 'A\\Leaf'), 'Shared / A / Leaf');
});

test('Models folder keys and ancestors preserve a real folder called all and punctuation', () => {
  const source = { id: 'source|with:"quotes"', path: 'D:\\Models', modelCount: 1 }, folder = 'all\\50%_!\\[raw]';
  const [drive] = buildModelsFolderTree([source], [{ sourceId: source.id, folder, count: 1 }]);
  assert.equal(drive.children[0].children[0].name, 'all');
  assert.deepEqual(modelFolderAncestorKeys(source, folder).map(key => JSON.parse(key)), [
    [source.id, ''], [source.id, 'all'], [source.id, 'all\\50%_!'], [source.id, folder],
  ]);
  assert.notEqual(modelFolderTreeKey('a', 'b|c'), modelFolderTreeKey('a|b', 'c'));
});

test('Models sorts drive, root and folder siblings by counts with natural name ties', () => {
  const sources = [
    { id: 'first', name: 'Models 10', path: 'C:/Ten', modelCount: 6 },
    { id: 'second', name: 'Models 2', path: 'C:/Two', modelCount: 6 },
    { id: 'd', name: 'Archive', path: 'D:/Models', modelCount: 1 },
  ];
  const folders = [
    { sourceId: 'first', folder: 'Branch 10\\Leaf', count: 2 },
    { sourceId: 'first', folder: 'Branch 2\\Leaf', count: 2 },
    { sourceId: 'first', folder: 'Heavy\\Leaf 10', count: 1 },
    { sourceId: 'first', folder: 'Heavy\\Leaf 2', count: 1 },
  ];
  const [drive] = buildModelsFolderTree(sources, folders, 'en', 'count-desc');
  assert.equal(drive.id, 'C:'); assert.equal(drive.count, 12);
  assert.deepEqual(drive.children.map(root => root.sourceId), ['second', 'first']);
  const root = drive.children.find(node => node.sourceId === 'first');
  assert.deepEqual(root.children.map(node => node.name), ['Branch 2', 'Branch 10', 'Heavy']);
  assert.deepEqual(root.children.at(-1).children.map(node => node.name), ['Leaf 2', 'Leaf 10']);
  assert.equal(buildModelsFolderTree(sources, folders, 'en', 'count')[0].id, 'D:');
});

test('Models modified sorting uses descendant asset dates and keeps unmodified roots last', () => {
  const sources = [
    { id: 'old', name: 'Old', path: 'C:/Old', modelCount: 2, lastScanAt: '2099-01-01' },
    { id: 'new', name: 'New', path: 'D:/New', modelCount: 1 },
    { id: 'unknown', name: 'Unknown', path: 'C:/Unknown', modelCount: 0, lastScanAt: '2099-01-01' },
  ];
  const folders = [
    { sourceId: 'old', folder: 'Parent\\New', count: 1, latestModified: '2025-01-01', oldestModified: '2025-01-01' },
    { sourceId: 'old', folder: 'Parent\\Old', count: 1, latestModified: '2024-01-01', oldestModified: '2020-01-01' },
    { sourceId: 'new', folder: 'Leaf', count: 1, latestModified: '2026-01-01', oldestModified: '2022-01-01' },
  ];
  const recent = buildModelsFolderTree(sources, folders, 'en', 'recent');
  assert.deepEqual(recent.map(drive => drive.id), ['D:', 'C:']);
  assert.deepEqual(recent[1].children.map(root => root.sourceId), ['old', 'unknown']);
  assert.deepEqual(recent[1].children[0].children[0].children.map(node => node.name), ['New', 'Old']);
  const oldest = buildModelsFolderTree(sources, folders, 'en', 'oldest');
  assert.deepEqual(oldest.map(drive => drive.id), ['C:', 'D:']);
  assert.deepEqual(oldest[0].children[0].children[0].children.map(node => node.name), ['Old', 'New']);
});
