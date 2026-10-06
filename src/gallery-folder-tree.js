import { sortAssetFolders } from './asset-folder-sort.js';

export const folderTreeKey = (sourceId, path = '') => JSON.stringify([sourceId, path]);

export function buildGalleryFolderTree(sources = [], folders = [], locale = 'en', sort = 'name') {
  const roots = new Map(sources.map(source => [source.id, {
    sourceId: source.id, name: source.name || source.path, path: '', fullPath: source.path || '',
    count: source.count, directCount: 0, children: [], latestModified: null, oldestModified: null,
    separator: /^(?:[A-Za-z]:[\\/]|\\\\)/.test(source.path || '') ? '\\' : '/',
    entries: new Map(),
  }]));
  function updateModified(node, entry) {
    for (const field of ['latestModified', 'oldestModified']) {
      const value = entry[field], time = value ? Date.parse(value) : NaN;
      if (!Number.isFinite(time)) continue;
      const previous = node[field] ? Date.parse(node[field]) : NaN;
      if (!Number.isFinite(previous) || (field === 'latestModified' ? time > previous : time < previous)) node[field] = value;
    }
  }
  for (const entry of folders) {
    const root = roots.get(entry.sourceId);
    if (!root) continue;
    const count = Math.max(0, Number(entry.count) || 0), folder = String(entry.folder || '');
    updateModified(root, entry);
    if (!folder) { root.directCount += count; continue; }
    // Backslashes are valid filename characters on POSIX systems.
    const parts = folder.split(root.separator);
    let parent = root, relative = '';
    for (const name of parts) {
      relative = relative ? relative + root.separator + name : name;
      let node = parent.entries.get(name);
      if (!node) {
        node = { sourceId: root.sourceId, name, path: relative,
          fullPath: root.fullPath + (root.fullPath.endsWith(root.separator) ? '' : root.separator) + relative,
          count: 0, directCount: 0, children: [], latestModified: null, oldestModified: null, entries: new Map() };
        parent.entries.set(name, node); parent.children.push(node);
      }
      node.count += count;
      updateModified(node, entry);
      parent = node;
    }
    parent.directCount += count;
  }
  function finish(node) {
    node.children = sortAssetFolders(node.children, { locale, sort });
    for (const child of node.children) finish(child);
    delete node.entries; delete node.separator;
    return node;
  }
  return sortAssetFolders([...roots.values()].map(root => {
    root.count = Number.isFinite(root.count) ? root.count : root.directCount + root.children.reduce((sum, child) => sum + child.count, 0);
    return finish(root);
  }), { locale, sort });
}
