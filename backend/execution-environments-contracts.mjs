import { createHash } from 'node:crypto';
import { caseKey } from './file-paths.mjs';

export const EXECUTION_ENVIRONMENTS_SCHEMA_VERSION = 1;
export const EXECUTION_CAPABILITY_STATES = ['unknown', 'supported', 'unsupported'];
export const EXECUTION_OPERATION_KINDS = ['generation', 'worker', 'environment-mutation', 'preparation'];
export const EXECUTION_TERMINAL_STATUSES = new Set(['complete', 'completed', 'failed', 'canceled', 'cancelled', 'interrupted']);
export const EXECUTION_ACTIVE_STATUSES = new Set(['queued', 'pending', 'running', 'preparing', 'submitting', 'starting', 'canceling', 'stopping', 'waiting']);
export const executionFailure = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });

export function executionIdentifier(value, label = 'identifier') {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(value))
    throw executionFailure(400, 'invalid_execution_request', `Choose a valid execution ${label}.`);
  return value;
}

// Snapshot data without invoking getters. These contracts also apply to in-process
// adapters, so a caller cannot change admission fields across an asynchronous read.
export function executionJson(value) {
  let properties = 0;
  function copy(item, depth, ancestors) {
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return item;
    if (typeof item === 'number' && Number.isFinite(item)) return item;
    if (!item || typeof item !== 'object' || depth > 24 || ancestors.has(item)
      || !Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item)))
      throw executionFailure(400, 'invalid_execution_request', 'Use plain JSON execution data.');
    ancestors.add(item);
    const result = Array.isArray(item) ? [] : {};
    for (const key of Reflect.ownKeys(item)) {
      if (Array.isArray(item) && key === 'length') continue;
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')
        || ['__proto__', 'constructor', 'prototype'].includes(key) || ++properties > 20000)
        throw executionFailure(400, 'invalid_execution_request', 'Use plain JSON execution fields.');
      if (descriptor.value !== undefined) result[key] = copy(descriptor.value, depth + 1, ancestors);
    }
    ancestors.delete(item);
    return result;
  }
  const result = copy(value, 0, new Set());
  if (Buffer.byteLength(JSON.stringify(result)) > 256 * 1024)
    throw executionFailure(413, 'execution_request_too_large', 'Execution metadata exceeds 256 KiB.');
  return result;
}

const text = (value, maximum = 200) => typeof value === 'string' ? value.trim().slice(0, maximum) : '';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const executionEnvironmentKey = (adapterId, environmentId) => `${executionIdentifier(adapterId, 'adapter')}:${executionIdentifier(environmentId, 'environment')}`;

export function normalizeExecutionCapabilities(input = {}) {
  const value = executionJson(input), result = {};
  if (Array.isArray(value) || !value || typeof value !== 'object')
    throw executionFailure(400, 'invalid_execution_capabilities', 'Capabilities must be a named JSON object.');
  for (const [name, descriptor] of Object.entries(value)) {
    executionIdentifier(name, 'capability');
    const entry = typeof descriptor === 'string' ? { state: descriptor } : descriptor;
    if (!entry || Array.isArray(entry) || !EXECUTION_CAPABILITY_STATES.includes(entry.state))
      throw executionFailure(400, 'invalid_execution_capabilities', 'Declare capabilities as unknown, supported or unsupported.');
    result[name] = { state: entry.state, reason: text(entry.reason, 2000),
      ...(entry.version ? { version: text(entry.version) } : {}) };
  }
  return result;
}

export function normalizeExecutionEnvironment(adapterId, source) {
  const value = executionJson(source);
  if (!value || Array.isArray(value)) throw executionFailure(400, 'invalid_execution_environment', 'Provide execution environment metadata.');
  const sourceId = executionIdentifier(value.id, 'environment'), id = executionEnvironmentKey(adapterId, sourceId);
  const root = text(value.root, 4096), python = text(value.python, 4096);
  let endpoint = text(value.url, 4096);
  if (endpoint) {
    const url = new URL(endpoint);
    endpoint = url.origin + url.pathname; // Credentials and query secrets are not provenance.
  }
  const identity = text(value.identity, 200) || digest([adapterId, sourceId, caseKey(root), caseKey(python), endpoint]);
  const ownership = value.ownership ?? 'external';
  if (!['internal', 'external'].includes(ownership))
    throw executionFailure(400, 'invalid_execution_environment', 'Declare internal or external environment ownership.');
  const profile = value.profile === undefined ? {} : executionJson(value.profile);
  if (!profile || Array.isArray(profile) || typeof profile !== 'object')
    throw executionFailure(400, 'invalid_execution_environment', 'Provide a version profile object.');
  const resources = new Set([`environment:${id}`]);
  if (python) resources.add(`python:${digest(caseKey(python))}`);
  if (value.resourceKeys !== undefined && (!Array.isArray(value.resourceKeys) || value.resourceKeys.length > 32))
    throw executionFailure(400, 'invalid_execution_environment', 'Provide at most 32 resource keys.');
  for (const resource of value.resourceKeys ?? []) resources.add(executionIdentifier(resource, 'resource'));
  return { id, adapterId, environmentId: sourceId, name: text(value.name, 200) || sourceId,
    defaultEligible: value.defaultEligible !== false,
    ownership, identity, profile, resourceKeys: [...resources], availability: 'registered',
    runtimeState: ['ready', 'offline', 'unavailable', 'unknown'].includes(value.runtimeState) ? value.runtimeState : 'unknown',
    capabilities: normalizeExecutionCapabilities(value.capabilities), profileRevision: digest([identity, profile]) };
}

export function normalizeExecutionOwner(input) {
  const value = executionJson(input);
  if (!value || Array.isArray(value)) throw executionFailure(400, 'invalid_execution_owner', 'Declare an execution owner.');
  return { kind: executionIdentifier(value.kind, 'owner kind'), id: executionIdentifier(value.id, 'owner'),
    ...(value.adapterId ? { adapterId: executionIdentifier(value.adapterId, 'adapter') } : {}) };
}

export function validateExecutionAdapter(adapterId, adapter) {
  executionIdentifier(adapterId, 'adapter');
  if (!adapter || typeof adapter.listEnvironments !== 'function')
    throw new TypeError('An execution adapter requires listEnvironments().');
  for (const name of ['inspectEnvironment', 'listOperations', 'readOperation', 'cancelOperation', 'reconcileOperation', 'isEnvironmentBusy', 'beforeResourceAdmission'])
    if (adapter[name] !== undefined && typeof adapter[name] !== 'function') throw new TypeError(`Execution adapter ${name} must be a function.`);
  return adapter;
}

export function executionOperationsConflict(candidate, current) {
  if (!candidate.resourceKeys.some(key => current.resourceKeys.includes(key))) return false;
  // Native Comfy owns its queue. Admission receipts must not replace that queue
  // with an accidental one-request-at-a-time scheduler. That holds for work left
  // from before a restart too, as long as it belongs to this same installation.
  if (candidate.kind === 'generation' && current.kind === 'generation'
    && candidate.adapterId === 'comfy' && current.adapterId === 'comfy'
    && candidate.environmentId === current.environmentId
    && (!current.binding || current.binding.identity === candidate.identity)) return false;
  return true;
}
