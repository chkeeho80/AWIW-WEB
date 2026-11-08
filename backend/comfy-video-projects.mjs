import { randomUUID, randomInt } from 'node:crypto';
import { mkdir, readdir, rename, writeFile, unlink, lstat, realpath, open } from 'node:fs/promises';
import { join } from 'node:path';
import { normalizeAudioTrack, isAudioSourceRevision } from './comfy-video-audio-track.mjs';
import { captureComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { encodeVideoProjectStartup, readVideoProjectStartup, stripVideoProjectStartup } from './comfy-video-project-startup.mjs';
import {
  videoRecordDigest as digest, videoProjectAuthoringFingerprint as authoringFingerprint,
  savedVideoFile as videoFile, videoTrimRange as trimRange,
  isGeneratedVideoOutput,
  videoSceneAdmissionFingerprint as directorSceneAdmission,
  videoSceneInspectionFingerprint as inspectionSceneFingerprint,
  videoCandidateInspectionFingerprint as inspectionCandidateFingerprint,
} from './comfy-video-project-records.mjs';
import { h3RelayDeliveryReceipt } from './comfy-h3-relay-workflow.mjs';
import { videoTakeDuration } from './comfy-video-take-duration.mjs';
import { normalizeH3ContextWindowsShape } from './comfy-video-context-windows.mjs';
import { createExternalDirectorVideoBridge, validateExternalDirectorVideoMetadata,
  assertExternalDirectorVideoOwner, assertExternalDirectorVideoReservation, assertOrdinaryVideoMutation, externalDirectorVideoSceneDigest } from './comfy-video-director-external.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
// Private Director children retain execution receipts, not user saved-work slots.
const countsAsSavedWork = project => !project.deletedAt && !project.externalDirector;
const clone = value => structuredClone(value);
const now = () => new Date().toISOString();
const ACTIVE = new Set(['queued', 'running']);
const RUNNING = new Set(['running', 'stopping']);
const TERMINAL = new Set(['complete', 'failed', 'canceled', 'interrupted']);
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PROJECT_FILE = /^[a-f0-9-]{36}\.json$/;
const MAX_SCENES = 96, MAX_CLIPS = 500, MAX_CLIP_NAMES = 1000, MAX_HIDDEN_JOBS = 2000, MAX_CANDIDATES = 40, MAX_PROJECTS = 300, MAX_BYTES = 32 * 1024 * 1024;
const SETTINGS = new Set(['recipeId', 'mode', 'prompt', 'negativePrompt', 'width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg', 'memoryMode', 'generateAudio', 'models', 'loras', 'sourceId', 'lastSourceId', 'guideSourceId', 'referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds', 'refImageSize', 'samplingProfileId', 'decodingProfileId', 'output', 'contextWindows']);
const FORMATS = new Set(['mp4', 'webm', 'avi', 'webp']);
function autoRelease(value = true) {
  if (typeof value !== 'boolean') throw fail(400, 'Choose whether to release memory after generation.');
  return value;
}
function saveKind(value = 'auto') {
  if (!['auto', 'manual'].includes(value)) throw fail(400, 'Choose automatic or manual work saving.');
  return value;
}
function identifier(value, label) {
  if (typeof value !== 'string' || !ID.test(value)) throw fail(400, `Choose a valid ${label}.`);
  return value;
}
function label(value, fallback, limit = 160) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw fail(400, 'The project or scene name is invalid.');
  return value.trim() || fallback;
}
function settings(value = {}) {
  if (!plain(value) || Object.keys(value).some(key => !SETTINGS.has(key))) throw fail(400, 'Provide scene generation settings, without a graph or job.');
  if (JSON.stringify(value).length > 96000) throw fail(413, 'The scene settings are too large.');
  normalizeH3ContextWindowsShape(value.contextWindows);
  for (const key of ['recipeId', 'mode', 'prompt', 'negativePrompt', 'memoryMode', 'sourceId', 'lastSourceId', 'guideSourceId', 'samplingProfileId']) {
    if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > (['prompt', 'negativePrompt'].includes(key) ? 24000 : 256))) throw fail(400, `The scene ${key} is invalid.`);
  }
  if (value.refImageSize !== undefined && !['match', 'max'].includes(value.refImageSize)) throw fail(400, 'Choose a supported reference image size.');
  if (value.decodingProfileId !== undefined && !['standard', 'lightvae-lite-int8'].includes(value.decodingProfileId)) throw fail(400, 'Choose a supported video decoding profile.');
  for (const [field, maximum] of [['referenceSourceIds', 9], ['referenceVideoSourceIds', 3], ['referenceAudioSourceIds', 3]]) {
    if (value[field] !== undefined && (!Array.isArray(value[field]) || value[field].length > maximum || new Set(value[field]).size !== value[field].length || value[field].some(id => typeof id !== 'string' || !ID.test(id)))) throw fail(400, 'Choose valid saved image, video and audio reference sources.');
  }
  const references = ['referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds'].flatMap(field => value[field] ?? []);
  if (references.length > 12 || new Set(references).size !== references.length) throw fail(400, 'Choose at most twelve different reference files.');
  for (const key of ['width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg']) {
    if (value[key] !== undefined && (!Number.isFinite(value[key]) || value[key] < 0 || value[key] > Number.MAX_SAFE_INTEGER)) throw fail(400, `The scene ${key} is invalid.`);
  }
  for (const key of ['models', 'output']) if (value[key] !== undefined && !plain(value[key])) throw fail(400, `The scene ${key} must be an object.`);
  if (value.generateAudio !== undefined && typeof value.generateAudio !== 'boolean') throw fail(400, 'Choose whether to generate audio for this scene.');
  if (value.models && Object.entries(value.models).some(([key, item]) => !['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae', 'videoDecoder'].includes(key) || typeof item !== 'string' || item.length > 2048)) throw fail(400, 'The scene model choices are invalid.');
  if (value.output && Object.entries(value.output).some(([key, item]) => key === 'folder' ? typeof item !== 'string' || item.length > 2048 : key === 'embedWorkflow' ? typeof item !== 'boolean' : key === 'format' ? !FORMATS.has(item) : true)) throw fail(400, 'The scene output settings are invalid.');
  if (value.loras !== undefined && (!Array.isArray(value.loras) || value.loras.length > 16 || value.loras.some(row => !plain(row)
    || Object.keys(row).some(key => !['name', 'strengthModel', 'strengthClip', 'phase'].includes(key))
    || typeof row.name !== 'string' || !row.name || row.name.length > 2048
    || ['strengthModel', 'strengthClip'].some(key => row[key] !== undefined && (!Number.isFinite(row[key]) || Math.abs(row[key]) > 10))
    || row.phase !== undefined && !['both', 'high', 'low'].includes(row.phase)))) throw fail(400, 'The scene LoRA settings are invalid.');
  return clone(value);
}
function candidateFor(scene) {
  const candidate = scene.candidates.find(item => item.promptId === scene.selectedCandidateId);
  if (!candidate || candidate.status !== 'complete') throw fail(409, `Generate or select a completed video for ${scene.name}.`);
  return candidate;
}
const qualityFail = message => Object.assign(fail(409, message), { code: 'director_take_verification_required' });
function inspectionFailureDiagnostics(error) {
  const diagnostics = {};
  for (const key of ['boundaryInspectionAttempts', 'takeInspectionAttempts']) {
    if (!Array.isArray(error?.[key]) || !error[key].length) continue;
    diagnostics[key] = error[key].slice(0, 2).filter(item => plain(item) && [1, 2].includes(item.attempt)).map(item => {
      const row = { attempt: item.attempt };
      if (item.raw !== undefined) {
        let serialized;
        try { serialized = JSON.stringify(item.raw); } catch {}
        row.raw = typeof serialized === 'string' && serialized.length <= 16384 && !serialized.includes('data:image/') && !Object.hasOwn(item.raw || {}, 'messages')
          ? JSON.parse(serialized) : { omitted: 'Unbounded output or image/message payload omitted from diagnostics.' };
      }
      if (plain(item.error)) row.error = { code: String(item.error.code || 'Error').slice(0, 128), message: String(item.error.message || '').slice(0, 500) };
      return row;
    });
  }
  return diagnostics;
}
function relayPredecessor(project, scene) {
  // Ordinary sequences bind history to recorded media, without issuing a
  // visual verdict or borrowing the legacy Director inspector's authority.
  const current = project.scenes.find(item => item.id === scene.id), continuation = current?.continuation;
  if (!continuation || current.renderer?.mode !== 'continue') throw fail(409, 'Choose the current owned preceding take for Relay continuity.');
  const clip = continuation.timelineId ? project.timeline.find(item => item.id === continuation.timelineId) : null;
  const source = continuation.sceneId ? project.scenes.find(item => item.id === continuation.sceneId) : null;
  const candidate = source ? candidateFor(source) : project.scenes.flatMap(item => item.candidates).find(item => item.promptId === clip?.source?.promptId);
  if (!candidate || candidate.status !== 'complete' || candidate.outputsFinalized === false || (!source && (!clip || clip.source.kind !== 'job')))
    throw fail(409, 'Relay continuity needs a completed recorded preceding take.');
  const { fileIndex } = videoFile(candidate), owner = candidate.environmentId || project.environmentId;
  if (clip && (clip.source.fileIndex !== fileIndex || (clip.source.environmentId || project.environmentId) !== owner))
    throw fail(409, 'The Relay timeline source does not match its owned recorded take.');
  return { owner, trim: trimRange(source || clip, videoTakeDuration(candidate)),
    value: source ? { promptId: candidate.promptId, fileIndex } : { source: clone(clip.source), ...(clip.sourceInfo?.revision ? { sourceRevision: clip.sourceInfo.revision } : {}) },
    fingerprint: digest({ scene: inspectionSceneFingerprint(current), candidate: inspectionCandidateFingerprint(candidate),
      ...(source ? { selected: source.selectedCandidateId, trim: trimRange(source) }
        : { clip: { id: clip.id, source: clip.source, sourceRevision: clip.sourceInfo?.revision, ...trimRange(clip) } }) }) };
}
function relayPrerequisiteFingerprint(project, scene) {
  try { return relayPredecessor(project, scene).fingerprint; } catch { return undefined; }
}
function applyContinuationFrame(settings, continuation, sourceId) {
  if (!continuation.target) { Object.assign(settings, { mode: 'image', sourceId }); return; }
  if (settings.recipeId !== 'minimax-h3-ref2va' || settings.mode && settings.mode !== 'reference') throw fail(400, 'Frame-guided reference continuity needs the H3 reference profile.');
  settings.mode = 'reference';
  if (continuation.target === 'guide') {
    settings.guideSourceId = sourceId;
    // Ref2VA still requires a picture reference. With no explicit identity
    // reference, use the actual displayed endpoint rather than an old opening.
    if (Array.isArray(settings.referenceSourceIds) && !settings.referenceSourceIds.length) settings.referenceSourceIds.push(sourceId);
  }
  else {
    if (!Array.isArray(settings.referenceSourceIds) || settings.referenceSourceIds.length >= 9) throw fail(400, 'Keep a reference slot available for the preceding displayed frame.');
    settings.referenceSourceIds.push(sourceId);
    settings.prompt += `\nDisplayed previous state: <Picture ${settings.referenceSourceIds.length}> is the preceding shot's last displayed frame. Preserve the observed actor identities, facing/travel, scene layout and existing prop state while using ${settings.guideSourceId ? 'the planned opening guide' : 'the requested new viewpoint'} for this intentional composition cut. Do not reset an ongoing action or create an absent prop.`;
  }
}
function normalizeJob(job, environmentId) {
  const value = job?.job || job;
  if (!plain(value) || typeof value.promptId !== 'string' || (value.environmentId && value.environmentId !== environmentId) || (value.origin && value.origin !== 'composer-video')) throw fail(409, 'This video job does not belong to the project environment.');
  identifier(value.promptId, 'video job');
  return clone(value);
}
function timelineSource(value) {
  if (!plain(value)) throw fail(400, 'Choose a recorded clip source.');
  if (value.kind === 'job' && Object.keys(value).every(key => ['kind', 'promptId', 'fileIndex', 'environmentId'].includes(key))) {
    const promptId = identifier(value.promptId, 'video job'), fileIndex = value.fileIndex;
    if (!Number.isSafeInteger(fileIndex) || fileIndex < 0 || fileIndex > 4096) throw fail(400, 'Choose a recorded video file.');
    return { kind: 'job', promptId, fileIndex, ...(value.environmentId === undefined ? {} : { environmentId: identifier(value.environmentId, 'clip environment') }) };
  }
  if (value.kind === 'asset' && Object.keys(value).every(key => ['kind', 'assetId'].includes(key))) return { kind: 'asset', assetId: identifier(value.assetId, 'video asset') };
  throw fail(400, 'Choose a recorded video job or asset; paths and URLs are not accepted.');
}
const sourceKey = source => JSON.stringify(source);
function clipNames(value) {
  if (!Array.isArray(value) || value.length > MAX_CLIP_NAMES) throw fail(400, `A project can name up to ${MAX_CLIP_NAMES} clip sources.`);
  const seen = new Set();
  return value.map(row => {
    if (!plain(row) || Object.keys(row).some(key => !['source', 'name'].includes(key))) throw fail(400, 'Provide a clip source and its display name.');
    const source = timelineSource(row.source), key = sourceKey(source);
    if (seen.has(key)) throw fail(400, 'Each clip source can have only one display name.');
    seen.add(key);
    if (typeof row.name !== 'string' || row.name.length > 160 || !row.name.trim() || /[\x00-\x1f\x7f]/.test(row.name)) throw fail(400, 'Use a clip name between 1 and 160 characters without control characters.');
    return { source, name: row.name.trim() };
  });
}
function applyClipNames(project) {
  const names = new Map(project.clipNames.map(row => [sourceKey(row.source), row.name]));
  for (const item of [...project.clips, ...project.timeline]) {
    const name = names.get(sourceKey(item.source)); if (name !== undefined) item.name = name;
  }
}
function hiddenJobIds(value) {
  if (!Array.isArray(value) || value.length > MAX_HIDDEN_JOBS) throw fail(400, `A project can hide up to ${MAX_HIDDEN_JOBS} history clips.`);
  const seen = new Set();
  return value.map(value => {
    const id = identifier(value, 'hidden video job');
    if (seen.has(id)) throw fail(400, 'Hidden video job IDs must be unique.');
    seen.add(id); return id;
  });
}
function sourceInfo(value = {}) {
  return Object.fromEntries(['duration', 'width', 'height', 'fps', 'hasAudio', 'filename', 'mimeType', 'url', 'revision'].filter(key => value[key] !== undefined).map(key => [key, clone(value[key])]));
}

// The saved-work list needs actual media without opening or refreshing every
// project. Project input references are deliberately not a result preview.
export function videoProjectRecentPreview(project, exports = project?.exports || []) {
  const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
  const assetPreview = assetId => id(assetId) ? { type:'video', src:`/api/gallery/images/${encodeURIComponent(assetId)}/file`, poster:`/api/gallery/images/${encodeURIComponent(assetId)}/thumbnail`, assetId, provenance:'result' } : null;
  const recent = rows => [...rows].sort((a,b)=>String(b.finishedAt||b.createdAt||'').localeCompare(String(a.finishedAt||a.createdAt||'')));
  for (const record of recent(exports.filter(row=>row?.status==='complete'&&!row.deletedAt))) {
    if (record.saveStatus==='saved'&&record.outputAvailable!==false&&id(record.assetId)) return assetPreview(record.assetId);
    if (record.fileAvailable===false||!id(record.id)||!id(project?.environmentId)) continue;
    const prefix=`/api/comfy/environments/${encodeURIComponent(project.environmentId)}/video/project-exports/${encodeURIComponent(record.id)}`;
    const src=record.previewUrl===prefix+'/preview'?record.previewUrl:record.url===prefix+'/file'?record.url:'';
    if (src) return {type:'video',src,provenance:'result'};
  }
  const scenes=Array.isArray(project?.scenes)?project.scenes:[], selected=scenes.map(scene=>(scene.candidates||[]).find(row=>row.promptId===scene.selectedCandidateId)).filter(Boolean);
  const candidates=[...selected,...recent(scenes.flatMap(scene=>scene.candidates||[])).filter(row=>!selected.includes(row))];
  for (const candidate of candidates) {
    const environmentId=candidate.environmentId||project.environmentId;
    if (candidate.status!=='complete'||!id(candidate.promptId)||!id(environmentId)) continue;
    const files=Array.isArray(candidate.files)?candidate.files:[];
    const playable=files.map((file,index)=>({file,index})).filter(({file})=>isGeneratedVideoOutput(file)&&file.role!=='download'&&/\.(?:mp4|webm|mov|avi)$/i.test(file.filename||'')&&(!file.mimeType||file.mimeType.startsWith('video/')));
    const chosen=playable.find(({file})=>file.role==='preview')||playable[0];if(!chosen)continue;
    const index=Number.isInteger(chosen.file.index)?chosen.file.index:chosen.index;
    const expected=`/api/comfy/environments/${encodeURIComponent(environmentId)}/output?${new URLSearchParams({promptId:candidate.promptId,index:String(index)})}`;
    if(chosen.file.url!==expected)continue;
    const registration=candidate.assetRegistrations?.[index],assetId=registration?.assetId;
    return {type:'video',src:expected,...(id(assetId)?{assetId,poster:`/api/gallery/images/${encodeURIComponent(assetId)}/thumbnail`}:{}),provenance:'result'};
  }
  // Imported video clips are the saved work's actual media, rather than the
  // still-image references used as generation inputs.
  for (const clip of [...(project?.timeline||[]),...(project?.clips||[])]) {
    const source=clip?.source,info=clip?.sourceInfo,environmentId=project.environmentId;
    if(!id(environmentId)||!info||!(info.mimeType?.startsWith('video/')||/\.(?:mp4|webm|mov|avi)$/i.test(info.filename||'')))continue;
    const suffix=source?.kind==='asset'&&id(source.assetId)?`asset/${encodeURIComponent(source.assetId)}`:source?.kind==='job'&&id(source.promptId)&&Number.isInteger(source.fileIndex)&&source.fileIndex>=0?`job/${encodeURIComponent(source.promptId)}/${source.fileIndex}`:'';
    const expected=`/api/comfy/environments/${encodeURIComponent(environmentId)}/video/project-sources/${suffix}/file`;
    if(suffix&&info.url===expected)return {type:'video',src:expected,...(source.kind==='asset'?{assetId:source.assetId,poster:`/api/gallery/images/${encodeURIComponent(source.assetId)}/thumbnail`}:{}),provenance:source.kind==='asset'?'source':'result'};
  }
  return null;
}
function audioSourceInfo(value) {
  if (!plain(value) || !Number.isFinite(value.duration) || value.duration <= 0 || value.duration > 3600
    || typeof value.filename !== 'string' || !value.filename || value.filename.length > 2048 || /[\x00-\x1f\x7f]/.test(value.filename)
    || typeof value.mimeType !== 'string' || !/^audio\/[a-zA-Z0-9.+-]+$/.test(value.mimeType)
    || typeof value.url !== 'string' || !value.url.startsWith('/api/') || value.url.length > 4096 || /[\x00-\x1f\x7f]/.test(value.url)
    || !isAudioSourceRevision(value.revision)) throw fail(502, 'The audio source information could not be verified.');
  return Object.fromEntries(['duration', 'filename', 'mimeType', 'url', 'revision'].map(key => [key, value[key]]));
}
function legacyTimeline(project) {
  return project.scenes.flatMap(scene => {
    const candidate = scene.candidates.find(item => item.promptId === scene.selectedCandidateId && item.status === 'complete');
    if (!candidate) return [];
    let recorded; try { recorded = videoFile(candidate); } catch { return []; }
    return [{ id: randomUUID(), name: scene.name, source: { kind: 'job', promptId: candidate.promptId, fileIndex: recorded.fileIndex }, ...trimRange(scene), sourceInfo: sourceInfo(recorded.file) }];
  });
}
function checkTimelinePlans(project) {
  for (const scene of project.scenes) if (scene.continuation?.timelineId && !project.timeline.some(item => item.id === scene.continuation.timelineId)) throw fail(409, `The continuation for ${scene.name} needs its timeline clip. Choose another source or clear the continuation first.`);
}
function active(project) { return RUNNING.has(project.run?.status) || project.exports.some(item => item.status === 'exporting'); }
function numberTakes(scene) {
  const seen = new Set(); let next = 1;
  for (const candidate of scene.candidates) {
    if (!Number.isSafeInteger(candidate.takeNumber) || candidate.takeNumber < 1 || candidate.takeNumber >= Number.MAX_SAFE_INTEGER || seen.has(candidate.takeNumber)) candidate.takeNumber = next;
    seen.add(candidate.takeNumber); next = Math.max(next, candidate.takeNumber + 1);
  }
  scene.nextTakeNumber = Math.max(Number.isSafeInteger(scene.nextTakeNumber) && scene.nextTakeNumber > 0 ? scene.nextTakeNumber : 1, next);
  return scene;
}
function appendTake(scene, candidate) {
  numberTakes(scene);
  if (scene.nextTakeNumber >= Number.MAX_SAFE_INTEGER) throw fail(409, 'This scene has reached its take numbering limit.');
  candidate.takeNumber = scene.nextTakeNumber++; scene.candidates.push(candidate);
}

