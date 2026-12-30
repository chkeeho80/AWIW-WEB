// The server writes its errors in English: AI tools, logs and tests read them so. A screen shown in Korean asks for
// its errors in Korean (X-AWIW-Locale: ko), and the one error handler answers with the same message in Korean words
// from error-messages-ko.mjs. A message the table does not know stays in English rather than being guessed.
import { fileTrouble } from './file-trouble.mjs';

let table = null;
function compile({ messages, patterns }) {
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { messages: new Map(Object.entries(messages)), patterns: patterns.map(([english, korean]) => {
    const names = [], source = english.split(/(\$\{[^}]*\})/).map(part => {
      if (!/^\$\{[^}]*\}$/.test(part)) return escape(part);
      names.push(part); return '(.+?)';
    }).join('');
    return { match: new RegExp(`^${source}$`, 's'), names, korean };
  }) };
}
async function load() { return table ??= compile((await import('./error-messages-ko.mjs')).default); }

export const errorLocale = request => String(request?.headers?.['x-awiw-locale'] || '').toLowerCase() === 'ko' ? 'ko' : 'en';

/** What went wrong is kept in English with a folder, a job, a file, a card or a request to an AI, and said in the
 * language of the screen that reads it. Only these places of an answer are looked at; names and words of a person stay.
 * @param {any} data @param {'en'|'ko'} locale */
export async function localizedState(data, locale) {
  if (locale !== 'ko' || !data || typeof data !== 'object') return data;
  const known = await load();
  const said = (value, depth) => {
    if (!value || typeof value !== 'object' || depth > 7 || Buffer.isBuffer(value)) return value;
    if (Array.isArray(value)) { let next = null; value.forEach((item, index) => { const other = said(item, depth + 1); if (other !== item) (next ??= [...value])[index] = other; }); return next || value; }
    let next = null;
    for (const [key, item] of Object.entries(value)) {
      const other = ['error', 'trouble', 'watchError', 'withAppError'].includes(key) && typeof item === 'string' ? inKorean(item, known)
        // These may also hold a person's own words: only a sentence the table has word for word is one of ours.
        : ['note', 'reason', 'message', 'warning'].includes(key) && typeof item === 'string' ? known.messages.get(item) || item
        : key === 'warnings' && Array.isArray(item) ? item.map(line => typeof line === 'string' ? inKorean(line, known) : said(line, depth + 1))
        : key === 'error' && typeof item?.message === 'string' ? { ...item, message: inKorean(item.message, known) } : said(item, depth + 1);
      if (other !== item) (next ??= { ...value })[key] = other;
    }
    return next || value;
  };
  return said(data, 0);
}

/** @param {string} message @param {'en'|'ko'} locale */
export async function localizedErrorMessage(message, locale) {
  return locale !== 'ko' || typeof message !== 'string' || !message ? message : inKorean(message, await load());
}
/** The sentence of a refusal when it is one of the app's own: known to the table word for word, or with nothing but numbers
 * filled in. A text of a provider, a path or a name never is, so only this may leave for a connected AI or a record.
 * @param {unknown} message @returns {Promise<string | undefined>} */
export async function ownSentence(message) {
  if (typeof message !== 'string' || !message || message.length > 600) return undefined;
  const known = await load();
  return known.messages.has(message) || known.patterns.some(({ match }) => { const found = match.exec(message); return found && found.slice(1).every(part => /^[\d.,]+$/.test(part)); })
    ? message : undefined;
}
function inKorean(message, known) {
  const file = fileTrouble({ message }); if (file) return known.messages.get(file.message);
  const exact = known.messages.get(message);
  if (exact || !message) return exact || message;
  for (const { match, names, korean } of known.patterns) {
    const found = match.exec(message); if (!found) continue;
    // What stands inside may be a message of its own (a step that was refused, a card that failed): it is said in Korean too.
    return names.reduce((text, name, index) => text.split(name).join(inKorean(found[index + 1], known)), korean);
  }
  return message;
}
