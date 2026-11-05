import { createDirectorExternalCompiler, verifyDirectorExternalSources } from './director-mcp-video-compiler.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { captureComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { assertDirectorMcpGenerationGuidance, directorMcpRecipeRules } from './director-mcp-guidance.mjs';
import { isGeneratedVideoOutput } from './comfy-video-project-records.mjs';

const copy = value => structuredClone(value);
const fail = (statusCode, message, code = 'director_external_execution_invalid') => Object.assign(new Error(message), { statusCode, code });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

export function createDirectorExternalVideoDriver({ videoProjects, nativeAdmission, videoCatalog, videoPreflight, getEnvironment,
  readSourceImage, validateExecutionBinding, probeTake }) {
  const catalog = async environmentId => {
    try { return await videoCatalog(environmentId); }
    catch (error) {
      if (error?.statusCode === 409 && error.messageCode === 'environmentOffline')
        throw fail(409, 'The selected registered video environment is offline. Read its current owner state before retrying.', 'director_external_environment_offline');
      throw error;
    }
  };
  const compile = createDirectorExternalCompiler({ videoCatalog: catalog, videoPreflight, getEnvironment, readSourceImage });
  const readGuidanceRecipe = async project => (await catalog(project.environmentId)).recipes?.find(recipe => recipe.id === project.recipeId);
  const starting = new Set();
  function key(operation) {
    const snapshot = operation.snapshot;
    if (!uuid.test(operation.id || '') || !snapshot || snapshot.projectId !== operation.projectId || snapshot.shotId !== operation.shotId)
      throw fail(409, 'The execution operation does not own this snapshot.');
    const { snapshotFingerprint, ...body } = snapshot;
    if (snapshotFingerprint !== operation.snapshotFingerprint || digest(body) !== snapshotFingerprint)
      throw fail(409, 'The execution snapshot changed.', 'director_external_snapshot_changed');
    return { workId: operation.projectId, operationId: operation.id,
      fingerprint: digest({ domain: 'director-external-video-v1', workId: operation.projectId, operationId: operation.id, snapshotFingerprint }) };
  }
  function reservation(operation, owner) {
    const row = nativeAdmission.find({ kind: 'video', environmentId: operation.snapshot.environmentId, requestId: operation.id });
    if (row && (row.requestFingerprint !== owner.fingerprint || row.environmentId !== operation.snapshot.environmentId
      || row.requestId !== operation.id || row.mcpComposerKind !== 'video' || row.mcpComposerRequest !== true))
      throw fail(409, 'The native reservation belongs to different execution input.', 'director_external_native_owner_mismatch');
    if (row?.promptId && operation.receipt?.promptId && row.promptId !== operation.receipt.promptId)
      throw fail(409, 'The retained prompt receipt changed.', 'director_external_native_owner_mismatch');
    return row;
  }
  async function assertInputs(operation) {
    const snapshot = operation.snapshot;
    await captureComfyExecutionBinding(validateExecutionBinding, snapshot.environmentId, snapshot.executionBinding ?? undefined);
    await verifyDirectorExternalSources(snapshot, readSourceImage);
    const current = (await catalog(snapshot.environmentId)).recipes?.find(row => row.id === snapshot.recipeId);
    if (!current?.available || digest(Object.fromEntries(Object.keys(snapshot.recipe).map(field => [field, current[field]]))) !== digest(snapshot.recipe)
      || snapshot.recipeRules && digest(snapshot.recipeRules) !== digest(directorMcpRecipeRules(current)))
      throw fail(409, 'The admitted live recipe changed. Preserve the operation and re-read its state.', 'director_external_recipe_changed');
    assertDirectorMcpGenerationGuidance(snapshot.appliedGuidance, { recipe: current });
  }
  function receipt(operation, value) {
    const project = value.project, run = value.run || project?.run;
    if (!project || project.environmentId !== operation.snapshot.environmentId || !project.id || !run?.id)
      throw fail(502, 'The shared video owner did not return an exact child/run receipt.');
    if (operation.receipt && (operation.receipt.videoProjectId !== project.id || operation.receipt.runId !== run.id
      || operation.receipt.environmentId !== project.environmentId))
      throw fail(409, 'The retained child or run changed.', 'director_external_native_owner_mismatch');
    return { videoProjectId: project.id, runId: run.id, environmentId: project.environmentId,
      nativeRequestId: operation.id, ...(value.candidate?.promptId ? { promptId: value.candidate.promptId } : {}) };
  }
  async function start(operation, { onPrepared, onReceipt } = {}) {
    const owner = key(operation), snapshot = operation.snapshot;
    let bridgeCalled = false;
    starting.add(operation.id);
    try {
    await assertInputs(operation);
    const row = await nativeAdmission.reserve({ kind: 'video', environmentId: snapshot.environmentId,
      requestId: operation.id, fingerprint: owner.fingerprint });
    reservation(operation, owner);
    if (typeof nativeAdmission.pinDirector !== 'function') throw fail(503, 'The exact native Director reservation cannot be retained.');
    await nativeAdmission.pinDirector({ kind: 'video', environmentId: snapshot.environmentId, requestId: operation.id, ...owner });
    await videoProjects.directorExternal.ensure(snapshot.environmentId, { ...owner, scene: copy(snapshot.scene),
      ...(snapshot.executionBinding ? { executionBinding: copy(snapshot.executionBinding) } : {}), name: 'Film · ' + snapshot.scene.name,
      autoReleaseMemory: true });
    bridgeCalled = true;
    const value = await videoProjects.directorExternal.start(snapshot.environmentId, owner, { jobReservation: row,
      assertExecutionAdmission: async () => {
        key(operation);
        reservation(operation, owner);
        await assertInputs(operation);
        // The owner persists this before native POST. Repeated admission checks
        // must not consume another quota unit or change the input snapshot.
        await onPrepared?.();
      } });
    const accepted = receipt(operation, value);
    await onReceipt?.(accepted);
    return accepted;
    } catch (error) {
      if (!bridgeCalled && !reservation(operation, owner)?.promptId) error.definitelyNotSubmitted = true;
      throw error;
    } finally { starting.delete(operation.id); }
  }
  async function observation(operation, { cancel = false } = {}) {
    const owner = key(operation), snapshot = operation.snapshot, row = reservation(operation, owner);
    if (!cancel && starting.has(operation.id)) return { status: 'queued' };
    let value;
    try {
      const options = { ...(row ? { jobReservation: row } : {}) };
      value = await videoProjects.directorExternal.get(snapshot.environmentId, owner, options);
      if (cancel) {
        if (value.run || value.project?.run) receipt(operation, value);
        value = await videoProjects.directorExternal.stop(snapshot.environmentId, owner, options);
      }
    } catch (error) {
      if (error.statusCode !== 404) throw error;
      return { status: 'unknown', error: { code: 'director_external_child_not_found', message: 'No exact retained child/run was found; do not resubmit an uncertain operation.' } };
    }
    if (!value.run && !value.project?.run) return { status: 'unknown', error: { code: 'director_external_run_not_found', message: 'The exact child exists without a retained run receipt; do not infer completion or resubmit.' } };
    const accepted = receipt(operation, value), candidate = value.candidate;
    if (value.nativeError) return { status: 'unknown', receipt: accepted,
      error: { code: 'director_external_native_unverified', message: 'The exact native job could not be verified. Retain this operation without resubmitting.' } };
    const nativeJob = value.nativeJob || (row?.promptId ? row : null);
    if (!nativeJob?.promptId) {
      const run = value.run || value.project.run, current = reservation(operation, owner);
      const preparing = () => {
        try { return videoProjects.directorExternal.isPreparing?.(snapshot.environmentId, owner,
          { videoProjectId: accepted.videoProjectId, runId: accepted.runId, jobReservation: current }) === true; }
        catch { return false; }
      };
      if (!cancel && run.status === 'running' && ['preparing', 'submitting'].includes(run.phase) && !run.nativeDispatchPrepared && !run.currentPromptId
        && !operation.dispatchPrepared && !operation.receipt?.promptId && !candidate?.promptId
        && current && !current.promptId && !current.mcpComposerDispatchPrepared && ['submitting', 'queued'].includes(current.status)
        && nativeJob && nativeJob.environmentId === snapshot.environmentId && nativeJob.requestId === operation.id
        && nativeJob.requestFingerprint === owner.fingerprint && nativeJob.mcpComposerRequest === true && nativeJob.mcpComposerKind === 'video'
        && !nativeJob.mcpComposerDispatchPrepared && ['submitting', 'queued'].includes(nativeJob.status)
        && preparing())
        return { status: 'queued', receipt: accepted };
      return { status: 'unknown', receipt: accepted,
        error: { code: 'director_external_native_ack_unknown', message: 'No exact native submission acknowledgement is retained. Keep the operation without resubmitting.' } };
    }
    if (nativeJob?.promptId && (nativeJob.environmentId !== snapshot.environmentId || nativeJob.requestId !== operation.id
      || nativeJob.requestFingerprint !== owner.fingerprint || nativeJob.mcpComposerRequest !== true || nativeJob.mcpComposerKind !== 'video'
      || nativeJob.origin !== 'composer-video' || candidate?.promptId && candidate.promptId !== nativeJob.promptId
      || operation.receipt?.promptId && nativeJob.promptId !== operation.receipt.promptId))
      throw fail(409, 'The recovered native job does not match this operation.', 'director_external_native_owner_mismatch');
    if (nativeJob?.promptId) accepted.promptId = nativeJob.promptId;
    const status = nativeJob?.status;
    if (candidate?.status === 'complete' && !['complete', 'completed'].includes(status)) return { status: 'unknown', receipt: accepted };
    if (['complete', 'completed'].includes(status)) {
      if (candidate?.status !== 'complete') return { status: 'unknown', receipt: accepted };
      if (!candidate?.promptId || candidate.promptId !== accepted.promptId) return { status: 'unknown', receipt: accepted };
      const files = candidate.files || [];
      // Native LoadVideo may retain an input preview before SaveVideo's output.
      // Use the shared output policy without compacting original file indices.
      const fileIndex = files.findIndex(file => isGeneratedVideoOutput(file) && file.role !== 'download'
        && /\.(mp4|webm|mov|avi)$/i.test(file.filename || '') && (!file.mimeType || file.mimeType.startsWith('video/')));
      if (fileIndex < 0) return { status: 'failed', receipt: accepted, error: { code: 'director_external_video_output_missing', message: 'The exact native job produced no retained video file.' } };
      let media;
      try {
        if (typeof probeTake === 'function') media = await probeTake(snapshot.environmentId, { kind: 'job', promptId: candidate.promptId, fileIndex });
      } catch { /* Missing measurement is unknown, never a media review pass. */ }
      const file = files[fileIndex], result = { environmentId: snapshot.environmentId, videoProjectId: accepted.videoProjectId,
        runId: accepted.runId, sceneId: snapshot.scene.id, promptId: candidate.promptId, fileIndex,
        nativeCandidateId: candidate.id || candidate.promptId, candidateId: operation.candidateId,
        file: Object.fromEntries(['filename', 'subfolder', 'type', 'mimeType', 'size'].filter(field => file[field] !== undefined).map(field => [field, file[field]])),
        settings: copy(snapshot.scene.settings), sourceReceipts: copy(snapshot.sourceReceipts),
        ...(snapshot.mediaSourceReceipts?.length ? { mediaSourceReceipts: copy(snapshot.mediaSourceReceipts) } : {}),
        requestedDuration: snapshot.requestedDuration, generatedDuration: snapshot.generatedDuration,
        plannedVisibleRange: copy(snapshot.visibleRange), placement: null,
        measurement: media ? { status: 'measured', ...Object.fromEntries(['width', 'height', 'fps', 'duration', 'hasAudio', 'revision'].filter(field => media[field] !== undefined).map(field => [field, media[field]])),
          plannedRangeCovered: Number.isFinite(media.duration) ? media.duration >= snapshot.visibleRange.end - .001 : null }
          : { status: 'unavailable' }, reviewStatus: 'not-evaluated', filmStatus: 'awaiting-ai' };
      return { status: 'succeeded', receipt: accepted, result };
    }
    if (['failed', 'canceled', 'cancelled'].includes(status)) return { status: status === 'failed' ? 'failed' : 'canceled', receipt: accepted,
      error: status === 'failed' ? { code: 'director_external_native_failed', message: 'The exact native job failed; its receipt and original input are retained.' } : undefined };
    if (['queued', 'running'].includes(status)) return { status: cancel ? 'canceling' : status, receipt: accepted };
    const run = value.run || value.project.run;
    if (['interrupted', 'failed'].includes(run.status) || status === 'unknown') return { status: 'unknown', receipt: accepted };
    return { status: cancel || run.status === 'stopping' ? 'canceling' : 'running', receipt: accepted };
  }
  async function settle(operation) {
    if (!['succeeded', 'failed', 'canceled'].includes(operation.status)) throw fail(409, 'Retain native evidence until the exact Director operation is terminal.');
    const owner = key(operation), row = reservation(operation, owner);
    const provenNotSubmitted = operation.dispatchPrepared === false && operation.accounting === 'released';
    if (!row && provenNotSubmitted) return;
    if (!row || typeof nativeAdmission.unpinDirector !== 'function') throw fail(503, 'The retained native Director evidence is unavailable.');
    await nativeAdmission.unpinDirector({ kind: 'video', environmentId: operation.snapshot.environmentId, requestId: operation.id, ...owner,
      ...(provenNotSubmitted ? { provenNotSubmitted: true, outcome: operation.status } : {}) });
  }
  return { compile, readGuidanceRecipe, start, inspect: operation => observation(operation), cancel: operation => observation(operation, { cancel: true }), settle };
}
