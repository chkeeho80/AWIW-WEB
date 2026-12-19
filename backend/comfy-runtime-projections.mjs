import { createHash } from 'node:crypto';
import { redactSensitiveEntries, redactSensitiveText } from './sensitive-text.mjs';
import { fail } from './app-error.mjs';

const text = (value, limit = 200) => typeof value === 'string' ? value.slice(0, limit) : '';
const liveStates = new Set(['starting', 'starting-slow', 'running', 'stopping']);

export function comfyRuntimeSummary(run, owned = false) {
  if (!run) return { state: 'stopped', owned: false, hasError: false };
  return { id: text(run.id), environmentId: text(run.environmentId), name: text(run.name),
    state: text(run.state, 40), owned, pid: Number.isSafeInteger(run.pid) ? run.pid : null,
    presetId: text(run.presetId), presetName: text(run.presetName), startedAt: text(run.startedAt, 80),
    readyAt: text(run.readyAt, 80), finishedAt: text(run.finishedAt, 80),
    exitCode: Number.isInteger(run.exitCode) ? run.exitCode : null,
    logSequence: Number.isSafeInteger(run.logSequence) ? run.logSequence : 0, hasError: Boolean(run.error) };
}

// The app's own launcher asks for this with detail=run (AI tools do not): the run's settings and error sentences,
// with tokens and keys masked like the log pages, and where the viewed run's log file is on this computer.
const CONFIG_FIELDS = ['memory', 'manager', 'attention', 'previewMethod', 'disableSmartMemory', 'outputDirectory', 'modelsDirectory', 'extraModelPathsConfigs', 'advancedArguments'];
export function comfyRunDetail(run, logPath) {
  const config = run?.config && typeof run.config === 'object' ? Object.fromEntries(CONFIG_FIELDS.filter(key => key in run.config)
    .map(key => [key, key === 'advancedArguments' ? redactSensitiveText(run.config[key]) : run.config[key]])) : undefined;
  return { ...(config ? { config } : {}), error: redactSensitiveText(text(run?.error, 2000)), logError: redactSensitiveText(text(run?.logError, 2000)), logPath };
}

export function comfyPresetSummary(preferences, presets) {
  return { selectedPresetId: preferences.selectedPresetId, defaultPresetId: preferences.defaultPresetId,
    presets: presets.slice(0, 41).map(item => ({ id: text(item.id), name: text(item.name, 100),
      builtin: Boolean(item.builtin), selected: item.id === preferences.selectedPresetId,
      default: item.id === preferences.defaultPresetId, updatedAt: text(item.updatedAt, 80) })) };
}

// The bounded view is also validated on direct service calls. The browser's
// existing unrestricted Launcher contract remains available without this view.
export function validateRuntimeSummaryRequest(action, body) {
  if (body.view === undefined) return;
  if (body.view !== 'summary') throw fail(400, 'Use the summary Launcher view.');
  const allowed = { readRuntime: ['runId', 'detail'], readRuntimeLogs: ['runId', 'after', 'limit'], readLaunchOptions: [],
    startRuntime: ['presetId'], stopRuntime: ['runId'], restartRuntime: ['runId'] }[action];
  if (!allowed || Object.keys(body).some(key => !['environmentId', 'view', ...allowed].includes(key)))
    throw fail(400, 'Use supported summary Launcher request fields.');
  for (const field of ['runId', 'presetId']) if (body[field] !== undefined
    && (typeof body[field] !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(body[field])))
    throw fail(400, 'Choose a valid launch ' + (field === 'runId' ? 'session' : 'preset') + '.');
  if (body.detail !== undefined && body.detail !== 'run') throw fail(400, 'Use detail=run.');
  if (action === 'startRuntime' && !body.presetId) throw fail(400, 'Choose a saved launch preset.');
  if (['stopRuntime', 'restartRuntime'].includes(action) && !body.runId) throw fail(400, 'Choose the active launch session.');
  if (action === 'readRuntimeLogs') {
    if (body.limit !== undefined && (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 16000))
      throw fail(400, 'Use a log text limit between 1 and 16000 characters.');
    if (body.after !== undefined && (typeof body.after !== 'string' || !body.after || body.after.length > 512))
      throw fail(400, 'Use a valid log cursor.');
  }
}

