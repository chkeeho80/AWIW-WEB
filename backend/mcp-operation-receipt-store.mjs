import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { basename, join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fail as appFail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const sha = /^[a-f0-9]{64}$/;
const statuses = new Set(['pending', 'running', 'uncertain', 'completed', 'failed', 'expired', 'denied']);
const hash = value => createHash('sha256').update(value).digest('hex');
const clone = value => structuredClone(value);
const fail = message => appFail(503, message, 'MCP_RECEIPT_RECOVERY_REQUIRED');

function validRecord(record) {
  return record && typeof record === 'object' && !Array.isArray(record)
    && uuid.test(record.id) && sha.test(record.digest)
    && (record.intentDigest === undefined || sha.test(record.intentDigest))
    && typeof record.toolName === 'string' && statuses.has(record.status)
    && (record.confirmationSource === undefined || ['local', 'client'].includes(record.confirmationSource))
    && (record.resultRef === undefined || record.resultRef && sha.test(record.resultRef.digest)
      && Number.isSafeInteger(record.resultRef.bytes) && record.resultRef.bytes >= 0 && record.resultRef.bytes <= 120000);
}

// The compact ledger retains every operation identity/outcome. Large result
// bodies are immutable gzip archives: an update never rewrites old results.
// Only the in-memory result cache expires. Disk archives and legacy receipts
// are deliberately retained until an explicit owner-managed archive policy.
export async function createMcpOperationReceiptStore({ directory, now = Date.now, files = fs,
  cacheEntries = 100, cacheBytes = 4 * 1024 * 1024, cacheTtlMs = 7 * 24 * 60 * 60 * 1000 } = {}) {
  const legacyFile = join(directory, 'receipts.json');
  const ledgerFile = join(directory, 'receipts-ledger.jsonl');
  const headFile = join(directory, 'receipts-ledger-head.json');
  const recoveryFile = join(directory, 'receipt-recovery-required.json');
  const archiveDirectory = join(directory, 'receipt-results');
  const records = new Map(), cache = new Map(), quarantineFiles = [];
  let cachedBytes = 0, state = 'ready', reason, sequence = 0, chain, ledgerBytes = 0;
  let writes = Promise.resolve();

  function status() {
    return { state, mutationsAllowed: state === 'ready', ...(reason ? { reason } : {}),
      message: state === 'ready' ? 'Operation identities and outcomes are retained; older result bodies are read from compressed archives.'
        : 'Operation receipts need owner recovery. Reads remain available, but confirmable changes are blocked to prevent repeated work.',
      quarantineFiles: [...quarantineFiles], retainedCount: records.size,
      resultPolicy: 'immutable-compressed-archives', cachedResults: cache.size, cachedResultBytes: cachedBytes };
  }
  function assertWritable() {
    if (state !== 'ready') throw fail(status().message);
  }
  async function atomicWrite(filename, body) {
    const temporary = filename + '.tmp-' + randomUUID();
    const handle = await files.open(temporary, 'wx', 0o600);
    try { await handle.writeFile(body); await handle.sync(); } finally { await handle.close(); }
    await replaceAtomicFile(temporary, filename, { rename: files.rename });
  }
  async function quarantine(filename, bytes) {
    if (!bytes) return;
    try {
      const targetDirectory = join(directory, 'quarantine');
      await files.mkdir(targetDirectory, { recursive: true });
      const name = basename(filename) + '.' + hash(bytes) + '.corrupt';
      const handle = await files.open(join(targetDirectory, name), 'wx', 0o600).catch(error => {
        if (error.code !== 'EEXIST') throw error;
      });
      if (handle) { try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); } }
      if (!quarantineFiles.includes(name)) quarantineFiles.push(name);
    } catch { /* The untouched original remains the recovery source if copying is unavailable. */ }
  }
  async function degrade(why, filename, bytes) {
    state = 'recovery-required'; reason ||= why;
    if (filename) await quarantine(filename, bytes);
    // Result corruption can be found lazily, after startup. Remember that
    // recovery is outstanding so a restart cannot silently re-enable writes.
    // A transient write failure is different: its last durable running ID is
    // already retained and becomes uncertain on a healthy restart.
    if (!['receipt-write-failed', 'receipt-directory-unavailable', 'receipt-initialization-failed'].includes(why)) {
      await atomicWrite(recoveryFile, JSON.stringify({ version: 1, reason, quarantineFiles, detectedAt: new Date(now()).toISOString() })).catch(() => {});
    }
  }
  function putCache(key, value, bytes) {
    const old = cache.get(key);
    if (old) { cachedBytes -= old.bytes; cache.delete(key); }
    if (bytes > cacheBytes || cacheEntries < 1) return;
    cache.set(key, { value: clone(value), bytes, at: now() }); cachedBytes += bytes;
    for (const [id, item] of cache) {
      if (cache.size <= cacheEntries && cachedBytes <= cacheBytes && now() - item.at <= cacheTtlMs) break;
      cache.delete(id); cachedBytes -= item.bytes;
    }
  }
  async function archiveResult(id, result) {
    const body = Buffer.from(JSON.stringify(result)), resultRef = { digest: hash(body), bytes: body.length };
    if (body.length > 120000) throw new Error('Invalid operation result archive size.');
    const filename = join(archiveDirectory, `${id}-${resultRef.digest}.json.gz`);
    const compressed = gzipSync(body);
    const handle = await files.open(filename, 'wx', 0o600).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
    if (handle) { try { await handle.writeFile(compressed); await handle.sync(); } finally { await handle.close(); } }
    else {
      const existing = gunzipSync(await files.readFile(filename), { maxOutputLength: 120001 });
      if (hash(existing) !== resultRef.digest) throw new Error('The existing result archive is damaged.');
    }
    putCache(`${id}-${resultRef.digest}`, result, body.length);
    return resultRef;
  }
  async function metadata(record) {
    const snapshot = clone(record), result = snapshot.result;
    delete snapshot.result;
    if (!validRecord(snapshot)) throw new Error('Invalid operation receipt.');
    if (result !== undefined) snapshot.resultRef = await archiveResult(snapshot.id, result);
    if (!validRecord(snapshot) || Buffer.byteLength(JSON.stringify(snapshot)) > 64000) throw new Error('Invalid operation receipt.');
    return snapshot;
  }
  function entryFor(record, seq, previous) {
    const value = { version: 2, seq, previous, record };
    return { ...value, checksum: hash(JSON.stringify(value)) };
  }
  async function writeHead() {
    await atomicWrite(headFile, JSON.stringify({ version: 2, sequence, chain, bytes: ledgerBytes }));
  }
  function commit(record) {
    // Capture immediately: a caller may update the live record while this
    // append waits behind another operation's disk write.
    const snapshot = clone(record);
    const write = writes.then(async () => {
      assertWritable();
      try {
        const value = await metadata(snapshot), entry = entryFor(value, sequence + 1, chain);
        const line = JSON.stringify(entry) + '\n';
        const handle = await files.open(ledgerFile, 'a', 0o600);
        try { await handle.writeFile(line); await handle.sync(); } finally { await handle.close(); }
        sequence = entry.seq; chain = entry.checksum; ledgerBytes += Buffer.byteLength(line);
        // The small durable head also detects a ledger truncated at a valid
        // line boundary. Execution starts only after both writes succeed.
        await writeHead();
        return value;
      } catch {
        await degrade('receipt-write-failed', ledgerFile, await files.readFile(ledgerFile).catch(() => undefined));
        throw fail(status().message);
      }
    });
    writes = write.catch(() => {});
    return write;
  }
  async function loadLedger(bytes) {
    const text = bytes.toString('utf8'), lines = text.split('\n');
    const torn = lines.pop() !== '';
    const header = JSON.parse(lines.shift());
    if (header.version !== 2 || header.type !== 'operation-receipt-ledger') throw new Error('Invalid operation ledger header.');
    sequence = 0; chain = hash(JSON.stringify(header)); ledgerBytes = Buffer.byteLength(JSON.stringify(header) + '\n');
    const anchors = new Map([[0, { chain, bytes: ledgerBytes }]]);
    for (const line of lines) {
      const entry = JSON.parse(line), { checksum, ...value } = entry;
      if (entry.version !== 2 || entry.seq !== sequence + 1 || entry.previous !== chain
        || checksum !== hash(JSON.stringify(value)) || !validRecord(entry.record) || 'result' in entry.record) throw new Error('Invalid operation ledger entry.');
      sequence = entry.seq; chain = checksum; ledgerBytes += Buffer.byteLength(line + '\n');
      records.set(entry.record.id, entry.record); anchors.set(sequence, { chain, bytes: ledgerBytes });
    }
    let headBytes;
    try {
      headBytes = await files.readFile(headFile);
      const head = JSON.parse(headBytes.toString('utf8')), anchored = anchors.get(head.sequence);
      if (head.version !== 2 || !anchored || head.chain !== anchored.chain || head.bytes !== anchored.bytes) throw new Error('Operation ledger is shorter than its durable head.');
      if (torn && head.sequence !== sequence) throw new Error('Incomplete operation ledger append.');
    } catch (error) {
      await quarantine(headFile, headBytes);
      throw error;
    }
    // The app was cut off while adding a line. Its operation never started (that needs the line and the head), so with
    // every complete line and the head in agreement the unfinished rest is only taken off.
    if (torn) await files.truncate(ledgerFile, ledgerBytes);
  }
  async function initialize() {
    try { await files.mkdir(directory, { recursive: true }); await files.mkdir(archiveDirectory, { recursive: true }); }
    catch { await degrade('receipt-directory-unavailable'); return; }
    let recovery;
    try {
      recovery = await files.readFile(recoveryFile);
      const saved = JSON.parse(recovery.toString('utf8'));
      if (saved.version !== 1 || typeof saved.reason !== 'string' || !Array.isArray(saved.quarantineFiles)) throw new Error('Invalid receipt recovery marker.');
      state = 'recovery-required'; reason = saved.reason;
      for (const name of saved.quarantineFiles) if (typeof name === 'string' && basename(name) === name && !quarantineFiles.includes(name)) quarantineFiles.push(name);
    } catch (error) {
      if (error.code !== 'ENOENT') await degrade('receipt-recovery-marker-damaged', recoveryFile, recovery);
    }
    let ledger;
    try { ledger = await files.readFile(ledgerFile); }
    catch (error) { if (error.code !== 'ENOENT') { await degrade('receipt-ledger-unreadable'); return; } }
    if (ledger !== undefined) {
      try { await loadLedger(ledger); }
      catch { await degrade('receipt-ledger-damaged', ledgerFile, ledger); }
      return;
    }
    // A remaining head without its ledger cannot be interpreted as a clean
    // installation; doing so could forget previously executed operation IDs.
    try { await files.readFile(headFile); await degrade('receipt-ledger-missing'); return; }
    catch (error) { if (error.code !== 'ENOENT') { await degrade('receipt-head-unreadable'); return; } }
    let legacy;
    try { legacy = await files.readFile(legacyFile); }
    catch (error) { if (error.code !== 'ENOENT') { await degrade('legacy-receipts-unreadable'); return; } }
    let items = [];
    if (legacy !== undefined) {
      try {
        const saved = JSON.parse(legacy.toString('utf8'));
        if (!Array.isArray(saved.items)) throw new Error('Invalid legacy operation store.');
        for (const record of saved.items) {
          if (!validRecord(record) || records.has(record.id)) throw new Error('Invalid legacy operation receipt.');
          records.set(record.id, record); items.push(record);
        }
      } catch { await degrade('legacy-receipts-damaged', legacyFile, legacy); return; }
    }
    if (state !== 'ready') return;
    try {
      const header = { version: 2, type: 'operation-receipt-ledger', createdAt: new Date(now()).toISOString(),
        ...(legacy ? { legacyDigest: hash(legacy) } : {}) };
      const lines = [JSON.stringify(header) + '\n']; chain = hash(JSON.stringify(header)); sequence = 0;
      for (const record of items) {
        const value = await metadata(record), entry = entryFor(value, ++sequence, chain);
        chain = entry.checksum; lines.push(JSON.stringify(entry) + '\n'); records.set(value.id, value);
      }
      const body = lines.join(''); ledgerBytes = Buffer.byteLength(body);
      // Migration publishes a complete new ledger atomically. The legacy
      // store remains byte-for-byte intact, including receipts above 1000.
      await atomicWrite(ledgerFile, body); await writeHead();
    } catch { await degrade('receipt-initialization-failed'); }
  }
  await initialize();
  // The person's way out of a broken store: what can be read again is read again, otherwise every record file is set aside
  // under one dated folder (nothing is deleted) and an empty ledger is started. The marker goes last: cut off half way, the
  // store still asks for recovery and the rest can be set aside by the next press.
  async function startAgain() {
    const load = async () => { records.clear(); quarantineFiles.length = 0; state = 'ready'; reason = undefined; await initialize(); };
    await writes; await load();
    if (state === 'ready') return;
    const aside = join(directory, 'set-aside', new Date(now()).toISOString().replace(/[:.]/g, '-'));
    try {
      await files.mkdir(aside, { recursive: true });
      for (const file of [ledgerFile, headFile, legacyFile, recoveryFile]) await files.rename(file, join(aside, basename(file)))
        .catch(error => { if (error.code !== 'ENOENT') throw error; });
    } catch { throw appFail(503, 'The old AI records could not be set aside. Close programs that may be using them, then try again.'); }
    await load(); assertWritable();
  }
  return { records, status, assertWritable, commit, startAgain,
    async result(record) {
      if (!record.resultRef) return record.result;
      const key = `${record.id}-${record.resultRef.digest}`, cached = cache.get(key);
      if (cached && now() - cached.at <= cacheTtlMs) { cache.delete(key); cache.set(key, cached); return clone(cached.value); }
      if (cached) { cache.delete(key); cachedBytes -= cached.bytes; }
      const filename = join(archiveDirectory, key + '.json.gz');
      let compressed;
      try {
        compressed = await files.readFile(filename);
        const body = gunzipSync(compressed, { maxOutputLength: 120001 });
        if (body.length !== record.resultRef.bytes || hash(body) !== record.resultRef.digest) throw new Error('Invalid result archive.');
        const value = JSON.parse(body.toString('utf8')); putCache(key, value, body.length); return value;
      } catch {
        await degrade('receipt-result-unavailable', filename, compressed);
        return { resultUnavailable: true, message: 'The result archive needs owner recovery. Inspect the original domain state; this operation will not be repeated.' };
      }
    },
    async close() { await writes; },
  };
}
