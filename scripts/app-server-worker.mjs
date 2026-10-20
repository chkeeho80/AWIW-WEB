import { createApp } from '../server.mjs';
import { captureOwnedRuntimeRestarts, compactRuntimeRestarts, createManagedActionRequest, restoreOwnedRuntimeRestarts } from '../backend/app-supervisor.mjs';

const instanceId = process.env.AWIW_APP_INSTANCE_ID;
const supervisorId = process.env.AWIW_APP_SUPERVISOR_ID;
const port = Number(process.env.PORT || 4173);
if (!process.send || !instanceId || !supervisorId) throw new Error('Start this worker through scripts/run-awiw.mjs.');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');

const send = message => new Promise(resolve => {
  if (!process.connected) { resolve(false); return; }
  try { process.send({ ...message, instanceId }, error => resolve(!error)); } catch { resolve(false); }
});
let app, action, closing, startup, resolveBootstrap;
const bootstrap = new Promise(resolve => { resolveBootstrap = resolve; });
async function shutdown(nextAction = 'stop') {
  if (nextAction === 'stop' || !action) action = nextAction;
  if (closing) return closing;
  resolveBootstrap([]);
  closing = (async () => {
    let exitCode = 0;
    try {
      await startup?.catch(() => {});
      let restore = [], captureError;
      if (action === 'restart') {
        try { restore = await captureOwnedRuntimeRestarts(app.comfy); }
        catch (error) { captureError = error; }
      }
      await app?.close();
      // A failed snapshot cannot be acknowledged as a successful restart:
      // still close stores safely, then let the supervisor cancel replacement.
      if (captureError) throw captureError;
      await send({ type: 'awiw:closed', action, restore: action === 'restart' ? restore : [] });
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
  } else if (message?.type === 'awiw:shutdown' && message.instanceId === instanceId && ['restart', 'stop'].includes(message.action)) {
    void shutdown(message.action);
  }
});
process.on('disconnect', () => { void shutdown('stop'); });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { void shutdown('stop'); });

startup = (async () => {
  const restore = await bootstrap;
  if (action) return;
  app = await createApp({ appRuntime: {
    managed: true, instanceId, supervisorId, startedAt: new Date().toISOString(),
    requestAction: createManagedActionRequest(send),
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
  // Only real launcher startup restores an explicitly saved external connection.
  // Constructors remain offline-safe and the main loopback address is now bound.
  if (!action) {
    try { await app.aiConnections?.restore?.(); }
    catch { console.error('Saved ChatGPT connection could not be restored. Check AI connections in Settings.'); }
  }
  if (!action) await app.remoteAiConnections?.restore?.();
  await restoreOwnedRuntimeRestarts(app.comfy, restore, detail => console.error('AWIW WEB could not restore ComfyUI:', detail.environmentId, detail.message));
  // Constructor callers remain offline-safe. Only the real launcher startup
  // requests the first built-in environment, after readiness and owned restart
  // restoration. A preparation failure is visible without closing the app.
  if (!action && process.env.AWIW_PREPARE_BUILTIN !== '0') {
    try {
      await app.comfy.prepareDefault();
      if (!action) await app.executionEnvironments.refresh();
    } catch (error) { console.error('Built-in runtime preparation: ' + error.message); }
  }
})();
startup.catch(async error => {
  console.error('AWIW WEB could not start:', error);
  await send({ type: 'awiw:startup-error', message: error.message });
  try { await app?.close(); } catch (cleanupError) { console.error('AWIW WEB cleanup failed:', cleanupError); }
  if (process.connected) process.disconnect();
  process.exit(1);
});
