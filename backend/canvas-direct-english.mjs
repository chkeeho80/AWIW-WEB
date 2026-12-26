// What the cards made by hand send, put into English on its way (see prompt-english.mjs).
import { createPromptEnglish } from './prompt-english.mjs';
import { goesInEnglish } from '../shared/spoken-lines.js';

/** Which plans say something to a model, and where. (A picture changed by an editor has a preparation of its own.) */
const SAID = { image: 'prompt', video: 'prompt', motion: 'prompt', sound: 'style', song: 'style' };
export function createCardEnglish({ ask = null } = {}) {
  const english = createPromptEnglish({ ask });
  /** The plan with its words in English. Without an AI to do it they go as they were written, and the card says so. */
  return async (plan, signal, begins) => {
    const key = SAID[plan.way]; if (!key || !plan.words || !goesInEnglish(plan.words)) return plan;
    await begins?.();
    try { const said = await english(plan.words, signal); return { ...plan, words: said, body: { ...plan.body, [key]: said } }; }
    catch { signal?.throwIfAborted(); return { ...plan, note: 'korean' }; }
  };
}
