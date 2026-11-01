import { getLocale } from './i18n.js';

// These are provider file.type values, not model.type or filename guesses.
const modelTypes = new Set(['Model', 'Pruned Model', 'UNet', 'Diffusion Model']);
const componentTypes = new Set(['Text Encoder', 'VAE']);
const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
const fileType = file => typeof file?.type === 'string' ? file.type.trim() : '';
const text = (value, limit = 64) => typeof value === 'string' ? [...value.trim().replace(/\s+/g, ' ')].slice(0, limit).join('') : '';
function groupId(file) {
  if (modelTypes.has(fileType(file))) return 'models';
  if (!componentTypes.has(fileType(file))) return 'other';
  // Only the backend's normalized, identity-checked requirement is actionable.
  // Raw provider metadata and primary flags are not reinterpreted here.
  return file?.requirement === 'required' ? 'required-components' : file?.requirement === 'optional' ? 'optional-components' : 'components';
}

export function groupCivitaiFiles(files) {
  if (!Array.isArray(files)) return [];
  const groups = [
    { id: 'models', label: tr('Model files', '모델 파일'), files: [] },
    { id: 'required-components', label: tr('Required components', '필수 구성요소'), files: [] },
    { id: 'optional-components', label: tr('Optional files', '선택 파일'), files: [] },
    { id: 'components', label: tr('Component files', '구성 파일'), files: [] },
    { id: 'other', label: tr('Other files', '기타 파일'), files: [] },
  ];
  const byId = Object.fromEntries(groups.map(group => [group.id, group]));
  for (const file of files) byId[groupId(file)].files.push(file);
  return groups.filter(group => group.files.length);
}

function fileSize(sizeKB) {
  if (typeof sizeKB !== 'number' && typeof sizeKB !== 'string') return '';
  const size = Number(sizeKB);
  if (!Number.isFinite(size) || size <= 0) return '';
  const [amount, unit] = size >= 1024 * 1024 ? [size / (1024 * 1024), 'GB'] : size >= 1024 ? [size / 1024, 'MB'] : [size, 'KB'];
  return amount.toLocaleString(getLocale(), unit === 'KB' ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 2 }) + ' ' + unit;
}

// All values remain plain text. The caller escapes them when rendering HTML.
export function describeCivitaiFile(file) {
  const type = fileType(file), group = groupId(file);
  const role = group === 'models' ? tr('Model', '모델') : type === 'Text Encoder' ? tr('Text encoder', '텍스트 인코더') : type === 'VAE' ? 'VAE' : tr('Other file', '기타 파일');
  const precision = (text(file?.precision, 32) || text(file?.metadata?.fp, 32) || text(file?.metadata?.precision, 32)).toUpperCase();
  const format = text(file?.format) || text(file?.metadata?.format);
  return {
    title: [role, precision, format, fileSize(file?.sizeKB)].filter(Boolean).join(' · '),
    filename: typeof file?.name === 'string' ? file.name : '',
    ...(group === 'other' && type ? { details: tr('Provider type: ', '제공된 파일 유형: ') + text(type, 96) } : {}),
  };
}
