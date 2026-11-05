import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorTimingRun } from './director-timing.mjs';
import { sanitizeMcpActor, NATIVE_CODEX_EVIDENCE_PROFILES } from '../mcp/actor.mjs';

export const DIRECTOR_EVIDENCE_METHOD = 'director-evidence-v1';
export const DIRECTOR_EVIDENCE_PURPOSES = Object.freeze(['identity', 'event', 'connection', 'detail']);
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

/** Optional purpose changes preparation/packing, never the meaning of a pass.
 * Sparse detail remains frame-only evidence; motion requires a real timeline. */
export function validateDirectorEvidencePurpose({ kind, purpose, frameTimes } = {}) {
  if (purpose !== undefined && (!DIRECTOR_EVIDENCE_PURPOSES.includes(purpose) || !['frames', 'temporal'].includes(kind))
    || frameTimes !== undefined && (kind !== 'frames' || purpose === undefined || !Array.isArray(frameTimes) || !frameTimes.length || frameTimes.length > 8
      || frameTimes.some((time, index) => !Number.isFinite(time) || time < 0 || index > 0 && time <= frameTimes[index - 1])))
    throw fail(400, 'Choose a visual evidence purpose and one to eight distinct ascending frame times only for purpose-specific frame detail.');
  return { ...(purpose === undefined ? {} : { purpose }), ...(frameTimes === undefined ? {} : { frameTimes: [...frameTimes] }) };
}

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
  const nativeProfile = actor => {
    const native = actor?.kind === 'native-subscription' ? sanitizeMcpActor(actor) : null;
    return native?.provider === 'codex' ? native.evidenceProfile : null;
  };
  const capabilities = actor => ({ pixels: 'unverified', temporal: 'unverified', audio: 'unverified', audiovisual: 'unverified',
    ...(nativeProfile(actor) ? { pixels: 'verified', temporal: nativeProfile(actor) === NATIVE_CODEX_EVIDENCE_PROFILES.ordered ? 'verified' : 'unverified',
      nativeTransportProfile: nativeProfile(actor) }
      : actor?.provider && actor.kind !== 'native-subscription' && actor.provider !== 'codex' && verified[actor.provider] ? verified[actor.provider] : {}),
    methodVersion: DIRECTOR_EVIDENCE_METHOD,
    limits: { temporalFramesPerPart: 16, temporalColumns: 4, temporalCellWidth: 320, audioSecondsPerPart: 30 },
    purposePreparation: {
      identity: { kind: 'frames', maximumFrames: 8, frameWidthLimit: 2048, scope: 'exact-decoded-frame-instants-only',
        comparison: 'Use shared reference, current detail and applicable prior detail together. A detail image never establishes all intervening frames.' },
      event: { kind: 'temporal', framesPerPart: 8, columns: 2, cellWidth: 640, scope: 'every-decoded-frame-in-selected-range',
        detail: 'Read a smaller exact interval or full owned frame for unclear action. Unselected intervals remain uninspected.' },
      connection: { kind: 'temporal', framesPerPart: 8, columns: 2, cellWidth: 640, scope: 'every-decoded-frame-in-selected-range',
        comparison: 'Compare the actual prior end and current start with story/state context. End/start evidence is not inspection of both complete scenes.' },
      detail: { kind: 'frames', maximumFrames: 8, frameWidthLimit: 2048, scope: 'exact-decoded-frame-instants-only' },
      legacy: 'Without a purpose, the retained full-frame 16-by-320 sheet contract is unchanged.' },
    notes: 'Perception is client-declared. Sample frames are pixels only. Temporal material retains every decoded frame and PTS in the requested range; it is not native video playback. Audio consumption requires separate evidence.',
    audioReviewFallback: {
      scope: 'Existing supported analysis within the current sound-review request and declared tool permissions; no analysis is started by this capability read.',
      readReference: { toolName: 'awiw_app_director_film_get', stillRequired: ['projectId'] },
      availability: 'workflow.audio.available describes current saved-render measurements. Read workflow.audio.analysis independently: candidate ASR can be available before a saved render, even when audio.available is false.',
      nextAction: 'If direct audio is unsupported or was not actually received, choose one ready workflow.audio.analysis.rangePage.items[].startOptions entry for the exact current source/range. Call awiw_app_director_audio_analysis_start once, then recover that same request with awiw_app_director_audio_analysis_get. Compare planned words and investigate returned suspicions with audio_analysis_review; do not end supported review solely because native audio was not consumed.',
      measurement: 'Use only current owner-returned exact audio_measure arguments. Candidate measurements can be unavailable before a saved render; this does not make available ASR unavailable or prove a defective file.',
      actualListeningVerified: false, analysisIsListening: false, canSupplyCreativePass: false,
      limitations: 'ASR can hallucinate or miss speech. It does not verify effects, music, performance, sound quality or audiovisual synchronization. Preserve unsupported observations without inventing a pass, installing a model or requiring user listening.' },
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
  async function prepareInner({ environmentId, source, sourceRevision, range, kind, purpose, frameTimes }) {
    if (source?.kind === 'scene-connection') return prepareConnection({ environmentId, source, sourceRevision, range, kind, purpose, frameTimes });
    validateDirectorEvidencePurpose({ kind, purpose, frameTimes });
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
    if (kind === 'frames' && purpose) {
      if (typeof media.temporalIndex !== 'function' || typeof media.frameSheet !== 'function') throw fail(503, 'Exact indexed detail frames are unavailable.');
      const index = await decodedIndex(environmentId, source, info.sourceRevision);
      const end = Math.max(selected.start, selected.end - 1 / info.measurement.fps);
      const requestedTimes = frameTimes || [...new Set([selected.start, (selected.start + end) / 2, end])];
      if (requestedTimes.some(time => time < selected.start || time >= selected.end)) throw fail(400, 'Keep detail frame times inside the exact half-open requested range.');
      const points = [];
      for (const requestedTime of requestedTimes) {
        const frame = index.frames.find((frame, at) => frame.time <= requestedTime
          && (index.frames[at + 1]?.time ?? info.measurement.duration) > requestedTime);
        if (!frame) throw fail(422, 'No exact decoded frame covers the requested detail instant.');
        const prior = points.find(point => point.frame.index === frame.index);
        if (prior) prior.requestedTimes.push(requestedTime); else points.push({ frame, requestedTimes: [requestedTime] });
      }
      for (const { frame, requestedTimes } of points) part({ modality: 'pixels', purpose, frameIndices: [frame.index], times: [frame.time], pts: [frame.pts], requestedTimes,
        packing: { columns: 1, cellWidth: Math.max(64, Math.min(2048, info.measurement.width)), labelHeight: 0, order: 'row-major' },
        reviewScope: { coverage: 'single-decoded-frame', intervalCoverage: false, originalWidth: info.measurement.width, originalHeight: info.measurement.height,
          frameWidthLimit: 2048, scale: info.measurement.width < 64 ? 'small-source-upscaled-to-owner-minimum' : info.measurement.width > 2048 ? 'bounded-downscale' : 'original-width',
          perceptionVerified: false } });
      base.limitations.push('Exact indexed detail images preserve the owned frame up to 2048 pixels wide and are not shrunk into 320-pixel tiles. These points cannot rule out omitted events or brief changes between them.');
    } else if (kind === 'frames') {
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
      const index = await decodedIndex(environmentId, source, info.sourceRevision);
      const frames = index.frames.filter((frame, i) => frame.time < selected.end
        && (index.frames[i + 1]?.time ?? info.measurement.duration) > selected.start);
      if (!frames.length) throw fail(422, 'There are no decoded frames in the selected evidence range.');
      const framesPerPart = purpose ? 8 : 16, columns = purpose ? 2 : 4, cellWidth = purpose ? 640 : 320;
      for (let offset = 0; offset < frames.length; offset += framesPerPart) {
        const page = frames.slice(offset, offset + framesPerPart);
        part({ modality: 'ordered-temporal-pixels', frameIndices: page.map(frame => frame.index),
          times: page.map(frame => frame.time), pts: page.map(frame => frame.pts),
          ...(purpose ? { purpose, reviewScope: { coverage: 'every-decoded-frame-in-selected-range', range: copy(selected),
            unselectedIntervalsInspected: false, perceptionVerified: false } } : {}),
          packing: { columns, cellWidth, labelHeight: 24, order: 'row-major' } });
      }
      base.fullFrameCoverage = true;
      base.limitations.push('Chronological labelled contact sheets are a spatial encoding of time, not native playback. Inspect every part and request full-size frame evidence for details; do not infer audio or lipsync from silent sheets.');
      if (purpose) base.limitations.push('Purpose-specific preparation retains every native decoded frame only in this exact interval. It does not establish events, identity stability or continuity outside the selected interval.');
    }
    const current = await probe(environmentId, source, info.sourceRevision);
    if (digest(current.measurement) !== digest(info.measurement)) throw fail(409, 'The source measurement changed while evidence was prepared.');
    return { ...base, manifestFingerprint: digest(base) };
  }

  async function decodedIndex(environmentId, source, sourceRevision) {
    const index = await media.temporalIndex(environmentId, { source, sourceRevision });
    if (revisionOf(index) !== sourceRevision || index.fullFrameCoverage !== true || !Array.isArray(index.frames) || !index.frames.length)
      throw fail(409, 'No complete revision-pinned decoded frame index is available.');
    if (index.frames.some((frame, i) => frame.index !== i || !Number.isFinite(frame.time) || frame.time < 0
      || !Number.isFinite(frame.pts) || i && frame.time <= index.frames[i - 1].time))
      throw fail(422, 'The decoded sequence has missing identities or ambiguous timestamps; temporal evidence is unavailable.');
    return index;
  }

  function connectionSource(source, sourceRevision) {
    if (!source || source.kind !== 'scene-connection' || Object.keys(source).some(key => !['kind', 'left', 'right'].includes(key))
      || sourceRevision !== digest(source)) throw fail(400, 'Use an exact server-pinned scene connection source pair.');
    for (const side of ['left', 'right']) {
      const value = source[side];
      if (!value || Object.keys(value).some(key => !['source', 'sourceRevision', 'range'].includes(key)) || !knownSource(value.source)
        || !sha(value.sourceRevision) || !Number.isFinite(value.range?.start) || !Number.isFinite(value.range?.end)
        || value.range.start < 0 || value.range.end <= value.range.start || value.range.end - value.range.start > 5 + DIRECTOR_EVIDENCE_TIME_PRECISION)
        throw fail(400, 'Choose bounded exact end/start windows from the two owned scenes.');
    }
    return source.left.range.end - source.left.range.start + source.right.range.end - source.right.range.start;
  }

  async function prepareConnection({ environmentId, source, sourceRevision, range, kind, purpose, frameTimes }) {
    const duration = connectionSource(source, sourceRevision), expectedRange = { start: 0, end: duration };
    if (typeof environmentId !== 'string' || kind !== 'temporal' || purpose !== undefined && purpose !== 'connection'
      || frameTimes !== undefined || range !== undefined && digest(range) !== digest(expectedRange))
      throw fail(400, 'Scene connection evidence covers both exact bounded windows in chronological left/right order, not an arbitrary virtual subrange.');
    const children = {};
    for (const side of ['left', 'right']) children[side] = await prepareInner({ environmentId, ...source[side], kind: 'temporal', purpose: 'connection' });
    const leftDuration = source.left.range.end - source.left.range.start;
    const base = { schemaVersion: 1, methodVersion: DIRECTOR_EVIDENCE_METHOD, environmentId, source: copy(source), sourceRevision,
      kind: 'temporal', range: expectedRange, measurement: { width: Math.max(children.left.measurement.width, children.right.measurement.width),
        height: Math.max(children.left.measurement.height, children.right.measurement.height), duration,
        fps: children.right.measurement.fps, hasAudio: children.left.measurement.hasAudio || children.right.measurement.hasAudio },
      fullFrameCoverage: true, limitations: [
        'This virtual sequence is the exact prior end window followed by the current start window, not a rendered edit or either entire scene.',
        'Native frame indices, PTS and timestamps retain each side clock; virtualTimes identify display order only, not decoded final-render timing.',
        'Inspect both sides with the story/state context. A cut label or these windows cannot establish unseen action, audio quality, completed edit sync or whole-scene integrity.'
      ], parts: [] };
    for (const side of ['left', 'right']) for (const child of children[side].parts) {
      const { index: childPartIndex, recipeDigest: childRecipeDigest, ...fields } = child;
      const part = { index: base.parts.length, ...fields, purpose: 'connection', connectionSide: side,
        childPartIndex, childRecipeDigest, virtualTimes: child.times.map(time => time - source[side].range.start + (side === 'right' ? leftDuration : 0)),
        ...(base.parts.length === 0 ? { connectionManifests: copy(children) } : {}) };
      part.recipeDigest = digest({ environmentId, source, sourceRevision, kind: 'temporal', range: expectedRange,
        methodVersion: DIRECTOR_EVIDENCE_METHOD, ...part });
      base.parts.push(part);
    }
    await verifyConnectionSources(environmentId, source, children);
    return { ...base, manifestFingerprint: digest(base) };
  }

  async function verifyConnectionSources(environmentId, source, children) {
    for (const side of ['left', 'right']) {
      const value = await probe(environmentId, source[side].source, source[side].sourceRevision);
      if (digest(value.measurement) !== digest(children[side].measurement)) throw fail(409, 'A scene connection source measurement changed.');
    }
  }

  async function readConnection(manifest, part) {
    const duration = connectionSource(manifest.source, manifest.sourceRevision);
    if (digest(manifest.range) !== digest({ start: 0, end: duration }) || manifest.kind !== 'temporal'
      || manifest.fullFrameCoverage !== true || !['left', 'right'].includes(part.connectionSide))
      throw fail(409, 'The retained scene connection range or side changed.');
    const children = manifest.parts[0].connectionManifests, side = part.connectionSide, child = children?.[side];
    if (['left', 'right'].some(key => !children?.[key] || children[key].kind !== 'temporal' || children[key].fullFrameCoverage !== true
      || children[key].environmentId !== manifest.environmentId || children[key].sourceRevision !== manifest.source[key].sourceRevision
      || digest(children[key].source) !== digest(manifest.source[key].source) || digest(children[key].requestedRange ?? children[key].range) !== digest(manifest.source[key].range)
      || !Array.isArray(children[key].parts) || !children[key].parts.length || digest(definition(children[key])) !== children[key].manifestFingerprint))
      throw fail(409, 'The scene connection part does not match its exact source-window manifest.');
    const flattened = ['left', 'right'].flatMap(key => children[key].parts.map((row, index) => ({ side: key, index, part: row })));
    if (flattened.length !== manifest.parts.length || flattened.some((expected, at) => {
      const actual = manifest.parts[at];
      const offset = expected.side === 'right' ? manifest.source.left.range.end - manifest.source.left.range.start : 0;
      const virtualTimes = expected.part.times.map(time => time - manifest.source[expected.side].range.start + offset);
      return actual.index !== at || actual.connectionSide !== expected.side || actual.childPartIndex !== expected.index
        || actual.childRecipeDigest !== expected.part.recipeDigest || digest(actual.virtualTimes) !== digest(virtualTimes)
        || ['frameIndices', 'times', 'pts', 'packing'].some(key => digest(actual[key]) !== digest(expected.part[key]));
    })) throw fail(409, 'Both connection windows must retain every exact child part in left/right order.');
    await verifyConnectionSources(manifest.environmentId, manifest.source, children);
    const response = await readInner(child, part.childPartIndex), image = response.content[0], input = Buffer.from(image.data, 'base64');
    if (image.type !== 'image') throw fail(409, 'Scene connection material must retain actual ordered image evidence.');
    const meta = await sharp(input).metadata(), height = meta.height + 28;
    const svg = `<svg width="${meta.width}" height="28"><rect width="100%" height="100%" fill="#121a22"/><text x="10" y="19" fill="#fff" font-family="sans-serif" font-size="15">${side === 'left' ? 'LEFT - prior scene end' : 'RIGHT - current scene start'} | native source clock below</text></svg>`;
    const bytes = await sharp({ create: { width: meta.width, height, channels: 3, background: '#121a22' } }).composite([
      { input: Buffer.from(svg), left: 0, top: 0 }, { input, left: 0, top: 28 }]).jpeg({ quality: 94 }).toBuffer();
    if (bytes.length > 2_500_000) throw fail(413, 'This connection part exceeds the bounded native media response.');
    await verifyConnectionSources(manifest.environmentId, manifest.source, children);
    const issued = { ...part, mediaDigest: createHash('sha256').update(bytes).digest('hex'), mimeType: 'image/jpeg', bytes: bytes.length, width: meta.width, height };
    return { part: issued, sourceRevision: manifest.sourceRevision, content: [{ type: 'image', mimeType: 'image/jpeg', data: bytes.toString('base64') }] };
  }

  const read = (manifest, partIndex) => directorTimingRun('evidence-read', {}, () => readInner(manifest, partIndex));
  async function readInner(manifest, partIndex) {
    if (manifest?.methodVersion !== DIRECTOR_EVIDENCE_METHOD || digest(definition(manifest)) !== manifest.manifestFingerprint
      || !Number.isSafeInteger(partIndex) || partIndex < 0 || partIndex >= manifest.parts.length)
      throw fail(409, 'Use an unchanged owned evidence manifest and exact part index.');
    const part = manifest.parts[partIndex];
    if (manifest.source?.kind === 'scene-connection') return readConnection(manifest, part);
    await probe(manifest.environmentId, manifest.source, manifest.sourceRevision);
    const request = { source: manifest.source, sourceRevision: manifest.sourceRevision };
    let bytes, mimeType, dimensions;
    if (manifest.kind === 'temporal' || manifest.kind === 'frames' && part.purpose) {
      const sheet = await media.frameSheet(manifest.environmentId, { ...request, frameIndices: part.frameIndices,
        columns: part.packing.columns, cellWidth: part.packing.cellWidth });
      if (revisionOf(sheet) !== manifest.sourceRevision || digest(sheet.frameIndices) !== digest(part.frameIndices)
        || !Number.isSafeInteger(sheet.cellHeight) || sheet.cellHeight < 1 || sheet.cellWidth !== part.packing.cellWidth
        || sheet.columns !== part.packing.columns || sheet.width !== sheet.cellWidth * sheet.columns
        || sheet.height !== sheet.cellHeight * Math.ceil(part.frameIndices.length / sheet.columns))
        throw fail(409, 'The returned sheet does not match the exact decoded-frame part.');
      if (manifest.kind === 'frames') {
        bytes = await sharp(Buffer.from(sheet.data, 'base64')).jpeg({ quality: 94 }).toBuffer();
        mimeType = 'image/jpeg'; dimensions = { width: sheet.width, height: sheet.height };
      } else {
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
      }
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
