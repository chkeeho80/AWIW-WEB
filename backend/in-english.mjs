import { fail } from './app-error.mjs';

// Some models take English only. Everything written for them in the person's own words is put into English here.
const foreign = value => /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(value);

/** `errors`: what is said when the text is empty or too long, when no AI is there to translate, and when the answer is not English. */
export function createEnglish({ ask = null, system, properties = {}, limit, errors, keep = 200, maxTokens = 400 }) {
  const known = new Map(), all = { english: { type: 'string', minLength: 1, maxLength: limit }, ...properties };
  const schema = { type: 'object', additionalProperties: false, required: Object.keys(all), properties: all };
  return async function english(words, { signal } = {}) {
    if (typeof words !== 'string' || !words.trim() || words.length > limit) throw fail(400, errors.length);
    const text = words.trim();
    if (!foreign(text)) return { english: text };
    if (known.has(text)) return known.get(text);
    if (typeof ask !== 'function') throw fail(409, errors.noAi, 'no-ai');
    let data;
    try { ({ data } = await ask({ system, prompt: text, schema, maxTokens, signal })); }
    catch (error) { if (error.code === 'no-ai') throw fail(409, errors.noAi, 'no-ai'); throw error; }
    if (foreign(data.english)) throw fail(502, errors.failed);
    const found = { ...data, english: data.english.trim() };
    if (known.size >= keep) known.delete(known.keys().next().value);
    known.set(text, found); return found;
  };
}
