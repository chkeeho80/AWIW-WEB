import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { lstat, open, readFile, unlink } from 'node:fs/promises';
import { errors } from 'oidc-provider';
import { runTunnelDpapi } from './mcp-tunnel-credentials.mjs';
import { ensureTunnelDirectory, inspectTunnelPath, tunnelChildPath } from './mcp-tunnel-storage.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { isObject as plainObject } from './plain-values.mjs';

const FILE = 'remote-oauth.dpapi.json';
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_RECORDS = 768;
const DAY_SECONDS = 24 * 60 * 60;
const failure = () => Object.assign(new Error('Saved remote OAuth approval could not be protected or restored. Forget the saved approval before authorizing again.'), { code: 'REMOTE_OAUTH_STORAGE_UNAVAILABLE', statusCode: 503 });
const hashIssuer = issuer => createHash('sha256').update(new URL(issuer).origin).digest('hex');
const encoded = (value, min, max) => typeof value === 'string' && value.length >= min && value.length <= max && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
const UNAPPROVED_CLIENTS = 24;
/**
 * Anyone who knows the address can register, so what nobody approved must not use up the room: the newest registrations
 * without an approval stay, and when it is full the oldest record without one goes, then the oldest refresh token already
 * used (each renewal leaves one). False when all the rest is approved and in use.
 */
export function makeOAuthRoom(records, model, limit = MAX_RECORDS) {
  const approved = new Set([...records.values()].filter(item => item.model === 'Grant').map(item => item.payload.clientId));
  const open = ([, item]) => item.model === 'Client' ? !approved.has(item.payload.client_id ?? item.id) : item.model !== 'Grant' && !item.payload.grantId;
  if (model === 'Client') {
    const clients = [...records].filter(row => row[1].model === 'Client' && open(row));
    for (const [key] of clients.slice(0, Math.max(0, clients.length - UNAPPROVED_CLIENTS + 1))) records.delete(key);
  }
  while (records.size >= limit) {
    const oldest = [...records].find(open) || [...records].find(([, item]) => item.model === 'RefreshToken' && item.payload.consumed); if (!oldest) return false;
    records.delete(oldest[0]);
  }
  return true;
}
const unexpired = item => item.expiresAt === null || item.expiresAt > Date.now();

function envelopeValid(value, issuerHash) {
  return plainObject(value) && Object.keys(value).length === 7 && value.version === 1 && value.protection === 'windows-dpapi-aes-256-gcm'
    && /^[a-f0-9]{64}$/.test(value.issuerHash) && (!issuerHash || value.issuerHash === issuerHash)
    && encoded(value.wrappedKey, 1, 65536) && encoded(value.iv, 16, 16) && encoded(value.tag, 24, 24) && encoded(value.ciphertext, 1, MAX_BYTES);
}

async function readEnvelope(file, issuerHash) {
  await inspectTunnelPath(file, { allowMissing: true });
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.nlink !== 1 || info.size > MAX_BYTES) throw failure();
    const envelope = JSON.parse(await readFile(file, 'utf8'));
    if (!envelopeValid(envelope, issuerHash)) throw failure();
    return envelope;
  } catch (error) { if (error.code === 'ENOENT') return null; throw failure(); }
}

// Only the fixed-origin provider calls this, and only after the local owner
// explicitly chooses Forget. Stop and process shutdown never remove this file.
export async function forgetRemoteMcpOAuthPersistence({ directory, issuer } = {}) {
  const file = tunnelChildPath(directory, FILE);
  // An explicit owner reset must also work for corrupt ciphertext. The owned
  // path/type boundary is checked before unlink; optional issuer binding is
  // used by callers that only intend to revoke a particular issuer's state.
  await inspectTunnelPath(file, { allowMissing: true });
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.nlink !== 1 || info.size > MAX_BYTES) throw failure();
    if (issuer) await readEnvelope(file, hashIssuer(issuer));
    await inspectTunnelPath(file); await unlink(file);
  } catch (error) { if (error.code !== 'ENOENT') throw failure(); }
}

