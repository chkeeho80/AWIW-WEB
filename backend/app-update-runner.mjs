// Frozen into the private operation folder before shutdown. Imports only Node
// built-ins and the helpers frozen beside it; it never loads changing app code.
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, statfs, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { inspectInstall, revalidateInstall } from './app-update-files.mjs';
import { hashFile } from './file-digest.mjs';

const fail = (code, message) => Object.assign(new Error(message), { code });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const digest = buffer => createHash('sha256').update(buffer).digest('hex');
const metadata = name => /\.(?:json|sqlite(?:3)?(?:-wal|-shm)?|db(?:-wal|-shm)?|ya?ml|toml|key|pem)$/i.test(name);
const ignoredData = new Set(['runtime', 'updates', 'logs', 'cache', 'thumbnails']);

async function json(path, value) {
  const temporary = path + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2), { flag: 'wx' });
  for (let attempt = 0; ; attempt++) {
    try { await rename(temporary, path); break; }
    catch (error) { if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 6) throw error; await delay(20 * (attempt + 1)); }
  }
}

export async function checkedUpdatePath(root, local, { missing = false } = {}) {
  if (typeof local !== 'string' || !local || local.includes('\\') || local.includes(':') || local.split('/').some(part => !part || part === '.' || part === '..'))
    throw fail('update_path_invalid', 'An update path was not an ordinary relative product path.');
  const base = resolve(root), target = resolve(base, local), offset = relative(base, target);
  if (!offset || isAbsolute(offset) || offset.startsWith('..' + sep) || offset === '..') throw fail('update_path_invalid', 'An update path was outside its installation.');
  const info = await lstat(base), actualBase = await realpath(base);
  const comparable = value => process.platform === 'win32' ? value.toLowerCase() : value;
  if (!info.isDirectory() || info.isSymbolicLink() || comparable(actualBase) !== comparable(base))
    throw fail('update_linked_path', 'Linked update workspace roots cannot be used by the updater.');
  let current = base;
  for (const part of offset.split(sep)) {
    current = join(current, part);
    try { if ((await lstat(current)).isSymbolicLink()) throw fail('update_linked_path', 'Linked product paths cannot be replaced by the updater.'); }
    catch (error) { if (!(missing && error.code === 'ENOENT')) throw error; }
  }
  return target;
}

async function fileRecord(root, entry) {
  const path = await checkedUpdatePath(root, entry.path);
  if ((await lstat(path)).size !== entry.size || await hashFile(path) !== entry.sha256) throw fail('update_source_changed', 'An application file changed after update preparation.');
  return path;
}

async function command(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { ...options, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', value => { if (stdout.length < 1024 * 1024) stdout += value; });
    child.stderr.on('data', value => { if (stderr.length < 1024 * 1024) stderr += value; });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolvePromise({ stdout, stderr, code }) : reject(fail('update_git_failed', 'The Git installation could not complete a clean version transition.')));
  });
}

