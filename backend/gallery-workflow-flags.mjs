// Whether a library file carries a ComfyUI workflow (nodes) or prompt graph. One rule for the stored
// presence flags (gallery-presence), the list's fallback for old records (gallery-queries) and records
// read in JavaScript (gallery-records).
export const WORKFLOW_FLAGS = Object.freeze([
  Object.freeze({ name: 'hasWorkflow', path: 'workflow.nodes', type: 'array', column: 'has_workflow' }),
  Object.freeze({ name: 'hasPromptGraph', path: 'promptGraph', type: 'object', column: 'has_prompt_graph' }),
]);

/** SQL: the summary's own answer when it has one, else what the cached metadata holds, else unknown (NULL). */
export const workflowFlagSql = (flag, prefix = '') => `CASE WHEN json_valid(${prefix}summary) AND json_type(${prefix}summary,'$.${flag.name}') IN ('true','false') THEN json_extract(${prefix}summary,'$.${flag.name}') WHEN json_valid(${prefix}metadata) THEN COALESCE(json_type(${prefix}metadata,'$.${flag.path}')='${flag.type}',0) ELSE NULL END`;

/** The same rule for metadata already read: unknown until the metadata was read (or found missing). */
export function workflowPresence(metadata) {
  if (!['available', 'not_found'].includes(metadata?.status)) return { hasWorkflow: null, hasPromptGraph: null };
  return {
    hasWorkflow: Array.isArray(metadata.workflow?.nodes),
    hasPromptGraph: !!metadata.promptGraph && typeof metadata.promptGraph === 'object' && !Array.isArray(metadata.promptGraph),
  };
}
