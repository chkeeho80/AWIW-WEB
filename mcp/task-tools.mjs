import * as z from 'zod/v4';
import { createHttpTool } from './tool-support.mjs';

export const activityIdentifier = z.string().regex(/^[a-f0-9]{32}$/);
const taskRoute = input => `/api/activity/${input.activityId}`;
const localMutation = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

// Task owners return different payloads. A dispatch receipt deliberately avoids
// exposing their paths/configuration or claiming the work has already finished.
function controlReceipt(value, input) {
  return { activityId: input.activityId, action: input.action, dispatched: true,
    ...(typeof value?.requested === 'boolean' ? { requested: value.requested } : {}) };
}

function dismissalReceipt(value, input) {
  return { activityId: input.activityId,
    ...(['complete', 'canceled', 'failed', 'partial', 'interrupted'].includes(value?.status) ? { status: value.status } : {}),
    ...(typeof value?.dismissedAt === 'string' ? { dismissedAt: value.dismissedAt.slice(0, 40) } : {}), historyRetained: true };
}

export function createTaskTools(http, { allowTaskControl = false } = {}) {
  if (allowTaskControl !== true) return [];
  return [
    createHttpTool(http, {
      name: 'task_control', title: 'Control a current task',
      description: 'Dispatch pause, resume, cancel or retry to one existing AWIW task. Read activity_get or activity_list first and choose an availableActions entry. The server checks the latest stored controls and a known task owner; unsupported or stale actions return 409. Retry/resume may restart work, downloads or network requests. A dispatch receipt does not mean completion; read Activity again for current status/actions. After a lost reply or timeout, read the task before repeating an action. Available only with the task-control scope, independent of workflow execution.',
      inputSchema: z.strictObject({ activityId: activityIdentifier, action: z.enum(['pause', 'resume', 'cancel', 'retry']) }),
      request: input => ({ method: 'POST', path: `${taskRoute(input)}/control`, query: { view: 'summary' }, body: { action: input.action } }),
      project: controlReceipt,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    }),
    createHttpTool(http, {
      name: 'task_dismiss', title: 'Hide a finished task',
      description: 'Hide one finished task from Tasks, including a failed/interrupted result. Active tasks return 409. Retains the Activity history and its stored log; does not delete files or cancel work. Available only with the task-control scope.',
      inputSchema: z.strictObject({ activityId: activityIdentifier }),
      request: input => ({ method: 'POST', path: `${taskRoute(input)}/dismiss`, query: { view: 'summary' }, body: {} }),
      project: dismissalReceipt, annotations: localMutation,
    }),
    createHttpTool(http, {
      name: 'tasks_dismiss_completed', title: 'Hide completed and canceled tasks',
      description: 'Hide all currently undismissed complete/canceled Tasks across domains. Failed, partial, interrupted and active tasks stay visible. Retains Activity history and logs; does not delete records or output files. Available only with the task-control scope.',
      inputSchema: z.strictObject({}),
      request: () => ({ method: 'POST', path: '/api/activity/dismiss-completed', query: { view: 'summary' }, body: {} }),
      project: value => ({ ...(Number.isSafeInteger(value?.dismissed) && value.dismissed >= 0 ? { dismissed: value.dismissed } : {}),
        historyRetained: true }), annotations: localMutation,
    }),
  ];
}
