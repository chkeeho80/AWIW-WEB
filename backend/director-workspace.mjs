import { createDirectorService } from './director.mjs';
import { createDirectorMcpEvidence } from './director-mcp-evidence.mjs';
import { createDirectorExecution } from './director-execution.mjs';
import { createDirectorExternalVideoDriver } from './director-mcp-video-driver.mjs';
import { createDirectorSimpleExecution } from './director-simple-execution.mjs';
import { createDirectorProduction } from './director-production.mjs';
import { createDirectorMaterialReferenceAdapter } from './director-materials-reference.mjs';
import { createDirectorMaterialInspector } from './director-materials-inspector.mjs';
import { createDirectorOpeningDepictionRevision } from './director-opening-depiction-revision.mjs';
import { createDirectorTakeDirectionRevision } from './director-take-direction-revision.mjs';
import { createDirectorShotExecutionProjection } from './director-shot-execution-projection.mjs';
import { createDirectorTakeInspector } from './director-take-inspector.mjs';

// Existing Director adapters, assembled only when this workspace is used or a
// previously accepted operation needs recovery. This is not a new work engine.
export function createDirectorWorkspace({ dataDir, promptAi, comfy, voice, videoIdeas,
  imageEditPromptAssist, onActivity, workDelete, createService = createDirectorService }) {
  const managedDirectorModelState = () => promptAi.runtime.status();
  const direction = createDirectorTakeDirectionRevision({ runtime: promptAi.runtime, modelState: managedDirectorModelState });
  const projection = createDirectorShotExecutionProjection({ runtime: promptAi.runtime, modelState: managedDirectorModelState });
  const inspector = { ...createDirectorTakeInspector({ runtime: promptAi.runtime, modelState: managedDirectorModelState,
    probeTake: comfy.videos.probeTake, extractFrame: comfy.videos.extractFrame,
    readSourceImage: (id, sourceId) => comfy.videos.readSourceImage(id, sourceId) }), reviseTakeDirection: input => direction.revise(input) };
  const execution = createDirectorExecution({ videoProjects: comfy.videos.projects, sources: comfy.videoSources,
    videoCatalog: id => comfy.videos.catalog(id), prepare: (id, body) => comfy.videos.prepare(id, body),
    videoPreflight: (id, body) => comfy.videos.preflight(id, body), getEnvironment: id => comfy.environments.get(id),
    probeTake: comfy.videos.probeTake, extractFrame: comfy.videos.extractFrame, takeInspector: inspector, executionProjection: projection });
  const externalExecution = createDirectorExternalVideoDriver({ videoProjects: comfy.videos.projects, nativeAdmission: comfy.mcpComposerAdmission,
    videoCatalog: id => comfy.videos.catalog(id), videoPreflight: (id, body) => comfy.videos.preflight(id, body),
    getEnvironment: id => comfy.environments.get(id), readSourceImage: (id, sourceId) => comfy.videos.readSourceImage(id, sourceId),
    validateExecutionBinding: comfy.validateExecutionBinding, probeTake: comfy.videos.probeTake });
  const references = createDirectorMaterialReferenceAdapter({ imageEdits: comfy.imageEdits,
    readSourceImage: (id, sourceId) => comfy.videos.readSourceImage(id, sourceId), preparePrompt: (id, body) => imageEditPromptAssist.prepare(id, body) });
  const simpleExecution = createDirectorSimpleExecution({ videoProjects: comfy.videos.projects, sources: comfy.videoSources,
    images: comfy.images, conditionedImages: references, videoCatalog: id => comfy.videos.catalog(id),
    videoPreflight: (id, body, options) => comfy.videos.preflight(id, body, options), getEnvironment: id => comfy.environments.get(id),
    probeTake: comfy.videos.probeTake, extractFrame: comfy.videos.extractFrame,
    cancelJob: (id, promptId) => comfy.execution.cancel(id, { promptId }) });
  const materialInspector = createDirectorMaterialInspector({ runtime: promptAi.runtime, modelState: managedDirectorModelState,
    readSourceImage: (id, sourceId) => comfy.videos.readSourceImage(id, sourceId) });
  const openingDepictionRevision = createDirectorOpeningDepictionRevision({ runtime: promptAi.runtime, modelState: managedDirectorModelState });
  const production = createDirectorProduction({ images: comfy.images, conditionedImages: references, materialInspector,
    openingDepictionRevision, prepareMaterialInspection: comfy.prepareDirectorInspection, music: comfy.music, sources: comfy.videoSources,
    importSoundtrack: comfy.videos.importSoundtrack, cancelJob: (id, promptId) => comfy.execution.cancel(id, { promptId }) });
  return createService({ dataDir, workDelete, runtime: promptAi.runtime, textEncoderRuntime: comfy.videoIdeasRuntime,
    modelState: id => videoIdeas.status(id), getEnvironment: id => comfy.environments.get(id),
    readSourceImage: (id, sourceId) => comfy.videos.readSourceImage(id, sourceId),
    cloneSourceImage: (from, sourceId, to) => comfy.videoSources.clone(from, sourceId, to), production,
    validateExecutionBinding: comfy.validateExecutionBinding, execution, simpleExecution, externalExecution,
    externalFilm: { media: comfy.videos.directorFilmMedia, evidence: createDirectorMcpEvidence({ media: comfy.videos.directorFilmMedia }),
      voice: { catalog: voice.catalog, putSource: voice.putSource, submit: voice.submit, get: voice.get } }, onActivity });
}
