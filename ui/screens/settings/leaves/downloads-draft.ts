// The downloads page's draft: what was changed, whether the numbers are in range, and what is sent on save.
// No document, clock or server here.
import type { DownloadRouting, DownloadSettings, DownloadTransfer } from '../../../data/settings-types.ts';
import type { DownloadChanges } from '../../../data/download-settings.ts';
import type { Phrase } from '../../../text/phrase.ts';

export type DownloadDraft = { routing: DownloadRouting; transfer: DownloadTransfer; notice: boolean };
const TRANSFER_DEFAULTS: DownloadTransfer = { engine: 'auto', thresholdMiB: 2048, aria2Path: '', connections: 4 };
const SECTIONS = ['kinds', 'categories', 'hub'] as const;

/** Rules with an empty folder are no rules; folders are kept trimmed. */
function rules(value: Record<string, string> | undefined) {
  return Object.fromEntries(Object.entries(value ?? {}).filter(([, path]) => typeof path === 'string' && path.trim()).map(([key, path]) => [key, path.trim()]));
}
function routingOf(value: Partial<DownloadRouting> | undefined): DownloadRouting {
  const hub = rules(value?.hub);
  return { defaultPath: typeof value?.defaultPath === 'string' ? value.defaultPath : '', kinds: rules(value?.kinds), categories: rules(value?.categories),
    ...(Object.keys(hub).length ? { hub } : {}) };
}
/** The draft as saved: what the page starts from and what "undo" goes back to. */
export const draftOf = (settings: DownloadSettings): DownloadDraft => ({ routing: routingOf(settings.downloadRouting),
  transfer: { ...TRANSFER_DEFAULTS, ...settings.downloadTransfer }, notice: settings.showDownloadLocationNotice !== false });

const sameRules = (left: Record<string, string> = {}, right: Record<string, string> = {}) =>
  [...new Set([...Object.keys(left), ...Object.keys(right)])].every(key => (left[key] ?? '').trim() === (right[key] ?? '').trim());
const sameRouting = (a: DownloadRouting, b: DownloadRouting) => a.defaultPath.trim() === b.defaultPath.trim() && SECTIONS.every(section => sameRules(a[section], b[section]));
const sameTransfer = (a: DownloadTransfer, b: DownloadTransfer) =>
  a.engine === b.engine && a.thresholdMiB === b.thresholdMiB && a.connections === b.connections && a.aria2Path.trim() === b.aria2Path.trim();
const inRange = (value: number, low: number, high: number) => Number.isSafeInteger(value) && value >= low && value <= high;

/** What changed, in the page's order (folder keys such as default, loras, loras:IL, hub:vae; then engine, thresholdMiB,
 *  connections, aria2Path; then notice) for "n unsaved changes · names", the error when a number is out of range, and
 *  the body to send: only the changed sections. */
export function draftChanges(saved: DownloadDraft, draft: DownloadDraft) {
  const names: string[] = [], body: DownloadChanges = {};
  if (saved.routing.defaultPath.trim() !== draft.routing.defaultPath.trim()) names.push('default');
  for (const section of SECTIONS) {
    const left = saved.routing[section] ?? {}, right = draft.routing[section] ?? {};
    for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])])
      if ((left[key] ?? '').trim() !== (right[key] ?? '').trim()) names.push(section === 'hub' ? 'hub:' + key : key);
  }
  if (!sameRouting(saved.routing, draft.routing)) { const routing = routingOf(draft.routing); body.downloadRouting = { ...routing, defaultPath: routing.defaultPath.trim() }; }
  const fields = ['engine', 'thresholdMiB', 'connections', 'aria2Path'] as const;
  for (const field of fields) if (String(saved.transfer[field]).trim() !== String(draft.transfer[field]).trim()) names.push(field);
  if (saved.notice !== draft.notice) { body.showDownloadLocationNotice = draft.notice; names.push('notice'); }
  let error: Phrase | null = null;
  if (!sameTransfer(saved.transfer, draft.transfer)) {
    if (!inRange(draft.transfer.thresholdMiB, 1, 1048576) || !inRange(draft.transfer.connections, 1, 16)) error = { key: 'dlOutOfRange' };
    else body.downloadTransfer = { ...draft.transfer, aria2Path: draft.transfer.aria2Path.trim() };
  }
  return { names, count: names.length, error, body, canSave: names.length > 0 };
}

