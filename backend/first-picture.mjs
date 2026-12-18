import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { waitForJob } from './job-wait.mjs';
import { reconcileDraft } from './reminique-draft-meaning.mjs';
import { hintInstruction, hintSchema, readCreativeIntent } from './reminique-creative-intent.mjs';
import { checkPictureProposal, pictureTask } from './reminique-picture.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { correctionAttribute } from './reminique-style.mjs';
import { measurePicture, correctionFor, correctPicture, imageDigest, checkPictureScene } from './reminique-picture-review.mjs';
import { fail } from './app-error.mjs';

// The first picture of a new install: the AI turns the user's idea into a
// prompt and picks one of three image models, the app downloads what is
// missing, generates in the background and saves the picture as an asset.
export const FIRST_PICTURE_MODELS = Object.freeze([
  Object.freeze({ id: 'z-image-turbo', bundleId: 'z-image-turbo', recipeId: 'z-image-turbo', name: 'Z-Image Turbo', license: 'apache-2.0',
    strengths: 'Fast (8 steps). Photoreal people, portraits and everyday scenes. The safe default.' }),
  Object.freeze({ id: 'krea2', bundleId: 'krea2', recipeId: 'krea2-turbo', name: 'Krea 2', license: 'krea-community',
    strengths: 'Strong art direction: stylised looks, illustration, cinematic light and mood.' }),
  Object.freeze({ id: 'moss-image', bundleId: 'moss-image-sft', recipeId: 'moss-image-sft', name: 'MOSS-Image', license: 'apache-2.0',
    strengths: 'Text and lettering inside the image, posters, layouts and designed compositions.' }),
]);
const SHAPES = Object.freeze({ square: [1024, 1024], portrait: [832, 1216], landscape: [1216, 832] });
const ACTIVE = ['downloading', 'generating', 'saving'];
const owned = status => status === 'verified' || status === 'present';

export const SUGGESTION_SCHEMA = Object.freeze({ type: 'object', additionalProperties: false, required: ['model', 'prompt', 'shape', 'reason'],
  properties: { model: { type: 'string', enum: FIRST_PICTURE_MODELS.map(item => item.id) }, prompt: { type: 'string', minLength: 1, maxLength: 1500 },
    shape: { type: 'string', enum: Object.keys(SHAPES) }, reason: { type: 'string', maxLength: 300 }, intentHints: hintSchema } });

