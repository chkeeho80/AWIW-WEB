const scalar = value => value === null || ['string', 'boolean'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value);
const pick = (value, keys, max = 200) => Object.fromEntries(keys.filter(key => scalar(value?.[key]))
  .map(key => [key, typeof value[key] === 'string' ? value[key].slice(0, max) : value[key]]));
const document = value => value && typeof value === 'object' && !Array.isArray(value) ? value : null;

export function savedWorkflowSummary(value) {
  return pick(value, ['id', 'name', 'updatedAt', 'nodeCount', 'hasPrompt', 'hasWorkflow']);
}

export function savedWorkflowDetail(value) {
  // Graph bodies are returned only by the explicit get tool, without truncation
  // that could change a workflow. HTTP/MCP enforce the document byte limits.
  return { ...pick(value, ['id', 'name', 'updatedAt']),
    prompt: document(value?.prompt), graph: document(value?.graph) };
}

export function savedWorkflowReceipt(value) {
  return { created: value?.created === true, item: savedWorkflowSummary(value?.item) };
}