/** One folder row: the folder set for it, or the folder it inherits shown faintly beside an empty field. */
export function folderRow(draft: DownloadDraft, key: string) {
  const value = key === 'default' ? draft.routing.defaultPath : key.startsWith('hub:') ? draft.routing.hub?.[key.slice(4)] ?? ''
    : key.includes(':') ? draft.routing.categories[key] ?? '' : draft.routing.kinds[key] ?? '';
  return { value, set: Boolean(value.trim()) };
}
/** The draft with one folder changed; an empty folder removes the rule. */
export function withFolder(draft: DownloadDraft, key: string, value: string): DownloadDraft {
  const routing = structuredClone(draft.routing);
  if (key === 'default') routing.defaultPath = value;
  else {
    const section = key.startsWith('hub:') ? 'hub' : key.includes(':') ? 'categories' : 'kinds', name = section === 'hub' ? key.slice(4) : key;
    const rules = { ...(routing[section] ?? {}) };
    if (value.trim()) rules[name] = value; else delete rules[name];
    routing[section] = rules;
  }
  return { ...draft, routing };
}
/** The settings as they are stored now with what the person changed (from `saved` to `draft`) laid over them. */
export function layOver(saved: DownloadDraft, draft: DownloadDraft, now: DownloadDraft): DownloadDraft {
  let next = now;
  for (const key of draftChanges(saved, draft).names) next = key === 'notice' ? { ...next, notice: draft.notice }
    : key in draft.transfer ? { ...next, transfer: { ...next.transfer, [key]: draft.transfer[key as keyof DownloadTransfer] } } : withFolder(next, key, folderRow(draft, key).value);
  return next;
}
/** How many folders the person set: one kind with its families, the Model Hub parts, or (no group) every kind and family. */
export function customFolders(draft: DownloadDraft, group?: string) {
  const set = (rules: Record<string, string> = {}, keep: (key: string) => boolean) => Object.entries(rules).filter(([key, path]) => path.trim() && keep(key)).length;
  if (group === 'hub') return set(draft.routing.hub, () => true);
  return set(draft.routing.kinds, key => !group || key === group) + set(draft.routing.categories, key => !group || key.startsWith(group + ':'));
}

const joinPath = (base: string, ...parts: string[]) => {
  if (!base) return '';
  const slash = base.includes('\\') ? '\\' : '/';
  return base.replace(/[\\/]+$/, '') + slash + parts.join(slash);
};
const FOLDERS: Record<string, string> = { checkpoints: 'Checkpoints', diffusion: 'Diffusion', loras: 'LoRA', other: 'Other' };
/** A Model Hub part that has its own kind folder (the rest only follow their part folder). */
export const HUB_KIND: Record<string, string> = { checkpoints: 'checkpoints', diffusion_models: 'diffusion', loras: 'loras' };

/** Where things go with this draft: the folder a row inherits, the folder it ends up in, and the "try one" answer.
 *  A null destination means the page shows a phrase instead (the built-in folder, the launcher hint, the chosen ComfyUI). */
export function placesOf(settings: DownloadSettings, draft: DownloadDraft) {
  const defaults = settings.downloadModelDefaults, routing = draft.routing;
  const defaultRoot = defaults ? defaults.root ?? '' : (!settings.downloadRouting?.defaultPath ? settings.downloadDefaultPath ?? '' : '') || settings.downloadFallbackPath || '';
  const basePath = routing.defaultPath.trim() || defaultRoot;
  const hint: Phrase = { key: defaults?.available === false ? 'dlCheckLauncher' : 'dlBuiltinFolder' };
  const inherited = (key: string) => {
    if (key === 'default') return defaultRoot;
    if (key.startsWith('hub:')) return '';
    const [group, family] = key.split(':'), folder = FOLDERS[group];
    if (!folder) return '';
    const fromGroup = (!routing.defaultPath.trim() && defaults?.groups?.[group]) || joinPath(basePath, folder);
    return family ? joinPath(routing.kinds[group]?.trim() || fromGroup, family) : fromGroup;
  };
  const effective = (key: string) => folderRow(draft, key).value.trim() || inherited(key);
  /** The path shown for a row, or the phrase when there is none. */
  const destination = (key: string): string | Phrase => effective(key) || (key.startsWith('hub:') ? { key: 'dlSelectedComfy' } : hint);
  function tryOne(preview: { source: 'civitai' | 'hub'; group: string; family: string; role: string }) {
    const family = preview.family === 'OTHER' ? '' : preview.family;
    if (preview.source === 'civitai') {
      const exact = family && routing.categories[`${preview.group}:${family}`]?.trim(), kind = routing.kinds[preview.group]?.trim();
      const path = exact || (kind ? family ? joinPath(kind, family) : kind : inherited(`${preview.group}${family ? ':' + family : ''}`));
      const rule = exact ? 'family' : kind ? 'kind' : !routing.defaultPath.trim() && defaults?.source === 'builtin-comfy' ? 'builtin' : 'default';
      const needsSetup = defaults?.available === false && !routing.defaultPath.trim() && !kind && !routing.categories[`${preview.group}:${preview.family}`]?.trim();
      return { path: path || null, rule, needsSetup, fallback: hint };
    }
    const group = HUB_KIND[preview.role], exact = group && family && routing.categories[`${group}:${family}`]?.trim(), kind = group && routing.kinds[group]?.trim();
    const role = routing.hub?.[preview.role]?.trim();
    return { path: exact || (kind && (family ? joinPath(kind, family) : kind)) || role || null, rule: exact ? 'family' : kind ? 'kind' : role ? 'hub' : 'comfy',
      needsSetup: false, fallback: { key: 'dlSelectedComfy' } as Phrase };
  }
  return { defaultRoot, inherited, effective, destination, tryOne, hint };
}
