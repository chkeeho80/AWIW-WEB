import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fail } from './app-error.mjs';
import { BRAIN_ORDER } from './ai-brain.mjs';
import { isWorkspaceRequest } from './workspace-request.mjs';

// Who writes the draft on Home: the connected AI as usual (auto), only the AI on this PC (device), or the
// person picks each time (ask).
export const WRITER_MODES = Object.freeze(['auto', 'device', 'ask']);
const changed = () => fail(409, 'The writer changed. Ask again.', 'writer-changed');
const LASTS = 300_000;

export function createHomeWriter({ file, now = Date.now }) {
  let mode = 'auto';
  try { const kept = JSON.parse(readFileSync(file, 'utf8')).mode; if (WRITER_MODES.includes(kept)) mode = kept; } catch { /* Not chosen yet. */ }
  // A choice holds for the one request it was asked for. Neither the sentence nor the prompt is kept while the person decides.
  const tickets = new Map();
  function save(value) {
    if (!WRITER_MODES.includes(value)) throw fail(400, 'Choose who writes the draft.', 'invalid-writer');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + '.tmp', JSON.stringify({ mode: value })); renameSync(file + '.tmp', file);
    mode = value; tickets.clear();
    return { mode };
  }
  /** What ai-brain asks before it writes: undefined leaves it to the usual order. */
  function route({ source, kind, text, language, choice }) {
    const here = isWorkspaceRequest(), asked = mode, key = JSON.stringify([source, kind, text, language, asked]);
    if (!here && (choice !== undefined || asked === 'ask' || asked === 'device')) throw fail(403, 'Ask in the app.', 'workspace-required');
    let ticket;
    if (choice !== undefined) {
      if (typeof choice?.token !== 'string' || typeof choice.id !== 'string') throw fail(400, 'Choose who writes the draft.', 'invalid-writer-choice');
      ticket = tickets.get(choice.token); tickets.delete(choice.token);
      if (!ticket || ticket.key !== key || !ticket.ids.includes(choice.id) || ticket.until <= now()) throw changed();
    }
    if (!ticket && asked === 'auto') return undefined;
    return { deviceOnly: asked === 'device', select(brain) {
      if (mode !== asked) throw changed();
      const device = brain.local.ready ? brain.local.modelId : '', paid = asked === 'device' ? [] : brain.connected.filter(id => BRAIN_ORDER.includes(id));
      const ids = [...(device ? [device] : []), ...paid, 'original'];
      if (ticket) { if (!ids.includes(choice.id)) throw changed(); return { id: choice.id, reason: 'chosen' }; }
      if (asked === 'device' && device) return { id: device, reason: 'device' };
      for (const [id, { until }] of tickets) if (until <= now()) tickets.delete(id);
      if (tickets.size >= 32) tickets.delete(tickets.keys().next().value);
      const token = randomUUID();
      tickets.set(token, { key, ids, until: now() + LASTS });
      return { writerOffer: { token, reason: paid.length || device ? 'choose' : 'unavailable',
        options: ids.map(id => ({ id, kind: id === 'original' ? 'original' : id === device ? 'local' : 'paid' })) } };
    } };
  }
  return { read: () => ({ mode }), save, route };
}
