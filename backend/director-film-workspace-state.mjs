import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const fail = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
const clone = value => structuredClone(value);
const clean = (value, limit = 240) => typeof value === 'string' ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, limit) : '';
const nodeId = (kind, id) => `${kind}_${digest(String(id)).slice(0, 24)}`;
const validId = value => typeof value === 'string' && idPattern.test(value);
const validHash = value => typeof value === 'string' && hashPattern.test(value);
const sourceFields = new Set(['kind', 'referenceId', 'operationId', 'candidateId', 'assetId', 'sourceId', 'requestId', 'shotId', 'materialId', 'evidenceId', 'reviewId', 'decisionId', 'sourceRevision', 'signatureDigest', 'snapshotFingerprint', 'inputDigest', 'basisFingerprint', 'dependencyDigest', 'range', 'hashStatus']);

function safeBasis(value = {}) {
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    if (!sourceFields.has(key)) return [];
    if (item === null) return [[key, null]];
    if (key === 'range') return Number.isFinite(item?.start) && Number.isFinite(item?.end) && item.start >= 0 && item.end > item.start ? [[key, { start: item.start, end: item.end }]] : [];
    if (typeof item !== 'string') return [];
    if (['sourceRevision', 'signatureDigest', 'snapshotFingerprint', 'inputDigest', 'basisFingerprint', 'dependencyDigest'].includes(key)) return [[key, validHash(item) ? item : null]];
    return validId(item) ? [[key, item]] : [];
  }));
}
function shotIntent(project, shotId) {
  const shot = project?.plan?.shots?.find(item => item.id === shotId);
  if (!shot) return null;
  const ids = new Set([shot.locationId, ...(shot.characterIds || []), ...(shot.materialIds || [])]);
  const subjects = [...(project.story?.characters || []), ...(project.story?.locations || []), ...(project.story?.materials || [])].filter(item => ids.has(item.id));
  return { shot, subjects };
}
function intent(node, project) {
  if (!project) return { text: node.details?.text || '', summary: node.summary || '' };
  if (node.kind === 'request') return { request: project.authoring?.originalRequest || project.idea || '', requirements: project.authoring?.requirements || [] };
  if (node.kind === 'story') return project.story || null;
  if (node.kind === 'sound') return project.authoring?.soundPlan || null;
  if (node.kind === 'shot' || node.kind === 'take') return shotIntent(project, node.shotId || node.provenance?.shotId);
  if (node.kind === 'reference') {
    const reference = project.references?.find(item => item.id === node.provenance?.referenceId);
    const subjects = [...(project.story?.characters || []), ...(project.story?.locations || []), ...(project.story?.materials || [])].filter(item => item.id === node.provenance?.materialId
      || node.provenance?.referenceId && item.referenceIds?.includes(node.provenance.referenceId));
    return { reference: reference || null, subjects, shot: shotIntent(project, node.shotId || node.provenance?.shotId) };
  }
  if (node.kind === 'assembly' || node.kind === 'result') return { inputDigest: node.provenance?.inputDigest || null,
    shots: (node.provenance?.shotIds || []).map(id => shotIntent(project, id)) };
  return node.recordIntent || { text: node.details?.text || '', summary: node.summary || '' };
}
const verdict = items => items.some(item => item.result === 'fail') ? 'retained-fail' : items.some(item => item.result === 'uncertain') ? 'retained-uncertain'
  : items.length && items.every(item => ['pass', 'not-applicable'].includes(item.result)) ? 'retained-pass-validity-unchecked' : 'retained-not-evaluated';

