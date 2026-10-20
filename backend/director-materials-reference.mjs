import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { needsImageEditTranslation } from './image-edit-prompt-assist.mjs';
import { markDirectorOpeningCompositionRequest } from './comfy-image-edit-prompts.mjs';

const fail = (message, code = 'director_material_reference_unavailable') => Object.assign(new Error(message), { statusCode: 409, code });
const keyFor = (environmentId, task, settings, references) => createHash('sha256').update(JSON.stringify([environmentId, task.fingerprint,
  task.firstPromptAuthority || null, settings, references.map(item => [item.id, item.kind, item.sourceId, item.environmentId, item.label])])).digest('hex');
export const DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION = 2;
const AUTHORED_REFERENCE_LIMIT = 9;
const REFERENCE_UPLOAD_LIMIT = 10 * 1024 * 1024;

function openingAuthoritySource(task) {
  const authority = task?.firstPromptAuthority;
  return task?.kind === 'opening' && ['camera-bound-source-opening', 'authored-scene-opening'].includes(authority?.source)
    && authority.taskFingerprint === task.fingerprint && authority.nativePromptContract?.referenceRoleVersion === DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION
    ? authority.source : null;
}

function openingReferenceRoles(task, referenceInputs) {
  const authoritySource = openingAuthoritySource(task);
  if (!authoritySource) return null;
  const authored = authoritySource === 'authored-scene-opening';
  const roles = referenceInputs.map((input, index) => {
    const image = `<image${index + 1}>`;
    if (input.role === 'location') return `${image} supplies canonical place identity, architecture, materials and appearance context. The current description determines the depicted space, arrangement, viewpoint, framing, light and weather; the reference view is not the finished frame.`;
    if (input.role === 'opening') return `${image} supplies the actual incoming scene identity and physical-state context. Preserve the current opening's inherited relationships while composing its requested viewpoint and arrangement; the reference camera is not the finished frame.`;
    if (input.role === 'character' || input.role === 'cast-plate') return `${image} supplies the cast's identity, face and wardrobe appearance. Stage each requested identity at natural scene scale with the current description's body pose, gaze, contact and camera perspective.`;
    if (authored) {
      if (input.role === 'style') return `${image} supplies visual style, palette, lighting vocabulary and surface texture context. Compose the current requested scene rather than reproducing this reference's subject arrangement.`;
      if (input.role === 'prop') return `${image} supplies the referenced object's recognizable design, shape and materials. Place that object according to the current scene's requested state, contacts, scale and viewpoint.`;
      if (['auto', 'inspiration', 'appearance-context'].includes(input.role)) return `${image} supplies observed subject identity, wardrobe, object design, place appearance and visual style context relevant to the current requested scene. The current scene description owns pose, layout, viewpoint, light and action state; the reference's photographed instant is appearance context.`;
      if (input.role === 'appearance-context-sheet') return `${image} is an appearance reference sheet of separate source images in reading order: ${input.members.map(member => `${member.tile}: ${member.label || member.id} (${member.kind}, source ${member.id})`).join('; ')}. Use each relevant tile's subject, object, place or style appearance as context for the current scene. The requested opening pose, layout, camera and light belong to the current scene description. Compose one coherent scene across the whole output frame; the sheet is reference material, not the output layout.`;
    }
    throw fail(authored ? 'Use a declared identity, place, scene, style, object or appearance role for every opening reference.'
      : 'Bind every automatic opening input to its verified physical-set or cast-identity role.');
  });
  return { version: DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION,
    instructions: 'NATIVE FIRST-FRAME REFERENCE ROLES: Compose one complete new scene across the whole frame from the current scene description. Its physical pose, gaze, contact and framing own the depicted instant. ' + roles.join(' '),
    inputs: referenceInputs.map((input, index) => ({ image: index + 1, role: input.role, members: input.members.map(member => ({ id: member.id, sourceId: member.sourceId, environmentId: member.environmentId,
      ...(authored ? { kind: member.kind || input.role, label: member.label, ...(member.tile ? { tile: member.tile } : {}) } : {}) })) })) };
}

