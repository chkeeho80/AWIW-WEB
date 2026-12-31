import { isObject as plain } from './plain-values.mjs';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createVoiceAudioSources, VOICE_AUDIO_UPLOAD_LIMIT } from './voice-audio-sources.mjs';
import { voiceAudioGeneration } from './voice-assets.mjs';
import { createVoicePresets } from './voice-presets.mjs';
import { normalizeVoiceRequest, speechModelId, SPEECH_TAKES, SPEECH_TEXT_LIMIT, DIRECTION_LIMIT } from './voice-request.mjs';
import { createVoiceDirection } from './voice-direction.mjs';
import { VOICE_REFERENCE_SECONDS } from './voice-runtime.mjs';
import { voiceTranscriptionTiming } from './voice-transcription-timing.mjs';
import { VOICE_ALIGNER_MODEL } from './voice-model-catalog.mjs';
import { withStartupState } from './saved-work-startup.mjs';
import { createGalleryWaveforms, waveformBins } from './gallery-waveform.mjs';
import { fail } from './app-error.mjs';
import { troubleText } from './file-trouble.mjs';
import { caseKey as fold } from './file-paths.mjs';

const prerequisiteCode = 'voice-comfy-python-required';
const prerequisiteStates = new Set(['preparing','failed','missing','incomplete','unsupported','unknown']);
function publicSetupPrerequisite(error) {
  if(error?.code!==prerequisiteCode||error?.action!=='openLauncher')return null;
  const status=prerequisiteStates.has(error.prerequisite?.status)?error.prerequisite.status:'unknown';
  return {code:prerequisiteCode,action:'openLauncher',message:'Voice preparation needs a local ComfyUI Python runtime. Open Launcher to check ComfyUI preparation.',
    prerequisite:{id:'comfy-python',required:true,ready:false,status,code:prerequisiteCode,action:'openLauncher'}};
}
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const signature = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const text = (value, maximum, label, fallback = '') => {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value)) throw fail(400, `Provide valid ${label} up to ${maximum} characters.`);
  return value;
};
const filename = value => text(value, 160, 'Voice output name', 'Voice recording').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/[. ]+$/g, '').trim().slice(0, 100) || 'Voice recording';
function outputFolder(value = '') {
  if (typeof value !== 'string' || value.length > 180) throw fail(400, 'Choose a relative Voice save folder up to 180 characters.');
  if (!value) return '';
  const folder = value.replaceAll('\\', '/'), parts = folder.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[<>:"|?*\x00-\x1f]/.test(part) || /[. ]$/.test(part)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw fail(400, 'Choose a relative subfolder inside the Voice output folder.');
  return folder;
}
function validCopyTarget(value, { optionalFolder = false } = {}) {
  if (!plain(value) || typeof value.filename !== 'string' || path.basename(value.filename) !== value.filename
    || /[\\/\x00-\x1f]/.test(value.filename) || !value.filename.toLowerCase().endsWith('.wav')) return false;
  try { return optionalFolder && value.folder === undefined || outputFolder(value.folder) === value.folder; } catch { return false; }
}
async function copyResultBytes(input, output, existing = false) {
  const before = await input.stat(), previous = await output.stat();
  if (existing && (!previous.isFile() || previous.size !== before.size)) throw fail(409, 'The pinned Voice output already contains a different file. Its file was preserved.');
  const buffer = Buffer.alloc(1024 * 1024), compare = existing ? Buffer.alloc(buffer.length) : null;
  let offset = 0;
  while (offset < before.size) {
    const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, before.size - offset), offset);
    if (!bytesRead) throw fail(409, 'The generated speech changed while saving.');
    let completed = 0;
    while (completed < bytesRead) {
      if (existing) {
        const next = await output.read(compare, completed, bytesRead - completed, offset + completed);
        if (!next.bytesRead) throw fail(409, 'The pinned Voice output is incomplete. Its file was preserved.');
        completed += next.bytesRead;
      } else {
        const next = await output.write(buffer, completed, bytesRead - completed, offset + completed);
        if (!next.bytesWritten) throw fail(500, 'Voice audio saving did not complete.');
        completed += next.bytesWritten;
      }
    }
    if (existing && !buffer.subarray(0, bytesRead).equals(compare.subarray(0, bytesRead))) throw fail(409, 'The pinned Voice output already contains a different file. Its file was preserved.');
    offset += bytesRead;
  }
  if (signature(await input.stat()) !== signature(before)) throw fail(409, 'The generated speech changed while saving.');
  if (existing && signature(await output.stat()) !== signature(previous)) throw fail(409, 'The pinned Voice output changed while checking.');
  if (!existing) await output.sync();
}
const active = run => ['queued', 'running'].includes(run.status);
const speechProfile = (catalog, modelId) => (Array.isArray(catalog.ttsModels) ? catalog.ttsModels : [catalog.tts]).find(item => item?.modelId === modelId) || (modelId === speechModelId() ? catalog.tts : null);

async function directoryAnchor(directory, create = true) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw fail(500, 'Voice storage must use an absolute application directory.');
  const resolved = path.resolve(directory);
  // Check existing ancestors before mkdir, then pin the final folder identity.
  let current = path.parse(resolved).root;
  for (const part of path.relative(current, resolved).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat;
    try { stat = await fs.lstat(current); }
    catch (error) { if (error.code !== 'ENOENT') throw error; if (!create) throw error; await fs.mkdir(current); stat = await fs.lstat(current); }
    if (!stat.isDirectory() || stat.isSymbolicLink() || fold(await fs.realpath(current)) !== fold(current)) throw fail(403, 'Voice storage cannot contain redirected folders.');
  }
  const root = await fs.realpath(resolved), initial = await fs.lstat(root);
  async function guard() {
    const stat = await fs.lstat(resolved);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.dev !== initial.dev || stat.ino !== initial.ino || fold(await fs.realpath(resolved)) !== fold(root)) throw fail(403, 'Voice storage moved. Restart the application before saving.');
  }
  const owned = name => { const file = path.resolve(root, name); if (path.dirname(file) !== root || path.basename(name) !== name) throw fail(403, 'Invalid Voice storage path.'); return file; };
  return { root, guard, owned };
}

