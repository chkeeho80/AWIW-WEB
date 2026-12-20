// Which model a picture's recorded relation points to (a local model, a Civitai version, or neither). Shared by the
// asset screens and the ComfyUI workflow drafts (shared/comfy-metadata-workflow.js).
// The resolver accepts unique filename matches as resources. Only unresolved
// candidates (such as duplicate names or uncorroborated short hashes) need review.
export function relatedModelTarget(relation = {}) {
  const unique = new Map(), rank = {exact:0, resource:1, candidate:2};
  for (const candidate of Array.isArray(relation.candidates) ? relation.candidates : []) {
    if (!candidate || typeof candidate.id !== 'string' || !candidate.id.trim() || candidate.id.startsWith('civitai:')) continue;
    const previous = unique.get(candidate.id);
    if (!previous || (rank[candidate.confidence] ?? 3) < (rank[previous.confidence] ?? 3)) unique.set(candidate.id, candidate);
  }
  const candidates = [...unique.values()];
  const confirmed = candidates.filter(c => ['exact', 'resource'].includes(c.confidence));
  const local = confirmed.length === 1 ? confirmed[0] : null;
  const id = String(relation.remote?.versionId || '');
  const remoteVersion = /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : '';
  return { local, candidates, remoteVersion, target: local?.id || (remoteVersion ? 'civitai:' + remoteVersion : ''), state: local ? 'local' : candidates.length ? 'review' : remoteVersion ? 'remote' : 'unresolved' };
}
