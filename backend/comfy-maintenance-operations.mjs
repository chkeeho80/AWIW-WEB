import { createHash } from 'node:crypto';
import { comfyMaintenanceReviewSummary, comfyMaintenanceReviewResponse, comfyMaintenanceCheckSummary, comfyMaintenanceReceiptSummary } from './comfy-maintenance-mcp-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const controls = /[\p{Cc}\p{Cf}]/u;
export const maintenanceKinds = new Set(['core-update', 'nodes-update', 'node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-dependencies', 'node-registry-install']);

function fields(body, names) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !names.includes(key)))
    throw fail(400, 'Use supported maintenance fields.');
}
export function maintenanceIdentifier(value) {
  if (typeof value !== 'string' || value.length > 200 || controls.test(value) || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)) throw fail(400, 'Use a valid maintenance ID.');
  return value;
}
export function maintenanceNodeIdentifier(value) {
  if (typeof value !== 'string' || !value || value.length > 265 || controls.test(value) || !value.isWellFormed()) throw fail(400, 'Use an exact installed node ID.');
  const name = value.startsWith('.disabled/') ? value.slice(10) : value;
  if (!name || name === '.' || name === '..' || /[\\/:]/.test(name)) throw fail(400, 'Use an exact installed node ID.');
  return value;
}
export function maintenanceDigest(value) {
  if (typeof value !== 'string' || value.length !== 64 || controls.test(value) || !/^[a-f0-9]+$/.test(value)) throw fail(400, 'Use the exact reviewed maintenance digest.');
  return value;
}
function planIdentifier(value) {
  maintenanceIdentifier(value);
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value)) throw fail(400, 'Use a valid maintenance review UUID.');
  return value;
}
export function validateMaintenanceReview(body) {
  if (!maintenanceKinds.has(body?.kind)) throw fail(400, 'Choose a supported maintenance action.');
  const common = ['kind'], request = { kind: body.kind };
  if (['core-update', 'nodes-update', 'node-registry-install'].includes(body.kind)) {
    common.push('runInstallScript');
    if (body.runInstallScript !== undefined && typeof body.runInstallScript !== 'boolean') throw fail(400, 'Use a boolean installation script choice.');
    request.runInstallScript = body.runInstallScript === true;
  }
  if (body.kind === 'nodes-update') {
    common.push('nodeIds');
    if (!Array.isArray(body.nodeIds) || body.nodeIds.length < 1 || body.nodeIds.length > 32) throw fail(400, 'Select between 1 and 32 installed nodes.');
    request.nodeIds = body.nodeIds.map(maintenanceNodeIdentifier);
    if (new Set(request.nodeIds).size !== request.nodeIds.length) throw fail(400, 'Select each installed node once.');
  } else if (['node-enable', 'node-disable', 'node-remove', 'node-dependencies'].includes(body.kind)) {
    common.push('nodeId');
    if (body.nodeId !== undefined || body.kind !== 'node-dependencies') request.nodeId = maintenanceNodeIdentifier(body.nodeId);
  } else if (body.kind === 'node-restore') {
    common.push('jobId'); request.jobId = maintenanceIdentifier(body.jobId);
  } else if (body.kind === 'node-registry-install') {
    common.push('packageId', 'version');
    if (typeof body.packageId !== 'string' || body.packageId.length > 180 || controls.test(body.packageId) || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(body.packageId)
      || typeof body.version !== 'string' || body.version.length > 100 || controls.test(body.version) || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(body.version)) throw fail(400, 'Choose an exact Registry package and version.');
    request.packageId = body.packageId; request.version = body.version;
  }
  fields(body, common);
  return request;
}
export function validateMaintenanceApply(body) {
  fields(body, ['planId', 'reviewDigest']);
  return { planId: planIdentifier(body.planId), reviewDigest: maintenanceDigest(body.reviewDigest) };
}
export function validateMaintenanceEmpty(body) { fields(body, []); return {}; }
export function validateMaintenancePlan(body) { fields(body, ['planId']); return { planId: planIdentifier(body.planId) }; }
export function validateMaintenanceJob(body) { fields(body, ['jobId']); return { jobId: maintenanceIdentifier(body.jobId) }; }

