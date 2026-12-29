// When an AI has stopped rather than being slow, and which failures another AI can take over from. One place for the
// app's own questions (ai-brain.mjs), the canvas and Synavique.

// How long each may send nothing at all while it works. Measured on one long request (2026-12-29): Claude was never silent
// for more than 2 s, Gemini 8 s, Grok 10 s; Codex sends nothing until it is done, almost three minutes.
const QUIET = { claude: 60_000, gemini: 60_000, grok: 60_000, codex: 300_000 };
export const quietLimit = provider => QUIET[provider] || 300_000;

const REASONS = { TIMEOUT: 'quiet', RATE_LIMITED: 'limit', AUTH_REQUIRED: 'login', API_AUTH_DISABLED: 'login', NOT_INSTALLED: 'login', CLI_NOT_READY: 'login',
  NETWORK_ERROR: 'failed', PROVIDER_FAILED: 'failed', CLI_CLOSED: 'failed', CLI_START_FAILED: 'failed', EMPTY_RESPONSE: 'failed', ACP_REQUEST_FAILED: 'failed', ACP_TURN_FAILED: 'failed' };
/** Why this AI could not answer, when another one could: quiet, limit, login or failed. '' for anything else (a stop, a wrong request). */
export const handoverReason = error => REASONS[error?.code] || '';

/** The words of an AI that was stopped for sending nothing. */
export function silence(timeout) {
  const minutes = Math.max(1, Math.round(timeout / 60000));
  return `The AI CLI sent nothing for ${minutes} minute${minutes === 1 ? '' : 's'}, so it was stopped.`;
}

/** Watches one AI at work: `since` is when it last gave a sign, once that is too long ago. `busy` says it waits for something
    of ours (a tool, the person's yes); that is not its silence. */
export function watchQuiet(provider, { onChange = () => {}, busy = () => false, limit = quietLimit(provider) } = {}) {
  let last = Date.now(), since = null, timer;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { if (busy()) { last = Date.now(); arm(); return; } since = last; onChange(); }, limit); timer.unref?.(); };
  const calm = () => { if (since !== null) { since = null; onChange(); } };
  arm();
  return {
    get since() { return since && new Date(since).toISOString(); },
    heard() { last = Date.now(); arm(); calm(); },
    /** The person waits on: it says so again after as long once more. */
    wait() { arm(); calm(); },
    close() { clearTimeout(timer); calm(); },
  };
}
