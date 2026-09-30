import { randomUUID, randomInt } from 'node:crypto';
import { createImageEditAssets, decodeEditMaskData, EDIT_MAX_BYTES } from './comfy-image-edit-assets.mjs';
import { inspectEditCapabilities, compileSelectionWorkflow, compileEditWorkflow } from './comfy-image-edit-workflow.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const offlineReason = 'ComfyUI is not running or cannot be reached. Open Launcher and start the selected environment.';

// Editing is an application service. The HTTP adapter exposes opaque source and
// job IDs, never caller-provided paths, model graphs or external image URLs.
export async function createComfyImageEditService({ directory, getEnvironment, request, check, submit, getJob, readJobFile, readGalleryImage }) {
  const assets = await createImageEditAssets({ directory });
  const pending = new Set(), materializing = new Map(); let closed = false;
  function run(operation) {
    if (closed) return Promise.reject(fail(503, 'Image editing is shutting down.'));
    const promise = Promise.resolve().then(operation); pending.add(promise);
    promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise;
  }
  async function inspect(environmentId) {
    const environment = getEnvironment(environmentId), connection = await check(environment);
    if (connection.connection !== 'connected') return { environment, connection, capabilities: {
      selection: { available: false, reason: offlineReason }, editing: { available: false, reason: offlineReason }, action: 'openLauncher',
    } };
    const schemas = await request(environment, 'object_info');
    let snapshot = {};
    try { snapshot = await request(environment, 'anythingwhatiwant/model-studio'); }
    catch (error) { if (![404, 405].includes(error.upstreamStatus)) throw error; }
    return { environment, connection, schemas, snapshot, capabilities: inspectEditCapabilities({ schemas, snapshot }) };
  }
  async function catalog(environmentId) {
    const inspected = await inspect(environmentId);
    return { ...inspected.capabilities, environment: inspected.connection };
  }
  async function source(environmentId, body) {
    getEnvironment(environmentId);
    if (!plain(body) || [Boolean(body.assetId), Boolean(body.promptId), Boolean(body.sourceId)].filter(Boolean).length !== 1) throw fail(400, 'Choose one Gallery image, generated result or accepted editing result.');
    if (body.sourceId) return assets.dto(environmentId, assets.get(environmentId, body.sourceId, 'source'));
    if (body.assetId) {
      if (!readGalleryImage) throw fail(409, 'Gallery image editing is unavailable.');
      const image = await readGalleryImage(body.assetId);
      return assets.source(environmentId, image.buffer, { name: image.name });
    }
    if (!Number.isSafeInteger(body.fileIndex) || body.fileIndex < 0) throw fail(400, 'Choose a recorded generated image.');
    const job = await getJob(environmentId, body.promptId);
    if (job.purpose === 'segment') throw fail(400, 'A selection mask cannot be used as an image source.');
    const file = await readJobFile(environmentId, body.promptId, body.fileIndex);
    return assets.source(environmentId, file.buffer, { name: file.name });
  }
  async function upload(environment, buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > EDIT_MAX_BYTES) throw fail(413, 'The editing image is too large to upload.');
    const name = `awiw-edit-${randomUUID()}.png`, subfolder = 'awiw_edits';
    const formData = new FormData();
    formData.set('image', new Blob([buffer], { type: 'image/png' }), name);
    formData.set('type', 'input'); formData.set('subfolder', subfolder); formData.set('overwrite', 'false');
    const result = await request(environment, 'upload/image', { method: 'POST', formData });
    // A proxy or extension must not turn a safe opaque upload into an arbitrary
    // LoadImage path; the acknowledged input must be exactly the uploaded file.
    if (result?.name !== name || result?.subfolder !== subfolder || result?.type !== 'input') throw fail(502, 'ComfyUI did not confirm the uploaded editing image.');
    return `${subfolder}/${name}`;
  }
  function requireCapability(inspected, kind) {
    if (!inspected.capabilities[kind]?.available) throw fail(409, inspected.capabilities[kind]?.reason || 'This image-editing operation is unavailable.');
  }
  async function enqueue(inspected, prepared, purpose, edit) {
    const result = await submit(inspected.environment, { prompt: prepared.prompt, graph: prepared.graph, name: prepared.name,
      image: { settings: prepared.settings, recipeId: prepared.recipeId, purpose, edit } });
    return { ...result, promptId: result.prompt_id, settings: prepared.settings };
  }
  async function segment(environmentId, body) {
    if (!plain(body)) throw fail(400, 'Provide an image and selection points.');
    const original = await assets.read(environmentId, body.sourceId, 'source');
    if (!Array.isArray(body.points) || !body.points.length || body.points.length > 64 || !body.points.some(p => p?.label === 1)
      || body.points.some(p => !plain(p) || ![0, 1].includes(p.label) || !Number.isSafeInteger(p.x) || !Number.isSafeInteger(p.y)
        || p.x < 0 || p.x >= original.width || p.y < 0 || p.y >= original.height || p.x > 32767 || p.y > 32767)) throw fail(400, 'Use up to 64 include/exclude points inside the image, including at least one include point.');
    const inspected = await inspect(environmentId); requireCapability(inspected, 'selection');
    const sourceFile = await upload(inspected.environment, original.buffer);
    const prepared = compileSelectionWorkflow({ schemas: inspected.schemas, model: inspected.capabilities.selection.model, sourceFile, points: body.points });
    return enqueue(inspected, prepared, 'segment', { sourceId: body.sourceId, points: body.points });
  }
  async function generate(environmentId, body) {
    if (!plain(body) || !['remove', 'replace'].includes(body.operation)) throw fail(400, 'Choose Remove or Replace.');
    if (body.operation === 'replace' && (typeof body.replacementPrompt !== 'string' || !body.replacementPrompt.trim() || body.replacementPrompt.length > 8000)) throw fail(400, 'Describe the replacement in up to 8000 characters.');
    if (Boolean(body.maskId) === Boolean(body.maskDataUrl)) throw fail(400, 'Provide one selection mask for this image.');
    const seed = body.seed === undefined ? randomInt(0, 2 ** 32) : body.seed;
    const steps = body.steps === undefined ? (body.operation === 'remove' ? 40 : 20) : body.steps;
    if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isInteger(steps) || steps < 1 || steps > 100) throw fail(400, 'Use a valid seed and between 1 and 100 editing steps.');
    assets.get(environmentId, body.sourceId, 'source');
    const inspected = await inspect(environmentId); requireCapability(inspected, 'editing');
    const mask = body.maskId ? assets.dto(environmentId, assets.get(environmentId, body.maskId, 'mask'))
      : await assets.mask(environmentId, body.sourceId, decodeEditMaskData(body.maskDataUrl));
    const region = await assets.region(environmentId, body.sourceId, mask.id, { operation: body.operation });
    const options = { schemas: inspected.schemas, snapshot: inspected.snapshot, crop: region.crop, operation: body.operation,
      replacementPrompt: body.operation === 'replace' ? body.replacementPrompt : '', seed, steps, filenamePrefix: `AWIW/Edits/Edit-${randomUUID()}` };
    // Validate live node ranges before sending any source data to ComfyUI.
    compileEditWorkflow({ ...options, sourceFile: 'awiw_edits/source.png', cropFile: 'awiw_edits/crop.png', maskFile: 'awiw_edits/mask.png' });
    const sourceFile = await upload(inspected.environment, region.source.buffer);
    const cropFile = await upload(inspected.environment, region.cropBuffer);
    const maskFile = await upload(inspected.environment, region.maskBuffer);
    const prepared = compileEditWorkflow({ ...options, sourceFile, cropFile, maskFile });
    return enqueue(inspected, prepared, 'edit', { sourceId: body.sourceId, maskId: mask.id, crop: region.crop });
  }
  async function materialize(environmentId, job) {
    const kind = job.purpose === 'segment' ? 'mask' : 'result', key = `${job.promptId}:${kind}`;
    const index = job.files.findIndex(file => /\.(png|jpe?g|webp|avif)$/i.test(file.filename) && (kind === 'mask' || file.type === 'output'));
    if (index < 0) throw fail(502, 'ComfyUI finished without returning the expected editing image.');
    // Core SaveImage keeps the submitted prompt/workflow PNG chunks. The
    // normalized private copy is for editing/Apply; download the exact owned
    // output (cached by readJobFile), preserving those generation records.
    const download = kind === 'result' ? { downloadUrl: `/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(job.promptId)}&index=${index}` } : {};
    const existing = assets.artifact(environmentId, key);
    if (existing) return { [kind]: { ...assets.dto(environmentId, existing), ...download } };
    const image = await readJobFile(environmentId, job.promptId, index);
    if (kind === 'mask') return { mask: await assets.mask(environmentId, job.edit.sourceId, image.buffer, { artifactKey: key }) };
    const original = assets.get(environmentId, job.edit.sourceId, 'source');
    return { result: { ...await assets.source(environmentId, image.buffer, { name: image.name, artifactKey: key, expectedDimensions: original, preserveAlphaFrom: original.id }), ...download } };
  }
  async function job(environmentId, promptId) {
    getEnvironment(environmentId);
    const value = await getJob(environmentId, promptId);
    if (!['segment', 'edit'].includes(value.purpose) || !value.edit?.sourceId) throw fail(404, 'This is not an image-editing job.');
    if (value.status !== 'complete' || !value.outputsFinalized) return value;
    const key = `${environmentId}:${promptId}`;
    if (!materializing.has(key)) {
      const operation = materialize(environmentId, value); materializing.set(key, operation);
      operation.then(() => materializing.delete(key), () => materializing.delete(key));
    }
    try { return { ...value, ...await materializing.get(key) }; }
    catch (error) { return { ...value, status: 'failed', error: error.message }; }
  }
  async function handle({ method, path, body = {} }) {
    const route = path.match(/^\/api\/comfy\/environments\/([^/]+)\/image\/edit\/(catalog|sources|masks|segment|generate|jobs)(?:\/([^/]+))?(?:\/(file))?$/);
    if (!route) return null;
    const [, environmentId, action, id, file] = route; getEnvironment(environmentId);
    return run(async () => {
      if (method === 'GET' && action === 'catalog' && !id) return { data: await catalog(environmentId) };
      if (method === 'POST' && action === 'sources' && !id) return { status: 201, data: await source(environmentId, body) };
      if (method === 'POST' && ['segment', 'generate'].includes(action) && !id) return { status: 202, data: await (action === 'segment' ? segment : generate)(environmentId, body) };
      if (method === 'GET' && action === 'jobs' && id && !file) return { data: await job(environmentId, decodeURIComponent(id)) };
      if (['GET', 'HEAD'].includes(method) && ['sources', 'masks'].includes(action) && id && file) return { file: await assets.open(environmentId, id, action === 'masks' ? 'mask' : 'source') };
      throw fail(405, 'This image-editing action does not support that method.');
    });
  }
  return { catalog: id => run(() => catalog(id)), source: (id, body) => run(() => source(id, body)),
    segment: (id, body) => run(() => segment(id, body)), generate: (id, body) => run(() => generate(id, body)),
    getJob: (id, promptId) => run(() => job(id, promptId)), handle,
    async close() { closed = true; await Promise.allSettled([...pending]); assets.close(); } };
}
