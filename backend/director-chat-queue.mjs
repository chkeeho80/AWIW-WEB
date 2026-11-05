// Queue state belongs to explicit user messages in the existing conversation.
// These helpers contain no scheduler, provider, creative write or extra store.
export const DIRECTOR_CHAT_QUEUE_LIMIT = 8;
export const directorChatPendingStates = new Set(['accepted', 'queued', 'needs-review', 'paused']);
export const directorChatQueueState = message => message?.execution?.queue?.state || null;
export const directorChatPending = message => message?.role === 'user' && directorChatPendingStates.has(directorChatQueueState(message));
export const directorChatContextMessage = message => !message?.execution?.queue || ['reviewing', 'reviewed'].includes(directorChatQueueState(message));
export function directorChatVisibleTarget(binding) {
  if (!binding || typeof binding !== 'object') return null;
  return Object.fromEntries(['nodeId', 'bindingDigest', 'title', 'kind', 'projectId', 'projectRevision'].filter(key => binding[key] !== undefined).map(key => [key, binding[key]]));
}
export function directorChatQueueSummary(messages) {
  const rows = messages.filter(message => message.role === 'user' && message.execution?.queue);
  const included = new Set(rows.slice(-40).map(message => message.id));
  for (const message of rows) if (directorChatPending(message) || directorChatQueueState(message) === 'reviewing') included.add(message.id);
  return { items: rows.filter(message => included.has(message.id)).map(message => ({
    requestId: message.execution.requestId, messageId: message.id, state: directorChatQueueState(message),
    target: directorChatVisibleTarget(message.execution.queue.binding), originalTarget: directorChatVisibleTarget(message.execution.target),
    content: message.content, ...(message.execution.queue.reason ? { reason: message.execution.queue.reason } : {}),
    runId: message.execution.runId || null,
    ...(['complete-work', 'single-response'].includes(message.execution.continuationScope) ? { continuationScope: message.execution.continuationScope } : {}),
  })), pendingCount: rows.filter(directorChatPending).length, limit: DIRECTOR_CHAT_QUEUE_LIMIT };
}
