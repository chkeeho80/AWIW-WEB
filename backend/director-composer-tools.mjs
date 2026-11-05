import { createImageTools } from '../mcp/image-tools.mjs';
import { createAppNativeComposerTools } from '../mcp/app-native-composer-tools.mjs';
import { createComposerTools } from '../mcp/composer-tools.mjs';
import { createAppVideoTools } from '../mcp/app-video-tools.mjs';
import { createAssetTools } from '../mcp/asset-tools.mjs';
import { createMediaResultTools } from '../mcp/media-results.mjs';
import { createAppCharacterTools } from '../mcp/app-character-tools.mjs';
import {createAppVideoEditTools} from '../mcp/app-video-edit-tools.mjs';
import {createAppImageTransformTools} from '../mcp/app-image-transform-tools.mjs';
import { nativeComposerFailure } from '../mcp/native-composer-projections.mjs';

// A work conversation can use ordinary shared Composer functions. These are
// the original public definitions/owners, not Director-named replacements.
// Installation, arbitrary graphs/paths, deletion and permission changes are not
// part of this production conversation's tool contract.
const characterResources=createAppCharacterTools({}).filter(tool=>tool.appEffect?.confirmation==='none'&&tool.annotations?.destructiveHint!==true).map(tool=>tool.name);
const editResources=[...createAppVideoEditTools({}),...createAppImageTransformTools({})].filter(tool=>tool.appEffect?.confirmation==='none'&&!tool.annotations?.destructiveHint&&!tool.name.includes('upload_')).map(tool=>tool.name);
export const DIRECTOR_SHARED_COMPOSER_TOOLS = Object.freeze([
  'awiw_image_catalog', 'awiw_image_generate', 'awiw_image_job_get', 'awiw_image_save',
  'awiw_image_advanced_catalog', 'awiw_image_advanced_prepare', 'awiw_image_advanced_generate',
  'awiw_image_advanced_request_get', 'awiw_image_advanced_save',
  'awiw_image_edit_native_catalog', 'awiw_image_edit_resources', 'awiw_image_edit_source_prepare',
  'awiw_image_edit_cache_transfer', 'awiw_image_edit_region_preview', 'awiw_image_edit_segment',
  'awiw_image_edit_guide_prepare', 'awiw_image_edit_native_generate', 'awiw_image_edit_native_request_get',
  'awiw_image_edit_native_job_get', 'awiw_image_edit_native_save', 'awiw_image_edit_native_result_save',
  'awiw_image_edit_prompt_status', 'awiw_image_edit_prompt_prepare',
  'awiw_video_catalog', 'awiw_app_video_source_prepare', 'awiw_app_video_audio_probe',
  'awiw_music_catalog', 'awiw_music_generate', 'awiw_music_job_get', 'awiw_music_save',
  'awiw_music_source_prepare', 'awiw_music_source_get',
  'awiw_voice_native_catalog', 'awiw_voice_source_prepare', 'awiw_voice_source_get',
  'awiw_voice_native_generate', 'awiw_voice_native_request_get', 'awiw_voice_native_save',
  'awiw_voice_run_get', 'awiw_voice_run_cancel',
  'awiw_assets_search', 'awiw_asset_get', 'awiw_asset_reuse_settings', 'awiw_media_results_get',
  ...characterResources,
  ...editResources,
]);
const characterGenerates=new Set(['awiw_character_candidate_generate','awiw_character_reference_generate']);
const characterSaves=new Set(['awiw_character_job_get','awiw_character_result_save']);
const generates = new Set(['awiw_image_generate', 'awiw_image_advanced_generate']);
const imageHistory = new Map([
  ['awiw_image_job_get', false], ['awiw_image_save', false],
  ['awiw_image_advanced_request_get', true], ['awiw_image_advanced_save', true],
]);
const starts = new Set([
  ...generates, ...characterGenerates, 'awiw_image_edit_segment', 'awiw_image_edit_guide_prepare',
  'awiw_image_edit_native_generate', 'awiw_image_edit_prompt_prepare',
  'awiw_music_generate', 'awiw_voice_native_generate',
]);
const ownedFailure = Symbol('director-shared-composer-failure');
const fail = (statusCode, code, message, nextAction = 'read-current-work') => Object.assign(new Error(message), {
  [ownedFailure]: true, statusCode, code, director: { code, message, nextAction, automaticRetry: false },
});
const imagePath = input => '/api/comfy/environments/' + encodeURIComponent(input.environmentId)
  + (input.advanced ? '/mcp-image-advanced' : '/mcp-image');
