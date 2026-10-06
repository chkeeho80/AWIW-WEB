import { randomUUID } from 'node:crypto';
import { normalizeWorkflow } from './comfy-workflows.mjs';
import { snapshotComfyWorkflow } from './comfy-workflow-validation.mjs';
import { createComfyEnvironmentOperations } from './comfy-environment-operations.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const cleanText = (value, max) => String(value ?? '').trim().slice(0, max);
const snapshot = value => structuredClone(value);
const workflowId = value => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value)) throw fail(400, 'Choose a saved workflow ID.');
  return value;
};
const workflowSummary = row => {
  const hasPrompt = Boolean(row.prompt && typeof row.prompt === 'object' && !Array.isArray(row.prompt));
  const hasWorkflow = Array.isArray(row.graph?.nodes);
  return { id: typeof row.id === 'string' ? row.id.slice(0, 200) : '',
    name: typeof row.name === 'string' ? row.name.slice(0, 160) : '',
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt.slice(0, 40) : '',
    nodeCount: hasPrompt ? Object.keys(row.prompt).length : hasWorkflow ? row.graph.nodes.length : 0,
    hasWorkflow, hasPrompt };
};

// Catalog operations have no HTTP dependency. Adapters and internal callers
// share the same validation, environment ownership checks and atomic save.
export function createComfyCatalog({ getState, save, commitEnvironments, getEnvironment, publicEnvironment, live,
  isEnvironmentBusy, request, onEnvironmentRegistered, setupSystemInspector,
  setupInstallationInspector, checkEnvironment, now, isClosing = () => false }) {
  const environmentOwner = createComfyEnvironmentOperations({ getState, save, commitEnvironments,
    publicEnvironment, live, isEnvironmentBusy, onEnvironmentRegistered, setupSystemInspector,
    setupInstallationInspector, checkEnvironment, now, isClosing });
  function ready() {
    if (isClosing()) throw fail(503, 'ComfyUI services are shutting down.');
  }
  function input(body) {
    ready();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'A ComfyUI request must be a JSON object.');
    // An asynchronous caller must not be able to change inputs during checks.
    return snapshot(body);
  }
  function listWorkflows() {
    ready();
    return snapshot(getState().workflows);
  }
  function readWorkflow(value) {
    ready();
    const id = workflowId(value), row = getState().workflows.find(item => item.id === id);
    if (!row) throw fail(404, 'Saved workflow not found.');
    // Read one requested graph, not the complete catalog or arbitrary stored
    // properties. The shared descriptor snapshot rejects hooks and enforces
    // the same UTF-8/depth/node limits used by workflow inspection.
    const selected = {};
    for (const key of ['id', 'name', 'updatedAt', 'prompt', 'graph']) {
      const field = Object.getOwnPropertyDescriptor(row, key);
      if (!field) continue;
      if (!field.enumerable || !Object.hasOwn(field, 'value')) throw fail(400, 'Saved workflow fields must be JSON values.');
      Object.defineProperty(selected, key, { value: field.value, enumerable: true });
    }
    try { return snapshot(snapshotComfyWorkflow(selected)); }
    catch (error) {
      if (error.message === 'The input exceeds the byte limit.') throw fail(413, 'The saved workflow exceeds the 3.5 MB read limit.');
      throw error;
    }
  }
  function listWorkflowSummaries(value = {}) {
    ready();
    const fields = ['query', 'offset', 'limit'];
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
      || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key)
        || !Object.getOwnPropertyDescriptor(value, key).enumerable || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')))
      throw fail(400, 'Use supported workflow summary filters.');
    const ownValue = key => Object.getOwnPropertyDescriptor(value, key)?.value;
    const query = ownValue('query') === undefined ? '' : ownValue('query');
    const requestedOffset = ownValue('offset') === undefined ? 0 : ownValue('offset'), limit = ownValue('limit') === undefined ? 30 : ownValue('limit');
    if (typeof query !== 'string' || query.length > 200 || query.includes('\0')) throw fail(400, 'Use a workflow search up to 200 characters.');
    if (!Number.isSafeInteger(requestedOffset) || requestedOffset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
      throw fail(400, 'Use a non-negative integer offset and a limit between 1 and 100.');
    const search = query.trim().toLowerCase(), rows = getState().workflows;
    const matching = search ? rows.filter(row => [row.id, row.name].some(item => typeof item === 'string' && item.toLowerCase().includes(search))) : rows;
    const total = matching.length, offset = Math.min(requestedOffset, total);
    // Select the page before projecting scalars. Large prompt/graph payloads
    // must never be cloned or serialized merely to discover saved workflows.
    const items = matching.slice(offset, offset + limit).map(workflowSummary);
    return { items, total, offset, limit, hasMore: offset + limit < total };
  }
  async function saveWorkflow(value, summary = false) {
    ready();
    const body = snapshot(snapshotComfyWorkflow(value));
    if (body.id !== undefined && body.id !== '') workflowId(body.id);
    const schemas = Array.isArray(body.workflow?.nodes) ? await request(getEnvironment(body.environmentId), 'object_info') : undefined;
    const normalized = normalizeWorkflow(body.workflow || body.prompt, schemas);
    ready();
    const state = getState(), existing = body.id ? state.workflows.find(row => row.id === body.id) : null;
    if (body.id && !existing) throw fail(404, 'Saved workflow not found.');
    const item = { id: existing?.id || randomUUID(), name: cleanText(body.name, 160) || 'Untitled workflow',
      ...normalized, updatedAt: new Date().toISOString() };
    // An opt-in automation receipt must describe a record that the explicit
    // bounded reader can retrieve. LiteGraph normalization stores both the
    // source graph and API prompt, which can double a large widget payload.
    if (summary) snapshotComfyWorkflow(item);
    if (existing) state.workflows[state.workflows.indexOf(existing)] = item;
    else state.workflows.push(item);
    await save();
    return { created: !existing, item: summary ? workflowSummary(item) : snapshot(item) };
  }
  async function removeWorkflow(id) {
    ready();
    const rows = getState().workflows, index = rows.findIndex(row => row.id === id);
    if (index < 0) throw fail(404, 'Saved workflow not found.');
    rows.splice(index, 1); await save();
    return { removed: true };
  }
  async function sendToWorkspace(environmentId, value) {
    const body = input(value), item = getEnvironment(environmentId), workflow = body.workflow;
    if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow) || JSON.stringify(workflow).length > 3_500_000) throw fail(400, 'Provide a ComfyUI workflow up to 3.5 MB.');
    if (!Array.isArray(workflow.nodes)) normalizeWorkflow(workflow);
    const name = cleanText(body.name || 'Workflow', 80).replace(/[^\p{L}\p{N}._ -]/gu, '_');
    const destination = `workflows/AWIW/${name}-${randomUUID().slice(0, 8)}.json`;
    await request(item, 'userdata/' + encodeURIComponent(destination) + '?overwrite=false', { method: 'POST', body: workflow });
    return { path: destination };
  }
  return {
    environments: environmentOwner.environments,
    workflows: { list: listWorkflows, listSummaries: listWorkflowSummaries, get: readWorkflow,
      save: saveWorkflow, saveSummary: value => saveWorkflow(value, true), remove: removeWorkflow, sendToWorkspace },
    environmentBusy: environmentOwner.busy, environmentIdentity: environmentOwner.identity,
    close: environmentOwner.close,
  };
}
