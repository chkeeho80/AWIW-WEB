import * as z from 'zod/v4';

export const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
export const pageOffset = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0);
export const pageLimit = z.number().int().min(1).max(100).default(30);
export const workflowDocument = z.record(z.string(), z.unknown());
export const environmentFields = { environmentId: identifier };
export const environmentRoute = input => `/api/comfy/environments/${encodeURIComponent(input.environmentId)}`;
export const selectedFields = (input, keys) => Object.fromEntries(keys.filter(key => input[key] !== undefined).map(key => [key, input[key]]));
export const readonlyHints = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const IMAGE_CONTENT_GUIDANCE = ' If your host uses programmatic tool orchestration, forward returned native type:image blocks directly to its available image-output helper (for example, image(block)) before inspecting them. '
  + 'Printing only JSON or structured metadata is not pixel inspection. Forward the original blocks as-is; do not copy or reconstruct base64 or guess image contents from metadata. '
  + 'If no supported image-forwarding helper is available, report the image as not evaluated. Hosts that already provide native images directly need no extra helper. ';

// Callers select named operations; they cannot supply a route, method or scope.
export function createHttpTool(http, { name, title, description, inputSchema, request, project = value => value, annotations = readonlyHints, appEffect, prepareApproval }) {
  return {
    name: `awiw_${name}`, title, description, inputSchema, annotations: { ...annotations }, ...(appEffect ? { appEffect } : {}), ...(prepareApproval ? { prepareApproval } : {}),
    async execute(input, { signal, actor, operationExecution } = {}) {
      const parsed = inputSchema.parse(input);
      return project(await http.request(request(parsed), { signal, ...(actor ? { actor } : {}), ...(operationExecution ? { operationExecution } : {}) }), parsed);
    },
  };
}
