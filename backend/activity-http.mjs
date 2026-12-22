import { fail } from './app-error.mjs';
import { activityControlRevision } from './activity-operations.mjs';
const queryData = query => query instanceof URLSearchParams ? Object.fromEntries(query) : query || {};

function mutationSummary(query) {
  const entries = query instanceof URLSearchParams ? [...query] : Object.entries(query || {});
  if (entries.length > 1 || entries.some(([key, value]) => key !== 'view' || value !== 'summary')) {
    throw fail(400, 'Task mutations accept only one view=summary query field.');
  }
  return entries.length === 1;
}

// HTTP envelopes and routes stay outside the shared Activity operations.
export function createActivityHttpHandler({ operations }) {
  return async function handle({ method, path = '', query, body = {}, signal }) {
    if (!path.startsWith('/api/activity')) return null;
    const read = method === 'GET' || method === 'HEAD', options = signal === undefined ? {} : { signal };
    if (path === '/api/activity' && read) return { data: await operations.listActivity(queryData(query), options) };
    if (path === '/api/activity/tasks' && read) return { data: await operations.listTasks(queryData(query), options) };
    if (path === '/api/activity/work' && read) return { data: await operations.listActiveWork(queryData(query), options) };
    if (path === '/api/activity/dismiss-completed' && method === 'POST') {
      const summary = mutationSummary(query), result = await operations.dismissCompletedTasks(body, options);
      return { data: summary ? { dismissed: result.dismissed, historyRetained: true } : result };
    }
    if (path === '/api/activity/dismiss-selected' && method === 'POST') {
      mutationSummary(query);
      return { data: await operations.dismissSelectedTasks(body, options) };
    }
    const match = /^\/api\/activity\/([a-f0-9]{32})(?:\/(dismiss|log|control))?$/.exec(path);
    if (match) {
      const activityId = match[1];
      if (read && !match[2]) {
        const item = await operations.getActivity({ activityId }, options);
        if (queryData(query).view !== 'records') return { data: item };
        // Records displays choices, never executes stored URLs or needs the raw log.
        const { facts, message, messageEn, messageKo, errors } = item.detail || {};
        return { data: { ...item, detail: { facts, message, messageEn, messageKo, errors },
          controls: item.controls.map(control => ({
            action: control.action, labelKo: control.labelKo, labelEn: control.labelEn,
            revision: activityControlRevision(item, control),
          })) } };
      }
      if (read && match[2] === 'log') return { data: await operations.readActivityLog({ ...queryData(query), activityId }, options) };
      if (method === 'POST' && match[2] === 'dismiss') {
        if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) throw fail(400, 'Task dismissal does not accept a request body.');
        const summary = mutationSummary(query), result = await operations.dismissTask({ activityId }, options);
        return { data: summary ? { activityId, status: result.status, dismissedAt: result.dismissedAt, historyRetained: true } : result };
      }
      if (method === 'POST' && match[2] === 'control') {
        if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'action' && key !== 'expectedControl')) throw fail(400, 'Choose a task action without a URL or request body.');
        const summary = mutationSummary(query), result = await operations.controlTask({ activityId, ...body }, options);
        // The owner may return a large job or source DTO. A summary acknowledges
        // dispatch without exposing its workflow, paths, configuration or logs.
        return { data: summary ? { activityId, action: body.action, dispatched: true,
          ...(typeof result?.requested === 'boolean' ? { requested: result.requested } : {}) } : result };
      }
    }
    throw fail(404, 'Activity endpoint not found.');
  };
}