const imageRecovery = (name, input) => ({
  toolName: ['awiw_image_generate', 'awiw_image_job_get', 'awiw_image_save'].includes(name) ? 'awiw_image_job_get' : 'awiw_image_advanced_request_get',
  arguments: { environmentId: input.environmentId, requestId: input.requestId },
});
function recoveryReference(name, input) {
  if(name.startsWith('awiw_character_')&&input?.requestId)return input.characterId
    ? {toolName:'awiw_character_job_get',arguments:{characterId:input.characterId,requestId:input.requestId}}
    : {toolName:'awiw_character_get',arguments:{characterId:'character_'+input.requestId}};
  if (input?.requestId) {
    if (generates.has(name) || imageHistory.has(name)) return imageRecovery(name, input);
    if (name.startsWith('awiw_image_edit_native_')) return {
      toolName: 'awiw_image_edit_native_request_get', arguments: { environmentId: input.environmentId, requestId: input.requestId },
    };
    if (name.startsWith('awiw_music_')) return {
      toolName: 'awiw_music_job_get', arguments: { environmentId: input.environmentId, requestId: input.requestId },
    };
    if (name.startsWith('awiw_voice_native_')) return {
      toolName: 'awiw_voice_native_request_get', arguments: { requestId: input.requestId },
    };
  }
  return null;
}
function safeFailure(cause, name, input) {
  const recovery = recoveryReference(name, input);
  if (cause?.[ownedFailure]) {
    if (recovery) cause.director = { ...cause.director, recoveryReadReference: recovery };
    return cause;
  }
  const statusCode = Number.isInteger(cause?.statusCode) && cause.statusCode >= 400 && cause.statusCode <= 599 ? cause.statusCode
    : cause?.name === 'AbortError' ? 499 : cause?.name === 'ZodError' ? 400 : 500;
  const failure = name.startsWith('awiw_image_edit_native_') ? nativeComposerFailure(cause?.nativeComposerFailure,
    { composer: 'image-edit', requestId: input?.requestId, environmentId: input?.environmentId }) : undefined;
  if (failure?.code === 'IMAGE_EDIT_SOURCE_NOT_FOUND') {
    const error = fail(statusCode, failure.code, 'The source is not in this environment’s image-edit cache. Prepare the intended original with awiw_image_edit_source_prepare; a Video source ID cannot be used directly.',
      'prepare-image-edit-source');
    error.director.failure = failure;
    if (recovery) error.director.recoveryReadReference = recovery;
    return error;
  }
  const error = fail(statusCode, 'DIRECTOR_SHARED_COMPOSER_FAILED',
    statusCode === 400 ? 'Use the existing shared Composer tool’s exact supported inputs.'
      : 'The existing shared Composer request did not finish. Recover the original request before deciding to repeat it.',
    'recover-original-shared-composer-request');
  if (recovery) error.director.recoveryReadReference = recovery;
  if (failure) error.director.failure = failure;
  return error;
}

/** Shared domains retain their original ownership contracts. Generic Music,
 * Voice and edit receipts are not relabelled as Director-owned. Newly generated
 * basic/advanced reference images already have an existing production-purpose
 * owner; require that exact contract instead of inventing another journal. */
