import { randomUUID } from 'node:crypto';
import { isAbsolute, resolve } from 'node:path';
import { comfyEnvironmentIdentity } from './comfy-environment-identity.mjs';
import { inspectNvidiaVfxInstall, installNvidiaVfx, NVIDIA_VFX_PROFILE } from './comfy-nvidia-vfx-install.mjs';
import { probeNodePackRuntime } from './comfy-node-pack-service.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const key = root => resolve(root).toLowerCase();
const delay = () => new Promise(resolveWait => setTimeout(resolveWait, 500));
export function createComfyNvidiaVfxService({ getEnvironment, getEnvironments, request, readRuntime, stopRuntime, startRuntime,
  isBusy, cacheDir, inspect = inspectNvidiaVfxInstall, install = installNvidiaVfx, probe = probeNodePackRuntime, onActivity = () => {} }) {
  const records = new Map(), locks = new Set(), pending = new Set(), controllers = new Set(); let closed = false;
  const peers = environment => getEnvironments().filter(item => item.root && key(item.root) === key(environment.root));
  const identity = environment => JSON.stringify(peers(environment).map(comfyEnvironmentIdentity).sort());
  const local = environment => {
    let url; try { url = new URL(environment.url); } catch { return false; }
    return process.platform === 'win32' && typeof environment.root === 'string' && isAbsolute(environment.root)
      && !/^[\\/]{2}/.test(environment.root) && environment.python && !environment.token
      && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      && url.pathname === '/' && !url.username && !url.password && !url.search && !url.hash;
  };
  const busy = id => { const environment = getEnvironment(id); return Boolean(environment.root && locks.has(key(environment.root))); };
  const dto = record => ({ supported: true, installed: Boolean(record?.installed), canPrepare: record?.status !== 'running',
    status: record?.status || 'idle', stage: record?.stage || 'idle', message: record?.message || '',
    ...(record?.error ? { error: record.error } : {}), ...(record?.id ? { id: record.id } : {}),
    downloadBytes: NVIDIA_VFX_PROFILE.wheel.bytes, licenseUrl: NVIDIA_VFX_PROFILE.licenseUrl,
    documentation: NVIDIA_VFX_PROFILE.documentation, requiresRestart: Boolean(record?.requiresRestart) });
  async function status(environment) {
    if (!local(environment)) return { ...dto(), supported: false, canPrepare: false,
      message: 'Automatic preparation requires a local Windows ComfyUI with its own venv. Use the official extension instructions for this environment.' };
    const record = records.get(environment.id); if (record?.status === 'running') return dto(record);
    try { const result = await inspect({ comfyRoot: environment.root, python: environment.python });
      return { ...dto(record), installed: result.installed, canPrepare: true }; }
    catch (error) { return { ...dto(record), canPrepare: false, message: error.message }; }
  }
  async function prepare(environment) {
    if (closed) throw fail(503, 'AWIW is shutting down.');
    if (!local(environment)) throw fail(400, 'Prepare NVIDIA VFX manually in this ComfyUI environment using the official instructions.');
    const previous = records.get(environment.id); if (previous?.status === 'running') return dto(previous);
    if (busy(environment.id) || peers(environment).some(item => isBusy(item.id))) throw fail(409, 'Finish other work in this ComfyUI installation before preparing RTX VSR.');
    const lock = key(environment.root), revision = identity(environment), binding = comfyEnvironmentIdentity(environment);
    locks.add(lock);
    const record = { id: randomUUID(), environmentId: environment.id, kind: 'management', name: 'Prepare NVIDIA RTX VSR',
      operation: 'nvidia-vfx-setup', status: 'running', stage: 'checking', submittedAt: new Date().toISOString(), startedAt: new Date().toISOString() };
    const controller = new AbortController(); controllers.add(controller); records.set(environment.id, record);
    const guard = () => {
      if (closed || controller.signal.aborted) throw fail(409, 'RTX VSR preparation was stopped.');
      if (comfyEnvironmentIdentity(getEnvironment(environment.id)) !== binding || identity(environment) !== revision)
        throw fail(409, 'The ComfyUI registration changed. No different installation will be modified.');
      if (peers(environment).some(item => isBusy(item.id))) throw fail(409, 'Another operation started in this ComfyUI installation.');
    };
    const work = (async () => {
      let original, stopped = false, restored = false;
      const restore = async () => {
        if (!stopped || restored || closed) return;
        guard(); record.stage = 'restarting';
        restored = true;
        await startRuntime({ environmentId: environment.id, presetId: original.presetId, view: 'summary' });
        for (let n = 0; n < 180; n++) {
          guard(); const snapshot = (await readRuntime({ environmentId: environment.id, view: 'summary' })).runtime;
          if (snapshot?.state === 'running') return;
          if (snapshot?.state === 'failed' || snapshot?.state === 'exited' || n === 179)
            throw fail(409, 'ComfyUI did not return to running after RTX VSR preparation. Restart the saved preset in Launcher.');
          await delay();
        }
      };
      try {
        guard();
        const installed = await inspect({ comfyRoot: environment.root, python: environment.python, signal: controller.signal });
        original = (await readRuntime({ environmentId: environment.id, view: 'summary' })).runtime;
        if (original && !['stopped', 'running', 'failed', 'exited'].includes(original.state)) throw fail(409, 'Wait for ComfyUI to finish starting or stopping.');
        if (original?.state === 'running' && (!original.owned || !original.id || !original.presetId)) throw fail(409, 'Stop the ComfyUI process that was started outside AWIW before preparing RTX VSR.');
        const beforeMutate = async () => {
          guard();
          for (const peer of peers(environment)) {
            const snapshot = (await readRuntime({ environmentId: peer.id, view: 'summary' })).runtime;
            if (snapshot?.state === 'running') {
              if (peer.id !== environment.id || stopped || !snapshot.owned || snapshot.id !== original?.id)
                throw fail(409, 'Another ComfyUI process is using this installation. Nothing else will be stopped.');
              const queue = await request(environment, 'queue'); guard();
              if (!Array.isArray(queue?.queue_running) || !Array.isArray(queue?.queue_pending) || queue.queue_running.length || queue.queue_pending.length)
                throw fail(409, 'ComfyUI has queued or running generation work. Finish it before preparing RTX VSR.');
              record.stage = 'stopping';
              await stopRuntime({ environmentId: environment.id, runId: original.id, view: 'summary' }); stopped = true;
              for (let n = 0; n < 120; n++) { guard(); const value = (await readRuntime({ environmentId: environment.id, view: 'summary' })).runtime;
                if (value?.state === 'stopped' || value?.state === 'exited') break;
                if (n === 119) throw fail(409, 'The owned ComfyUI process did not stop.'); await delay(); }
            } else if (snapshot && !['stopped', 'exited', 'failed'].includes(snapshot.state)) throw fail(409, 'A ComfyUI process is changing state.');
            // An unowned local server may not have an AWIW runtime receipt.
            if (await probe(peer) !== 'stopped') throw fail(409, 'A server is still using this ComfyUI port, or its stopped state is unknown. Nothing will be installed.');
          }
          guard();
        };
        if (installed.installed) await beforeMutate();
        else await install({ comfyRoot: environment.root, python: environment.python, cacheDir, signal: controller.signal, beforeMutate,
          onProgress: value => Object.assign(record, value) });
        record.installed = true; await restore();
        record.requiresRestart = !stopped;
        if (restored) {
          const schema = await request(environment, 'object_info/RTXVideoSuperResolution');
          if (!schema?.RTXVideoSuperResolution) throw fail(409, 'NVIDIA VFX installed, but its ComfyUI node did not load. Check the ComfyUI log.');
        }
        record.status = 'complete'; record.stage = 'complete';
      } catch (error) {
        record.error = error.message;
        try { await restore(); } catch (restoreError) { record.error += ' ' + restoreError.message; }
        record.status = 'failed'; record.stage = 'failed';
      } finally {
        record.finishedAt = new Date().toISOString(); locks.delete(lock); controllers.delete(controller);
        // The shell observes active jobs only. Publish the same job identity's
        // terminal receipt before it disappears from that projection, so its
        // previously recorded running task cannot survive as a phantom task.
        try { onActivity({ kind: 'comfy-job', data: { ...record, environmentName: environment.name } }); } catch { /* Observer only. */ }
        try { onActivity({ kind: record.status === 'complete' ? 'change' : 'error', data: { domain: 'comfy', action: 'rtx-vsr-setup',
          titleEn: 'NVIDIA RTX VSR preparation', titleKo: 'NVIDIA RTX VSR 준비', target: 'RTX VSR', environmentId: environment.id,
          route: '#composer/video', detail: { facts: [], errors: record.error ? [record.error] : [] } } }); } catch { /* Observer only. */ }
      }
    })();
    pending.add(work); work.finally(() => pending.delete(work)); return dto(record);
  }
  return { busy, activityJobs: () => [...records.values()].map(item => ({ ...item })),
    async handle({ method, path, body = {} }) {
      const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/upscale\/rtx-setup(\/prepare)?$/);
      if (!match) return null;
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) throw fail(400, 'RTX VSR preparation does not accept custom install commands or paths.');
      const environment = structuredClone(getEnvironment(decodeURIComponent(match[1])));
      if (method === 'GET' && !match[2]) return { data: await status(environment) };
      if (method === 'POST' && match[2]) return { status: 202, data: await prepare(environment) };
      throw fail(405, 'Use GET for RTX VSR status or POST prepare for optional installation.');
    },
    close() { closed = true; for (const controller of controllers) controller.abort(); return Promise.allSettled([...pending]); },
  };
}