export async function remoteMcpOAuthPersistenceStatus({ directory, issuer } = {}) {
  const saved = Boolean(await readEnvelope(tunnelChildPath(directory, FILE), issuer ? hashIssuer(issuer) : undefined));
  return { saved, storage: saved ? 'windows-dpapi' : 'none' };
}

// oidc-provider owns OAuth behavior. This adapter only persists its artifacts;
// a single DPAPI-wrapped AES key avoids starting PowerShell for every record.
export async function createDurableRemoteOAuthStore({ issuer, persistence, createIdentity }) {
  const { directory, platform = process.platform, protect = value => runTunnelDpapi('protect', value), unprotect = value => runTunnelDpapi('unprotect', value) } = persistence;
  if (platform !== 'win32') throw failure();
  const issuerHash = hashIssuer(issuer), file = tunnelChildPath(directory, FILE);
  let key, wrappedKey, identity, records = new Map(), closed = false, failed = false, tail = Promise.resolve();
  const aad = Buffer.from(`AWIW.RemoteOAuth.v1:${issuerHash}`);
  const prune = source => new Map([...source].filter(([, item]) => unexpired(item)));
  async function publish(nextRecords, nextIdentity = identity) {
    let temporary;
    try {
      const persistentModels = new Set(['Client', 'Grant', 'AccessToken', 'RefreshToken', 'Session']);
      const plaintext = Buffer.from(JSON.stringify({ version: 1, identity: nextIdentity, records: [...nextRecords.values()].filter(item => persistentModels.has(item.model)) }));
      if (plaintext.length > MAX_BYTES / 4 * 3) throw failure();
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(aad);
      const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      plaintext.fill(0);
      const output = JSON.stringify({ version: 1, protection: 'windows-dpapi-aes-256-gcm', issuerHash, wrappedKey, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }) + '\n';
      if (Buffer.byteLength(output) > MAX_BYTES) throw failure();
      await ensureTunnelDirectory(directory);
      await inspectTunnelPath(file, { allowMissing: true });
      temporary = tunnelChildPath(directory, `.remote-oauth-${randomUUID()}.tmp`);
      const handle = await open(temporary, 'wx', 0o600);
      try { await handle.writeFile(output, 'utf8'); await handle.sync(); } finally { await handle.close(); }
      await inspectTunnelPath(temporary); await inspectTunnelPath(file, { allowMissing: true });
      await replaceAtomicFile(temporary, file); temporary = undefined;
    } catch { throw failure(); }
    finally { if (temporary) { try { await inspectTunnelPath(temporary, { allowMissing: true }); await unlink(temporary); } catch {} } }
  }
  try {
    const envelope = await readEnvelope(file, issuerHash);
    if (envelope) {
      wrappedKey = envelope.wrappedKey;
      const decoded = await unprotect(wrappedKey);
      if (typeof decoded !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(decoded)) throw failure();
      key = Buffer.from(decoded, 'base64');
      if (key.length !== 32) throw failure();
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
      decipher.setAAD(aad); decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]);
      let saved;
      try { saved = JSON.parse(plaintext.toString('utf8')); } finally { plaintext.fill(0); }
      if (!plainObject(saved) || saved.version !== 1 || !plainObject(saved.identity) || !Array.isArray(saved.records) || saved.records.length > MAX_RECORDS) throw failure();
      identity = saved.identity;
      for (const item of saved.records) {
        if (!plainObject(item) || typeof item.model !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(item.model) || typeof item.id !== 'string' || !item.id || item.id.length > 512 || !plainObject(item.payload)
          || !(Number.isFinite(item.expiresAt) || item.model === 'Client' && item.expiresAt === null)) throw failure();
        const recordKey = `${item.model}:${item.id}`;
        if (records.has(recordKey)) throw failure();
        records.set(recordKey, item);
      }
      records = prune(records);
    } else {
      key = randomBytes(32); wrappedKey = await protect(key.toString('base64'));
      if (!encoded(wrappedKey, 1, 65536)) throw failure();
      identity = await createIdentity();
      await publish(records);
    }
    if (!plainObject(identity.jwk) || identity.jwk.kty !== 'RSA' || typeof identity.jwk.d !== 'string' || !Array.isArray(identity.cookieKeys) || !identity.cookieKeys.length || identity.cookieKeys.some(value => typeof value !== 'string' || value.length < 32 || value.length > 256)) throw failure();
  } catch { key?.fill(0); throw failure(); }

  const unavailable = () => new errors.TemporarilyUnavailable('Saved connection is unavailable');
  const queue = operation => {
    if (closed || failed) return Promise.reject(unavailable());
    const task = tail.then(async () => { if (failed) throw unavailable(); try { return await operation(); } catch (error) { if (error.code === 'REMOTE_OAUTH_STORAGE_UNAVAILABLE') failed = true; throw unavailable(); } });
    tail = task.catch(() => {}); return task;
  };
  const edit = mutate => queue(async () => { const next = prune(structuredClone(records)); await mutate(next); await publish(next); records = next; });
  const find = predicate => queue(async () => structuredClone([...records.values()].find(item => unexpired(item) && predicate(item))?.payload));
  class Adapter {
    constructor(model) { this.model = model; }
    upsert(id, payload, expiresIn) {
      return edit(next => {
        const recordKey = `${this.model}:${id}`;
        if (!next.has(recordKey) && !makeOAuthRoom(next, this.model)) throw unavailable();
        // Clients have no TTL in oidc-provider and must survive a restart. All
        // token/grant lifetimes remain bounded by their provider TTL and 30 days.
        const lifetime = Number.isFinite(expiresIn) ? Math.max(0, Math.min(expiresIn, 30 * DAY_SECONDS)) : 8 * 60 * 60;
        next.set(recordKey, { model: this.model, id, payload: structuredClone(payload), expiresAt: this.model === 'Client' && expiresIn == null ? null : Date.now() + lifetime * 1000 });
      });
    }
    find(id) { return find(item => item.model === this.model && item.id === id); }
    findByUid(uid) { return find(item => item.model === this.model && item.payload.uid === uid); }
    findByUserCode(userCode) { return find(item => item.model === this.model && item.payload.userCode === userCode); }
    consume(id) { return edit(next => { const item = next.get(`${this.model}:${id}`); if (item) item.payload.consumed = Math.floor(Date.now() / 1000); }); }
    destroy(id) { return edit(next => { next.delete(`${this.model}:${id}`); }); }
    revokeByGrantId(grantId) { return edit(next => { for (const [recordKey, item] of next) if (item.payload.grantId === grantId) next.delete(recordKey); }); }
  }
  let closing;
  return {
    Adapter, identity,
    approvedCount: ({ resource, scope, scopes: requiredScopes, clientFilter } = {}) => closed || failed ? 0 : new Set([...records.values()].filter(item => {
      if (item.model !== 'Grant' || !unexpired(item) || item.payload.accountId !== 'local-owner') return false;
      if (clientFilter) {
        const client = records.get(`Client:${item.payload.clientId}`);
        if (!client || !unexpired(client) || !clientFilter(client.payload)) return false;
      }
      if (!resource) return true;
      const scopes = String(item.payload.resources?.[resource] || '').split(' ');
      const rejected = String(item.payload.rejected?.resources?.[resource] || '').split(' ');
      if(requiredScopes) return requiredScopes.every(value=>scopes.includes(value)&&!rejected.includes(value));
      return scope ? scopes.includes(scope) && !rejected.includes(scope) : scopes.some(value => value && !rejected.includes(value));
    }).map(item => item.payload.clientId)).size,
    revokeAll: () => edit(next => next.clear()),
    close: () => closing ??= (async () => { closed = true; await tail; records.clear(); key.fill(0); identity = null; })(),
  };
}