export function directorMaterialReferencePlan(references, capability = {}) {
  const nativeLimit = capability.maxReferenceImages || 0;
  const scenes = references.filter(item => item.kind === 'opening');
  if (scenes.length) {
    const cast = references.filter(item => item.kind === 'character'), locations = references.filter(item => item.kind === 'location');
    const grouping = capability.referenceGrouping;
    const supported = scenes.length === 1 && locations.length <= 1 && cast.length + locations.length + 1 === references.length
      && nativeLimit >= (cast.length ? 2 : 1) && (cast.length <= 1 || grouping?.available && cast.length <= grouping.maxCharacters);
    return { supported: Boolean(supported), nativeInputCount: cast.length ? 2 : 1, castPlate: cast.length > 1, sceneCanvas: true };
  }
  if (references.length > 0 && references.length <= nativeLimit) return { supported: true, nativeInputCount: references.length, castPlate: false };
  const cast = references.filter(item => item.kind === 'character'), locations = references.filter(item => item.kind === 'location');
  const grouping = capability.referenceGrouping;
  if (grouping?.available && cast.length >= 2 && cast.length <= grouping.maxCharacters && locations.length <= grouping.maxLocations
      && cast.length + locations.length === references.length && 1 + locations.length <= nativeLimit) {
    return { supported: true, nativeInputCount: 1 + locations.length, castPlate: true };
  }
  return { supported: false, nativeInputCount: references.length, castPlate: false };
}

