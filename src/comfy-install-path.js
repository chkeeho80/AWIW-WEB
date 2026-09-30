// Preview only. The backend validates the actual destination again at review/apply.
function sourceFolderName(source, kind) {
  let name = '';
  if (kind === 'git') {
    try {
      const url = new URL(source.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !['github.com', 'gitlab.com', 'codeberg.org'].includes(url.hostname)) return '';
      const parts = url.pathname.replace(/\/+$/, '').slice(1).split('/').map(decodeURIComponent);
      if (parts.length < 2 || url.hostname !== 'gitlab.com' && parts.length !== 2 || parts.includes('-') || parts.some(part => !part || part === '.' || part === '..' || /[\\/\u0000-\u001f]/.test(part))) return '';
      name = parts.at(-1).replace(/\.git$/i, '');
    } catch { return ''; }
  } else name = String(source || '').trim().replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || '';
  return name;
}

export function inferNodeFolderName(source, kind) {
  const name = sourceFolderName(source, kind);
  return validNodeFolderName(name) ? name : '';
}

export function validNodeFolderName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 180
    && /^[\p{L}\p{N}_][\p{L}\p{N}\p{M}_. -]*$/u.test(name)
    && !/^[. ]|[. ]$|[\\/:*?"<>|\u0000-\u001f]/.test(name)
    && !name.includes('..') && !/\.disabled$/i.test(name)
    && !/^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i.test(name);
}

export function nodeInstallPreview({ root = '', customNodesPath = '', source = '', kind = 'git', name = '', nodes = [] } = {}) {
  const separator = /^[a-z]:[\\/]|^\\/i.test(customNodesPath || root) ? '\\' : '/';
  const join = (base, child) => base.replace(/[\\/]+$/, '') + separator + child;
  const base = customNodesPath || (root ? join(root, 'custom_nodes') : '');
  const inferred = inferNodeFolderName(source, kind);
  const folder = name.trim() || inferred;
  const valid = validNodeFolderName(folder);
  const path = base && valid ? join(base, folder) : '';
  const normalize = value => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const prefix = normalize(base) + '/';
  const collision = Boolean(path && nodes.some(node => {
    const existing = normalize(node.path || join(base, node.id || ''));
    if (!existing.startsWith(prefix)) return false;
    const relative = existing.slice(prefix.length).replace(/^\.disabled\//, '').replace(/\.disabled$/, '');
    return relative === folder.toLowerCase();
  }));
  return { base, inferred, name: folder, path, valid: Boolean(base && source.trim() && valid && sourceFolderName(source, kind)), collision };
}
