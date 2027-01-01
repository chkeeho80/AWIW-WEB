// The person's choices for the app, the same in every browser (shared/app-choices.js). Read when the app opens and when
// the person comes back to the window, as the language is (app-language.ts).
import { APP_CHOICES, CHOSEN } from '../../shared/app-choices.js';
import { appRequest } from '../../shared/app-request.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';

type Choices = Record<string, string>;
const PATH = '/api/settings/choices', LONGEST_WAIT = 1500;
const kept = createLive<Reading<{ choices: Choices }>>({ initial: unread(), read: readFrom(PATH), delay: () => null });
/** Chosen here and not yet kept by the server: an answer that comes meanwhile does not turn them back. */
const unsent = new Map<string, string>();
let sending = false;

const here = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
async function send() {
  if (sending) return;
  sending = true;
  try {
    while (unsent.size) {
      const choices = Object.fromEntries(unsent);
      const data: { choices: Choices } = await appRequest(PATH, { body: { choices } });
      for (const [key, value] of Object.entries(choices)) if (unsent.get(key) === value) unsent.delete(key);
      kept.set({ data, error: null });
    }
  } catch { /* Sent again with the next choice, or on coming back to the window. */ } finally { sending = false; }
}
function follow({ data }: Reading<{ choices: Choices }>) {
  if (!data) return;
  for (const key of APP_CHOICES) {
    const value = data.choices[key], mine = here(key);
    if (unsent.has(key)) continue;
    // Chosen before the server kept choices: handed over once.
    if (value === undefined) { if (mine !== null) unsent.set(key, mine); continue; }
    if (value === mine) continue;
    try { localStorage.setItem(key, value); } catch { continue; }
    // Who watches for a change made in another window hears this one the same way.
    dispatchEvent(new StorageEvent('storage', { key, oldValue: mine, newValue: value }));
  }
  if (unsent.size) void send();
}

/** Settles when the choices are in this browser, or after a moment when the server is slow; they then follow by themselves. */
export async function openChoices() {
  addEventListener(CHOSEN, event => {
    const { key, value } = (event as CustomEvent<{ key: string; value: string }>).detail;
    unsent.set(key, value); void send();
  });
  kept.subscribe(follow);
  const comeBack = () => { if (!document.hidden) kept.nudge(); };
  document.addEventListener('visibilitychange', comeBack); addEventListener('focus', comeBack);
  await Promise.race([kept.fresh().catch(() => {}), new Promise(done => setTimeout(done, LONGEST_WAIT))]);
}
