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
  quotedValues: z.array(z.strictObject({ path: z.string().regex(quotePath), value: scalar })).min(1).max(64),
}).refine(value => new Set(value.quotedValues.map(item => item.path)).size === value.quotedValues.length,
  'Cite distinct actual scalar measurement paths and exact returned values.');
const copy = value => structuredClone(value);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = message => Object.assign(Error(message), { statusCode: 409, code: 'director_film_audio_measurement_invalid' });
const equal = (left, right) => left !== undefined && right !== undefined && digest(left) === digest(right);
const scalarAt = (value, path) => path.split('.').reduce((at, key) => at !== null && typeof at === 'object' && Object.hasOwn(at, key) ? at[key] : undefined, value);

/** Durable technical receipts are issued only after the private audio owner succeeds. */
export function createDirectorMcpAudioMeasurementReceipts({ db }) {
  db.exec('CREATE TABLE IF NOT EXISTS director_external_audio_measurements(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL)');
  const insert = db.prepare('INSERT INTO director_external_audio_measurements(id,project_id,payload) VALUES(?,?,?)');
  const get = db.prepare('SELECT project_id,payload FROM director_external_audio_measurements WHERE id=?');
  function issue({ projectId, environmentId, source: selected, sourceRevision, range: selectedRange, result, actor }) {
    // Hash the exact JSON that is retained and returned, independently of object key order.
    if (!plain(result)) throw fail('The audio owner did not return an exact bounded technical measurement; no receipt was issued.');
    const retained = JSON.parse(JSON.stringify(result));
    if (!source.safeParse(selected).success || !hash.safeParse(sourceRevision).success || !range.safeParse(selectedRange).success
      || retained?.kind !== 'signal-measurement' || !equal(retained.source, selected) || retained.sourceRevision !== sourceRevision
      || !equal(retained.range, selectedRange) || typeof retained.methodVersion !== 'string'
      || !retained.observer?.tool || !retained.observer?.version || !hash.safeParse(retained.observer.sha256).success
      || !Number.isSafeInteger(retained.coverage?.sampleRate) || retained.coverage.sampleRate < 1
      || typeof retained.coverage.complete !== 'boolean' || !Number.isSafeInteger(retained.coverage.decodedSamples)
      || retained.completed !== false || !['pending-owner-review', 'technical-measurement-only'].includes(retained.audioAcceptancePolicy))
      throw fail('The audio owner did not return an exact bounded technical measurement; no receipt was issued.');
    if (Buffer.byteLength(JSON.stringify(retained)) > 450000) throw fail('The bounded technical measurement is too large to retain.');
    const record = { id: randomUUID(), projectId, environmentId, source: copy(selected), sourceRevision, range: copy(selectedRange),
      resultDigest: digest(retained), result: retained, issuedAt: new Date().toISOString(), actor: copy(actor),
      verification: 'server-issued-technical-measurement-only' };
    record.receiptDigest = digest(record);
    const response = { ...copy(retained), measurementReceipt: { receiptId: record.id, resultDigest: record.resultDigest,
      source: copy(record.source), sourceRevision, range: copy(record.range), issuedAt: record.issuedAt,
      verification: record.verification, establishesNativeConsumption: false, audioAcceptancePolicy: retained.audioAcceptancePolicy } };
    if (Buffer.byteLength(JSON.stringify(response)) > 450000) throw fail('The complete technical measurement response is too large; no receipt was issued.');
    insert.run(record.id, projectId, JSON.stringify(record));
    return response;
  }
  function verify({ projectId, environmentId, observation }) {
    const reference = observation.measurementReference;
    if (!directorMcpAudioMeasurementReferenceSchema.safeParse(reference).success || observation.kind !== 'signal-measurement')
      throw fail('Use the exact server measurement reference only with a technical signal observation.');
    const row = get.get(reference.receiptId);
    if (!row || row.project_id !== projectId) throw fail('This measurement receipt was not issued for this Film.');
    let record;
    try { record = JSON.parse(row.payload); } catch { throw fail('The retained measurement receipt is unreadable; preserve it and inspect another exact range.'); }
    if (!plain(record) || !plain(record.result)) throw fail('The retained measurement receipt is malformed; preserve it and inspect another exact range.');
    const { receiptDigest, ...body } = record;
    if (record.id !== reference.receiptId || record.projectId !== projectId || record.environmentId !== environmentId
      || record.verification !== 'server-issued-technical-measurement-only' || receiptDigest !== digest(body)
      || record.resultDigest !== digest(record.result) || record.resultDigest !== reference.resultDigest
      || !equal(record.source, reference.source) || record.sourceRevision !== reference.sourceRevision || !equal(record.range, reference.range)
      || observation.sourceRevision !== record.sourceRevision || !equal(observation.range, record.range))
      throw fail('The exact retained measurement source, range or result digest does not match this citation.');
    for (const quote of reference.quotedValues) {
      const actual = scalarAt(record.result, quote.path);
      if (actual === undefined || !equal(actual, quote.value)) throw fail('A quoted technical measurement path or value differs from the issued server result.');
    }
    const result = record.result;
    if (observation.observer.tool !== result.observer.tool || observation.observer.version !== result.observer.version
      || observation.observer.modelRevision !== result.observer.modelRevision
      || observation.coverage !== (result.coverage.complete ? 'complete' : 'partial')
      || !['seconds', 'samples'].includes(observation.timing.unit) || observation.timing.accuracy !== 'measured'
      || observation.timing.errorSeconds !== undefined
      || observation.timing.sampleRate !== undefined && observation.timing.sampleRate !== result.coverage.sampleRate)
      throw fail('Declared measurement observer, coverage or timing contradicts the actual server receipt.');
    return { source: copy(record.source), sourceRevision: record.sourceRevision, range: copy(record.range),
      verification: 'server-verified-technical-measurement-only', receiptId: record.id, resultDigest: record.resultDigest,
      issuedAt: record.issuedAt, methodVersion: result.methodVersion, observer: copy(result.observer),
      coverage: copy(result.coverage), quotedValues: copy(reference.quotedValues),
      establishesNativeConsumption: false, creativeJudgmentVerified: false, audioAcceptancePolicy: result.audioAcceptancePolicy };
  }
  return { issue, verify };
}