// This adapter uses the owner's existing plans, admission and durable jobs.
// The digest covers private review evidence; a caller cannot attach its own tag.
export function createComfyMaintenanceOperations({ plans, jobs, review, apply, check, cancel, inventory, liveOperation }) {
  const admissions = new Map(), retainedJobs = () => jobs.slice(-100);
  function prune(maximum = 99) {
    for (const [id, plan] of plans) if (plan.expiresAt < Date.now()) plans.delete(id);
    const bound = [...plans.values()].filter(plan => plan.maintenance);
    for (const plan of bound.slice(0, Math.max(0, bound.length - maximum))) plans.delete(plan.id);
  }
  function accepted(env, planId, digest) {
    return retainedJobs().find(job => job.environmentId === env.id && job.planId === planId && job.maintenance?.reviewDigest === digest && maintenanceKinds.has(job.kind));
  }
  async function reviewMaintenanceAction(env, body) {
    const request = validateMaintenanceReview(body), legacy = { kind: request.kind };
    if (request.runInstallScript !== undefined) legacy.runInstallScript = request.runInstallScript;
    if (request.nodeIds) legacy.names = request.nodeIds;
    if (request.nodeId !== undefined) legacy.name = request.nodeId;
    if (request.jobId) legacy.jobId = request.jobId;
    if (request.packageId) Object.assign(legacy, { nodeId: request.packageId, version: request.version });
    prune();
    let selected = [];
    const plan = await review(env, legacy, async () => {
      if (request.jobId && !retainedJobs().some(job => job.id === request.jobId && job.environmentId === env.id && job.kind === 'node-remove' && job.status === 'complete'))
        throw fail(404, 'A retained successful node-removal receipt was not found.');
      if (!request.nodeId && !request.nodeIds) return;
      const data = await inventory(env);
      selected = (request.nodeIds || [request.nodeId]).map(id => {
        const node = data.nodes.find(item => item.id === id);
        if (!node) throw fail(404, 'The exact installed node ID was not found.');
        return node;
      });
    });
    try {
      const evidence = { request, plan, selected };
      const reviewDigest = createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
      const summary = comfyMaintenanceReviewSummary(plan, env.id, { reviewDigest, selected, operation: await liveOperation(env) });
      plan.maintenance = { reviewDigest, review: summary };
      prune(100);
      return summary;
    } catch (error) { plans.delete(plan.id); throw error; }
  }
  async function getMaintenanceReview(env, body) {
    const { planId } = validateMaintenancePlan(body);
    const admission = [...admissions.entries()].find(([key]) => key.startsWith(`${env.id}:${planId}:`));
    if (admission) await admission[1];
    const job = retainedJobs().find(item => item.environmentId === env.id && item.planId === planId && item.maintenance && maintenanceKinds.has(item.kind));
    if (job) return comfyMaintenanceReviewResponse({ ...job.maintenance.review, state: 'accepted', operation: await liveOperation(env), job }, env.id);
    const plan = plans.get(planId);
    if (!plan || plan.environmentId !== env.id || !plan.maintenance || plan.expiresAt < Date.now()) throw fail(404, 'This pending review expired or its accepted receipt is outside retained history.');
    return comfyMaintenanceReviewResponse({ ...plan.maintenance.review, operation: await liveOperation(env) }, env.id);
  }
  async function applyMaintenanceAction(env, body) {
    const request = validateMaintenanceApply(body), key = `${env.id}:${request.planId}:${request.reviewDigest}`;
    const pending = admissions.get(key);
    if (pending) return comfyMaintenanceReceiptSummary(await pending, env.id, { replayed: true });
    const existing = accepted(env, request.planId, request.reviewDigest);
    if (existing) return comfyMaintenanceReceiptSummary(existing, env.id, { replayed: true });
    const plan = plans.get(request.planId);
    if (!plan || plan.environmentId !== env.id || !plan.maintenance || plan.maintenance.reviewDigest !== request.reviewDigest || !maintenanceKinds.has(plan.kind)
      || plan.expiresAt < Date.now() || !plan.maintenance.review.reviewComplete) throw fail(409, 'Use an unexpired, complete MCP maintenance review and its exact digest.');
    const work = apply(env, plan.id);
    admissions.set(key, work);
    try { return comfyMaintenanceReceiptSummary(await work, env.id, { replayed: false }); }
    finally { admissions.delete(key); }
  }
  async function cancelMaintenanceJob(env, body) {
    const { jobId } = validateMaintenanceJob(body);
    const job = retainedJobs().find(item => item.id === jobId && item.environmentId === env.id && item.maintenance && maintenanceKinds.has(item.kind));
    if (!job) throw fail(404, 'This job is not a retained MCP maintenance action.');
    comfyMaintenanceReceiptSummary(job, env.id);
    if (!job.canCancel && !job.cancelRequested && ['running', 'queued'].includes(job.status)) throw fail(409, 'This active maintenance action cannot be canceled.');
    // Repeated requests and already finished/noncancelable maintenance actions
    // return their bound receipt without inventing a successful interruption.
    if (job.canCancel && !job.cancelRequested && ['running', 'queued'].includes(job.status)) await cancel(env, { jobId });
    return comfyMaintenanceReceiptSummary(job, env.id, { replayed: false });
  }
  async function checkMaintenanceUpdates(env, body) {
    validateMaintenanceEmpty(body);
    const value = await check(env);
    return comfyMaintenanceCheckSummary(value, env.id, await liveOperation(env));
  }
  return { reviewMaintenanceAction, getMaintenanceReview, applyMaintenanceAction, cancelMaintenanceJob, checkMaintenanceUpdates };
}