export function createFirstPicture({ ask, listEnvironments, modelHub, comfyRequest, readPicture, pictureEditor, visionRuntime, modelExperience, stateFile = null, sleep = ms => new Promise(done => setTimeout(done, ms)) }) {
  let job = null;
  // The first picture is kept on disk as it goes, so an app restarted while it downloads, draws or saves shows the same
  // picture and carries on with it: the download is the Model Hub's own job, and the drawing is asked for again under
  // the same request and seed, which the image service answers with the picture it already has or is making.
  const persist = () => {
    if (!stateFile || !job) return;
    try {
      const { controller, draft, comparison, ...kept } = job;
      mkdirSync(path.dirname(stateFile), { recursive: true });
      writeFileSync(stateFile + '.tmp', JSON.stringify(kept)); renameSync(stateFile + '.tmp', stateFile);
    } catch { /* The picture itself does not depend on this note. */ }
  };
  let checking = false;
  const environment = () => (listEnvironments() || []).find(item => item.setup?.managed && item.setup.origin === 'awiw') || null;
  const model = id => FIRST_PICTURE_MODELS.find(item => item.id === id) || null;

  // Which models this PC already has, and what each would need to download.
  async function models() {
    const env = environment();
    const items = await Promise.all(FIRST_PICTURE_MODELS.map(async item => {
      const card = { id: item.id, name: item.name, license: item.license };
      if (!env) return { ...card, owned: null, missingBytes: null };
      try {
        const bundle = await modelHub.getBundle({ environmentId: env.id, bundleId: item.bundleId });
        const missing = (bundle.components || []).filter(component => component.required !== false && !owned(component.availabilityStatus));
        const bytes = missing.reduce((sum, component) => sum + Number((component.variants || []).find(variant => variant.id === component.defaultVariantId)?.sizeBytes || 0), 0);
        return { ...card, owned: !missing.length, missingBytes: bytes };
      } catch { return { ...card, owned: null, missingBytes: null }; }
    }));
    return { environment: env ? { id: env.id, name: env.name } : null, items, job: view() };
  }

  async function suggest({ idea, language = 'ko', writerChoice } = {}) {
    const text = typeof idea === 'string' ? idea.trim() : '';
    if (!text || text.length > 600) throw fail(400, 'Describe the picture in a sentence or two.', 'invalid-idea');
    const receipt = modelExperience?.begin(text);
    const state = await models();
    const cards = state.items.map(item => `- ${item.id} (${item.name}): ${model(item.id).strengths} ${item.owned ? 'Already on this PC.' : item.owned === false ? 'Needs a download first.' : ''}`).join('\n');
    try {
      const creativeTask = pictureTask('picture',text,receipt);
      receipt?.guide?.(creativeTask,'image');
      const writer = modelExperience?.writer?.({source:'first',kind:'image',text,language,choice:writerChoice,task:creativeTask});
      if (writerChoice!==undefined && !writer) throw fail(400,'Invalid writer choice.','invalid-writer-choice');
      const answer = await ask({ maxTokens: 900,
        creativeTask,writer,
        system: 'You help someone make their first picture with a local image model. Pick the one model that suits the idea best. Prefer a model already on this PC when it suits the idea about as well. When unsure, pick z-image-turbo. Write the prompt in English as one rich descriptive paragraph (subject, setting, light, framing, style), with no negative prompt and no model names. Choose the shape the picture wants. Keep any people adults. Give the reason in one short sentence, naming the model by its display name, in ' + (language === 'en' ? 'English' : 'Korean') + '.' + hintInstruction,
        prompt: `Models:\n${cards}\n\nIdea: ${text}`, schema: SUGGESTION_SCHEMA });
      if (answer.writerOffer) return answer;
      if (answer.brain.writerReason==='original') {
        const id=state.items.find(item=>item.owned)?.id || 'z-image-turbo';
        const proposal=checkPictureProposal(text,{model:id,prompt:text},null);
        return {...proposal,...receipt?.(proposal,answer.brain),intent:readCreativeIntent(text,'image'),reason:'',brain:answer.brain,items:state.items,environment:state.environment};
      }
      const checks = [], verified = [];
      const {intentHints,...draft} = answer.data;
      const intent = readCreativeIntent(text,'image',intentHints);
      receipt?.compare?.(intent,draft);
      const proposal = checkPictureProposal(text, draft, creativeTask.defaults, receipt && checks, receipt && verified);
      reconcileDraft('image',text,intent,draft,proposal,answer.brain);
      const alternative = await receipt?.alternative?.(proposal,checks,state.items);
      if (alternative) proposal.pictureAlternative = alternative;
      return { ...proposal, ...receipt?.(proposal, answer.brain, checks, verified), intent, brain: answer.brain, items: state.items, environment: state.environment };
    } catch (error) {
      if (error.code !== 'no-ai') throw error;
      // Without an AI the idea itself is the prompt and the default model draws it.
      const proposal = checkPictureProposal(text, { model: 'z-image-turbo', prompt: text }, null);
      const brain = { kind:'none' };
      return { ...proposal, ...receipt?.(proposal, brain), intent:readCreativeIntent(text,'image'), reason: '', brain, items: state.items, environment: state.environment };
    }
  }

  function view() {
    if (!job) return null;
    const { controller, digest, draft, comparison, ...visible } = job;
    return structuredClone(visible);
  }
  async function downloadMissing(current) {
    const bundle = await modelHub.getBundle({ environmentId: current.environmentId, bundleId: model(current.model).bundleId });
    const files = (bundle.components || []).filter(component => component.required !== false && !owned(component.availabilityStatus))
      .map(component => ({ componentId: component.id, variantId: component.defaultVariantId }));
    if (!files.length) return;
    current.status = 'downloading';
    // After a restart the Model Hub's download that was already started is followed instead of starting another one.
    const running = current.download?.jobId && (modelHub.listJobs({ environmentId: current.environmentId }) || []).find(item => item.id === current.download.jobId && !['failed', 'canceled', 'interrupted'].includes(item.status));
    const started = running || await (async () => {
      const review = await modelHub.reviewDownload({ environmentId: current.environmentId, bundleId: bundle.id, files });
      const value = await modelHub.startDownload({ reviewId: review.reviewId });
      current.download = { jobId: value.id, completedBytes: 0, totalBytes: Number(review.downloadSize || 0) };
      return value;
    })();
    persist();
    for (;;) {
      if (current.controller.signal.aborted) throw fail(409, 'The first picture was stopped.', 'stopped');
      const hub = (modelHub.listJobs({ environmentId: current.environmentId }) || []).find(item => item.id === started.id);
      if (hub) current.download = { jobId: hub.id, completedBytes: Number(hub.completedBytes || 0), totalBytes: Number(hub.totalBytes || current.download.totalBytes), currentFile: hub.currentFile || null };
      persist();
      if (hub?.status === 'complete') return;
      if (!hub || ['failed', 'canceled', 'interrupted'].includes(hub.status)) throw fail(502, typeof hub?.error === 'string' ? hub.error : hub?.error?.message || 'The model download did not finish.', 'download-failed');
      await sleep(1500);
    }
  }
  async function generate(current, record) {
    current.status = 'generating';
    if (!Number.isSafeInteger(current.seed)) current.seed = Math.floor(Math.random() * 2 ** 32);
    persist();
    const base = `/api/comfy/environments/${encodeURIComponent(current.environmentId)}/mcp-image`;
    const [width, height] = SHAPES[current.shape];
    const settings = { recipeId: model(current.model).recipeId, prompt: current.prompt, width, height, generation: { seed: current.seed } };
    let result = await comfyRequest('POST', `${base}/generate`, { requestId: current.requestId, settings, name: current.name });
    const over = job => ['complete', 'failed', 'canceled', 'error', 'unknown'].includes(job.status);
    if (!over(result)) {
      if (result.progress) current.progress = result.progress;
      // Stopped, the picture's own ComfyUI prompt is cancelled too.
      result = await waitForJob({ signal: current.controller.signal, intervalMs: 1200, sleepFirst: true, sleep: ms => sleep(ms), done: over,
        stopped: () => fail(409, 'The first picture was stopped.', 'stopped'),
        cancel: () => result.promptId && comfyRequest('POST', `/api/comfy/environments/${encodeURIComponent(current.environmentId)}/cancel`, { promptId: result.promptId }),
        read: async () => { const job = await comfyRequest('GET', `${base}/jobs/${current.requestId}`); if (job.promptId) result = job; if (job.progress) current.progress = job.progress; return job; } });
    }
    if (result.status !== 'complete' || !result.outputs?.length) throw fail(502, 'The image model did not finish the picture.', 'generate-failed');
    current.status = 'saving';
    persist();
    let saved;
    for (let attempt = 0; ; attempt++) {
      try { saved = await comfyRequest('POST', `${base}/save`, { requestId: current.requestId, fileIndex: result.outputs[0].index }); break; }
      catch (error) { if (error.statusCode !== 409 || attempt > 20) throw error; await sleep(800); }
    }
    current.image = { url: result.outputs[0].url, assetId: saved.asset?.assetId || null, assetUrl: saved.asset?.url || null };
    if (readPicture && current.image.assetId) {
      try {
        const { buffer } = await readPicture(current.image.assetId);
        const review = await measurePicture(buffer, current);
        current.digest = imageDigest(buffer);
        review.canCorrect = Boolean(correctionFor(review));
        current.review = review;
        current.comparison = record?.(current.image.assetId,review);
      } catch {
        // A review failure never invalidates an already saved picture.
        current.review = { unavailable:true };
      }
    }
  }

  async function create({ model: id, prompt, shape = 'square', name = 'First picture', pictureReceipt, editedFields, reviewedPicks } = {}) {
    if (!model(id)) throw fail(400, 'Choose one of the offered models.', 'invalid-model');
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) throw fail(400, 'Describe the picture to draw.', 'invalid-prompt');
    if (!Object.hasOwn(SHAPES, shape)) throw fail(400, 'Choose square, portrait or landscape.', 'invalid-shape');
    if (job && ACTIVE.includes(job.status)) throw fail(409, 'The first picture is already being made.', 'busy');
    const env = environment();
    if (!env) throw fail(409, 'The drawing engine is not ready yet.', 'no-engine');
    const current = job = { id: randomUUID(), requestId: randomUUID(), environmentId: env.id, model: id, prompt: prompt.trim(), shape,
      status: 'downloading', startedAt: new Date().toISOString(), name: String(name).slice(0, 80) || 'First picture', controller: new AbortController() };
    const record = modelExperience?.claim(pictureReceipt,current,editedFields,reviewedPicks);
    persist();
    run(current, record);
    return view();
  }
  function run(current, record) {
    (async () => {
      try { await downloadMissing(current); await generate(current, record); current.status = 'complete'; }
      catch (error) { current.status = error.code === 'stopped' ? 'stopped' : 'failed'; current.error = error.message; }
      finally { current.finishedAt = new Date().toISOString(); persist(); }
    })();
  }
  // The picture of the last run, read back when the app starts; one still being made carries on.
  if (stateFile) {
    try {
      const saved = JSON.parse(readFileSync(stateFile, 'utf8'));
      if (saved && typeof saved.id === 'string' && model(saved.model) && Object.hasOwn(SHAPES, saved.shape) && typeof saved.prompt === 'string') {
        job = { ...saved, controller: new AbortController() };
        if (ACTIVE.includes(job.status)) run(job, null);
      }
    } catch { /* No first picture yet. */ }
  }

  // No client-supplied paths, model settings or prompts. Only the most
  // recent saved version may be inspected or used for one explicit retry.
  async function original(body) {
    if (!isWorkspaceRequest()) throw fail(403, 'Open the picture in the app.', 'workspace-required');
    const current = job;
    const stale = () => fail(409, 'The picture changed.', 'stale-picture');
    if (!current?.digest || current.status !== 'complete' || current.id !== body?.id ||
        current.image.assetId !== body.assetId || Object.keys(body).length !== 2) throw stale();
    const { buffer } = await readPicture(current.image.assetId);
    if (job !== current || imageDigest(buffer) !== current.digest) throw stale();
    return { current, buffer };
  }
  async function correction(body, save) {
    if (checking) throw fail(409, 'A check is already running.', 'busy');
    checking = true;
    try {
      const {current,buffer} = await original(body);
      if (!current.review.canCorrect) return {status:'unchanged'};
      if (!save) {
        if (!current.draft) {
          const draft = await correctPicture(buffer,current);
          await original(body);
          if (!draft) return {status:'unchanged'};
          current.draft = draft;
        }
        const {dataUrl,review} = current.draft;
        let comparison;
        try { comparison = await current.comparison?.preview(); }
        catch { /* A preview also works without AI history. */ }
        if (current!==job) throw fail(409,'The picture changed.','stale-picture');
        return {status:'ready',dataUrl,review,...(comparison && {comparison})};
      }
      if (current.review.copyId) return {assetId:current.review.copyId};
      if (!current.draft || !pictureEditor) throw fail(409,'Preview the correction first.','no-preview');
      const source = await pictureEditor.createSource({assetId:current.image.assetId});
      await original(body);
      const {assetId} = await pictureEditor.save({sourceId:source.id, dataUrl:current.draft.dataUrl,
        designState:{[correctionAttribute]:current.draft.adjustments},name:'Reminique'});
      current.review.copyId = assetId; persist();
      try { current.comparison?.saved(current.draft.review); }
      catch { /* Saving the copy succeeded independently. */ }
      return {assetId};
    } finally { checking = false; }
  }
  async function choose(body) {
    if (!isWorkspaceRequest()) throw fail(403,'Open the picture in the app.','workspace-required');
    const {choice,revision,...identity} = body || {};
    if (!['original','adjusted',''].includes(choice) || !Number.isSafeInteger(revision) || revision<0)
      throw fail(400,'Invalid comparison.','invalid-choice');
    if (checking) throw fail(409,'A check is already running.','busy');
    checking = true;
    try {
      const {current} = await original(identity);
      if (!current.draft) throw fail(409,'Preview the correction first.','no-preview');
      const result = current.comparison?.choose(current.draft.review,choice,revision);
      if (!result) throw fail(409,'Reopen the comparison.','stale-comparison');
      return result;
    } finally { checking = false; }
  }
  async function scene(body, signal) {
    if (checking) return {status:'busy'};
    checking = true;
    try {
      const {current, buffer} = await original(body);
      if (current.review.scene) return current.review.scene;
      const timeout = AbortSignal.timeout(120000);
      const bound = signal ? AbortSignal.any([signal,timeout]) : timeout;
      const result = await checkPictureScene(visionRuntime,buffer,current.prompt,bound);
      await original(body);
      if (result.status === 'ready') { current.review.scene = result; persist(); }
      return result;
    } finally { checking = false; }
  }
  function stop() {
    if (!job || !ACTIVE.includes(job.status)) return view();
    job.controller.abort();
    return view();
  }

  async function handle(method, pathname, body = {}, signal) {
    if (pathname === '/api/first-picture/correction-choice') {
      if (method !== 'POST') throw fail(405,'Use POST.','method');
      return choose(body);
    }
    if (pathname === '/api/first-picture/scene') { if (method !== 'POST') throw fail(405, 'Use POST.', 'method'); return scene(body,signal); }
    if (pathname === '/api/first-picture/correction' || pathname === '/api/first-picture/save-correction') {
      if (method !== 'POST') throw fail(405, 'Use POST.', 'method');
      return correction(body, pathname.endsWith('/save-correction'));
    }
    if (pathname === '/api/first-picture') { if (method !== 'GET') throw fail(405, 'Read with GET.', 'method'); return models(); }
    if (pathname === '/api/first-picture/suggest') { if (method !== 'POST') throw fail(405, 'Ask with POST.', 'method'); return suggest(body); }
    if (pathname === '/api/first-picture/create') { if (method !== 'POST') throw fail(405, 'Start with POST.', 'method'); return create(body); }
    if (pathname === '/api/first-picture/job') { if (method !== 'GET') throw fail(405, 'Read with GET.', 'method'); return { job: view() }; }
    if (pathname === '/api/first-picture/stop') { if (method !== 'POST') throw fail(405, 'Stop with POST.', 'method'); return { job: stop() }; }
    return undefined;
  }
  return { models, suggest, create, stop, job: view, handle };
}
