// One asset registry for shell icons and compact Composer controls.
// Unknown names remain visibly unknown instead of impersonating a category.
export const iconNames = Object.freeze([
  'activity', 'arrow-up-right', 'box', 'brush', 'check',
  'chevron-down', 'chevron-left', 'chevron-right', 'chevron-up', 'circle-alert', 'circle-help', 'circle-info',
  'command', 'compass', 'copy', 'copy-check', 'director-board', 'download', 'feather', 'file',
  'flip-horizontal', 'flip-vertical', 'folder', 'folder-open', 'grid-2x2', 'history', 'image', 'layers', 'library-big', 'link',
  'list', 'list-todo', 'menu', 'move-right', 'music', 'network', 'panel-left',
  'panel-right', 'pause', 'pencil', 'play', 'plug-zap', 'plus', 'radio',
  'rectangle-horizontal', 'rectangle-vertical', 'redo-2', 'refresh-cw',
  'reminique', 'remove-formatting', 'rotate-ccw', 'save', 'scan', 'search', 'settings', 'settings-2',
  'shuffle', 'sliders-horizontal', 'sparkles', 'square', 'star', 'trash-2',
  'undo-2', 'unlink', 'upload', 'video', 'volume-2', 'volume-x', 'wand-sparkles', 'workflow', 'x',
]);

const assets = new Set(iconNames);

export const actionIcons = Object.freeze({
  refresh: 'refresh-cw',
  'reuse-settings': 'copy-check',
  undo: 'undo-2',
  'clean-prompt': 'remove-formatting',
  'edit-image': 'brush',
  rename: 'pencil',
  'open-library': 'folder-open',
});

// Category identity stays separate from edit, filter and workflow actions.
export const navigationIcons = Object.freeze({
  assets: 'library-big',
  composer: 'wand-sparkles',
  director: 'director-board',
  edit: 'sliders-horizontal',
  comfy: 'network',
  civitai: 'compass',
  synavique: 'command',
  reminique: 'reminique',
  tasks: 'list-todo',
  activity: 'activity',
  settings: 'settings',
});

export function resolveIconName(name) {
  if (typeof name === 'string' && name.startsWith('action-')) {
    const action = name.slice(7);
    if (Object.hasOwn(actionIcons, action)) return actionIcons[action];
  }
  return assets.has(name) ? name : 'circle-help';
}

export function iconPath(name) {
  return '/public/icons/' + resolveIconName(name) + '.svg';
}

export function renderIcon(name, {size = 20} = {}) {
  const dimension = Number.isFinite(size) && size > 0 ? size : 20;
  return `<img class="icon" src="${iconPath(name)}" alt="" width="${dimension}" height="${dimension}">`;
}

export function renderNavigationIcon(category) {
  return renderIcon(navigationIcons[category]);
}
