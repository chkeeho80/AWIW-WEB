import * as z from 'zod/v4';
import { randomUUID } from 'node:crypto';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
const source = z.strictObject({ kind: z.enum(['asset', 'video-audio']), assetId: identity });
const range = z.strictObject({ start: z.number().finite().min(0), end: z.number().finite().positive() }).refine(value => value.end > value.start && value.end - value.start <= 120);
const quotePath = /^(?:channels|coverage\.(?:sampleRate|sampleStart|sampleEnd|expectedSamples|decodedSamples|decodedDuration|complete|clock|interval|requestedStartSeconds)|loudness\.(?:integratedLufs|loudnessRangeLu|samplePeakDbfs|rmsDbfs|truePeakDbfs|unavailableNonfiniteValues|shortRangeCaution)|silence\.(?:thresholdDbfs|minimumSeconds|clock|intervals\.(?:0|[1-9]\d{0,3})\.(?:start|end|duration))|clipping\.(?:method|thresholdDbfs|possible|clippedSampleCount))$/;
const scalar = z.union([z.number().finite(), z.string().max(200), z.boolean(), z.null()]);
export const directorMcpAudioMeasurementReferenceSchema = z.strictObject({
  receiptId: z.uuid(), resultDigest: hash, source, sourceRevision: hash, range,
  receiptDigest: hash.optional(),
  quotedValues: z.array(z.strictObject({ path: z.string().regex(quotePath), value: scalar })).min(1).max(64),
}).refine(value => new Set(value.quotedValues.map(item => item.path)).size === value.quotedValues.length,
  'Cite distinct actual scalar measurement paths and exact returned values.');
const copy = value => structuredClone(value);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = (message, field = 'receipt', reason = 'invalid-shape') => Object.assign(Error(message), {
  statusCode: 409, code: 'director_film_audio_measurement_invalid',
  measurementIssue: { field, reason, nextAction: 'read-issued-measurement-citation' },
});
const equal = (left, right) => left !== undefined && right !== undefined && digest(left) === digest(right);
const scalarAt = (value, path) => path.split('.').reduce((at, key) => at !== null && typeof at === 'object' && Object.hasOwn(at, key) ? at[key] : undefined, value);
const referenceField = key => ({ source: 'source', sourceRevision: 'source', range: 'range', quotedValues: 'quotedValues' })[key] || 'receipt';

// Select only actual retained scalars. No rounding, unit conversion, missing value
// substitution or creative judgment is performed by this read-only projection.
function retainedQuotes(result) {
  const quotes = [];
  function visit(value, path) {
    if (scalar.safeParse(value).success) {
      if (quotePath.test(path)) quotes.push({ path, value });
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value).sort()) visit(value[key], path ? `${path}.${key}` : key);
  }
  visit(result, '');
  return quotes.slice(0, 64);
}

function responseFor(record) {
  const result = record.result;
  const measurementReference = { receiptId: record.id, receiptDigest: record.receiptDigest,
    resultDigest: record.resultDigest, source: copy(record.source), sourceRevision: record.sourceRevision,
    range: copy(record.range), quotedValues: retainedQuotes(result) };
  const observer = { tool: result.observer.tool, version: result.observer.version,
    ...(result.observer.modelRevision === undefined ? {} : { modelRevision: result.observer.modelRevision }) };
  return { ...copy(result), measurementReceipt: { receiptId: record.id, receiptDigest: record.receiptDigest,
    resultDigest: record.resultDigest, source: copy(record.source), sourceRevision: record.sourceRevision,
    range: copy(record.range), issuedAt: record.issuedAt, verification: record.verification,
    establishesNativeConsumption: false, audioAcceptancePolicy: result.audioAcceptancePolicy },
    reviewObservation: { kind: 'signal-measurement', sourceRevision: record.sourceRevision, range: copy(record.range),
      cueIds: [], observer, coverage: result.coverage.complete ? 'complete' : 'partial',
      timing: { unit: 'samples', accuracy: 'measured', sampleRate: result.coverage.sampleRate },
      findings: 'Server-issued technical signal measurement. Exact retained values are cited below; this is not listening, creative judgment or artwork acceptance.',
      errors: [], uncertainty: ['Acting, musical quality, sound suitability and audiovisual judgment are not established by these technical measurements.'],
      measurementReference } };
}

