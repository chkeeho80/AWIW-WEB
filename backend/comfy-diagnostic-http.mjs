import { diagnosticInput, diagnosticIdentifier, diagnosticError } from './comfy-diagnostic-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

function queryInput(query, fields) {
  const entries = query instanceof URLSearchParams ? [...query] : Object.entries(diagnosticInput(query || {}, fields));
  const seen = new Set(), result = {};
  for (const [key, value] of entries) {
    if (!fields.includes(key) || seen.has(key)) throw fail(400, 'Use supported diagnostic query fields once.');
    seen.add(key);
    if (['offset', 'limit'].includes(key)) {
      if (typeof value === 'number' ? !Number.isInteger(value) : typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/.test(value)) {
        throw fail(400, 'Use integer diagnostic page fields.');
      }
      result[key] = Number(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function canceledRead(task, signal) {
  if (!signal) return task;
  if (signal.aborted) {
    task.catch(() => {});
    return Promise.reject(fail(499, 'Diagnostic read was canceled.'));
  }
  return new Promise((resolve, reject) => {
    const clean = () => signal.removeEventListener('abort', aborted);
    const aborted = () => {
      clean();
      reject(fail(499, 'Diagnostic read was canceled.'));
    };
    signal.addEventListener('abort', aborted, { once: true });
    task.then(value => { clean(); resolve(value); }, error => { clean(); reject(error); });
  });
}

export function createComfyDiagnosticHttpHandler({ operations }) {
  const pattern = /^\/api\/comfy\/environments\/([^/]+)\/management\/mcp\/diagnostics(?:\/([^/]+)(?:\/(log|cancel))?)?$/;
  const handle = async ({ method, path, query, body = {}, signal }) => {
    const match = pattern.exec(path);
    if (!match) return null;
    try {
      let id, jobId;
      try {
        id = decodeURIComponent(match[1]);
        jobId = match[2] === undefined ? undefined : decodeURIComponent(match[2]);
      } catch {
        throw fail(400, 'Choose valid diagnostic identifiers.');
      }
      if (!diagnosticIdentifier(id) || jobId !== undefined && !diagnosticIdentifier(jobId)) {
        throw fail(400, 'Choose valid diagnostic identifiers.');
      }
      let name, input, status = 200;
      if (method === 'GET' && jobId !== 'run' && match[3] !== 'cancel') {
        diagnosticInput(body, []);
        input = queryInput(query, !jobId || match[3] === 'log' ? ['offset', 'limit', 'revision'] : []);
        name = !jobId ? 'list' : match[3] === 'log' ? 'readLog' : 'get';
        if (jobId) input.jobId = jobId;
      } else if (method === 'POST' && jobId === 'run' && !match[3]) {
        queryInput(query, []);
        input = diagnosticInput(body, ['helper', 'requestId']);
        name = 'run';
        status = 202;
      } else if (method === 'POST' && jobId && match[3] === 'cancel') {
        queryInput(query, []);
        diagnosticInput(body, []);
        input = { jobId };
        name = 'cancel';
        status = 202;
      } else {
        throw fail(405, 'Use GET for diagnostic records or POST for fixed actions.');
      }
      const task = operations[name](id, input);
      return { status, data: await (method === 'GET' ? canceledRead(task, signal) : task) };
    } catch (error) {
      throw diagnosticError(error);
    }
  };
  handle.matches = path => pattern.test(path);
  return handle;
}
