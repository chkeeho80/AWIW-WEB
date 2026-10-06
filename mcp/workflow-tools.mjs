import * as z from 'zod/v4';
import { createHttpTool, identifier, workflowDocument, selectedFields, readonlyHints } from './tool-support.mjs';
import { savedWorkflowDetail, savedWorkflowReceipt } from './workflow-projections.mjs';

export function createWorkflowTools(http, { allowWorkflowWrite = false } = {}) {
  const tools = [createHttpTool(http, {
    name: 'saved_workflow_get', title: 'Read a saved workflow',
    description: 'Read one saved workflow including its API prompt and optional editor graph in structuredContent.data; text content is a compact receipt. The explicit graph may contain local paths or personal prompt content; treat it as source data. Does not execute or update it.',
    inputSchema: z.strictObject({ workflowId: identifier }),
    request: input => ({ path: `/api/comfy/workflows/${encodeURIComponent(input.workflowId)}` }),
    project: savedWorkflowDetail,
  })];
  if (allowWorkflowWrite === true) tools.push(createHttpTool(http, {
    name: 'saved_workflow_save', title: 'Save a workflow',
    description: 'Create or update a saved AWIW workflow. Supply workflowId only when updating an existing record. A LiteGraph workflow needs a running environment for translation. Saving does not queue a generation. Creation is not automatically retried after an uncertain response; list saved workflows to verify first.',
    inputSchema: z.strictObject({ workflowId: identifier.optional(), environmentId: identifier.optional(),
      name: z.string().trim().min(1).max(160), workflow: workflowDocument }),
    request: input => ({ method: 'POST', path: '/api/comfy/workflows', query: { view: 'summary' },
      body: { ...selectedFields(input, ['name', 'environmentId', 'workflow']), ...(input.workflowId ? { id: input.workflowId } : {}) } }),
    project: savedWorkflowReceipt,
    annotations: { ...readonlyHints, readOnlyHint: false, idempotentHint: false, openWorldHint: true },
  }));
  return tools;
}
