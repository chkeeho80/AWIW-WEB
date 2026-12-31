import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.mjs';
import { setAsideDamaged } from '../backend/damaged-files.mjs';
import { followMovedAppFolder } from '../backend/moved-app-folder.mjs';
import { createRemoteRelayClient } from '../backend/remote-relay.mjs';
import { setRemoteRelay } from '../backend/tailscale-funnel.mjs';
import { captureOwnedRuntimeRestarts, compactRuntimeRestarts, createManagedActionRequest, restoreOwnedRuntimeRestarts, validUpdateOperation } from '../backend/app-supervisor.mjs';

const instanceId = process.env.AWIW_APP_INSTANCE_ID;
const supervisorId = process.env.AWIW_APP_SUPERVISOR_ID;
const port = Number(process.env.PORT || 4173);
const updateOperationId = process.env.AWIW_UPDATE_OPERATION || null;
if (!process.send || !instanceId || !supervisorId) throw new Error('Start this worker through scripts/run-awiw.mjs.');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
if (updateOperationId !== null && !validUpdateOperation(updateOperationId)) throw new Error('Use a valid update operation reference.');

const send = message => new Promise(resolve => {
  if (!process.connected) { resolve(false); return; }
  try { process.send({ ...message, instanceId }, error => resolve(!error)); } catch { resolve(false); }
});
// The launcher owns the Tailscale Funnel process so a restart keeps the
// public address and holds requests until this worker's replacement is up.
// A launcher started before this feature does not answer relay requests.
const remoteRelay = process.env.AWIW_REMOTE_RELAY === '1' ? createRemoteRelayClient() : null;
setRemoteRelay(remoteRelay);
let app, action, closing, startup, resolveBootstrap, actionOperationId;
let updateMaintenance = updateOperationId !== null, resolveUpdateCommit;
const updateCommit = new Promise(resolve => { resolveUpdateCommit = resolve; });
if (!updateMaintenance) resolveUpdateCommit(true);
const bootstrap = new Promise(resolve => { resolveBootstrap = resolve; });
async function shutdown(nextAction = 'stop', operationId) {
  if (nextAction === 'stop' || !action) action = nextAction;
  if (action === 'update') actionOperationId = operationId;
  if (closing) return closing;
  resolveBootstrap([]);
  // A failed new version may be stopped before the runner commits it. Do not
  // await startup forever while startup itself waits for that private commit.
  resolveUpdateCommit(false);
  closing = (async () => {
    let exitCode = 0;
    try {
      await startup?.catch(() => {});
      let restore = [], captureError;
      if (action === 'restart' || action === 'update') {
        try { restore = await captureOwnedRuntimeRestarts(app.comfy); }
        catch (error) { captureError = error; }
      }
      if (action === 'restart') remoteRelay?.retainForRestart();
      await app?.close();
      // A failed snapshot cannot be acknowledged as a successful restart:
      // still close stores safely, then let the supervisor cancel replacement.
      if (captureError) throw captureError;
      await send({ type: 'awiw:closed', action, restore: ['restart', 'update'].includes(action) ? restore : [],
        ...(action === 'update' ? { operationId: actionOperationId } : {}) });
    } catch (error) {
      exitCode = 1;
      console.error('AWIW WEB server action failed:', error);
    }
    if (process.connected) process.disconnect();
    process.exit(exitCode);
  })();
  return closing;
}
process.on('message', message => {
  if (message?.type === 'awiw:bootstrap' && message.instanceId === instanceId) {
    resolveBootstrap(compactRuntimeRestarts(message.restore));
  } else if (message?.type === 'awiw:shutdown' && message.instanceId === instanceId && ['restart', 'stop', 'update'].includes(message.action)) {
    if (message.action !== 'update' || validUpdateOperation(message.operationId)) void shutdown(message.action, message.operationId);
  } else if (message?.type === 'awiw:update-commit' && message.instanceId === instanceId && message.operationId === updateOperationId && updateMaintenance) {
    updateMaintenance = false;
    void send({ type: 'awiw:update-committed', operationId: updateOperationId });
    resolveUpdateCommit(true);
  }
});
process.on('disconnect', () => { void shutdown('stop'); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { void shutdown('stop'); });

startup = (async () => {
  const restore = await bootstrap;
  if (action) return;
  const appRoot = fileURLToPath(new URL('..', import.meta.url)), dataDir = process.env.AWIW_DATA_DIR || join(appRoot, '.awiw-data');
  const setAside = updateOperationId ? [] : await setAsideDamaged(dataDir, { all: process.env.AWIW_SET_ASIDE_DAMAGED === '1' });
  if (!updateOperationId) await followMovedAppFolder({ appRoot, dataDir }).catch(error => console.error('AWIW could not follow its moved folder:', error.message));
  app = await createApp({ setAside, appRuntime: {
    managed: true, instanceId, supervisorId, startedAt: new Date().toISOString(),
    requestAction: createManagedActionRequest(send),
    getUpdateMaintenance: () => updateMaintenance,
  } });
  await new Promise((resolve, reject) => {
    const failed = error => { app.server.removeListener('listening', listening); reject(error); };
    const listening = () => { app.server.removeListener('error', failed); resolve(); };
    app.server.once('error', failed);
    app.server.once('listening', listening);
    app.server.listen(port, '127.0.0.1');
  });
  console.log('AWIW WEB: http://127.0.0.1:' + port);
  if (!await send({ type: 'awiw:ready', port })) throw new Error('The server readiness message could not be delivered.');
  // During update verification serve read-only status, but do not launch any
  // providers or restore engines before the frozen updater accepts this build.
  if (!await updateCommit || action) return;
  // Only real launcher startup restores an explicitly saved external connection.
  // Constructors remain offline-safe and the main loopback address is now bound.
  if (!action) {
    try { await app.aiConnections?.restore?.(); }
    catch { console.error('Saved ChatGPT connection could not be restored. Check AI connections in Settings.'); }
  }
  if (!action) await app.remoteAiConnections?.restore?.();
  let ownedComfyFailed = 0, builtinPrepared = false;
  await restoreOwnedRuntimeRestarts(app.comfy, restore, detail => { ownedComfyFailed++; console.error('AWIW WEB could not restore ComfyUI:', detail.environmentId, detail.message); });
  // Constructor callers remain offline-safe. Only the real launcher startup
  // requests the first built-in environment, after readiness and owned restart
  // restoration. A preparation failure is visible without closing the app.
  if (!action && process.env.AWIW_PREPARE_BUILTIN !== '0') {
    try {
      await app.comfy.prepareDefault();
      builtinPrepared = true;
      if (!action) await app.executionEnvironments.refresh();
    } catch (error) { console.error('Built-in runtime preparation: ' + error.message); }
  }
  // Every ComfyUI set to start with AWIW (the built-in one unless switched off in the launcher) is started here and nowhere
  // else, after the restart above: what came back already is left as it is. AWIW_COMFY_AUTOSTART=0 leaves them off.
  if (!action && process.env.AWIW_COMFY_AUTOSTART !== '0') await app.comfy.startWithApp();
  // An enlarging or a remix that was being made when AWIW closed goes on once the engine is there.
  if (!action) app.resumeMaking();
  if (updateOperationId && !action) await send({ type: 'awiw:update-restored', operationId: updateOperationId,
    restoration: { ownedComfyAttempted: restore.length, ownedComfyFailed, builtinPrepared } });
})();
startup.catch(async error => {
  console.error('AWIW WEB could not start:', error);
  await send({ type: 'awiw:startup-error', message: error.message });
  try { await app?.close(); } catch (cleanupError) { console.error('AWIW WEB cleanup failed:', cleanupError); }
  if (process.connected) process.disconnect();
  process.exit(1);
});