/** Durable technical receipts are issued only after the private audio owner succeeds. */
export function createDirectorMcpAudioMeasurementReceipts({ db }) {
  db.exec('CREATE TABLE IF NOT EXISTS director_external_audio_measurements(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL)');
  const insert = db.prepare('INSERT INTO director_external_audio_measurements(id,project_id,payload) VALUES(?,?,?)');
  const get = db.prepare('SELECT project_id,payload FROM director_external_audio_measurements WHERE id=?');
  const recent = db.prepare('SELECT id FROM director_external_audio_measurements WHERE project_id=? ORDER BY rowid DESC LIMIT 101');
  function retained({ projectId, environmentId, receiptId }) {
    if (!z.uuid().safeParse(receiptId).success) throw fail('Use an issued measurement receipt identity.', 'receipt', 'invalid-shape');
    const row = get.get(receiptId);
    // Deliberately make unknown and another work's receipts indistinguishable.
    if (!row || row.project_id !== projectId) throw fail('This measurement receipt was not issued for this Film.', 'receipt', 'not-found-or-out-of-scope');
    let record;
    try { record = JSON.parse(row.payload); } catch { throw fail('The retained measurement receipt is unreadable; preserve it and inspect another exact range.', 'receipt', 'integrity-error'); }
    if (!plain(record) || !plain(record.result)) throw fail('The retained measurement receipt is malformed; preserve it and inspect another exact range.', 'receipt', 'integrity-error');
    const { receiptDigest, ...body } = record;
    if (record.id !== receiptId || record.projectId !== projectId || record.verification !== 'server-issued-technical-measurement-only'
      || receiptDigest !== digest(body) || record.resultDigest !== digest(record.result))
      throw fail('The retained measurement receipt does not match its integrity digest.', 'receipt', 'integrity-error');
    if (record.environmentId !== environmentId)
      throw fail('The exact retained measurement environment does not match this citation.', 'receipt', 'not-found-or-out-of-scope');
    return record;
  }
  function selection({ projectId, environmentId, receiptId }) {
    const record = retained({ projectId, environmentId, receiptId });
    return { source: copy(record.source), sourceRevision: record.sourceRevision, range: copy(record.range) };
  }
  function listReferences({ projectId, environmentId, source: selected, sourceRevision, range: selectedRange, limit = 10 }) {
    if (!source.safeParse(selected).success || !hash.safeParse(sourceRevision).success)
      throw fail('Read the exact registered audio source before locating its issued measurements.', 'source', 'invalid-shape');
    if (selectedRange !== undefined && !range.safeParse(selectedRange).success)
      throw fail('Use the exact bounded measurement range.', 'range', 'invalid-shape');
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 20)
      throw fail('Use a bounded issued-measurement reference page.', 'receipt', 'invalid-shape');
    const rows = recent.all(projectId), items = [];
    let invalidCount = 0, matchingCount = 0;
    for (const row of rows.slice(0, 100)) {
      let record;
      try { record = retained({ projectId, environmentId, receiptId: row.id }); }
      catch { invalidCount++; continue; }
      if (!equal(record.source, selected) || record.sourceRevision !== sourceRevision
        || selectedRange !== undefined && !equal(record.range, selectedRange)) continue;
      matchingCount++;
      if (items.length < limit) items.push({ receiptId: record.id, receiptDigest: record.receiptDigest,
        resultDigest: record.resultDigest, source: copy(record.source), sourceRevision: record.sourceRevision,
        range: copy(record.range), issuedAt: record.issuedAt, verification: record.verification,
        establishesNativeConsumption: false });
    }
    return { items, scannedCount: Math.min(rows.length, 100), scanLimit: 100, invalidCount,
      matchingCountInScan: matchingCount, truncated: rows.length > 100 || matchingCount > items.length,
      completeHistory: rows.length <= 100 && matchingCount <= items.length };
  }
  function issue({ projectId, environmentId, source: selected, sourceRevision, range: selectedRange, result, actor }) {
    // Hash the exact JSON that is retained and returned, independently of object key order.
    if (!plain(result)) throw fail('The audio owner did not return an exact bounded technical measurement; no receipt was issued.');
    const retained = JSON.parse(JSON.stringify(result));
    if (!source.safeParse(selected).success || !hash.safeParse(sourceRevision).success || !range.safeParse(selectedRange).success
      || retained?.kind !== 'signal-measurement' || !equal(retained.source, selected) || retained.sourceRevision !== sourceRevision
      || !equal(retained.range, selectedRange) || typeof retained.methodVersion !== 'string'
      || typeof retained.observer?.tool !== 'string' || !retained.observer.tool.length || retained.observer.tool.length > 200
      || typeof retained.observer?.version !== 'string' || !retained.observer.version.length || retained.observer.version.length > 200
      || retained.observer.modelRevision !== undefined && (typeof retained.observer.modelRevision !== 'string' || retained.observer.modelRevision.length > 200)
      || !hash.safeParse(retained.observer.sha256).success
      || !Number.isSafeInteger(retained.coverage?.sampleRate) || retained.coverage.sampleRate < 1 || retained.coverage.sampleRate > 384000
      || typeof retained.coverage.complete !== 'boolean' || !Number.isSafeInteger(retained.coverage.decodedSamples)
      || retained.completed !== false || !['pending-owner-review', 'technical-measurement-only'].includes(retained.audioAcceptancePolicy))
      throw fail('The audio owner did not return an exact bounded technical measurement; no receipt was issued.');
    if (Buffer.byteLength(JSON.stringify(retained)) > 450000) throw fail('The bounded technical measurement is too large to retain.');
    const record = { id: randomUUID(), projectId, environmentId, source: copy(selected), sourceRevision, range: copy(selectedRange),
      resultDigest: digest(retained), result: retained, issuedAt: new Date().toISOString(), actor: copy(actor),
      verification: 'server-issued-technical-measurement-only' };
    record.receiptDigest = digest(record);
    const response = responseFor(record);
    if (Buffer.byteLength(JSON.stringify(response)) > 450000) throw fail('The complete technical measurement response is too large; no receipt was issued.');
    insert.run(record.id, projectId, JSON.stringify(record));
    return response;
  }
  function read({ projectId, environmentId, receiptId, source: selected, sourceRevision, range: selectedRange }) {
    const record = retained({ projectId, environmentId, receiptId });
    // The Film/media owner must obtain these pins from the current exact source,
    // not from untrusted citation fields. This owner never probes or remeasures.
    if (!source.safeParse(selected).success || !equal(selected, record.source))
      throw fail('The requested source does not match the issued measurement.', 'source', 'identity-mismatch');
    if (!hash.safeParse(sourceRevision).success || sourceRevision !== record.sourceRevision)
      throw fail('The requested source revision does not match the issued measurement.', 'source', 'revision-mismatch');
    if (!range.safeParse(selectedRange).success || !equal(selectedRange, record.range))
      throw fail('The requested range does not match the issued measurement.', 'range', 'range-mismatch');
    return responseFor(record);
  }
  function verify({ projectId, environmentId, observation }) {
    const reference = observation?.measurementReference;
    const parsed = directorMcpAudioMeasurementReferenceSchema.safeParse(reference);
    if (!parsed.success || observation?.kind !== 'signal-measurement')
      throw fail('Use the exact server measurement reference only with a technical signal observation.',
        referenceField(parsed.success ? undefined : parsed.error.issues[0]?.path[0]), 'invalid-shape');
    const record = retained({ projectId, environmentId, receiptId: reference.receiptId });
    if (record.resultDigest !== reference.resultDigest || reference.receiptDigest !== undefined && reference.receiptDigest !== record.receiptDigest)
      throw fail('The cited measurement digest does not match its issued receipt.', 'receipt', 'digest-mismatch');
    if (!equal(record.source, reference.source))
      throw fail('The cited source identity does not match the issued measurement.', 'source', 'identity-mismatch');
    if (record.sourceRevision !== reference.sourceRevision || observation.sourceRevision !== record.sourceRevision)
      throw fail('The cited source revision does not match the issued measurement.', 'source', 'revision-mismatch');
    if (!equal(record.range, reference.range) || !equal(observation.range, record.range))
      throw fail('The cited range does not match the issued measurement.', 'range', 'range-mismatch');
    for (const quote of reference.quotedValues) {
      const actual = scalarAt(record.result, quote.path);
      if (actual === undefined) throw fail('A quoted technical measurement path is absent from the issued server result.', 'quotedValues', 'path-mismatch');
      if (!equal(actual, quote.value)) throw fail('A quoted technical measurement value differs from the issued server result.', 'quotedValues', 'value-mismatch');
    }
    const result = record.result;
    if (observation.observer?.tool !== result.observer.tool || observation.observer?.version !== result.observer.version
      || observation.observer?.modelRevision !== result.observer.modelRevision)
      throw fail('Declared measurement observer contradicts the actual server receipt.', 'observer', 'observer-mismatch');
    if (observation.coverage !== (result.coverage.complete ? 'complete' : 'partial'))
      throw fail('Declared measurement coverage contradicts the actual server receipt.', 'coverage', 'coverage-mismatch');
    if (!['seconds', 'samples'].includes(observation.timing?.unit) || observation.timing?.accuracy !== 'measured'
      || observation.timing.errorSeconds !== undefined
      || observation.timing.sampleRate !== undefined && observation.timing.sampleRate !== result.coverage.sampleRate)
      throw fail('Declared measurement timing contradicts the actual server receipt.', 'timing', 'timing-mismatch');
    return { source: copy(record.source), sourceRevision: record.sourceRevision, range: copy(record.range),
      verification: 'server-verified-technical-measurement-only', receiptId: record.id, resultDigest: record.resultDigest,
      issuedAt: record.issuedAt, methodVersion: result.methodVersion, observer: copy(result.observer),
      coverage: copy(result.coverage), quotedValues: copy(reference.quotedValues),
      establishesNativeConsumption: false, creativeJudgmentVerified: false, audioAcceptancePolicy: result.audioAcceptancePolicy };
  }
  return { issue, read, selection, listReferences, verify };
}
