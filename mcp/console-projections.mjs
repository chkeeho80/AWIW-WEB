const invalid = () => { throw Object.assign(new Error('The Comfy console record summary is unsupported.'), { statusCode: 502 }); };
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : invalid();
const controls = /[\p{Cc}\p{Cf}]/u;
const exact = (value, max, pattern) => typeof value === 'string' && value.length <= max && value.isWellFormed()
  && !controls.test(value) && pattern.test(value) ? value : invalid();
const identifier = value => exact(value, 200, /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const digest = value => exact(value, 64, /^[a-f0-9]{64}$/);
const boolean = value => typeof value === 'boolean' ? value : invalid();
const integer = (value, maximum = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= 0 && value <= maximum ? value : invalid();
const text = (value, maximum, label = false) => typeof value === 'string' && value.length <= maximum && value.isWellFormed()
  && !(label ? controls : /[\p{Cf}\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u).test(value)
  && (!label || !/(?:\b[A-Za-z]:[\\/]|(?:^|\s)\/(?:[^\s/]+\/)+)/.test(value)) ? value : invalid();
const timestamp = value => value === null ? null : typeof value === 'string' && value.length === 24
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value ? value : invalid();

function environment(value, input) {
  const environmentId = identifier(value.environmentId);
  if (environmentId !== input.environmentId) invalid();
  return environmentId;
}

function identity(value, input, key) {
  const result = { environmentId: environment(value, input), [key]: identifier(value[key]), revision: digest(value.revision) };
  if (input[key] !== undefined && result[key] !== input[key]) invalid();
  return result;
}

function session(value, input) {
  const source = record(value), result = identity(source, input, 'sessionId');
  const status = ['starting', 'ready', 'running', 'interrupting', 'ended'].includes(source.status) ? source.status : invalid();
  const removed = boolean(source.removed), removedAt = timestamp(source.removedAt);
  const canRemove = boolean(source.canRemove), canRestore = boolean(source.canRestore);
  if (removed !== (removedAt !== null) || canRemove && (removed || status !== 'ended') || canRestore && (!removed || status !== 'ended')
    || canRemove && canRestore) invalid();
  return { ...result, title: text(source.title, 100, true), titleTruncated: boolean(source.titleTruncated), status,
    createdAt: timestamp(source.createdAt), endedAt: timestamp(source.endedAt), removedAt, removed,
    outputLength: integer(source.outputLength, 131072), historyCount: integer(source.historyCount, 100),
    retainedTruncated: boolean(source.retainedTruncated), hasError: boolean(source.hasError), canRemove, canRestore };
}

function page(value, input, {defaultLimit = 30, maximumOffset = 100000, maximumTotal = Number.MAX_SAFE_INTEGER} = {}) {
  const source = record(value), result = { environmentId: environment(source, input), revision: digest(source.revision),
    offset: integer(source.offset, maximumOffset), limit: integer(source.limit, 100), total: integer(source.total, maximumTotal),
    hasMore: boolean(source.hasMore) };
  if (result.offset !== (input.offset ?? 0) || result.limit !== (input.limit ?? defaultLimit) || !result.limit
    || input.revision !== undefined && result.revision !== input.revision || result.offset > result.total
    || result.hasMore !== (result.offset + result.limit < result.total)) invalid();
  return result;
}

function rows(source, key, paged) {
  if (!Array.isArray(source[key]) || source[key].length !== Math.max(0, Math.min(paged.limit, paged.total - paged.offset))) invalid();
  return source[key];
}

export function consoleSessions(value, input = {}) {
  const source = record(value), result = page(source, input), includeRemoved = boolean(source.includeRemoved);
  if (includeRemoved !== (input.includeRemoved ?? false)) invalid();
  const sessions = rows(source, 'sessions', result).map(row => session(row, input));
  if (new Set(sessions.map(row => row.sessionId)).size !== sessions.length || !includeRemoved && sessions.some(row => row.removed)) invalid();
  return { ...result, includeRemoved, sessions };
}

export function consoleSession(value, input = {}) { return session(value, input); }

export function consoleOutput(value, input = {}) {
  const source = record(value), result = identity(source, input, 'sessionId');
  const offset = integer(source.offset, 131072), limit = integer(source.limit, 16000), totalLength = integer(source.totalLength, 131072);
  const output = text(source.text, limit), nextOffset = integer(source.nextOffset, 131072), hasMore = boolean(source.hasMore);
  const complete = boolean(source.complete);
  if (offset !== (input.offset ?? 0) || limit !== (input.limit ?? 8000) || !limit || offset > totalLength
    || input.revision !== undefined && result.revision !== input.revision || nextOffset !== offset + output.length
    || nextOffset > totalLength || hasMore !== (nextOffset < totalLength) || hasMore && output.length === 0) invalid();
  return { ...result, offset, nextOffset, limit, totalLength, text: output, hasMore,
    retainedTruncated: boolean(source.retainedTruncated), complete };
}

export function consoleHistory(value, input = {}) {
  const source = record(value), result = page(source, input, {defaultLimit: 20, maximumOffset: 100, maximumTotal: 100});
  if (result.limit > 20) invalid();
  const sessionId = identifier(source.sessionId);
  if (sessionId !== input.sessionId) invalid();
  const entries = rows(source, 'entries', result).map((value, index) => {
    const row = record(value), position = integer(row.index, 99);
    if (position !== result.offset + index) invalid();
    return { index: position, text: text(row.text, 8192), textTruncated: boolean(row.textTruncated) };
  });
  return { ...result, sessionId, entries };
}

function command(value, input, content) {
  const source = record(value), result = { ...identity(source, input, 'commandId'), name: text(source.name, 100, true),
    nameTruncated: boolean(source.nameTruncated), commandLength: integer(source.commandLength, 8192) };
  return content ? { ...result, command: text(source.command, 8192), textTruncated: boolean(source.textTruncated) } : result;
}

export function consoleSavedCommands(value, input = {}) {
  const source = record(value), result = page(source, input, {maximumTotal: 100});
  const commands = rows(source, 'commands', result).map(row => command(row, input, false));
  if (new Set(commands.map(row => row.commandId)).size !== commands.length) invalid();
  return { ...result, commands };
}

export function consoleSavedCommand(value, input = {}) { return command(value, input, true); }

export function consoleSessionChange(value, input = {}, removed) {
  const result = session(value, input);
  if (result.removed !== removed || result.status !== 'ended' || result.revision === input.expectedRevision) invalid();
  return result;
}

export function consoleCommandRemoval(value, input = {}) {
  const source = record(value), result = identity(source, input, 'commandId');
  if (source.removed !== true) invalid();
  return { ...result, removed: true };
}
