import { sortAssetFolders } from './asset-folder-sort.js';

export const modelFolderTreeKey = (sourceId, folder = '') => JSON.stringify([sourceId, folder]);
const windowsPath = value => /^(?:[A-Za-z]:[\\/]|\\\\|\/\/)/.test(value || '');
const folderSeparator = source => windowsPath(source.path) ? '\\' : '/';

export function modelFolderContext(source, folder = '') {
  const root = source.name || source.path || source.id;
  return folder ? root + ' / ' + String(folder).split(folderSeparator(source)).join(' / ') : root;
}

export function modelFolderAncestorKeys(source, folder = '') {
  const separator = folderSeparator(source), parts = String(folder).split(separator).filter(Boolean);
  return [modelFolderTreeKey(source.id), ...parts.map((_, index) => modelFolderTreeKey(source.id, parts.slice(0, index + 1).join(separator)))];
}

function driveFor(source) {
  const physicalPath = String(source.path || '');
  const drive = physicalPath.match(/^([A-Za-z]):[\\/]/);
  if (drive) return { id: drive[1].toUpperCase() + ':', name: drive[1].toUpperCase() + ':' };
  const share = physicalPath.match(/^(?:\\\\|\/\/)([^\\/]+)[\\/]([^\\/]+)/);
  if (share) return { id: ('//' + share[1] + '/' + share[2]).toLowerCase(), name: '\\\\' + share[1] + '\\' + share[2] };
  return physicalPath.startsWith('/') ? { id: '/', name: '/' } : { id: 'other', name: '' };
}

function updateModified(node, entry) {
  for (const field of ['latestModified', 'oldestModified']) {
    const value = entry[field], time = value ? Date.parse(value) : NaN;
    if (!Number.isFinite(time)) continue;
    const previous = node[field] ? Date.parse(node[field]) : NaN;
    if (!Number.isFinite(previous) || (field === 'latestModified' ? time > previous : time < previous)) node[field] = value;
  }
}

// Folder facets describe the whole generation-model library, never a result page.
export function buildModelsFolderTree(sources = [], folders = [], locale = 'en', sort = 'name') {
  const roots = new Map(sources.map(source => [source.id, {
    sourceId: source.id, name: source.name || source.path || source.id, path: '', fullPath: source.path || '',
    count: Number(source.modelCount) || 0, directCount: 0, latestModified: source.latestModified || null, oldestModified: source.oldestModified || null,
    children: [], entries: new Map(), hasFacets: false, separator: folderSeparator(source),
    displaySeparator: String(source.path || '').includes('\\') ? '\\' : '/', drive: driveFor(source),
  }]));
  for (const entry of folders) {
    const root = roots.get(entry.sourceId);
    if (!root) continue;
    root.hasFacets = true;
    const count = Math.max(0, Number(entry.count) || 0), relative = String(entry.folder || '');
    updateModified(root, entry);
    if (!relative) { root.directCount += count; continue; }
    let parent = root, path = '';
    for (const name of relative.split(root.separator)) {
      path = path ? path + root.separator + name : name;
      let node = parent.entries.get(name);
      if (!node) {
        const physical = path.split(root.separator).join(root.displaySeparator);
        node = { sourceId: root.sourceId, name, path,
          fullPath: root.fullPath.replace(/[\\/]$/, '') + root.displaySeparator + physical,
          count: 0, directCount: 0, latestModified: null, oldestModified: null, children: [], entries: new Map() };
        parent.entries.set(name, node); parent.children.push(node);
      }
      node.count += count; updateModified(node, entry); parent = node;
    }
    parent.directCount += count;
  }
  function finish(node) {
    node.children = sortAssetFolders(node.children, { locale, sort });
    node.children.forEach(finish); delete node.entries;
    return node;
  }
  const drives = new Map();
  for (const root of roots.values()) {
    if (root.hasFacets) root.count = root.directCount + root.children.reduce((sum, child) => sum + child.count, 0);
    const { drive } = root;
    let group = drives.get(drive.id);
    if (!group) { group = { id: drive.id, name: drive.name, count: 0, latestModified: null, oldestModified: null, children: [] }; drives.set(drive.id, group); }
    group.count += root.count; updateModified(group, root);
    delete root.drive; delete root.hasFacets; delete root.separator; delete root.displaySeparator;
    group.children.push(finish(root));
  }
  for (const group of drives.values()) group.children = sortAssetFolders(group.children, { locale, sort });
  return sortAssetFolders([...drives.values()], { locale, sort, identity: item => item.id });
}
