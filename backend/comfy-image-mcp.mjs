import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { nativeImageSettingsSchema, nativeRemixReferenceSchema, nativeImageCatalogQuerySchema } from './native-composer-contracts.mjs';
import { nativeImageCatalog, nativeImageSettings } from '../mcp/native-composer-projections.mjs';
import { productionMaterialContextSchema } from './production-material-context.mjs';
import { characterOutputContextSchema, verifiedCharacterOutput } from './generation-output-folders.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const identity = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const settingsKeys = ['recipeId', 'prompt', 'negativePrompt', 'width', 'height', 'modelName', 'clipName1', 'clipName2', 'vaeName', 'generation'];
const generationKeys = ['seed', 'steps', 'cfg', 'sampler', 'scheduler'];
const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif']);
const signature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');
const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const inside = (root, filename) => { const relative = path.relative(key(root), key(filename)); return Boolean(relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)); };

function fields(value, names) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(name => typeof name !== 'string' || !names.includes(name)
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, name), 'value'))) throw fail(400, 'Use the supported image fields. Graphs, paths and URLs are not accepted.');
}
function identifier(value, pattern, label) {
  if (typeof value !== 'string' || !pattern.test(value)) throw fail(400, `Choose a valid ${label}.`);
  return value;
}
function text(value, min, max, label) {
  if (typeof value !== 'string' || value.length < min || value.length > max || value.includes('\0')) throw fail(400, `Use a valid ${label}.`);
  return value;
}
function number(value, min, max, integer = true) { return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isSafeInteger(value)); }
function normalizeSettings(value) {
  fields(value, settingsKeys);
  const result = { recipeId: text(value.recipeId, 1, 100, 'image recipe'), prompt: text(value.prompt, 1, 16000, 'image prompt') };
  if (!result.prompt.trim()) throw fail(400, 'Describe the image to generate.');
  if (value.negativePrompt !== undefined) result.negativePrompt = text(value.negativePrompt, 0, 16000, 'negative prompt');
  for (const name of ['width', 'height']) if (value[name] !== undefined) {
    if (!number(value[name], 256, 2048) || value[name] % 8) throw fail(400, 'Use image dimensions from 256 to 2048 in multiples of eight.');
    result[name] = value[name];
  }
  for (const name of ['modelName', 'clipName1', 'clipName2', 'vaeName']) if (value[name] !== undefined) {
    const nameValue = text(value[name], 0, 1024, 'installed model selection');
    // These are catalog choices, possibly in relative model subfolders. They
    // can never select an absolute file, parent traversal or provider URL.
    if (/^[\\/]|^[A-Za-z]:|[:\x00-\x1f]/.test(nameValue) || nameValue.split(/[\\/]/).some(part => part === '.' || part === '..')) throw fail(400, 'Choose model files from the installed image catalog.');
    result[name] = nameValue;
  }
  if (value.generation !== undefined) {
    fields(value.generation, generationKeys); const generation = {};
    for (const [name, min, max, integer] of [['seed', 0, Number.MAX_SAFE_INTEGER, true], ['steps', 1, 100, true], ['cfg', 0, 30, false]]) if (value.generation[name] !== undefined) {
      if (!number(value.generation[name], min, max, integer)) throw fail(400, 'Use the supported image sampling range.');
      generation[name] = value.generation[name];
    }
    for (const name of ['sampler', 'scheduler']) if (value.generation[name] !== undefined) generation[name] = text(value.generation[name], 1, 100, 'sampling choice');
    result.generation = generation;
  }
  return result;
}
function publicSettings(settings = {}, advanced = false) {
  const keys = advanced ? [...settingsKeys, 'loras', 'includeRefiner', 'refiner', 'includeUpscale', 'upscale'] : settingsKeys;
  return { ...Object.fromEntries(keys.filter(name => settings[name] !== undefined).map(name => [name, structuredClone(settings[name])])),
    ...(advanced && settings.remix ? {remix:Object.fromEntries(['runId','candidateId','analysisId'].filter(key=>typeof settings.remix[key]==='string'&&identity.test(settings.remix[key])).map(key=>[key,settings.remix[key]]))} : {}),
    ...(advanced && settings.output ? { output: Object.fromEntries(['format','quality','pngCompression','embedWorkflow'].filter(key=>settings.output[key]!==undefined).map(key=>[key,settings.output[key]])) } : {}) };
}
export function recordedImagePath(root, file) {
  if (typeof file.filename !== 'string' || !file.filename || file.filename.length > 255 || /[<>:"/\\|?*\x00-\x1f\x7f]/.test(file.filename) || /[. ]$/.test(file.filename)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(file.filename)) throw fail(409, 'The recorded image filename is invalid.');
  const folder = file.subfolder || '';
  if (typeof folder !== 'string' || folder.length > 1600 || /^[\\/]|^[A-Za-z]:/.test(folder)) throw fail(409, 'The recorded image folder is invalid.');
  const parts = folder.split(/[\\/]/).filter(Boolean);
  if (parts.some(part => part === '.' || part === '..' || /[<>:"|?*\x00-\x1f\x7f]/.test(part) || /[. ]$/.test(part)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw fail(409, 'The recorded image folder is invalid.');
  const filename = path.join(root, ...parts, file.filename);
  if (!inside(root, filename)) throw fail(403, 'The recorded image is outside the ComfyUI output folder.');
  return filename;
}

// A small adapter around Image Composer's existing recipe compiler and Archive
// node. Reservations live in the existing durable Comfy jobs store: a lost
// reply or app restart never creates another native generation for this ID.
// This port does not authorize itself; MCP transport capability policy owns
// whether an external client may invoke its tools.
export function createComfyImageMcp({ images, getEnvironment, getState, saveState, getOutputLocation, indexImage, loadSharp = () => import('sharp').then(module => module.default),
  isClosing = () => false, validateProductionContext, validateCharacterContext } = {}) {
  const pending = new Map(), saves = new Map(); let closed = false, indexing = Promise.resolve(), sharpPromise;
  const ready = environmentId => {
    if (closed || isClosing()) throw fail(503, 'Image generation is shutting down.');
    identifier(environmentId, identity, 'environment ID'); getEnvironment(environmentId);
  };
  const owned = (environmentId, requestId, advanced = false) => {
    ready(environmentId); identifier(requestId, uuid, 'lowercase UUID request ID');
    const job = getState().jobs.find(row => row.environmentId === environmentId && row.mcpImageRequest === true && row.requestId === requestId && (row.mcpImageAdvanced === true) === advanced);
    if (!job) throw fail(404, 'This image request was not admitted by MCP in the selected environment.');
    return job;
  };
  function view(job, reused) {
    const outputs = (job.files || []).flatMap((file, index) => {
      if (file.kind !== 'images' || file.type !== 'output' || !imageExtensions.has(path.extname(file.filename || '').toLowerCase())) return [];
      if (typeof file.filename !== 'string' || !file.filename || file.filename.length > 255 || /[\\/\x00-\x1f]/.test(file.filename)) return [];
      return [{ index, kind: 'images', filename: file.filename,
        url: `/api/comfy/environments/${encodeURIComponent(job.environmentId)}/output?promptId=${encodeURIComponent(job.promptId)}&index=${index}` }];
    });
    const registration = job.mcpImageAsset;
    return { environmentId: job.environmentId, requestId: job.requestId, promptId: job.promptId || null, status: job.status,
      recipeId: job.recipeId || job.settings?.recipeId || job.mcpImageSettings?.recipeId,
      settings: job.mcpImageAdvanced ? nativeImageSettings(publicSettings(job.settings || job.mcpImageSettings,true)) : publicSettings(job.settings || job.mcpImageSettings), outputs, deduplication: 'retained-job-history',
      ...(job.progress ? { progress: { status: job.progress.status, completed: job.progress.completed, total: job.progress.total, percent: job.progress.percent } } : {}),
      ...(registration ? { asset: { assetId: registration.assetId, sourceId: registration.sourceId, fileIndex: registration.fileIndex,
        url: `#assets/images?asset=${encodeURIComponent(registration.assetId)}` } } : {}),
      ...(job.productionMaterial?{productionMaterial:structuredClone(job.productionMaterial)}:{}),
      ...(reused === undefined ? {} : { reused }) };
  }
  async function catalog(environmentId) { ready(environmentId); return images.catalog(environmentId); }
  function settingsFor(value, advanced) {
    if (!advanced) return normalizeSettings(value);
    const parsed = nativeImageSettingsSchema.safeParse(value);
    if (!parsed.success) throw fail(400, 'Use the existing native Image settings and catalog model filenames.');
    return parsed.data;
  }
  // '' saves where the Image screen saves: the engine's own dated folder under Images/Generated.
  const fixedOutput = (settings, advanced, folder = '') => advanced
    ? { ...settings, output: { format:'png', embedWorkflow:true, ...settings.output, subfolder:folder } }
    : { ...settings, includeRefiner:false, includeUpscale:false, output:{format:'png',embedWorkflow:true,subfolder:folder} };
  async function prepareAdvanced(environmentId, body = {}) {
    ready(environmentId); fields(body,['settings']);
    const prepared=await images.prepare(environmentId,{settings:fixedOutput(settingsFor(body.settings,true),true)});
    return { prepared:true, recipeId:prepared.recipeId || prepared.settings?.recipeId,settings:nativeImageSettings(publicSettings(prepared.settings,true)) };
  }
  async function generate(environmentId, body = {}, advanced = false) {
    ready(environmentId); fields(body, advanced ? ['requestId', 'settings', 'name', 'remix', 'productionContext', 'characterContext'] : ['requestId', 'settings', 'name', 'productionContext', 'characterContext']);
    const requestId = identifier(body.requestId, uuid, 'lowercase UUID request ID'), settings = settingsFor(body.settings,advanced);
    const name = body.name === undefined ? 'MCP Image' : text(body.name, 1, 160, 'image name').trim();
    if (!name || /[\r\n]/.test(name)) throw fail(400, 'Use a short image name.');
    let remix;
    if(advanced && body.remix!==undefined){const result=nativeRemixReferenceSchema.safeParse(body.remix);if(!result.success)throw fail(400,'Choose an exact completed remix candidate.');remix=result.data;}
    let productionContext;
    if(body.productionContext!==undefined){const parsed=productionMaterialContextSchema.safeParse(body.productionContext);
      if(!parsed.success)throw fail(400,'Use the exact current work, revision and reference purpose for a new production image.');productionContext=parsed.data;}
    let characterContext;
    if (body.characterContext !== undefined) { const parsed = characterOutputContextSchema.safeParse(body.characterContext); if (!parsed.success || parsed.data.purpose !== 'candidate' || productionContext) throw fail(400, 'Use one exact Character candidate output owner.'); characterContext = parsed.data; }
    const fingerprint = createHash('sha256').update(JSON.stringify({ name, settings, ...(remix?{remix}:{}),...(productionContext?{productionContext}:{}),...(characterContext?{characterContext}:{}) })).digest('hex'), operationKey = `${environmentId}:${advanced}:${requestId}`;
    const previous = getState().jobs.find(row => row.environmentId === environmentId && row.mcpImageRequest === true && row.requestId === requestId && (row.mcpImageAdvanced === true) === advanced);
    if (previous?.requestFingerprint !== undefined && previous.requestFingerprint !== fingerprint) throw fail(409, 'This image request ID is already bound to different inputs.');
    if (pending.has(operationKey)) return pending.get(operationKey).then(() => view(owned(environmentId, requestId,advanced), true));
    if (previous) return view(previous, true);
    const operation = (async () => {
      let productionMaterial;
      let characterOutput;
      if (characterContext) { if (typeof validateCharacterContext !== 'function') throw fail(503, 'Character output ownership is unavailable.'); characterOutput = verifiedCharacterOutput(await validateCharacterContext(characterContext, { environmentId, requestId })); }
      if(productionContext){
        if(typeof validateProductionContext!=='function')throw fail(503,'The production material owner is unavailable; no image was submitted.');
        productionMaterial=await validateProductionContext(productionContext,{environmentId,requestId,requestFingerprint:fingerprint});
        if(productionMaterial?.authority!=='production-materials-owner-v1'||productionMaterial.workId!==productionContext.workId
          ||productionMaterial.requestId!==requestId||productionMaterial.requestFingerprint!==fingerprint)
          throw fail(409,'The production image purpose could not be verified; no image was submitted.');
      }
      const reservation = { id: (advanced ? 'mcp-image-advanced-' : 'mcp-image-') + requestId, environmentId, requestId, requestFingerprint: fingerprint, mcpImageRequest: true,
        ...(advanced ? {mcpImageAdvanced:true} : {}),
        ...(productionMaterial?{productionMaterial:structuredClone(productionMaterial)}:{}),
        ...(characterOutput?{characterOutput:structuredClone(characterOutput)}:{}),
        mcpImageSettings: settings, kind: 'execution', status: 'submitting', name, submittedAt: new Date().toISOString() };
      getState().jobs.push(reservation);
      try {
        await saveState();
        // Fixed output behavior retains the native Archive's embedded recipe
        // metadata and single-image batch. Neither path nor graph is supplied
        // by the MCP caller; generate compiles again from the fresh catalog.
        const input = fixedOutput(settings,advanced,characterOutput?.folder);
        const prepared = await images.prepare(environmentId, { settings: input });
        if (!advanced && (!number(prepared.settings.width, 256, 2048) || !number(prepared.settings.height, 256, 2048)
          || prepared.settings.width % 8 || prepared.settings.height % 8)) throw fail(400, 'The image recipe exceeds the supported MCP image dimensions.');
        if (!advanced && (!number(prepared.settings.generation?.steps, 1, 100) || !number(prepared.settings.generation?.cfg, 0, 30, false))) throw fail(400, 'The recipe exceeds the supported MCP sampling range.');
        const fixedInput = { ...input, width: prepared.settings.width, height: prepared.settings.height,
          generation: structuredClone(prepared.settings.generation),
          ...Object.fromEntries(['modelName', 'clipName1', 'clipName2', 'vaeName'].filter(name => prepared.settings[name] !== undefined)
            .map(name => [name, prepared.settings[name]])) };
        await images.generate(environmentId, { settings: fixedInput, name, ...(remix?{remix}:{}) }, { jobReservation: reservation,
          // Persist a conservative dispatch boundary before the native POST.
          // Even a process exit between these operations must never rerun it.
          assertExecutionAdmission: async () => { reservation.mcpImageDispatchPrepared = true; await saveState(); },
        });
        if (!reservation.promptId) throw fail(502, 'The image generation was not confirmed.');
        return view(reservation, false);
      } catch (error) {
        if (!reservation.promptId) {
          reservation.status = reservation.mcpImageDispatchPrepared ? 'unknown' : 'failed';
          reservation.error = reservation.mcpImageDispatchPrepared ? 'The native image submission was not confirmed.' : 'Image preparation failed before native dispatch.';
          reservation.finishedAt = new Date().toISOString();
          await saveState();
        }
        throw error;
      }
    })();
    pending.set(operationKey, operation);
    try { return await operation; } finally { if (pending.get(operationKey) === operation) pending.delete(operationKey); }
  }
  async function get(environmentId, requestId, advanced = false) {
    const job = owned(environmentId, requestId,advanced);
    if (job.promptId) await images.getJob(environmentId, job.promptId);
    return view(job);
  }
  // The recorded output file inside the verified ComfyUI output folder. inspect() re-checks
  // the folder and file each time and returns a revision signature of the regular file.
  async function locate(environmentId, file) {
    const location = await getOutputLocation(environmentId);
    if (!location?.browseable || typeof location.root !== 'string' || !path.isAbsolute(location.root)) throw fail(409, 'The ComfyUI image output folder cannot be verified on this PC.');
    const root = path.resolve(location.root), rootInfo = await fs.lstat(root, { bigint: true }), filename = recordedImagePath(root, file);
    const inspect = async () => {
      const currentRoot = await fs.lstat(root, { bigint: true });
      if (!currentRoot.isDirectory() || currentRoot.isSymbolicLink() || currentRoot.dev !== rootInfo.dev || currentRoot.ino !== rootInfo.ino || key(await fs.realpath(root)) !== key(root)) throw fail(403, 'The image output folder is redirected or changed.');
      let parent = path.dirname(filename);
      while (key(parent) !== key(root)) {
        const info = await fs.lstat(parent);
        if (!info.isDirectory() || info.isSymbolicLink() || key(await fs.realpath(parent)) !== key(parent)) throw fail(403, 'Linked image output folders are not accepted.');
        parent = path.dirname(parent);
      }
      const info = await fs.lstat(filename, { bigint: true });
      if (!info.isFile() || info.isSymbolicLink() || key(await fs.realpath(filename)) !== key(filename)) throw fail(403, 'Only the original regular image can be registered.');
      if (info.size < 1n || info.size > 64n * 1024n * 1024n) throw fail(409, 'Use a generated image smaller than 64 MiB.');
      return signature(info);
    };
    return { root, filename, inspect };
  }
  // Lets the AI look at a finished output before (or without) saving it to Assets: a bounded
  // WebP of the exact recorded file, nothing registered, no path or URL returned.
  async function preview(environmentId, requestId, fileIndex, advanced = false) {
    const job = owned(environmentId, requestId, advanced);
    if (!number(fileIndex, 0, advanced ? 999999 : 99)) throw fail(400, 'Choose a recorded image output index.');
    if (job.promptId) await images.getJob(environmentId, job.promptId);
    if (job.status !== 'complete' || job.outputsFinalized !== true) throw fail(409, 'Wait for the image output to finish before viewing it.');
    const file = job.files?.[fileIndex];
    if (!file || file.kind !== 'images' || file.type !== 'output' || !imageExtensions.has(path.extname(file.filename || '').toLowerCase())) throw fail(404, 'Choose the generated still-image output.');
    try {
      const { filename, inspect } = await locate(environmentId, file), revision = await inspect();
      const buffer = await fs.readFile(filename);
      if (await inspect() !== revision) throw fail(409, 'The image changed while it was being read.');
      sharpPromise ??= loadSharp(); const sharp = await sharpPromise;
      const options = { limitInputPixels: 100000000, animated: false, failOn: 'error', sequentialRead: true };
      const metadata = await sharp(buffer, options).metadata();
      if (!['png', 'jpeg', 'webp', 'avif', 'heif'].includes(metadata.format)) throw fail(400, 'The output is not a supported raster image.');
      const { data, info } = await sharp(buffer, options).rotate().resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75, effort: 2 }).toBuffer({ resolveWithObject: true });
      if (data.length > 256 * 1024) throw fail(413, 'This image exceeds the bounded preview output limit.');
      const saved = job.mcpImageAsset?.fileIndex === fileIndex ? job.mcpImageAsset.assetId : null;
      return { environmentId, requestId, fileIndex, status: job.status, original: { width: metadata.width, height: metadata.height }, savedAssetId: saved,
        preview: { mimeType: 'image/webp', data: data.toString('base64'), width: info.width, height: info.height, bytes: data.length } };
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) throw fail(409, 'The generated image or its local output folder is unavailable.');
      throw error;
    }
  }
  async function save(environmentId, body = {}, advanced = false) {
    ready(environmentId); fields(body, ['requestId', 'fileIndex']);
    const job = owned(environmentId, body.requestId,advanced);
    if (!number(body.fileIndex, 0, advanced ? Number.MAX_SAFE_INTEGER : 99)) throw fail(400, 'Choose a recorded image output index.');
    const operationKey = `${environmentId}:${advanced}:${body.requestId}:${body.fileIndex}`;
    if (saves.has(operationKey)) return saves.get(operationKey);
    const operation = (async () => {
      if (job.promptId) await images.getJob(environmentId, job.promptId);
      if (job.status !== 'complete' || job.outputsFinalized !== true) throw fail(409, 'Wait for the image output to finish before saving it to Assets.');
      const file = job.files?.[body.fileIndex];
      if (!file || file.kind !== 'images' || file.type !== 'output' || !imageExtensions.has(path.extname(file.filename || '').toLowerCase())) throw fail(404, 'Choose the generated still-image output.');
      if (job.mcpImageAsset && job.mcpImageAsset.fileIndex !== body.fileIndex) throw fail(409, 'This single-image request already saved another output.');
      const { root, filename, inspect } = await locate(environmentId, file);
      const revision = await inspect();
      if (job.mcpImageAsset && job.mcpImageAsset.signature !== revision) throw fail(409, 'The saved image was replaced after registration.');
      const indexed = indexing.then(async () => {
        if (await inspect() !== revision) throw fail(409, 'The image changed before asset registration.');
        const asset = await indexImage(filename, { expectedSignature: revision, outputRoot: root });
        if (await inspect() !== revision) throw fail(409, 'The image changed during asset registration.');
        job.mcpImageAsset = { assetId: asset.assetId, sourceId: asset.sourceId, fileIndex: body.fileIndex, signature: revision };
        await saveState();
        return view(job);
      });
      indexing = indexed.catch(() => {});
      return indexed;
    })().catch(error => {
      if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) throw fail(409, 'The saved image or its local output folder is unavailable.');
      throw error;
    });
    saves.set(operationKey, operation);
    try { return await operation; } finally { if (saves.get(operationKey) === operation) saves.delete(operationKey); }
  }
  const peekAsset = assetId => {
    const job = getState().jobs.find(row => row.mcpImageRequest === true && row.status === 'complete' && row.outputsFinalized === true && row.mcpImageAsset?.assetId === assetId);
    return job ? { assetId, signature: job.mcpImageAsset.signature, requestId: job.requestId, environmentId: job.environmentId, promptId: job.promptId } : null;
  };
  return { catalog, generate, get, save, preview, peekAsset, prepareAdvanced, generateAdvanced:(env,body)=>generate(env,body,true),getAdvanced:(env,requestId)=>get(env,requestId,true),saveAdvanced:(env,body)=>save(env,body,true), async handle({ method, path: route, body = {}, query }) {
    const match = /^\/api\/comfy\/environments\/([^/]+)\/mcp-image(-advanced)?\/(catalog|prepare|generate|save|jobs\/([^/]+?)(?:\/outputs\/([0-9]{1,6})\/preview)?)$/.exec(route);
    if (!match) return null;
    if(query instanceof URLSearchParams)query=Object.fromEntries(query);
    if (query && Object.keys(query).length && !(match[2] && match[3]==='catalog')) throw fail(400, 'Image MCP actions do not accept query fields.');
    let environmentId, requestId;
    try { environmentId = decodeURIComponent(match[1]); requestId = match[4] && decodeURIComponent(match[4]); }
    catch { throw fail(400, 'Choose valid image request identifiers.'); }
    const advanced=Boolean(match[2]),action=match[3];
    if (action === 'catalog' && method === 'GET') {
      if(!advanced)return {data:await catalog(environmentId)};
      const parsed=nativeImageCatalogQuerySchema.safeParse(query||{});if(!parsed.success)throw fail(400,'Choose a bounded native model-choice page.');
      return {data:nativeImageCatalog(await catalog(environmentId),{environmentId,...parsed.data})};
    }
    if (advanced && action === 'prepare' && method === 'POST') return { data: await prepareAdvanced(environmentId,body) };
    if (action === 'generate' && method === 'POST') return { status: 202, data: await generate(environmentId, body,advanced) };
    if (action === 'save' && method === 'POST') return { data: await save(environmentId, body,advanced) };
    if (requestId && match[5] !== undefined && method === 'GET') return { data: await preview(environmentId, requestId, Number(match[5]), advanced) };
    if (requestId && method === 'GET') return { data: await get(environmentId, requestId,advanced) };
    throw fail(405, 'Use a supported image MCP method.');
  }, async close() { closed = true; await Promise.allSettled([...pending.values(), ...saves.values()]); } };
}
