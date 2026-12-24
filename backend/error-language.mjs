// The server writes its errors in English: AI tools, logs and tests read them so. A screen shown in Korean asks for
// its errors in Korean (X-AWIW-Locale: ko), and the one error handler answers with the same message in Korean words
// from error-messages-ko.mjs. A message the table does not know stays in English rather than being guessed.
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

/** An answer that carries a problem as part of its state ({ error: { message } }), said in the language it was asked for.
 * @param {any} data @param {'en'|'ko'} locale */
export async function localizedState(data, locale) {
  const message = data?.error?.message, said = await localizedErrorMessage(message, locale);
  return said === message ? data : { ...data, error: { ...data.error, message: said } };
}

/** @param {string} message @param {'en'|'ko'} locale */
export async function localizedErrorMessage(message, locale) {
  if (locale !== 'ko' || typeof message !== 'string' || !message) return message;
  const { messages, patterns } = await load(), exact = messages.get(message);
  if (exact) return exact;
  for (const { match, names, korean } of patterns) {
    const found = match.exec(message); if (!found) continue;
    return names.reduce((text, name, index) => text.split(name).join(found[index + 1]), korean);
  }
  return message;
}
