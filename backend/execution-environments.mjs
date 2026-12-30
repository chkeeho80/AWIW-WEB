import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createExecutionEnvironmentsHttpHandler } from './execution-environments-http.mjs';
import { EXECUTION_ENVIRONMENTS_SCHEMA_VERSION, EXECUTION_OPERATION_KINDS, EXECUTION_ACTIVE_STATUSES,
  EXECUTION_TERMINAL_STATUSES, executionFailure as fail, executionIdentifier, executionJson,
  executionEnvironmentKey, normalizeExecutionEnvironment, normalizeExecutionCapabilities,
  normalizeExecutionOwner, validateExecutionAdapter, executionOperationsConflict } from './execution-environments-contracts.mjs';

const active = operation => operation.phase !== 'released';
const OBSERVATION_FRESH_MS = 30000;
const copy = value => structuredClone(value);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const ownerMatches = (operation, observed) => operation.owner?.id === observed.owner?.id
  && operation.owner?.kind === observed.owner?.kind
  && operation.adapterId === observed.adapterId && operation.environmentId === observed.environmentId;
const kindOf = kind => EXECUTION_OPERATION_KINDS.includes(kind) ? kind
  : kind === 'execution' ? 'generation' : 'environment-mutation';

// Registration, native jobs and native process state remain in their existing
// owners. This service owns default selection, provenance and admission receipts;
// adapters supply observations, rather than a second mutable native job catalog.
export async function createExecutionEnvironmentManager({ dataDir, adapters = {}, now = Date.now,
  stateStoreFs, onChange = () => {} } = {}) {
  if (!dataDir) throw new TypeError('Execution environments require an application data directory.');
  await mkdir(dataDir, { recursive: true });
  const file = join(dataDir, 'execution-environments.json');
  let state = { schemaVersion: EXECUTION_ENVIRONMENTS_SCHEMA_VERSION, selectionRevision: 0,
    defaultEnvironmentId: '', environments: [], operations: [] };
  // A broken row is left out and a broken file starts empty, so one bad entry cannot stop every generation.
  // A copy of the file as it was is kept before the next save replaces it.
  let unreadable = null, raw = null;
  const kept = check => { try { check(); return true; } catch (reason) { unreadable ||= reason; return false; } };
  try {
    raw = await readFile(file);
    const stored = JSON.parse(raw.toString('utf8'));
    if (stored.schemaVersion !== EXECUTION_ENVIRONMENTS_SCHEMA_VERSION || !Array.isArray(stored.environments)
      || !Array.isArray(stored.operations) || !Number.isSafeInteger(stored.selectionRevision)
      || stored.selectionRevision < 0 || typeof stored.defaultEnvironmentId !== 'string')
      throw new Error('Unsupported or invalid execution environment storage.');
    const environmentIds = new Set();
    const environments = stored.environments.filter(row => kept(() => {
      executionIdentifier(row.adapterId); executionIdentifier(row.environmentId);
      if (row.id !== executionEnvironmentKey(row.adapterId, row.environmentId) || typeof row.identity !== 'string'
        || !Array.isArray(row.resourceKeys)) throw new Error('Invalid stored execution environment.');
      executionJson(row);
      if (environmentIds.has(row.id)) throw new Error('Duplicate stored execution environments.');
      environmentIds.add(row.id);
    }));
    const ids = new Set();
    const operations = stored.operations.filter(operation => kept(() => {
      executionJson(operation); executionIdentifier(operation.id);
      if (ids.has(operation.id) || !['reserved', 'attached', 'reconciliation-required', 'released'].includes(operation.phase)
        || !EXECUTION_OPERATION_KINDS.includes(operation.kind) || !Array.isArray(operation.resourceKeys)
        || !operation.binding || operation.registryId !== operation.binding.registryId)
        throw new Error('Invalid stored execution admission.');
      if (operation.owner) normalizeExecutionOwner(operation.owner);
      ids.add(operation.id);
    }));
    state = { ...stored, environments, operations };
  } catch (error) { if (error.code !== 'ENOENT') unreadable = error; }
  if (unreadable) {
    if (!raw) throw unreadable;
    // Named by its contents: the same broken file kept again at the next start is one copy, not a new one each time.
    const copy = `${file}.unreadable-${createHash('sha256').update(raw).digest('hex').slice(0, 16)}`;
    await writeFile(copy, raw, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    console.error('AWIW left unreadable execution environment entries out; the file as it was is kept at', copy, '-', unreadable.message);
  }
  const providers = new Map(Object.entries(adapters).map(([id, adapter]) => [id, validateExecutionAdapter(id, adapter)]));
  const observed = new Map(), canceling = new Set();
  // Admissions whose request is still under way in this process: only that request says how they end.
  const underWay = new Set();
  let tail = Promise.resolve(), closing = false;
  const stamp = () => new Date(now()).toISOString();
  const store = createAtomicStateStore({ path: file, initialState: state, ...(stateStoreFs ? { fs: stateStoreFs } : {}) });
  function mutate(operation, { duringClose = false } = {}) {
    if (closing && !duringClose) return Promise.reject(fail(503, 'execution_manager_closing', 'Execution management is shutting down.'));
    const call = tail.then(async () => {
      const next = copy(state), result = await operation(next);
      if (!same(next, state)) {
        const released = next.operations.filter(item => !active(item));
        if (released.length > 500) {
          const retained = new Set(released.slice(-500).map(item => item.id));
          next.operations = next.operations.filter(item => active(item) || retained.has(item.id));
        }
        await store.save(next); state = next;
        try { onChange(); } catch { /* Observation cannot undo a committed admission. */ }
      }
      return result;
    });
    tail = call.catch(() => {});
    return call;
  }
  function unconfirm(operation, reason) {
    if (operation.phase !== 'reconciliation-required') operation.unconfirmedAt = stamp();
    operation.phase = 'reconciliation-required'; operation.reason = reason;
  }
  // Never adopt or kill a PID after restart. A native owner must first confirm
  // liveness or completion; an unconfirmed submission keeps its reservation.
  await mutate(next => {
    for (const operation of next.operations.filter(active)) unconfirm(operation, 'AWIW restarted before the execution owner was confirmed.');
  });

  function registerAdapter(adapterId, adapter) {
    if (closing) throw fail(503, 'execution_manager_closing', 'Execution management is shutting down.');
    if (providers.has(adapterId)) throw fail(409, 'execution_adapter_exists', 'This execution adapter is already registered.');
    providers.set(adapterId, validateExecutionAdapter(adapterId, adapter));
  }
  function reference(input = {}) {
    if (typeof input === 'string') return input;
    const value = executionJson(input);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw fail(400, 'invalid_execution_request', 'Choose an execution environment reference.');
    if (value.registryId) return executionIdentifier(value.registryId, 'environment');
    if (value.adapterId && value.environmentId) return executionEnvironmentKey(value.adapterId, value.environmentId);
    if (value.environmentId) {
      const matches = state.environments.filter(row => row.environmentId === value.environmentId);
      if (matches.length !== 1) throw fail(409, 'execution_environment_ambiguous', 'Choose an execution adapter and environment.');
      return matches[0].id;
    }
    return state.defaultEnvironmentId;
  }
  function findEnvironment(input, current = state) {
    const key = reference(input), row = current.environments.find(item => item.id === key);
    if (!row) throw fail(404, 'execution_environment_not_found', 'Choose a registered execution environment.');
    if (row.availability !== 'registered') throw fail(409, 'execution_environment_unavailable', 'Reconnect the selected execution environment.');
    return row;
  }
  const bindingOf = environment => ({ registryId: environment.id, adapterId: environment.adapterId,
    environmentId: environment.environmentId, identity: environment.identity,
    profileRevision: environment.profileRevision, profile: copy(environment.profile), ownership: environment.ownership });
  const selection = () => ({ registryId: state.defaultEnvironmentId, revision: state.selectionRevision,
    appliesTo: 'new-execution', environment: copy(state.environments.find(row => row.id === state.defaultEnvironmentId) ?? null) });

  async function refresh() {
    const results = await Promise.all([...providers].map(async ([adapterId, adapter]) => {
      try {
        const rows = await adapter.listEnvironments();
        if (!Array.isArray(rows)) throw new TypeError('Execution adapter must return an environment array.');
        const normalized = rows.map(row => normalizeExecutionEnvironment(adapterId, row));
        if (new Set(normalized.map(row => row.id)).size !== normalized.length) throw new Error('Duplicate execution adapter environment.');
        return { adapterId, rows: normalized };
      } catch (error) { return { adapterId, error: error.message }; }
    }));
    await mutate(next => {
      const previous = new Map(next.environments.map(row => [row.id, row]));
      for (const row of next.environments) row.availability = 'unknown';
      for (const result of results) {
        if (result.error) {
          for (const row of next.environments.filter(item => item.adapterId === result.adapterId)) row.error = result.error;
          continue;
        }
        for (const row of next.environments.filter(item => item.adapterId === result.adapterId)) { row.availability = 'missing'; delete row.error; }
        for (const descriptor of result.rows) {
          const prior = previous.get(descriptor.id);
          const history = prior?.profileHistory ?? [];
          if (prior && prior.profileRevision !== descriptor.profileRevision)
            history.push({ identity: prior.identity, profileRevision: prior.profileRevision, profile: copy(prior.profile), replacedAt: stamp() });
          const row = { ...descriptor, registeredAt: prior?.registeredAt ?? stamp(), profileHistory: history.slice(-16) };
          if (prior?.identity === row.identity && prior.profileRevision === row.profileRevision && !Object.keys(row.capabilities).length)
            row.capabilities = prior.capabilities;
          if (prior) Object.assign(prior, row); else next.environments.push(row);
        }
        const available = new Set(result.rows.map(row => row.id));
        for (const key of observed.keys()) if (key.startsWith(result.adapterId + ':') && !available.has(key)) observed.delete(key);
      }
      if (!next.defaultEnvironmentId) {
        const candidates = next.environments.filter(row => row.availability === 'registered' && row.defaultEligible !== false);
        const first = candidates.find(row => row.ownership === 'internal') ?? candidates[0];
        if (first) { next.defaultEnvironmentId = first.id; next.selectionRevision++; }
      }
      for (const operation of next.operations.filter(active)) {
        const environment = next.environments.find(row => row.id === operation.registryId);
        if (!environment || environment.availability !== 'registered' || environment.identity !== operation.binding.identity)
          unconfirm(operation, 'The bound environment must be reconciled before its resources can be reused.');
      }
    });
    return { items: copy(state.environments), default: selection() };
  }
  async function selectDefault(input) {
    const request = executionJson(input); await refresh();
    const selected = findEnvironment(request);
    if (selected.defaultEligible === false) throw fail(409, 'execution_default_unavailable', 'This execution worker cannot be selected as the default creation environment.');
    const id = selected.id;
    await mutate(next => {
      if (request.revision !== undefined && request.revision !== next.selectionRevision)
        throw fail(409, 'execution_selection_changed', 'The default environment changed. Read it again before selecting.');
      if (next.defaultEnvironmentId !== id) { next.defaultEnvironmentId = id; next.selectionRevision++; }
    });
    return selection();
  }
  async function bindNewWork(input = {}) {
    const request = executionJson(input); await refresh();
    return bindingOf(findEnvironment(request));
  }
  function assertBinding(input) {
    const binding = executionJson(input);
    if (!binding || typeof binding !== 'object' || Array.isArray(binding))
      throw fail(400, 'invalid_execution_request', 'Provide the recorded installation binding.');
    const environment = findEnvironment(binding);
    if (binding.identity !== environment.identity) throw fail(409, 'execution_binding_changed', 'The work belongs to another installation. Reconnect it explicitly.');
    return bindingOf(environment);
  }
  async function capabilities(input = {}, { refresh: inspect = false } = {}) {
    const request = executionJson(input); await refresh();
    const environment = findEnvironment(request), adapter = providers.get(environment.adapterId);
    if (inspect && adapter?.inspectEnvironment) {
      const inspected = executionJson(await adapter.inspectEnvironment(copy(environment)));
      await mutate(next => {
        const current = findEnvironment(request, next);
        if (current.identity !== environment.identity) throw fail(409, 'execution_binding_changed', 'The installation changed during inspection.');
        current.capabilities = normalizeExecutionCapabilities(inspected.capabilities);
        current.runtimeState = ['ready', 'offline', 'unavailable', 'unknown'].includes(inspected.runtimeState) ? inspected.runtimeState : 'unknown';
        current.inspectedAt = stamp();
      });
    }
    const current = findEnvironment(request);
    return { binding: bindingOf(current), runtimeState: current.runtimeState, capabilities: copy(current.capabilities), inspectedAt: current.inspectedAt ?? null };
  }

  async function observe(environment) {
    const adapter = providers.get(environment.adapterId);
    if (!adapter?.listOperations) return observed.get(environment.id) ?? [];
    const rows = await adapter.listOperations(copy(environment));
    if (!Array.isArray(rows)) throw fail(502, 'execution_observation_unavailable', 'Execution owner did not return operation observations.');
    const items = rows.filter(row => EXECUTION_ACTIVE_STATUSES.has(row.status ?? row.state) || (row.status ?? row.state) === 'unknown').map(row => ({
      id: executionIdentifier(row.id ?? row.promptId, 'observed operation'), registryId: environment.id,
      adapterId: environment.adapterId, environmentId: environment.environmentId, kind: kindOf(row.kind),
      resourceKeys: copy(environment.resourceKeys), owner: normalizeExecutionOwner(row.owner ?? { kind: row.promptId ? 'prompt' : 'native-job', id: row.promptId ?? row.id }),
      observed: true, status: row.status ?? row.state, observedAt: now(),
    }));
    observed.set(environment.id, items); return items;
  }
  async function beforeAdmission(environments, request) {
    const resourceKeys = [...new Set(environments.flatMap(row => row.resourceKeys))];
    const adapterIds = new Set(state.environments.filter(row => row.availability === 'registered'
      && row.resourceKeys.some(key => resourceKeys.includes(key))).map(row => row.adapterId));
    const candidate = { adapterId: environments.length === 1 ? environments[0].adapterId : undefined,
      environmentId: environments.length === 1 ? environments[0].environmentId : undefined,
      kind: request.kind, consumer: request.consumer, resourceKeys,
      environments: environments.map(row => ({ adapterId: row.adapterId, environmentId: row.environmentId, registryId: row.id })) };
    // Runtime owners may release their own idle resource before admission. The
    // callback cannot grant admission; fresh observations and serialized receipts
    // still decide whether active work conflicts after these callbacks finish.
    await Promise.all([...adapterIds].map(id => providers.get(id)?.beforeResourceAdmission?.(copy(candidate))));
  }
  function blockers(candidate, { excludeOperationId, excludeOperationIds = [], parentOperationId } = {}) {
    const excluded = new Set([excludeOperationId, ...excludeOperationIds]);
    let parent = parentOperationId;
    while (parent) { excluded.add(parent); parent = state.operations.find(row => row.id === parent)?.parentOperationId; }
    const receipts = state.operations.filter(operation => active(operation) && !excluded.has(operation.id));
    // A look at what ran is only good for a while: kept forever, work long finished (pictures edited a minute earlier, the prompt a
    // crashed ComfyUI was running) went on refusing restarts and starts. Admission always looks again before it decides.
    const fresh = item => !Number.isFinite(item.observedAt) || now() - item.observedAt <= OBSERVATION_FRESH_MS;
    const external = [...observed.values()].flat().filter(item => fresh(item) && !state.operations.some(operation => active(operation) && ownerMatches(operation, item)));
    return [...receipts, ...external].filter(operation => executionOperationsConflict(candidate, operation));
  }
  function busy(input, options = {}) {
    const key = reference(input), environment = state.environments.find(row => row.id === key);
    if (!environment) return state.operations.some(row => active(row) && row.registryId === key
      && row.id !== options.excludeOperationId && !options.excludeOperationIds?.includes(row.id));
    return blockers({ ...environment, kind: options.kind ?? 'environment-mutation' }, options).length > 0;
  }
  async function acquire(input) {
    const request = executionJson(input); await refresh();
    const environment = findEnvironment(request);
    if (request.binding !== undefined) {
      const bound = assertBinding(request.binding);
      if (bound.registryId !== environment.id)
        throw fail(409, 'execution_binding_mismatch', 'Execute the work in its recorded environment or reconnect it explicitly.');
    }
    const kind = request.kind ?? 'worker';
    if (!EXECUTION_OPERATION_KINDS.includes(kind)) throw fail(400, 'invalid_execution_operation', 'Choose an execution operation kind.');
    const consumer = executionIdentifier(request.consumer, 'consumer');
    if (request.capabilities !== undefined && !Array.isArray(request.capabilities)) throw fail(400, 'invalid_execution_capabilities', 'Required capabilities must be an array.');
    for (const name of request.capabilities ?? []) {
      const capability = environment.capabilities[executionIdentifier(name, 'capability')] ?? { state: 'unknown' };
      if (capability.state !== 'supported') throw fail(409, capability.state === 'unsupported' ? 'execution_capability_unsupported' : 'execution_capability_unknown', capability.reason || `The ${name} capability must be checked before execution.`);
    }
    // Read owners outside the state writer. The subsequent serialized admission
    // also checks receipts, so two concurrent consumers cannot both claim a GPU.
    await beforeAdmission([environment], { kind, consumer });
    await Promise.all(state.environments.filter(row => row.availability === 'registered'
      && row.resourceKeys.some(key => environment.resourceKeys.includes(key))).map(observe));
    const adapter = providers.get(environment.adapterId);
    if (adapter?.isEnvironmentBusy && await adapter.isEnvironmentBusy(copy(environment), { kind, consumer, parentOperationId: request.parentOperationId }))
      throw fail(409, 'execution_environment_busy', 'Another environment operation is in progress.');
    const id = await mutate(next => {
      const current = findEnvironment(request, next);
      if (current.identity !== environment.identity) throw fail(409, 'execution_binding_changed', 'The installation changed before execution admission.');
      const candidate = { ...current, kind };
      if (request.parentOperationId) {
        const parent = next.operations.find(row => row.id === request.parentOperationId && active(row));
        if (!parent || parent.registryId !== current.id || parent.binding.identity !== current.identity)
          throw fail(409, 'execution_parent_changed', 'The parent execution is no longer available in this environment.');
      }
      if (blockers(candidate, { parentOperationId: request.parentOperationId }).length)
        throw fail(409, 'execution_environment_busy', 'Finish the operation sharing this environment or resource first.');
      const operation = { id: randomUUID(), registryId: current.id, adapterId: current.adapterId,
        environmentId: current.environmentId, consumer, kind, resourceKeys: copy(current.resourceKeys),
        binding: bindingOf(current), phase: 'reserved', createdAt: stamp(),
        ...(request.parentOperationId ? { parentOperationId: request.parentOperationId } : {}) };
      next.operations.push(operation); return operation.id;
    });
    underWay.add(id);
    return lease(id);
  }
  // An operation such as migration needs two installations at once. Reserve
  // the complete set in one durable state commit; partial acquisition would
  // otherwise conflict with its own shared GPU reservation or leave a gap.
  async function acquireMany(input) {
    const request = executionJson(input);
    if (!Array.isArray(request.environments) || !request.environments.length || request.environments.length > 24)
      throw fail(400, 'invalid_execution_operation', 'Choose a bounded set of execution environments.');
    if (request.parentOperationId) throw fail(400, 'invalid_execution_operation', 'Grouped admission cannot replace a parent execution.');
    await refresh();
    const kind = request.kind ?? 'environment-mutation', consumer = executionIdentifier(request.consumer, 'consumer');
    if (!EXECUTION_OPERATION_KINDS.includes(kind)) throw fail(400, 'invalid_execution_operation', 'Choose an execution operation kind.');
    const environments = request.environments.map(ref => findEnvironment(ref));
    if (new Set(environments.map(row => row.id)).size !== environments.length)
      throw fail(400, 'invalid_execution_operation', 'Choose each execution environment once.');
    const resources = new Set(environments.flatMap(row => row.resourceKeys));
    await beforeAdmission(environments, { kind, consumer });
    await Promise.all(state.environments.filter(row => row.availability === 'registered'
      && row.resourceKeys.some(key => resources.has(key))).map(observe));
    for (const environment of environments) {
      const adapter = providers.get(environment.adapterId);
      if (adapter?.isEnvironmentBusy && await adapter.isEnvironmentBusy(copy(environment), { kind, consumer }))
        throw fail(409, 'execution_environment_busy', 'Another environment operation is in progress.');
    }
    const groupId = randomUUID();
    const ids = await mutate(next => {
      const current = environments.map(environment => {
        const row = findEnvironment({ registryId: environment.id }, next);
        if (row.identity !== environment.identity) throw fail(409, 'execution_binding_changed', 'An installation changed before grouped execution admission.');
        if (blockers({ ...row, kind }).length)
          throw fail(409, 'execution_environment_busy', 'Finish the operation sharing this environment or resource first.');
        return row;
      });
      const operations = current.map(environment => ({ id: randomUUID(), groupId, registryId: environment.id,
        adapterId: environment.adapterId, environmentId: environment.environmentId, consumer, kind,
        resourceKeys: copy(environment.resourceKeys), binding: bindingOf(environment), phase: 'reserved', createdAt: stamp() }));
      next.operations.push(...operations); return operations.map(operation => operation.id);
    });
    return Object.freeze({ id: groupId, leases: Object.freeze(ids.map(lease)),
      release: async outcome => { for (const id of ids) await release(id, outcome); } });
  }
  function operation(id) {
    executionIdentifier(id, 'operation');
    const found = state.operations.find(row => row.id === id);
    if (!found) throw fail(404, 'execution_operation_not_found', 'Execution admission was not found.');
    return found;
  }
  async function attachOwner(id, input) {
    const owner = normalizeExecutionOwner(input);
    await mutate(next => {
      const item = next.operations.find(row => row.id === operation(id).id);
      if (!active(item)) throw fail(409, 'execution_operation_finished', 'This execution admission already finished.');
      if (owner.adapterId && owner.adapterId !== item.adapterId) throw fail(409, 'execution_owner_mismatch', 'The owner belongs to another execution adapter.');
      if (item.owner && !same(item.owner, owner)) throw fail(409, 'execution_owner_mismatch', 'An execution owner cannot be replaced.');
      const environment = next.environments.find(row => row.id === item.registryId);
      item.owner = owner; item.attachedAt ??= stamp();
      if (environment?.availability === 'registered' && environment.identity === item.binding.identity) confirm(item);
      else unconfirm(item, 'The confirmed owner belongs to an installation that must be reconnected.');
    });
    underWay.delete(id);
    await reconcile(id); return copy(operation(id));
  }
  function confirm(item) { item.phase = 'attached'; delete item.reason; delete item.unconfirmedAt; }
  function finish(item, outcome) {
    item.phase = 'released'; item.finishedAt = stamp(); item.outcome = outcome;
    delete item.reason; delete item.unconfirmedAt;
  }
  // The answer to a request that was sent never came: whether it runs is for its engine to say (see reconcile).
  async function lose(id) {
    await mutate(next => {
      const item = next.operations.find(row => row.id === operation(id).id);
      if (active(item)) unconfirm(item, 'The engine did not answer whether this work was accepted.');
    }, { duringClose: true });
    underWay.delete(id);
  }
  async function release(id, outcome = { status: 'complete' }) {
    const value = executionJson(outcome);
    if (!EXECUTION_TERMINAL_STATUSES.has(value.status)) throw fail(400, 'invalid_execution_outcome', 'Release execution admission with a terminal outcome.');
    await mutate(next => {
      const item = next.operations.find(row => row.id === operation(id).id);
      if (active(item)) finish(item, value);
    }, { duringClose: true });
    underWay.delete(id);
    return copy(operation(id));
  }
  // Asks the owner of each unfinished admission whether it still runs. The owners are asked side by side and outside the
  // state writer, so one engine that does not answer holds up neither the others nor a new admission.
  // (ownWork: only what AWIW itself did, such as an import; it knows at once, no engine is asked.)
  async function reconcile(id, { ownWork = false, environment: input } = {}) {
    await refresh();
    const registryId = input && reference(input);
    const wanted = row => (!id || row.id === id) && (!ownWork || row.kind !== 'generation') && (!registryId || row.registryId === registryId);
    const belongs = (item, current) => { const environment = current.environments.find(row => row.id === item.registryId);
      return environment?.availability === 'registered' && environment.identity === item.binding.identity; };
    await Promise.all(state.operations.filter(row => active(row) && wanted(row) && !underWay.has(row.id) && belongs(row, state)).map(async asked => {
      const adapter = providers.get(asked.adapterId);
      let result;
      try {
        result = asked.owner && adapter?.readOperation ? await adapter.readOperation(copy(asked))
          : adapter?.reconcileOperation ? await adapter.reconcileOperation(copy(asked)) : null;
      } catch { return; /* Unreachable owners retain their resource reservation. */ }
      if (!result) return;
      await mutate(next => {
        const item = next.operations.find(row => row.id === asked.id);
        if (!item || !active(item) || !same(item.owner, asked.owner) || !belongs(item, next)) return;
        if (EXECUTION_TERMINAL_STATUSES.has(result.status)) finish(item, { status: result.status, source: 'owner' });
        else if (result.exists === false && result.confirmed === true) finish(item, { status: 'interrupted', source: 'owner', reason: 'The owner confirmed this admission has no live execution.' });
        else if (item.owner && EXECUTION_ACTIVE_STATUSES.has(result.status)) confirm(item);
      });
    }));
    return copy(state.operations.filter(row => !id || row.id === id));
  }
  // The engine of this environment is known to have stopped: nothing it was given runs any more. Its built-in engine stops
  // with AWIW, so what is left from an earlier start is over whatever its installation looks like now (anyInstallation).
  async function engineStopped(input, { anyInstallation = false } = {}) {
    const key = reference(input);
    observed.delete(key);
    await mutate(next => {
      const environment = next.environments.find(row => row.id === key);
      for (const item of next.operations) if (active(item) && item.registryId === key && item.kind === 'generation' && !underWay.has(item.id)
        && (anyInstallation || environment?.identity === item.binding.identity))
        finish(item, { status: 'interrupted', source: 'owner', reason: 'The engine stopped.' });
    });
  }
  async function cancel(id) {
    await refresh();
    const item = copy(operation(id));
    if (!active(item)) return item;
    const environment = findEnvironment({ registryId: item.registryId });
    if (environment.identity !== item.binding.identity) throw fail(409, 'execution_binding_changed', 'Reconnect the original execution owner before canceling.');
    const adapter = providers.get(item.adapterId);
    if (!item.owner || !adapter?.cancelOperation) throw fail(409, 'execution_cancel_unavailable', 'Cancellation requires the confirmed execution owner.');
    if (canceling.has(id)) throw fail(409, 'execution_cancel_pending', 'Cancellation is already being checked.');
    canceling.add(id);
    try {
      await mutate(next => { next.operations.find(row => row.id === id).cancelRequestedAt = stamp(); });
      // Delegate only the immutable recorded owner. Never accept a caller-supplied
      // PID, prompt id, environment id or arbitrary native action.
      const result = await adapter.cancelOperation(item);
      if (EXECUTION_TERMINAL_STATUSES.has(result?.status)) await release(id, { status: result.status, source: 'owner' });
      else await reconcile(id);
      return copy(operation(id));
    } finally { canceling.delete(id); }
  }
  function lease(id) {
    return Object.freeze({ id, binding: copy(operation(id).binding), environment: copy(state.environments.find(row => row.id === operation(id).registryId)),
      attachOwner: owner => attachOwner(id, owner), release: outcome => release(id, outcome), lose: () => lose(id), cancel: () => cancel(id) });
  }
  async function observeOwner({ adapterId, environmentId, owner, status }) {
    const normalized = normalizeExecutionOwner(owner), key = executionEnvironmentKey(adapterId, environmentId);
    if (normalized.adapterId && normalized.adapterId !== adapterId)
      throw fail(409, 'execution_owner_mismatch', 'The owner belongs to another execution adapter.');
    const matching = state.operations.filter(row => active(row) && row.registryId === key
      && row.owner?.id === normalized.id && row.owner?.kind === normalized.kind);
    if (EXECUTION_TERMINAL_STATUSES.has(status)) for (const item of matching) await release(item.id, { status, source: 'owner' });
    return matching.length;
  }
  async function listOperations({ reconcile: check = true } = {}) {
    if (check) await reconcile();
    return { items: copy(state.operations) };
  }
  const manager = { refresh, list: refresh, selection, selectDefault, bindNewWork, assertBinding, capabilities,
    bindingForEnvironment: input => copy(bindingOf(findEnvironment(input))),
    acquire, acquireMany, busy, attachOwner, release, reconcile, engineStopped, cancel, observeOwner, listOperations, registerAdapter,
    // Looks again at what runs in this environment (and those sharing its resources), so a busy check after it is current.
    observeNow: async input => { const key = reference(input), environment = state.environments.find(row => row.id === key && row.availability === 'registered');
      if (!environment) return false; await Promise.all(state.environments.filter(row => row.availability === 'registered'
        && row.resourceKeys.some(item => environment.resourceKeys.includes(item))).map(observe)); return true; },
    // The environments with work whose engine has not yet said whether it still runs.
    unconfirmedEnvironments: adapterId => [...new Set(state.operations.filter(item => item.adapterId === adapterId && item.kind === 'generation'
      && item.phase === 'reconciliation-required' && !underWay.has(item.id)).map(item => item.environmentId))],
    getOperation: id => copy(operation(id)),
    activityJobs: () => state.operations.filter(active).map(item => ({ id: item.id, kind: 'execution-admission',
      status: item.phase === 'reconciliation-required' ? 'interrupted' : 'running', environmentId: item.environmentId,
      ownerAttached: Boolean(item.owner), needsReconciliation: item.phase === 'reconciliation-required' })),
    async close() { closing = true; await tail; await store.flush(); } };
  manager.handle = createExecutionEnvironmentsHttpHandler({ manager });
  return manager;
}
