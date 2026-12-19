import { mapCivitaiVisitLinks } from '../shared/civitai-visit-links.js';

// This is deliberately an MCP presentation boundary. Canonical HTTP payloads,
// source revisions, native image blocks and authored prose stay untouched.
export function civitaiVisitResult(result, http) {
  const domain = http.getCivitaiVisitDomain?.();
  return {
    ...result,
    ...(result.structuredContent ? { structuredContent: mapCivitaiVisitLinks(result.structuredContent, domain) } : {}),
    ...(result.content ? { content: result.content.map(block => {
      if (block.type !== 'text') return block;
      let value;
      try { value = JSON.parse(block.text); } catch { return block; }
      if (value === null || typeof value !== 'object') return block;
      return { ...block, text: JSON.stringify(mapCivitaiVisitLinks(value, domain)) };
    }) } : {}),
  };
}
