// The files of a Civitai version, grouped and described for people (moved from src/civitai-file-presentation.js, 2026-12-20).
// Grouping reads the provider's file.type and the server's checked `requirement`, never file names or primary flags.
// Everything is plain text; the screens render it.
import { getLocale } from '../../../shared/i18n.js';
import type { CivitaiFile } from '../../data/civitai-types.ts';
import { tr } from './text.ts';

const modelTypes = new Set(['Model', 'Pruned Model', 'UNet', 'Diffusion Model']);
const componentTypes = new Set(['Text Encoder', 'VAE']);
const fileType = (file: CivitaiFile) => typeof file?.type === 'string' ? file.type.trim() : '';
const text = (value: unknown, limit = 64) => typeof value === 'string' ? [...value.trim().replace(/\s+/g, ' ')].slice(0, limit).join('') : '';
const GROUPS = ['models', 'required-components', 'optional-components', 'components', 'other'] as const;
type GroupId = typeof GROUPS[number];
function groupId(file: CivitaiFile): GroupId {
  if (modelTypes.has(fileType(file))) return 'models';
  if (!componentTypes.has(fileType(file))) return 'other';
  return file?.requirement === 'required' ? 'required-components' : file?.requirement === 'optional' ? 'optional-components' : 'components';
}

/** The non-empty groups in their fixed order; the "components" group (requirement unknown) carries a note to read the model's instructions. */
export function groupCivitaiFiles(files: readonly CivitaiFile[] | null | undefined) {
  if (!Array.isArray(files)) return [];
  const groups = GROUPS.map(id => ({ id, label: tr('files-' + id), note: id === 'components' ? tr('componentsNote') : '', files: [] as CivitaiFile[] }));
  for (const file of files) groups[GROUPS.indexOf(groupId(file))].files.push(file);
  return groups.filter(group => group.files.length);
}

function fileSize(sizeKB: unknown) {
  if (typeof sizeKB !== 'number' && typeof sizeKB !== 'string') return '';
  const size = Number(sizeKB);
  if (!Number.isFinite(size) || size <= 0) return '';
  const [amount, unit] = size >= 1024 * 1024 ? [size / (1024 * 1024), 'GB'] : size >= 1024 ? [size / 1024, 'MB'] : [size, 'KB'];
  return amount.toLocaleString(getLocale(), unit === 'KB' ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 2 }) + ' ' + unit;
}

/** "Model · FP16 · SafeTensor · 6.5 GB", the file name, and for other files the provider's type. */
export function describeCivitaiFile(file: CivitaiFile): { title: string; filename: string; details?: string } {
  const type = fileType(file), group = groupId(file);
  const role = group === 'models' ? tr('roleModel') : type === 'Text Encoder' ? tr('roleTextEncoder') : type === 'VAE' ? 'VAE' : tr('roleOther');
  const precision = (text(file?.precision, 32) || text(file?.metadata?.fp, 32) || text(file?.metadata?.precision, 32)).toUpperCase();
  const format = text(file?.format) || text(file?.metadata?.format);
  return {
    title: [role, precision, format, fileSize(file?.sizeKB)].filter(Boolean).join(' · '),
    filename: typeof file?.name === 'string' ? file.name : '',
    ...(group === 'other' && type ? { details: tr('providerType') + text(type, 96) } : {}),
  };
}