const fingerprint = entry => createHash('sha256').update(JSON.stringify([entry.seq, entry.at, entry.stream, entry.text])).digest('base64url');
const cursorScope = (environmentId, runId) => createHash('sha256').update(JSON.stringify([environmentId, runId])).digest('base64url');
function readCursor(value, environmentId, runId) {
  if (!value) return null;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error();
    const decoded = Buffer.from(value, 'base64url');
    if (decoded.toString('base64url') !== value) throw new Error();
    const cursor = JSON.parse(decoded.toString('utf8'));
    if (!Array.isArray(cursor) || cursor.length !== 4 || cursor[0] !== cursorScope(environmentId, runId)
      || !Number.isSafeInteger(cursor[1]) || cursor[1] < 1 || !Number.isSafeInteger(cursor[2]) || cursor[2] < 0
      || typeof cursor[3] !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(cursor[3])) throw new Error();
    return { seq: cursor[1], offset: cursor[2], hash: cursor[3] };
  } catch { throw fail(409, 'This log cursor is no longer valid. Read the current log without a cursor.'); }
}
const writeCursor = (environmentId, runId, entry, offset) => Buffer.from(JSON.stringify([
  cursorScope(environmentId, runId), entry.seq, offset, fingerprint(entry),
])).toString('base64url');
const splitSurrogate = (value, offset) => offset > 0 && offset < value.length
  && /[\uD800-\uDBFF]/.test(value[offset - 1]) && /[\uDC00-\uDFFF]/.test(value[offset]);

export function comfyRuntimeLogPage({ environmentId, run, entries, after, limit = 8000 }) {
  const runId = run?.id || '', cursor = readCursor(after, environmentId, runId);
  // Scrub the complete retained entry before slicing. Otherwise a credential
  // could be divided across two pages and escape the redactor on both pages.
  const rows = redactSensitiveEntries(entries).filter(item => Number.isSafeInteger(item.seq) && item.seq > 0).map(item => ({
    seq: item.seq, at: text(item.at, 80), stream: text(item.stream, 40), text: String(item.text ?? ''),
  }));
  let index = 0, offset = 0;
  if (cursor) {
    index = rows.findIndex(item => item.seq === cursor.seq);
    const row = rows[index];
    if (!row || fingerprint(row) !== cursor.hash || cursor.offset > row.text.length || splitSurrogate(row.text, cursor.offset))
      throw fail(409, 'The retained log changed or this cursor was evicted. Read the current log without a cursor.');
    offset = cursor.offset;
    if (offset === row.text.length) { index++; offset = 0; }
  }
  const page = []; let remaining = limit, nextCursor = after || null;
  while (index < rows.length && remaining > 0 && page.length < 100) {
    const row = rows[index];
    // The page limit counts Unicode code points; cursor offsets use UTF-16
    // offsets within the redacted entry. Even limit=1 carries an emoji intact.
    let end = offset, characters = 0;
    while (end < row.text.length && characters < remaining) {
      end += row.text.codePointAt(end) > 0xFFFF ? 2 : 1; characters++;
    }
    const part = row.text.slice(offset, end);
    page.push({ seq: row.seq, at: row.at, stream: row.stream, text: part });
    remaining -= characters; nextCursor = writeCursor(environmentId, runId, row, end);
    if (end < row.text.length) { offset = end; break; }
    index++; offset = 0;
  }
  const hasMore = index < rows.length;
  const retainedTruncated = rows.length ? rows[0].seq > 1
    || rows.some((row, index) => index > 0 && row.seq !== rows[index - 1].seq + 1)
    || rows.at(-1).seq < (run?.logSequence || 0) : Boolean(run?.logSequence > 0);
  return { environmentId, runId, entries: page, nextCursor, hasMore,
    complete: !hasMore && !liveStates.has(run?.state),
    retainedTruncated };
}