// The native Composer still receives at most two images. When an opening needs
// several canonical identities, an app-owned contact sheet groups their pixels
// into one identity input alongside the location. This is context, not a claim
// that the model locks identity, count or composition; pixel inspection decides.
export function createDirectorMaterialReferenceAdapter({ imageEdits, readSourceImage, preparePrompt } = {}) {
  const prepared = new Map();
  async function catalog(environmentId) {
    const actual = await imageEdits.catalog(environmentId), reference = actual.editing?.referenceEdit;
    const resources = reference?.available ? await imageEdits.resources?.(environmentId, { engine: 'reference-edit' }) : null;
    const available = reference?.available === true && resources?.canGenerate !== false;
    return { available, supportsReferences: available, maxReferenceImages: 2, steps: 20,
      authoredOpeningReferences: { available, maxSourceReferences: AUTHORED_REFERENCE_LIMIT, maxNativeInputs: 2, mode: 'appearance-context-sheet' },
      referenceGrouping: { available, maxCharacters: 8, maxLocations: 1, maxNativeInputs: 2, mode: 'canonical-cast-plate' },
      defaults: { steps: 20, cfg: 1, sampler: 'euler', scheduler: 'simple' }, resourceAssessment: resources,
      profileId: actual.editing?.recipeId || 'reference-edit', engine: 'reference-edit',
      reason: available ? '' : resources?.issues?.find(item => item.severity === 'error')?.message || reference?.reason || actual.editing?.reason || 'Reference edit is unavailable in the running Image Composer.' };
  }
  async function prepare(environmentId, { task, settings, references } = {}) {
    const capability = await catalog(environmentId);
    if (!capability.available) throw fail(capability.reason);
    const authored = openingAuthoritySource(task) === 'authored-scene-opening';
    const plan = authored && Array.isArray(references) ? { supported: references.length > 0 && references.length <= AUTHORED_REFERENCE_LIMIT,
      nativeInputCount: Math.min(2, references.length), appearanceSheet: references.length > 2 }
      : Array.isArray(references) ? directorMaterialReferencePlan(references, task?.kind === 'opening' ? capability : { ...capability, referenceGrouping: null }) : {};
    if (!task || !['opening', 'character'].includes(task.kind) || !plan.supported || references.some(item => !item?.sourceId || !item.environmentId)) throw fail('Reference edit accepts one identity/scene source and at most one additional reference, or a supported canonical cast plate plus location.');
    if (typeof settings?.prompt !== 'string' || !settings.prompt.trim() || settings.prompt.length > 8000) throw fail('The complete opening still description exceeds Reference edit’s 8000-character limit. Nothing was truncated.', 'director_material_reference_prompt_too_large');
    const assessment = await imageEdits.resources?.(environmentId, { engine: 'reference-edit' });
    if (assessment?.canGenerate === false) throw fail(assessment.issues?.find(item => item.severity === 'error')?.message || 'Resolve the Image editing resource warning before generating.');
    const base = references.find(item => item.kind === 'opening') || references.find(item => item.kind === 'location') || references[0];
    const remaining = references.filter(item => item.id !== base.id && (!plan.sceneCanvas || item.kind === 'character'));
    const workingCanvasFit = task.kind === 'opening' && ['location', 'opening'].includes(base.kind) ? 'cover' : 'contain';
    async function importCanonical(artifact, isBase = false) {
      const original = await readSourceImage(artifact.environmentId, artifact.sourceId);
      const image = sharp(original.buffer);
      // An opening location is the full-frame working canvas, not an identity
      // portrait. Fill its requested aspect instead of adding white margins
      // that Reference edit can reproduce. The original canonical source stays
      // unchanged for inspection; additional identity inputs remain complete.
      // Identity preparation still contains the whole observation.
      if (isBase) image.resize(settings.width, settings.height, {
        fit: workingCanvasFit, background: '#ffffff',
      });
      else if (authored) image.resize(1024, 1024, { fit: 'inside', withoutEnlargement: true });
      let pixels = await image.png().toBuffer();
      // Only derived transport pixels shrink; original reference files and IDs
      // remain intact. This avoids the edit store's upload-size failure for
      // large photographic references without another model or image stage.
      while (authored && pixels.length > REFERENCE_UPLOAD_LIMIT) {
        const metadata = await sharp(pixels).metadata();
        pixels = await sharp(pixels).resize(Math.max(1, Math.floor(metadata.width * .75)), Math.max(1, Math.floor(metadata.height * .75))).png().toBuffer();
      }
      return imageEdits.source(environmentId, { imageDataUrl: 'data:image/png;base64,' + pixels.toString('base64'), name: artifact.label + '.png' });
    }
    let source, reference, castPlate, appearanceSheet;
    const referenceInputs = [];
    const input = (artifact, imported, role = artifact.kind) => ({ role, nativeSourceId: imported.id, width: imported.width, height: imported.height,
      members: [{ id: artifact.id, sourceId: artifact.sourceId, environmentId: artifact.environmentId, label: artifact.label }] });
    if (plan.appearanceSheet) {
      source = await importCanonical(base, true);
      const columns = Math.ceil(Math.sqrt(remaining.length)), rows = Math.ceil(remaining.length / columns), tileWidth = 384, tileHeight = 576;
      const tiles = [];
      for (const [index, artifact] of remaining.entries()) {
        const original = await readSourceImage(artifact.environmentId, artifact.sourceId);
        tiles.push({ input: await sharp(original.buffer).rotate().resize(tileWidth, tileHeight, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).removeAlpha().png().toBuffer(),
          left: index % columns * tileWidth, top: Math.floor(index / columns) * tileHeight });
      }
      const pixels = await sharp({ create: { width: columns * tileWidth, height: rows * tileHeight, channels: 3, background: '#ffffff' } }).composite(tiles).png().toBuffer();
      if (pixels.length > REFERENCE_UPLOAD_LIMIT) throw fail('The appearance reference sheet exceeds image transport capacity.');
      reference = await imageEdits.source(environmentId, { imageDataUrl: 'data:image/png;base64,' + pixels.toString('base64'), name: 'Director source appearance references.png' });
      appearanceSheet = { mode: 'appearance-context-sheet', nativeSourceId: reference.id, columns, rows, width: reference.width, height: reference.height,
        members: remaining.map((item, index) => ({ id: item.id, kind: item.kind, sourceId: item.sourceId, environmentId: item.environmentId, label: item.label, tile: index + 1 })) };
      referenceInputs.push(input(base, source), { role: 'appearance-context-sheet', ...appearanceSheet });
    } else if (plan.castPlate) {
      const cast = references.filter(item => item.kind === 'character'), location = plan.sceneCanvas ? base : references.find(item => item.kind === 'location');
      const columns = Math.ceil(Math.sqrt(cast.length)), rows = Math.ceil(cast.length / columns), tileWidth = 512, tileHeight = 768;
      const tiles = [];
      for (const [index, artifact] of cast.entries()) {
        const original = await readSourceImage(artifact.environmentId, artifact.sourceId);
        tiles.push({ input: await sharp(original.buffer).rotate().resize(tileWidth, tileHeight, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' }).png().toBuffer(),
          left: index % columns * tileWidth, top: Math.floor(index / columns) * tileHeight });
      }
      const pixels = await sharp({ create: { width: columns * tileWidth, height: rows * tileHeight, channels: 3, background: '#ffffff' } }).composite(tiles).png().toBuffer();
      const plate = await imageEdits.source(environmentId, { imageDataUrl: 'data:image/png;base64,' + pixels.toString('base64'), name: 'Director canonical cast plate.png' });
      castPlate = { mode: 'canonical-cast-plate', nativeSourceId: plate.id, columns, rows, width: plate.width, height: plate.height,
        members: cast.map((item, index) => ({ id: item.id, sourceId: item.sourceId, environmentId: item.environmentId, label: item.label, tile: index + 1 })) };
      if (location) { source = await importCanonical(location, true); reference = plate; referenceInputs.push(input(location, source), { role: 'cast-plate', ...castPlate }); }
      else { source = await imageEdits.source(environmentId, { imageDataUrl: 'data:image/png;base64,' + (await sharp(pixels).resize(settings.width, settings.height, { fit: workingCanvasFit, background: '#ffffff' }).png().toBuffer()).toString('base64'), name: 'Director cast plate scene context.png' }); reference = null;
        referenceInputs.push({ role: 'cast-plate', ...castPlate, nativeSourceId: source.id, width: source.width, height: source.height }); }
    } else {
      source = await importCanonical(base, true); reference = remaining.length ? await importCanonical(remaining[0]) : null;
      referenceInputs.push(input(base, source)); if (reference) referenceInputs.push(input(remaining[0], reference));
    }
    const mask = await sharp({ create: { width: source.width, height: source.height, channels: 3, background: '#ffffff' } }).png().toBuffer();
    const referenceRolePolicy = openingReferenceRoles(task, referenceInputs);
    const body = { engine: 'reference-edit', operation: 'modify', sourceId: source.id,
      maskDataUrl: 'data:image/png;base64,' + mask.toString('base64'), replacementPrompt: settings.prompt + (referenceRolePolicy ? '\n' + referenceRolePolicy.instructions : '') + (castPlate
        ? `\nIDENTITY INPUT: the cast plate is a contact sheet of separate canonical identities in reading order: ${castPlate.members.map(item => `${item.tile}: ${item.label}`).join('; ')}. Use their appearance only. Depict each requested identity exactly once at natural scene scale and the requested opening pose. The final image is ONE coherent scene, never a contact sheet, collage, tiled image, portrait lineup or copied reference pose.` : ''), scenePrompt: '',
      ...(reference ? { referenceSourceId: reference.id } : {}), seed: settings.generation?.seed ?? 0, steps: 20,
      maskExpansion: 0, feather: 0, contextPadding: null };
    if (body.replacementPrompt.length > 8000) throw fail('The complete opening description and identity input instructions exceed Reference edit’s 8000-character limit. Nothing was truncated.', 'director_material_reference_prompt_too_large');
    if (needsImageEditTranslation(body.replacementPrompt)) {
      if (typeof preparePrompt !== 'function') throw fail('Prepare an English opening-still description before Reference edit generation.', 'director_material_translation_required');
      const translated = await preparePrompt(environmentId, body);
      if (!translated?.preparedId) throw fail('The Image prompt service did not confirm a prepared English description.', 'director_material_translation_required');
      body.preparedId = translated.preparedId;
    }
    if (referenceRolePolicy) markDirectorOpeningCompositionRequest(body);
    const key = keyFor(environmentId, task, settings, references); prepared.set(key, body);
    while (prepared.size > 64) prepared.delete(prepared.keys().next().value);
    return { conditioning: 'reference', profileId: capability.profileId, sourceId: source.id, referenceSourceId: reference?.id || null,
      workingCanvasFit, nativeInputCount: referenceInputs.length, referenceInputs, ...(referenceRolePolicy ? { referenceRolePolicy } : {}), ...(castPlate ? { castPlate } : {}),
      ...(plan.sceneCanvas ? { sceneCanvas: { artifactId: base.id, sourceId: base.sourceId, authority: 'previous-planned-opening',
        targetAuthority: 'current-shot-start-state', retainedCanonicalLocations: references.filter(item => item.kind === 'location').map(item => ({ id: item.id, sourceId: item.sourceId })),
        locationInputPolicy: 'Inherited scene pixels supply the native set; canonical location pixels remain inspection dependencies.' } } : {}),
      ...(appearanceSheet ? { appearanceSheet } : {}), width: source.width, height: source.height, steps: 20, cfg: 1, sampler: 'euler', scheduler: 'simple', seed: body.seed };
  }
  async function generate(environmentId, request) {
    const key = keyFor(environmentId, request.task, request.settings, request.references);
    if (!prepared.has(key)) await prepare(environmentId, request);
    const body = prepared.get(key); prepared.delete(key);
    return imageEdits.generate(environmentId, body);
  }
  async function getJob(environmentId, promptId) {
    const job = await imageEdits.getJob(environmentId, promptId);
    return job.status === 'complete' && (!job.outputsFinalized || !job.result) ? { ...job, status: 'running' } : job;
  }
  async function resultSource(environmentId, job) {
    if (!job.outputsFinalized || !job.result?.id) throw fail('Wait for the completed Reference edit image to be finalized.');
    const image = await imageEdits.readSourceImage(environmentId, job.result.id);
    return { dataUrl: 'data:image/png;base64,' + (await sharp(image.buffer).png().toBuffer()).toString('base64'), name: image.name || 'Film opening.png' };
  }
  return { catalog, prepare, generate, getJob, resultSource };
}
