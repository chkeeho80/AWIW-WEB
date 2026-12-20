import { getLocale, t } from '../shared/i18n.js';
import { composerHintMessages } from './locales/composer-hints.js';

const known = code => Object.hasOwn(composerHintMessages.en, code);

export function composerHint(source, field = 'reason') {
  const raw = typeof source === 'string' ? source : typeof source?.[field] === 'string' ? source[field] : '';
  if (getLocale() === 'en' && raw) return raw;
  const code = source?.[field + 'TextCode'] || source?.[field + 'Code'];
  if (!known(code)) return raw;
  const values = { ...source?.[field + 'Values'] };
  if (Array.isArray(values.nodes)) values.nodes = values.nodes.join(', ');
  if (Array.isArray(values.fields)) values.fields = values.fields.map(field =>
    known('field_' + field) ? t('composerHints.field_' + field) : String(field)).join(', ');
  const template = composerHintMessages.en[code];
  // Incomplete/unknown future metadata must not hide the original diagnostic.
  if ([...template.matchAll(/\{(\w+)\}/g)].some(([, name]) => !Object.hasOwn(values, name))) return raw;
  return t('composerHints.' + code, values);
}
