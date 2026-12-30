import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createReleaseCatalog } from './app-update-releases.mjs';
import { prepareRelease } from './app-update-files.mjs';
import { assertUpdateSpace, probeUpdateSource, removeCopies } from './app-update-runner.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { fail as appFail } from './app-error.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const active = new Set(['preparing', 'ready', 'applying']);
const safeCode = value => typeof value === 'string' && /^(update|runtime)_[a-z_]{1,90}$/.test(value) ? value : 'update_failed';
const failure = (code, message, statusCode = 409) => appFail(statusCode, message, code);
// The helper the replacement runs from (copied as runner.mjs) and every file it imports, so the frozen copy loads without
// the application sources it replaces. A test keeps this list equal to the runner's relative imports.
export const FROZEN_UPDATE_HELPERS = [['app-update-runner.mjs', 'runner.mjs'], ['app-update-files.mjs'], ['app-update-releases.mjs'], ['app-error.mjs'], ['file-digest.mjs']];
const publicError = error => ({ code: safeCode(error?.code), message: error?.code?.startsWith('update_') || error?.code?.startsWith('runtime_') ? String(error.message).slice(0, 500) : 'The update could not be completed. Existing files have been preserved.' });

export async function writeUpdateJson(path, value) {
  const temporary = path + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2), { flag: 'wx' });
  await replaceAtomicFile(temporary, path);
}

// Runtime and helper files are never accepted from HTTP input. Every directory
// component is checked before a private update journal or frozen helper is used.
export async function ensureUpdateDirectory(appRoot, operationId) {
  if (!uuid.test(operationId)) throw failure('update_operation_invalid', 'Use the original update operation.', 400);
  const root = resolve(appRoot);
  if ((await lstat(root)).isSymbolicLink()) throw failure('update_linked_path', 'Linked installation folders cannot be updated automatically.');
  let current = root;
  for (const part of ['runtimes', 'app-updates', operationId]) {
    current = join(current, part);
    try { await mkdir(current); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw failure('update_linked_path', 'The update workspace must be an ordinary application-owned folder.');
  }
  return current;
}

function exactBody(body, fields) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !fields.includes(key)))
    throw failure('update_invalid_body', 'Use the update controls with the exact advertised fields.', 400);
}

