// The AI of the Director canvas, asked in place: at a card, at several picked
// cards, or on empty ground. The AI never presses anything itself. It reads
// the canvas, looks at the picked pictures, may look through the person's
// library, and answers with a few words and the steps to take; the canvas takes
// those steps with the same rules as a hand on the screen. Whatever a hand can
// do, the AI can ask for. Two things stay with the person: what it found in
// the library is offered, not used silently; and a step that takes something
// away (removing a card, cutting a wire, rewriting a card that was not pointed
// at) is shown first and happens only on a yes.
import { isObject as plain } from './plain-values.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { referenceFor } from './reminique-assist.mjs';
import { directWork } from './canvas-direct-ai.mjs';
import { handoverReason, watchQuiet } from './ai-quiet.mjs';
import { fail } from './app-error.mjs';
import { troubleText } from './file-trouble.mjs';

const ID = /^[A-Za-z0-9_-]{1,128}$/, MODEL = /^[^\r\n\0]{1,160}$/, EFFORT = /^[a-z][a-z0-9_-]{0,39}$/;
// How long one round of making may take while the AI waits to look at it.
const ROUND_LIMIT_MS = 90 * 60000, THINKING = ['thinking', 'checking', 'looking'];
const short = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
// A thing found for the AI is a library item (assetId) or a file another canvas keeps (canvasFile).
const thingKey = item => item.assetId || item.canvasFile;

// The model and thinking depth as the chosen AI takes them. Gemini (through Antigravity) offers its depths as models of their
// own ("gemini-4-argon-high"), not as a setting beside the model.
const CANVAS_AI_EACH = 2;
export const canvasAiChoice = ({ provider, model = '', reasoning = '' }) => provider === 'gemini' && model && reasoning && !model.endsWith('-' + reasoning) ? { model: model + '-' + reasoning, reasoning: '' } : { model, reasoning };

const PNG = bytes => bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
const JPEG = bytes => bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217;

