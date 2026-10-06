import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { validateComfyUrl } from './comfy-transport.mjs';
import { createComfyEnvironmentMcpActions } from './comfy-environment-mcp-actions.mjs';
import { environmentSummary } from './comfy-environment-mcp-projections.mjs';
import { comfyEnvironmentIdentity, comfyEnvironmentCatalogRevision, comfyEnvironmentRevision } from './comfy-environment-identity.mjs';
export { comfyEnvironmentIdentity, comfyEnvironmentCatalogRevision, comfyEnvironmentRevision } from './comfy-environment-identity.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const cleanText = (value, max) => String(value ?? '').trim().slice(0, max);
const loopback = host => host === 'localhost' || host === '::1' || /^127\./.test(host);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const canonicalPath = value => process.platform === 'win32' ? value.toLowerCase() : value;

function ownInput(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw fail(400, 'A ComfyUI request must be a JSON object.');
  const body = {};
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !field.enumerable || !Object.hasOwn(field, 'value'))
      throw fail(400, 'ComfyUI request fields must be JSON values.');
    // Browser Setup has display-only inspection data. Do not evaluate or copy
    // ignored properties, and only admit scalar fields used by this owner.
    if (!fields.includes(key)) continue;
    if (field.value !== undefined && field.value !== null
      && !['string', 'number', 'boolean'].includes(typeof field.value))
      throw fail(400, 'Use scalar ComfyUI connection fields.');
    body[key] = field.value;
  }
  return body;
}

