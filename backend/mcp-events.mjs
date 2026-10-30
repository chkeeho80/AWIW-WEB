import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { lstat, open, readFile, rename, unlink } from 'node:fs/promises';
import { ensureTunnelDirectory, inspectTunnelPath, tunnelChildPath } from './mcp-tunnel-storage.mjs';
import { createMcpEventsWebhook } from './mcp-events-webhook.mjs';

const NAME = 'director.review.ready', FILE = 'mcp-events.dpapi.json';
const MAX_BYTES = 2 * 1024 * 1024, MAX_SUBSCRIPTIONS = 32, MAX_EVENTS = 128;
const MIN_TTL = 60_000, DEFAULT_TTL = 3_600_000, MAX_TTL = 86_400_000, ROTATION = 300_000;
const pending = new Set(['pending', 'retry', 'paused-auth', 'paused-source', 'delivering']);
const statuses = new Set([...pending, 'received', 'failed', 'stale', 'expired', 'unsubscribed', 'revoked']);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => object(value) && Object.keys(value).every(key => allowed.includes(key));
const canonical = value => JSON.stringify(value, (_key, item) => object(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
const digest = value => createHash('sha256').update(typeof value === 'string' ? value : canonical(value)).digest('hex');
const readyWorkKey = value => {
  const { reason: _reason, ...snapshot } = value;
  return digest(snapshot.basisFingerprint === undefined ? snapshot : {
    projectId: snapshot.projectId, operationId: snapshot.operationId, sourceRevision: snapshot.sourceRevision,
    basisFingerprint: snapshot.basisFingerprint, range: snapshot.range ?? null, phase: snapshot.phase ?? null,
  });
};
const iso = value => new Date(value).toISOString();
const timestamp = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const safeReasons = new Set(['invalid_url', 'non_public_address', 'dns_failed', 'timeout', 'redirect', 'response_too_large', 'challenge_failed', 'transport_failed', 'invalid_secret']);
const eventReasons = new Set([...safeReasons, 'callback_status', 'authorization_unavailable', 'source_inspection_unavailable', 'source_not_ready', 'source_changed', 'principal_changed']);
const failure = (reason, statusCode = 400, code = -32015) => Object.assign(new Error('The MCP event request could not be completed.'), { code, statusCode, data: { reason } });
const callbackFailure = error => { const reason = error?.reason || error?.data?.reason; return failure(safeReasons.has(reason) ? reason : 'transport_failed', error?.statusCode === 403 ? 403 : 400); };
const storageFailure = () => failure('storage_unavailable', 503);
const principalKey = value => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,200}$/.test(value) ? digest(value) : null;
function callback(value) {
  try { const parsed = new URL(value); if (typeof value !== 'string' || value.length > 2048 || parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) throw Error(); return parsed.href; }
  catch { throw failure('invalid_url'); }
}
function signingSecret(value) {
  if (typeof value !== 'string' || !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length > 96) throw failure('invalid_secret');
  const encoded = value.slice(6), bytes = Buffer.from(encoded, 'base64');
  if (bytes.length < 24 || bytes.length > 64 || bytes.toString('base64').replace(/=+$/, '') !== encoded.replace(/=+$/, '')) throw failure('invalid_secret');
  return 'whsec_' + bytes.toString('base64');
}
function filter(value) {
  if (!keys(value, ['projectId']) || !identifier(value.projectId)) throw failure('invalid_arguments', 400, -32602);
  return { projectId: value.projectId };
}
function exactRead(value, projectId, evidence = false) {
  if (!keys(value, ['toolName', 'arguments']) || !keys(value.arguments, evidence ? ['projectId', 'evidenceId', 'offset', 'limit'] : ['projectId'])
    || value.arguments.projectId !== projectId || value.toolName !== (evidence ? 'awiw_app_director_evidence_get' : 'awiw_app_director_film_get')) throw failure('invalid_snapshot', 503);
  if (evidence && (!uuid(value.arguments.evidenceId) || value.arguments.offset !== undefined && (!Number.isSafeInteger(value.arguments.offset) || value.arguments.offset < 0)
    || value.arguments.limit !== undefined && (!Number.isSafeInteger(value.arguments.limit) || value.arguments.limit < 1 || value.arguments.limit > 50))) throw failure('invalid_snapshot', 503);
  return structuredClone(value);
}
function readySnapshot(value, projectId) {
  if (!keys(value, ['projectId', 'projectRevision', 'operationId', 'sourceRevision', 'read', 'evidenceReads', 'basisFingerprint', 'range', 'phase'])
    || value.projectId !== projectId || !Number.isSafeInteger(value.projectRevision) || value.projectRevision < 1
    || !uuid(value.operationId) || !hash(value.sourceRevision)) throw failure('invalid_snapshot', 503);
  const result = { projectId, projectRevision: value.projectRevision, operationId: value.operationId, sourceRevision: value.sourceRevision, read: exactRead(value.read, projectId) };
  if (value.phase !== undefined) { if (value.phase !== 'final-result-ready') throw failure('invalid_snapshot', 503); result.phase = value.phase; }
  if (value.evidenceReads !== undefined) {
    if (!Array.isArray(value.evidenceReads) || value.evidenceReads.length > 8) throw failure('invalid_snapshot', 503);
    result.evidenceReads = value.evidenceReads.map(item => exactRead(item, projectId, true));
  }
  if (value.basisFingerprint !== undefined) { if (!hash(value.basisFingerprint)) throw failure('invalid_snapshot', 503); result.basisFingerprint = value.basisFingerprint; }
  if (value.range !== undefined) {
    if (!keys(value.range, ['start', 'end']) || !Number.isFinite(value.range.start) || !Number.isFinite(value.range.end)
      || value.range.start < 0 || value.range.end <= value.range.start || value.range.end > 14_400) throw failure('invalid_snapshot', 503);
    result.range = { start: value.range.start, end: value.range.end };
  }
  return result;
}

const readSchema = { type: 'object', properties: { toolName: { const: 'awiw_app_director_film_get' }, arguments: { type: 'object', properties: { projectId: { type: 'string' } }, required: ['projectId'], additionalProperties: false } }, required: ['toolName', 'arguments'], additionalProperties: false };
const evidenceReadSchema = { type: 'object', properties: { toolName: { const: 'awiw_app_director_evidence_get' }, arguments: { type: 'object', properties: { projectId: { type: 'string' }, evidenceId: { type: 'string' }, offset: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['projectId', 'evidenceId'], additionalProperties: false } }, required: ['toolName', 'arguments'], additionalProperties: false };
export const directorReviewReadyEvent = Object.freeze({ name: NAME,
  description: 'An existing Director scene or current rendered result is ready for the next authorized work, or that work was explicitly resumed. Delivery acknowledges receipt only; it is not AI execution, a judgment, approval or completed film.', delivery: ['webhook'],
  inputSchema: { type: 'object', properties: { projectId: { type: 'string', description: 'The existing Director work to monitor.' } }, required: ['projectId'], additionalProperties: false },
  payloadSchema: { type: 'object', properties: { projectId: { type: 'string' }, projectRevision: { type: 'integer', minimum: 1 }, operationId: { type: 'string' }, sourceRevision: { type: 'string' },
    reason: { type: 'string', enum: ['ready', 'resume'] }, read: readSchema, evidenceReads: { type: 'array', maxItems: 8, items: evidenceReadSchema }, basisFingerprint: { type: 'string' },
    phase: { type: 'string', enum: ['final-result-ready'] },
    range: { type: 'object', properties: { start: { type: 'number', minimum: 0 }, end: { type: 'number' } }, required: ['start', 'end'], additionalProperties: false } },
  required: ['projectId', 'projectRevision', 'operationId', 'sourceRevision', 'reason', 'read'], additionalProperties: false } });

/** A bounded event outbox, not an AI scheduler or a creative-judgment owner. */
export async function createMcpEvents({ directory, authorizePrincipal, assertProject, getReady, protect, unprotect, webhook = createMcpEventsWebhook(), nowImpl = Date.now, pollMs = 1000 } = {}) {
  if (typeof authorizePrincipal !== 'function' || typeof getReady !== 'function' || typeof protect !== 'function' || typeof unprotect !== 'function'
    || typeof webhook?.verify !== 'function' || typeof webhook?.send !== 'function' || typeof nowImpl !== 'function'
    || assertProject !== undefined && typeof assertProject !== 'function' || !Number.isSafeInteger(pollMs) || pollMs < 1 || pollMs > 60_000) throw new TypeError('Use the bounded MCP event owner dependencies.');
  const validProject = assertProject || (async projectId => Boolean(await getReady(projectId)));
  const file = tunnelChildPath(directory, FILE), aad = Buffer.from('AWIW.MCP.Events.v1');
  let state = { version: 1, subscriptions: [], events: [] }, key, wrappedKey, closed = false, failed = false, tail = Promise.resolve(), timer, pumping = false;
  const verified = new Map();
  const now = () => { const value = nowImpl(); if (!Number.isSafeInteger(value) || value < 0) throw storageFailure(); return value; };
  async function publish(next) {
    let temporary;
    try {
      const plain = Buffer.from(JSON.stringify(next));
      if (plain.length > MAX_BYTES * 0.65) throw storageFailure();
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv); cipher.setAAD(aad);
      const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]); plain.fill(0);
      const output = JSON.stringify({ version: 1, protection: 'windows-dpapi-aes-256-gcm', wrappedKey, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }) + '\n';
      if (Buffer.byteLength(output) > MAX_BYTES) throw storageFailure();
      await ensureTunnelDirectory(directory); await inspectTunnelPath(file, { allowMissing: true });
      temporary = tunnelChildPath(directory, `.mcp-events-${randomUUID()}.tmp`);
      const handle = await open(temporary, 'wx', 0o600);
      try { await handle.writeFile(output, 'utf8'); await handle.sync(); } finally { await handle.close(); }
      await inspectTunnelPath(temporary); await inspectTunnelPath(file, { allowMissing: true }); await rename(temporary, file); temporary = undefined;
      state = next;
    } catch { failed = true; throw storageFailure(); }
    finally { if (temporary) { try { await inspectTunnelPath(temporary, { allowMissing: true }); await unlink(temporary); } catch { /* Keep a failed persistence boundary closed. */ } } }
  }
  const edit = async fn => { const next = structuredClone(state), result = await fn(next); await publish(next); return result; };
  function queue(fn) {
    if (closed || failed) return Promise.reject(failure(closed ? 'closed' : 'storage_unavailable', 503));
    const task = tail.then(() => { if (closed || failed) throw failure(closed ? 'closed' : 'storage_unavailable', 503); return fn(); });
    tail = task.catch(() => {}); return task;
  }
  async function currentOwner(expected) {
    let actual; try { actual = principalKey(await authorizePrincipal()); } catch { return null; }
    return expected === undefined ? actual : actual === expected ? actual : null;
  }
  async function requireOwner(principal) {
    const wanted = principalKey(principal); if (!wanted || !await currentOwner(wanted)) throw failure('not_authorized', 403);
    return wanted;
  }
  async function inspectReady(projectId) { const value = await getReady(projectId); return value === null || value === undefined ? null : readySnapshot(value, projectId); }
  function trim(next) {
    const time = now();
    for (const sub of next.subscriptions) {
      if (sub.expiresAt <= time && sub.status === 'active') sub.status = 'expired';
      if (sub.previousSecretExpiresAt <= time) { delete sub.previousSecret; delete sub.previousSecretExpiresAt; }
    }
    for (const event of next.events) { const sub = next.subscriptions.find(item => item.id === event.subscriptionId); if (pending.has(event.status) && (!sub || sub.status !== 'active')) { event.status = sub?.status || 'unsubscribed'; event.updatedAt = iso(time); } }
    // Retain active subscriptions and their delivery ledger. Eviction cannot turn
    // an uncertain live event into permission to send a fresh duplicate.
    if (next.subscriptions.length >= MAX_SUBSCRIPTIONS || next.events.length >= MAX_EVENTS) {
      const removable = new Set(next.subscriptions.filter(sub => sub.status !== 'active').map(sub => sub.id));
      next.subscriptions = next.subscriptions.filter(sub => !removable.has(sub.id));
      next.events = next.events.filter(event => !removable.has(event.subscriptionId));
    }
  }
  function enqueue(next, sub, snapshot, reason, requestId) {
    const snapshotKey = digest(snapshot), id = 'evt_' + digest({ subscriptionId: sub.id, reason, ...(reason === 'resume' ? { requestId } : { snapshotKey }) });
    // Revision/evidence-list refreshes alone do not restart received or failed
    // current work, or reset its bounded transport budget under a new event ID.
    if (reason === 'ready') {
      const work = next.events.filter(item => item.subscriptionId === sub.id && item.reason === 'ready'
        && readyWorkKey(item.payload.data) === readyWorkKey(snapshot));
      if (work.some(item => ['received', 'failed'].includes(item.status)) || work.reduce((sum, item) => sum + item.attempts, 0) >= 3) return null;
    }
    const prior = next.events.find(item => item.id === id);
    if (prior) {
      if (prior.snapshotKey !== snapshotKey) throw failure('request_conflict', 409);
      // A renewed lease may recover its original unfinished delivery, retaining
      // the same identity and retry budget. Received/failed work is not replayed.
      if (reason === 'ready' && prior.status === 'expired' && !prior.receivedAt && prior.attempts < 3) {
        prior.status = 'pending'; prior.nextAttemptAt = now(); prior.updatedAt = iso(now()); delete prior.failureReason;
        return prior.id;
      }
      return null;
    }
    if (reason === 'ready' && sub.lastReadyKey === snapshotKey) return null;
    if (next.events.length >= MAX_EVENTS) throw failure('capacity', 409);
    const time = now();
    next.events.push({ id, subscriptionId: sub.id, projectId: sub.projectId, snapshotKey, ...(requestId ? { requestId } : {}), reason,
      payload: { eventId: id, name: NAME, timestamp: iso(time), data: { ...snapshot, reason }, cursor: null },
      status: 'pending', attempts: 0, nextAttemptAt: time, createdAt: iso(time), updatedAt: iso(time) });
    if (reason === 'ready') sub.lastReadyKey = snapshotKey;
    return id;
  }
  function schedule(delay = pollMs) {
    if (closed || failed || timer || pumping || !state.events.some(item => pending.has(item.status))) return;
    timer = setTimeout(() => { timer = undefined; void pump(); }, delay); timer.unref?.();
  }
  async function pump() {
    if (closed || failed || pumping) return;
    pumping = true;
    try { await queue(async () => {
      const next = structuredClone(state); trim(next);
      const event = next.events.find(item => pending.has(item.status) && item.nextAttemptAt <= now());
      if (!event) { if (canonical(next) !== canonical(state)) await publish(next); return; }
      const sub = next.subscriptions.find(item => item.id === event.subscriptionId);
      if (!sub || sub.status !== 'active') { await publish(next); return; }
      let owner; try { owner = principalKey(await authorizePrincipal()); } catch { owner = null; }
      if (!owner) { event.status = 'paused-auth'; event.failureReason = 'authorization_unavailable'; event.nextAttemptAt = now() + pollMs; event.updatedAt = iso(now()); await publish(next); return; }
      if (owner !== sub.owner) { sub.status = 'revoked'; event.status = 'revoked'; event.failureReason = 'principal_changed'; event.updatedAt = iso(now()); await publish(next); return; }
      let fresh;
      try { if (!await validProject(sub.projectId)) throw Error(); fresh = await inspectReady(sub.projectId); }
      catch { event.status = 'paused-source'; event.failureReason = 'source_inspection_unavailable'; event.nextAttemptAt = now() + pollMs; event.updatedAt = iso(now()); await publish(next); return; }
      if (!fresh) { event.status = 'paused-source'; event.failureReason = 'source_not_ready'; event.nextAttemptAt = now() + pollMs; event.updatedAt = iso(now()); await publish(next); return; }
      if (digest(fresh) !== event.snapshotKey) {
        event.status = 'stale'; event.failureReason = 'source_changed'; event.updatedAt = iso(now());
        // Reject stale metadata without losing the current unfinished work.
        // A full ledger remains bounded; it never licenses replay of old work.
        try { enqueue(next, sub, fresh, 'ready'); } catch (error) { if (error?.data?.reason !== 'capacity') throw error; }
        await publish(next); return;
      }
      // A source inspection can await filesystem/owner work. Recheck access at
      // the actual send boundary rather than trusting its earlier decision.
      let finalOwner; try { finalOwner = principalKey(await authorizePrincipal()); } catch { finalOwner = null; }
      if (!finalOwner || finalOwner !== sub.owner) {
        event.status = finalOwner ? 'revoked' : 'paused-auth'; event.failureReason = finalOwner ? 'principal_changed' : 'authorization_unavailable';
        if (finalOwner) sub.status = 'revoked'; else event.nextAttemptAt = now() + pollMs;
        event.updatedAt = iso(now()); await publish(next); return;
      }
      const workAttempts = event.reason === 'ready' ? next.events.filter(item => item.subscriptionId === sub.id && item.reason === 'ready'
        && readyWorkKey(item.payload.data) === readyWorkKey(event.payload.data)).reduce((sum, item) => sum + item.attempts, 0) : event.attempts;
      if (workAttempts >= 3) { event.status = 'failed'; event.updatedAt = iso(now()); await publish(next); return; }
      event.status = 'delivering'; event.attempts++; event.updatedAt = iso(now()); await publish(next);
      let outcome, sendError;
      try { outcome = await webhook.send({ id: sub.id, url: sub.url, secret: sub.secret, ...(sub.previousSecret && sub.previousSecretExpiresAt > now() ? { previousSecret: sub.previousSecret } : {}) }, structuredClone(event.payload)); }
      catch (error) { sendError = error; }
      const settled = structuredClone(state), saved = settled.events.find(item => item.id === event.id);
      saved.updatedAt = iso(now());
      const status = Number.isInteger(outcome?.status) ? outcome.status : null;
      if (status >= 100 && status <= 599) saved.lastHttpStatus = status;
      if (!sendError && outcome?.accepted === true && status >= 200 && status < 300) { saved.status = 'received'; saved.receivedAt = iso(now()); delete saved.failureReason; }
      else {
        const transient = sendError ? ['timeout', 'dns_failed', 'transport_failed'].includes(sendError.reason)
          : status === 408 || status === 429 || status >= 500 && status <= 599;
        saved.status = transient && saved.attempts < 3 && status !== 410 && status !== 413 ? 'retry' : 'failed';
        saved.failureReason = sendError && safeReasons.has(sendError.reason) ? sendError.reason : status ? 'callback_status' : 'transport_failed';
        if (saved.status === 'retry') saved.nextAttemptAt = now() + Math.max(1000, pollMs) * 2 ** (saved.attempts - 1);
      }
      await publish(settled);
    }); } catch { /* Event diagnostics and callbacks cannot fail production work. */ }
    finally { pumping = false; schedule(); }
  }
  try {
    await ensureTunnelDirectory(directory); await inspectTunnelPath(file, { allowMissing: true });
    let envelope;
    try { const info = await lstat(file); if (!info.isFile() || info.nlink !== 1 || info.size > MAX_BYTES) throw storageFailure(); envelope = JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw storageFailure(); }
    if (envelope) {
      if (!keys(envelope, ['version', 'protection', 'wrappedKey', 'iv', 'tag', 'ciphertext']) || envelope.version !== 1 || envelope.protection !== 'windows-dpapi-aes-256-gcm'
        || typeof envelope.wrappedKey !== 'string' || envelope.wrappedKey.length > 65_536 || !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.wrappedKey)
        || !/^[A-Za-z0-9+/]{16}$/.test(envelope.iv) || !/^[A-Za-z0-9+/]{22}==$/.test(envelope.tag) || typeof envelope.ciphertext !== 'string') throw storageFailure();
      wrappedKey = envelope.wrappedKey; const decoded = await unprotect(wrappedKey);
      if (typeof decoded !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(decoded)) throw storageFailure();
      key = Buffer.from(decoded, 'base64'); if (key.length !== 32) throw storageFailure();
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64')); decipher.setAAD(aad); decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      const plain = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]);
      try { state = JSON.parse(plain.toString('utf8')); } finally { plain.fill(0); }
      if (!keys(state, ['version', 'subscriptions', 'events']) || state.version !== 1 || !Array.isArray(state.subscriptions) || state.subscriptions.length > MAX_SUBSCRIPTIONS
        || !Array.isArray(state.events) || state.events.length > MAX_EVENTS) throw storageFailure();
      const ids = new Set();
      for (const sub of state.subscriptions) {
        if (!keys(sub, ['id', 'owner', 'name', 'projectId', 'url', 'secret', 'createdAt', 'status', 'updatedAt', 'expiresAt', 'previousSecret', 'previousSecretExpiresAt', 'lastReadyKey'])
          || !/^sub_[a-f0-9]{64}$/.test(sub.id) || ids.has(sub.id) || !hash(sub.owner) || sub.name !== NAME || !identifier(sub.projectId)
          || !['active', 'expired', 'unsubscribed', 'revoked'].includes(sub.status) || !Number.isSafeInteger(sub.expiresAt) || sub.expiresAt < 0
          || !timestamp(sub.createdAt) || !timestamp(sub.updatedAt) || sub.lastReadyKey !== undefined && !hash(sub.lastReadyKey)
          || callback(sub.url) !== sub.url || signingSecret(sub.secret) !== sub.secret || sub.previousSecret !== undefined
            && (signingSecret(sub.previousSecret) !== sub.previousSecret || !Number.isSafeInteger(sub.previousSecretExpiresAt))) throw storageFailure();
        if (sub.id !== 'sub_' + digest({ owner: sub.owner, url: sub.url, name: NAME, arguments: { projectId: sub.projectId } })) throw storageFailure();
        ids.add(sub.id);
      }
      const eventIds = new Set();
      for (const event of state.events) {
        if (!keys(event, ['id', 'subscriptionId', 'projectId', 'snapshotKey', 'requestId', 'reason', 'payload', 'status', 'attempts', 'nextAttemptAt', 'createdAt', 'updatedAt', 'receivedAt', 'failureReason', 'lastHttpStatus'])
          || !/^evt_[a-f0-9]{64}$/.test(event.id) || eventIds.has(event.id) || !ids.has(event.subscriptionId) || !identifier(event.projectId)
          || !hash(event.snapshotKey) || !statuses.has(event.status) || !Number.isSafeInteger(event.attempts) || event.attempts < 0 || event.attempts > 3
          || !Number.isSafeInteger(event.nextAttemptAt) || !keys(event.payload, ['eventId', 'name', 'timestamp', 'data', 'cursor'])
          || !timestamp(event.createdAt) || !timestamp(event.updatedAt) || !timestamp(event.payload.timestamp) || event.receivedAt !== undefined && !timestamp(event.receivedAt)
          || event.payload.eventId !== event.id || event.payload.name !== NAME || event.payload.cursor !== null || !['ready', 'resume'].includes(event.reason)
          || event.reason === 'resume' && !uuid(event.requestId) || event.requestId !== undefined && !uuid(event.requestId)
          || event.failureReason !== undefined && !eventReasons.has(event.failureReason)
          || event.lastHttpStatus !== undefined && (!Number.isSafeInteger(event.lastHttpStatus) || event.lastHttpStatus < 100 || event.lastHttpStatus > 599)
          || event.projectId !== state.subscriptions.find(sub => sub.id === event.subscriptionId).projectId) throw storageFailure();
        const { reason, ...snapshot } = event.payload.data || {};
        if (reason !== event.reason || digest(readySnapshot(snapshot, event.projectId)) !== event.snapshotKey) throw storageFailure();
        if (event.id !== 'evt_' + digest({ subscriptionId: event.subscriptionId, reason: event.reason,
          ...(event.reason === 'resume' ? { requestId: event.requestId } : { snapshotKey: event.snapshotKey }) })) throw storageFailure();
        if (event.status === 'delivering') { event.status = 'retry'; event.nextAttemptAt = now(); }
        eventIds.add(event.id);
      }
    } else { key = randomBytes(32); wrappedKey = await protect(key.toString('base64')); if (typeof wrappedKey !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(wrappedKey) || wrappedKey.length > 65_536) throw storageFailure(); await publish(state); }
  } catch { key?.fill(0); throw storageFailure(); }

  async function protocol(principal, method, params = {}) {
    return queue(async () => {
      const owner = await requireOwner(principal);
      if (method === 'events/list') {
        if (!keys(params, ['cursor']) || params.cursor !== undefined && params.cursor !== null) throw failure('invalid_arguments', 400, -32602);
        return { events: [structuredClone(directorReviewReadyEvent)] };
      }
      if (!['events/subscribe', 'events/unsubscribe'].includes(method)) throw failure('method_not_found', 404, -32601);
      const subscribe = method === 'events/subscribe';
      if (!keys(params, subscribe ? ['name', 'arguments', 'delivery', 'cursor', 'ttlMs'] : ['name', 'arguments', 'delivery']) || params.name !== NAME
        || !keys(params.delivery, subscribe ? ['mode', 'url', 'secret'] : ['mode', 'url']) || params.delivery.mode !== 'webhook'
        || params.cursor !== undefined && params.cursor !== null) throw failure('invalid_arguments', 400, -32602);
      const args = filter(params.arguments), url = callback(params.delivery.url), id = 'sub_' + digest({ owner, url, name: NAME, arguments: args });
      if (!subscribe) {
        await edit(next => { trim(next); const sub = next.subscriptions.find(item => item.id === id); if (!sub) return;
          sub.status = 'unsubscribed'; sub.updatedAt = iso(now()); for (const event of next.events) if (event.subscriptionId === id && pending.has(event.status)) { event.status = 'unsubscribed'; event.updatedAt = iso(now()); } });
        return {};
      }
      const secret = signingSecret(params.delivery.secret);
      if (params.ttlMs !== undefined && params.ttlMs !== null && (!Number.isSafeInteger(params.ttlMs) || params.ttlMs < 1)) throw failure('invalid_arguments', 400, -32602);
      const lifetime = params.ttlMs === null || params.ttlMs === undefined ? DEFAULT_TTL : Math.max(MIN_TTL, Math.min(MAX_TTL, params.ttlMs));
      let allowed; try { allowed = await validProject(args.projectId); } catch { throw failure('resource_unavailable', 503); }
      if (!allowed) throw failure('not_authorized', 403);
      const verificationKey = digest({ owner, url, secret });
      if ((verified.get(verificationKey) || 0) <= now()) {
        try { const checked = await webhook.verify({ id, url, secret }); if (checked?.verified !== true) throw failure('challenge_failed'); }
        catch (error) { throw callbackFailure(error); }
        if (verified.size >= 64) verified.delete(verified.keys().next().value);
        verified.set(verificationKey, now() + ROTATION);
      }
      if (!await currentOwner(owner)) throw failure('not_authorized', 403);
      try { if (!await validProject(args.projectId)) throw failure('not_authorized', 403); }
      catch (error) { if (error?.data?.reason === 'not_authorized') throw error; throw failure('resource_unavailable', 503); }
      let snapshot; try { snapshot = await inspectReady(args.projectId); } catch { snapshot = null; }
      const response = await edit(next => {
        trim(next); let sub = next.subscriptions.find(item => item.id === id);
        if (!sub) { if (next.subscriptions.length >= MAX_SUBSCRIPTIONS) throw failure('capacity', 409);
          sub = { id, owner, name: NAME, projectId: args.projectId, url, secret, createdAt: iso(now()), status: 'active' }; next.subscriptions.push(sub); }
        else if (sub.secret !== secret) { sub.previousSecret = sub.secret; sub.previousSecretExpiresAt = now() + ROTATION; sub.secret = secret; }
        sub.expiresAt = now() + lifetime; sub.status = 'active'; sub.updatedAt = iso(now());
        if (snapshot) enqueue(next, sub, snapshot, 'ready');
        return { id, refreshBefore: iso(sub.expiresAt), cursor: null, truncated: false };
      });
      schedule(0); return response;
    });
  }
  async function notify({ projectId, requestId, reason = 'ready' } = {}) {
    return queue(async () => {
      if (!identifier(projectId) || !['ready', 'resume'].includes(reason) || reason === 'resume' && !uuid(requestId)
        || requestId !== undefined && !uuid(requestId)) throw failure('invalid_arguments', 400, -32602);
      const owner = await currentOwner(); if (!owner) return { eventIds: [], queued: 0, reason: 'authorization-unavailable' };
      if (!state.subscriptions.some(sub => sub.owner === owner && sub.status === 'active' && sub.expiresAt > now() && sub.projectId === projectId))
        return { eventIds: [], queued: 0, reason: 'no-active-subscriptions' };
      let snapshot; try { if (!await validProject(projectId)) return { eventIds: [], queued: 0, reason: 'project-unavailable' }; snapshot = await inspectReady(projectId); }
      catch { return { eventIds: [], queued: 0, reason: 'source-inspection-unavailable' }; }
      if (!snapshot) return { eventIds: [], queued: 0, reason: 'source-not-ready' };
      const result = await edit(next => {
        trim(next); const eventIds = [];
        if (reason === 'resume' && next.events.some(event => next.subscriptions.find(sub => sub.id === event.subscriptionId)?.owner === owner
          && event.requestId === requestId && event.reason === reason && (event.projectId !== projectId || event.snapshotKey !== digest(snapshot)))) throw failure('request_conflict', 409);
        for (const sub of next.subscriptions.filter(item => item.owner === owner && item.status === 'active' && item.projectId === projectId)) {
          const id = enqueue(next, sub, snapshot, reason, requestId); if (id) eventIds.push(id);
        }
        return { eventIds, queued: eventIds.length };
      }); schedule(0); return result;
    });
  }
  function snapshot() {
    return { schemaVersion: 1, available: !closed && !failed, checkedAt: iso(now()), subscriptionCount: state.subscriptions.length, eventCount: state.events.length,
      subscriptions: state.subscriptions.map(sub => ({ id: sub.id, projectId: sub.projectId, status: sub.expiresAt <= now() && sub.status === 'active' ? 'expired' : sub.status, createdAt: sub.createdAt, updatedAt: sub.updatedAt, refreshBefore: iso(sub.expiresAt) })),
      events: state.events.map(event => ({ eventId: event.id, subscriptionId: event.subscriptionId, projectId: event.projectId, status: event.status, attempts: event.attempts, createdAt: event.createdAt, updatedAt: event.updatedAt,
        ...(event.receivedAt ? { receivedAt: event.receivedAt } : {}), ...(event.lastHttpStatus ? { lastHttpStatus: event.lastHttpStatus } : {}), ...(event.failureReason ? { failureReason: event.failureReason } : {}) })),
      receiptIsAiCompletion: false, filmModified: false };
  }
  // Completion can occur while the application is stopped, leaving no event to
  // replay. Recover current ready work once for active retained subscriptions.
  // This queues read references only and cannot start or certify host AI work.
  for (const projectId of new Set(state.subscriptions.filter(sub => sub.status === 'active' && sub.expiresAt > now()).map(sub => sub.projectId))) {
    try { await notify({ projectId }); } catch { /* Source/auth/capacity failures preserve ordinary current-work recovery. */ }
  }
  schedule();
  return { protocol, notify, snapshot, async close() { if (closed) return; closed = true; clearTimeout(timer); timer = undefined; await tail; key?.fill(0); verified.clear(); } };
}
