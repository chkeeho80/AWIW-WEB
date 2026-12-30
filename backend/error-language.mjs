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

/** An answer that carries a problem as part of its state ({ error: { message } }, or { run: { error } } of a request to an
 * AI), said in the language it was asked for.
 * @param {any} data @param {'en'|'ko'} locale */
export async function localizedState(data, locale) {
  if (typeof data?.run?.error === 'string') { const said = await localizedErrorMessage(data.run.error, locale); return said === data.run.error ? data : { ...data, run: { ...data.run, error: said } }; }
  const message = data?.error?.message, said = await localizedErrorMessage(message, locale);
  return said === message ? data : { ...data, error: { ...data.error, message: said } };
}

/** A canvas as it is answered: what went wrong on a card, in a preset or with an AI's request is kept in English with the
 * canvas and said in the language of the screen that reads it.
 * @param {any} data @param {'en'|'ko'} locale */
export async function localizedCanvas(data, locale) {
  if (locale !== 'ko' || !data || typeof data !== 'object') return data;
  const said = async row => {
    if (!row || typeof row !== 'object') return row;
    const next = { ...row };
    for (const key of ['error', 'trouble']) if (typeof row[key] === 'string') next[key] = await localizedErrorMessage(row[key], locale);
    return next;
  }, all = rows => Promise.all(rows.map(said));
  const next = await said(data);
  if (data.results) next.results = Object.fromEntries(await Promise.all(Object.entries(data.results).map(async ([id, row]) => [id, await said(row)])));
  for (const key of ['items', 'running', 'asks']) if (Array.isArray(data[key])) next[key] = await all(data[key]);
  return next;
}

/** @param {string} message @param {'en'|'ko'} locale */
export async function localizedErrorMessage(message, locale) {
  if (locale !== 'ko' || typeof message !== 'string' || !message) return message;
  const { messages, patterns } = await load(), exact = messages.get(message);
  if (exact) return exact;
  for (const { match, names, korean } of patterns) {
    const found = match.exec(message); if (!found) continue;
    // What stands inside may be a message of its own (a step that was refused, a card that failed): it is said in Korean too.
    const inside = await Promise.all(found.slice(1).map(text => localizedErrorMessage(text, locale)));
    return names.reduce((text, name, index) => text.split(name).join(inside[index]), korean);
  }
  return message;
}
