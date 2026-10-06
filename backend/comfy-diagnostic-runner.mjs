import { realpath, lstat, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { comfyEnvironmentIdentity } from './comfy-environment-identity.mjs';
import { localInstallationPath } from './comfy-environment-mcp-projections.mjs';
import { diagnosticHelpers, diagnosticRequestId } from './comfy-diagnostic-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const commands = Object.freeze({
  python: ['--version'],
  dependencies: ['-I', '-m', 'pip', 'check'],
  packages: ['-I', '-m', 'pip', 'list', '--format=json'],
  torch: ['-I', '-c', 'import json,torch; print(json.dumps({"version":torch.__version__,"cuda":torch.version.cuda,"available":torch.cuda.is_available(),"devices":torch.cuda.device_count()}))'],
});
const fileIdentity = info => [info.dev, info.ino, info.birthtimeNs, info.size, info.mtimeNs, info.ctimeNs].map(String);

async function executableProof(path) {
  const canonical = await realpath(path);
  const link = await lstat(path, { bigint: true });
  const info = await stat(canonical, { bigint: true });
  if (!info.isFile()) throw fail(409, 'The diagnostic executable changed.');
  return JSON.stringify([canonical, fileIdentity(link), fileIdentity(info)]);
}

async function rootProof(path) {
  const info = await stat(path, { bigint: true });
  if (!info.isDirectory()) throw fail(409, 'The diagnostic working folder changed.');
  return JSON.stringify([await realpath(path), String(info.dev), String(info.ino), String(info.birthtimeNs)]);
}

// UI and MCP share the fixed command owner and its existing management locks.
// Receipts live in the same last-100-job window; no second durable store exists.
export function createComfyDiagnosticRunner({
  jobs, locks, inspections, getEnv, isEnvironmentBusy, rootFor, pythonFor,
  persist, removeUnstartedJob, runCommand, trackTask, isClosing,
}) {
  const admissions = new Map();
  function sameIntent(job, environment, helper) {
    return job.kind === 'diagnostic' && job.diagnosticRequest?.requestId === job.id
      && job.diagnosticRequest.environmentIdentity === comfyEnvironmentIdentity(environment)
      && job.diagnosticRequest.helper === helper;
  }

  async function admit(environment, helper, { mcp, requestId }) {
    if (locks.has(environment.id) || inspections.has(environment.id) || isEnvironmentBusy(environment.id)) {
      throw fail(409, 'Another environment action is running.');
    }
    locks.add(environment.id);
    let job;
    try {
      if (mcp) {
        localInstallationPath(environment.root);
        if (environment.python) localInstallationPath(environment.python);
      }
      const root = await rootFor(environment);
      const python = await pythonFor(environment, root);
      const originalIdentity = comfyEnvironmentIdentity(environment);
      const rootIdentity = await rootProof(root);
      const pythonIdentity = await executableProof(python);

      function current() {
        let value;
        try { value = getEnv(environment.id); }
        catch { throw fail(409, 'The diagnostic environment changed.'); }
        if (!value || comfyEnvironmentIdentity(value) !== originalIdentity) {
          throw fail(409, 'The diagnostic environment changed.');
        }
        if (inspections.has(environment.id) || isEnvironmentBusy(environment.id)) {
          throw fail(409, 'Another environment action started.');
        }
        if (isClosing()) throw fail(503, 'Management is shutting down.');
        return value;
      }
      async function finalGuard() {
        const value = current();
        if (await rootFor(value) !== root || await pythonFor(value, root) !== python
          || await rootProof(root) !== rootIdentity || await executableProof(python) !== pythonIdentity) {
          throw fail(409, 'The diagnostic installation or executable changed.');
        }
        // Registration or competing work may change while filesystem checks await.
        current();
      }

      job = {
        id: mcp ? requestId : randomUUID(), environmentId: environment.id,
        kind: 'diagnostic', name: helper, status: 'queued', target: root, canCancel: true,
        startedAt: new Date().toISOString(), output: '',
        ...(mcp ? { diagnosticRequest: { requestId, environmentIdentity: originalIdentity, helper } } : {}),
      };
      jobs.push(job);
      await persist();
      await finalGuard();
      if (job.cancelRequested) {
        job.status = 'canceled';
        job.error = 'The action was canceled.';
        job.finishedAt = new Date().toISOString();
        await persist();
        locks.delete(environment.id);
        return { job, reused: false };
      }
      job.status = 'running';
      await persist();
      await finalGuard();

      // Guard cancellation here too: cancellation can be committed by an
      // observer of the running-state save before this callback starts.
      const task = Promise.resolve().then(() => {
        current();
        if (job.cancelRequested) throw fail(409, 'The action was canceled.');
        return runCommand(job, python, [...commands[helper]], root, { timeout: 120_000 });
      }).then(() => {
        job.status = job.cancelRequested ? 'canceled' : 'complete';
      }, error => {
        job.status = job.cancelRequested ? 'canceled' : 'failed';
        job.error = error.message;
      }).finally(async () => {
        locks.delete(environment.id);
        job.finishedAt = new Date().toISOString();
        await persist();
      });
      trackTask(task, environment.id);
      return { job, reused: false };
    } catch (error) {
      try { await removeUnstartedJob(job); }
      finally { locks.delete(environment.id); }
      throw error;
    }
  }

  return function run(environment, body, { mcp = false } = {}) {
    if (!diagnosticHelpers.includes(body.helper)) return Promise.reject(fail(400, 'Choose a supported fixed diagnostic.'));
    if (mcp && !diagnosticRequestId(body.requestId)) return Promise.reject(fail(400, 'Use a lowercase diagnostic request UUID.'));
    const intent = `${comfyEnvironmentIdentity(environment)}:${body.helper}`;
    if (mcp) {
      // An in-memory queued job is not a durable receipt until admission has
      // finished. Concurrent callers must join that same admission promise.
      const pending = admissions.get(body.requestId);
      if (pending) {
        return pending.intent === intent ? pending.task.then(result => ({ ...result, reused: true }))
          : Promise.reject(fail(409, 'This request ID belongs to another diagnostic intent.'));
      }
      const receipt = jobs.slice(-100).find(job => job.id === body.requestId);
      if (receipt) {
        return sameIntent(receipt, environment, body.helper) ? Promise.resolve({ job: receipt, reused: true })
          : Promise.reject(fail(409, 'This request ID belongs to another diagnostic intent.'));
      }
    }
    const task = admit(environment, body.helper, { mcp, requestId: body.requestId });
    if (mcp) {
      admissions.set(body.requestId, { intent, task });
      void task.finally(() => admissions.delete(body.requestId)).catch(() => {});
    }
    return task;
  };
}
