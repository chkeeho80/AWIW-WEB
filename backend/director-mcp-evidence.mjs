import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorTimingRun } from './director-timing.mjs';

export const DIRECTOR_EVIDENCE_METHOD = 'director-evidence-v1';
// FFprobe decimal duration can round an exact output-frame endpoint downward.
// Keep this at the existing Film coverage precision, never one output frame.
export const DIRECTOR_EVIDENCE_TIME_PRECISION = 1e-6;
const copy = value => structuredClone(value);
const fail = (status, message) => Object.assign(new Error(message), { statusCode: status, code: 'director_external_evidence_unavailable' });
const knownSource = value => value && (value.kind === 'asset' && typeof value.assetId === 'string'
  || value.kind === 'job' && typeof value.promptId === 'string' && Number.isSafeInteger(value.fileIndex));
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const measurementOf = value => value?.measurement || value;
const revisionOf = value => value?.sourceRevision || value?.revision || value?.measurement?.revision;
const definition = value => Object.fromEntries(['schemaVersion', 'methodVersion', 'environmentId', 'source', 'sourceRevision',
  'kind', 'range', 'requestedRange', 'rangeNormalization', 'measurement', 'fullFrameCoverage', 'limitations', 'parts'].map(key => [key, value[key]]));

export function normalizeDirectorEvidenceRange(value, duration) {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(value?.start) || !Number.isFinite(value?.end)
    || value.start < 0 || value.end <= value.start || value.end > duration + DIRECTOR_EVIDENCE_TIME_PRECISION)
    throw fail(400, 'The evidence range must stay within the measured source.');
  const selected = { start: value.start, end: Math.min(value.end, duration) };
  if (selected.end <= selected.start) throw fail(400, 'The evidence range must contain measured source media.');
  return selected;
}

// Values describe tested transport/packing abilities, never a server guarantee
// that an AI perceived or correctly judged the returned pictures or sound.
export const DIRECTOR_EVIDENCE_VERIFIED = Object.freeze({
  // Both paths read every native sheet in the 2026-10-22 blind frame-order
  // fixture. This is ordered-pixel consumption, not native video or audio.
  chatgpt: Object.freeze({ pixels: 'verified', temporal: 'verified', audio: 'unverified' }),
  // Existing claude.ai remote connector explicitly rejected an issued WAV
  // block on 2026-10-22. This is not a claim about all Claude APIs/models.
  claude: Object.freeze({ pixels: 'verified', temporal: 'verified', audio: 'unsupported' }),
});

