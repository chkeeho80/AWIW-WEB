// Who writes the drafts on Home, for Settings. Read when the settings open, and as it is after a choice.
import { readWriter, saveWriter, type WriterMode } from './home.ts';
import { createLive, failureOf, isAbort, unread, type Reading } from './live.ts';

export const homeWriter = createLive<Reading<WriterMode>>({
  initial: unread(), delay: () => null,
  async read(current, signal) {
    try { return { data: (await readWriter(signal)).mode, error: null }; } catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
  },
});
export async function chooseWriter(mode: WriterMode) { try { await saveWriter(mode); } finally { homeWriter.nudge(); } }
