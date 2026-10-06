import * as z from 'zod/v4';
import { createHttpTool, identifier, environmentFields, environmentRoute, workflowDocument, pageOffset, pageLimit,
  selectedFields, readonlyHints } from './tool-support.mjs';
import { jobsPage, jobDetail, jobOutputs, submissionReceipt, cancellationReceipt } from './job-projections.mjs';

const jobFields = { ...environmentFields, promptId: identifier };
const jobsRoute = input => `${environmentRoute(input)}/workflow-jobs`;
const jobRoute = input => `${jobsRoute(input)}/${encodeURIComponent(input.promptId)}`;
const liveRead = { ...readonlyHints, openWorldHint: true };

export function createJobTools(http, { allowExecution = false } = {}) {
  const tools = [
    createHttpTool(http, {
      name: 'jobs_list', title: 'List AWIW-owned jobs',
      description: 'List bounded saved job summaries for the selected environment. Includes only jobs submitted by AWIW; does not expose native foreign queues or workflow bodies. Query or status filters do not submit a generation.',
      inputSchema: z.strictObject({ ...environmentFields, offset: pageOffset, limit: pageLimit,
        query: z.string().max(200).regex(/^[^\0\r\n]*$/).optional(),
        status: z.enum(['submitting', 'unknown', 'queued', 'running', 'complete', 'failed', 'canceled']).optional() }),
      request: input => ({ path: jobsRoute(input), query: selectedFields(input, ['query', 'status', 'offset', 'limit']) }),
      project: jobsPage,
    }),
    createHttpTool(http, {
      name: 'job_get', title: 'Read an AWIW-owned job',
      description: 'Read one AWIW-owned job and reconcile its saved state with the live Comfy history/queue when reachable. Observation indicates whether the status was refreshed or only stored. No generation, graph, filesystem path or raw exception text is returned.',
      inputSchema: z.strictObject(jobFields), request: input => ({ path: jobRoute(input) }), project: jobDetail, annotations: liveRead,
    }),
    createHttpTool(http, {
      name: 'job_outputs', title: 'Output references for an AWIW-owned job',
      description: 'List bounded output references for one AWIW-owned job. URLs are relative paths on the local AWIW server, not public links or MCP resources. Stored references do not guarantee files remain available after a Comfy restart. Does not fetch or encode media.',
      inputSchema: z.strictObject({ ...jobFields, offset: pageOffset, limit: pageLimit }),
      request: input => ({ path: `${jobRoute(input)}/outputs`, query: selectedFields(input, ['offset', 'limit']) }),
      project: jobOutputs, annotations: liveRead,
    }),
  ];
  if (allowExecution === true) tools.push(
    createHttpTool(http, {
      name: 'workflow_submit', title: 'Submit a workflow to Comfy',
      description: 'Queue one generation using exactly one savedWorkflowId or workflow. Supply a stable requestId and reuse it only to recover the same intended submission while its AWIW job record is retained; a changed graph or another generation needs a new requestId. Older IDs outside retained history cannot guarantee deduplication. An uncertain submission may return 409 instead of retrying native execution; inspect jobs_list first. Canceling the MCP wait does not undo an accepted generation. This tool is available only with the execution scope.',
      inputSchema: z.strictObject({ ...environmentFields, requestId: identifier,
        savedWorkflowId: identifier.optional(), workflow: workflowDocument.optional(), name: z.string().trim().min(1).max(160).optional() })
        .refine(input => (input.savedWorkflowId !== undefined) !== (input.workflow !== undefined),
          { message: 'Supply exactly one savedWorkflowId or workflow.' }),
      request: input => ({ method: 'POST', path: `${jobsRoute(input)}/submit`, body: selectedFields(input, ['requestId', 'savedWorkflowId', 'workflow', 'name']) }),
      project: submissionReceipt,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    }),
    createHttpTool(http, {
      name: 'job_cancel', title: 'Cancel an AWIW-owned job',
      description: 'Request cancellation of exactly one AWIW-owned job. Never interrupts another job or clears a global queue. Older Comfy versions can remove queued jobs but may reject cancellation of a running job with 409. Canceling the MCP wait does not undo an accepted cancellation. Available only with the execution scope.',
      inputSchema: z.strictObject(jobFields),
      request: input => ({ method: 'POST', path: `${jobRoute(input)}/cancel`, body: {} }), project: cancellationReceipt,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    }),
  );
  return tools;
}
