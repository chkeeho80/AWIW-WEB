import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmActorKey } from './director-mcp-film-policy.mjs';

const clone = value => structuredClone(value);
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const same = (left, right) => digest(left ?? null) === digest(right ?? null);
const manifestKeys = ['schemaVersion', 'methodVersion', 'environmentId', 'source', 'sourceRevision', 'kind', 'range',
  'requestedRange', 'rangeNormalization', 'measurement', 'fullFrameCoverage', 'limitations', 'parts'];
const requestedRange = record => record.manifest.requestedRange ?? record.manifest.range;
const reference = (record, partIndex) => ({ toolName: 'awiw_app_director_evidence_part_get',
  arguments: { projectId: record.projectId, evidenceId: record.id, partIndex } });

function manifestValid(record) {
  const manifest = record?.manifest;
  return Boolean(manifest && Array.isArray(manifest.parts) && manifest.parts.length
    && manifest.parts.every((part, index) => part.index === index && sha(part.recipeDigest))
    && manifest.sourceRevision === record.sourceRevision && same(manifest.source, record.source)
    && sha(manifest.manifestFingerprint)
    && digest(Object.fromEntries(manifestKeys.map(key => [key, manifest[key]]))) === manifest.manifestFingerprint);
}

function staleReasons(record, expected) {
  const reasons = [];
  if (!manifestValid(record)) reasons.push('retained-manifest-invalid');
  if (!expected) return reasons;
  for (const [key, actual] of Object.entries({ projectId: record.projectId, target: record.target,
    basisFingerprint: record.basisFingerprint, source: record.source, sourceRevision: record.sourceRevision,
    kind: record.manifest?.kind, range: record.manifest ? requestedRange(record) : null,
    methodVersion: record.manifest?.methodVersion })) {
    if (Object.hasOwn(expected, key) && !same(actual, expected[key])) reasons.push(key + '-changed');
  }
  return reasons;
}

/** Read-only projection of the existing owner-issued part journal, never a perception receipt. */
export function createDirectorMcpEvidenceIssuance({ db }) {
  const issuedRows = db.prepare('SELECT part_index,payload FROM director_external_evidence_issued WHERE evidence_id=? AND actor_key=?');
  const exactRows = db.prepare(`SELECT payload FROM director_external_evidence WHERE project_id=?
    AND json_extract(payload,'$.basisFingerprint')=? AND json_extract(payload,'$.sourceRevision')=?
    AND json_extract(payload,'$.manifest.kind')=? ORDER BY rowid DESC`);

  function inspect({ record, actor, expected, offset = 0, limit = 10 }) {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50)
      throw Object.assign(Error('Choose a bounded evidence issuance page.'), { statusCode: 400, code: 'director_film_invalid' });
    const reasons = staleReasons(record, expected), valid = reasons.length === 0;
    const current = !valid ? false : expected ? true : null;
    const parts = Array.isArray(record?.manifest?.parts) ? record.manifest.parts : [];
    const actorKey = directorFilmActorKey(actor), receipts = new Map();
    for (const row of issuedRows.all(record.id, actorKey)) {
      let receipt;
      try { receipt = JSON.parse(row.payload); } catch { continue; }
      const part = parts[row.part_index];
      if (part && receipt.evidenceId === record.id && receipt.index === part.index
        && receipt.recipeDigest === part.recipeDigest && sha(receipt.mediaDigest)
        && receipt.status === 'issued-not-perception' && directorFilmActorKey(receipt.actor) === actorKey)
        receipts.set(part.index, receipt);
    }
    const issuedPartIndices = parts.filter(part => valid && receipts.has(part.index)).map(part => part.index);
    const missingPartIndices = parts.filter(part => !valid || !receipts.has(part.index)).map(part => part.index);
    const page = parts.slice(offset, offset + limit).map(part => {
      const receipt = valid ? receipts.get(part.index) : undefined;
      return { index: part.index, recipeDigest: part.recipeDigest, status: !valid ? 'stale-not-reusable'
        : receipt ? 'issued-not-perception' : 'not-issued-to-this-actor',
      ...(receipt ? { issuedAt: receipt.issuedAt, mediaDigest: receipt.mediaDigest } : {}), readReference: reference(record, part.index) };
    });
    const nextOffset = offset + page.length < parts.length ? offset + page.length : null;
    const pageReference = pageOffset => ({ toolName: 'awiw_app_director_evidence_get', arguments: {
      projectId: record.projectId, evidenceId: record.id, offset: pageOffset, limit } });
    return { evidenceId: record.id, basisFingerprint: record.basisFingerprint, sourceRevision: record.sourceRevision,
      kind: record.manifest?.kind, range: clone(record.manifest ? requestedRange(record) : null),
      current, currentBasisVerified: current === true, staleReasons: reasons, actorScope: 'authenticated-actor-key-not-chat-session',
      totalPartCount: parts.length, issuedPartCount: issuedPartIndices.length, missingPartCount: missingPartIndices.length,
      allPartsIssued: valid && parts.length > 0 && missingPartIndices.length === 0,
      // Lists are bounded independently of the manifest page, so a large result never masquerades as complete.
      issuedPartIndices: issuedPartIndices.slice(0, limit), missingPartIndices: missingPartIndices.slice(0, limit),
      indexListsTruncated: issuedPartIndices.length > limit || missingPartIndices.length > limit,
      parts: page, partPage: { offset, limit, total: parts.length, nextOffset,
        nextReference: nextOffset === null ? null : pageReference(nextOffset), fullListingReference: pageReference(0) },
      nextMissingPart: valid && missingPartIndices.length ? reference(record, missingPartIndices[0]) : null,
      clientConsumptionVerified: false, listeningVerified: false, reviewReusable: false,
      note: 'Issued means the server returned this exact part to this authenticated actor. It does not prove reception, viewing, listening, judgment or approval. Existing review and approval checks still apply.' };
  }

  function findExact({ projectId, target, basisFingerprint, source, sourceRevision, kind, range, methodVersion, actor, offset = 0, limit = 10 }) {
    const expected = { projectId, target, basisFingerprint, source, sourceRevision, kind, range,
      ...(methodVersion === undefined ? {} : { methodVersion }) };
    const matches = exactRows.all(projectId, basisFingerprint, sourceRevision, kind)
      .map(row => JSON.parse(row.payload)).filter(record => staleReasons(record, expected).length === 0);
    if (!matches.length) return null;
    const candidates = matches.map(record => ({ record, issuance: inspect({ record, actor, expected, offset, limit }) }));
    // Each exact retained manifest keeps its own authoritative receipts. Prefer
    // the one requiring the fewest new transfers for this actor; stable sorting
    // preserves newest-first order on a tie without moving receipts across IDs.
    candidates.sort((left, right) => left.issuance.missingPartCount - right.issuance.missingPartCount
      || right.issuance.issuedPartCount - left.issuance.issuedPartCount);
    return { ...candidates[0], matchingRecordCount: matches.length,
      selection: 'fewest-missing-parts-for-this-actor-then-most-issued-newest-on-tie' };
  }

  return { inspect, findExact };
}
