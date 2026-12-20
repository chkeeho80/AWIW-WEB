// Civitai › Search's rules with nothing on screen: what a typed line is, which searches are remembered, the wall's rows,
// the file a version downloads first, the base model board's narrowing. Moved from the old search screen (2026-12-20); the
// numbers are the old screen's (rows: the old screen's layout at main 646fa50e).
import type { CivitaiFile, CivitaiMedia, SearchModel, SearchVersion } from '../../data/civitai-types.ts';

type InputKind = 'link' | 'air' | 'model' | 'version' | 'hash' | 'name';
/** A pasted address, AIR, model or version ID or a hash opens one model on Enter; a name searches as it is typed. */
export function inputKind(text: string): InputKind {
  const value = text.trim();
  return /^https?:\/\//i.test(value) ? 'link' : /^urn:air:/i.test(value) ? 'air' : /^model:\d+$/i.test(value) ? 'model'
    : /^version:\d+$/i.test(value) ? 'version' : /^[a-f0-9]{8,64}$/i.test(value) ? 'hash' : 'name';
}

export const RECENT_KEY = 'awiw.civitai.search.recent';
/** Searches kept for "Searched before": six, newest first; never a long line, a key-bearing address or a drive path. */
export function remember(recent: readonly string[], query: unknown) {
  const value = String(query || '').trim();
  if (!value || value.length > 240 || /[?&](?:token|key|auth|api_key)=/i.test(value) || /^[a-z]:[\\/]/i.test(value)) return null;
  return [value, ...recent.filter(item => item !== value)].slice(0, 6);
}
export function storedRecent(text: string | null) {
  try {
    const recent: unknown = JSON.parse(text || '[]');
    return Array.isArray(recent) ? recent.filter((value): value is string => typeof value === 'string' && value.length > 0 && value.length <= 240).slice(0, 6) : [];
  } catch { return []; }
}

export const cover = (media: CivitaiMedia | undefined) => media?.type === 'video' ? (media.posterUrl || media.previewUrl) : media?.previewUrl;
export const ownedFile = (file: CivitaiFile | null | undefined) => Boolean(file?.ownedIds?.length || file?.ownedCopies?.length);
export const ownedVersion = (version: SearchVersion | null | undefined) => (version?.files || []).some(ownedFile);
export const versionsOf = (item: SearchModel): SearchVersion[] => item.versions?.length ? item.versions : [item as SearchVersion];
/** A pasted address answers with versions: they make one model per model ID. */
export function groupByModel(versions: readonly SearchVersion[]): SearchModel[] {
  const models = new Map<number | string, SearchVersion[]>();
  for (const version of versions) { const id = version.modelId || version.id; models.set(id, [...(models.get(id) || []), version]); }
  return [...models].map(([id, list]) => ({ id, versions: list }));
}
export const copiesOf = (file: CivitaiFile | null | undefined) => file?.ownedCopies || file?.ownedIds?.map(id => ({ id, path: '' }));
/** The file a version offers first: the chosen one, else the first verified file not owned, else an owned one, else the first. */
export function selectedFile(version: SearchVersion | null, chosen: number) {
  const files = version?.files || [];
  return files.find(file => file.id === chosen) || files.find(file => file.hashes?.SHA256 && !ownedFile(file)) || files.find(ownedFile) || files[0] || null;
}
/** "6.5 GB" on the download pill (the old screen's own rounding, apart from the file list's). */
export function pillSize(file: CivitaiFile | null) {
  const bytes = Number(file?.sizeKB) * 1024;
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const unit = bytes >= 1024 ** 3 ? 'GB' : bytes >= 1024 ** 2 ? 'MB' : 'KB', amount = bytes / (unit === 'GB' ? 1024 ** 3 : unit === 'MB' ? 1024 ** 2 : 1024);
  return (amount >= 100 ? amount.toFixed(0) : amount.toFixed(1).replace(/\.0$/, '')) + ' ' + unit;
}
/** A picture's shape on the wall, kept between tall (.56) and wide (1.8); .72 without one. */
export function ratioOf(media: CivitaiMedia | undefined) {
  const ratio = Number(media?.width) / Number(media?.height);
  return Number.isFinite(ratio) && ratio > 0 ? Math.min(1.8, Math.max(.56, ratio)) : .72;
}
/** Letters and digits only, to see whether a version's name already says its base model. */
export const bare = (value: unknown) => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** The base models of a model's versions: two, then "+n more". */
export function baseList(versions: readonly SearchVersion[], more: (count: number) => string) {
  const bases = [...new Set(versions.map(item => item.baseModel).filter(Boolean))];
  return bases.length > 2 ? bases.slice(0, 2).join(' · ') + ' ' + more(bases.length - 2) : bases.join(' · ');
}

const GAP = 18, CAP = 54;
/** The wall's left and right space: 56 px, 28 px at 1100 px and narrower; the left clears the floating side menu. */
export const pad = (width: number) => width <= 1100 ? 28 : 56;
/** The row height: a third of the wall's height, 210 to 520 px. */
export const rowHeight = (wallHeight: number) => Math.max(210, Math.min(520, wallHeight * .34));
export type Place = { x: number; y: number; w: number; h: number };
/** Rows that fill the width: a row closes once its tiles pass it, then all its tiles scale to fill it exactly (the last row
 *  keeps the plain row height when filling would make it much taller). `h` is the picture's height; the words take CAP more. */
export function layoutRows(ratios: readonly number[], width: number, left: number, rowH: number) {
  const rows: number[][] = [];
  let row: number[] = [], sum = 0;
  ratios.forEach((ratio, index) => { row.push(index); sum += ratio * rowH + GAP; if (sum > width) { rows.push(row); row = []; sum = 0; } });
  if (row.length) rows.push(row);
  const places: Place[] = [];
  let y = 0;
  rows.forEach((items, index) => {
    const total = items.reduce((all, item) => all + ratios[item], 0);
    let h = (width - GAP * (items.length - 1)) / total, x = left;
    if (index === rows.length - 1 && h > rowH * 1.15) h = rowH;
    for (const item of items) { const w = ratios[item] * h; places[item] = { x, y, w, h }; x += w + GAP; }
    y += h + CAP + 26;
  });
  return { places, height: y };
}
/** The big picture beside the model's words: as large as fits the left half under the search line. */
export function bigBox(host: { width: number; height: number }, top: number, left: number, ratio: number): Place {
  const areaH = host.height - top - 70, areaW = host.width * .5 - left - 30;
  let h = areaH, w = h * ratio;
  if (w > areaW) { w = areaW; h = w / ratio; }
  return { x: left + (areaW - w) / 2, y: top + (areaH - h) / 2, w, h };
}

/** The first screen's line shrinks past 13 letters, never below .36 of its size. */
export const queryScale = (letters: number) => letters > 13 ? Math.max(.36, 13 / letters).toFixed(3) : '';

/** The board under the base model field: everything, or what the typed letters match; an exact name is chosen. */
export function narrowBases(all: readonly string[], typed: string) {
  const text = typed.trim().toLowerCase(), chosen = all.find(base => base.toLowerCase() === text);
  return { chosen: chosen || '', narrowed: Boolean(text && !chosen), list: !text || chosen ? [...all] : all.filter(base => base.toLowerCase().includes(text)) };
}