export async function createAppUpdates({ appRoot, dataDir, runtime, catalog, prepare = prepareRelease, now = () => new Date().toISOString(),
  nodeExecutable = process.env.AWIW_NODE || process.execPath, probe = probeUpdateSource, supportedPlatform = process.platform === 'win32' && process.arch === 'x64' } = {}) {
  const projectRoot = resolve(appRoot), directory = join(resolve(dataDir), 'updates');
  let packageInfo, installationAvailable = true;
  try { packageInfo = JSON.parse(await readFile(join(projectRoot, 'package.json'), 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    packageInfo = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')); installationAvailable = false;
  }
  const version = packageInfo.version, channel = version.includes('-') ? 'preview' : 'stable';
  catalog ||= createReleaseCatalog({ version, channel });
  await mkdir(directory, { recursive: true });
  await mkdir(join(directory, 'requests'), { recursive: true });
  const statePath = join(directory, 'state.json');
  let journalUnavailable = false;
  let state = { current: { version, channel }, status: 'idle', available: false, release: null, checkedAt: null, error: null, operation: null };
  try {
    const saved = JSON.parse(await readFile(statePath, 'utf8'));
    if (saved?.schema === 1 && saved.state?.operation?.id && uuid.test(saved.state.operation.id)) {
      state = { ...state, operation: saved.state.operation, status: saved.state.status, error: saved.state.error || null };
      if (active.has(state.status)) await recoverResult();
    }
  } catch (error) { if (error.code !== 'ENOENT') { journalUnavailable = true; state.error = { code: 'update_journal_unavailable', message: 'The previous update record could not be read. Check the installation before applying another update.' }; } }
  let pendingCheck, preparing, applyingRequest = false, closed = false, saveChain = Promise.resolve();
  const save = () => {
    const saved = { schema: 1, state: structuredClone(state) };
    saveChain = saveChain.catch(() => {}).then(async () => {
      await writeUpdateJson(statePath, saved);
      if (saved.state.operation?.requestId && uuid.test(saved.state.operation.requestId) && saved.state.status === saved.state.operation.status)
        await writeUpdateJson(join(directory, 'requests', saved.state.operation.requestId + '.json'), saved);
    });
    return saveChain;
  };
  if (state.operation) await save();

  async function recoverResult() {
    const operation = state.operation;
    if (!operation || !uuid.test(operation.id)) return;
    const folder = join(projectRoot, 'runtimes', 'app-updates', operation.id);
    try {
      const info = await lstat(folder);
      if (!info.isDirectory() || info.isSymbolicLink()) throw failure('update_linked_path', 'Update recovery needs an ordinary update folder.');
      const result = JSON.parse(await readFile(join(folder, 'result.json'), 'utf8'));
      if (result.operationId !== operation.id) throw failure('update_journal_invalid', 'The update result does not match its operation.');
      if (['applying', 'succeeded', 'rolled-back', 'failed'].includes(result.status)) {
        if (result.status === 'succeeded' && (result.version !== version || result.version !== operation.version))
          throw failure('update_version_mismatch', 'The update result does not match the running application version. Refresh the installation status before applying anything else.');
        state.status = result.status;
        const restored = result.restored?.restoration;
        const recovery = result.restored?.recoveryPending === true || restored?.ownedComfyFailed > 0 || restored?.connectionsFailed > 0
          ? { pending: true } : { pending: false };
        state.operation = { ...operation, status: result.status, phase: result.phase || result.status, progress: null, recovery };
        state.error = result.error ? { code: safeCode(result.error.code), message: String(result.error.message || 'The update could not be completed.').slice(0, 500) } : null;
        if (result.status === 'succeeded' && result.version === version) { state.available = false; state.release = null; }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        state.status = 'failed'; state.operation = { ...operation, status: 'failed', phase: 'recovery-required' }; state.error = publicError(error); journalUnavailable = true;
      } else if (state.status === 'preparing' || state.status === 'ready') {
        state.status = 'failed'; state.operation = { ...operation, status: 'failed', phase: 'interrupted' };
        state.error = { code: 'update_preparation_interrupted', message: 'Update preparation was interrupted. Existing application files were not replaced. Review the original operation before trying again.' };
        await removeCopies(folder);
      }
    }
  }

  async function installationBlockers() {
    const blockers = [];
    if (journalUnavailable) blockers.push({ code: 'update_journal_unavailable', message: 'The previous update record needs recovery before another update can start.' });
    if (!installationAvailable) blockers.push({ code: 'update_install_unavailable', message: 'This application root has no installed package identity.' });
    if (!supportedPlatform) blockers.push({ code: 'update_platform_unsupported', message: 'Automatic updates currently support Windows x64 source installations.' });
    for (const filename of ['release-manifest.json', 'third-party-notices.json']) {
      try { await lstat(join(projectRoot, filename)); blockers.push({ code: 'update_package_unsupported', message: 'This packaged installation needs a matching packaged update. Source updates will not overwrite it.' }); break; }
      catch (error) { if (error.code !== 'ENOENT') blockers.push({ code: 'update_install_unavailable', message: 'The installation could not be inspected.' }); }
    }
    const live = await runtime.snapshot();
    if (!live.managed || !live.canRestart) blockers.push({ code: 'update_launcher_required', message: 'Start AWIW with start.cmd before applying an update.' });
    if (live.activeTaskCount) blockers.push({ code: 'runtime_busy', message: 'Finish the current tasks before updating.' });
    if (live.state !== 'running' || live.updateMaintenance) blockers.push({ code: 'runtime_action_pending', message: 'A server transition is already in progress.' });
    return { blockers, live };
  }

  async function snapshot() {
    if (state.operation && state.status === 'applying') await recoverResult();
    const { blockers, live } = await installationBlockers();
    return { ...structuredClone(state), current: { version, channel }, canApply: state.available && !active.has(state.status) && !pendingCheck && !preparing && !applyingRequest && !blockers.length,
      blockers, runtime: { activeTaskCount: live.activeTaskCount, shutdownEffects: live.shutdownEffects, updateMaintenance: live.updateMaintenance === true } };
  }

  async function check() {
    if (pendingCheck) return pendingCheck;
    if (active.has(state.status)) return;
    state.status = 'checking'; state.error = null;
    pendingCheck = (async () => {
      try {
        const value = await catalog.check();
        if (closed) return;
        state = { ...state, ...value, current: { version, channel }, status: value.available ? 'available' : 'current', error: null };
      } catch (error) {
        if (closed) return;
        state.status = 'error'; state.error = publicError(error); state.checkedAt = now();
      } finally { pendingCheck = null; if (!closed) await save(); }
    })();
    return pendingCheck;
  }

  async function beginApply(body) {
    exactBody(body, ['releaseId', 'version', 'requestId']);
    if (!uuid.test(body.requestId || '') || typeof body.releaseId !== 'string' || typeof body.version !== 'string') throw failure('update_invalid_body', 'Use the selected release and a single update request identifier.', 400);
    try {
      const previous = JSON.parse(await readFile(join(directory, 'requests', body.requestId + '.json'), 'utf8'));
      const operation = previous?.state?.operation;
      if (!operation || operation.requestId !== body.requestId) throw failure('update_journal_invalid', 'The original update request record could not be verified.');
      if (operation.releaseId !== body.releaseId || operation.version !== body.version) throw failure('update_request_conflict', 'This update request identifier already refers to a different release.');
      if (state.operation?.requestId !== body.requestId || state.status !== state.operation.status) return { data: { ...await snapshot(), operation, status: previous.state.status, error: previous.state.error || null, canApply: false } };
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (state.operation?.requestId === body.requestId) {
      if (state.operation.releaseId !== body.releaseId || state.operation.version !== body.version) throw failure('update_request_conflict', 'This update request identifier already refers to a different release.');
      return { data: await snapshot() };
    }
    if (active.has(state.status) || preparing) throw failure('update_operation_pending', 'Recover the current update operation instead of starting another one.');
    const { blockers } = await installationBlockers();
    if (blockers.length) throw failure(blockers[0].code, blockers[0].message);
    // Recheck the official catalog, but never substitute another release for the
    // version that the user selected. An unavailable catalog cannot authorize it.
    const confirmed = await catalog.check();
    if (!confirmed.available || confirmed.release?.id !== body.releaseId || confirmed.release?.version !== body.version)
      throw failure('update_release_stale', 'The selected release changed. Check for updates and review the current release again.');
    const id = randomUUID(), operationDir = await ensureUpdateDirectory(projectRoot, id);
    const operation = { id, requestId: body.requestId, releaseId: body.releaseId, version: body.version, status: 'preparing', phase: 'preparing', progress: null, startedAt: now() };
    state = { ...state, ...confirmed, status: 'preparing', error: null, operation };
    await save();
    let dispatched = false;
    return { status: 202, data: await snapshot(), afterResponse() {
      if (dispatched || closed) return;
      dispatched = true;
      preparing = (async () => {
        let handedOver = false;
        try {
          const plan = await prepare({ appRoot: projectRoot, operationDir, release: confirmed.release, nodeExecutable,
            onPhase: async ({ phase, progress = null }) => { state.operation = { ...operation, phase, progress }; await save(); } });
          await assertUpdateSpace({ projectRoot, dataDir: resolve(dataDir), oldFiles: plan.oldFiles });
          state.operation.phase = 'checking-startup'; await save();
          await probe({ stageRoot: plan.stageRoot, operationDir, nodeExecutable });
          if (closed) throw failure('update_preparation_interrupted', 'Update preparation was interrupted before replacement.');
          const live = await runtime.snapshot();
          const owner = JSON.parse(await readFile(join(resolve(dataDir), 'runtime', 'app-server.lock'), 'utf8'));
          if (owner.supervisorId !== live.supervisorId || resolve(owner.projectRoot) !== projectRoot)
            throw failure('update_instance_changed', 'The running application changed. Reopen the update screen.');
          const transaction = { schema: 1, operationId: id, projectRoot, dataDir: resolve(dataDir), parentPid: owner.pid, nodeExecutable: process.execPath,
            supervisorId: live.supervisorId, runtimeInstanceId: live.instanceId, port: owner.port, oldVersion: version, version: body.version, release: confirmed.release, plan };
          await writeUpdateJson(join(operationDir, 'transaction.json'), transaction);
          // Freeze the minimal helper before any application source is replaced.
          for (const [name, frozenName = name] of FROZEN_UPDATE_HELPERS) await copyFile(join(projectRoot, 'backend', name), join(operationDir, frozenName));
          state.status = 'applying'; state.operation = { ...operation, status: 'applying', phase: 'restarting', progress: null }; await save();
          await writeUpdateJson(join(projectRoot, 'runtimes', 'app-updates', 'active.json'), { operationId: id, status: 'applying', phase: 'restarting' });
          handedOver = true; await runtime.requestUpdate(id);
        } catch (error) {
          // What was fetched and unpacked for it is of no use any more. (Before it is told: from then on the update can be tried again.)
          if (!handedOver) await removeCopies(operationDir);
          state.status = 'failed'; state.operation = { ...operation, status: 'failed', phase: 'failed' }; state.error = publicError(error); await save();
          await writeUpdateJson(join(projectRoot, 'runtimes', 'app-updates', 'active.json'), { operationId: id, status: 'failed', phase: 'not-replaced' });
        }
      })().finally(() => { preparing = null; });
    }, abandonResponse() {
      if (dispatched) return;
      dispatched = true; state.status = 'failed'; state.operation = { ...operation, status: 'failed', phase: 'not-started' };
      state.error = { code: 'update_response_lost', message: 'The update acknowledgement was not delivered. No files were replaced. Refresh the original operation before trying again.' };
      void save().catch(() => {});
    } };
  }

  async function apply(body) {
    if (applyingRequest) throw failure('update_operation_pending', 'An update request is already being admitted. Refresh its current status.');
    applyingRequest = true;
    try { return await beginApply(body); } finally { applyingRequest = false; }
  }

  async function handle({ method, path, body = {} } = {}) {
    if (path !== '/api/app/updates' && !path?.startsWith('/api/app/updates/')) return null;
    if (path === '/api/app/updates' && ['GET', 'HEAD'].includes(method)) return { data: await snapshot() };
    if (path === '/api/app/updates/check' && method === 'POST') {
      exactBody(body, []);
      if (active.has(state.status)) return { data: await snapshot() };
      return { status: 202, data: { ...await snapshot(), status: 'checking' }, afterResponse: () => check() };
    }
    if (path === '/api/app/updates/apply' && method === 'POST') return apply(body);
    throw failure('update_endpoint_invalid', 'Use the AWIW update screen to check or apply an update.', 405);
  }
  return { handle, snapshot, busy: () => state.status === 'preparing', async close() {
    closed = true;
    await Promise.all([pendingCheck?.catch(() => {}), preparing?.catch(() => {})]);
    await saveChain.catch(() => {});
  } };
}
