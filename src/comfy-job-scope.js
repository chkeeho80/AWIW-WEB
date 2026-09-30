const updates = new Set(['core-update', 'nodes-update', 'git-update']);
const customNodes = new Set([
  'node-registry-install', 'node-git-install', 'node-local-install',
  'node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-dependencies',
]);

/**
 * Return the workspace that owns a recorded management action.
 * Unknown kinds stay unclassified so callers can retain them as other activity
 * instead of silently treating future actions as custom-node operations.
 */
export function classifyComfyJobWorkspace(job) {
  if (updates.has(job?.kind)) return 'updates';
  // node-restore restores a node-remove receipt. Update recovery remains part
  // of the original update job, including when its recovery is blocked.
  if (customNodes.has(job?.kind)) return 'custom-nodes';
  if (job?.kind === 'launch' || job?.kind === 'install') return 'launcher';
  if (job?.kind === 'console' || job?.kind === 'diagnostic') return 'console';
  return null;
}
