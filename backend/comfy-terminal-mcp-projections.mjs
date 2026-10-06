import { createHash } from 'node:crypto';
import { redactSensitiveText } from './sensitive-text.mjs';

export const terminalRecordFailure = (statusCode, message) => Object.assign(new Error(message), { statusCode });
export const terminalRecordIdentifier = value => typeof value === 'string' && value.length >= 1 && value.length <= 200
  && !/[\p{Cc}\p{Cf}]/u.test(value) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
export const terminalRecordRevision = value => typeof value === 'string' && value.length === 64 && /^[a-f0-9]{64}$/.test(value);
export function terminalRecordInput(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key)
      || !Object.getOwnPropertyDescriptor(value, key).enumerable || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')))
    throw terminalRecordFailure(400, 'Use supported console record fields.');
  return Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(value)).map(([key, field]) => [key, field.value]));
}
export const terminalRecordDigest = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex');
const high = code => code >= 0xd800 && code <= 0xdbff, low = code => code >= 0xdc00 && code <= 0xdfff;
export function terminalRecordText(value, environment, maximum, {label = false, tail = false} = {}) {
  let text = String(value ?? '').toWellFormed();
  const token = typeof environment.token === 'string' ? environment.token : '';
  if (token) text = text.split(token).join('[redacted]');
  text = redactSensitiveText(text).replace(/\bBasic\s+\S+/gi, 'Basic [redacted]')
    .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[redacted]@')
    .replace(/[\p{Cc}\p{Cf}]/gu, char => !label && ['\r', '\n', '\t'].includes(char) ? char : ' ');
  if (label) text = text.replace(/\b[A-Za-z]:[\\/][^\s,;)]*/g, '[path]')
    .replace(/[\\/]{2}[^\s,;)]*/g, '[path]')
    .replace(/(^|\s)\/(?:[^\s/]+\/)+[^\s,;)]*/g, '$1[path]');
  const truncated = text.length > maximum;
  if (truncated) {
    if (tail) { let start = text.length - maximum; if (low(text.charCodeAt(start)) && high(text.charCodeAt(start - 1))) start++; text = text.slice(start); }
    else { let end = maximum; if (high(text.charCodeAt(end - 1)) && low(text.charCodeAt(end))) end--; text = text.slice(0, end); }
  }
  return {text, truncated};
}
const stamp = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value ? value : null;
export function terminalSessionSummary(session, environment, revision, permissions) {
  if (!['starting','ready','running','interrupting','ended'].includes(session.status))
    throw terminalRecordFailure(500,'The stored console session has unsupported status data.');
  const title = terminalRecordText(session.title, environment, 100, {label:true});
  return {environmentId: environment.id, sessionId: session.id, revision, title:title.text, titleTruncated:title.truncated,
    status:session.status,
    createdAt:stamp(session.createdAt), endedAt:stamp(session.endedAt), removedAt:stamp(session.removedAt), removed:Boolean(session.removedAt),
    outputLength: Math.min(String(session.output || '').length, 131072), historyCount: Math.min(session.history?.length || 0, 100),
    retainedTruncated:Boolean(session.outputTruncated), hasError:Boolean(session.error), canRemove:permissions.canRemove, canRestore:permissions.canRestore};
}
export function terminalSavedCommandSummary(command, environment, revision, {content = false} = {}) {
  const name = terminalRecordText(command.name, environment, 100, {label:true});
  const result = {environmentId:environment.id, commandId:command.id, revision, name:name.text, nameTruncated:name.truncated,
    commandLength: Math.min(String(command.command || '').length, 8192)};
  if (content) { const text = terminalRecordText(command.command, environment, 8192); result.command = text.text; result.textTruncated = text.truncated; }
  return result;
}
export function terminalRecordPage(input, {maximumOffset = 100000, maximumLimit = 100, defaultLimit = 30} = {}) {
  const offset = input.offset === undefined ? 0 : input.offset, limit = input.limit === undefined ? defaultLimit : input.limit;
  if (!Number.isInteger(offset) || offset < 0 || offset > maximumOffset || !Number.isInteger(limit) || limit < 1 || limit > maximumLimit
    || input.revision !== undefined && !terminalRecordRevision(input.revision) || offset > 0 && !terminalRecordRevision(input.revision))
    throw terminalRecordFailure(400, 'Use supported console offsets, limits and a revision for continuation.');
  return {offset,limit};
}
export function terminalTextPage(text, offset, limit) {
  if (offset > text.length || low(text.charCodeAt(offset)) && high(text.charCodeAt(offset - 1)))
    throw terminalRecordFailure(400, 'The console output offset must identify a complete character.');
  let end = Math.min(text.length, offset + limit);
  if (high(text.charCodeAt(end - 1)) && low(text.charCodeAt(end))) end--;
  if (end === offset && offset < text.length) throw terminalRecordFailure(400, 'The console output limit must fit a complete character.');
  return {text:text.slice(offset,end),nextOffset:end};
}
export function terminalRecordMcpError(error) {
  const statusCode = [400,404,405,409,499,500,503].includes(error?.statusCode) ? error.statusCode : 500;
  const messages = {400:'Use supported console record identifiers, fields and pagination.',404:'The selected console record was not found in this environment.',
    405:'Use GET for console record reads or POST for record changes.',409:'The console record or environment changed or is still active. Read its current revision before trying again.',
    499:'Console record read was canceled.',500:'The console record operation could not be completed. Inspect local diagnostics before retrying.',503:'Console services are shutting down. Try again after AWIW starts.'};
  return Object.assign(terminalRecordFailure(statusCode,messages[statusCode]), {code:`awiw-console-records-${statusCode}`});
}