/** Produces revision-pinned review material through the existing media owner. */
export function createDirectorMcpEvidence({ media, verified = DIRECTOR_EVIDENCE_VERIFIED } = {}) {
  const capabilities = actor => ({ pixels: 'unverified', temporal: 'unverified', audio: 'unverified', audiovisual: 'unverified',
    ...(actor?.provider && verified[actor.provider] ? verified[actor.provider] : {}),
    methodVersion: DIRECTOR_EVIDENCE_METHOD,
    limits: { temporalFramesPerPart: 16, temporalColumns: 4, temporalCellWidth: 320, audioSecondsPerPart: 30 },
    notes: 'Perception is client-declared. Sample frames are pixels only. Temporal material retains every decoded frame and PTS in the requested range; it is not native video playback. Audio consumption requires separate evidence.',
    audioTransportObservation: actor?.provider === 'claude'
      ? { testedAt: '2026-10-22', scope: 'existing-claude.ai-remote-connector', serverNativeWavIssued: true,
        hostConsumption: 'explicit-audio-content-unsupported', listeningVerified: false }
      : actor?.provider === 'chatgpt' ? { testedAt: '2026-10-22', scope: 'existing-chatgpt-web-plugin', serverNativeWavIssued: true,
        hostConsumption: 'no-native-audio-block-observed', listeningVerified: false } : null });

  async function probe(environmentId, source, expectedRevision) {
    if (!media || typeof media.probeCandidate !== 'function') throw fail(503, 'The owned Film media adapter is unavailable.');
    const value = await media.probeCandidate(environmentId, { source, ...(expectedRevision ? { sourceRevision: expectedRevision } : {}) });
    const measurement = measurementOf(value), sourceRevision = revisionOf(value);
    if (!sha(sourceRevision) || expectedRevision && sourceRevision !== expectedRevision
      || ![measurement.width, measurement.height].every(number => Number.isSafeInteger(number) && number > 0)
      || ![measurement.duration, measurement.fps].every(number => Number.isFinite(number) && number > 0)
      || typeof measurement.hasAudio !== 'boolean') throw fail(409, 'The exact source has no current Film media measurement.');
    return { sourceRevision, measurement: Object.fromEntries(['width', 'height', 'fps', 'duration', 'hasAudio'].map(key => [key, measurement[key]])) };
  }

  const prepare = input => directorTimingRun('evidence-prepare', {}, () => prepareInner(input));
  async function prepareInner({ environmentId, source, sourceRevision, range, kind }) {
    if (typeof environmentId !== 'string' || !knownSource(source) || sourceRevision !== undefined && !sha(sourceRevision)
      || !['frames', 'temporal', 'audio'].includes(kind)) throw fail(400, 'Choose an owned source and supported evidence kind.');
    const info = await probe(environmentId, source, sourceRevision);
    const requested = range || { start: 0, end: info.measurement.duration };
    const selected = normalizeDirectorEvidenceRange(requested, info.measurement.duration);
    const base = { schemaVersion: 1, methodVersion: DIRECTOR_EVIDENCE_METHOD, environmentId, source: copy(source),
      sourceRevision: info.sourceRevision, kind, range: copy(selected), measurement: info.measurement,
      ...(selected.end !== requested.end ? { requestedRange: copy(requested), rangeNormalization: {
        method: 'ffprobe-microsecond-duration-clamp', toleranceSeconds: DIRECTOR_EVIDENCE_TIME_PRECISION,
        clampedSeconds: requested.end - selected.end } } : {}),
      fullFrameCoverage: false, limitations: [], parts: [] };
    const part = fields => {
      const value = { index: base.parts.length, ...fields };
      value.recipeDigest = digest({ environmentId, source, sourceRevision: info.sourceRevision, kind, range: selected,
        methodVersion: DIRECTOR_EVIDENCE_METHOD, ...value });
      base.parts.push(value);
    };
    if (kind === 'frames') {
      const end = Math.max(selected.start, selected.end - 1 / info.measurement.fps);
      for (const time of [...new Set([selected.start, (selected.start + end) / 2, end])]) part({ modality: 'pixels', times: [time] });
      base.limitations.push('Sparse still frames cannot establish intervening movement, audio, acting or audiovisual synchrony.');
    } else if (kind === 'audio') {
      if (!info.measurement.hasAudio) throw fail(422, 'This exact video has no audio stream. No audio evidence was produced.');
      if (typeof media.audioSegment !== 'function') throw fail(503, 'Owned audio extraction is unavailable.');
      for (let start = selected.start; start < selected.end; start += 30)
        part({ modality: 'audio', range: { start, end: Math.min(selected.end, start + 30) } });
      base.limitations.push('Audio is decoded to 16 kHz mono PCM for review; this is not an original-fidelity mastering check.');
    } else {
      if (typeof media.temporalIndex !== 'function' || typeof media.frameSheet !== 'function') throw fail(503, 'Exact decoded-frame evidence is unavailable.');
      const index = await media.temporalIndex(environmentId, { source, sourceRevision: info.sourceRevision });
      if (revisionOf(index) !== info.sourceRevision || index.fullFrameCoverage !== true || !Array.isArray(index.frames) || !index.frames.length)
        throw fail(409, 'No complete revision-pinned decoded frame index is available.');
      if (index.frames.some((frame, i) => frame.index !== i || !Number.isFinite(frame.time) || frame.time < 0
        || !Number.isFinite(frame.pts) || i && frame.time <= index.frames[i - 1].time))
        throw fail(422, 'The decoded sequence has missing identities or ambiguous timestamps; temporal evidence is unavailable.');
      const frames = index.frames.filter((frame, i) => frame.time < selected.end
        && (index.frames[i + 1]?.time ?? info.measurement.duration) > selected.start);
      if (!frames.length) throw fail(422, 'There are no decoded frames in the selected evidence range.');
      for (let offset = 0; offset < frames.length; offset += 16) {
        const page = frames.slice(offset, offset + 16);
        part({ modality: 'ordered-temporal-pixels', frameIndices: page.map(frame => frame.index),
          times: page.map(frame => frame.time), pts: page.map(frame => frame.pts),
          packing: { columns: 4, cellWidth: 320, labelHeight: 24, order: 'row-major' } });
      }
      base.fullFrameCoverage = true;
      base.limitations.push('Chronological labelled contact sheets are a spatial encoding of time, not native playback. Inspect every part and request full-size frame evidence for details; do not infer audio or lipsync from silent sheets.');
    }
    const current = await probe(environmentId, source, info.sourceRevision);
    if (digest(current.measurement) !== digest(info.measurement)) throw fail(409, 'The source measurement changed while evidence was prepared.');
    return { ...base, manifestFingerprint: digest(base) };
  }

  const read = (manifest, partIndex) => directorTimingRun('evidence-read', {}, () => readInner(manifest, partIndex));
  async function readInner(manifest, partIndex) {
    if (manifest?.methodVersion !== DIRECTOR_EVIDENCE_METHOD || digest(definition(manifest)) !== manifest.manifestFingerprint
      || !Number.isSafeInteger(partIndex) || partIndex < 0 || partIndex >= manifest.parts.length)
      throw fail(409, 'Use an unchanged owned evidence manifest and exact part index.');
    const part = manifest.parts[partIndex];
    await probe(manifest.environmentId, manifest.source, manifest.sourceRevision);
    const request = { source: manifest.source, sourceRevision: manifest.sourceRevision };
    let bytes, mimeType, dimensions;
    if (manifest.kind === 'temporal') {
      const sheet = await media.frameSheet(manifest.environmentId, { ...request, frameIndices: part.frameIndices,
        columns: part.packing.columns, cellWidth: part.packing.cellWidth });
      if (revisionOf(sheet) !== manifest.sourceRevision || digest(sheet.frameIndices) !== digest(part.frameIndices)
        || !Number.isSafeInteger(sheet.cellHeight) || sheet.cellHeight < 1 || sheet.cellWidth !== part.packing.cellWidth
        || sheet.columns !== part.packing.columns || sheet.width !== sheet.cellWidth * sheet.columns
        || sheet.height !== sheet.cellHeight * Math.ceil(part.frameIndices.length / sheet.columns))
        throw fail(409, 'The returned sheet does not match the exact decoded-frame part.');
      const rowHeight = sheet.cellHeight + part.packing.labelHeight;
      const height = rowHeight * Math.ceil(part.frameIndices.length / sheet.columns);
      const tiles = [], original = Buffer.from(sheet.data, 'base64');
      for (let i = 0; i < part.frameIndices.length; i++) {
        const left = i % sheet.columns * sheet.cellWidth, row = Math.floor(i / sheet.columns);
        tiles.push({ input: await sharp(original).extract({ left, top: row * sheet.cellHeight, width: sheet.cellWidth, height: sheet.cellHeight }).toBuffer(), left, top: row * rowHeight + 24 });
        const svg = `<svg width="${sheet.cellWidth}" height="24"><rect width="100%" height="100%" fill="#10151d"/><text x="8" y="17" fill="#ffffff" font-family="sans-serif" font-size="13">#${part.frameIndices[i]} | ${part.times[i].toFixed(6)} s</text></svg>`;
        tiles.push({ input: Buffer.from(svg), left, top: row * rowHeight });
      }
      bytes = await sharp({ create: { width: sheet.width, height, channels: 3, background: '#000000' } }).composite(tiles).jpeg({ quality: 90 }).toBuffer();
      mimeType = 'image/jpeg'; dimensions = { width: sheet.width, height };
    } else if (manifest.kind === 'audio') {
      const result = await media.audioSegment(manifest.environmentId, { ...request, ...part.range });
      if (revisionOf(result) !== manifest.sourceRevision || result.mimeType !== 'audio/wav'
        || result.start !== part.range.start || result.end !== part.range.end) throw fail(409, 'The extracted audio does not match this evidence range.');
      bytes = Buffer.from(result.data, 'base64'); mimeType = 'audio/wav';
      if (bytes.length < 44 || bytes.subarray(0, 4).toString() !== 'RIFF' || bytes.subarray(8, 12).toString() !== 'WAVE') throw fail(422, 'The audio review part is unreadable.');
    } else {
      const result = await media.frameCandidate(manifest.environmentId, { ...request, time: part.times[0] });
      if (typeof result.dataUrl !== 'string' || !result.dataUrl.startsWith('data:image/png;base64,')) throw fail(422, 'The owned frame is unavailable.');
      bytes = await sharp(Buffer.from(result.dataUrl.slice('data:image/png;base64,'.length), 'base64')).resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 94 }).toBuffer();
      const metadata = await sharp(bytes).metadata(); dimensions = { width: metadata.width, height: metadata.height }; mimeType = 'image/jpeg';
    }
    if (bytes.length > 2_500_000) throw fail(413, 'This evidence part exceeds the bounded native media response.');
    await probe(manifest.environmentId, manifest.source, manifest.sourceRevision);
    const issued = { ...part, mediaDigest: createHash('sha256').update(bytes).digest('hex'), mimeType, bytes: bytes.length, ...(dimensions || {}) };
    return { part: issued, sourceRevision: manifest.sourceRevision,
      content: [{ type: manifest.kind === 'audio' ? 'audio' : 'image', mimeType, data: bytes.toString('base64') }] };
  }
  return { prepare, read, capabilities };
}
