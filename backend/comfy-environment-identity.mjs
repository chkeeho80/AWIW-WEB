import { createHash } from 'node:crypto';

// Private connection fields participate in comparisons but never in summaries.
export function comfyEnvironmentIdentity(environment) {
  const fields = ['id', 'clientId', 'name', 'url', 'root', 'python', 'token', 'kind', 'createdAt'];
  return createHash('sha256').update(JSON.stringify(fields.map(key => environment?.[key] ?? ''))).digest('hex');
}
export function comfyEnvironmentCatalogRevision(environments) {
  return createHash('sha256').update(JSON.stringify(environments.map(comfyEnvironmentIdentity))).digest('hex');
}
export function comfyEnvironmentRevision(environment, environments) {
  return createHash('sha256').update(JSON.stringify([comfyEnvironmentIdentity(environment), comfyEnvironmentCatalogRevision(environments)])).digest('hex');
}
