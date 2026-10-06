import { fail, parseIdentity } from './civitai-client.mjs';

export const CURATE_SORTS = ['Most Reactions', 'Most Comments', 'Most Collected', 'Newest', 'Oldest', 'Random'];
export const CURATE_PERIODS = ['AllTime', 'Year', 'Month', 'Week', 'Day'];
export const fold = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ');
export const text = (value, maximum, name) => { if (typeof value !== 'string') throw fail(400, `${name} must be text.`); const result = value.normalize('NFKC').trim(); if (result.length > maximum || /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(result)) throw fail(400, `${name} is too long or contains control characters.`); return result; };
export const id = (value, optional = false) => { if (optional && [undefined, null, '', 0].includes(value)) return 0; const number = Number(value); if (typeof value === 'boolean' || !Number.isSafeInteger(number) || number < 1 || String(number) !== String(value).trim()) throw fail(400, 'Use a positive model, version, or creator ID.'); return number; };
const list = value => Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\n]+/) : value == null ? [] : (() => { throw fail(400, 'A selector list is invalid.'); })();
export function uniqueText(value, maximum, length, label) { const seen = new Set(), values = []; for (const item of list(value)) { const clean = text(item, length, label); if (clean && !seen.has(fold(clean))) { seen.add(fold(clean)); values.push(clean); } } if (values.length > maximum) throw fail(400, `Use at most ${maximum} ${label} entries.`); return values; }
export function normalizeCurateRules(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail(400, 'The feed rules are invalid.');
  const creatorSeen = new Set(), resourceSeen = new Set(), creators = [], resources = [];
  for (const value of list(raw.creators)) {
    const item = typeof value === 'string' ? { username: value } : value;
    const username = text(String(item?.username || '').replace(/^@/, ''), 96, 'Creator'); if (!username || /\s/.test(username)) throw fail(400, 'Enter a creator username without spaces.');
    const userId = id(item.userId, true), key = userId ? `id:${userId}` : fold(username); if (!creatorSeen.has(key) && !creatorSeen.has(fold(username))) { creatorSeen.add(key); creatorSeen.add(fold(username)); creators.push({ userId, username }); }
  }
  for (let item of list(raw.resources)) {
    if (typeof item === 'string') { const identity = parseIdentity(item); if (identity.versionId) item = { kind: 'version', modelId: identity.modelId || 0, modelVersionId: identity.versionId }; else if (identity.modelId) item = { kind: 'model', modelId: identity.modelId }; else throw fail(400, 'Choose an exact model or version for each resource selector.'); }
    const kind = item?.kind, modelId = id(item?.modelId, true), modelVersionId = id(item?.modelVersionId, true);
    if (kind === 'model' ? !modelId || modelVersionId : kind !== 'version' || !modelVersionId) throw fail(400, 'A resource must identify one model or one exact version.');
    const key = `${kind}:${kind === 'model' ? modelId : modelVersionId}`; if (!resourceSeen.has(key)) { resourceSeen.add(key); resources.push({ kind, modelId, modelVersionId, name: text(String(item.name || ''), 192, 'Model name'), versionName: text(String(item.versionName || ''), 192, 'Version name'), type: text(String(item.type || ''), 64, 'Model type'), creator: text(String(item.creator || ''), 96, 'Model creator') }); }
  }
  if (resources.length > 8) throw fail(400, 'Use at most 8 model/version selectors.');
  const baseModels = uniqueText(raw.baseModels, 8, 256, 'base model'), includeTerms = uniqueText(raw.includeTerms, 12, 96, 'required prompt'), excludeTerms = uniqueText(raw.excludeTerms, 12, 96, 'excluded prompt');
  const sort = raw.sort || 'Most Reactions', period = raw.period || 'Week'; if (!CURATE_SORTS.includes(sort) || !CURATE_PERIODS.includes(period)) throw fail(400, 'The feed sort or time period is invalid.');
  return { creators, resources, baseModels, includeTerms, excludeTerms, sort, period };
}
export function compileCurateStreams(rules) { return (rules.creators.length ? rules.creators : [null]).flatMap(creator => (rules.resources.length ? rules.resources : [null]).flatMap(resource => (rules.baseModels.length ? rules.baseModels : ['']).map(baseModel => ({ creator, resource, baseModel })))); }
export function matchesCuratePrompt(rules, prompt, truncated = false) { const value = fold(prompt); return rules.includeTerms.every(term => value.includes(fold(term))) && !rules.excludeTerms.some(term => value.includes(fold(term))) && !(truncated && rules.excludeTerms.length); }