// All adapters share this admission, reservation and writer. The commit bridge
// persists candidate rows before invoking publish(), within the same state
// queue used by jobs/workflows; the public catalog never contains a failed edit.
export function createComfyEnvironmentOperations({ getState, save, commitEnvironments,
  publicEnvironment = item => item, live = new Map(), isEnvironmentBusy = () => false,
  onEnvironmentRegistered = () => {}, setupSystemInspector, setupInstallationInspector,
  checkEnvironment, now = Date.now, isClosing = () => false }) {
  let closing, tail = Promise.resolve();
  const pending = new Set(), reservations = new Set();
  const rows = () => getState().environments;
  const ready = () => {
    if (closing || isClosing()) throw fail(503, 'ComfyUI services are shutting down.');
  };
  const find = id => {
    if (!identifier(id)) throw fail(400, 'Choose a registered ComfyUI environment.');
    const item = rows().find(row => row.id === id);
    if (!item) throw fail(404, 'ComfyUI environment not found.');
    return item;
  };
  const publicItem = item => structuredClone(publicEnvironment(item));
  const busy = id => reservations.has(id);
  const checkBusy = id => {
    // Other owners require an already registered environment. A reserved new
    // ID has not been published and cannot own a runtime, console or action.
    if (rows().some(row => row.id === id) && isEnvironmentBusy(id))
      throw fail(409, 'Finish environment actions, stop the owned runtime and end open console sessions before changing this connection.');
  };
  const track = operation => {
    pending.add(operation);
    operation.then(() => pending.delete(operation), () => pending.delete(operation));
    return operation;
  };
  function admittedRead(operation) {
    ready();
    return track(Promise.resolve().then(operation));
  }
  function admittedMutation(id, operation) {
    ready();
    if (reservations.has(id)) throw fail(409, 'A change to this ComfyUI connection is already in progress.');
    checkBusy(id);
    reservations.add(id);
    const running = tail.then(operation);
    tail = running.catch(() => {});
    return track(running.finally(() => reservations.delete(id)));
  }
  function mutationGuard(id, previousIdentity, catalogRevision) {
    return () => {
      if (comfyEnvironmentCatalogRevision(rows()) !== catalogRevision)
        throw fail(409, 'The ComfyUI environment catalog changed. Read it again before editing.');
      const current = rows().find(row => row.id === id);
      if (previousIdentity ? !current || comfyEnvironmentIdentity(current) !== previousIdentity : current)
        throw fail(409, 'The ComfyUI connection changed. Read it again before editing.');
      checkBusy(id);
    };
  }
  async function commit(next, guard) {
    const candidate = structuredClone(next);
    const publish = () => { guard(); getState().environments = candidate; };
    guard();
    if (commitEnvironments) await commitEnvironments(candidate, { guard });
    else { await save({ ...getState(), environments: candidate }); publish(); }
  }
  function disconnect(id) {
    try { live.get(id)?.ws?.close(); } catch { /* A stale socket cannot undo a committed registration. */ }
    live.delete(id);
  }
  async function notify(item) {
    try { await onEnvironmentRegistered(publicItem(item)); }
    catch { /* Observers cannot turn a durable registration into a failed save. */ }
  }
  function target(body) {
    if (body.id !== undefined && body.id !== null && body.id !== '') {
      if (typeof body.id !== 'string') throw fail(400, 'Choose a registered ComfyUI environment.');
      const existing = find(body.id.trim());
      return { id: existing.id, identity: comfyEnvironmentIdentity(existing) };
    }
    return { id: randomUUID(), identity: null };
  }
  function currentTarget(id, identity) {
    const existing = rows().find(row => row.id === id);
    if (identity ? !existing || comfyEnvironmentIdentity(existing) !== identity : existing)
      throw fail(409, 'The ComfyUI connection changed. Read it again before editing.');
    return existing;
  }
  async function saveCandidate(body, id, identity, { additionalGuard, setup } = {}) {
    const existing = currentTarget(id, identity), catalogRevision = comfyEnvironmentCatalogRevision(rows());
    const catalogGuard = mutationGuard(id, identity, catalogRevision);
    const guard = () => { catalogGuard(); additionalGuard?.(); };
    const value = (field, maximum) => body[field] === undefined ? existing?.[field] || '' : cleanText(body[field], maximum);
    const url = await validateComfyUrl(body.url === undefined ? existing?.url : body.url,
      { resolveDns: body.url !== undefined || !existing });
    const token = value('token', 4000);
    if (token && url.protocol !== 'https:' && !loopback(url.hostname.replace(/^\[|\]$/g, '')))
      throw fail(400, 'A remote connection with a token requires HTTPS.');
    const item = { ...existing, id, clientId: existing?.clientId || randomUUID(),
      name: value('name', 120) || 'ComfyUI', url: url.href,
      root: value('root', 32000), python: value('python', 32000), token,
      createdAt: existing?.createdAt || new Date().toISOString() };
    if (setup) item.setup = structuredClone(setup);
    else if (existing && (item.root !== existing.root || item.python !== existing.python)) delete item.setup;
    guard();
    const next = rows().map(row => row.id === id ? item : row);
    if (!existing) next.push(item);
    await commit(next, guard);
    if (existing) disconnect(id);
    await notify(item);
    return { created: !existing, item: publicItem(item) };
  }
  async function saveEnvironment(value) {
    ready();
    const body = ownInput(value, ['id', 'name', 'url', 'root', 'python', 'token']);
    const selected = target(body);
    return admittedMutation(selected.id, () => saveCandidate(body, selected.id, selected.identity));
  }
  async function removeEnvironment(id) {
    ready();
    const item = find(id), identity = comfyEnvironmentIdentity(item);
    return admittedMutation(id, async () => {
      currentTarget(id, identity);
      const guard = mutationGuard(id, identity, comfyEnvironmentCatalogRevision(rows()));
      await commit(rows().filter(row => row.id !== id), guard);
      disconnect(id);
      return { removed: true };
    });
  }
  async function registerLocal(value, { setup } = {}) {
    ready();
    const body = ownInput(value, ['id', 'name', 'root', 'path', 'python', 'url', 'port']);
    const selected = target(body);
    return admittedMutation(selected.id, async () => {
      currentTarget(selected.id, selected.identity);
      const catalogRevision = comfyEnvironmentCatalogRevision(rows());
      const guard = mutationGuard(selected.id, selected.identity, catalogRevision);
      // Inspection is repeated inside the serialized registration, so another
      // alias of the same root cannot pass an old duplicate check concurrently.
      const inspected = await setupInstallationInspector({ path: body.root || body.path, python: body.python });
      if (!inspected.python.exists || !inspected.python.path)
        throw fail(400, 'Choose the Python executable used by this ComfyUI installation, then analyze the folder again.');
      let address;
      if (body.url) {
        address = await validateComfyUrl(body.url, { resolveDns: false });
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname) || address.protocol !== 'http:' || address.pathname !== '/')
          throw fail(400, 'Registration uses a local ComfyUI port.');
      }
      const port = Number(body.port ?? (address ? address.port || 80 : 8188));
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw fail(400, 'Choose a local port between 1 and 65535.');
      for (const item of rows()) {
        if (item.id === selected.id || !item.root) continue;
        const root = await realpath(item.root).catch(() => item.root);
        if (canonicalPath(root) === canonicalPath(inspected.root))
          throw fail(409, 'This ComfyUI folder is already registered. Select its environment to edit it.');
      }
      guard();
      return saveCandidate({ ...body, root: inspected.root, python: inspected.python.path,
        url: `http://127.0.0.1:${port}/` }, selected.id, selected.identity, { setup });
    });
  }
  async function inspectSystem(value) {
    ready();
    const body = ownInput(value, ['path']);
    return admittedRead(async () => structuredClone(await setupSystemInspector({ path: body.path })));
  }
  async function inspectInstallation(value) {
    ready();
    const body = ownInput(value, ['path', 'python']);
    return admittedRead(async () => structuredClone(await setupInstallationInspector({ path: body.path, python: body.python })));
  }
  function close() {
    if (!closing) closing = Promise.resolve().then(async () => { while (pending.size) await Promise.allSettled([...pending]); });
    return closing;
  }
  const summaryActions = createComfyEnvironmentMcpActions({ ready, rows, find, identityOf: comfyEnvironmentIdentity,
    revision: () => comfyEnvironmentCatalogRevision(rows()),
    detail: item => environmentSummary(item, publicItem(item), comfyEnvironmentRevision(item, rows()), comfyEnvironmentCatalogRevision(rows())),
    admittedRead, admittedMutation, currentTarget, mutationGuard, saveCandidate, commit, disconnect,
    checkEnvironment, setupInstallationInspector, setupSystemInspector, now });
  return {
    environments: {
      list: () => { ready(); return rows().map(publicItem); },
      get: id => { ready(); return publicItem(find(id)); },
      save: saveEnvironment, remove: removeEnvironment, inspectSystem, inspectInstallation, registerLocal,
      ...summaryActions,
    },
    busy, identity: id => comfyEnvironmentIdentity(find(id)), revision: () => comfyEnvironmentCatalogRevision(rows()),
    close,
  };
}