export { normalizeVoiceRequest };
const VOICE_STATE_LIMIT_BYTES = 16 * 1024 * 1024, VOICE_STATE_HEADROOM_BYTES = 1024 * 1024;

// Voice is intentionally independent of Radio's cast/script contract. Its
// immutable runs contain one utterance or one transcription and its source.
export async function createVoiceService({ directory, outputDirectory, runtime, resolveAudioAsset, indexMusicAsset, saveTranscript, presetDirectory, beforeRun = async () => {}, askAi = null, waveformOptions = {}, clock = () => Date.now(), onActivity = () => {}, onKeptVoice, works = null } = {}) {
  if (typeof runtime?.inspect !== 'function' || typeof runtime?.synthesize !== 'function' || typeof runtime?.transcribe !== 'function') throw new TypeError('Voice requires speech synthesis and transcription runtime adapters.');
  const storage = await directoryAnchor(directory), outputs = await directoryAnchor(outputDirectory), results = await directoryAnchor(path.join(storage.root, 'results'));
  const uploads = await createVoiceAudioSources({ directory: path.join(storage.root, 'sources') });
  const presets = createVoicePresets({ directory: presetDirectory });
  const statePath = storage.owned('state.json');
  let state = { version: 1, runs: [], sources: [] };
  try {
    const stat = await fs.lstat(statePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > VOICE_STATE_LIMIT_BYTES) throw fail(403, 'Voice history storage is invalid.');
    const loaded = JSON.parse(await fs.readFile(statePath, 'utf8'));
    if (loaded.version !== 1 || !Array.isArray(loaded.runs) || !Array.isArray(loaded.sources)) throw fail(409, 'Voice history needs recovery before it can be replaced.');
    // Never accept recovered filesystem paths: all private result names derive
    // from UUIDs. Durable leaf names and optional relative folders are checked
    // separately, including records pinned before an interrupted asset save.
    if (loaded.runs.some(run => !uuid(run.id) || !['tts', 'stt'].includes(run.kind) || !plain(run.settings)
      || run.copy && !validCopyTarget(run.copy, { optionalFolder: true })
      || run.saveTarget && (run.kind !== 'tts' || !validCopyTarget(run.saveTarget)
        || run.copy && (run.copy.filename !== run.saveTarget.filename || (run.copy.folder || '') !== run.saveTarget.folder)))
      || loaded.sources.some(source => !uuid(source.id) || !uuid(source.uploadId))) throw fail(409, 'Voice history contains an invalid record.');
    const { _awiwStartup, ...savedState } = loaded;
    void _awiwStartup;
    state = savedState;
    for (const run of state.runs) if (active(run)) { run.status = 'failed'; run.phase = 'interrupted'; run.error = 'The application restarted before this Voice run completed. Its original input was preserved.'; run.updatedAt = new Date(clock()).toISOString(); }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const store = createAtomicStateStore({ path: statePath, initialState: state });
  let closed = false, draining = null, setupTask = null, setupController = null, setupState = { status: 'idle' };
  const controllers = new Map(), saves = new Map(), heard = new Set(), pending = new Set(), admittedSubmissions = new Map();
  const inEnglish = createVoiceDirection({ ask: askAi });
  const waveformScratch = await directoryAnchor(path.join(storage.root, 'waveforms'));
  const waveforms = createGalleryWaveforms({ ...waveformOptions, scratchDir: waveformScratch.root, validateScratch: waveformScratch.guard });
  const stamp = () => new Date(clock()).toISOString();
  async function persist() { await storage.guard(); await store.save(withStartupState('voice', state, state.runs.some(active))); }
  const observe = run => { try { onActivity({ kind: 'voice', data: publicRun(run) }); } catch { /* History observers do not invalidate creation. */ } };
  const track = work => { if (closed) return Promise.reject(fail(503, 'Voice is shutting down.')); const promise = Promise.resolve().then(work); pending.add(promise); promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise; };
  function findRun(id) { const run = uuid(id) && (state.runs.find(item => item.id === id) || (setupState.id === id ? setupState : null)); if (!run) throw fail(404, 'Voice run was not found.'); return run; }
  function findSource(id) { const source = uuid(id) && state.sources.find(item => item.id === id); if (!source) throw fail(404, 'Voice audio source was not found.'); return source; }
  function publicSource(source) { const { uploadId, ...value } = source; return { ...structuredClone(value), ...(source.voice ? { name: source.voice.name } : {}), url: `/api/voice/sources/${source.id}/file` }; }
  function publicRun(run) {
    const { copy, ...value } = run;
    delete value.saveTarget;
    const result = value.result ? { ...value.result, ...(run.kind === 'tts' ? { url: `/api/voice/runs/${run.id}/file` } : {}) } : undefined;
    if (result) delete result.signature;
    return structuredClone({ ...value, ...(result ? { result } : {}), ...(value.source ? { source: publicSource(value.source) } : {}), ...(value.referenceSource ? { referenceSource: publicSource(value.referenceSource) } : {}), ...(copy ? { outputPath: path.join(outputs.root, copy.folder || '', copy.filename), saveFolder: path.join(outputs.root, copy.folder || '') } : {}) });
  }
  const savedResult = run => ({run:publicRun(run),...(run.saved?.type==='voice-work'?{work:structuredClone(run.saved)}:{asset:structuredClone(run.saved)})});
  async function sourceFile(source) { const file = await uploads.resolve('voice', source.uploadId); if (file.revision !== source.revision) throw fail(409, 'The selected Voice audio changed. Import its current version.'); return file; }
  async function openSource(id) {
    const source = findSource(id), file = await sourceFile(source);
    await file.assertCurrent(); const handle = await fs.open(file.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try { await file.assertCurrent(); return { handle, mime: file.mimeType, cacheKey: source.revision }; } catch (error) { await handle.close(); throw error; }
  }
  async function putSource(given) {
    // onlyHeard: put in to be listened to once; one the app was closed on goes at the next start.
    const { onlyHeard, ...body } = plain(given) ? given : { given };
    if ( Object.keys(body).some(key => !['name', 'dataUrl', 'assetId', 'presetId', 'runId'].includes(key))) throw fail(400, 'Choose an audio file, registered audio asset, finished speech or bundled voice preset.');
    let uploadBody = body, assetId, preset, spoken;
    if (body.presetId !== undefined) {
      if (Object.keys(body).some(key => key !== 'presetId')) throw fail(400, 'Choose a bundled voice preset without another audio source or file path.');
      const bundled = await presets.load(body.presetId); preset = bundled.preset;
      uploadBody = { name: bundled.name, dataUrl: bundled.dataUrl };
    }
    if (body.runId !== undefined) {
      if (Object.keys(body).some(key => key !== 'runId')) throw fail(400, 'Choose finished speech without another audio source.');
      const run = findRun(body.runId), before = state.sources.find(source => source.runId === run.id);
      if (before) return publicSource(before);
      const opened = await openResult(run);
      try { uploadBody = { name: filename(run.settings.text.slice(0, 40)) + '.wav', dataUrl: 'data:audio/wav;base64,' + (await opened.handle.readFile()).toString('base64') }; } finally { await opened.handle.close(); }
      spoken = run;
    }
    if (body.assetId !== undefined) {
      if (typeof resolveAudioAsset !== 'function' || typeof body.assetId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(body.assetId) || body.dataUrl !== undefined) throw fail(400, 'Choose a registered audio asset without a file path.');
      const resolved = await resolveAudioAsset(body.assetId); await resolved.assertCurrent();
      const handle = await fs.open(resolved.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      let bytes;
      try {
        const before = await handle.stat();
        if (!before.isFile() || before.size < 1 || before.size > VOICE_AUDIO_UPLOAD_LIMIT) throw fail(413, 'Choose audio up to 128 MiB for Voice transcription.');
        bytes = await handle.readFile();
        if (signature(await handle.stat()) !== signature(before)) throw fail(409, 'The registered audio changed while importing.');
        await resolved.assertCurrent();
      } finally { await handle.close(); }
      uploadBody = { name: resolved.filename, dataUrl: `data:${resolved.mimeType};base64,${bytes.toString('base64')}` }; assetId = body.assetId;
    }
    const uploaded = await uploads.put('voice', uploadBody), source = { id: randomUUID(), uploadId: uploaded.source.uploadId, name: uploaded.filename, mimeType: uploaded.mimeType, size: uploaded.size, revision: uploaded.revision, createdAt: stamp(), ...(onlyHeard === true ? { onlyHeard } : {}), ...(assetId ? { assetId } : {}), ...(spoken ? { runId: spoken.id, referenceText: spoken.settings.text, duration: spoken.result.duration } : {}),
      ...(preset ? { presetId: preset.id, presetLabel: preset.name, referenceText: preset.referenceText, language: preset.language, gender: preset.gender, duration: preset.duration, sha256: preset.sha256, attribution: structuredClone(preset.attribution) } : {}) };
    state.sources.push(source);
    try { await persist(); } catch (error) { state.sources.splice(state.sources.indexOf(source), 1); await uploads.discard('voice', source.uploadId).catch(() => {}); throw error; }
    return publicSource(source);
  }
  // A voice kept under a name, to go on speaking with: a finished voice, or a recording with the words said in it.
  const voices = () => state.sources.filter(source => source.voice).sort((a, b) => b.voice.keptAt.localeCompare(a.voice.keptAt)).map(publicSource);
  function notifyKept(source){
    if(!source.runId||!onKeptVoice)return;
    try { onKeptVoice(source,state.runs.find(r=>r.id===source.runId)); }
    catch { /* A memory failure cannot undo a successful voice save. */ }
  }
  function savedDirections(ids){
    const wanted=new Set(ids),saved=new Map();
    for(const run of state.runs){
      const id=run.saved?.assetId;
      if(wanted.has(id))saved.set(id,saved.has(id)?null:run);
    }
    return saved;
  }
  function keptDirections(ids){
    const wanted=new Set(ids),sources=new Map(),found=new Map();
    for(const source of state.sources){
      if(source.voice&&source.runId&&wanted.has(source.id))sources.set(source.runId,source);
    }
    for(const run of state.runs){
      const source=sources.get(run.id);
      if(!source)continue;
      const keptAt=source.voice.keptAt;
      found.set(source.id,{source,run,recording:()=>sourceFile(source),available:async()=>{
        const file=await sourceFile(source);
        await file.assertCurrent();
        return source.voice?.keptAt===keptAt&&state.sources.includes(source)&&state.runs.includes(run);
      }});
    }
    return found;
  }
  async function keepVoice(body) {
    if (!plain(body) || Object.keys(body).some(key => !['runId', 'sourceId', 'name', 'referenceText'].includes(key)) || (body.runId === undefined) === (body.sourceId === undefined)) throw fail(400, 'Choose one finished speech or recording to keep as a voice.');
    const name = text(body.name, 80, 'voice name').trim(), words = text(body.referenceText, 3000, 'reference transcript').trim();
    if (!name) throw fail(400, 'Give the voice a name.');
    const source = findSource(body.sourceId ?? (await putSource({ runId: body.runId })).id), before = structuredClone(source);
    if (!words && !source.referenceText) throw fail(400, 'Enter the exact words spoken in the reference recording.');
    source.voice = { name, keptAt: source.voice?.keptAt || stamp() }; if (words) source.referenceText = words;
    try { await persist(); } catch (error) { delete source.voice; Object.assign(source, before); throw error; }
    if(!before.voice)notifyKept(source);
    return publicSource(source);
  }
  // Only the name goes: works that spoke with it keep the recording they used.
  async function dropVoice(id) {
    const source = findSource(id); if (!source.voice) throw fail(404, 'This voice is not kept.');
    delete source.voice; await persist(); notifyKept(source); await dropUnused([source]); return { id };
  }
  async function openResult(run) {
    if (run.kind !== 'tts' || run.status !== 'complete' || !run.result?.signature) throw fail(409, 'Complete speech generation before opening its audio.');
    await results.guard(); const file = results.owned(run.id + '.wav'), info = await fs.lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || signature(info) !== run.result.signature) throw fail(409, 'The generated speech changed or is unavailable. Generate it again.');
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    if (signature(await handle.stat()) !== run.result.signature) { await handle.close(); throw fail(409, 'The generated speech changed while opening.'); }
    return { handle, mime: 'audio/wav', cacheKey: run.id };
  }
  async function execute(run) {
    const controller = new AbortController(); controllers.set(run.id, controller);
    run.status = 'running'; run.phase = 'loading'; run.startedAt = stamp(); run.updatedAt = stamp();
    let lastProgressWrite = 0;
    const onProgress = progress => {
      if (controller.signal.aborted || run.status !== 'running') return;
      run.phase = typeof progress?.phase === 'string' ? progress.phase.slice(0, 80) : run.phase;
      if (typeof progress?.message === 'string') run.message = progress.message.slice(0, 1000);
      if (Number.isFinite(progress?.progress)) run.progress = Math.max(0, Math.min(1, progress.progress));
      run.updatedAt = stamp(); observe(run);
      if (clock() - lastProgressWrite > 1000) { lastProgressWrite = clock(); persist().catch(() => {}); }
    };
    try {
      await persist(); observe(run);
      await beforeRun({ id: run.id, kind: run.kind, signal: controller.signal }); controller.signal.throwIfAborted();
      if (run.kind === 'tts') {
        await results.guard();
        const outputPath = results.owned(run.id + '.wav');
        const reference = run.referenceSource ? await sourceFile(run.referenceSource) : null;
        await reference?.assertCurrent();
        const { direction } = run.settings, said = direction ? (await inEnglish(direction, { signal: controller.signal })).english : '';
        if (said !== direction) run.settings = { ...run.settings, direction: said, directionWords: run.settings.directionWords || direction };
        const generated = await runtime.synthesize({ ...structuredClone(run.settings), outputPath, ...(reference ? { referencePath: reference.path } : {}) }, { signal: controller.signal, onProgress });
        controller.signal.throwIfAborted();
        await reference?.assertCurrent();
        if (generated.modelId && generated.modelId !== run.settings.modelId) throw fail(502, 'The speech runtime returned a different model. The requested model and reference were preserved.');
        if (generated.outputPath && fold(path.resolve(generated.outputPath)) !== fold(outputPath)) throw fail(500, 'The speech runtime returned an unexpected output location.');
        await results.guard(); const info = await fs.lstat(outputPath);
        if (!info.isFile() || info.isSymbolicLink() || info.size < 44 || info.size > 128 * 1024 * 1024) throw fail(409, 'The speech runtime did not produce a readable WAV recording.');
        run.result = { duration: generated.duration, sampleRate: generated.sampleRate, samples: generated.samples, modelId: generated.modelId || run.settings.modelId, signature: signature(info), ...(plain(generated.reference) ? { reference: structuredClone(generated.reference) } : {}), ...(plain(generated.audioProcessing) ? { audioProcessing: structuredClone(generated.audioProcessing) } : {}) };
      } else {
        const input = await sourceFile(run.source); await input.assertCurrent();
        const generated = await runtime.transcribe({ ...structuredClone(run.settings), inputPath: input.path, maxDuration: run.purpose === 'reference' ? VOICE_REFERENCE_SECONDS[1] : 600, ...(run.purpose === 'reference' ? { purpose: 'reference' } : {}) }, { signal: controller.signal, onProgress });
        controller.signal.throwIfAborted(); await input.assertCurrent();
        if (generated.modelId !== run.settings.modelId) throw fail(502, 'The transcription runtime returned a different model. The requested model was preserved; choose it again after checking its setup.');
        run.result = { text: text(generated.text, 64000, 'transcription text'), language: text(generated.language, 40, 'detected language', run.settings.language), modelId: generated.modelId || run.settings.modelId, ...(Number.isFinite(generated.duration) ? { duration: generated.duration } : {}), timing: voiceTranscriptionTiming(run.settings.modelId) };
      }
      run.status = 'complete'; run.phase = 'complete'; run.progress = 1; delete run.message;
    } catch (error) {
      run.status = controller.signal.aborted ? 'cancelled' : 'failed'; run.phase = run.status; run.error = controller.signal.aborted ? '' : (troubleText(error) || 'Voice generation failed.').slice(0, 4000);
    } finally {
      controllers.delete(run.id); run.updatedAt = stamp(); run.finishedAt = stamp();
      // What could not be written now is written with the next change, or when the app closes; the lines waiting still get their turn.
      await persist().catch(error => console.error('Voice work could not be saved:', error.message)); observe(run);
      if (heard.has(run.sourceId)) await forgetSource(run.sourceId).catch(() => {});
    }
  }
  function drain() {
    if (draining || closed) return;
    draining = Promise.resolve().then(async () => { let run; while (!closed && (run = state.runs.find(item => item.status === 'queued'))) await execute(run); }).catch(error => { console.error('Voice queue stopped:', error.message); }).finally(() => { draining = null; });
  }
  async function submit(body, admission = {}) {
    // Only trusted service callers may reserve an immutable run ID. HTTP
    // request fields never populate this separate internal argument.
    if (admission.requestId !== undefined && (!uuid(admission.requestId) || admission.requestId !== admission.requestId.toLowerCase()
      || typeof admission.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(admission.fingerprint))) throw fail(400, 'Use a valid internal Voice admission.');
    if (admission.assertExecutionAdmission !== undefined && typeof admission.assertExecutionAdmission !== 'function') throw fail(400, 'Use a valid internal Voice admission guard.');
    if (admission.requestId) {
      const existing = state.runs.find(run => run.id === admission.requestId);
      if (existing) {
        if (existing.mcpRequestFingerprint !== admission.fingerprint) throw fail(409, 'This Voice request ID belongs to different inputs.');
        return publicRun(existing);
      }
    }
    if (setupTask) throw fail(409, 'Wait for Voice runtime preparation to finish before generating.');
    const input = normalizeVoiceRequest(body), catalog = await runtime.inspect(), takes = input.kind === 'tts' && admission.takes || 1;
    if (setupTask) throw fail(409, 'Wait for Voice runtime preparation to finish before generating.');
    const selected = input.kind === 'tts' ? speechProfile(catalog, input.settings.modelId) : input.settings.modelId === 'whisper-large-v3-turbo' ? catalog.whisper : catalog.stt || catalog.asr;
    if (!selected?.ready) throw fail(409, selected?.reason || 'Install the selected Voice model from Model Hub before generating.');
    if (input.settings.lora && !selected.loras?.some(item => item.id === input.settings.lora)) throw fail(409, 'The chosen voice LoRA is no longer in the models folder. Choose another or go without one.');
    if (state.runs.filter(active).length + takes > 8) throw fail(409, 'Wait for the queued Voice runs to finish before adding more.');
    // The history file must stay readable at the next start: keep room for the runs already queued to finish.
    if (Buffer.byteLength(JSON.stringify(state, null, 2)) > VOICE_STATE_LIMIT_BYTES - VOICE_STATE_HEADROOM_BYTES) throw fail(409, 'Voice history is full. No new Voice run was added; the existing history was kept.');
    const source = input.sourceId ? structuredClone(findSource(input.sourceId)) : null; let referenceSource = null;
    if (source) await sourceFile(source);
    if (input.referenceSourceId) {
      try { referenceSource = structuredClone(findSource(input.referenceSourceId)); await sourceFile(referenceSource); }
      catch (error) { throw fail(error.statusCode || 409, 'The reference voice recording is missing or changed. Select its original audio again; no other voice was substituted.'); }
    }
    if (closed) throw fail(503, 'Voice is shutting down.');
    await admission.assertExecutionAdmission?.();
    if (closed) throw fail(503, 'Voice is shutting down.');
    const batchId = takes > 1 ? randomUUID() : '';
    const runs = Array.from({ length: takes }, (_, index) => ({ id: admission.requestId || randomUUID(), ...structuredClone(input), ...(batchId ? { batchId, take: index + 1 } : {}), status: 'queued', phase: 'queued', createdAt: stamp(), updatedAt: stamp(),
      ...(admission.requestId ? { mcpRequestFingerprint: admission.fingerprint } : {}), ...(source ? { source } : {}), ...(referenceSource ? { referenceSource } : {}) }));
    // Another number, another person: the takes of one direction differ only in this.
    if (batchId) runs.forEach((run, index) => { run.settings.seed = (run.settings.seed + index) % 2147483648; });
    state.runs.push(...runs);
    try { await persist(); } catch (error) { state.runs = state.runs.filter(run => !runs.includes(run)); throw error; }
    runs.forEach(observe); drain(); return admission.takes ? runs.map(publicRun) : publicRun(runs[0]);
  }
  function submitAdmitted(body, admission) {
    if (!admission?.requestId) return submit(body, admission);
    const previous = admittedSubmissions.get(admission.requestId);
    if (previous) {
      if (previous.fingerprint !== admission.fingerprint) return Promise.reject(fail(409, 'This Voice request ID belongs to different inputs.'));
      return previous.promise;
    }
    const promise = submit(body, admission), entry = { fingerprint: admission.fingerprint, promise };
    admittedSubmissions.set(admission.requestId, entry);
    const finish = () => { if (admittedSubmissions.get(admission.requestId) === entry) admittedSubmissions.delete(admission.requestId); };
    promise.then(finish, finish); return promise;
  }
  async function cancel(id) {
    const run = findRun(id);
    if (run.operation === 'setup') {
      if (setupTask && setupController) { setupController.abort(); setupState.phase = 'cancelling'; setupState.updatedAt = stamp(); observe(setupState); }
      return publicRun(setupState);
    }
    if (run.status === 'queued') { run.status = 'cancelled'; run.phase = 'cancelled'; run.updatedAt = stamp(); run.finishedAt = stamp(); await persist(); observe(run); }
    else if (run.status === 'running') { controllers.get(id)?.abort(); run.phase = 'cancelling'; run.updatedAt = stamp(); await persist(); observe(run); }
    return publicRun(run);
  }
  async function save(id, body) {
    const run = findRun(id);
    if (run.operation === 'setup') throw fail(400, 'Runtime preparation does not create an audio or transcript asset.');
    if (!plain(body) || Object.keys(body).some(key => !['name', 'text', 'folder'].includes(key))) throw fail(400, 'Provide a Voice result name, optional save folder or edited transcription.');
    if (run.status !== 'complete') throw fail(409, 'Complete the Voice run before saving its result.');
    if (run.saved) return savedResult(run);
    if (run.kind === 'stt') {
      if (body.folder !== undefined) throw fail(400, 'Transcriptions are saved as Voice works, without an audio output folder.');
      if (typeof saveTranscript !== 'function') throw fail(503, 'Voice work saving is unavailable. The transcription remains in this work.');
      const transcript = text(body.text ?? run.result.text, 64000, 'transcript text').trim();
      if (!transcript) throw fail(400, 'Enter transcription text before saving.');
      // The first save snapshots the edited text. A retry after an interrupted
      // work save must submit that same body with the same idempotency ID.
      run.transcriptSave ||= { text: transcript, title: filename(body.name || run.source?.name || 'Voice transcript') };
      await persist();
      const work = await saveTranscript({ id: run.id, runId: run.id, title: run.transcriptSave.title, text: run.transcriptSave.text, language: run.result.language, settings: structuredClone(run.settings), source: publicSource(run.source), createdAt: run.createdAt });
      if (!plain(work) || work.type!=='voice-work' || work.workId!=='voice-transcript-'+run.id || work.route!=='#composer/voice') throw fail(500, 'Transcript saving did not return its exact saved Voice work.');
      run.saved = {type:'voice-work',workId:work.workId,route:'#composer/voice',text:run.transcriptSave.text,savedAt:stamp()};
    } else {
      if (typeof indexMusicAsset !== 'function') throw fail(503, 'Audio asset registration is unavailable. Generated speech remains available in this work.');
      await outputs.guard();
      const requestedFolder = outputFolder(body.folder);
      const targetSpec = run.saveTarget || (run.copy
        ? { folder: run.copy.folder || '', filename: run.copy.filename }
        : { folder: requestedFolder, filename: `${filename(body.name || run.settings.text.slice(0, 50))} - ${run.id.slice(0, 8)}.wav` });
      const destination = targetSpec.folder ? await directoryAnchor(path.join(outputs.root, ...targetSpec.folder.split('/'))) : outputs;
      await outputs.guard(); await destination.guard();
      if (!run.saveTarget) { run.saveTarget = targetSpec; await persist(); }
      if (!run.copy) {
        const opened = await openResult(run), targetName = targetSpec.filename, target = destination.owned(targetName);
        let created = null, copiedSignature;
        try {
          let output, existing = false;
          try {
            try { output = await fs.open(target, 'wx', 0o600); created = await output.stat(); }
            catch (error) {
              if (error.code !== 'EEXIST') throw error;
              // The copy may have been published just before its receipt write
              // was interrupted. Adopt only exact bytes, never overwrite it.
              const previous = await fs.lstat(target);
              if (!previous.isFile() || previous.isSymbolicLink()) throw fail(409, 'The pinned Voice output is not a regular file. Its file was preserved.');
              output = await fs.open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
              if (signature(await output.stat()) !== signature(previous)) throw fail(409, 'The pinned Voice output changed while opening.');
              existing = true;
            }
            await copyResultBytes(opened.handle, output, existing);
            copiedSignature = signature(await output.stat());
          } finally { await output?.close(); }
          await outputs.guard(); await destination.guard();
          const copied = await fs.lstat(target);
          if (!copied.isFile() || copied.isSymbolicLink() || signature(copied) !== copiedSignature) throw fail(409, 'The pinned Voice output changed while saving.');
          run.copy = { filename: targetName, ...(targetSpec.folder ? { folder: targetSpec.folder } : {}), signature: signature(copied) }; await persist();
        } catch (error) {
          if (created && !run.copy) {
            const current = await fs.lstat(target).catch(() => null);
            if (current?.isFile() && !current.isSymbolicLink() && current.dev === created.dev && current.ino === created.ino) await fs.unlink(target).catch(() => {});
          }
          throw error;
        }
        finally { await opened.handle.close(); }
      }
      await outputs.guard(); await destination.guard();
      const target = destination.owned(run.copy.filename), info = await fs.lstat(target);
      if (!info.isFile() || info.isSymbolicLink() || signature(info) !== run.copy.signature) throw fail(409, 'The saved Voice recording changed. Its file was preserved.');
      const provenance = voiceAudioGeneration(run, run.referenceSource ? publicSource(run.referenceSource) : null);
      const indexed = await indexMusicAsset(target, { musicGeneration: provenance, outputRoot: outputs.root });
      if (!plain(indexed) || typeof indexed.assetId !== 'string') throw fail(500, 'Voice audio saving did not return its registered asset.');
      run.saved = { assetId: indexed.assetId, route: `#assets/music?asset=${encodeURIComponent(indexed.assetId)}`, filename: run.copy.filename, savedAt: stamp() };
    }
    run.updatedAt = stamp(); await persist(); observe(run); return savedResult(run);
  }
  // A Voice work deleted for good takes the runs only it owned (the shared work owner names them): each run's record
  // and its private result file go. A run still making, being saved or saved (to the Library or as a transcript work)
  // stays: the saved copy is a separate asset and its receipt keeps pointing at it.
  async function forgetRuns(ids) {
    const gone = state.runs.filter(run => ids.includes(run.id) && !active(run) && !saves.has(run.id) && !run.saved && !run.saveTarget && !run.copy && !run.transcriptSave);
    if (!gone.length) return [];
    state.runs = state.runs.filter(run => !gone.includes(run));
    await persist();
    await results.guard();
    for (const run of gone) await fs.unlink(results.owned(run.id + '.wav')).catch(error => { if (error.code !== 'ENOENT') throw error; });
    // The voice samples only those runs used go with them, unless a remaining run or a Voice work (kept or in the
    // trash) still names them. A sample that was never run stays in the list.
    const used = new Set(gone.flatMap(run => [run.sourceId, run.referenceSourceId, run.source?.id]).filter(Boolean));
    await dropUnused(state.sources.filter(source => used.has(source.id)));
    return gone.map(run => run.id);
  }
  async function dropUnused(sources) {
    let kept = JSON.stringify(state.runs); if (works?.reminiqueWorks) await works.reminiqueWorks(collections => { kept += JSON.stringify(collections?.voice || null); });
    const samples = sources.filter(source => !source.voice && !kept.includes(source.id));
    if (!samples.length) return;
    state.sources = state.sources.filter(source => !samples.includes(source)); await persist();
    for (const source of samples) await uploads.discard('voice', source.uploadId).catch(error => { if (error.statusCode !== 404) console.error('AWIW could not remove a voice sample of a deleted work:', error.message); });
  }
  /** A sound put in only to be listened to: once heard, its runs and its copy are of no more use. */
  async function forgetSource(id) {
    // One stopped midway lets go of the file a moment later; it goes then.
    if (state.runs.some(run => run.sourceId === id && active(run))) { heard.add(id); return; }
    heard.delete(id);
    await forgetRuns(state.runs.filter(run => run.sourceId === id).map(run => run.id));
    await dropUnused(state.sources.filter(source => source.id === id));
  }
  // The app was closed while it listened.
  for (const { id } of state.sources.filter(source => source.onlyHeard)) void track(() => forgetSource(id)).catch(error => console.error('AWIW could not remove a sound it had only listened to:', error.message));
  works?.followDeletedWorkRuns('voice', ids => track(() => forgetRuns(ids)));
  function saveOnce(id, body) {
    if (saves.has(id)) return saves.get(id);
    const promise = save(id, structuredClone(body)).finally(() => { if (saves.get(id) === promise) saves.delete(id); }); saves.set(id, promise); return promise;
  }
  async function setup(body) {
    if (!plain(body) || Object.keys(body).some(key => !['kind', 'modelId'].includes(key)) || !['tts', 'stt', 'aligner'].includes(body.kind)) throw fail(400, 'Choose the speech, transcription or lyric alignment runtime to prepare.');
    const modelId = body.kind === 'tts' ? speechModelId({ modelId: body.modelId }) : body.modelId || (body.kind === 'aligner' ? VOICE_ALIGNER_MODEL : 'qwen3-asr-0.6b');
    if (body.kind === 'stt' && !['qwen3-asr-0.6b', 'whisper-large-v3-turbo'].includes(modelId)) throw fail(400, 'Choose a supported transcription runtime.');
    if (body.kind === 'aligner' && modelId !== VOICE_ALIGNER_MODEL) throw fail(400, 'Choose the supported lyric alignment runtime.');
    if (typeof runtime.setup !== 'function') throw fail(503, 'Voice runtime installation is unavailable.');
    if (setupTask) { if (setupState.kind !== body.kind || setupState.settings.modelId !== modelId) throw fail(409, 'Wait for the current Voice runtime setup to finish.'); return structuredClone(setupState); }
    if (state.runs.some(active)) throw fail(409, 'Wait for Voice generation to finish before preparing its runtime.');
    const inventory=await runtime.inspect(),profile=body.kind==='tts'
      ? speechProfile(inventory,modelId)
      : body.kind==='aligner' ? inventory.aligner : inventory[modelId==='whisper-large-v3-turbo'?'whisper':'stt']||inventory.asr;
    // Recheck admission after the read: two simultaneous preparation requests
    // must still share one operation, and new generation cannot be overlooked.
    if(closed)throw fail(503,'Voice is shutting down.');
    if(setupTask){if(setupState.kind!==body.kind||setupState.settings.modelId!==modelId)throw fail(409,'Wait for the current Voice runtime setup to finish.');return structuredClone(setupState);}
    if(state.runs.some(active))throw fail(409,'Wait for Voice generation to finish before preparing its runtime.');
    const prerequisite=profile?.runtimePrerequisite;
    if(profile?.runtimeReady!==true&&prerequisite?.ready===false&&prerequisite.code===prerequisiteCode&&prerequisite.action==='openLauncher')
      throw Object.assign(fail(409,'Voice preparation needs a local ComfyUI Python runtime. Open Launcher to check ComfyUI preparation.'),{code:prerequisiteCode,action:'openLauncher',prerequisite});
    setupController = new AbortController();
    setupState = { id: randomUUID(), status: 'running', kind: body.kind, operation: 'setup', settings: { modelId }, phase: 'preparing', createdAt: stamp(), updatedAt: stamp() };
    observe(setupState);
    setupTask = Promise.resolve().then(async () => {
      try {
        await runtime.setup(body.kind, { modelId, signal: setupController.signal, onProgress: progress => {
          if (typeof progress?.phase === 'string') setupState.phase = progress.phase.slice(0, 80);
          if (typeof progress?.message === 'string') setupState.message = progress.message.slice(0, 1000);
          if (Number.isFinite(progress?.progress)) setupState.progress = Math.max(0, Math.min(1, progress.progress));
          setupState.updatedAt = stamp();
          observe(setupState);
        } });
        setupController.signal.throwIfAborted();
        if (body.kind === 'aligner') {
          const verified = (await runtime.inspect()).aligner;
          if (verified?.modelId !== modelId || verified.runtimeReady !== true) throw fail(502, 'The lyric alignment runtime is still unavailable after preparation. Its model files and existing Voice settings were preserved.');
          setupController.signal.throwIfAborted();
        }
        setupState.status = 'complete'; setupState.phase = 'complete';
      } catch (error) {
        setupState.status = setupController.signal.aborted ? 'cancelled' : 'failed'; setupState.phase = setupState.status;
        const prerequisite=!setupController.signal.aborted&&publicSetupPrerequisite(error);
        setupState.error=setupController.signal.aborted?'':prerequisite?.message||(troubleText(error)||'Voice runtime setup failed.').slice(0,4000);
        if(prerequisite)Object.assign(setupState,{errorCode:prerequisite.code,errorAction:prerequisite.action,runtimePrerequisite:prerequisite.prerequisite});
      }
      finally { setupState.updatedAt = stamp(); setupState.finishedAt = stamp(); observe(setupState); setupTask = null; setupController = null; }
    });
    return structuredClone(setupState);
  }
  async function catalog() { const value = await runtime.inspect(); return { ...value, voicePresets: await presets.list(), setup: structuredClone(setupState), setupStatus: structuredClone(setupState), outputDirectory: outputs.root, output: { root: outputs.root, browseable: true, maxSubfolderLength: 180, formats: ['wav'] }, inputLimitBytes: VOICE_AUDIO_UPLOAD_LIMIT, maxTranscriptionSeconds: 600, maxSpeechCharacters: SPEECH_TEXT_LIMIT, maxDirectionCharacters: DIRECTION_LIMIT, maxTakes: SPEECH_TAKES, referenceMinSeconds: VOICE_REFERENCE_SECONDS[0], referenceMaxSeconds: VOICE_REFERENCE_SECONDS[1], voices: voices(), activeRunCount: state.runs.filter(active).length }; }
  async function measuredWaveform(kind, id, query, signal) {
    const entries = query instanceof URLSearchParams ? [...query] : Object.entries(query);
    if (entries.some(([key]) => key !== 'bins') || entries.length > 1) throw fail(400, 'Choose waveform bins only.');
    const bins = waveformBins(entries[0]?.[1]);
    const opened = kind === 'runs' ? await openResult(findRun(id)) : await openSource(id);
    try {
      const initial = await opened.handle.stat(), expected = signature(initial), revision = createHash('sha256').update(kind + ':' + id + ':' + expected).digest('hex');
      const assertCurrent = async () => {
        const current = kind === 'runs' ? await openResult(findRun(id)) : await openSource(id);
        try { if (signature(await current.handle.stat()) !== expected) throw fail(409, 'The Voice audio changed while preparing its waveform.'); }
        finally { await current.handle.close(); }
      };
      return await waveforms.read({ handle: opened.handle, size: initial.size, revision, assertCurrent, bins, signal });
    } finally { await opened.handle.close(); }
  }
  async function handle({ method, path: route, body = {},query = {}, signal }) {
    if (!route.startsWith('/api/voice/')) return null;
    if (route === '/api/voice/catalog' && method === 'GET') return { data: await track(catalog) };
    if (route === '/api/voice/direction' && method === 'POST') {
      if (!plain(body) || Object.keys(body).some(key => key !== 'text')) throw fail(400, 'Send the voice direction as text.');
      return { data: await track(() => inEnglish(body.text, { signal })) };
    }
    if (route === '/api/voice/voices' && method === 'GET') return { data: { items: voices() } };
    if (route === '/api/voice/voices' && method === 'POST') return { status: 201, data: { voice: await track(() => keepVoice(structuredClone(body))) } };
    const kept = /^\/api\/voice\/voices\/([^/]+)$/.exec(route);
    if (kept && method === 'DELETE') return { data: await track(() => dropVoice(kept[1])) };
    const waveform = /^\/api\/voice\/(runs|sources)\/([^/]+)\/waveform$/.exec(route);
    if (waveform) {
      if (method !== 'GET') throw fail(405, 'Use GET to read an audio waveform.');
      return { data: await track(() => measuredWaveform(waveform[1], waveform[2], query, signal)) };
    }
    if (route === '/api/voice/setup' && method === 'POST') {
      try{return {status:202,data:{setup:await track(()=>setup(body))}};}
      catch(error){const detail=publicSetupPrerequisite(error);if(detail)return {status:409,data:{error:detail}};throw error;}
    }
    if (route === '/api/voice/setup' && method === 'GET') return { data: { setup: structuredClone(setupState) } };
    if (route === '/api/voice/sources' && method === 'POST') return { status: 201, data: { source: await track(() => putSource(structuredClone(body))) } };
    if(route==='/api/voice/sources'&&method==='GET'){
      const params=query instanceof URLSearchParams?Object.fromEntries(query):query;
      if(Object.keys(params).some(key=>!['offset','limit'].includes(key)))throw fail(400,'Use source offset and limit.');
      const offset=Number(params.offset??0),limit=Number(params.limit??30);
      if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw fail(400,'Choose a bounded source page.');
      return {data:{items:state.sources.toReversed().slice(offset,offset+limit).map(publicSource),total:state.sources.length,offset,limit}};
    }
    const sourceDetail=/^\/api\/voice\/sources\/([^/]+)$/.exec(route);
    if(sourceDetail&&method==='GET')return {data:{source:publicSource(findSource(sourceDetail[1]))}};
    const source = route.match(/^\/api\/voice\/sources\/([^/]+)\/file$/);
    if (source && ['GET', 'HEAD'].includes(method)) return { file: await track(() => openSource(source[1])) };
    const run = route.match(/^\/api\/voice\/runs(?:\/([^/]+))?(?:\/(file|save|cancel))?$/);
    if (run) {
      const [, id, action] = run;
      if (method === 'GET' && !id) {
        const params=query instanceof URLSearchParams?Object.fromEntries(query):query;
        if(params.view==='summary'){
          if(Object.keys(params).some(key=>!['view','offset','limit'].includes(key)))throw fail(400,'Use a bounded Voice run summary page.');
          const offset=Number(params.offset??0),limit=Number(params.limit??30);
          if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>100)throw fail(400,'Choose a bounded Voice run page.');
          return {data:{items:state.runs.toReversed().slice(offset,offset+limit).map(run=>({id:run.id,kind:run.kind,status:run.status,phase:run.phase,
            ...(run.purpose?{purpose:run.purpose}:{}),modelId:run.settings?.modelId,createdAt:run.createdAt,updatedAt:run.updatedAt,
            ...(run.sourceId?{sourceId:run.sourceId}:{}),...(run.referenceSourceId?{referenceSourceId:run.referenceSourceId}:{}),
            ...(run.saved?.type==='voice-work'?{work:{type:'voice-work',workId:run.saved.workId,route:'#composer/voice'}}:run.saved?.assetId?{asset:{assetId:run.saved.assetId}}:{})})),total:state.runs.length,offset,limit}};
        }
        return { data: { items: [...state.runs].reverse().map(publicRun) } };
      }
      if (method === 'POST' && !id) {
        const { takes = 1, ...request } = plain(body) ? body : {};
        if (!Number.isInteger(takes) || takes < 1 || takes > SPEECH_TAKES) throw fail(400, `Ask for 1 to ${SPEECH_TAKES} takes.`);
        const runs = await track(() => submit(structuredClone(request), { takes })); return { status: 202, data: { run: runs[0], runs } };
      }
      if (method === 'GET' && id && !action) return { data: { run: publicRun(findRun(id)) } };
      if (method === 'DELETE' && id && !action) return { data: { run: await track(() => cancel(id)) } };
      if (method === 'POST' && action === 'cancel') return { data: { run: await track(() => cancel(id)) } };
      if (['GET', 'HEAD'].includes(method) && action === 'file') return { file: await track(() => openResult(findRun(id))) };
      if (method === 'POST' && action === 'save') return { data: await track(() => saveOnce(id, body)) };
      throw fail(405, 'This Voice action does not support that method.');
    }
    throw fail(404, 'Voice action was not found.');
  }
  await persist();
  return { handle, savedDirections, keptDirections, catalog: () => track(catalog), submit: (body, admission) => track(() => submitAdmitted(structuredClone(body), admission)), get: id => publicRun(findRun(id)), forgetSource: id => track(() => forgetSource(id)), list: () => ({ items: [...state.runs].reverse().map(publicRun) }), cancel: id => track(() => cancel(id)), save: (id, body = {}) => track(() => saveOnce(id, body)), putSource: body => track(() => putSource(body)), activityJobs: () => [...state.runs, ...(setupState.id ? [setupState] : [])].map(publicRun), voices, keepVoice: body => track(() => keepVoice(structuredClone(body))), isBusy: () => Boolean(setupTask) || state.runs.some(active),
    close() { if (closed) return Promise.resolve(); closed = true; setupController?.abort(); for (const controller of controllers.values()) controller.abort(); return Promise.allSettled([runtime.close?.(), waveforms.close(), ...pending, ...(draining ? [draining] : []), ...(setupTask ? [setupTask] : [])]).then(async () => { for (const run of state.runs) if (run.status === 'queued') { run.status = 'cancelled'; run.phase = 'cancelled'; run.updatedAt = stamp(); } await persist(); await store.flush(); await uploads.close(); }); } };
}
