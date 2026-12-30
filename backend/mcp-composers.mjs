import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { composerSchemas, composerSaveSchema } from '../mcp/composer-tools.mjs';
import { composerCatalog, composerJob, composerSettings, voiceTranscriptWork } from '../mcp/composer-projections.mjs';
import { nativeEditRequestSchema, nativeVoiceRequestSchema, nativeVoiceSaveSchema, nativeResultSaveSchema, nativeVoiceResultSaveSchema } from './native-composer-contracts.mjs';
import { nativeComposerSettings, nativeComposerJob, nativeComposerFailure } from '../mcp/native-composer-projections.mjs';
import { fail } from './app-error.mjs';
import { caseKey as fold } from './file-paths.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { isComfyPromptRejection } from './comfy-transport.mjs';

const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const kinds = new Set(['video', 'music', 'image-edit', 'voice']);
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const extensions = { video: /\.(mp4|m4v|mov|webm|mkv|avi|webp)$/i, music: /\.(mp3|wav|flac|ogg|m4a|aac|opus)$/i, 'image-edit': /\.(png|jpe?g|webp|avif)$/i };
const parse = (schema, body) => { const result = schema.safeParse(body); if (!result.success) throw fail(400, 'Use the supported Composer fields and registered asset IDs. Paths, URLs and workflows are not accepted.'); return result.data; };

async function anchorDirectory(directory) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw fail(500, 'MCP Composer storage needs an absolute application directory.');
  const resolved = path.resolve(directory); let current = path.parse(resolved).root;
  for (const part of path.relative(current, resolved).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try { await fs.mkdir(current); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const info = await fs.lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink() || fold(await fs.realpath(current)) !== fold(current)) throw fail(403, 'MCP Composer storage cannot use linked folders.');
  }
  const initial = await fs.lstat(resolved);
  return { root: resolved, async check() {
    const info = await fs.lstat(resolved);
    if (!info.isDirectory() || info.isSymbolicLink() || info.dev !== initial.dev || info.ino !== initial.ino || fold(await fs.realpath(resolved)) !== fold(resolved)) throw fail(403, 'MCP Composer storage moved. Restart before continuing.');
  } };
}