export async function probeUpdateSource({ stageRoot, operationDir, nodeExecutable = process.execPath, timeoutMs = 90000 } = {}) {
  const script = `import {pathToFileURL} from 'node:url';import {join} from 'node:path';let app;process.on('message',async m=>{if(m?.type==='probe-stop'){try{await app?.close();process.exit(0)}catch{process.exit(1)}}});try{const {createApp}=await import(pathToFileURL(join(process.env.AWIW_UPDATE_PROBE_ROOT,'server.mjs')));app=await createApp({dataDir:process.env.AWIW_DATA_DIR,appRoot:process.env.AWIW_UPDATE_PROBE_ROOT});await new Promise((r,j)=>{app.server.once('error',j);app.server.listen(0,'127.0.0.1',r)});process.send({type:'probe-ready'})}catch{process.send({type:'probe-failed'});try{await app?.close()}catch{}process.exit(1)}`;
  return new Promise((resolvePromise, reject) => {
    const child = spawn(nodeExecutable, ['--input-type=module', '-e', script], { cwd: stageRoot, windowsHide: true,
      env: { ...process.env, AWIW_DATA_DIR: join(operationDir, 'probe-data'), AWIW_UPDATE_PROBE_ROOT: stageRoot, AWIW_PREPARE_BUILTIN: '0' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    let ready = false;
    const timer = setTimeout(() => { child.kill(); reject(fail('update_probe_timeout', 'The staged application did not finish its isolated startup check.')); }, timeoutMs);
    child.on('message', message => { if (message?.type === 'probe-ready') { ready = true; child.send({ type: 'probe-stop' }); } });
    child.once('error', () => { clearTimeout(timer); reject(fail('update_probe_failed', 'The staged application could not start in isolated data.')); });
    child.once('exit', code => { clearTimeout(timer); if (ready && code === 0) resolvePromise(); else reject(fail('update_probe_failed', 'The staged application failed its isolated startup and shutdown check.')); });
  });
}

async function* metadataFiles(directory, prefix = '') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const local = prefix ? prefix + '/' + entry.name : entry.name;
    if (!prefix && ignoredData.has(entry.name)) continue;
    if (entry.isSymbolicLink()) throw fail('update_data_linked', 'Linked application metadata needs manual backup before an automatic update.');
    if (entry.isDirectory()) yield* metadataFiles(join(directory, entry.name), local);
    else if (entry.isFile() && metadata(entry.name)) yield local;
  }
}

// Asked before the running application is closed, and again by the runner.
export async function assertUpdateSpace({ projectRoot, dataDir, oldFiles }) {
  let needed = oldFiles.reduce((sum, item) => sum + item.size * 2, 256 * 1024 * 1024);
  for await (const local of metadataFiles(dataDir)) needed += (await lstat(join(dataDir, local))).size;
  const disk = await statfs(projectRoot);
  if (Number(disk.bavail) * Number(disk.bsize) < needed) throw fail('update_disk_space', 'More free disk space is needed to keep the previous application version.');
}

// Databases can be larger than one buffer may hold, so files are copied and hashed without loading them whole.
async function captureMetadata(dataRoot, backupRoot) {
  const records = [];
  await mkdir(backupRoot, { recursive: true });
  for await (const local of metadataFiles(dataRoot)) {
    const target = await checkedUpdatePath(backupRoot, local, { missing: true });
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(dataRoot, local), target, constants.COPYFILE_EXCL);
    records.push({ path: local, sha256: await hashFile(target), size: (await lstat(target)).size });
  }
  return records;
}

async function restoreMetadata(dataRoot, backupRoot, records) {
  const expected = new Set(records.map(item => item.path));
  async function removeNew(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const local = prefix ? prefix + '/' + entry.name : entry.name;
      if (!prefix && ignoredData.has(entry.name)) continue;
      if (entry.isSymbolicLink()) throw fail('update_data_linked', 'Linked application metadata prevents automatic rollback.');
      if (entry.isDirectory()) await removeNew(join(directory, entry.name), local);
      else if (entry.isFile() && metadata(entry.name) && !expected.has(local)) await unlink(await checkedUpdatePath(dataRoot, local));
    }
  }
  await removeNew(dataRoot);
  for (const record of records) {
    const source = await fileRecord(backupRoot, record), target = await checkedUpdatePath(dataRoot, record.path, { missing: true });
    await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
  }
}

