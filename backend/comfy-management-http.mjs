import { fail } from './app-error.mjs';
const queryValue = (query, key) => query?.get ? query.get(key) : query?.[key];

// Paths, methods and HTTP envelopes belong here. Management operations own
// admission, environment validation, review tokens, locks and persistence.
export function createComfyManagementHttpHandler({ operations, assertAvailable, assertEnvironment }) {
  return async function handle({ method, path, query, body = {} }) {
    if (/^\/api\/comfy\/environments\/[^/]+\/(?:management|jobs|review|apply|stop|diagnostic|registry|update-check|cancel-job|console|nodes|recovery-backups)(?:\/|$)/.test(path)) assertAvailable();
    const changes = path.match(/^\/api\/comfy\/environments\/([^/]+)\/nodes\/([^/]+)\/changes$/);
    if (changes) {
      if (method !== 'GET') { await assertEnvironment(changes[1]); throw fail(405, 'Use GET to read installed custom-node changes.'); }
      if ((query?.size || Object.keys(query || {}).length) || !body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) throw fail(400, 'Source review only accepts an installed node ID in its URL.');
      let nodeId; try { nodeId = decodeURIComponent(changes[2]); } catch { throw fail(400, 'Use a valid encoded installed node ID.'); }
      return { data: await operations.getNodeChanges(changes[1], { nodeId }) };
    }
    // ComfyUI › Updates › recovery backups: list them, remove the chosen ones (the newest always stays).
    const purge = path.match(/^\/api\/comfy\/environments\/([^/]+)\/recovery-backups\/purge-node$/);
    if (purge) {
      if (method === 'POST') return { data: await operations.purgeRemovedNode(purge[1], body) };
      await assertEnvironment(purge[1]); throw fail(405, 'Use POST to delete a removed node for good.');
    }
    const backups = path.match(/^\/api\/comfy\/environments\/([^/]+)\/recovery-backups(\/prune)?$/);
    if (backups) {
      if (!backups[2] && method === 'GET') return { data: await operations.getRecoveryBackups(backups[1]) };
      if (backups[2] && method === 'POST') return { data: await operations.pruneRecoveryBackups(backups[1], body) };
      await assertEnvironment(backups[1]); throw fail(405, 'Use GET to read recovery backups and POST to remove chosen ones.');
    }
    const sourceReview = path.match(/^\/api\/comfy\/environments\/([^/]+)\/review\/mcp\/source$/);
    if (sourceReview) {
      if (method !== 'POST') throw fail(405, 'Use POST to review selected custom-node source.');
      return { data: await operations.reviewSourceAction(sourceReview[1], body) };
    }
    const reviewDetail = path.match(/^\/api\/comfy\/environments\/([^/]+)\/review\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/mcp$/);
    if (reviewDetail) {
      if (method !== 'GET') throw fail(405, 'Use GET to read the exact source review.');
      return { data: await operations.getSourceReview(reviewDetail[1], { planId: reviewDetail[2] }) };
    }
    const detail = path.match(/^\/api\/comfy\/environments\/([^/]+)\/registry\/([^/]+)\/versions(?:\/([^/]+))?$/);
    if (detail && method === 'GET') return { data: await operations.getRegistryPackage(detail[1], {
      packageId: decodeURIComponent(detail[2]), version: detail[3] ? decodeURIComponent(detail[3]) : undefined,
    }) };
    const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/(management|jobs|review|apply|stop|diagnostic|registry|update-check|cancel-job|console)$/);
    if (!match) return null;
    // Environment IDs keep the existing path semantics. Only Registry IDs and
    // versions above are URL-decoded, as they were before this adapter split.
    const [, id, action] = match;
    const readOptions = queryValue(query, 'includeCompletedOutput') === '0' ? { includeCompletedOutput: false } : {};
    if (action === 'management' && method === 'GET') return { data: await operations.getInventory(id, readOptions) };
    if (action === 'jobs' && method === 'GET') return { data: await operations.getJobs(id, readOptions) };
    if (action === 'update-check' && method === 'POST') return { data: await operations.checkUpdates(id) };
    if (action === 'review' && method === 'POST') return { data: await operations.reviewAction(id, body) };
    if (action === 'apply' && method === 'POST') return { status: 202, data: await operations.applyAction(id, body) };
    if (action === 'stop' && method === 'POST') return { data: await operations.stopOwnedRuntime(id) };
    if (action === 'diagnostic' && method === 'POST') return { status: 202, data: await operations.runDiagnostic(id, body) };
    if (action === 'cancel-job' && method === 'POST') return { data: await operations.cancelJob(id, body) };
    if (action === 'console' && method === 'GET') return { data: await operations.getConsole(id) };
    if (action === 'console' && method === 'POST') return { status: 202, data: await operations.consoleAction(id, body) };
    if (action === 'registry' && method === 'POST') return { data: await operations.searchRegistry(id, body) };
    await assertEnvironment(id);
    throw fail(405, 'Unsupported management method.');
  };
}
