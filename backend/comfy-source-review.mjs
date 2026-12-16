import { createHash } from 'node:crypto';
import { redactSensitiveText } from './sensitive-text.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(409, message);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const clean = (value, max = 32768) => redactSensitiveText(typeof value === 'string' ? value : '').slice(0, max);

// This proof binds the original owner-held plan, including private identities,
// while returning only the source-only installation intent to approval clients.
export function comfySourceReviewSummary(plan, environmentId, now = Date.now()) {
  if (!plan || !uuid.test(plan.id) || plan.environmentId !== environmentId || !['node-git-install', 'node-local-install'].includes(plan.kind)
    || !Number.isFinite(plan.expiresAt) || plan.expiresAt <= now) throw fail('Use an unexpired source-install review in this exact environment.');
  const reviewDigest = createHash('sha256').update(JSON.stringify(plan)).digest('hex');
  return { environmentId, planId: plan.id, reviewDigest, expiresAt: plan.expiresAt,
    intent: { kind: plan.kind, name: clean(plan.name, 180), source: clean(plan.source), repository: clean(plan.repository, 2048),
      destination: clean(plan.destination), commit: clean(plan.commit, 64), branch: clean(plan.branch, 200),
      sourceManifestSha256: typeof plan.sourceHash === 'string' && digest.test(plan.sourceHash) ? plan.sourceHash : null,
      fileCount: Number.isSafeInteger(plan.files) ? plan.files : null, bytes: Number.isSafeInteger(plan.bytes) ? plan.bytes : null,
      gitFileManifestAvailable: false, dependencyInstallation: false, installScriptExecution: false,
      warnings: (Array.isArray(plan.warnings) ? plan.warnings : []).slice(0, 32).map(value => clean(value, 1000)) } };
}

export function verifyComfySourceReview(plan, environmentId, expectedReviewDigest, now) {
  if (typeof expectedReviewDigest !== 'string' || !digest.test(expectedReviewDigest)) throw fail('Use the exact source-review digest shown for approval.');
  const result = comfySourceReviewSummary(plan, environmentId, now);
  if (result.reviewDigest !== expectedReviewDigest) throw fail('The reviewed source-install intent changed. Review and approve its current contents again.');
  return result;
}
