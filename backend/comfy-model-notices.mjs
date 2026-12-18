import { isObject as plain } from './plain-values.mjs';
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail as appFail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

export const MINIMAX_H3_MODEL_NOTICE = Object.freeze({
  id: 'minimax-h3', version: '2026-10-05-v1',
  licenseUrl: 'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE',
  requestUrl: 'https://platform.minimax.io/h3-license',
});
const fail = (statusCode, code, message) => appFail(statusCode, message, code);
const receiptKeys = ['id', 'version', 'acknowledgedAt', 'licenseUrl', 'requestUrl'];
const validReceipt = value => plain(value) && Object.keys(value).length === receiptKeys.length
  && receiptKeys.every(key => typeof value[key] === 'string' && value[key].length > 0 && value[key].length <= 500)
  && Object.keys(value).every(key => receiptKeys.includes(key))
  && Number.isFinite(Date.parse(value.acknowledgedAt)) && new Date(value.acknowledgedAt).toISOString() === value.acknowledgedAt;

// This is a local receipt that the notice was read. It does not verify a license,
// grant permission, or send an acceptance to the model provider.
export async function createComfyModelNotices({ directory, clock = () => new Date(), notices = [MINIMAX_H3_MODEL_NOTICE], fs = {} }) {
  const io = { mkdir, readFile, writeFile, rename, unlink, ...fs }, dir = resolve(directory), path = join(dir, 'model-notices.json');
  const definitions = new Map(notices.map(notice => [notice.id, Object.freeze({ ...notice })]));
  let receipts = [], tail = Promise.resolve(), closed = false, closing;
  await io.mkdir(dir, { recursive: true });
  try {
    const stored = JSON.parse(await io.readFile(path, 'utf8'));
    if (plain(stored) && stored.schemaVersion === 1 && Array.isArray(stored.receipts) && stored.receipts.length <= 32
      && stored.receipts.every(validReceipt) && new Set(stored.receipts.map(item => item.id)).size === stored.receipts.length) receipts = stored.receipts;
  } catch { /* Missing, unreadable or malformed receipts never imply acknowledgment. */ }

  const definition = id => {
    const notice = definitions.get(id);
    if (!notice) throw fail(404, 'model_notice_not_found', 'This model notice is not available.');
    return notice;
  };
  const current = notice => receipts.find(receipt => receipt.id === notice.id && receipt.version === notice.version
    && receipt.licenseUrl === notice.licenseUrl && receipt.requestUrl === notice.requestUrl);
  function read(id) {
    if (closed) throw fail(503, 'model_notices_closed', 'Model notices are shutting down.');
    const notice = definition(id), receipt = current(notice);
    return { ...notice, acknowledged: Boolean(receipt), acknowledgedAt: receipt?.acknowledgedAt ?? null };
  }
  function assertAcknowledged(id) {
    if (!read(id).acknowledged) throw fail(409, 'model_notice_required', 'Open Video Composer to read and acknowledge the MiniMax H3 license notice before using H3 generation.');
  }
  function acknowledge(id, body) {
    if (closed) return Promise.reject(fail(503, 'model_notices_closed', 'Model notices are shutting down.'));
    const notice = definition(id);
    if (!plain(body) || Object.keys(body).length !== 2 || Object.keys(body).some(key => !['version', 'acknowledged'].includes(key))
      || body.version !== notice.version || body.acknowledged !== true) throw fail(400, 'invalid_model_notice', 'Acknowledge the current notice version after reading it.');
    const operation = tail.then(async () => {
      const previous = current(notice);
      if (previous) return { ...notice, acknowledged: true, acknowledgedAt: previous.acknowledgedAt };
      let at;
      try { at = clock().toISOString(); }
      catch { throw fail(503, 'model_notice_save_failed', 'The notice confirmation could not be saved. Try again.'); }
      const receipt = { ...notice, acknowledgedAt: at }, next = [...receipts.filter(item => item.id !== id), receipt];
      const temporary = join(dir, `.model-notices-${randomUUID()}.tmp`);
      try {
        await io.writeFile(temporary, JSON.stringify({ schemaVersion: 1, receipts: next }, null, 2), { flag: 'wx', mode: 0o600 });
        await replaceAtomicFile(temporary, path, { rename: io.rename });
      } catch {
        throw fail(503, 'model_notice_save_failed', 'The notice confirmation could not be saved. Try again.');
      } finally { await io.unlink(temporary).catch(() => {}); }
      // Publish only after the atomic rename. Readers and generation guards do
      // not observe a successful confirmation while its write is still pending.
      receipts = next;
      return { ...notice, acknowledged: true, acknowledgedAt: at };
    });
    tail = operation.catch(() => {});
    return operation;
  }
  async function handle({ method, path: route, body = {} }) {
    if (!route.startsWith('/api/comfy/model-notices/')) return null;
    const match = /^\/api\/comfy\/model-notices\/([^/]+)$/.exec(route);
    if (!match) throw fail(404, 'model_notice_not_found', 'This model notice is not available.');
    const id = match[1]; definition(id);
    if (method === 'GET') return { data: read(id) };
    if (method === 'POST') return { data: await acknowledge(id, body) };
    throw fail(405, 'invalid_model_notice_method', 'Model notices support GET and POST.');
  }
  return { read, acknowledge, assertAcknowledged, handle,
    close() { if (!closing) { closed = true; closing = tail; } return closing; },
  };
}
