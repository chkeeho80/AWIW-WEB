import { comfyEnvironmentIdentity } from './comfy-environment-identity.mjs';
import { terminalRecordPage } from './comfy-terminal-mcp-projections.mjs';
import {
  diagnosticHelpers, diagnosticInput, diagnosticIdentifier, diagnosticRequestId,
  diagnosticMetadata, diagnosticLog, diagnosticJobRevision, diagnosticDigest, diagnosticError,
} from './comfy-diagnostic-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export function createComfyDiagnosticOperations({ jobs, getEnv, environmentOperation, run, cancel }) {
  const retained = environment => jobs.slice(-100).filter(job => job.kind === 'diagnostic' && job.environmentId === environment.id);
  function selected(environment, id) {
    const job = retained(environment).find(item => item.id === id);
    if (!job) throw fail(404, 'Diagnostic record not retained.');
    return job;
  }
  function verify(expected, current) {
    if (expected !== undefined && expected !== current) throw fail(409, 'Diagnostic records changed.');
  }
  function call(fields, operation) {
    return (environmentId, value = {}) => {
      try {
        if (!diagnosticIdentifier(environmentId)) throw fail(400, 'Choose a valid environment.');
        const input = diagnosticInput(value, fields);
        if (fields.includes('jobId') && !diagnosticIdentifier(input.jobId)) throw fail(400, 'Choose a valid diagnostic.');
        return environmentOperation(operation)(environmentId, input).catch(error => { throw diagnosticError(error); });
      } catch (error) {
        return Promise.reject(diagnosticError(error));
      }
    };
  }

  return Object.freeze({
    list: call(['offset', 'limit', 'revision'], (environment, input) => {
      const { offset, limit } = terminalRecordPage(input, { maximumOffset: 100 });
      const rows = retained(environment);
      const revision = diagnosticDigest('diagnostics', comfyEnvironmentIdentity(environment), rows.map(job => diagnosticJobRevision(job, environment)));
      verify(input.revision, revision);
      if (offset > rows.length) throw fail(400, 'Diagnostic offset exceeds retained records.');
      return {
        environmentId: environment.id, revision, offset, limit, total: rows.length,
        hasMore: offset + limit < rows.length, retainedLimit: 100,
        jobs: rows.slice(offset, offset + limit).map(job => diagnosticMetadata(job, environment)),
      };
    }),
    get: call(['jobId'], (environment, input) => diagnosticMetadata(selected(environment, input.jobId), environment)),
    readLog: call(['jobId', 'offset', 'limit', 'revision'], (environment, input) => {
      const page = terminalRecordPage(input, { maximumOffset: 60_000, maximumLimit: 16_000, defaultLimit: 8_000 });
      const job = selected(environment, input.jobId);
      verify(input.revision, diagnosticJobRevision(job, environment));
      return diagnosticLog(job, environment, page);
    }),
    run: call(['helper', 'requestId'], async (environment, input) => {
      if (!diagnosticHelpers.includes(input.helper) || !diagnosticRequestId(input.requestId)) {
        throw fail(400, 'Choose a fixed diagnostic and caller UUID.');
      }
      const result = await run(environment, input, { mcp: true });
      return { ...diagnosticMetadata(result.job, getEnv(environment.id)), reused: result.reused };
    }),
    cancel: call(['jobId'], async (environment, input) => {
      const job = selected(environment, input.jobId);
      if (job.diagnosticRequest?.requestId !== job.id || !diagnosticRequestId(job.id)
        || !diagnosticHelpers.includes(job.diagnosticRequest.helper) || job.diagnosticRequest.helper !== job.name) {
        throw fail(409, 'Only MCP fixed diagnostics use this cancel scope.');
      }
      await cancel(environment, { jobId: job.id });
      return { ...diagnosticMetadata(job, getEnv(environment.id)), requested: true };
    }),
  });
}