export function createDirectorComposerTools({ projectId, sharedRequest, getProject, current, actor } = {}) {
  if (typeof sharedRequest !== 'function' || typeof getProject !== 'function' || typeof current !== 'function')
    throw new TypeError('Shared Composer access requires existing owner and current-work ports.');
  const check = async signal => {
    try { await current(signal); }
    catch (cause) {
      if (cause?.code === 'DIRECTOR_EXECUTOR_STALE')
        throw fail(409, 'DIRECTOR_EXECUTOR_STALE', 'This bound Director executor is no longer current.', 'read-current-work-before-explicit-resume');
      throw cause;
    }
  };
  const adapter = { request: async (descriptor, context = {}) => {
    await check(context.signal);
    const value = await sharedRequest({ ...descriptor, method: descriptor.method || 'GET' }, { ...(context.signal ? { signal: context.signal } : {}), ...(actor ? { actor: structuredClone(actor) } : {}) });
    await check(context.signal); return value;
  } };
  const registry = [
    ...createImageTools(adapter), ...createAppNativeComposerTools(adapter), ...createComposerTools(adapter),
    ...createAppVideoTools(adapter), ...createAssetTools(adapter), ...createMediaResultTools(adapter), ...createAppCharacterTools(adapter), ...createAppVideoEditTools(adapter), ...createAppImageTransformTools(adapter),
  ];
  const byName = new Map(registry.map(tool => [tool.name, tool]));
  if (DIRECTOR_SHARED_COMPOSER_TOOLS.some(name => !byName.has(name))) throw new TypeError('The original shared Composer registry changed.');
  return DIRECTOR_SHARED_COMPOSER_TOOLS.map(name => {
    const original = byName.get(name);
    return { ...original, async execute(input, context = {}) {
      let parsed;
      try {
        parsed = original.inputSchema.parse(input);
        await check(context.signal);
        const result = await getProject(projectId), work = result?.project || result;
        if (!work || work.id !== projectId || work.deletedAt)
          throw fail(409, 'DIRECTOR_SHARED_WORK_UNAVAILABLE', 'Read the current available work before using its shared Composer functions.');
        if(characterGenerates.has(name)&&!work.environmentId)throw fail(409,'DIRECTOR_SHARED_ENVIRONMENT_REQUIRED','Prepare this work’s generation environment first, or use the ordinary App Character request for an independent character.','prepare-work-environment-or-use-general-app-request');
        if (parsed.environmentId !== undefined && (!name.startsWith('awiw_character_')||characterGenerates.has(name)) && parsed.environmentId !== work.environmentId)
          throw fail(403, 'DIRECTOR_SHARED_ENVIRONMENT', 'Use this work’s current registered Composer environment.');
        if(characterSaves.has(name)){
          const saved=await adapter.request({path:'/api/mcp-characters/characters/'+encodeURIComponent(parsed.characterId)},{signal:context.signal});
          const job=saved?.character?.jobs?.find(row=>row.requestId===parsed.requestId);
          if(!work.environmentId||!job||job.environmentId!==work.environmentId)throw fail(403,'DIRECTOR_SHARED_ENVIRONMENT','This automatic save belongs to another environment. Read character_get for cross-environment status, or use the ordinary App Character request to reconcile it.','read-character-or-use-general-app-request');
        }
        if (starts.has(name) && work.authoring?.production?.stopped === true)
          throw fail(409, 'director_production_stopped', 'The saved production stop instruction remains active.', 'honor-production-stop');
        if (generates.has(name)) {
          const purpose = parsed.productionContext;
          if (!purpose || purpose.workId !== projectId || purpose.expectedRevision !== work.revision || purpose.role !== 'reference')
            throw fail(409, 'DIRECTOR_SHARED_REFERENCE_CONTEXT', 'Supply this current work, revision and reference purpose before generating a new production image.');
          if (purpose.shotId && !work.plan?.shots?.some(shot => shot.id === purpose.shotId)
            || purpose.materialId && !['characters', 'locations', 'materials'].some(kind => work.story?.[kind]?.some(material => material.id === purpose.materialId)))
            throw fail(403, 'DIRECTOR_SHARED_REFERENCE_CONTEXT', 'Choose a shot or material belonging to this exact work.');
        }
        if (imageHistory.has(name) && original.annotations.readOnlyHint !== true) {
          // Recover the original image-purpose receipt before a save. This read
          // may reconcile that exact native result but never submits generation.
          const history = await adapter.request({ path: imagePath({ ...parsed, advanced: imageHistory.get(name) }) + '/jobs/' + parsed.requestId }, { signal: context.signal });
          if (history?.productionMaterial?.authority !== 'production-materials-owner-v1'
            || history.productionMaterial.workId !== projectId || history.productionMaterial.role !== 'reference')
            throw fail(403, 'DIRECTOR_SHARED_REFERENCE_OWNER', 'This image request is not an owner-confirmed reference created for this work.');
        }
        const value = await original.execute(parsed, { signal: context.signal });
        if ((generates.has(name) || imageHistory.has(name))
          && (value?.productionMaterial?.workId !== projectId || value.productionMaterial.role !== 'reference'))
          throw fail(403, 'DIRECTOR_SHARED_REFERENCE_OWNER', 'This image request is not an owner-confirmed reference created for this work.');
        return value;
      } catch (cause) {
        throw safeFailure(cause, name, parsed);
      }
    } };
  });
}