/** Read projection and exact target capture only. No production or chat engine. */
export function createDirectorFilmWorkspaceState({ productionMaterials, readProject } = {}) {
  if (typeof productionMaterials?.get !== 'function') throw new TypeError('Use the existing production material owner.');
  let closed = false;
  async function current(projectId) {
    if (closed) throw fail(503, 'DIRECTOR_WORKSPACE_CLOSED', 'The Film workspace is closing.');
    if (!validId(projectId)) throw fail(404, 'DIRECTOR_WORKSPACE_NOT_FOUND', 'Open an existing Film work.');
    const project = readProject ? await readProject(projectId) : null;
    if (project && (project.id !== projectId || project.deletedAt)) throw fail(404, 'DIRECTOR_WORKSPACE_NOT_FOUND', 'Open an available Film work.');
    const value = await productionMaterials.get(projectId);
    if (value?.work?.id !== projectId || value.work.deletedAt) throw fail(404, 'DIRECTOR_WORKSPACE_NOT_FOUND', 'Open an available Film work.');
    if (project && project.revision !== value.work.revision) throw fail(409, 'DIRECTOR_WORKSPACE_CHANGED', 'The work changed while loading. Refresh its current canvas.');
    const journal = typeof productionMaterials.workspaceRecords === 'function' ? await productionMaterials.workspaceRecords(projectId) : { reviews: [], evidence: [], decisions: [], truncated: false };
    if (readProject) {
      const after = await readProject(projectId);
      if (after?.id !== projectId || after.deletedAt || after.revision !== value.work.revision) throw fail(409, 'DIRECTOR_WORKSPACE_CHANGED', 'The work changed while loading. Refresh its current canvas.');
    }
    const nodes = (value.graph?.nodes || []).map(clone), edges = (value.graph?.edges || []).map(clone);
    const productionNodes = nodes.slice();
    const byId = new Map(nodes.map(node => [node.id, node]));
    const targets = new Map();
    for (const node of nodes) {
      if (node.provenance?.referenceId) targets.set('reference:' + node.provenance.referenceId, node.id);
      if (node.provenance?.operationId) targets.set('operation:' + node.provenance.operationId, node.id);
    }
    const targetNode = target => target?.referenceId ? targets.get('reference:' + target.referenceId)
      : target?.operationId ? targets.get('operation:' + target.operationId) : target?.renderOperationId ? targets.get('operation:' + target.renderOperationId) : undefined;
    const link = (source, target, kind, label) => { if (byId.has(source) && byId.has(target)) edges.push({ id: nodeId('edge', `${source}:${target}:${kind}`), source, target, kind, label }); };
    for (const record of journal.evidence || []) {
      if (record.projectId !== projectId || !validId(record.id)) continue;
      const id = nodeId('evidence', record.id), target = targetNode(record.target);
      const node = { id, kind: 'evidence', title: 'Prepared evidence', status: 'retained-not-perception', summary: 'Existing source-bound checking material; preparation is not viewing or listening.',
        provenance: { kind: 'evidence', evidenceId: record.id, ...record.source, sourceRevision: record.sourceRevision, basisFingerprint: record.basisFingerprint, range: record.range },
        recordIntent: { target: record.target, basisFingerprint: record.basisFingerprint },
        readReferences: [{ toolName: 'awiw_app_director_evidence_get', arguments: { projectId, evidenceId: record.id } }],
        details: { text: '', facts: [{ label: 'Current validity', value: 'Not revalidated by this canvas' }] } };
      nodes.push(node); byId.set(id, node); targets.set('evidence:' + record.id, id); if (target) link(target, id, 'evidence', 'prepared from');
    }
    for (const record of journal.reviews || []) {
      if (record.projectId !== projectId || !validId(record.id)) continue;
      const id = nodeId('review', record.id), target = targetNode(record.target);
      const node = { id, kind: 'review', title: 'Recorded judgment', status: verdict(record.items || []), currentValidity: 'not-revalidated',
        summary: clean((record.items || []).filter(item => ['fail', 'uncertain'].includes(item.result)).map(item => item.reason).join(' '), 420),
        provenance: { kind: 'review', reviewId: record.id, sourceRevision: record.sourceRevision, basisFingerprint: record.basisFingerprint, range: record.range },
        recordIntent: { target: record.target, items: record.items, evidenceIds: record.evidenceIds },
        readReferences: [{ toolName: 'awiw_app_director_film_record_get', arguments: { projectId, kind: 'review', recordId: record.id } }],
        details: { text: (record.items || []).map(item => `${item.id}: ${item.result}${item.reason ? '\n' + item.reason : ''}`).join('\n\n').slice(0, 16000), facts: [{ label: 'Current validity', value: 'Read the exact owner review before relying on this judgment' }, { label: 'Server perception verification', value: 'None' }] } };
      nodes.push(node); byId.set(id, node); targets.set('review:' + record.id, id); if (target) link(target, id, 'review', 'judged');
      for (const evidenceId of record.evidenceIds || []) { const evidence = targets.get('evidence:' + evidenceId); if (evidence) link(evidence, id, 'review', 'recorded evidence'); }
    }
    for (const record of journal.decisions || []) {
      if (record.projectId !== projectId || !validId(record.id)) continue;
      const id = nodeId('decision', record.id);
      const node = { id, kind: 'decision', title: 'Recorded decision', status: record.state || 'recorded', summary: clean(record.reason, 420),
        provenance: { kind: 'decision', decisionId: record.id, operationId: record.renderOperationId || null },
        recordIntent: { state: record.state, reason: record.reason, reviewIds: record.reviewIds },
        readReferences: [{ toolName: 'awiw_app_director_film_record_get', arguments: { projectId, kind: 'next-action-decisions', recordId: record.id } }],
        details: { text: clean(record.reason, 6000), facts: [{ label: 'Scope', value: 'Retained decision; no new action was applied by this canvas' }] } };
      nodes.push(node); byId.set(id, node); for (const reviewId of record.reviewIds || []) { const review = targets.get('review:' + reviewId); if (review) link(review, id, 'decision', 'recorded basis'); }
    }
    const incoming = new Map();
    for (const edge of edges) if (byId.has(edge.source) && byId.has(edge.target)) {
      if (!incoming.has(edge.target)) incoming.set(edge.target, new Set()); incoming.get(edge.target).add(edge.source);
    }
    const dependencyDigest = id => {
      const visited = new Set([id]), pending = [...(incoming.get(id) || [])], dependencies = [];
      while (pending.length) {
        const previous = pending.pop(); if (visited.has(previous)) continue; visited.add(previous);
        dependencies.push([previous, safeBasis(byId.get(previous)?.provenance)]);
        pending.push(...(incoming.get(previous) || []));
      }
      dependencies.sort((left, right) => left[0].localeCompare(right[0])); return digest(dependencies);
    };
    const bindings = new Map();
    for (const node of nodes) {
      const source = { ...safeBasis(node.provenance), dependencyDigest: dependencyDigest(node.id) }, intentDigest = digest(intent(node, project));
      const bindingDigest = digest({ schemaVersion: 1, projectId, nodeId: node.id, kind: node.kind, source, intentDigest });
      bindings.set(node.id, { schemaVersion: 1, projectId, projectRevision: value.work.revision, nodeId: node.id, kind: node.kind, title: clean(node.title, 180),
        bindingDigest, source, intentDigest, readReferences: clone(node.readReferences || []), sourceHashStatus: source.sourceRevision ? 'recorded-owner-revision-not-new-byte-verification' : source.signatureDigest ? 'recorded-file-signature-not-content-hash' : 'not-recorded' });
      node.chatTarget = { nodeId: node.id, bindingDigest }; delete node.recordIntent;
    }
    const wholeIntent = project ? { request: project.authoring?.originalRequest || project.idea, story: project.story, plan: project.plan, references: project.references, soundPlan: project.authoring?.soundPlan } : nodes.map(node => [node.id, bindings.get(node.id)?.intentDigest]);
    const wholeSources = { owner: value.sourceFingerprint || null, nodes: productionNodes.map(node => [node.id, safeBasis(node.provenance)]) };
    const wholeDigest = digest({ schemaVersion: 1, projectId, intent: wholeIntent, sources: wholeSources });
    const whole = { schemaVersion: 1, projectId, projectRevision: value.work.revision, nodeId: null, kind: 'work', title: clean(value.work.title, 180), bindingDigest: wholeDigest,
      source: { kind: 'work', inputDigest: digest(wholeSources) }, intentDigest: digest(wholeIntent), sourceHashStatus: 'recorded-work-sources-not-new-byte-verification', readReferences: [{ toolName: 'awiw_app_director_project_get', arguments: { projectId } }] };
    const uniqueEdges = [...new Map(edges.filter(edge => byId.has(edge.source) && byId.has(edge.target)).map(edge => [edge.id, edge])).values()];
    const graph = { ...value.graph, nodes, edges: uniqueEdges, totalNodes: (value.graph.totalNodes || value.graph.nodes.length) + nodes.length - value.graph.nodes.length, truncated: Boolean(value.graph.truncated || journal.truncated) };
    const version = digest({ projectId, revision: value.work.revision, statusFingerprint: value.statusFingerprint || null,
      nodes: nodes.map(node => [node.id, node.status, node.statusVersion ?? null, node.chatTarget.bindingDigest]), edges: uniqueEdges.map(edge => [edge.id, edge.source, edge.target]) });
    return { public: { ...value, projectId, revision: value.work.revision, graph, version, judgmentValidity: 'retained-records-only-not-current-owner-review-validation' }, bindings, whole };
  }
  async function get(projectId) { return (await current(projectId)).public; }
  async function capture({ projectId, expectedRevision, target } = {}) {
    const value = await current(projectId);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== value.public.revision) throw fail(409, 'DIRECTOR_CHAT_STALE', 'The work changed. Refresh the canvas before sending.');
    if (target === undefined || target === null) return clone(value.whole);
    if (!target || typeof target !== 'object' || Array.isArray(target) || Object.keys(target).some(key => !['nodeId', 'bindingDigest'].includes(key)) || !validId(target.nodeId) || !validHash(target.bindingDigest)) throw fail(400, 'DIRECTOR_CHAT_TARGET_INPUT', 'Choose one current canvas target.');
    const binding = value.bindings.get(target.nodeId);
    if (!binding || binding.bindingDigest !== target.bindingDigest) throw fail(409, 'DIRECTOR_CHAT_TARGET_STALE', 'The selected material changed. Refresh it before sending.');
    return clone(binding);
  }
  async function check({ projectId, binding } = {}) {
    if (!binding || binding.schemaVersion !== 1 || binding.projectId !== projectId || !validHash(binding.bindingDigest)) return { current: false, reason: 'target-binding-invalid' };
    const value = await current(projectId), next = binding.nodeId === null ? value.whole : value.bindings.get(binding.nodeId);
    if (!next) return { current: false, reason: 'target-no-longer-available' };
    if (next.bindingDigest !== binding.bindingDigest) return { current: false, reason: 'target-source-range-or-intent-changed' };
    return { current: true, binding: clone(next) };
  }
  return { get, capture, check, close() { closed = true; }, async handle({ method, path, query } = {}) {
    const match = /^\/api\/director\/projects\/([^/]+)\/canvas$/.exec(path || ''); if (!match) return null;
    if (method !== 'GET') throw fail(405, 'DIRECTOR_WORKSPACE_READ_ONLY', 'The Film canvas is a read-only view.');
    const values = query?.entries ? [...query.entries()] : Object.entries(query || {}); if (values.length) throw fail(400, 'DIRECTOR_WORKSPACE_QUERY', 'Read the current exact Film canvas without query overrides.');
    return { data: await get(match[1]) };
  } };
}