// The new launcher is quarantined until its exact version/instance answers.
// Only its own private IPC can stop it; no process enumeration or PID killing.
export async function launchUpdateVersion(transaction, { nodeExecutable = process.execPath, timeoutMs = 90000 } = {}) {
  const child = spawn(nodeExecutable, [join(transaction.projectRoot, 'scripts', 'run-awiw.mjs'), '--no-browser'], {
    cwd: transaction.projectRoot, detached: true, windowsHide: true,
    env: { ...process.env, AWIW_DATA_DIR: transaction.dataDir, PORT: String(transaction.port || 4173), AWIW_UPDATE_OPERATION: transaction.operationId },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  let ready, committed = false, ended = false;
  const messages = new Map(), waiters = new Map();
  child.on('message', message => {
    if (message?.operationId !== transaction.operationId) return;
    messages.set(message.type, message); waiters.get(message.type)?.(message);
  });
  child.once('exit', () => { ended = true; for (const waiter of waiters.values()) waiter(null); });
  child.once('error', () => { ended = true; for (const waiter of waiters.values()) waiter(null); });
  const wait = (type, timeout = timeoutMs) => messages.has(type) ? Promise.resolve(messages.get(type)) : new Promise((resolvePromise, reject) => {
    if (ended) { reject(fail('update_start_failed', 'The replacement application exited before it was ready.')); return; }
    const timer = setTimeout(() => { waiters.delete(type); reject(fail('update_start_timeout', 'The replacement application did not confirm readiness.')); }, timeout);
    waiters.set(type, message => { clearTimeout(timer); waiters.delete(type); message ? resolvePromise(message) : reject(fail('update_start_failed', 'The replacement application stopped before confirmation.')); });
  });
  const stop = async () => {
    if (ended) return;
    child.send({ type: 'awiw:update-stop', operationId: transaction.operationId });
    const end = Date.now() + timeoutMs;
    while (!ended && Date.now() < end) await delay(100);
    if (!ended) throw fail('update_shutdown_unconfirmed', 'The replacement application has not confirmed shutdown. Automatic rollback was stopped to protect open data.');
  };
  try {
    ready = await wait('awiw:update-ready');
    const base = 'http://127.0.0.1:' + ready.port;
    const [runtimeResponse, updateResponse] = await Promise.all(['/api/app/runtime', '/api/app/updates'].map(path => fetch(base + path, { signal: AbortSignal.timeout(10000) })));
    if (!runtimeResponse.ok || !updateResponse.ok) throw fail('update_health_failed', 'The replacement application did not pass its startup check.');
    const live = await runtimeResponse.json(), update = await updateResponse.json();
    if (live.instanceId !== ready.instanceId || !live.updateMaintenance || update.current?.version !== transaction.version)
      throw fail('update_version_mismatch', 'The running application did not match the selected update version.');
    return {
      async commit() {
        child.send({ type: 'awiw:update-commit', operationId: transaction.operationId });
        await wait('awiw:update-committed'); committed = true;
      },
      async restored() {
        try { return await wait('awiw:update-restored', 180000); }
        catch { return { recoveryPending: true }; }
      },
      stop,
      detach() { if (child.connected) child.disconnect(); child.unref(); },
      get committed() { return committed; },
    };
  } catch (error) { await stop(); throw error; }
}

export async function executeUpdate(transaction, options = {}) {
  if (!isAbsolute(transaction?.projectRoot || '') || !isAbsolute(transaction?.dataDir || '') || !uuid.test(transaction?.operationId || '')
    || resolve(transaction?.plan?.stageRoot || '') !== join(resolve(transaction.projectRoot), 'runtimes', 'app-updates', transaction.operationId, 'stage'))
    throw fail('update_transaction_invalid', 'The update transaction did not match its private workspace.');
  const lockPath = await checkedUpdatePath(transaction.projectRoot, 'runtimes/app-updates/' + transaction.operationId + '/runner.lock', { missing: true });
  let handle;
  try { handle = await open(lockPath, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw fail('update_runner_pending', 'This update already has a runner or an interrupted recovery record. Recover its original operation before retrying.');
    throw error;
  }
  const token = randomUUID();
  try {
    await handle.writeFile(JSON.stringify({ operationId: transaction.operationId, pid: process.pid, token })); await handle.sync();
    return await executeTransaction(transaction, options);
  } finally {
    await handle.close();
    // An abrupt process loss leaves the marker for explicit recovery. Never
    // reclaim a different runner's record using only PID liveness.
    try { if (JSON.parse(await readFile(lockPath, 'utf8')).token === token) await unlink(lockPath); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

// The saved copies hold every database and can take gigabytes. Records and logs of the operation stay.
export async function removeCopies(operationDir) {
  for (const name of ['backup', 'stage', 'failed-node_modules', 'source.zip', 'probe-data']) {
    try { await rm(join(operationDir, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    catch { /* A file still in use is removed after the next update. */ }
  }
}

async function removeAllCopies(updatesDir) {
  for (const entry of await readdir(updatesDir, { withFileTypes: true }))
    if (entry.isDirectory() && uuid.test(entry.name)) await removeCopies(join(updatesDir, entry.name));
}

async function executeTransaction(transaction, { run = command, revalidate = revalidateInstall, inspect = inspectInstall,
  launch = launchUpdateVersion, onPhase = async () => {} } = {}) {
  const { projectRoot, dataDir, plan, operationId } = transaction;
  if (!uuid.test(operationId || '') || resolve(plan?.stageRoot || '') !== join(resolve(projectRoot), 'runtimes', 'app-updates', operationId, 'stage'))
    throw fail('update_transaction_invalid', 'The update transaction did not match its private workspace.');
  const operationDir = dirname(plan.stageRoot), backup = join(operationDir, 'backup'), sourceBackup = join(backup, 'source');
  const resultPath = join(operationDir, 'result.json');
  let result = { operationId, version: transaction.version, status: 'applying', phase: 'validating' };
  const persist = async () => { await json(resultPath, result); await json(join(projectRoot, 'runtimes', 'app-updates', 'active.json'), { operationId, status: result.status, phase: result.phase }); };
  const phase = async value => { result = { ...result, phase: value }; await persist(); await onPhase(value); };
  let depsSaved = false, sourceTouched = false, replacement, commitSent = false, metadataRecords;
  try {
    // The old application is already closed here, so from the first check on a failure has to open it again.
    await revalidate({ appRoot: projectRoot, plan });
    await mkdir(sourceBackup, { recursive: true });
    await assertUpdateSpace({ projectRoot, dataDir, oldFiles: plan.oldFiles });
    for (const record of plan.oldFiles) {
      const source = await fileRecord(projectRoot, record), target = await checkedUpdatePath(sourceBackup, record.path, { missing: true });
      await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
    }
    metadataRecords = await captureMetadata(dataDir, join(backup, 'metadata'));
    const journal = { operationId, stage: 'backed-up', oldFiles: plan.oldFiles, metadataRecords, oldHead: plan.install.head || null };
    await json(join(operationDir, 'rollback.json'), journal);
    await phase('replacing');
    await revalidate({ appRoot: projectRoot, plan });
    const newSet = new Set(plan.files.map(entry => entry.path));
    if (plan.install.kind === 'git-source') {
      await run(plan.install.gitExecutable || 'git', ['-c', 'core.hooksPath=' + join(operationDir, 'empty-hooks'), '-C', projectRoot, 'merge', '--ff-only', '--no-edit', transaction.release.commitSha], { cwd: projectRoot });
      sourceTouched = true;
    } else {
      sourceTouched = true;
      for (const entry of plan.files) {
        const source = await fileRecord(plan.stageRoot, entry), target = await checkedUpdatePath(projectRoot, entry.path, { missing: true });
        await mkdir(dirname(target), { recursive: true });
        const temporary = target + '.update-' + operationId;
        await copyFile(source, temporary); await rename(temporary, target);
      }
      for (const entry of plan.oldFiles) if (!newSet.has(entry.path)) await unlink(await checkedUpdatePath(projectRoot, entry.path));
    }
    await inspect({ appRoot: projectRoot, version: transaction.version });
    await phase('dependencies');
    const dependencies = join(projectRoot, 'node_modules');
    try {
      const info = await lstat(dependencies);
      if (!info.isDirectory() || info.isSymbolicLink()) throw fail('update_linked_dependencies', 'The dependency folder must be an ordinary application-owned directory.');
      await rename(dependencies, join(backup, 'node_modules')); depsSaved = true;
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await rename(join(plan.stageRoot, 'node_modules'), dependencies);
    await json(join(operationDir, 'rollback.json'), { ...journal, stage: 'replaced', depsSaved });
    await phase('starting');
    replacement = await launch(transaction);
    // Persist the commit boundary before releasing the mutation quarantine.
    // Past this point uncertainty must not trigger a data rollback.
    commitSent = true;
    await json(join(operationDir, 'rollback.json'), { ...journal, stage: 'commit-sent', depsSaved });
    await replacement.commit();
    await phase('restoring');
    const restored = await replacement.restored();
    result = { ...result, status: 'succeeded', phase: 'complete', restored, completedAt: new Date().toISOString() };
    await persist(); replacement.detach(); await removeAllCopies(dirname(operationDir)).catch(() => {}); return result;
  } catch (error) {
    if (commitSent) {
      result = { ...result, status: 'failed', phase: 'confirmation-required', error: { code: 'update_confirmation_unavailable', message: 'The new version may be running. Refresh its status; do not start another update or roll back live data.' } };
      await persist(); replacement?.detach(); return result;
    }
    await replacement?.stop();
    // Nothing was replaced: the copies are of no use, and a full disk needs their space to write the result.
    if (!sourceTouched) await removeCopies(operationDir);
    await phase('rolling-back');
    await putBack(transaction, { sourceTouched, depsSaved, metadataRecords }, { run });
    result = { ...result, status: 'rolled-back', phase: 'restoring-previous-version', error: { code: 'update_rolled_back', message: sourceTouched
      ? 'The update did not pass its checks. The previous application files, dependencies and backed-up metadata were restored.'
      : 'The update stopped before any file was replaced. The previous version was opened again.' } };
    await persist();
    // The previous compatible launcher also understands this private protocol.
    let restored = { recoveryPending: true };
    try {
      const previous = await launch({ ...transaction, version: transaction.oldVersion });
      await previous.commit(); restored = await previous.restored(); previous.detach();
      await removeCopies(operationDir);
    } catch { /* The files are back in place. Completing the record lets the application be opened by hand. */ }
    result = { ...result, phase: 'complete', restored, completedAt: new Date().toISOString(), failureCode: /^update_[a-z_]+$/.test(error.code || '') ? error.code : 'update_apply_failed' };
    await persist(); return result;
  }
}

// Puts the version before the update back: its files, its dependencies and the backed-up metadata. After a power cut a
// file may hold neither version; then (keepOdd) it is set aside in the operation folder instead of stopping everything.
async function putBack(transaction, { sourceTouched, depsSaved, metadataRecords }, { run = command, keepOdd = false } = {}) {
  const { projectRoot, dataDir, plan, operationId } = transaction, operationDir = dirname(plan.stageRoot), backup = join(operationDir, 'backup');
  if (sourceTouched) {
    if (plan.install.kind === 'git-source') {
      // Only this exact transition may be reversed. A concurrent Git change is
      // never reset, and unknown/untracked files are never cleaned.
      const current = (await run(plan.install.gitExecutable || 'git', ['-C', projectRoot, 'rev-parse', 'HEAD'], { cwd: projectRoot })).stdout.trim();
      if (![plan.install.head, transaction.release.commitSha].includes(current)) throw fail('update_concurrent_change', 'A concurrent Git change requires manual recovery. Automatic rollback did not overwrite it.');
      const dirty = (await run(plan.install.gitExecutable || 'git', ['-C', projectRoot, 'status', '--porcelain', '--untracked-files=no'], { cwd: projectRoot })).stdout.trim();
      if (dirty) throw fail('update_concurrent_change', 'Application files changed during the update. Automatic rollback did not overwrite them.');
      await run(plan.install.gitExecutable || 'git', ['-c', 'core.hooksPath=' + join(operationDir, 'empty-hooks'), '-C', projectRoot, 'reset', '--hard', plan.install.head], { cwd: projectRoot });
    } else {
      const oldByPath = new Map(plan.oldFiles.map(entry => [entry.path, entry])), newByPath = new Map(plan.files.map(entry => [entry.path, entry]));
      // Refuse rollback if a developer/other owner edited any touched file.
      // Partial replacement permits the original, new, or removed bytes only.
      for (const local of new Set([...oldByPath.keys(), ...newByPath.keys()])) {
        try {
          const target = await checkedUpdatePath(projectRoot, local), hash = digest(await readFile(target));
          if ([oldByPath.get(local)?.sha256, newByPath.get(local)?.sha256].includes(hash)) continue;
          if (!keepOdd) throw fail('update_concurrent_change', 'Application files changed during the update. Automatic rollback did not overwrite them.');
          const aside = await checkedUpdatePath(join(operationDir), 'set-aside/' + local, { missing: true });
          await mkdir(dirname(aside), { recursive: true }); await copyFile(target, aside);
        } catch (missing) { if (missing.code !== 'ENOENT') throw missing; }
      }
      for (const entry of plan.files) {
        const target = await checkedUpdatePath(projectRoot, entry.path, { missing: true });
        for (const path of [target + '.update-' + operationId, ...(oldByPath.has(entry.path) ? [] : [target])])
          try { await unlink(path); } catch (missing) { if (missing.code !== 'ENOENT') throw missing; }
      }
      for (const entry of plan.oldFiles) {
        const source = await fileRecord(join(backup, 'source'), entry), target = await checkedUpdatePath(projectRoot, entry.path, { missing: true });
        await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
      }
    }
  }
  if (depsSaved) {
    const dependencies = join(projectRoot, 'node_modules'), failed = join(operationDir, 'failed-node_modules');
    if (keepOdd) await rm(failed, { recursive: true, force: true });
    try { await rename(dependencies, failed); } catch (missing) { if (missing.code !== 'ENOENT') throw missing; }
    await rename(join(backup, 'node_modules'), dependencies);
  }
  if (sourceTouched) await restoreMetadata(dataDir, join(backup, 'metadata'), metadataRecords);
}

/** The PC or the updater went off midway: the start script asks this before it opens the app. Nothing replaced yet, or
 * replaced and not yet accepted: the version before is put back. Accepted already: the new version stays. The caller has
 * made sure that no updater runs any more, and opens the app itself. */
export async function recoverUpdate(transaction, { run } = {}) {
  const operationDir = dirname(transaction.plan.stageRoot), { operationId, projectRoot } = transaction;
  const exists = path => lstat(path).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
  let journal = null;
  try { journal = JSON.parse(await readFile(join(operationDir, 'rollback.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (journal && journal.operationId !== operationId) throw fail('update_transaction_invalid', 'The update transaction was invalid.');
  const accepted = journal?.stage === 'commit-sent';
  if (journal && !accepted) await putBack(transaction, { sourceTouched: true, depsSaved: await exists(join(operationDir, 'backup', 'node_modules')), metadataRecords: journal.metadataRecords }, { run, keepOdd: true });
  // Nothing was replaced: a full disk needs the space of the copies to write the result.
  else if (!journal) await removeCopies(operationDir);
  const result = { operationId, version: transaction.version, phase: 'complete', completedAt: new Date().toISOString(), ...(accepted ? { status: 'succeeded' }
    : { status: 'rolled-back', failureCode: 'update_interrupted', error: { code: 'update_interrupted', message: 'The update was interrupted midway, so the previous version was put back. You can update again.' } }) };
  await json(join(operationDir, 'result.json'), result);
  await json(join(projectRoot, 'runtimes', 'app-updates', 'active.json'), { operationId, status: result.status, phase: result.phase });
  await rm(join(operationDir, 'runner.lock'), { force: true });
  await removeCopies(operationDir);
  return result;
}

async function main() {
  const index = process.argv.indexOf('--transaction');
  if (index < 0 || index + 2 !== process.argv.length && (process.argv[index + 2] !== '--recover' || index + 3 !== process.argv.length)) throw fail('update_transaction_invalid', 'Use a private managed update transaction.');
  const path = resolve(process.argv[index + 1]), transaction = JSON.parse(await readFile(path, 'utf8'));
  const expected = join(resolve(transaction.projectRoot), 'runtimes', 'app-updates', transaction.operationId, 'transaction.json');
  if (path !== expected || transaction.schema !== 1 || !uuid.test(transaction.operationId || '') || !Number.isInteger(transaction.parentPid)) throw fail('update_transaction_invalid', 'The update transaction was invalid.');
  if (process.argv.includes('--recover')) { await recoverUpdate(transaction); return; }
  const end = Date.now() + 60000;
  while (Date.now() < end) {
    let alive = true;
    try { process.kill(transaction.parentPid, 0); } catch (error) { if (error.code === 'ESRCH') alive = false; else throw error; }
    if (!alive) break;
    await delay(100);
  }
  try { process.kill(transaction.parentPid, 0); throw fail('update_parent_active', 'The application did not close, so the update did not start. No files were replaced.'); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
  await executeUpdate(transaction);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(async error => {
    // A duplicate launch must not replace the result owned by the original
    // runner, including an interrupted marker that still requires recovery.
    // A recovery that could not finish leaves the record as it was, so that the next start tries again.
    if (error.code === 'update_runner_pending' || process.argv.includes('--recover')) { if (error.code !== 'update_runner_pending') console.error(error.message); process.exitCode = 1; return; }
    const index = process.argv.indexOf('--transaction');
    if (index >= 0) {
      try {
        const value = JSON.parse(await readFile(process.argv[index + 1], 'utf8'));
        // The old application still running is no damage: a record that asks for recovery would keep it from opening next time.
        const [status, phase, message] = error.code === 'update_parent_active' ? ['rolled-back', 'complete', error.message]
          : ['failed', 'recovery-required', 'Automatic update recovery could not finish. Existing backups were preserved; do not overwrite the installation.'];
        await json(join(dirname(resolve(process.argv[index + 1])), 'result.json'), { operationId: value.operationId, version: value.version, status, phase, error: { code: /^update_[a-z_]+$/.test(error.code || '') ? error.code : 'update_failed', message } });
        await json(join(value.projectRoot, 'runtimes', 'app-updates', 'active.json'), { operationId: value.operationId, status, phase });
      } catch { /* Never reflect private paths or journal contents to logs. */ }
    }
    process.exitCode = 1;
  });
}