export function createCanvasAsks({ ai, owned, update, apply, run, halt, outline, readPicture, readStrip = async () => null, readTake = async () => null, listen = async () => '', lessons = null, pollMs = 1500, now = () => new Date().toISOString() }) {
  const live = new Map();
  const wait = (ms, signal) => new Promise((resolve, reject) => { if (signal.aborted) { reject(signal.reason || new Error('Stopped.')); return; } const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms), stop = () => { clearTimeout(timer); reject(signal.reason || new Error('Stopped.')); }; signal.addEventListener('abort', stop, { once: true }); });
  // What the AI does inside while it thinks — the tools its program reaches for, and whether they were let through — so that a
  // request that takes long can be told apart from one that goes round in circles (the last 30, with when they began).
  const noteActivity = (entry, event) => { if (event?.type === 'text' && typeof event.text === 'string') { entry.writing = true; entry.written = (entry.written || 0) + event.text.length; entry.wroteAt = now(); return; }
    const row = event?.type === 'activity' && event.activity; if (!row) return; entry.activity ||= [];
    const found = entry.activity.find(item => item.id === row.id), next = { id: String(row.id || '').slice(0, 80), label: String(row.label || '').slice(0, 160), ...(row.detail ? { detail: String(row.detail).slice(0, 160) } : {}), status: String(row.status || ''), at: found?.at || now() };
    if (found) Object.assign(found, next); else { entry.activity.push(next); if (entry.activity.length > 30) entry.activity.shift(); } };
  // It has been silent for too long, or could not answer at all: the person may hand the request to the next AI. The one they
  // chose is never swapped without them.
  const nextOf = entry => entry.others.find(id => id !== entry.provider && !entry.tired.has(id)) || '';
  const troubleOf = entry => entry.stuck ? { quiet: { why: entry.stuck, next: nextOf(entry) } } : entry.watch?.since ? { quiet: { why: 'quiet', since: entry.watch.since, next: nextOf(entry) } } : {};
  const open = entry => ({ id: entry.id, at: entry.at, text: entry.text, cardIds: entry.cardIds, provider: entry.provider, model: entry.model, reasoning: entry.reasoning, status: entry.status,
    say: entry.say, ...(entry.spot ? { spot: entry.spot } : {}), ...(entry.lasting ? { lasting: true } : {}), ...(entry.record ? { record: entry.record } : {}), added: entry.added, made: entry.made, changed: entry.changed, offer: entry.offer, wants: entry.wants, saw: entry.saw, looked: entry.looks || 0, found: entry.found, searched: entry.searched, ...(entry.trouble ? { trouble: entry.trouble } : {}), ...(entry.activity?.length ? { activity: entry.activity } : {}), ...(entry.written ? { written: entry.written, wroteAt: entry.wroteAt } : {}), ...(entry.writing ? { writing: true } : {}), ...troubleOf(entry), error: entry.error, took: entry.took,
    ...(Object.keys(entry.wrote || {}).length ? { wrote: entry.wrote } : {}), ...(entry.wired?.length ? { wired: entry.wired } : {}), ...(entry.rounds > 1 ? { rounds: entry.rounds } : {}), ...(entry.watching.length ? { watching: entry.watching } : {}) });
  const past = board => Array.isArray(board.asks) ? board.asks : [];
  const running = id => [...live.values()].filter(entry => entry.boardId === id).map(open);
  // A picture as an AI is shown it: small, PNG or JPEG.
  async function shown(bytes, entry) { if (!bytes) return null; const small = ai.shrink ? await Promise.resolve().then(() => ai.shrink(bytes)).catch(error => { if (entry) entry.trouble = short('A picture could not be made small enough to show: ' + (error?.message || ''), 300); return null; }) : null, mime = small ? 'image/jpeg' : PNG(bytes) ? 'image/png' : JPEG(bytes) ? 'image/jpeg' : '';
    return mime && (small || bytes).length <= 3500000 ? { bytes: small || bytes, mime } : null; }
  // The library finds an exact phrase. When a phrase finds nothing, its shorter parts are tried: neighbouring pairs of words, then single words.
  async function search(want, entry) {
    const ask = q => Promise.resolve().then(() => ai.library({ q, kind: want.kind })).catch(error => { entry.trouble = short(error?.message || 'The library could not be searched.', 300); return []; });
    // (What the other canvases made comes first: those are things with a name — a place, a prop, a cut — and are not in the general library.)
    const others = typeof ai.canvasThings === 'function' ? await Promise.resolve().then(() => ai.canvasThings({ q: want.q, kind: want.kind, except: entry.boardId })).catch(() => []) : [];
    const rows = [...others, ...(await ask(want.q)).filter(item => !others.some(row => thingKey(row) === thingKey(item)))], words = want.q.split(/\s+/).filter(Boolean).slice(0, 6);
    const more = async parts => { for (const part of parts) { for (const item of await ask(part)) if (!rows.some(row => thingKey(row) === thingKey(item))) rows.push(item); if (rows.length >= 8) break; } };
    if (!rows.length && words.length > 1) { await more(words.slice(0, -1).map((word, index) => `${word} ${words[index + 1]}`)); if (!rows.length) await more(words.filter(word => word.length > 3)); }
    return rows.slice(0, 8);
  }
  // Waits until the cards that were asked for are no longer being made.
  async function settle(entry, ids) {
    const began = Date.now(), open = () => { const board = owned(entry.boardId); return ids.filter(key => ['queued', 'running'].includes(board.results[key]?.status)); };
    while (open().length) { if (Date.now() - began > ROUND_LIMIT_MS) throw fail(504, 'What was being made took too long; the AI stopped watching it.'); await wait(pollMs, entry.controller.signal); }
  }
  /** One answer of the chosen AI, shown these pictures. */
  async function consult(entry, prompt, pictures) {
    const attachments = pictures.map((item, index) => ({ id: 'picture-' + (index + 1), kind: 'image', mime: item.mime, name: `image-${index + 1}.${item.mime === 'image/png' ? 'png' : 'jpg'}`, size: item.bytes.length, bytes: item.bytes, sha256: createHash('sha256').update(item.bytes).digest('hex') }));
    for (;;) {
      entry.controller.signal.throwIfAborted();
      const run = new AbortController(), watch = entry.watch = watchQuiet(entry.provider); let to = '';
      entry.writing = false; entry.hand = provider => { to = provider; run.abort(); };
      try {
        const text = await ai.think({ provider: entry.provider, ...canvasAiChoice(entry), prompt, attachments, signal: AbortSignal.any([entry.controller.signal, run.signal]), onEvent: event => noteActivity(entry, event), onAlive: watch.heard });
        entry.controller.signal.throwIfAborted(); return text;
      } catch (error) {
        entry.controller.signal.throwIfAborted(); entry.tired.add(entry.provider);
        if (!to) {
          const reason = handoverReason(error); if (reason) await entry.connecting; if (!reason || !nextOf(entry)) throw error;
          const was = entry.status; entry.stuck = reason; entry.status = 'stuck';
          to = await new Promise(resolve => { entry.hand = resolve; entry.controller.signal.addEventListener('abort', () => resolve(''), { once: true }); });
          entry.stuck = ''; entry.controller.signal.throwIfAborted(); entry.status = was;
        }
        Object.assign(entry, { provider: to, model: '', reasoning: '' });
      } finally { watch.close(); entry.watch = entry.hand = null; entry.writing = false; }
    }
  }
  /** Waits for the person's yes to steps that take something away; a stop is a no. */
  async function leave(entry, steps) {
    entry.wants = steps; entry.status = 'waiting';
    const yes = await new Promise(resolve => { entry.decide = resolve; entry.controller.signal.addEventListener('abort', () => resolve(false), { once: true }); });
    entry.decide = null; entry.wants = []; entry.status = 'thinking'; return yes;
  }
  /** What the AI asked to see of the library and of what the canvases made, with room for this many pictures. */
  async function lookThrough(entry, wants, found, room) {
    const rows = [], pictures = [], listed = []; for (const want of wants) for (const item of await search(want, entry)) if (!rows.some(row => thingKey(row) === thingKey(item))) rows.push(item);
    for (const item of rows) { if (listed.length >= 12) break; if (item.kind === 'audio') { listed.push(item); continue; } if (pictures.length >= room) continue;
      const picture = await shown(ai.peek ? await Promise.resolve().then(() => ai.peek(thingKey(item))).catch(error => { entry.trouble = short(error?.message || 'A library picture could not be read.', 300); return null; }) : null, entry); if (picture) { pictures.push({ label: `library item ${thingKey(item)}`, ...picture }); listed.push(item); } }
    if (rows.length && !listed.length && !entry.trouble) entry.trouble = `${rows.length} library items were found but none could be shown.`;
    for (const item of listed) found.set(thingKey(item), item); entry.looks = (entry.looks || 0) + 1; entry.found += listed.length; entry.searched = [...new Set([...entry.searched, ...wants.map(want => want.q).filter(Boolean)])].slice(0, 8);
    return { pictures, listed };
  }
  async function work(entry, requestText) {
    return directWork(entry, { ai, owned, apply, run, outline, settle, shown, leave, lookThrough, readPicture, readStrip, readTake, listen, past, keyOf: thingKey, lessons: () => typeof lessons === 'function' ? lessons() : [],
      consult: async (entry, prompt, pictures, first) => consult(entry, first ? await referenceFor(prompt, { task: 'film', text: requestText, preset: false, cards: owned(entry.boardId).nodes.filter(node => entry.cardIds.includes(node.id)).map(node => node.kind === 'audio' && node.mode === 'music' ? 'music' : node.kind) }, entry.controller.signal) : prompt, pictures) });
  }
  async function start(id, body) {
    const board = owned(id); if (!ai?.think) throw fail(503, 'No AI is connected to the canvas.', 'canvas_ai_unavailable');
    const text = plain(body) && typeof body.text === 'string' ? body.text.trim() : '', cardIds = [...new Set(plain(body) && Array.isArray(body.cardIds) ? body.cardIds : [])], use = [...new Set(plain(body) && Array.isArray(body.use) ? body.use : [])];
    if (!text || text.length > 4000) throw fail(400, 'Write what the AI should do, in up to 4000 characters.');
    if (cardIds.length > 12 || cardIds.some(key => !ID.test(key || '') || !board.nodes.some(node => node.id === key))) throw fail(409, 'Pick up to 12 cards that are on this canvas.');
    if (use.length > 6 || use.some(key => !ID.test(key || ''))) throw fail(400, 'Choose up to 6 library items.');
    if (!['claude', 'codex', 'grok', 'gemini'].includes(body.provider)) throw fail(400, 'Choose which AI to ask.');
    if (body.model != null && (typeof body.model !== 'string' || !MODEL.test(body.model)) || body.reasoning != null && body.reasoning !== '' && (typeof body.reasoning !== 'string' || !EFFORT.test(body.reasoning))) throw fail(400, 'Choose a model and a thinking depth from the list.');
    // Each AI runs its own program per request: at most two at a time for each of them, so that Codex, Claude, Grok and Gemini
    // can all work at once (each on something else) without one of them being started again and again by a double click.
    if ([...live.values()].filter(entry => THINKING.includes(entry.status) && entry.provider === body.provider).length >= CANVAS_AI_EACH) throw fail(429, `${({ codex: 'Codex', claude: 'Claude', grok: 'Grok', gemini: 'Gemini' })[body.provider] || 'This AI'} is still working on ${CANVAS_AI_EACH} requests. Wait for one to finish, stop one, or ask another AI.`, 'canvas_ai_busy');
    // An old question nobody answered does not stay in the way.
    for (const entry of [...live.values()].filter(entry => ['waiting', 'stuck'].includes(entry.status)).slice(0, -5)) entry.controller.abort();
    const spot = plain(body.at) && Number.isFinite(body.at.x) && Number.isFinite(body.at.y) ? { x: Math.round(body.at.x), y: Math.round(body.at.y) } : null, began = Date.now();
    const entry = { id: randomUUID(), boardId: id, at: now(), text, cardIds, use,
      provider: body.provider, model: body.model || '', reasoning: body.reasoning || '', spot, status: 'thinking', say: '', added: [], made: [], changed: [], offer: [], wants: [], saw: 0, looked: 0, found: 0, searched: [], trouble: '', error: '', took: 0, rounds: 0, log: [], watching: [], others: [], tired: new Set(), decide: null, controller: new AbortController() };
    live.set(entry.id, entry);
    entry.connecting = Promise.resolve().then(() => ai.connected?.()).then(ids => { entry.others = ids || []; }, () => {});
    entry.promise = work(entry,text).then(() => { entry.status = 'done';
      // The AI still meant to go on when its rounds ran out: what it started is made, but it did not look at it — said, not left silent.
      if (entry.roundsOut) { const korean = /[가-힣]/.test(`${board.name || ''} ${text || ''}`);
        entry.say = `${entry.say || ''}\n\n${korean ? `⚠ 이 요청의 ${entry.rounds}회 확인을 다 써서 AI가 지켜보기를 멈췄어요. 마지막에 시작한 카드는 만들어지지만 AI가 확인하지는 않았어요. 이어서 하려면 다시 요청해 주세요.` : `⚠ This request used all ${entry.rounds} rounds, so the AI stopped watching. The cards it last started are being made, but it has not looked at them. Ask again to go on.`}`.trim(); }
    }, error => { entry.status = entry.controller.signal.aborted ? 'stopped' : 'failed'; entry.error = entry.status === 'stopped' ? '' : short(troubleText(error) || 'The AI could not answer.', 400); })
      .then(async () => { entry.took = Math.round((Date.now() - began) / 1000);
        // The app's own record of the request, shown under the AI's words: what was made and how it stands now, and what was not taken.
        try { const now = owned(id); entry.record = { cards: [...new Set([...entry.added, ...entry.made])].flatMap(key => { const node = now.nodes.find(row => row.id === key); return node ? [{ id: key, title: short(node.title || node.kind, 80), kind: node.kind, state: now.results?.[key]?.status || 'none' }] : []; }).slice(0, 30),
          notDone: (entry.notDone || []).map(row => ({ title: short(row.title, 80), keys: row.keys.slice(0, 6), why: row.why })) }; } catch { /* the canvas is gone */ }
        // The canvas remembers what was asked at its cards.
        try { await update(id, next => { next.asks = [...past(next), open(entry)].slice(-60); }); } catch {} }).finally(() => { live.delete(entry.id); });
    return { ask: open(entry) };
  }
  const mine = (id, body) => { owned(id); const entry = live.get(plain(body) ? body.askId : ''); return entry && entry.boardId === id ? entry : null; };
  return { start,
    // Stopping a request the AI watches also stops what it had asked to be made and is still waiting for.
    stop(id, body) { const entry = mine(id, body); if (!entry) return { stopped: false }; const waiting = [...entry.watching]; entry.controller.abort(); if (waiting.length && halt) Promise.resolve().then(() => halt(id, waiting)).catch(() => {}); return { stopped: true }; },
    go(id, body) { const entry = mine(id, body); if (!entry?.decide) throw fail(409, 'This question is no longer open.', 'canvas_ai_decided'); entry.decide(true); return { going: true }; },
    /** The person hands it to another connected AI, which answers the same question; what is on the canvas already stays. */
    async hand(id, body) { const entry = mine(id, body); await entry?.connecting; const to = body?.provider || (entry && nextOf(entry)); if (!entry?.hand) throw fail(409, 'This AI is not being waited for any more.', 'canvas_ai_decided'); if (to === entry.provider || !entry.others.includes(to)) throw fail(409, 'That AI is not connected.', 'canvas_ai_unavailable'); entry.hand(to); return { provider: to }; },
    wait(id, body) { const entry = mine(id, body); entry?.watch?.wait(); return { waiting: Boolean(entry?.watch) }; },
    list: id => ({ items: past(owned(id)), running: running(id) }),
    brief: id => ({ running: running(id).map(item => ({ id: item.id, status: item.status, cardIds: item.cardIds, at: item.at })), last: past(owned(id)).at(-1)?.id || '' }),
    busy: () => [...live.values()].some(entry => THINKING.includes(entry.status)), count: () => live.size,
    close() { for (const entry of live.values()) entry.controller.abort(); return Promise.allSettled([...live.values()].map(entry => entry.promise)); } };
}