// Scene plans and generated takes are separate records: changing a plan never
// rewrites the settings or input dependency of an existing generated result.
export async function createComfyVideoProjects({
  directory, getEnvironment, generate, getJob, listJobs, cancelJob, media, sources,
  releaseMemory, prepareTakeInspection, prepareRelayHistory, validateUpscale,
  validateExecutionBinding, onActivity, assertModelNoticeAcknowledged,
  pollMs = 1500, persistRename = rename,
  loadDirectorVerification = () => import('./comfy-video-director-verification.mjs'),
  referenceMutation = task => task(),
}) {
  if (typeof referenceMutation !== 'function') throw new TypeError('Use the shared reference mutation guard.');
  await mkdir(directory, { recursive: true });
  if ((await lstat(directory)).isSymbolicLink()) throw fail(403, 'Video project storage must be a private directory.');
  const root = await realpath(directory);
  const projects = new Map(), deferredProjects = new Map(), locks = new Map(), workers = new Map(), pending = new Set(), directorInspectors = new Map();
  let closed = false, closing, loadingProjects;
  let directorVerificationAdapter, directorVerificationLoading;
  if (typeof loadDirectorVerification !== 'function') throw new TypeError('Use an internal Director verification loader.');
  async function ensureDirectorVerification() {
    if (!directorVerificationLoading) directorVerificationLoading = Promise.resolve().then(loadDirectorVerification).then(adapter => {
      const names = ['directorSemanticVerificationFingerprint', 'directorShotVerificationFingerprint',
        'directorTakeDirectionRevisionCurrent', 'directorTakeReconstructedNativePrompt'];
      if (names.some(name => typeof adapter?.[name] !== 'function')) throw fail(503, 'Director verification is unavailable. Saved video requirements have been preserved.');
      directorVerificationAdapter = Object.freeze(Object.fromEntries(names.map(name => [name, adapter[name]])));
      return directorVerificationAdapter;
    });
    return directorVerificationLoading;
  }
  function requiredDirectorVerification() {
    if (!directorVerificationAdapter) throw fail(503, 'Director verification is unavailable. Saved video requirements have been preserved.');
    return directorVerificationAdapter;
  }
  const directorSemanticVerificationFingerprint = (...args) => requiredDirectorVerification().directorSemanticVerificationFingerprint(...args);
  const directorShotVerificationFingerprint = (...args) => requiredDirectorVerification().directorShotVerificationFingerprint(...args);
  const directorTakeDirectionRevisionCurrent = (...args) => requiredDirectorVerification().directorTakeDirectionRevisionCurrent(...args);
  const directorTakeReconstructedNativePrompt = (...args) => requiredDirectorVerification().directorTakeReconstructedNativePrompt(...args);
  function takeApproved(project, candidate, trim) {
    const required = project.directorVerification;
    if (!required?.required) return true;
    const review = candidate?.qualityReview;
    const expected = required.project?.verificationMode === 'per-shot-v1'
      ? directorShotVerificationFingerprint(required.project, review?.shotId || trim?.id) : required.contextFingerprint;
    if (review?.status !== 'passed' || review.passed !== true || review.ownerId !== required.ownerId || !expected || review.contextFingerprint !== expected) return false;
    if (trim) {
      const end = trim.trimEnd ?? videoTakeDuration(candidate);
      if (review.displayedTrim?.start !== (trim.trimStart || 0) || !Number.isFinite(end) || Math.abs(review.displayedTrim?.end - end) > 1e-6) return false;
    }
    return true;
  }
  function inspectionEndpoint(project, candidate, trim) {
    if (!candidate || candidate.status !== 'complete' || !takeApproved(project, candidate, trim) || !/^[a-f0-9]{64}$/i.test(candidate.qualityReview?.sourceHashes?.takeRevision || '')) return undefined;
    return { candidateFingerprint: inspectionCandidateFingerprint(candidate), sourceRevision: candidate.qualityReview.sourceHashes.takeRevision,
      contextFingerprint: candidate.qualityReview.contextFingerprint, ...trimRange(trim, videoTakeDuration(candidate)) };
  }
  function inspectionPrerequisiteFingerprint(project, scene) {
    const shots = project.directorVerification?.project?.plan?.shots || [], index = shots.findIndex(shot => shot.id === scene.id);
    const preceding = index > 0 ? project.scenes.find(item => item.id === shots[index - 1].id) : null;
    const previous = preceding?.candidates.find(item => item.promptId === preceding.selectedCandidateId);
    const previousEndpoint = previous ? inspectionEndpoint(project, previous, preceding) : null;
    if (previous && !previousEndpoint) return undefined;
    let continuation = null;
    if (scene.continuation?.timelineId) {
      const clip = project.timeline.find(item => item.id === scene.continuation.timelineId);
      const candidate = project.scenes.flatMap(item => item.candidates).find(item => item.promptId === clip?.source?.promptId);
      const endpoint = clip && inspectionEndpoint(project, candidate, clip);
      if (!endpoint || clip.source.kind !== 'job' || videoFile(candidate).fileIndex !== clip.source.fileIndex
        || (clip.source.environmentId || project.environmentId) !== (candidate.environmentId || project.environmentId)
        || clip.sourceInfo?.revision !== endpoint.sourceRevision) return undefined;
      continuation = { timelineId: clip.id, source: clip.source, endpoint, target: scene.continuation.target };
    } else if (scene.continuation) {
      const source = project.scenes.find(item => item.id === scene.continuation.sceneId);
      const candidate = source?.candidates.find(item => item.promptId === source.selectedCandidateId);
      const endpoint = source && inspectionEndpoint(project, candidate, source);
      if (!endpoint) return undefined;
      continuation = { sceneId: source.id, endpoint, target: scene.continuation.target };
    }
    return digest({ previousEndpoint, continuation });
  }
  function reusableInspectionCandidate(project, scene, executionEnvironmentId) {
    const candidate = scene.candidates.at(-1), review = candidate?.qualityReview, admission = review?.inspectionAdmission;
    const pending = review?.status === 'pending', unfinished = pending && admission?.candidateFingerprint === undefined;
    // A completed job can arrive just before Stop, before the first pixel check
    // has bound its finalized outputs. Only its exact owned terminal run can
    // explain that missing fingerprint; the native result is checked below
    // before recording it and invoking the real inspector.
    const priorRun = pending && project.runs?.find(run => run.id === candidate?.runId);
    if (pending && (!priorRun || !['canceled', 'interrupted'].includes(priorRun.status)
      || priorRun.currentPromptId !== candidate.promptId || !priorRun.sceneIds?.includes(scene.id)
      || (priorRun.executionEnvironmentId || project.environmentId) !== executionEnvironmentId
      || priorRun.directorVerification?.ownerId !== project.directorVerification?.ownerId
      || priorRun.directorVerification?.contextFingerprint !== project.directorVerification?.contextFingerprint
      || digest({ binding: priorRun.executionBinding }) !== digest({ binding: candidate.executionBinding })
      || unfinished && (priorRun.phase !== 'generating' || candidate.outputsFinalized !== true))) return null;
    if (!project.directorVerification?.required || candidate?.status !== 'complete' || candidate.outputsFinalized === false || !['failed', 'pending'].includes(review?.status) || review.passed !== false
      || review.ownerId !== project.directorVerification.ownerId || review.contextFingerprint !== directorShotVerificationFingerprint(project.directorVerification.project, scene.id)
      || !Number.isInteger(review.attempt) || review.attempt < 1 || review.attempt > 3 || admission?.version !== 1
      || admission.videoProjectId !== project.id || admission.executionEnvironmentId !== executionEnvironmentId || candidate.environmentId !== executionEnvironmentId
      || admission.sceneFingerprint !== inspectionSceneFingerprint(scene) || !/^[a-f0-9]{64}$/.test(admission.prerequisiteFingerprint || '') || admission.prerequisiteFingerprint !== inspectionPrerequisiteFingerprint(project, scene)
      || !unfinished && admission.candidateFingerprint !== inspectionCandidateFingerprint(candidate) || !plain(admission.baseSettings)
      || admission.baseSettingsFingerprint !== digest(admission.baseSettings)
      || !candidate.files?.some(file => isGeneratedVideoOutput(file) && /\.mp4$/i.test(file?.filename || '') && (!file.mimeType || file.mimeType === 'video/mp4'))) return null;
    return clone(candidate);
  }

  const runOperation = fn => {
    if (closed) return Promise.reject(fail(503, 'Video projects are shutting down.'));
    const result = Promise.resolve().then(async () => {
      await ensureProjectsLoaded();
      if (closed) throw fail(503, 'Video projects are shutting down.');
      return fn();
    }); pending.add(result);
    result.then(() => pending.delete(result), () => pending.delete(result)); return result;
  };
  async function checkRoot() {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(directory) !== root) throw fail(403, 'Video project storage moved.');
  }
  function promptReferences(project) {
    const recorded = (promptId, environmentId) => [[environmentId || project.environmentId, promptId]];
    const source = value => value?.kind === 'job' ? recorded(value.promptId, value.environmentId) : [];
    return [
      ...project.scenes.flatMap(scene => scene.candidates.flatMap(candidate => [...recorded(candidate.promptId, candidate.environmentId), ...source(candidate.continuation?.source)])),
      ...[...project.timeline, ...project.clips, ...project.clipNames].flatMap(clip => source(clip.source)),
      ...project.exports.flatMap(record => (record.clips || []).flatMap(clip => clip.source ? source(clip.source) : clip.promptId ? recorded(clip.promptId, record.executionEnvironmentId) : [])),
      ...(project.run?.currentPromptId ? recorded(project.run.currentPromptId, project.run.executionEnvironmentId) : []),
    ];
  }
  function assetReferences(project) {
    return [
      ...project.timeline.filter(clip => clip.source.kind === 'asset').map(clip => clip.source.assetId),
      ...project.clips.filter(clip => clip.source.kind === 'asset').map(clip => clip.source.assetId),
      ...project.scenes.flatMap(scene => scene.candidates.flatMap(candidate => candidate.continuation?.source?.kind === 'asset' ? [candidate.continuation.source.assetId] : [])),
      ...project.exports.flatMap(record => (record.clips || []).flatMap(clip => clip.source?.kind === 'asset' ? [clip.source.assetId] : [])),
      ...(project.audioTrack?.source.kind === 'asset' ? [project.audioTrack.source.assetId] : []),
      ...project.exports.flatMap(record => record.audioTrack?.source.kind === 'asset' ? [record.audioTrack.source.assetId] : []),
    ];
  }
  function startupSummary(project) {
    return { projectId: project.id, environmentId: project.environmentId, savedWork: countsAsSavedWork(project),
      hasPending: ['queued','running','stopping','canceling','unknown'].includes(project.run?.status)
        || project.exports.some(record => ['exporting','canceling','unknown'].includes(record.status)),
      promptReferences: [...new Map(promptReferences(project).map(value => [JSON.stringify(value), value])).values()],
      assetIds: [...new Set(assetReferences(project))] };
  }
  async function write(project, { summary = startupSummary(project) } = {}) {
    return referenceMutation(async () => {
    await checkRoot();
    const text = encodeVideoProjectStartup(project, summary);
    if (Buffer.byteLength(text) > MAX_BYTES) throw fail(413, 'This project contains too much recorded job data. Create another project.');
    const path = join(root, project.id + '.json'), temporary = path + '.' + randomUUID() + '.tmp';
    const checkTarget = async () => {
      try { if ((await lstat(path)).isSymbolicLink()) throw fail(403, 'A saved video project must not be a symbolic link.'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    };
    try {
      await checkTarget(); await writeFile(temporary, text, { flag: 'wx' });
      // Windows scanners can briefly hold an otherwise valid saved file. Keep
      // its project lock and the same staged bytes until atomic replacement
      // succeeds; never delete or write through the previous saved receipt.
      await replaceAtomicFile(temporary, path, { rename: persistRename,
        beforeAttempt: async () => { await checkRoot(); await checkTarget(); } });
    }
    finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    });
  }
  async function loadSavedProject(filename, knownHeader = false) {
    const path = join(root, filename), info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) throw fail(403, 'A saved video project must be a regular private file.');
    if (info.size > MAX_BYTES) throw fail(503, 'A saved video project is too large to load safely.');
    let project;
    const handle = await open(path, 'r');
    try {
      const opened = await handle.stat();
      if (opened.ino !== info.ino || opened.dev !== info.dev || opened.size !== info.size || (await lstat(path)).isSymbolicLink()) throw fail(403, 'A saved video project changed while opening.');
      try { project = stripVideoProjectStartup(JSON.parse(await handle.readFile('utf8'))); }
      catch { throw fail(503, `The saved video project ${filename} could not be read. Its file has been preserved.`); }
    } finally { await handle.close(); }
    if (![1, 2].includes(project?.schemaVersion) || project.id + '.json' !== filename || !Array.isArray(project.scenes) || !Array.isArray(project.exports) || !Number.isSafeInteger(project.revision)) throw fail(503, `The saved video project ${filename} is invalid. Its file has been preserved.`);
    const original = clone(project);
    project.runs ||= [];
    if(project.influencer||project.workspace==='ai-influencer'){
      if(project.workspace!=='ai-influencer'||!plain(project.influencer)||project.influencer.version!==1||!ID.test(project.influencer.workId||'')||project.influencer.cutId!==undefined&&!ID.test(project.influencer.cutId)||Object.keys(project.influencer).some(key=>!['version','workId','cutId'].includes(key))||project.scenes.length!==1||project.musicVideo||project.directorVerification||project.externalDirector)throw fail(503,'The saved Influencer video origin is invalid. Its file has been preserved.');
    }
    if (project.externalDirector || project.workspace === 'director-external') {
      validateExternalDirectorVideoMetadata(project.externalDirector);
      if (project.workspace !== 'director-external' || project.scenes.length !== 1 || project.directorVerification)
        throw fail(503, 'The external Director child has invalid immutable scene ownership and has been preserved.');
      assertExternalDirectorVideoOwner(project, { workId: project.externalDirector.workId, operationId: project.externalDirector.operationId, fingerprint: project.externalDirector.fingerprint });
    }
    if (project.directorVerification && (!plain(project.directorVerification) || project.directorVerification.version !== 1 || project.directorVerification.required !== true
      || !ID.test(project.directorVerification.ownerId || '') || !/^[a-f0-9]{64}$/.test(project.directorVerification.contextFingerprint || '')
      || project.directorVerification.project?.id !== project.directorVerification.ownerId || project.directorVerification.project?.environmentId !== project.environmentId)) throw fail(503, `The saved video project ${filename} has invalid Director verification metadata. Its file has been preserved.`);
    if (project.directorVerification) await ensureDirectorVerification();
    try {
      project.saveKind = saveKind(project.saveKind);
      if (project.savedAt === undefined) project.savedAt = project.updatedAt;
      project.deletedAt ??= null;
      if (typeof project.savedAt !== 'string' || !Number.isFinite(Date.parse(project.savedAt)) || project.deletedAt !== null && (typeof project.deletedAt !== 'string' || !Number.isFinite(Date.parse(project.deletedAt)))) throw new Error('Invalid saved work metadata.');
    } catch { throw fail(503, `The saved video project ${filename} has invalid saved work metadata. Its file has been preserved.`); }
    for (const scene of project.scenes) numberTakes(scene);
    project.autoReleaseMemory = autoRelease(project.autoReleaseMemory);
    try {
      const track = normalizeAudioTrack(project.audioTrack);
      project.audioTrack = track ? { ...normalizeAudioTrack(track, { duration: project.audioTrack.sourceInfo?.duration }), sourceInfo: audioSourceInfo(project.audioTrack.sourceInfo) } : null;
    } catch { throw fail(503, `The saved video project ${filename} has invalid audio settings. Its file has been preserved.`); }
    let recovered = false;
    if (project.schemaVersion === 1) { project.timeline = legacyTimeline(project); project.schemaVersion = 2; recovered = true; }
    project.clips ||= [];
    try { project.clipNames = clipNames(project.clipNames === undefined ? [] : project.clipNames); }
    catch { throw fail(503, `The saved video project ${filename} has invalid clip names. Its file has been preserved.`); }
    try { project.hiddenJobIds = hiddenJobIds(project.hiddenJobIds === undefined ? [] : project.hiddenJobIds); }
    catch { throw fail(503, `The saved video project ${filename} has invalid hidden video jobs. Its file has been preserved.`); }
    if (!Array.isArray(project.clips) || project.clips.length > MAX_CLIPS) throw fail(503, `The saved video project ${filename} has an invalid clip bin. Its file has been preserved.`);
    if (!Array.isArray(project.timeline) || project.timeline.length > MAX_SCENES) throw fail(503, `The saved video project ${filename} has an invalid timeline. Its file has been preserved.`);
    const timelineIds = new Set();
    for (const clip of project.timeline) {
      identifier(clip.id, 'timeline clip'); if (timelineIds.has(clip.id)) throw fail(503, 'Saved timeline clip IDs must be unique.'); timelineIds.add(clip.id);
      clip.source = timelineSource(clip.source); trimRange(clip);
    }
    const binIds = new Set();
    for (const clip of project.clips) {
      identifier(clip.id, 'clip bin item'); if (binIds.has(clip.id)) throw fail(503, 'Saved clip bin IDs must be unique.'); binIds.add(clip.id);
      clip.source = timelineSource(clip.source);
    }
    applyClipNames(project);
    if (RUNNING.has(project.run?.status)) {
      project.run.status = 'interrupted'; project.run.error = 'AWIW restarted before this sequence finished. Completed scenes are preserved. Check the current job before generating again.'; project.run.finishedAt = now(); recovered = true;
    }
    for (const exported of project.exports) if (exported.status === 'exporting') {
      Object.assign(exported, { status: 'interrupted', error: 'AWIW restarted during export. Export again when ready.', finishedAt: now() }); recovered = true;
    }
    if (recovered) { project.revision++; project.updatedAt = now(); await write(project); }
    else if (!knownHeader) await write(original, { summary: startupSummary(project) });
    if (countsAsSavedWork(project) && [...projects.values()].filter(countsAsSavedWork).length >= MAX_PROJECTS) throw fail(503, 'Too many saved video projects.');
    projects.set(project.id, project);
    deferredProjects.delete(project.id);
  }
  function ensureProjectsLoaded() {
    if (!deferredProjects.size) return Promise.resolve();
    if (!loadingProjects) loadingProjects = Promise.resolve().then(async () => {
      for (const [id] of deferredProjects) {
        if (closed) throw fail(503, 'Video projects are shutting down.');
        await loadSavedProject(id + '.json', true);
      }
    }).finally(() => { loadingProjects = null; });
    return loadingProjects;
  }
  // Retain only recovery ownership and exact cleanup references for idle work.
  // Active or older documents still use the established validation/recovery.
  for (const filename of (await readdir(root)).filter(name => PROJECT_FILE.test(name))) {
    const { legacy, summary } = await readVideoProjectStartup(join(root, filename));
    if (!legacy && summary.projectId + '.json' !== filename) throw fail(503, 'Saved video startup ownership is invalid. Its file was preserved.');
    if (legacy || summary.hasPending) await loadSavedProject(filename, !legacy);
    else deferredProjects.set(summary.projectId, summary);
    if ([...projects.values()].filter(countsAsSavedWork).length + [...deferredProjects.values()].filter(item => item.savedWork).length > MAX_PROJECTS)
      throw fail(503, 'Too many saved video projects.');
  }
  function owned(environmentId, projectId, { includeDeleted = false } = {}) {
    identifier(projectId, 'video project');
    const project = projects.get(projectId);
    if (!project || project.environmentId !== environmentId) throw fail(404, 'This video project does not belong to the selected environment.');
    if (project.deletedAt && !includeDeleted) throw Object.assign(fail(409, 'This saved video work was deleted. Restore it from Saved works before opening or changing it.'), { code: 'video_project_deleted' });
    return project;
  }
  function lock(id, fn) {
    const previous = locks.get(id) || Promise.resolve();
    const result = previous.catch(() => {}).then(fn); locks.set(id, result);
    result.finally(() => { if (locks.get(id) === result) locks.delete(id); }).catch(() => {});
    return result;
  }
  async function commit(environmentId, id, fn, { revision, bump = true, includeDeleted = false, collection = false } = {}) {
    const operation = async () => {
      const current = owned(environmentId, id, { includeDeleted });
      if (revision !== undefined && revision !== current.revision) throw fail(409, 'This project changed in another view. Reload the saved project before saving your changes.');
      const next = clone(current), changed = await fn(next);
      if (changed === false) return dto(current);
      if (bump) next.revision++;
      next.updatedAt = now(); await write(next); projects.set(id, next); return dto(next);
    };
    return lock(id, () => referenceMutation(() => collection ? lock('collection', operation) : operation()));
  }
  function requireRevision(body) {
    if (!plain(body) || !Number.isSafeInteger(body.revision) || body.revision < 1) throw fail(400, 'Include the current project revision.');
    return body.revision;
  }
  async function exportDto(project, record) {
    const result = clone(record);
    if (record.status !== 'complete') return result;
    delete result.storagePath; delete result.storageFolder; delete result.sizeBytes; delete result.fileAvailable;
    if (typeof media.get !== 'function') return result;
    try {
      const current = await media.get(project.environmentId, record.id);
      if (current.environmentId !== project.environmentId || current.projectId !== project.id) throw fail(404, 'Video export not found.');
      for (const key of ['storagePath', 'storageFolder', 'sizeBytes', 'fileAvailable', 'filename', 'url', 'previewUrl', 'previewMimeType', 'mimeType', 'outputPath', 'saveFolder', 'assetId', 'saveStatus', 'saveError', 'outputAvailable', 'outputCopies', 'deletedAt', 'assemblyKey']) {
        if (current[key] !== undefined) result[key] = current[key];
      }
    } catch { result.fileAvailable = false; }
    return result;
  }
  async function dto(project) {
    const result = clone(project); delete result.schemaVersion;
    for (const scene of result.scenes) {
      numberTakes(scene); delete scene.nextTakeNumber;
      const selected = scene.candidates.find(item => item.promptId === scene.selectedCandidateId);
      const dependency = selected?.continuation || scene.continuation;
      const source = dependency?.timelineId ? result.timeline.find(item => item.id === dependency.timelineId) : result.scenes.find(item => item.id === dependency?.sceneId);
      scene.staleContinuation = Boolean(dependency && (!source || (dependency.timelineId
        ? dependency.source && sourceKey(dependency.source) !== sourceKey(source.source) || dependency.sourceRevision !== undefined && dependency.sourceRevision !== source.sourceInfo?.revision || dependency.trimStart !== undefined && dependency.trimStart !== source.trimStart || dependency.trimEnd !== undefined && dependency.trimEnd !== source.trimEnd
        : dependency.candidateId !== source.selectedCandidateId || dependency.trimEnd !== undefined && dependency.trimEnd !== source.trimEnd)));
    }
    result.exports = await Promise.all(project.exports.map(record => exportDto(project, record)));
    return result;
  }
  function activityEvent(kind, project, record) {
    const total = record.sceneIds?.length || record.clips?.length || project.scenes.length;
    const completed = record.status === 'complete' ? total : record.sceneIds?.filter(id => project.scenes.find(scene => scene.id === id)?.candidates.some(candidate => candidate.runId === record.id && candidate.status === 'complete')).length || 0;
    return { kind, data: { ...clone(record), projectId: project.id, projectEnvironmentId: project.environmentId, environmentId: record.executionEnvironmentId || project.environmentId, name: project.name, total, completed, createdAt: record.createdAt || record.startedAt || project.createdAt } };
  }
  function notify(kind, project, record) {
    if (project.externalDirector) return;
    try { Promise.resolve(onActivity?.(activityEvent(kind, project, record))).catch(() => {}); } catch {}
  }
  function workSummary(project) {
    const settings=project.scenes[0]?.settings||{};
    return { recipeId:typeof settings.recipeId==='string'?settings.recipeId.slice(0,120):'',
      mode:typeof settings.mode==='string'?settings.mode.slice(0,32):'',
      prompt:typeof settings.prompt==='string'?settings.prompt.slice(0,2000):'',
      ...Object.fromEntries(['width','height','frames','fps'].filter(key=>Number.isFinite(settings[key])).map(key=>[key,settings[key]])),
      ...(typeof settings.models?.primary==='string'?{models:{primary:settings.models.primary.slice(0,1024)}}:{}) };
  }
  async function listEntries(environmentId, { includeDeleted = false, shared = false } = {}) {
    const registrations = new Map();
    const registered = id => {
      if (!registrations.has(id)) {
        try { registrations.set(id, Boolean(getEnvironment(id))); }
        catch (error) { if (error.statusCode !== 404) throw error; registrations.set(id, false); }
      }
      return registrations.get(id);
    };
    return { items: await Promise.all([...projects.values()].filter(project => !['music-video', 'director-external', 'ai-influencer'].includes(project.workspace) && (shared || project.environmentId === environmentId) && (includeDeleted || !project.deletedAt)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(async project => {const exports=await Promise.all(project.exports.map(record => exportDto(project, record))),preview=videoProjectRecentPreview(project,exports);return { id: project.id, environmentId: project.environmentId,
      ...(shared ? { environmentRegistered: registered(project.environmentId) } : {}),
      name: project.name, workSummary:workSummary(project), revision: project.revision, saveKind: project.saveKind || 'auto', savedAt: project.savedAt || project.updatedAt, deletedAt: project.deletedAt || null, createdAt: project.createdAt, updatedAt: project.updatedAt, sceneCount: project.scenes.length, clipCount: project.clips.length, timelineCount: project.timeline.length, run: clone(project.run), exports,preview,previewStatus:preview?'ready':['running','stopping'].includes(project.run?.status)?'pending':project.exports.some(row=>row.status==='complete'&&!row.deletedAt)||project.scenes.some(scene=>scene.candidates.some(row=>row.status==='complete'))?'unavailable':'no-result' };})) };
  }
  async function list(environmentId, options) {
    identifier(environmentId, 'project environment');
    return listEntries(environmentId, options);
  }
  async function listAll({ includeDeleted = false } = {}) {
    return listEntries(null, { includeDeleted, shared: true });
  }
  async function normalizeTimeline(environmentId, rows, previous = [], maximum = MAX_SCENES, ownRows = previous) {
    if (!Array.isArray(rows) || rows.length > maximum) throw fail(400, `This clip collection can contain up to ${maximum} clips.`);
    const ids = new Set(), fresh = new Map(), output = [];
    for (const [index, row] of rows.entries()) {
      if (!plain(row) || Object.keys(row).some(key => !['id', 'name', 'source', 'trimStart', 'trimEnd', 'sourceInfo', 'refreshSource'].includes(key)) || row.refreshSource !== undefined && typeof row.refreshSource !== 'boolean') throw fail(400, 'Provide a timeline clip source and trim range.');
      const id = identifier(row.id, 'timeline clip'); if (ids.has(id)) throw fail(400, 'Timeline clip IDs must be unique.'); ids.add(id);
      const source = timelineSource(row.source), key = sourceKey(source), prior = ownRows.find(item => item.id === id && sourceKey(item.source) === key);
      const requested = typeof row.sourceInfo?.revision === 'string' ? row.sourceInfo.revision : null;
      // An existing instance retains its own revision even when its bin source
      // has been refreshed. New imports inspect today's source; explicit copies
      // may select a revision already held by a trusted project record.
      let info = row.refreshSource ? null : prior?.sourceInfo || (requested ? previous.find(item => sourceKey(item.source) === key && item.sourceInfo?.revision === requested)?.sourceInfo : null);
      if (!info && requested && !row.refreshSource) throw fail(409, 'This clip version is no longer recorded in the project. Add its current source again.');
      if (!info) info = fresh.get(key);
      if (!info) {
        if (source.kind === 'job') {
          const owner = source.environmentId || environmentId;
          const job = normalizeJob(await getJob(owner, source.promptId), owner), file = job.files?.[source.fileIndex];
          if (job.status !== 'complete' || !isGeneratedVideoOutput(file) || !/\.(mp4|webm|mov)$/i.test(file.filename || '') || file.mimeType && !file.mimeType.startsWith('video/')) throw fail(409, 'Insert a completed generated video result into the timeline.');
          info = sourceInfo(file);
        } else if (!media.probe) throw fail(409, 'Video asset inspection is unavailable.');
        if (media.probe) info = sourceInfo(await media.probe(environmentId, { source }));
        fresh.set(key, info);
      }
      output.push({ id, name: label(row.name, `Clip ${index + 1}`), source, ...trimRange(row, info.duration), sourceInfo: clone(info) });
    }
    return output;
  }
  async function normalizeClips(environmentId, rows, previous = [], ownRows = previous) {
    if (!Array.isArray(rows) || rows.some(row => !plain(row) || Object.keys(row).some(key => !['id', 'name', 'source', 'sourceInfo', 'refreshSource', 'addedAt'].includes(key)))) throw fail(400, 'Provide clip bin items with recorded sources.');
    return (await normalizeTimeline(environmentId, rows.map(({ addedAt, ...row }) => row), previous, MAX_CLIPS, ownRows)).map(({ trimStart, trimEnd, ...clip }) => {
      const prior = ownRows.find(row => row.id === clip.id && sourceKey(row.source) === sourceKey(clip.source));
      return { ...clip, ...(prior ? prior.addedAt ? { addedAt: prior.addedAt } : {} : { addedAt: now() }) };
    });
  }
  async function normalizeProjectAudioTrack(environmentId, value, previous = null) {
    const track = normalizeAudioTrack(value); if (!track) return null;
    const requested = value.sourceInfo?.revision;
    let info = previous && sourceKey(previous.source) === sourceKey(track.source)
      && (requested === undefined || requested === previous.sourceInfo.revision) ? previous.sourceInfo : null;
    if (!info) {
      if (typeof media.probeAudio !== 'function') throw fail(503, 'Audio asset inspection is unavailable.');
      info = audioSourceInfo(await media.probeAudio(environmentId, { source: track.source, ...(requested !== undefined ? { sourceRevision: requested } : {}) }));
      if (requested !== undefined && info.revision !== requested) throw fail(409, 'The selected audio changed. Add its current source again.');
    }
    return { ...normalizeAudioTrack(track, { duration: info.duration }), sourceInfo: clone(info) };
  }
  async function normalizeClipNames(environmentId, rows, project, previous = project) {
    const names = clipNames(rows);
    const trustedSources = new Set([project, previous].flatMap(value => [...value.clips, ...value.timeline, ...(value.clipNames || [])].map(item => sourceKey(item.source))));
    const trustedJobs = new Set([project, previous].flatMap(value => value.scenes.flatMap(scene => scene.candidates.map(candidate => candidate.promptId))));
    const checkedJobs = new Set();
    for (const row of names) {
      const source = row.source;
      if (trustedSources.has(sourceKey(source))) continue;
      if (source.kind === 'job') {
        if (trustedJobs.has(source.promptId) || checkedJobs.has(source.promptId)) continue;
        const owner = source.environmentId || environmentId;
        const job = normalizeJob(await getJob(owner, source.promptId), owner);
        if (job.promptId !== source.promptId || job.environmentId !== owner || job.origin !== 'composer-video') throw fail(409, 'This video job does not belong to the recorded environment.');
        checkedJobs.add(source.promptId);
      } else {
        if (!media.probe) throw fail(409, 'Video asset inspection is unavailable.');
        await media.probe(environmentId, { source });
      }
    }
    return names;
  }
  async function normalizeHiddenJobs(environmentId, rows, project) {
    const ids = hiddenJobIds(rows), previous = new Set(project.hiddenJobIds);
    for (const id of ids) {
      // Previously hidden jobs may have been pruned from global history. Their
      // project-scoped presentation choice does not depend on live ComfyUI.
      if (previous.has(id)) continue;
      const candidate = project.scenes.flatMap(scene => scene.candidates).find(row => row.promptId === id);
      const owner = candidate?.environmentId || environmentId;
      const job = normalizeJob(await getJob(owner, id), owner);
      if (job.promptId !== id || job.environmentId !== owner || job.origin !== 'composer-video') throw fail(409, 'This video job does not belong to the recorded environment.');
      if (!TERMINAL.has(job.status)) throw fail(409, 'Wait for this video job to finish before removing it from the clip bin.');
    }
    return ids;
  }
  async function normalizeScenes(environmentId, rows, prior = []) {
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_SCENES) throw fail(400, `A video project needs 1 to ${MAX_SCENES} scenes.`);
    const ids = new Set(), output = [];
    for (const [index, row] of rows.entries()) {
      if (!plain(row)) throw fail(400, 'Each scene must be an object.');
      const id = identifier(row.id, 'scene ID'); if (ids.has(id)) throw fail(400, 'Scene IDs must be unique.'); ids.add(id);
      const previous = prior.find(scene => scene.id === id);
      const numbered = numberTakes({ candidates: clone(previous?.candidates || []), nextTakeNumber: previous?.nextTakeNumber });
      const candidates = numbered.candidates;
      let selectedCandidateId = row.selectedCandidateId || null;
      if (row.importPromptId) {
        const promptId = identifier(row.importPromptId, 'imported video job');
        if (!candidates.some(item => item.promptId === promptId)) {
          const owner = row.importEnvironmentId === undefined ? environmentId : identifier(row.importEnvironmentId, 'clip environment');
          const job = normalizeJob(await getJob(owner, promptId), owner);
          if (job.status !== 'complete') throw fail(409, 'Only completed video results can be imported as a scene.');
          videoFile(job); appendTake(numbered, job);
        }
        selectedCandidateId = promptId;
      }
      if (selectedCandidateId && !candidates.some(item => item.promptId === selectedCandidateId)) throw fail(400, 'A scene can only select one of its recorded results.');
      if (row.candidates && (!Array.isArray(row.candidates) || row.candidates.some(candidate => !candidates.some(item => item.promptId === candidate?.promptId)))) throw fail(400, 'Generated scene results cannot be supplied by the client.');
      const trimStart = row.trimStart ?? 0, trimEnd = row.trimEnd ?? null;
      if (!Number.isFinite(trimStart) || trimStart < 0 || trimStart > 86400 || (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= trimStart || trimEnd > 86400))) throw fail(400, 'Choose a trim end after the trim start.');
      let continuation = null;
      if (row.continuation) {
        if (!plain(row.continuation)) throw fail(400, 'The continuation source is invalid.');
        if (row.continuation.target !== undefined && !['guide', 'reference'].includes(row.continuation.target)) throw fail(400, 'Choose a supported continuation conditioning target.');
        if (row.continuation.target && (row.settings?.recipeId ?? previous?.settings?.recipeId) !== 'minimax-h3-ref2va') throw fail(400, 'Guide and reference continuity require the H3 reference profile.');
        continuation = row.continuation.timelineId
          ? { timelineId: identifier(row.continuation.timelineId, 'continuation timeline clip') }
          : { sceneId: identifier(row.continuation.sceneId, 'continuation scene'), candidateId: row.continuation.candidateId ? identifier(row.continuation.candidateId, 'continuation result') : null };
        if (row.continuation.target) continuation.target = row.continuation.target;
      }
      if (candidates.length > MAX_CANDIDATES) throw fail(409, 'This scene has too many takes. Start a new scene for more variations.');
      const sceneSettings = settings(row.settings ?? previous?.settings ?? {});
      if (continuation?.target && sceneSettings.mode && sceneSettings.mode !== 'reference') throw fail(400, 'Guide and reference continuity require reference input mode.');
      if (continuation?.target === 'reference' && (!Array.isArray(sceneSettings.referenceSourceIds) || sceneSettings.referenceSourceIds.length >= 9)) throw fail(400, 'Keep a reference slot available for the preceding displayed frame.');
      let renderer;
      if (row.renderer !== undefined) {
        const value = row.renderer;
        if (!plain(value) || Object.keys(value).some(key => !['engine', 'mode', 'deliveredFrames'].includes(key)) || value.engine !== 'h3-relay' || !['start', 'continue'].includes(value.mode)
          || sceneSettings.recipeId !== 'minimax-h3-ref2va' || sceneSettings.samplingProfileId !== 'lightx2v-ref2va-4step' || sceneSettings.fps !== 24
          || (sceneSettings.output?.format || 'mp4') !== 'mp4' || value.mode === 'continue' && continuation?.target !== 'guide') throw fail(400, 'Choose a supported Director Relay scene.');
        h3RelayDeliveryReceipt(value.deliveredFrames, value.mode === 'continue');
        renderer = clone(value);
      }
      output.push({ id, name: label(row.name, `Scene ${index + 1}`), settings: sceneSettings, random: row.random !== false, continuation, selectedCandidateId, trimStart, trimEnd, candidates, nextTakeNumber: numbered.nextTakeNumber, ...(renderer ? { renderer } : {}) });
    }
    for (const [index, scene] of output.entries()) if (scene.continuation && !scene.continuation.timelineId) {
      const source = output.slice(0, index).find(item => item.id === scene.continuation.sceneId);
      if (!source) throw fail(400, 'A continuation must refer to an earlier scene in this timeline.');
      if (scene.continuation.candidateId && !source.candidates.some(candidate => candidate.promptId === scene.continuation.candidateId)) throw fail(400, 'The continuation result is not recorded in its source scene.');
    }
    return output;
  }
  async function create(environmentId, body = {}, internal) {
    getEnvironment(environmentId);
    if (!plain(body)) throw fail(400, 'Provide a project name and starting scene.');
    let executionBinding = body.executionBinding === undefined || internal?.externalDirector ? undefined
      : await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body.executionBinding);
    return lock('collection', () => referenceMutation(async () => {
      if(internal?.influencer){
        const previous=[...projects.values()].find(project=>project.influencer?.workId===internal.influencer.workId&&project.environmentId===environmentId&&(project.influencer?.cutId||'legacy')===(internal.influencer.cutId||'legacy'));
        if(previous){if(previous.deletedAt)throw fail(409,'This Influencer video project was deleted. Restore it explicitly before generating.');return dto(previous);}
      }
      if (internal?.externalDirector) {
        const previous = [...projects.values()].find(project => project.externalDirector?.workId === internal.externalDirector.workId
          && project.externalDirector?.operationId === internal.externalDirector.operationId);
        if (previous) {
          assertExternalDirectorVideoOwner(previous, { workId: internal.externalDirector.workId, operationId: internal.externalDirector.operationId, fingerprint: internal.externalDirector.fingerprint });
          if (previous.environmentId !== environmentId || previous.externalDirector.intentDigest !== internal.externalDirector.intentDigest)
            throw fail(409, 'This external Director operation already owns different immutable scene input.');
          if (internal.receipt) internal.receipt.reused = true;
          return dto(owned(environmentId, previous.id));
        }
      }
      if (internal?.externalDirector && body.executionBinding !== undefined)
        executionBinding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body.executionBinding);
      if (!internal?.externalDirector && [...projects.values()].filter(countsAsSavedWork).length >= MAX_PROJECTS) throw fail(409, 'The saved video project limit has been reached.');
      const id = randomUUID(), timestamp = now();
      const rows = body.scenes || [{ id: randomUUID(), name: 'Scene 1', settings: body.draft || {}, random: body.random !== false }];
      const clips = await normalizeClips(environmentId, body.clips || []);
      const project = { schemaVersion: 2, id, environmentId, name: label(body.name, 'Untitled video'), autoReleaseMemory: autoRelease(body.autoReleaseMemory), revision: 1, saveKind: saveKind(body.saveKind), savedAt: timestamp, deletedAt: null, createdAt: timestamp, updatedAt: timestamp, scenes: await normalizeScenes(environmentId, rows), clips, timeline: await normalizeTimeline(environmentId, body.timeline || [], clips, MAX_SCENES, []), audioTrack: await normalizeProjectAudioTrack(environmentId, body.audioTrack), clipNames: [], hiddenJobIds: [], run: null, runs: [], exports: [] };
      if (executionBinding) project.executionBinding = clone(executionBinding);
      if (internal?.musicVideo) { project.workspace = 'music-video'; project.musicVideo = clone(internal.musicVideo); }
      if (internal?.influencer) { project.workspace='ai-influencer';project.influencer=clone(internal.influencer); }
      if (internal?.externalDirector) { project.workspace = 'director-external'; project.externalDirector = { ...clone(internal.externalDirector), sceneDigest: externalDirectorVideoSceneDigest(project.scenes[0]) }; }
      project.clipNames = await normalizeClipNames(environmentId, body.clipNames === undefined ? [] : body.clipNames, project);
      project.hiddenJobIds = await normalizeHiddenJobs(environmentId, body.hiddenJobIds === undefined ? [] : body.hiddenJobIds, project);
      applyClipNames(project);
      checkTimelinePlans(project);
      await write(project); projects.set(id, project); return dto(project);
    }));
  }
  async function createMusicVideo(environmentId, body, musicVideo) {
    if (!plain(musicVideo) || !ID.test(musicVideo.workId || '') || JSON.stringify(musicVideo).length > 1024 * 1024) throw fail(400, 'Provide the owned music video work.');
    return create(environmentId, body, { musicVideo });
  }
  async function createInfluencerVideo(environmentId,body,influencer){
    if(!plain(influencer)||Object.keys(influencer).some(key=>!['version','workId','cutId'].includes(key))||influencer.version!==1||!ID.test(influencer.workId||'')||influencer.cutId!==undefined&&!ID.test(influencer.cutId))throw fail(400,'Provide one exact Influencer work origin.');
    if(body.scenes&&body.scenes.length!==1)throw fail(400,'An Influencer work owns one independent video scene.');
    return create(environmentId,body,{influencer});
  }
  async function setMusicVideoMetadata(environmentId, projectId, { revision, musicVideo }) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId));
    return commit(environmentId, projectId, project => {
      if (project.workspace !== 'music-video' || project.musicVideo?.workId !== musicVideo?.workId) throw fail(403, 'This project belongs to another music video work.');
      if (active(project)) throw fail(409, 'Stop production before changing music video scenes.');
      if (!plain(musicVideo) || JSON.stringify(musicVideo).length > 1024 * 1024) throw fail(400, 'Provide the owned music video work.');
      project.musicVideo = clone(musicVideo);
    }, { revision });
  }
  async function duplicate(environmentId, projectId, body = {}) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId));
    const revision=requireRevision(body);
    return lock(projectId,()=>lock('collection',()=>referenceMutation(async()=>{
      const source=owned(environmentId,projectId);
      if(source.revision!==revision)throw fail(409,'This project changed in another view. Reload the saved project before duplicating it.');
      if(active(source)||source.scenes.some(scene=>scene.candidates.some(candidate=>ACTIVE.has(candidate.status))))throw fail(409,'Wait for this project’s generation or export to finish before duplicating it.');
      if([...projects.values()].filter(countsAsSavedWork).length>=MAX_PROJECTS)throw fail(409,'The saved video project limit has been reached.');
      const project=clone(source),timestamp=now();
      const sceneIds=new Map(project.scenes.map(scene=>[scene.id,randomUUID()])),clipIds=new Map(project.clips.map(clip=>[clip.id,randomUUID()])),timelineIds=new Map(project.timeline.map(clip=>[clip.id,randomUUID()]));
      for(const scene of project.scenes){
        scene.id=sceneIds.get(scene.id);
        if(scene.continuation?.sceneId)scene.continuation.sceneId=sceneIds.get(scene.continuation.sceneId);
        if(scene.continuation?.timelineId)scene.continuation.timelineId=timelineIds.get(scene.continuation.timelineId);
      }
      for(const clip of project.clips)clip.id=clipIds.get(clip.id);
      for(const clip of project.timeline)clip.id=timelineIds.get(clip.id);
      Object.assign(project,{id:randomUUID(),name:label(body.name,(source.name+' copy').slice(0,160)),revision:1,saveKind:'auto',savedAt:timestamp,deletedAt:null,createdAt:timestamp,updatedAt:timestamp,run:null,runs:[],exports:[]});
      if(project.workspace==='ai-influencer'){delete project.workspace;delete project.influencer;}
      // Output, source and generation-time recipe records stay immutable. Only
      // the new project's editable scene and placement identities change.
      checkTimelinePlans(project);await write(project);projects.set(project.id,project);return dto(project);
    })));
  }
  async function refresh(environmentId, projectId) {
    const snapshot = owned(environmentId, projectId);
    const pendingCandidates = snapshot.scenes.flatMap(scene => scene.candidates).filter(candidate => ACTIVE.has(candidate.status) || candidate.status === 'complete' && !candidate.files?.length);
    const owners = new Map(pendingCandidates.map(candidate => [JSON.stringify([candidate.environmentId || environmentId, candidate.promptId]), candidate]));
    if (!owners.size) return dto(snapshot);
    const fetched = new Map(await Promise.all([...owners].map(async ([key, candidate]) => {
      const owner = candidate.environmentId || environmentId;
      try { return [key, normalizeJob(await getJob(owner, candidate.promptId), owner)]; }
      catch (error) { return [key, { connectionError: error.message }]; }
    })));
    return commit(environmentId, projectId, project => {
      let changed = false;
      for (const scene of project.scenes) for (const candidate of scene.candidates) {
        const value = fetched.get(JSON.stringify([candidate.environmentId || environmentId, candidate.promptId])); if (!value) continue;
        const next = value.promptId ? { ...value, takeNumber: candidate.takeNumber, settings: candidate.settings || value.settings, continuation: candidate.continuation || null,
          ...(candidate.relay ? { relay: clone(candidate.relay) } : {}),
          ...(candidate.graph ? { graph: clone(candidate.graph) } : {}),
          ...(candidate.qualityReview ? { qualityReview: clone(candidate.qualityReview) } : {}), ...(candidate.runId ? { runId: candidate.runId } : {}) } : { ...candidate, ...value };
        if (JSON.stringify(next) !== JSON.stringify(candidate)) { Object.keys(candidate).forEach(key => delete candidate[key]); Object.assign(candidate, next); changed = true; }
        // A failed status request is not evidence that this acknowledged job
        // stopped. Retain the owned run so Stop and duplicate-submit guards
        // remain available until the same native job can be observed again.
        if (RUNNING.has(project.run?.status) && project.run.currentPromptId === candidate.promptId && candidate.runId === project.run.id) {
          const connectionError = candidate.connectionError || null;
          if ((project.run.connectionError || null) !== connectionError) { project.run.connectionError = connectionError; changed = true; }
          if (project.run.status === 'running' && connectionError && project.run.phase !== 'reconnecting') { project.run.phase = 'reconnecting'; changed = true; }
          else if (!connectionError && project.run.phase === 'reconnecting') { project.run.phase = 'generating'; changed = true; }
        }
      }
      return changed;
    }, { bump: false });
  }
  async function get(environmentId, projectId) {
    // Opening an authoring project must not bind it to an installation. Each
    // new sequence records its own live execution owner at admission.
    return refresh(environmentId, projectId);
  }
  async function save(environmentId, projectId, body) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId));
    const revision = requireRevision(body);
    const requestedKind = saveKind(body.saveKind);
    return commit(environmentId, projectId, async project => {
      if (active(project)) throw fail(409, 'Wait for this project to finish or stop its sequence before editing scenes.');
      const before = authoringFingerprint(project);
      const trusted = { scenes: project.scenes, clips: project.clips, timeline: project.timeline, clipNames: project.clipNames };
      if (body.scenes !== undefined) project.scenes = await normalizeScenes(environmentId, body.scenes, project.scenes);
      if (body.clips !== undefined) project.clips = await normalizeClips(environmentId, body.clips, [...project.clips, ...project.timeline], project.clips);
      if (body.timeline !== undefined) project.timeline = await normalizeTimeline(environmentId, body.timeline, [...project.clips, ...project.timeline], MAX_SCENES, project.timeline);
      if (project.directorVerification?.required) {
        for (const scene of project.scenes) if (scene.selectedCandidateId && scene.selectedCandidateId !== trusted.scenes.find(item => item.id === scene.id)?.selectedCandidateId
          && !takeApproved(project, scene.candidates.find(item => item.promptId === scene.selectedCandidateId), scene)) throw qualityFail('Only a visually passed take can be selected for this Director film.');
      }
      if (body.clipNames !== undefined) project.clipNames = await normalizeClipNames(environmentId, body.clipNames, project, trusted);
      if (body.hiddenJobIds !== undefined) project.hiddenJobIds = await normalizeHiddenJobs(environmentId, body.hiddenJobIds, project);
      if (body.audioTrack !== undefined) project.audioTrack = await normalizeProjectAudioTrack(environmentId, body.audioTrack, project.audioTrack);
      applyClipNames(project);
      checkTimelinePlans(project);
      project.name = label(body.name, project.name);
      if (body.autoReleaseMemory !== undefined) project.autoReleaseMemory = autoRelease(body.autoReleaseMemory);
      if (requestedKind === 'manual' || authoringFingerprint(project) !== before) {
        project.saveKind = requestedKind;
        project.savedAt = now();
      }
    }, { revision });
  }
  // Trusted internal registration only. HTTP create/save/generate bodies cannot
  // install a callback or clear this durable requirement after a restart.
  async function configureDirectorVerification(environmentId, projectId, { revision, ownerId, project: context }, inspector, reviseTakeDirection = inspector?.reviseTakeDirection) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId));
    if (!ID.test(ownerId || '') || context?.id !== ownerId || context?.environmentId !== environmentId || context.story?.status !== 'confirmed'
      || !Array.isArray(context.plan?.shots) || JSON.stringify(context).length > 2 * 1024 * 1024 || typeof inspector?.preflight !== 'function' || typeof inspector?.inspect !== 'function') throw qualityFail('Provide the owned confirmed Director context and its internal visual inspector.');
    if (reviseTakeDirection !== undefined && typeof reviseTakeDirection !== 'function') throw qualityFail('Register a typed internal Director take-direction revision port.');
    context = clone(context);
    let contextFingerprint;
    const result = await commit(environmentId, projectId, async project => {
      await ensureDirectorVerification();
      if (closed) throw fail(503, 'Video projects are shutting down.');
      contextFingerprint = directorSemanticVerificationFingerprint(context);
      if (project.directorVerification?.ownerId && project.directorVerification.ownerId !== ownerId) throw qualityFail('This video project belongs to another Director verification owner.');
      if (active(project) && project.directorVerification?.contextFingerprint !== contextFingerprint) throw qualityFail('Stop this sequence before changing its visual verification context.');
      if ((context.verificationMode === 'per-shot-v1' ? project.scenes.length > context.plan.shots.length : project.scenes.length !== context.plan.shots.length)
        || project.scenes.some((scene, index) => scene.id !== context.plan.shots[index].id)) throw qualityFail('Register the exact ordered owned Director shot plan.');
      project.directorVerification = { version: 1, required: true, ownerId, contextFingerprint, maxAttempts: 3, project: clone(context) };
      project.directorVerification.admissionFingerprint = directorSceneAdmission(project);
    }, { revision });
    directorInspectors.set(projectId, { contextFingerprint, inspector, reviseTakeDirection });
    return result;
  }
  async function setDeleted(environmentId, projectId, body, deleted) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId, { includeDeleted: true }));
    const revision = requireRevision(body);
    if (Object.keys(body).some(key => key !== 'revision')) throw fail(400, 'Provide only the current saved work revision.');
    return commit(environmentId, projectId, project => {
      if (active(project) || project.scenes.some(scene => scene.candidates.some(candidate => ACTIVE.has(candidate.status)))) throw fail(409, 'Wait for this work’s generation or export to finish before deleting or restoring it.');
      if (Boolean(project.deletedAt) === deleted) return false;
      if (!deleted && [...projects.values()].filter(countsAsSavedWork).length >= MAX_PROJECTS) throw fail(409, 'The saved video project limit has been reached. Delete another work before restoring this one.');
      project.deletedAt = deleted ? now() : null;
    }, { revision, includeDeleted: true, collection: true });
  }
  async function removeTake(environmentId, projectId, body) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId));
    const revision = requireRevision(body);
    if (Object.keys(body).some(key => !['revision', 'sceneId', 'promptId'].includes(key))) throw fail(400, 'Provide the project revision, scene and take to remove.');
    const sceneId = identifier(body.sceneId, 'scene ID'), promptId = identifier(body.promptId, 'video job');
    return commit(environmentId, projectId, project => {
      if (active(project)) throw fail(409, 'Wait for this project to finish or stop its sequence before removing a take.');
      const source = project.scenes.find(scene => scene.id === sceneId);
      if (!source) throw fail(404, 'This scene does not belong to the selected project.');
      numberTakes(source);
      const candidate = source.candidates.find(item => item.promptId === promptId);
      if (!candidate) throw fail(404, 'This take does not belong to the selected scene.');
      if (!TERMINAL.has(candidate.status)) throw fail(409, 'Wait for this take to finish before removing it.');
      if (project.timeline.some(item => item.source.kind === 'job' && item.source.promptId === promptId)) throw fail(409, 'This take is used in the timeline. Remove its timeline clips first.');
      for (const scene of project.scenes) {
        const planned = scene.continuation;
        // Continuations execute from the source scene's current selection. Its
        // recorded candidate ID also remains a reference when selection changes.
        if (planned?.sceneId === sceneId && (planned.candidateId === promptId || source.selectedCandidateId === promptId)) {
          throw fail(409, `This take is used by the continuation of ${scene.name}. Change or remove that continuation first.`);
        }
        if (scene.candidates.some(item => item.continuation?.sceneId === sceneId && item.continuation.candidateId === promptId || item.continuation?.source?.kind === 'job' && item.continuation.source.promptId === promptId)) {
          throw fail(409, `A generated take in ${scene.name} records this continuation source. Remove the dependent take first.`);
        }
      }
      if (!project.hiddenJobIds.includes(promptId)) {
        if (project.hiddenJobIds.length >= MAX_HIDDEN_JOBS) throw fail(409, 'This project has reached its hidden clip limit. Start another project to continue organizing clips.');
        project.hiddenJobIds.push(promptId);
      }
      source.candidates = source.candidates.filter(item => item.promptId !== promptId);
      if (source.selectedCandidateId === promptId) {
        const remaining = [...source.candidates].reverse();
        source.selectedCandidateId = (remaining.find(item => item.status === 'complete' && takeApproved(project, item)) || (!project.directorVerification?.required && remaining.find(item => TERMINAL.has(item.status))))?.promptId || null;
        source.trimStart = 0; source.trimEnd = null;
        const fallback = remaining.find(item => item.promptId === source.selectedCandidateId);
        if (project.directorVerification?.required && fallback?.qualityReview?.displayedTrim) {
          source.trimStart = fallback.qualityReview.displayedTrim.start;
          source.trimEnd = fallback.qualityReview.displayedTrim.end;
        }
      }
      // Remove clip-bin membership only. Jobs, exported sequences and actual
      // media keep their original provenance and remain available in history.
    }, { revision });
  }
  function launch(projectId, kind, operation, metadata = {}) {
    const controller = new AbortController();
    const promise = Promise.resolve().then(() => operation(controller.signal));
    const workerId = randomUUID();
    workers.set(workerId, { controller, promise, kind, projectId, ...metadata });
    promise.catch(() => {}).finally(() => workers.delete(workerId));
  }
  function delay(signal) {
    if (signal.aborted) return Promise.reject(signal.reason || new Error('Stopped.'));
    return new Promise((resolve, reject) => {
      const cleanup = () => signal.removeEventListener('abort', abort);
      const timer = setTimeout(() => { cleanup(); resolve(); }, Math.max(1, pollMs)); timer.unref?.();
      const abort = () => { clearTimeout(timer); cleanup(); reject(signal.reason || new Error('Stopped.')); };
      signal.addEventListener('abort', abort, { once: true });
    });
  }
  async function finishRun(environmentId, projectId, runId, status, error) {
    let finished = false;
    const result = await commit(environmentId, projectId, project => {
      if (project.run?.id !== runId || !RUNNING.has(project.run.status)) return false;
      finished = true;
      Object.assign(project.run, { status, currentSceneId: null, finishedAt: now(), error: error || null });
      project.runs = [...(project.runs || []).filter(run => run.id !== runId), clone(project.run)].slice(-100);
      notify('video-project-run', project, project.run);
    });
    // Keep loaded weights across scenes; unload only after this entire run is
    // durably finished and only when the shared Comfy queue is idle.
    if (finished && !closed && status !== 'interrupted' && result.autoReleaseMemory && releaseMemory) {
      let released;
      try {
        const target = result.run?.executionEnvironmentId || environmentId;
        if (result.run?.executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, target, result.run.executionBinding);
        released = await releaseMemory(target);
      }
      catch (failure) { released = { requested: false, reason: 'error', error: failure.message }; }
      return commit(environmentId, projectId, project => {
        const record = project.runs.find(run => run.id === runId);
        if (record) record.memoryRelease = released;
        if (project.run?.id === runId) project.run.memoryRelease = released;
      }, { bump: false });
    }
    return result;
  }
  async function runSequence(environmentId, projectId, runId, signal, externalOptions) {
    try {
      const run = owned(environmentId, projectId).run;
      const executionEnvironmentId = run.executionEnvironmentId || environmentId;
      for (const sceneId of run.sceneIds) {
        if (signal.aborted || closed) throw new Error('AWIW is shutting down.');
        const current = owned(environmentId, projectId);
        if (current.run?.id !== runId) return;
        if (current.run.status === 'stopping') { await finishRun(environmentId, projectId, runId, 'canceled'); return; }
        if (run.executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, run.executionBinding);
        const scene = clone(current.scenes.find(item => item.id === sceneId)), sceneSettings = clone(scene.settings);
        const verification = current.directorVerification, registration = directorInspectors.get(projectId);
        if (verification?.required && (registration?.contextFingerprint !== verification.contextFingerprint || run.directorVerification?.contextFingerprint !== verification.contextFingerprint)) throw qualityFail('Reopen this Director film before generating: its required visual inspector is not registered for the current context.');
        const recovery = reusableInspectionCandidate(current, scene, executionEnvironmentId);
        let dependency = null, relaySource, acceptedVideo, ordinaryRelay;
        if (scene.renderer?.mode === 'continue' && !verification?.required) {
          const predecessor = relayPredecessor(current, scene);
          if (typeof media.probe !== 'function') throw fail(503, 'The preceding video file reader is unavailable.');
          const info = await media.probe(predecessor.owner, { ...predecessor.value, signal });
          if (!/^[a-f0-9]{64}$/i.test(info.revision || '') || !Number.isFinite(info.fps) || Math.abs(info.fps - 24) > 1e-6
            || !Number.isFinite(info.duration) || info.duration <= 0
            || predecessor.value.sourceRevision && predecessor.value.sourceRevision !== info.revision)
            throw fail(409, 'The owned preceding Relay file changed or is not a recorded 24fps take.');
          ordinaryRelay = { ...predecessor, value: { ...predecessor.value, sourceRevision: info.revision },
            trim: trimRange(predecessor.trim, info.duration), duration: info.duration };
          if (relayPrerequisiteFingerprint(owned(environmentId, projectId), scene) !== predecessor.fingerprint)
            throw fail(409, 'The preceding take changed while its Relay file was being prepared.');
        }
        await commit(environmentId, projectId, project => { project.run.currentSceneId = sceneId; project.run.currentPromptId = null; project.run.phase = 'preparing'; }, { bump: false });
        if (!recovery) {
        if (scene.continuation?.timelineId) {
          const clip = current.timeline.find(item => item.id === scene.continuation.timelineId);
          if (!clip) throw fail(409, 'The continuation timeline clip is no longer available.');
          const candidate = current.scenes.flatMap(item => item.candidates).find(item => item.promptId === clip.source.promptId);
          if (verification?.required && (clip.source.kind !== 'job' || !candidate || !takeApproved(current, candidate, clip)
            || videoFile(candidate).fileIndex !== clip.source.fileIndex || (clip.source.environmentId || environmentId) !== (candidate.environmentId || environmentId))) throw qualityFail('Check the owned preceding displayed take before using a timeline frame as Director continuity.');
          const fps = clip.sourceInfo?.fps || 24;
          const time = clip.trimEnd === null ? undefined : Math.max(clip.trimStart, clip.trimEnd - 1 / fps);
          const sourceRevision = ordinaryRelay?.value.sourceRevision || (verification?.required ? candidate.qualityReview.sourceHashes.takeRevision : clip.sourceInfo?.revision);
          const frame = await media.frame(environmentId, { source: clone(clip.source), ...(sourceRevision ? { sourceRevision } : {}), ...(time !== undefined ? { time } : {}), signal });
          if (signal.aborted || closed || owned(environmentId, projectId).run?.status === 'stopping') throw Object.assign(new Error('Continuation preparation canceled.'), { name: 'AbortError' });
          if (sourceRevision && clip.sourceInfo?.revision !== sourceRevision) await commit(environmentId, projectId, project => {
            const target = project.timeline.find(item => item.id === clip.id);
            if (!target || sourceKey(target.source) !== sourceKey(clip.source) || target.sourceInfo?.revision !== clip.sourceInfo?.revision) throw fail(409, 'The continuation timeline source changed while its frame was being prepared.');
            // The frame reader has verified this exact file revision. Reconcile
            // the timeline metadata only after that check, retaining its other
            // recorded properties and the unchanged stale-continuation gate.
            target.sourceInfo = { ...target.sourceInfo, revision: sourceRevision };
          }, { bump: false });
          if (run.executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, run.executionBinding);
          const image = await sources.source(executionEnvironmentId, { dataUrl: frame.dataUrl, name: `Continue ${clip.name}.png` });
          applyContinuationFrame(sceneSettings, scene.continuation, image.id);
          dependency = { timelineId: clip.id, source: clone(clip.source), trimStart: clip.trimStart, trimEnd: clip.trimEnd, ...(sourceRevision ? { sourceRevision } : {}) };
          relaySource = { owner: clip.source.environmentId || environmentId, value: { source: clone(clip.source), sourceRevision }, trim: trimRange(clip, videoTakeDuration(candidate)) };
          if (scene.continuation.target) Object.assign(dependency, { target: scene.continuation.target, boundarySourceId: image.id });
        } else if (scene.continuation) {
          const source = current.scenes.find(item => item.id === scene.continuation.sceneId), candidate = candidateFor(source), { fileIndex } = videoFile(candidate);
          if (!takeApproved(current, candidate, source)) throw qualityFail('Check the preceding displayed take before using its frame as scene continuity.');
          const fps = candidate.settings?.fps || 24;
          const time = source.trimEnd === null ? undefined : Math.max(source.trimStart, source.trimEnd - 1 / fps);
          const sourceRevision = ordinaryRelay?.value.sourceRevision || (verification?.required ? candidate.qualityReview.sourceHashes.takeRevision : undefined);
          const frame = await media.frame(candidate.environmentId || environmentId, { promptId: candidate.promptId, fileIndex,
            ...(sourceRevision ? { sourceRevision } : {}), ...(time !== undefined ? { time } : {}), signal });
          if (signal.aborted || closed || owned(environmentId, projectId).run?.status === 'stopping') throw Object.assign(new Error('Continuation preparation canceled.'), { name: 'AbortError' });
          if (run.executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, run.executionBinding);
          const image = await sources.source(executionEnvironmentId, { dataUrl: frame.dataUrl, name: `Continue ${source.name}.png` });
          applyContinuationFrame(sceneSettings, scene.continuation, image.id);
          dependency = { sceneId: source.id, candidateId: candidate.promptId, trimEnd: source.trimEnd, fileIndex };
          relaySource = { owner: candidate.environmentId || environmentId, value: { promptId: candidate.promptId, fileIndex, ...(sourceRevision ? { sourceRevision } : {}) }, trim: trimRange(source, videoTakeDuration(candidate)) };
          if (scene.continuation.target) Object.assign(dependency, { target: scene.continuation.target, boundarySourceId: image.id });
        }
        if (executionEnvironmentId !== environmentId) {
          const mapped = new Map();
          for (const field of ['sourceId', 'lastSourceId', 'guideSourceId']) {
            if (!sceneSettings[field] || dependency && (field === 'sourceId' && !dependency.target || field === 'guideSourceId' && dependency.target === 'guide')) continue;
            if (typeof sources.clone !== 'function') throw fail(503, 'Starting-image transfer is unavailable.');
            if (!mapped.has(sceneSettings[field])) mapped.set(sceneSettings[field], (await sources.clone(environmentId, sceneSettings[field], executionEnvironmentId)).id);
            sceneSettings[field] = mapped.get(sceneSettings[field]);
          }
          for (const field of ['referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds']) {
            if (!sceneSettings[field]) continue;
            if (typeof sources.clone !== 'function') throw fail(503, 'Reference media transfer is unavailable.');
            sceneSettings[field] = await Promise.all(sceneSettings[field].map(async sourceId => {
              if (sourceId === dependency?.boundarySourceId) return sourceId;
              if (!mapped.has(sourceId)) mapped.set(sourceId, (await sources.clone(environmentId, sourceId, executionEnvironmentId)).id);
              return mapped.get(sourceId);
            }));
          }
        }
        if (scene.random) sceneSettings.seed = randomInt(0, 2 ** 32);
        }
        // A saved scene may deliberately request a shorter visible clip than
        // the model's native frame grid. Preserve that validated range so a
        // following continuation samples the visible endpoint, not padding.
        const nativeDuration = Number.isFinite(sceneSettings.frames) && Number.isFinite(sceneSettings.fps) && sceneSettings.fps > 0 ? sceneSettings.frames / sceneSettings.fps : undefined;
        trimRange(scene, nativeDuration);
        const originalSettings = clone(recovery ? recovery.qualityReview.inspectionAdmission.baseSettings : sceneSettings);
        let repair = recovery?.qualityReview.appliedCorrection || '', directionRevision = recovery?.qualityReview.appliedDirectionRevision, revisionAdmissionCheck;
        const firstAttempt = recovery ? recovery.qualityReview.attempt - 1 : 0;
        for (let attempt = firstAttempt; attempt < (verification?.required ? 3 : 1); attempt++) {
        Object.assign(sceneSettings, clone(originalSettings), attempt ? { prompt: directionRevision?.nativePrompt || originalSettings.prompt + '\nPOSITIVE TAKE DIRECTION: ' + repair,
          seed: ((originalSettings.seed || 0) + attempt * 104729) % 2 ** 32 } : {});
        if (signal.aborted || closed) throw new Error('AWIW is shutting down.');
        if (owned(environmentId, projectId).run.status === 'stopping') { await finishRun(environmentId, projectId, runId, 'canceled'); return; }
        let candidate, promptId, admittedDuration, plannedTrim;
        if (recovery && attempt === firstAttempt) {
          candidate = clone(recovery); promptId = candidate.promptId; dependency = clone(candidate.continuation);
          admittedDuration = videoTakeDuration(candidate); plannedTrim = trimRange(scene, admittedDuration);
          const job = normalizeJob(await getJob(executionEnvironmentId, promptId), executionEnvironmentId);
          const unfinished = recovery.qualityReview.status === 'pending' && recovery.qualityReview.inspectionAdmission.candidateFingerprint === undefined;
          if (job.promptId !== promptId || job.environmentId !== executionEnvironmentId || job.origin !== 'composer-video' || job.status !== 'complete' || job.outputsFinalized === false
            || digest(job.files) !== digest(candidate.files) || job.settings && digest(job.settings) !== digest(candidate.settings)
            || job.graph && digest(job.graph) !== digest(candidate.graph)
            || unfinished && (!plain(job.settings) || !plain(job.graph) || job.outputsFinalized !== true
              || ['settings', 'graph', 'relay', 'executionBinding', 'executionAdmissionId'].some(key => digest({ value: job[key] }) !== digest({ value: candidate[key] }))))
            throw qualityFail('The saved video result changed before its unfinished inspection could be retried.');
          const recoveredFingerprint = inspectionCandidateFingerprint(candidate);
          await commit(environmentId, projectId, project => {
            const target = project.scenes.find(item => item.id === sceneId), take = target.candidates.find(item => item.promptId === promptId);
            if (project.run?.id !== runId || project.run.status === 'stopping' || signal.aborted || closed) throw Object.assign(new Error('Take inspection canceled.'), { name: 'AbortError' });
            if (project.directorVerification.contextFingerprint !== verification.contextFingerprint || project.directorVerification.admissionFingerprint !== directorSceneAdmission(project)
              || reusableInspectionCandidate(project, target, executionEnvironmentId)?.promptId !== promptId
              || inspectionCandidateFingerprint(take) !== recoveredFingerprint) throw qualityFail('The saved take admission changed before its inspection could be retried.');
            const prior = clone(take.qualityReview), history = prior.inspectionHistory || []; delete prior.inspectionHistory;
            if (history.length >= MAX_CANDIDATES) throw qualityFail('This saved take has too many inspection attempts. Its complete diagnostic history has been preserved.');
            const inspectionAdmission = clone(prior.inspectionAdmission);
            if (unfinished) inspectionAdmission.candidateFingerprint = recoveredFingerprint;
            take.qualityReview = { version: prior.version, required: true, status: 'pending', passed: false, ownerId: prior.ownerId,
              ...(prior.shotId ? { shotId: prior.shotId } : {}), contextFingerprint: prior.contextFingerprint,
              attempt: prior.attempt, maxAttempts: prior.maxAttempts, basePrompt: prior.basePrompt, baseSeed: prior.baseSeed,
              appliedCorrection: prior.appliedCorrection, actualPrompt: prior.actualPrompt, createdAt: prior.createdAt,
              ...(prior.appliedDirectionRevision ? { appliedDirectionRevision: clone(prior.appliedDirectionRevision) } : {}),
              inspectionAdmission, inspectionHistory: [...clone(history), prior],
              reinspectionRunId: runId, reinspectionStartedAt: now() };
            project.run.currentPromptId = promptId; project.run.phase = 'checking-take';
          });
          candidate = clone(owned(environmentId, projectId).scenes.find(item => item.id === sceneId).candidates.find(item => item.promptId === promptId));
        } else {
        await commit(environmentId, projectId, project => { project.run.phase = 'submitting'; }, { bump: false });
        if (revisionAdmissionCheck) {
          if (run.executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, run.executionBinding);
          revisionAdmissionCheck(owned(environmentId, projectId));
        }
        if (scene.renderer?.mode === 'continue') {
          // Reinspection can recover an existing take without preparing any
          // inputs. If it then needs a new sampled take, resolve its approved
          // predecessor here too; never fall back to a fresh first-shot graph.
          if (!relaySource) {
            const latest = owned(environmentId, projectId);
            if (scene.continuation?.timelineId) {
              const clip = latest.timeline.find(item => item.id === scene.continuation.timelineId);
              const prior = latest.scenes.flatMap(item => item.candidates).find(item => item.promptId === clip?.source?.promptId);
              if (!clip || clip.source.kind !== 'job' || !prior || !takeApproved(latest, prior, clip)
                || videoFile(prior).fileIndex !== clip.source.fileIndex || (clip.source.environmentId || environmentId) !== (prior.environmentId || environmentId)) throw qualityFail('Check the owned preceding displayed take before recovering Director continuity.');
              dependency = { timelineId: clip.id, source: clone(clip.source), trimStart: clip.trimStart, trimEnd: clip.trimEnd,
                sourceRevision: prior.qualityReview.sourceHashes.takeRevision };
              relaySource = { owner: clip.source.environmentId || environmentId,
                value: { source: clone(clip.source), sourceRevision: prior.qualityReview.sourceHashes.takeRevision }, trim: trimRange(clip, videoTakeDuration(prior)) };
            } else {
              const priorScene = latest.scenes.find(item => item.id === scene.continuation?.sceneId), prior = priorScene ? candidateFor(priorScene) : null;
              if (!priorScene || !prior || !takeApproved(latest, prior, priorScene)) throw qualityFail('Check the preceding displayed take before recovering Director continuity.');
              dependency = { sceneId: priorScene.id, candidateId: prior.promptId, trimEnd: priorScene.trimEnd, fileIndex: videoFile(prior).fileIndex };
              relaySource = { owner: prior.environmentId || environmentId,
                value: { promptId: prior.promptId, fileIndex: videoFile(prior).fileIndex, sourceRevision: prior.qualityReview.sourceHashes.takeRevision }, trim: trimRange(priorScene, videoTakeDuration(prior)) };
            }
            // The recovered admission already pins this retained guide input.
            // Record the predecessor just resolved above for the new take;
            // do not copy its dependency from an older candidate's receipt.
            Object.assign(dependency, { target: scene.continuation.target, boundarySourceId: sceneSettings.guideSourceId });
          }
          if (typeof prepareRelayHistory !== 'function') throw fail(503, 'The accepted Director video history reader is unavailable.');
          const prerequisiteFingerprint = verification?.required ? inspectionPrerequisiteFingerprint : relayPrerequisiteFingerprint;
          const prerequisite = ordinaryRelay?.fingerprint || prerequisiteFingerprint(owned(environmentId, projectId), scene);
          if (!prerequisite || prerequisiteFingerprint(owned(environmentId, projectId), scene) !== prerequisite)
            throw fail(409, 'The preceding displayed take changed before its Relay history was prepared.');
          if (ordinaryRelay) relaySource = ordinaryRelay;
          const endSeconds = relaySource.trim.trimEnd ?? ordinaryRelay?.duration ?? (await media.probe(relaySource.owner, { ...relaySource.value, signal })).duration;
          acceptedVideo = await prepareRelayHistory(executionEnvironmentId, relaySource.owner, relaySource.value,
            { startSeconds: relaySource.trim.trimStart, endSeconds, signal });
          if (signal.aborted || closed || owned(environmentId, projectId).run?.status === 'stopping') throw Object.assign(new Error('Relay history preparation canceled.'), { name: 'AbortError' });
          if (ordinaryRelay) {
            const currentFile = await media.probe(relaySource.owner, { ...relaySource.value, signal });
            if (signal.aborted || closed || owned(environmentId, projectId).run?.status === 'stopping') throw Object.assign(new Error('Relay history preparation canceled.'), { name: 'AbortError' });
            if (currentFile.revision !== relaySource.value.sourceRevision) throw fail(409, 'The preceding take changed while its history was being prepared.');
          }
          if (prerequisiteFingerprint(owned(environmentId, projectId), scene) !== prerequisite)
            throw (verification?.required ? qualityFail : message => fail(409, message))('The accepted preceding take changed while its history was being prepared.');
          revisionAdmissionCheck?.(owned(environmentId, projectId));
        }
        const submitted = await generate(executionEnvironmentId, { settings: sceneSettings,
          ...(run.executionBinding ? { executionBinding:clone(run.executionBinding) } : {}) }, { signal,
          ...(run.externalDirector ? {
            jobReservation: externalOptions.jobReservation,
            assertExecutionAdmission: async () => {
              const checkAdmission = () => {
                const latest = owned(environmentId, projectId);
                assertExternalDirectorVideoOwner(latest, run.externalDirector);
                if (closed || signal.aborted || latest.run?.id !== runId || latest.run.status !== 'running')
                  throw Object.assign(fail(409, 'This exact external Director run is no longer admitted.'), { name: 'AbortError' });
              };
              checkAdmission(); await externalOptions.assertExecutionAdmission(); checkAdmission();
              await commit(environmentId, projectId, project => {
                checkAdmission();
                if (project.run.nativeDispatchPrepared) return false;
                project.run.nativeDispatchPrepared = true;
              }, { bump: false });
              checkAdmission();
            },
          } : {}),
          ...(scene.renderer ? { renderer: { engine: 'h3-relay', runName: 'awiw_' + randomUUID().replaceAll('-', ''), deliveredFrames: scene.renderer.deliveredFrames,
            ...(acceptedVideo ? { acceptedVideo: clone(acceptedVideo) } : {}) } } : {}) });
        promptId = submitted.job?.promptId || submitted.prompt_id || submitted.promptId;
        if (!promptId) throw fail(502, 'ComfyUI did not return a job ID. Check recent results before trying this scene again.');
        candidate = normalizeJob(submitted.job || { promptId, environmentId: executionEnvironmentId, status: 'queued', files: [] }, executionEnvironmentId);
        candidate.environmentId = executionEnvironmentId;
        if (run.executionBinding) candidate.executionBinding = clone(run.executionBinding);
        candidate.settings = clone(submitted.settings || candidate.settings || sceneSettings);
        admittedDuration = videoTakeDuration({ ...candidate, ...(submitted.relay ? { relay: submitted.relay } : {}) });
        plannedTrim = trimRange(scene, admittedDuration);
        if (submitted.graph) candidate.graph = clone(submitted.graph);
        if (submitted.relay) candidate.relay = clone(submitted.relay);
        candidate.continuation = dependency;
        candidate.runId = runId;
        if (verification?.required) candidate.qualityReview = { version: 1, required: true, status: 'pending', passed: false, ownerId: verification.ownerId,
          ...(verification.project?.verificationMode === 'per-shot-v1' ? { shotId: sceneId } : {}),
          contextFingerprint: directorShotVerificationFingerprint(verification.project, sceneId), attempt: attempt + 1, maxAttempts: 3, basePrompt: originalSettings.prompt, baseSeed: originalSettings.seed,
          appliedCorrection: repair, actualPrompt: candidate.settings.prompt, ...(directionRevision ? { appliedDirectionRevision: clone(directionRevision) } : {}), createdAt: now() };
        await commit(environmentId, projectId, project => {
          const target = project.scenes.find(item => item.id === sceneId);
          appendTake(target, candidate); if (!verification?.required && !run.externalDirector) target.selectedCandidateId = promptId; Object.assign(target, plannedTrim);
          if (dependency) target.continuation = { ...(dependency.timelineId ? { timelineId: dependency.timelineId } : { sceneId: dependency.sceneId, candidateId: dependency.candidateId }), ...(dependency.target ? { target: dependency.target } : {}) };
          if (verification?.required) candidate.qualityReview.inspectionAdmission = { version: 1, videoProjectId: projectId, executionEnvironmentId,
            sceneFingerprint: inspectionSceneFingerprint(target), prerequisiteFingerprint: inspectionPrerequisiteFingerprint(project, target),
            baseSettings: clone(originalSettings), baseSettingsFingerprint: digest(originalSettings) };
          project.run.currentPromptId = promptId; project.run.phase = 'generating';
        });
        if (owned(environmentId, projectId).run.status === 'stopping') await cancelCurrent(environmentId, projectId, promptId);
        let awaitingFiles = 0;
        while (true) {
          if (signal.aborted || closed) throw new Error('AWIW is shutting down.');
          await refresh(environmentId, projectId);
          candidate = owned(environmentId, projectId).scenes.find(item => item.id === sceneId).candidates.find(item => item.promptId === promptId);
          if (candidate.connectionError) { await delay(signal); continue; }
          if (TERMINAL.has(candidate.status)) {
            if (candidate.status !== 'complete' || candidate.files?.length) break;
            if (++awaitingFiles >= 20) throw fail(409, 'The scene completed, but its output files are not available yet. Refresh its results before generating again.');
          }
          await delay(signal);
        }
        if (candidate.status !== 'complete') throw fail(409, candidate.error || `The scene ended with status ${candidate.status}.`);
        videoFile(candidate);
        }
        if (verification?.required) {
          if (signal.aborted || closed || owned(environmentId, projectId).run.status === 'stopping') throw Object.assign(new Error('Take inspection canceled.'), { name: 'AbortError' });
          await commit(environmentId, projectId, project => {
            project.run.phase = 'checking-take';
            const take = project.scenes.find(item => item.id === sceneId).candidates.find(item => item.promptId === promptId);
            if (!(recovery && attempt === firstAttempt)) take.qualityReview.inspectionAdmission.candidateFingerprint = inspectionCandidateFingerprint(take);
          }, { bump: false });
          const context = clone(verification.project), shotIndex = context.plan.shots.findIndex(item => item.id === sceneId), shot = context.plan.shots[shotIndex];
          const previousScene = shotIndex > 0 ? owned(environmentId, projectId).scenes.find(item => item.id === context.plan.shots[shotIndex - 1].id) : null;
          const previous = previousScene?.candidates.find(item => item.promptId === previousScene.selectedCandidateId);
          const previousTake = previous && takeApproved(current, previous, previousScene) ? { ...clone(previous), sourceRevision: previous.qualityReview.sourceHashes.takeRevision,
            ...trimRange(previousScene, videoTakeDuration(previous)) } : undefined;
          let review;
          try {
            if (prepareTakeInspection) {
              const inspectionMemoryRelease = await prepareTakeInspection(executionEnvironmentId, { ownerEnvironmentId: environmentId, environmentId: executionEnvironmentId,
                videoProjectId: projectId, runId, executionBinding: run.executionBinding, signal });
              await commit(environmentId, projectId, project => { project.scenes.find(item => item.id === sceneId).candidates.find(item => item.promptId === promptId).qualityReview.inspectionMemoryRelease = clone(inspectionMemoryRelease); }, { bump: false });
            }
            const priorTakeRevision = recovery && attempt === firstAttempt ? recovery.qualityReview.sourceHashes?.takeRevision : null;
            if (priorTakeRevision && !/^[a-f0-9]{64}$/i.test(priorTakeRevision)) throw qualityFail('The saved take inspection has an invalid media revision.');
            // Failed structured output may precede any recorded byte hash. In
            // that case the inspector verifies the current original job file
            // before/after analysis; an existing hash remains a hard anchor.
            review = await registration.inspector.inspect({ project: context, shot: clone(shot), take: { ...clone(candidate), ...plannedTrim,
              ...(priorTakeRevision ? { sourceRevision: priorTakeRevision } : {}) }, previousTake, signal });
            if (signal.aborted || closed || owned(environmentId, projectId).run.status === 'stopping') throw Object.assign(new Error('Take inspection canceled.'), { name: 'AbortError' });
            if (!plain(review) || typeof review.passed !== 'boolean' || !Array.isArray(review.issues) || review.passed && review.issues.length || !review.passed && !review.issues.length
              || review.scope !== 'sampled-video-pixels' || !/^[a-f0-9]{64}$/i.test(review.sourceHashes?.takeRevision || '')
              || priorTakeRevision && review.sourceHashes.takeRevision !== priorTakeRevision
              || !Number.isFinite(review.displayedTrim?.start) || !Number.isFinite(review.displayedTrim?.end)
              || review.displayedTrim.start !== plannedTrim.trimStart || Math.abs(review.displayedTrim.end - (plannedTrim.trimEnd ?? admittedDuration)) > 1e-6) throw qualityFail('The take analyst returned an incomplete or inconsistent visual verdict.');
          } catch (error) {
            await commit(environmentId, projectId, project => { const take = project.scenes.find(item => item.id === sceneId).candidates.find(item => item.promptId === promptId);
              Object.assign(take.qualityReview, { status: signal.aborted || closed || project.run.status === 'stopping' ? 'canceled' : 'failed', passed: false,
                error: error.message, ...inspectionFailureDiagnostics(error), finishedAt: now() }); });
            throw error;
          }
          await commit(environmentId, projectId, project => {
            if (signal.aborted || closed || project.run?.id !== runId || project.run.status === 'stopping') throw Object.assign(new Error('Take inspection canceled.'), { name: 'AbortError' });
            const target = project.scenes.find(item => item.id === sceneId), take = target.candidates.find(item => item.promptId === promptId);
            const admission = take.qualityReview.inspectionAdmission;
            if (project.directorVerification.contextFingerprint !== verification.contextFingerprint || project.directorVerification.admissionFingerprint !== directorSceneAdmission(project)
              || admission.sceneFingerprint !== inspectionSceneFingerprint(target) || admission.prerequisiteFingerprint !== inspectionPrerequisiteFingerprint(project, target)
              || admission.candidateFingerprint !== inspectionCandidateFingerprint(take)) throw qualityFail('The take admission changed during its pixel inspection.');
            const recorded = take.qualityReview;
            take.qualityReview = { ...recorded, ...clone(review), ownerId: recorded.ownerId, contextFingerprint: recorded.contextFingerprint,
              attempt: recorded.attempt, maxAttempts: recorded.maxAttempts, basePrompt: recorded.basePrompt, baseSeed: recorded.baseSeed,
              appliedCorrection: recorded.appliedCorrection, actualPrompt: recorded.actualPrompt, inspectionAdmission: clone(admission),
              ...(recorded.appliedDirectionRevision ? { appliedDirectionRevision: clone(recorded.appliedDirectionRevision) } : {}),
              ...(recorded.inspectionHistory ? { inspectionHistory: clone(recorded.inspectionHistory), reinspectionRunId: recorded.reinspectionRunId, reinspectionStartedAt: recorded.reinspectionStartedAt } : {}),
              status: review.passed ? 'passed' : 'rejected', finishedAt: now() };
            if (review.passed) target.selectedCandidateId = promptId;
          });
          if (!review.passed) {
            const reason = review.issues.map(issue => issue.message).join(' ');
            if (attempt === 2) throw Object.assign(fail(409, `This shot could not pass visual inspection after 3 takes: ${reason}`), { code: 'director_take_verification_failed' });
            await commit(environmentId, projectId, project => { project.run.phase = 'repairing-take'; project.run.currentPromptId = null; }, { bump: false });
            const rejected = clone(owned(environmentId, projectId).scenes.find(item => item.id === sceneId).candidates.find(item => item.promptId === promptId));
            const revisionPreviousTake = previousTake ? { ...clone(previousTake), trimStart: previousTake.qualityReview.displayedTrim.start,
              trimEnd: previousTake.qualityReview.displayedTrim.end } : undefined;
            const revisionInput = { project: clone(context), shot: clone(shot),
              take: { ...clone(rejected), trimStart: review.displayedTrim.start, trimEnd: review.displayedTrim.end, sourceRevision: review.sourceHashes.takeRevision },
              inspection: clone(rejected.qualityReview), baseSettings: clone(originalSettings),
              ...(revisionPreviousTake ? { previousTake: revisionPreviousTake } : {}), environmentId: executionEnvironmentId };
            const qualityFingerprint = digest(rejected.qualityReview), contextFingerprint = directorShotVerificationFingerprint(context, sceneId);
            let recordedRevision;
            const revisionFailure = (message, code = 'director_take_direction_revision_stale', statusCode = 409) => Object.assign(fail(statusCode, message), { code });
            const assertRevisionAdmission = project => {
              if (signal.aborted || closed || project.run?.id !== runId || project.run.status === 'stopping')
                throw Object.assign(new Error('Take direction revision canceled.'), { name: 'AbortError' });
              const target = project.scenes.find(item => item.id === sceneId), take = target?.candidates.find(item => item.promptId === promptId), admission = take?.qualityReview?.inspectionAdmission;
              const currentQuality = clone(take?.qualityReview);
              if (recordedRevision && currentQuality) {
                if (digest({ revision: currentQuality.directionRevision }) !== digest({ revision: recordedRevision })) throw revisionFailure('The recorded take direction revision changed before submission.');
                delete currentQuality.directionRevision;
              }
              if (!target || !take || !admission || directorInspectors.get(projectId) !== registration || project.directorVerification?.contextFingerprint !== verification.contextFingerprint
                || directorShotVerificationFingerprint(project.directorVerification.project, sceneId) !== contextFingerprint
                || project.directorVerification.admissionFingerprint !== directorSceneAdmission(project)
                || admission?.sceneFingerprint !== inspectionSceneFingerprint(target)
                || admission.prerequisiteFingerprint !== inspectionPrerequisiteFingerprint(project, target)
                || admission.candidateFingerprint !== inspectionCandidateFingerprint(take)
                || admission.baseSettingsFingerprint !== digest(originalSettings) || digest(currentQuality) !== qualityFingerprint
                || digest({ binding: project.run.executionBinding }) !== digest({ binding: run.executionBinding }))
                throw revisionFailure('The current Director source, settings, selected writer, rejected take or preceding displayed endpoint changed during direction revision.');
            };
            const verifyRevisionMedia = async () => {
              for (const take of [revisionInput.take, ...(previousTake ? [previousTake] : [])]) {
                const probe = await media.probe(take.environmentId || environmentId, { source: { kind: 'job', promptId: take.promptId, fileIndex: videoFile(take).fileIndex },
                  sourceRevision: take.sourceRevision, signal });
                if (probe.revision !== take.sourceRevision) throw revisionFailure('The rejected take or preceding displayed media changed during direction revision.');
              }
            };
            let revisionReceipt;
            try {
              assertRevisionAdmission(owned(environmentId, projectId));
              if (typeof registration.reviseTakeDirection !== 'function') throw revisionFailure(
                'Prepare the selected local Director take-direction writer before retrying this rejected take.', 'director_take_direction_revision_unavailable', 503);
              if (run.executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, run.executionBinding);
              await verifyRevisionMedia(); assertRevisionAdmission(owned(environmentId, projectId));
              revisionReceipt = await registration.reviseTakeDirection({ ...clone(revisionInput), signal });
              if (!directorTakeDirectionRevisionCurrent(revisionInput, revisionReceipt)) throw revisionFailure('The completed take direction revision does not match the exact current source, selected writer and rejected evidence.');
              if (run.executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, run.executionBinding);
              await verifyRevisionMedia(); assertRevisionAdmission(owned(environmentId, projectId));
              const nativePrompt = directorTakeReconstructedNativePrompt(revisionReceipt.input, revisionReceipt.direction);
              if (nativePrompt.length > 24000) throw revisionFailure('The complete original take prompt and positive revision exceed the native prompt limit. Nothing was truncated.', 'director_take_direction_prompt_too_large', 413);
              recordedRevision = { receipt: clone(revisionReceipt), nativePrompt, nativePromptFingerprint: digest(nativePrompt) };
              await commit(environmentId, projectId, project => {
                // Validate against the unchanged pre-revision QA before adding
                // its diagnostic receipt; it is never pixel approval.
                const savedRevision = recordedRevision; recordedRevision = undefined;
                try { assertRevisionAdmission(project); } finally { recordedRevision = savedRevision; }
                project.scenes.find(item => item.id === sceneId).candidates.find(item => item.promptId === promptId).qualityReview.directionRevision = clone(recordedRevision);
              }, { bump: false });
              assertRevisionAdmission(owned(environmentId, projectId));
              repair = revisionReceipt.direction; directionRevision = clone(recordedRevision); revisionAdmissionCheck = assertRevisionAdmission;
            } catch (error) {
              const receipt = error.takeDirectionRevision || revisionReceipt;
              await commit(environmentId, projectId, project => {
                const take = project.scenes.find(item => item.id === sceneId)?.candidates.find(item => item.promptId === promptId);
                if (take?.qualityReview) take.qualityReview.directionRevisionFailure = { status: signal.aborted || closed || project.run?.status === 'stopping' ? 'canceled' : 'failed',
                  error: { name: error.name, code: error.code || '', message: error.message }, ...(plain(receipt) ? { receipt: clone(receipt) } : {}), finishedAt: now() };
              }, { bump: false });
              throw error;
            }
            continue;
          }
        }
        break;
        }
      }
      await finishRun(environmentId, projectId, runId, 'complete');
    } catch (error) {
      const project = owned(environmentId, projectId);
      const status = closed ? 'interrupted' : signal.aborted || project.run?.status === 'stopping' ? 'canceled' : 'failed';
      await finishRun(environmentId, projectId, runId, status, error.message).catch(() => {});
    }
  }
  async function generateProject(environmentId, projectId, body, externalOptions) {
    const revision = requireRevision(body);
    const admissionProject = owned(environmentId, projectId);
    if (externalOptions) assertExternalDirectorVideoOwner(admissionProject, externalOptions.key);
    else assertOrdinaryVideoMutation(admissionProject);
    const executionEnvironmentId = body.executionEnvironmentId === undefined ? environmentId : identifier(body.executionEnvironmentId, 'execution environment');
    getEnvironment(executionEnvironmentId);
    const executionBinding = await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, body.executionBinding);
    if (!Array.isArray(body.sceneIds) || !body.sceneIds.length || body.sceneIds.length > MAX_SCENES || new Set(body.sceneIds).size !== body.sceneIds.length) throw fail(400, 'Choose one or more different scenes to generate.');
    const requireNotices = async project => {
      if (body.sceneIds.some(id => !project.scenes.some(scene => scene.id === id))) throw fail(400, 'A selected scene is not part of this project.');
      if (assertModelNoticeAcknowledged && project.scenes.some(scene => body.sceneIds.includes(scene.id) && ['minimax-h3', 'minimax-h3-ref2va', 'fasth3-omni'].includes(scene.settings.recipeId))) await assertModelNoticeAcknowledged('minimax-h3');
    };
    // Admit the entire requested batch before polling or mutating its project;
    // otherwise a preceding Wan/LTX scene could submit before H3 is rejected.
    await requireNotices(owned(environmentId, projectId));
    const verification = owned(environmentId, projectId).directorVerification, registration = directorInspectors.get(projectId);
    if (verification?.required) {
      if (registration?.contextFingerprint !== verification.contextFingerprint) throw qualityFail('This Director film requires its registered visual inspector before any generation.');
      if (verification.admissionFingerprint !== directorSceneAdmission(owned(environmentId, projectId))) throw qualityFail('Reopen this film in Director to review its changed video settings and displayed trims before generating.');
      // Keep the complete film authority, but admit only the actual ordered
      // batch. Director already includes required continuation predecessors.
      // Future unprepared shots must not block this current shot's generation.
      const shotIds = owned(environmentId, projectId).scenes.filter(scene => body.sceneIds.includes(scene.id)).map(scene => scene.id);
      await registration.inspector.preflight(clone(verification.project), executionEnvironmentId, { shotIds });
    }
    await refresh(environmentId, projectId);
    const runId = randomUUID(); let reused = false;
    const result = await commit(environmentId, projectId, async project => {
      if (externalOptions) {
        assertExternalDirectorVideoOwner(project, externalOptions.key);
        if (project.run) { reused = true; externalOptions.receipt.reused = true; return false; }
        if (project.revision !== revision) throw fail(409, 'The immutable external Director child changed before run admission.');
      }
      if (active(project)) throw fail(409, 'This project already has an active sequence or export.');
      if (verification?.required && (project.directorVerification.contextFingerprint !== verification.contextFingerprint || project.directorVerification.admissionFingerprint !== directorSceneAdmission(project))) throw qualityFail('The Director shot admission changed while generation was being prepared. Reopen the film in Director.');
      if (project.scenes.some(scene => scene.candidates.some(candidate => ACTIVE.has(candidate.status)))) throw fail(409, 'A recorded scene job is still queued or running. Check it before starting another sequence.');
      if (body.sceneIds.some(id => !project.scenes.some(scene => scene.id === id))) throw fail(400, 'A selected scene is not part of this project.');
      const selected = project.scenes.filter(scene => body.sceneIds.includes(scene.id));
      if (selected.some(scene => scene.candidates.length + (verification?.required ? 3 : 1) > MAX_CANDIDATES)) throw fail(409, 'A selected scene has too many takes for this bounded generation. Start a new scene for more variations.');
      await requireNotices(project);
      if (executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, executionBinding);
      project.run = { id: runId, status: 'running', executionEnvironmentId, sceneIds: selected.map(scene => scene.id), currentSceneId: null, currentPromptId: null, phase: 'preparing', startedAt: now(), error: null };
      if (externalOptions) project.run.externalDirector = clone(externalOptions.key);
      if (verification?.required) project.run.directorVerification = { ownerId: verification.ownerId, contextFingerprint: verification.contextFingerprint };
      if (executionBinding) {
        project.executionBinding = clone(executionBinding);
        project.run.executionBinding = clone(executionBinding);
      }
      notify('video-project-run', project, project.run);
    }, externalOptions ? {} : { revision });
    if (!reused) launch(projectId, 'generation', signal => runSequence(environmentId, projectId, runId, signal, externalOptions), externalOptions ? { runId } : {}); return result;
  }
  async function cancelCurrent(environmentId, projectId, promptId) {
    try {
      const run = owned(environmentId, projectId).run, target = run.executionEnvironmentId || environmentId;
      if (run.executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, target, run.executionBinding);
      await cancelJob(target, promptId); await refresh(environmentId, projectId);
    }
    catch (error) { await commit(environmentId, projectId, next => { next.run.error = `The remaining scenes were stopped, but the current job could not be canceled: ${error.message}`; }, { bump: false }); }
  }
  async function stop(environmentId, projectId, externalKey) {
    const project = owned(environmentId, projectId);
    if (externalKey) assertExternalDirectorVideoOwner(project, externalKey);
    else assertOrdinaryVideoMutation(project);
    if (!RUNNING.has(project.run?.status)) return dto(project);
    await commit(environmentId, projectId, next => { if (RUNNING.has(next.run?.status)) next.run.status = 'stopping'; });
    const current = owned(environmentId, projectId), promptId = current.run.currentPromptId;
    const currentTake = current.scenes.flatMap(scene => scene.candidates).find(candidate => candidate.promptId === promptId);
    if (promptId && ACTIVE.has(currentTake?.status)) await cancelCurrent(environmentId, projectId, promptId);
    // generate() still prepares/uploads sources during the submitting phase.
    // Its final admission checks this signal before native dispatch. Once the
    // native POST has dispatched, that request keeps its ACK and the owned job
    // is canceled above or immediately after the runner records that ACK.
    if (['preparing', 'submitting', 'checking-take', 'repairing-take'].includes(current.run.phase)) {
      for (const worker of workers.values()) if (worker.projectId === projectId && worker.kind === 'generation') worker.controller.abort();
    }
    return dto(owned(environmentId, projectId));
  }
  async function exportProject(environmentId, projectId, body) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId));
    const revision = requireRevision(body), exportId = randomUUID(); let clips, audioTrack = null, assemblyKey, reused = false;
    if (body.saveFilm !== undefined && typeof body.saveFilm !== 'boolean' || body.saveFolder !== undefined && (body.saveFilm !== true || typeof body.saveFolder !== 'string' || !body.saveFolder.trim())) throw fail(400, 'Choose a film save folder with Assemble and save.');
    if (body.saveFilm && (typeof media.assemblyKey !== 'function' || typeof media.saveFilm !== 'function')) throw fail(503, 'Director film saving is unavailable.');
    owned(environmentId, projectId);
    const executionEnvironmentId = body.executionEnvironmentId === undefined ? environmentId : identifier(body.executionEnvironmentId, 'execution environment');
    const format = body.format ?? 'mp4';
    if (!FORMATS.has(format)) throw fail(400, 'Choose MP4, WebM, AVI or animated WebP.');
    for (const key of ['width', 'height', 'fps']) if (body[key] !== undefined && (!Number.isFinite(body[key]) || body[key] <= 0)) throw fail(400, `Choose a positive export ${key}.`);
    const target = body.target ?? 'sequence';
    if (!['sequence', 'clip'].includes(target)) throw fail(400, 'Choose a sequence or clip export.');
    let upscale, executionBinding;
    if (body.upscale !== undefined) {
      getEnvironment(executionEnvironmentId);
      if (format !== 'mp4' || ['width', 'height', 'fps'].some(key => body[key] !== undefined)) throw fail(400, 'Native 2× upscaling preserves FPS and chooses its output size. Export it as MP4 without size or FPS overrides.');
      if (typeof validateUpscale !== 'function') throw fail(503, 'Native video upscaling is unavailable.');
      executionBinding = await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, body.executionBinding);
      upscale = await validateUpscale(executionEnvironmentId, clone(body.upscale));
      if (!plain(upscale)) throw fail(503, 'The native video upscale settings could not be verified.');
      upscale = clone(upscale);
      if (executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, executionBinding);
    }
    if (target === 'clip') {
      const source = timelineSource(body.source);
      if (body.sourceRevision !== undefined && (typeof body.sourceRevision !== 'string' || !body.sourceRevision || body.sourceRevision.length > 256 || /[\x00-\x1f]/.test(body.sourceRevision))) throw fail(400, 'Choose a recorded source revision.');
      if (typeof media.probe !== 'function') throw fail(503, 'Video clip inspection is unavailable.');
      // The shared resolver verifies job ownership and registered asset access;
      // an independently previewed clip does not need timeline membership.
      const info = await media.probe(environmentId, { source, ...(body.sourceRevision !== undefined ? { sourceRevision: body.sourceRevision } : {}) });
      if (body.sourceRevision !== undefined && info.revision !== body.sourceRevision) throw fail(409, 'The selected video clip changed. Refresh it before exporting.');
      const trim = trimRange(body, info.duration);
      clips = [{ source, ...trim, ...(info.revision ? { sourceRevision: info.revision } : {}) }];
    } else if (['source', 'sourceRevision', 'trimStart', 'trimEnd'].some(key => body[key] !== undefined)) throw fail(400, 'Explicit source and trims are only supported for a clip export.');
    const pinVerifiedClips = (project, values) => values.map(clip => {
      if (!project.directorVerification?.required) return clip;
      const scene = project.scenes.find(item => item.candidates.some(take => take.promptId === clip.source?.promptId)), candidate = scene?.candidates.find(item => item.promptId === clip.source?.promptId);
      if (clip.source?.kind !== 'job' || !candidate || !takeApproved(project, candidate, clip) || videoFile(candidate).fileIndex !== clip.source.fileIndex
        || (clip.source.environmentId || environmentId) !== (candidate.environmentId || environmentId)) throw qualityFail('Assemble only the visually passed displayed takes of this Director film.');
      return { ...clip, sourceRevision: candidate.qualityReview.sourceHashes?.takeRevision || clip.sourceRevision };
    });
    const params = Object.fromEntries(['width', 'height', 'fps'].filter(key => body[key] !== undefined).map(key => [key, body[key]]));
    const result = await commit(environmentId, projectId, async project => {
      if (active(project)) throw fail(409, 'Wait for the current sequence or export to finish.');
      if (target === 'sequence') {
        if (project.audioTrack && format === 'webp') throw fail(400, 'Animated WebP cannot contain audio. Choose MP4, WebM or AVI for a sequence with a soundtrack.');
        if (!project.timeline.length) throw fail(409, 'Insert at least one clip into the timeline before exporting.');
        clips = project.timeline.map(clip => ({ timelineId: clip.id, source: clone(clip.source), trimStart: clip.trimStart, trimEnd: clip.trimEnd, ...(clip.sourceInfo?.revision ? { sourceRevision: clip.sourceInfo.revision } : {}) }));
        if (project.audioTrack) {
          if (typeof media.probeAudio !== 'function') throw fail(503, 'Audio asset inspection is unavailable.');
          const current = audioSourceInfo(await media.probeAudio(environmentId, { source: project.audioTrack.source, sourceRevision: project.audioTrack.sourceInfo.revision }));
          if (current.revision !== project.audioTrack.sourceInfo.revision) throw fail(409, 'The soundtrack changed. Add its current source again before exporting.');
          audioTrack = { ...normalizeAudioTrack(project.audioTrack, { duration: current.duration }), sourceInfo: current };
        }
      }
      clips = pinVerifiedClips(project, clips);
      if (body.saveFilm) {
        if (typeof media.validateFilmFolder === 'function') await media.validateFilmFolder(body.saveFolder, { musicVideo: project.workspace === 'music-video' });
        assemblyKey = await media.assemblyKey(environmentId, { clips, format, ...params, ...(audioTrack ? { audioTrack } : {}), ...(upscale ? { upscale } : {}) });
        const previous = project.exports.find(record => record.status === 'complete' && !record.deletedAt && record.assemblyKey === assemblyKey);
        if (previous && typeof media.get === 'function') {
          let current; try { current = await media.get(environmentId, previous.id); } catch { /* An unavailable assembly must be rebuilt. */ }
          if (current?.projectId === projectId && current.environmentId === environmentId && current.fileAvailable) {
            const saved = await media.saveFilm(environmentId, previous.id, { folder: body.saveFolder });
            Object.assign(previous, saved); if (!saved.saveError) delete previous.saveError;
            reused = true; return;
          }
        }
      }
      if (project.exports.filter(record => !record.deletedAt).length >= 32) throw fail(409, 'This project already has 32 exports. Delete an old film or create another project.');
      if (executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, executionBinding);
      project.exports.push({ id: exportId, status: 'exporting', projectId, format, target, params: clone(params), ...(body.saveFilm ? { saveFilm: true, ...(body.saveFolder ? { saveFolder: body.saveFolder } : {}), assemblyKey } : {}), ...(audioTrack ? { audioTrack: clone(audioTrack) } : {}), ...(upscale ? { executionEnvironmentId, ...(executionBinding ? { executionBinding: clone(executionBinding) } : {}), upscale: clone(upscale), progress: { stage: 'preparing', completedFrames: 0 } } : {}), createdAt: now(), projectRevision: project.revision, clips: clone(clips) });
      notify('video-project-export', project, project.exports.at(-1));
    }, { revision });
    if (reused) return result;
    launch(projectId, 'export', async signal => {
      try {
        const onProgress = value => commit(environmentId, projectId, project => {
          const record = project.exports.find(item => item.id === exportId);
          if (!record || record.status !== 'exporting' || signal.aborted) return false;
          if (!plain(value) || JSON.stringify(value).length > 16384) throw fail(500, 'Invalid video export progress.');
          const progress = {};
          for (const key of ['stage', 'phase', 'promptId']) if (typeof value[key] === 'string' && value[key].length <= 160) progress[key] = value[key];
          for (const key of ['clipIndex', 'clipCount', 'index', 'windowIndex', 'frames', 'completedFrames', 'frameCount', 'totalWindows', 'completedWindows', 'totalClips', 'completedClips', 'percent']) if (Number.isFinite(value[key]) && value[key] >= 0) progress[key] = value[key];
          if (plain(value.node) && Number.isFinite(value.node.value) && Number.isFinite(value.node.max)) progress.node = { value: value.node.value, max: value.node.max };
          record.progress = progress; notify('video-project-export', project, record);
        }, { bump: false });
        if (executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, executionBinding);
        let exported = await media.export(environmentId, { projectId, exportId, name: result.name, clips, format, ...params, ...(result.workspace === 'music-video' ? { musicVideo: { ...clone(result.musicVideo), scenes: result.scenes.map(scene => ({ id: scene.id, name: scene.name, settings: clone(scene.settings), selectedCandidateId: scene.selectedCandidateId, candidate: (() => { const take = scene.candidates.find(item => item.promptId === scene.selectedCandidateId); return take ? { promptId: take.promptId, environmentId: take.environmentId || result.environmentId, settings: clone(take.settings), ...(take.executionBinding ? { executionBinding: clone(take.executionBinding) } : {}) } : null; })() })) } } : {}), ...(assemblyKey ? { assemblyKey } : {}), ...(audioTrack ? { audioTrack: clone(audioTrack) } : {}), ...(upscale ? { executionEnvironmentId, ...(executionBinding ? { executionBinding: clone(executionBinding) } : {}), upscale: clone(upscale), onProgress } : {}), signal });
        if (body.saveFilm) exported = await media.saveFilm(environmentId, exportId, { folder: body.saveFolder });
        const completed = await commit(environmentId, projectId, project => {
          const record = project.exports.find(item => item.id === exportId); Object.assign(record, exported, { id: exportId, createdAt: record.createdAt, status: 'complete', target, params: clone(params), clips: clone(clips), ...(audioTrack ? { audioTrack: clone(audioTrack) } : {}), ...(upscale ? { upscale: clone(upscale) } : {}), finishedAt: now() });
          notify('video-project-export', project, record);
        });
        // Native processing has finished and media has durably committed its
        // export. Release cached weights only after that entire operation.
        if (upscale && !closed && completed.autoReleaseMemory && releaseMemory) {
          let released;
          try {
            if (executionBinding) await captureComfyExecutionBinding(validateExecutionBinding, executionEnvironmentId, executionBinding);
            released = await releaseMemory(executionEnvironmentId);
          }
          catch (failure) { released = { requested: false, reason: 'error', error: failure.message }; }
          await commit(environmentId, projectId, project => { const record = project.exports.find(item => item.id === exportId); if (record) record.memoryRelease = released; }, { bump: false }).catch(() => {});
        }
      } catch (error) {
        await commit(environmentId, projectId, project => {
          const record = project.exports.find(item => item.id === exportId);
          if (record.status !== 'exporting') return false;
          Object.assign(record, { status: closed ? 'interrupted' : signal.aborted || error.statusCode === 499 ? 'canceled' : 'failed', error: error.message, finishedAt: now() });
          notify('video-project-export', project, record);
        }).catch(() => {});
      }
    }, { exportId }); return result;
  }
  async function filmOperation(environmentId, projectId, exportId, body, operation) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId));
    const revision = requireRevision(body), id = identifier(exportId, 'saved film');
    if (Object.keys(body).some(key => !['revision', ...(operation === 'saveFilm' ? ['saveFolder'] : [])].includes(key))) throw fail(400, 'Provide the current film revision and save folder.');
    if (typeof media[operation] !== 'function') throw fail(503, 'Saved film management is unavailable.');
    return commit(environmentId, projectId, async project => {
      if (active(project)) throw fail(409, 'Wait for the current sequence or film to finish.');
      const record = project.exports.find(item => item.id === id);
      if (!record || record.status !== 'complete') throw fail(404, 'Choose a completed film in this project.');
      if (operation === 'restoreExport' && record.deletedAt && project.exports.filter(item => !item.deletedAt).length >= 32) throw fail(409, 'Delete an old film before restoring another film to this project.');
      if (typeof media.get !== 'function') throw fail(503, 'Saved film inspection is unavailable.');
      const current = await media.get(environmentId, id);
      if (current.projectId !== projectId || current.environmentId !== environmentId) throw fail(404, 'This film belongs to another project.');
      const updated = await media[operation](environmentId, id, operation === 'saveFilm' ? { folder: body.saveFolder } : undefined);
      if (updated.projectId !== projectId || updated.environmentId !== environmentId) throw fail(404, 'This film belongs to another project.');
      Object.assign(record, updated);
      if (!updated.saveError) delete record.saveError;
    }, { revision });
  }
  async function cancelExport(environmentId, projectId, exportId) {
    assertOrdinaryVideoMutation(owned(environmentId, projectId));
    const project = owned(environmentId, projectId), id = identifier(exportId, 'video export'), record = project.exports.find(item => item.id === id);
    if (!record) throw fail(404, 'This video export does not belong to the selected project.');
    if (record.status !== 'exporting') return dto(project);
    const worker = [...workers.values()].find(item => item.projectId === projectId && item.kind === 'export' && item.exportId === id);
    if (!worker) throw fail(409, 'This video export is no longer running. Refresh the project.');
    worker.controller.abort(fail(499, 'Video export canceled.'));
    return dto(owned(environmentId, projectId));
  }
  function externalChild(environmentId, key) {
    getEnvironment(environmentId);
    const project = [...projects.values()].find(row => row.externalDirector?.workId === key.workId && row.externalDirector?.operationId === key.operationId);
    if (!project || project.environmentId !== environmentId) throw fail(404, 'This exact Director operation has no child in the selected environment.');
    assertExternalDirectorVideoOwner(project, key);
    return owned(environmentId, project.id);
  }
  // Synchronous shared-owner observation, never a persisted running flag or
  // permission to submit. A caller can recheck after an asynchronous read and
  // immediately distinguish its live pre-dispatch worker from a lost ACK.
  function externalPreparing(environmentId, key, { videoProjectId, runId, jobReservation } = {}) {
    try {
      assertExternalDirectorVideoReservation(environmentId, key, jobReservation);
      const project = externalChild(environmentId, key), run = project.run;
      return !closed && project.id === videoProjectId && run?.id === runId
        && run.externalDirector?.workId === key.workId && run.externalDirector.operationId === key.operationId && run.externalDirector.fingerprint === key.fingerprint
        && run.sceneIds?.length === 1 && run.sceneIds[0] === project.scenes[0].id && (!run.currentSceneId || run.currentSceneId === project.scenes[0].id)
        && run.status === 'running' && ['preparing', 'submitting'].includes(run.phase) && !run.nativeDispatchPrepared && !run.currentPromptId && !run.error
        && run.executionEnvironmentId === environmentId && !jobReservation.promptId && !jobReservation.mcpComposerDispatchPrepared
        && ['submitting', 'queued'].includes(jobReservation.status) && !project.scenes[0].candidates.some(candidate => candidate.runId === run.id)
        && [...workers.values()].some(worker => worker.kind === 'generation' && worker.projectId === project.id
          && worker.runId === run.id && !worker.controller.signal.aborted);
    } catch { return false; }
  }
  async function externalObservation(environmentId, key, { jobReservation } = {}) {
    const initial = externalChild(environmentId, key), recordedRun = initial.run;
    let nativeJob, nativeError;
    if (jobReservation?.promptId) {
      try {
        const fetched = normalizeJob(await getJob(environmentId, jobReservation.promptId), environmentId);
        if (fetched.promptId !== jobReservation.promptId || fetched.environmentId !== environmentId || fetched.origin !== 'composer-video'
          || fetched.requestId !== key.operationId || fetched.requestFingerprint !== key.fingerprint || fetched.mcpComposerKind !== 'video' || fetched.mcpComposerRequest !== true)
          throw fail(409, 'The recovered native result is not owned by this exact Director operation.');
        nativeJob = fetched;
      } catch { nativeError = 'The exact native job could not be verified. Retain this operation and do not resubmit it.'; }
    } else if (jobReservation) nativeJob = clone(jobReservation);
    const workerOwnsRun = recordedRun && [...workers.values()].some(worker => worker.projectId === initial.id && worker.runId === recordedRun.id);
    if (nativeJob?.promptId && recordedRun && !workerOwnsRun) {
      await commit(environmentId, initial.id, project => {
        assertExternalDirectorVideoOwner(project, key);
        if (project.run?.id !== recordedRun.id) throw fail(409, 'The recorded Director child run changed during native reconciliation.');
        const target = project.scenes[0], before = JSON.stringify({ run: project.run, candidates: target.candidates });
        let candidate = target.candidates.find(row => row.promptId === nativeJob.promptId);
        if (candidate && candidate.runId !== project.run.id) throw fail(409, 'The native result was recorded by another child run.');
        const next = { ...clone(nativeJob), environmentId, settings: clone(candidate?.settings || target.settings), runId: project.run.id, continuation: null,
          ...(candidate?.graph ? { graph: clone(candidate.graph) } : {}), ...(candidate?.takeNumber ? { takeNumber: candidate.takeNumber } : {}) };
        if (candidate) { Object.keys(candidate).forEach(name => delete candidate[name]); Object.assign(candidate, next); }
        else { candidate = next; appendTake(target, candidate); }
        project.run.currentPromptId = nativeJob.promptId;
        if (nativeJob.status === 'complete' && nativeJob.files?.length) {
          videoFile(nativeJob); project.run.status = 'complete'; project.run.phase = 'complete'; project.run.error = null;
          project.run.finishedAt ||= now(); project.run.currentSceneId = null;
        } else if (['failed', 'canceled'].includes(nativeJob.status)) {
          project.run.status = nativeJob.status; project.run.phase = nativeJob.status; project.run.error = nativeJob.error || null;
          project.run.finishedAt ||= now(); project.run.currentSceneId = null;
        } else if (ACTIVE.has(nativeJob.status)) {
          if (project.run.status !== 'stopping') project.run.status = 'running';
          project.run.phase = 'generating'; project.run.currentSceneId = target.id;
        }
        project.runs = [...project.runs.filter(row => row.id !== project.run.id), clone(project.run)].slice(-100);
        return before !== JSON.stringify({ run: project.run, candidates: target.candidates });
      }, { bump: false });
    }
    const project = await dto(externalChild(environmentId, key));
    const candidate = project.scenes[0].candidates.find(row => row.runId === project.run?.id);
    return { project, run: project.run, ...(candidate ? { candidate } : {}), ...(nativeJob ? { nativeJob } : {}), ...(nativeError ? { nativeError } : {}) };
  }
  const externalBridge = createExternalDirectorVideoBridge({
    async ensure(environmentId, intent, metadata) {
      const receipt = { reused: false };
      const project = await create(environmentId, { name: intent.name, autoReleaseMemory: intent.autoReleaseMemory, executionBinding: intent.executionBinding,
        scenes: [intent.scene], timeline: [], clips: [] }, { externalDirector: metadata, receipt });
      return { project, reused: receipt.reused };
    },
    async start(environmentId, key, options) {
      const project = externalChild(environmentId, key);
      if (project.run) return { project: await dto(project), run: clone(project.run), reused: true };
      if (options.jobReservation.promptId || options.jobReservation.mcpComposerDispatchPrepared)
        throw fail(409, 'The native reservation may already have dispatched. Inspect this exact Director operation; it cannot be launched again.');
      const receipt = { reused: false };
      const result = await generateProject(environmentId, project.id, { revision: project.revision, sceneIds: [project.scenes[0].id], executionBinding: project.executionBinding }, { ...options, key, receipt });
      return { project: result, run: result.run, reused: receipt.reused };
    },
    get: externalObservation,
    async stop(environmentId, key, options) {
      const before = await externalObservation(environmentId, key, options);
      await stop(environmentId, before.project.id, key);
      return externalObservation(environmentId, key, options);
    },
  });
  async function handle({ method, path, query, body = {} }) {
    if (path === '/api/comfy/video/projects') {
      if (method !== 'GET') throw fail(405, 'The shared saved video work list requires GET.');
      const values = query instanceof URLSearchParams ? Object.fromEntries(query) : query || {};
      if (query instanceof URLSearchParams && [...query.keys()].length !== new Set(query.keys()).size
        || Object.keys(values).some(key => key !== 'includeDeleted') || values.includeDeleted !== undefined && !['true', 'false'].includes(values.includeDeleted)) throw fail(400, 'Choose whether to include deleted saved works.');
      return { data: await runOperation(() => listAll({ includeDeleted: values.includeDeleted === 'true' })) };
    }
    const film = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/projects\/([^/]+)\/exports\/([^/]+)\/(save|delete|restore)$/);
    if (film) {
      if (method !== 'POST') throw fail(405, 'Saved film actions require POST.');
      return { data: await runOperation(() => filmOperation(film[1], film[2], film[3], body, { save: 'saveFilm', delete: 'trashExport', restore: 'restoreExport' }[film[4]])) };
    }
    const cancel = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/projects\/([^/]+)\/exports\/([^/]+)\/cancel$/);
    if (cancel) {
      if (method !== 'POST') throw fail(405, 'Video export cancellation requires POST.');
      return { status: 202, data: await runOperation(() => cancelExport(cancel[1], cancel[2], cancel[3])) };
    }
    const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/projects(?:\/([^/]+)(?:\/(save|duplicate|delete|restore|generate|stop|export|takes\/remove))?)?$/);
    if (!match) return null;
    const [, environmentId, projectId, action] = match;
    if (!projectId && method === 'GET') {
      const values = query instanceof URLSearchParams ? Object.fromEntries(query) : query || {};
      if (Object.keys(values).some(key => key !== 'includeDeleted') || values.includeDeleted !== undefined && !['true', 'false'].includes(values.includeDeleted)) throw fail(400, 'Choose whether to include deleted saved works.');
      return { data: await runOperation(() => list(environmentId, { includeDeleted: values.includeDeleted === 'true' })) };
    }
    if (!projectId && method === 'POST') return { status: 201, data: await runOperation(() => create(environmentId, body)) };
    if (projectId && !action && method === 'GET') return { data: await runOperation(() => get(environmentId, projectId)) };
    const operations = { save, duplicate, delete: (env, id, body) => setDeleted(env, id, body, true), restore: (env, id, body) => setDeleted(env, id, body, false), generate: generateProject, stop: (env, id) => stop(env, id), export: exportProject, 'takes/remove': removeTake };
    if (projectId && action && method === 'POST') return { ...(action === 'generate' || action === 'export' ? { status: 202 } : action==='duplicate'?{status:201}:{}), data: await runOperation(() => operations[action](environmentId, projectId, body)) };
    throw fail(405, 'This video project action does not support that method.');
  }
  return {
    directorExternal: Object.freeze({
      isPreparing: externalPreparing,
      ensure: (env, input) => runOperation(() => externalBridge.ensure(env, input)),
      start: (env, key, options) => runOperation(() => externalBridge.start(env, key, options)),
      get: (env, key, options) => runOperation(() => externalBridge.get(env, key, options)),
      stop: (env, key, options) => runOperation(() => externalBridge.stop(env, key, options)),
    }),
    list: (env, options) => runOperation(() => list(env, options)), listAll: options => runOperation(() => listAll(options)), create: (env, body) => runOperation(() => create(env, body)), get: (env, id) => runOperation(() => get(env, id)),
    save: (env, id, body) => runOperation(() => save(env, id, body)), generate: (env, id, body) => runOperation(() => generateProject(env, id, body)),
    createMusicVideo: (env, body, metadata) => runOperation(() => createMusicVideo(env, body, metadata)),
    createInfluencerVideo: (env, body, metadata) => runOperation(() => createInfluencerVideo(env, body, metadata)),
    setMusicVideoMetadata: (env, id, body) => runOperation(() => setMusicVideoMetadata(env, id, body)),
    duplicate: (env, id, body) => runOperation(() => duplicate(env, id, body)),
    delete: (env, id, body) => runOperation(() => setDeleted(env, id, body, true)), restore: (env, id, body) => runOperation(() => setDeleted(env, id, body, false)),
    removeTake: (env, id, body) => runOperation(() => removeTake(env, id, body)),
    configureDirectorVerification: (env, id, context, inspector, reviseTakeDirection) => runOperation(() => configureDirectorVerification(env, id, context, inspector, reviseTakeDirection)),
    saveExport: (env, id, exportId, body) => runOperation(() => filmOperation(env, id, exportId, body, 'saveFilm')),
    deleteExport: (env, id, exportId, body) => runOperation(() => filmOperation(env, id, exportId, body, 'trashExport')),
    restoreExport: (env, id, exportId, body) => runOperation(() => filmOperation(env, id, exportId, body, 'restoreExport')),
    stop: (env, id) => runOperation(() => stop(env, id)), exportProject: (env, id, body) => runOperation(() => exportProject(env, id, body)), cancelExport: (env, id, exportId) => runOperation(() => cancelExport(env, id, exportId)), handle,
    isDirectorInspectionOwner: input => { const project = projects.get(input.videoProjectId); return project?.environmentId === input.ownerEnvironmentId && project.run?.id === input.runId
      && project.run.status === 'running' && project.run.phase === 'checking-take' && project.directorVerification?.required === true
      && (project.run.executionEnvironmentId || project.environmentId) === input.environmentId; },
    busy: (env, options = {}) => [...projects.values()].some(project => RUNNING.has(project.run?.status) && (!env || (project.run.executionEnvironmentId || project.environmentId) === env)
      && !(options.exceptInspection?.videoProjectId === project.id && options.exceptInspection.runId === project.run.id && project.run.status === 'running'
        && project.run.phase === 'checking-take' && project.directorVerification?.required === true)
      || project.exports.some(record => record.status === 'exporting' && (!env || (record.executionEnvironmentId || project.environmentId) === env))),
    activityEvents: () => [...projects.values()].filter(project => !project.externalDirector).flatMap(project => [...(project.runs || []).filter(run => run.id !== project.run?.id), ...(project.run ? [project.run] : [])].map(run => activityEvent('video-project-run', project, run)).concat(project.exports.map(record => activityEvent('video-project-export', project, record)))),
    referencedPromptIds: env => new Set([...projects.values()].flatMap(promptReferences)
      .concat([...deferredProjects.values()].flatMap(item => item.promptReferences)).filter(([environment]) => !env || environment === env).map(([, promptId]) => promptId)),
    referencedAssetIds: () => new Set([...projects.values()].flatMap(assetReferences).concat([...deferredProjects.values()].flatMap(item => item.assetIds))),
    close() {
      if (closing) return closing; closed = true;
      for (const worker of workers.values()) worker.controller.abort(new Error('AWIW is shutting down.'));
      closing = Promise.allSettled([...pending]).then(async () => {
        for (const worker of workers.values()) worker.controller.abort(new Error('AWIW is shutting down.'));
        await Promise.allSettled([...workers.values()].map(worker => worker.promise));
        await Promise.allSettled([...locks.values()]);
      }); return closing;
    },
  };
}