// Only narrow domain ports are accepted. Native reservation rows and immutable
// Voice runs are the acceptance authority; this journal binds the external ID
// and save receipt, never recreates work whose acceptance is uncertain.
export async function createMcpComposers({ directory, video, music, imageEdit, voice, nativeAdmission, isClosing = () => false } = {}) {
  const storage = await anchorDirectory(directory), statePath = path.join(storage.root, 'state.json');
  const ports = { video, music, 'image-edit': imageEdit, voice };
  let state = { version: 1, requests: [] }, closed = false, writeQueue = Promise.resolve();
  const pending = new Map(), saving = new Map();
  try {
    const info = await fs.lstat(statePath);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 64 * 1024 * 1024) throw fail(409, 'MCP Composer admission storage is invalid.');
    state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    if (state?.version !== 1 || !Array.isArray(state.requests) || state.requests.some(row => !kinds.has(row.kind) || !uuid(row.requestId)
      || row.kind !== 'voice' && !id(row.environmentId) || !/^[a-f0-9]{64}$/.test(row.fingerprint)
      || row.nativeId != null && !id(row.nativeId))) throw fail(409, 'MCP Composer admission storage needs recovery.');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  async function persist() {
    const serialized = JSON.stringify(state);
    const work = writeQueue.catch(() => {}).then(async () => {
      await storage.check();
      try { const info = await fs.lstat(statePath); if (!info.isFile() || info.isSymbolicLink()) throw fail(403, 'MCP Composer history was replaced.'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const temporary = path.join(storage.root, 'state-' + randomUUID() + '.tmp');
      try { const output = await fs.open(temporary, 'wx', 0o600); try { await output.writeFile(serialized); await output.sync(); } finally { await output.close(); }
        await storage.check(); await replaceAtomicFile(temporary, statePath);
      } catch (error) { await fs.unlink(temporary).catch(() => {}); throw error; }
    });
    writeQueue = work; return work;
  }
  const key = (kind, environmentId, requestId) => JSON.stringify([kind, environmentId || null, requestId]);
  function ready(kind, environmentId) {
    if (closed || isClosing()) throw fail(503, 'MCP Composer actions are shutting down.');
    if (!kinds.has(kind) || !ports[kind]) throw fail(503, 'This Composer is unavailable.');
    if (kind !== 'voice' && !id(environmentId) || kind === 'voice' && environmentId !== undefined) throw fail(400, 'Choose the registered Composer environment.');
  }
  function owned(kind, environmentId, requestId, native = false) {
    ready(kind, environmentId);
    if (!uuid(requestId)) throw fail(400, 'Use the original lowercase UUID request ID.');
    const record = state.requests.find(row => row.kind === kind && row.environmentId === environmentId && row.requestId === requestId);
    if (!record || (record.nativeInterface === true) !== native) throw fail(404, 'This request is not in retained MCP admission history. Missing history does not prove that generation failed.');
    return record;
  }
  const view = (record, reused) => (record.nativeInterface ? nativeComposerJob : composerJob)({ ...record, ...(reused === undefined ? {} : { reused }) }, { composer: record.kind, environmentId: record.environmentId, requestId: record.requestId });
  async function nativeRecord(record) {
    if (record.nativeResultSource === true) return record.kind === 'voice' ? voice.get(record.nativeId) : {promptId:record.nativeId};
    if (record.kind === 'voice') {
      try { const run = await voice.get(record.requestId); return run?.mcpRequestFingerprint === record.fingerprint ? run : null; }
      catch (error) { if (error.statusCode === 404) return null; throw error; }
    }
    const value = await nativeAdmission?.find?.({ kind: record.kind, environmentId: record.environmentId, requestId: record.requestId });
    if (value && value.requestFingerprint !== record.fingerprint) throw fail(409, 'The native request is bound to different inputs.');
    return value;
  }
  async function reconcile(record) {
    const native = await nativeRecord(record);
    const nativeId = record.kind === 'voice' ? native?.id : native?.promptId || record.nativeId;
    if (!nativeId) {
      if (native && native.mcpComposerDispatchPrepared !== true && native.status === 'failed') record.status = 'failed';
      else if (record.status === 'submitting' && !pending.has(key(record.kind, record.environmentId, record.requestId))) record.status = 'unknown';
      record.recoveryRequired = record.status === 'unknown'; return record;
    }
    record.nativeId = nativeId;
    const job = record.kind === 'voice' ? native : await ports[record.kind].getJob(record.environmentId, nativeId);
    if (!job) throw fail(409, 'The admitted native result is unavailable; do not automatically regenerate.');
    record.status = job.status === 'complete' && job.outputsFinalized === false ? 'running' : job.status;
    record.settings = (record.nativeInterface ? nativeComposerSettings : composerSettings)(job.settings || record.settings);
    if (typeof job.phase === 'string') record.phase = job.phase;
    if (typeof job.progress === 'number') record.progress = job.progress;
    record.recoveryRequired = false;
    if (record.kind === 'voice') {
      record.kindOfVoice = job.kind;
      record.outputs = job.status !== 'complete' ? [] : [{ index: 0, kind: job.kind === 'stt' ? 'text' : 'audio', ...(job.kind === 'stt' ? { text: job.result?.text || '' } : {}) }];
      const conflict = record.nativeInterface && record.saveInput?.text !== undefined && job.transcriptSave
        && record.saveInput.text.trim() !== job.transcriptSave.text;
      if(conflict){record.saveConflict=true;delete record.asset;delete record.work;}
      else if (job.kind === 'stt' && voiceTranscriptWork(job.saved)) { record.work = voiceTranscriptWork(job.saved); delete record.asset; }
      else if (job.saved?.assetId) { record.asset = { assetId: job.saved.assetId }; delete record.work; }
    } else {
      record.outputs = (job.files || []).flatMap((file, index) => file?.type === 'output' && extensions[record.kind].test(file.filename || '')
        ? [{ index, kind: record.kind === 'image-edit' ? 'image' : record.kind === 'music' ? 'audio' : 'video' }] : []);
    }
    return record;
  }
  async function catalog(kind, environmentId) {
    ready(kind, environmentId);
    return composerCatalog(await ports[kind].catalog(environmentId), { composer: kind, environmentId });
  }
  async function prepare(kind, input, record, native = false) {
    const port = ports[kind], environmentId = input.environmentId;
    if(native && kind === 'image-edit') return { ...structuredClone(input.settings), ...(input.characterContext ? { characterContext: structuredClone(input.characterContext) } : {}) };
    if(native && kind === 'voice') return {kind:input.kind,settings:structuredClone(input.settings),
      ...(input.purpose ? {purpose:input.purpose} : {}),...(input.sourceId ? {sourceId:input.sourceId} : {}),
      ...(input.referenceSourceId ? {referenceSourceId:input.referenceSourceId} : {})};
    if (kind === 'video') {
      const settings = { ...input.settings, output: { folder: '', format: 'mp4', embedWorkflow: true } };
      const imported = new Map();
      const source = async assetId => {
        ready(kind, environmentId);
        if (!imported.has(assetId)) imported.set(assetId, await port.source(environmentId, { assetId }));
        const result = imported.get(assetId); if (!id(result?.id)) throw fail(502, 'The registered starting image was not prepared.'); return result.id;
      };
      if (input.sourceAssetId) { settings.sourceId = await source(input.sourceAssetId); settings.mode ??= 'image'; }
      if (input.lastAssetId) settings.lastSourceId = await source(input.lastAssetId);
      if (input.referenceAssetIds && settings.referenceSourceIds?.length) throw fail(400, 'Choose referenceAssetIds or already prepared image sources, not both.');
      if (input.referenceAssetIds) { settings.referenceSourceIds = []; for (const item of input.referenceAssetIds) settings.referenceSourceIds.push(await source(item)); settings.mode ??= 'reference'; }
      if (input.guideAssetId) settings.guideSourceId = await source(input.guideAssetId);
      return { settings, ...(input.name ? { name: input.name } : {}) };
    }
    if (kind === 'music') {
      const settings = { ...input.settings, folder: '' };
      if (settings.taskType === 'repaint') {
        if (typeof port.source !== 'function') throw fail(503, 'Music Repaint source preparation is unavailable.');
        const source = await port.source(environmentId, { assetId: settings.sourceAssetId });
        if (!id(source?.id) || !id(source?.revision)) throw fail(502, 'The registered Music source was not prepared.');
        if (settings.sourceRevision && settings.sourceRevision !== source.revision) throw fail(409, 'The original audio changed. Prepare and review its current revision before editing.');
        settings.sourceRevision = source.revision;
        record.settings = composerSettings(settings);
      }
      return { settings, ...(input.name ? { name: input.name } : {}) };
    }
    if (kind === 'image-edit') {
      ready(kind, environmentId);
      const source = await port.source(environmentId, { assetId: input.assetId });
      if (!id(source?.id) || !Number.isSafeInteger(source.width) || !Number.isSafeInteger(source.height)) throw fail(502, 'The registered editing image was not prepared.');
      const { x, y, width, height } = input.selection;
      if (x + width > source.width || y + height > source.height || source.width * source.height > 40_000_000) throw fail(400, 'Choose a pixel rectangle inside the actual image dimensions.');
      const mask = await sharp({ create: { width: source.width, height: source.height, channels: 3, background: '#000' } })
        .composite([{ input: await sharp({ create: { width, height, channels: 3, background: '#fff' } }).png().toBuffer(), left: x, top: y }]).png().toBuffer();
      const reference = input.referenceAssetId ? await port.source(environmentId, { assetId: input.referenceAssetId }) : null;
      return { ...input.settings, sourceId: source.id, maskDataUrl: 'data:image/png;base64,' + mask.toString('base64'),
        ...(reference ? { referenceSourceId: reference.id } : {}) };
    }
    const settings = { ...input.settings };
    const body = { kind: input.kind, settings };
    if (input.kind === 'stt') {
      if (!input.sourceAssetId || input.referenceAssetId || input.presetId) throw fail(400, 'Choose one registered audio asset for transcription.');
      body.sourceId = (await voice.putSource({ assetId: input.sourceAssetId })).id;
    } else {
      if (input.sourceAssetId || [input.referenceAssetId, input.presetId, input.voiceId].filter(Boolean).length > 1) throw fail(400, 'Choose one reference recording, one kept voice or one bundled preset.');
      if (input.referenceAssetId || input.presetId) {
        const source = await voice.putSource(input.presetId ? { presetId: input.presetId } : { assetId: input.referenceAssetId });
        body.referenceSourceId = source.id; settings.referenceText ||= source.referenceText || '';
      }
      if (input.voiceId) {
        const kept = (await voice.voices()).find(item => item.id === input.voiceId);
        if (!kept) throw fail(404, 'This voice is not kept.');
        body.referenceSourceId = kept.id; settings.referenceText ||= kept.referenceText || '';
      }
    }
    record.kindOfVoice = input.kind; return body;
  }
  async function generate(kind, body, native = false) {
    const input = parse(native ? kind === 'voice' ? nativeVoiceRequestSchema : nativeEditRequestSchema : composerSchemas[kind], body); ready(kind, input.environmentId);
    const fingerprint = hash(input), operationKey = key(kind, input.environmentId, input.requestId);
    const previous = state.requests.find(row => key(row.kind, row.environmentId, row.requestId) === operationKey);
    if (previous && (previous.fingerprint !== fingerprint || (previous.nativeInterface === true) !== native)) throw fail(409, 'This request ID is already bound to different Composer inputs.');
    if (pending.has(operationKey)) { await pending.get(operationKey); return view(await reconcile(owned(kind, input.environmentId, input.requestId,native)), true); }
    if (previous) { await reconcile(previous); await persist(); return view(previous, true); }
    const record = { kind, ...(input.environmentId ? { environmentId: input.environmentId } : {}), requestId: input.requestId, fingerprint,
      ...(native?{nativeInterface:true,...Object.fromEntries(['purpose','sourceId','referenceSourceId'].filter(key=>input[key]!==undefined).map(key=>[key,input[key]]))}:{}),
      status: 'submitting', settings: (native ? nativeComposerSettings : composerSettings)(input.settings), createdAt: new Date().toISOString(), outputs: [] };
    state.requests.push(record);
    const operation = (async () => {
      let reservation, dispatched = false, failurePhase = 'preparing';
      try {
        await persist();
        const prepared = await prepare(kind, input, record,native);
        ready(kind, input.environmentId);
        if (kind === 'voice') {
          // Voice owns its durable run with this ID. Its internal admission
          // metadata prevents adopting an unrelated pre-existing Voice run.
          dispatched = true; failurePhase = 'native-not-dispatched';
          const run = await voice.submit(prepared, { requestId: input.requestId, fingerprint,
            assertExecutionAdmission: async () => { ready(kind, input.environmentId); } });
          if (!id(run?.id)) throw fail(502, 'The Voice request was not confirmed.');
          record.nativeId = run.id;
        } else {
          if (!nativeAdmission?.reserve || !nativeAdmission?.persist || !nativeAdmission?.find) throw fail(503, 'Durable native Composer admission is unavailable.');
          reservation = await nativeAdmission.reserve({ kind, environmentId: input.environmentId, requestId: input.requestId, fingerprint });
          ready(kind, input.environmentId);
          failurePhase = 'native-not-dispatched';
          await ports[kind].generate(input.environmentId, prepared, { jobReservation: reservation,
            ...(kind === 'image-edit' ? { characterRequestId: input.requestId } : {}),
            assertExecutionAdmission: async () => { ready(kind, input.environmentId); reservation.mcpComposerDispatchPrepared = true;
              await nativeAdmission.persist(); ready(kind, input.environmentId); dispatched = true; } });
          if (!id(reservation.promptId)) throw fail(502, 'The native Composer request was not confirmed.');
          record.nativeId = reservation.promptId;
        }
        await reconcile(record); await persist(); return view(record, false);
      } catch (error) {
        // An accepted job can survive a lost acknowledgement or journal write.
        // Reconcile its durable native identity before declaring uncertainty.
        // Nothing is uncertain once ComfyUI itself refused the workflow, or Voice, which lives in this process, holds no such run.
        let recovered = false;
        if (isComfyPromptRejection(error)) dispatched = false;
        try { const native = await nativeRecord(record); if (kind === 'voice' ? id(native?.id) : id(native?.promptId)) { await reconcile(record); recovered = true; } else if (kind === 'voice') dispatched = false; } catch { /* Keep uncertainty; never dispatch another job. */ }
        if (!recovered) {
          record.status = dispatched ? 'unknown' : 'failed'; record.recoveryRequired = dispatched;
          record.failure = nativeComposerFailure({ requestId: input.requestId, phase: dispatched ? 'unknown' : failurePhase,
            code: dispatched ? 'NATIVE_COMPOSER_SUBMISSION_UNKNOWN' : kind === 'image-edit' && error.code === 'IMAGE_EDIT_SOURCE_NOT_FOUND'
              ? error.code : 'NATIVE_COMPOSER_REQUEST_FAILED', httpStatus: error.statusCode },
          { composer: kind, requestId: input.requestId, environmentId: input.environmentId });
          if (reservation && !reservation.promptId) { reservation.status = record.status; await nativeAdmission.persist(); }
        }
        await persist();
        if (recovered) return view(record, true);
        // The native Director wrapper can retain the same bounded cause that
        // exact request_get returns. Do not attach arbitrary error messages.
        if (record.failure) error.nativeComposerFailure = record.failure;
        throw error;
      }
    })();
    pending.set(operationKey, operation);
    try { return await operation; } finally { if (pending.get(operationKey) === operation) pending.delete(operationKey); }
  }
  async function get(kind, environmentId, requestId,native=false) {
    const record = owned(kind, environmentId, requestId,native); await reconcile(record); await persist(); return view(record);
  }
  async function save(kind, body, native = false) {
    const input = parse(native && kind === 'voice' ? nativeVoiceSaveSchema : composerSaveSchema, body), record = owned(kind, input.environmentId, input.requestId,native);
    const operationKey = key(kind, input.environmentId, input.requestId);
    if (record.saveInput && hash(record.saveInput) !== hash(input)) throw fail(409, 'Repeat the original save settings for this request.');
    if (saving.has(operationKey)) {
      const previous = saving.get(operationKey);
      if (previous.inputFingerprint !== hash(input)) throw fail(409, 'Repeat the original pending save settings for this request.');
      return previous;
    }
    const operation = (async () => {
      await reconcile(record);
      if (record.status !== 'complete') throw fail(409, 'Wait for this exact Composer result to finish before saving.');
      if(record.saveConflict)throw fail(409,'The Voice owner accepted different transcript text. Read the native Voice run and recover that exact save.');
      if(kind==='voice'&&native&&input.text!==undefined&&record.kindOfVoice!=='stt')throw fail(400,'Edited transcript text belongs only to a transcription result.');
      if (record.asset || kind === 'voice' && record.kindOfVoice === 'stt' && voiceTranscriptWork(record.work)) return view(record);
      const only = record.outputs.length === 1 ? record.outputs[0].index : undefined, fileIndex = input.fileIndex ?? (['video', 'music'].includes(kind) ? only : undefined);
      if (['video', 'music'].includes(kind) && !record.outputs.some(row => row.index === fileIndex)) throw fail(400, 'Choose an exact completed native output index.');
      if (['voice', 'image-edit'].includes(kind) && input.fileIndex !== undefined && input.fileIndex !== 0) throw fail(400, 'This Composer saves its single materialized result.');
      record.saveInput = input; await persist();
      ready(kind, input.environmentId);
      const result = kind === 'voice' ? await voice.save(record.nativeId, { ...(input.name ? {name:input.name} : {}),...(native && input.text !== undefined ? {text:input.text} : {}) })
        : await ports[kind].save(input.environmentId, record.nativeId, kind === 'image-edit'
          ? { ...(input.name ? { name: input.name } : {}), requestId: input.requestId } : { fileIndex });
      // Different external save UUIDs can concurrently target the same native
      // transcript. Its owner pins the first text. Never claim a second intent
      // succeeded merely because both calls received that owner's same promise.
      if(kind==='voice'&&native&&input.text!==undefined){const current=await voice.get(record.nativeId);if(current.transcriptSave&&input.text.trim()!==current.transcriptSave.text){record.saveConflict=true;delete record.asset;delete record.work;await persist();throw fail(409,'Another save already accepted different text for this native transcription.');}}
      const work = kind === 'voice' && record.kindOfVoice === 'stt' ? voiceTranscriptWork(result?.work) : undefined;
      if (work) { record.work = work; delete record.asset; await persist(); return view(record); }
      const asset = result?.asset || result;
      if (!id(asset?.assetId)) throw fail(502, 'Asset saving did not return the registered result.');
      record.asset = { assetId: asset.assetId, ...(id(asset.sourceId) ? { sourceId: asset.sourceId } : {}), ...(fileIndex !== undefined ? { fileIndex } : {}) };
      await persist(); return view(record);
    })();
    operation.inputFingerprint = hash(input); saving.set(operationKey, operation);
    try { return await operation; } finally { if (saving.get(operationKey) === operation) saving.delete(operationKey); }
  }
  async function saveNativeResult(kind,body) {
    const input=parse(kind==='voice'?nativeVoiceResultSaveSchema:nativeResultSaveSchema,body);
    ready(kind,input.environmentId);
    const nativeId=kind==='voice'?input.runId:input.promptId;
    const current=kind==='voice'?await voice.get(nativeId):await ports[kind].getJob(input.environmentId,nativeId);
    if(!current||current.status!=='complete'||kind==='voice'&&!['tts','stt'].includes(current.kind)||kind!=='voice'&&(current.outputsFinalized!==true||!['edit','guided'].includes(current.purpose)||!current.result?.id))throw fail(409,'Complete this exact native Composer result before registering it.');
    if(kind==='voice'&&current.transcriptSave&&input.text!==undefined&&input.text.trim()!==current.transcriptSave.text)throw fail(409,'The original Voice owner already accepted different transcript text. Recover its original save first.');
    const fingerprint=hash({kind,environmentId:input.environmentId,nativeId,nativeResultSource:true});
    let record=state.requests.find(row=>key(row.kind,row.environmentId,row.requestId)===key(kind,input.environmentId,input.requestId));
    if(record&&record.fingerprint!==fingerprint)throw fail(409,'This save request ID already belongs to another exact result.');
    if(!record){record={kind,...(input.environmentId?{environmentId:input.environmentId}:{}),requestId:input.requestId,nativeId,nativeResultSource:true,nativeInterface:true,fingerprint,status:'complete',settings:nativeComposerSettings(current.settings),createdAt:new Date().toISOString(),outputs:[]};state.requests.push(record);await persist();}
    return save(kind,{requestId:input.requestId,...(input.environmentId?{environmentId:input.environmentId}:{}),...(input.name?{name:input.name}:{}),...(kind==='voice'&&input.text!==undefined?{text:input.text}:{})},true);
  }
  function recordedAssetSettings(assetId) {
    if (!id(assetId)) return null;
    const record = state.requests.find(row => row.kind === 'image-edit' && row.status === 'complete'
      && id(row.nativeId) && row.asset?.assetId === assetId);
    if (!record) return null;
    // A retained, exact save receipt can supply authoring settings when the
    // materialized PNG predates asset-side recipe metadata. This is a pure
    // copy: no file rewrite, job refresh, admission or catalog mutation.
    return { kind: 'image-edit', settings: record.nativeInterface?nativeComposerSettings(record.settings):composerSettings(record.settings) };
  }
  // Internal read projection: never reconcile, materialize, save or generate.
  const peek = ({ kind, environmentId, requestId, nativeInterface } = {}) => {
    const record = state.requests.find(row => row.kind === kind && row.environmentId === environmentId && row.requestId === requestId
      && (nativeInterface === undefined || Boolean(row.nativeInterface) === nativeInterface));
    return record ? structuredClone(record) : null;
  };
  const peekSavedImageEditAsset = assetId => {
    const record = state.requests.find(row => row.kind === 'image-edit' && row.status === 'complete' && id(row.nativeId) && row.asset?.assetId === assetId);
    return record ? { assetId, environmentId: record.environmentId, requestId: record.requestId, sourceId: record.settings?.sourceId } : null;
  };
  return { catalog, generate, get, save, recordedAssetSettings, peek, peekSavedImageEditAsset, async handle({ method, path: route, query = {}, body = {} }) {
    const match = /^\/api\/mcp-composers\/(video|music|image-edit|voice)(-native)?\/(catalog|generate|save|result-save|jobs\/([^/]+))$/.exec(route);
    if (!match) return null;
    if (query instanceof URLSearchParams) query = Object.fromEntries(query);
    const kind = match[1], native=Boolean(match[2]),action=match[3], environmentId = query.environmentId;
    if(native&&!['voice','image-edit'].includes(kind))throw fail(404,'This native Composer adapter is unavailable.');
    if (Object.keys(query).some(key => key !== 'environmentId')) throw fail(400, 'Unsupported Composer query fields.');
    if (action === 'catalog' && method === 'GET') return { data: await catalog(kind, environmentId) };
    if (match[4] && method === 'GET') return { data: await get(kind, environmentId, match[4],native) };
    if (action === 'generate' && method === 'POST') return { status: 202, data: await generate(kind, body,native) };
    if (action === 'save' && method === 'POST') return { data: await save(kind, body,native) };
    if(native&&action==='result-save'&&method==='POST')return {data:await saveNativeResult(kind,body)};
    throw fail(405, 'Use a supported MCP Composer method.');
  }, async close() { closed = true; await Promise.allSettled([...pending.values(), ...saving.values()]); await writeQueue; } };
}
