import { DatabaseSync } from 'node:sqlite';
import { queuedReferences, referenceFor } from './reminique-assist.mjs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { authoringDocumentChunk } from './authoring-state-patch.mjs';
import { randomUUID } from 'node:crypto';
import { REFERENCE_FIELDS, REFERENCE_SUBJECT_LIMIT, REFERENCE_PROMPT_LIMIT } from '../src/prompt-reference-core.js';
import {
  candidateSchema, promptOnlyCandidateSchema, reviewSchema, normalizeCandidate, validateCandidate, normalizeReview, protectedPromptPhrases,
  candidateMessages, reviewMessages, repairMessages, materialReviewSchema, normalizeMaterialReview,
  sourceEditSchema, sourceEditMessages, normalizeSourceEdits,
} from './prompt-ai-workflow.mjs';

const PREFIX = '/api/prompts/ai';
const ACTIVE = new Set(['queued', 'running']);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const errorMessage = error => String(error?.message || 'The AI request failed.').slice(0, 1200);
const clone = value => structuredClone(value);
function inputText(value, limit, label, required = false) {
  if (typeof value !== 'string' || value.includes('\0') || value.length > limit || required && !value.trim()) throw fail(400, `Enter a valid ${label} (${limit} characters maximum).`);
  return value;
}
export function normalizePromptAiInput(body, defaultModelIds) {
  if (!object(body)) throw fail(400, 'Enter a prompt request.');
  const kind = body.kind ?? 'draft';
  if (!['draft', 'refine'].includes(kind)) throw fail(400, 'Choose draft or refine.');
  if (body.promptOnly !== undefined && typeof body.promptOnly !== 'boolean') throw fail(400, 'Choose a valid single-prompt output mode.');
  const operation = kind === 'refine' ? body.operation ?? 'cleanup' : undefined;
  if (kind === 'refine' ? !['convert', 'enhance', 'cleanup', 'remix'].includes(operation) : body.operation !== undefined) throw fail(400, 'Choose convert, enhance, cleanup, or remix for a refinement request.');
  const outputFormat = body.outputFormat ?? 'natural', language = body.language ?? 'en';
  if (!['natural', 'tags'].includes(outputFormat) || !['en', 'ko'].includes(language)) throw fail(400, 'Choose a supported output format and summary language.');
  const modelIds = body.modelIds ?? defaultModelIds;
  if (!Array.isArray(modelIds) || modelIds.length !== 2 || modelIds.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(id)) || modelIds[0] === modelIds[1]) throw fail(400, 'Choose two different prepared AI models.');
  if (body.requiredPhrases !== undefined && (!Array.isArray(body.requiredPhrases) || body.requiredPhrases.length > 32)) throw fail(400, 'Keep at most 32 exact phrases.');
  const requiredPhrases = [...new Set((body.requiredPhrases || []).map(value => inputText(value, 240, 'required phrase', true)))];
  const input = {
    kind, outputFormat, language, modelIds: [...modelIds], requiredPhrases,
    promptOnly: body.promptOnly === true, ...(kind === 'refine' ? { operation } : {}),
    topic: inputText(body.topic ?? '', 4000, 'topic', kind === 'draft'),
    feedback: inputText(body.feedback ?? '', 4000, 'feedback'),
    positive: inputText(body.positive ?? '', 16000, 'positive prompt', kind === 'refine'),
    negative: inputText(body.negative ?? '', 8000, 'negative prompt'),
    previousRunId: inputText(body.previousRunId ?? '', 120, 'previous run identifier'),
    selectedCandidateId: inputText(body.selectedCandidateId ?? '', 120, 'candidate identifier'),
  };
  if(body.sourceSignature!==undefined){
    if(typeof body.sourceSignature!=='string'||body.sourceSignature.length>100||!/^compose-v1:\d+:[0-9a-f]{16}$/.test(body.sourceSignature))throw fail(400,'The prompt source signature is invalid. Reopen this AI request from the current draft.');
    input.sourceSignature=body.sourceSignature;
  }
  if(body.composition!=null){
    const recipe=body.composition;
    if(!object(recipe)||!Array.isArray(recipe.overrides)||recipe.overrides.length>8)throw fail(400,'Invalid prompt composition.');
    if(recipe.style!=null&&!object(recipe.style)||recipe.reference!=null&&!object(recipe.reference))throw fail(400,'Invalid base style or reference ingredients.');
    const style=recipe.style==null?null:{id:inputText(recipe.style.id??'',160,'style identifier'),name:inputText(recipe.style.name??'',160,'style name'),text:inputText(recipe.style.text,12000,'base style')};
    const overrides=recipe.overrides.map(item=>{if(!object(item)||!['colors','composition','lighting','mood','action','camera','environment'].includes(item.category))throw fail(400,'Invalid material category.');return{category:item.category,id:inputText(item.id??'',160,'material identifier'),name:inputText(item.name??'',160,'material name'),text:inputText(item.text,5000,'material')};});
    if(new Set(overrides.map(v=>v.category)).size!==overrides.length)throw fail(400,'Choose one material per category.');
    const reference=recipe.reference==null?null:Object.fromEntries(REFERENCE_FIELDS.filter(k=>recipe.reference[k]!=null).map(k=>[k,inputText(recipe.reference[k],k==='subject'?REFERENCE_SUBJECT_LIMIT:2400,'reference ingredient')]));
    const subject=inputText(recipe.subject??'',16000,'subject');
    const subjectReplacement=inputText(recipe.subjectReplacement??'',2000,'subject replacement').trim();
    const suppliedBasePrompt=recipe.basePrompt==null?undefined:inputText(recipe.basePrompt,REFERENCE_PROMPT_LIMIT,'complete source prompt');
    const basePrompt=subjectReplacement&&!suppliedBasePrompt?.trim()?input.positive:suppliedBasePrompt;
    // Empty or disabled material envelopes are ordinary cleanup requests.
    // A copied subject alone does not authorize scene changes.
    const activeStyle=style?.text.trim()?style:null, activeOverrides=overrides.filter(item=>item.text.trim());
    const activeReference=reference?Object.fromEntries(Object.entries(reference).filter(([,value])=>value.trim())):null;
    if(subjectReplacement||activeStyle||activeOverrides.length||Object.keys(activeReference||{}).length)input.composition={subject,...(basePrompt!==undefined?{basePrompt}:{}),...(subjectReplacement?{subjectReplacement}:{}),style:activeStyle,reference:activeReference,overrides:activeOverrides};
  }
  if(operation==='remix'&&!input.composition?.subjectReplacement&&!input.composition?.style&&!input.composition?.overrides.length)throw fail(400,'Select at least one subject replacement, style, or material to remix the source prompt. Use cleanup when none are selected.');
  if (input.promptOnly && kind === 'refine') {
    input.requiredPhrases = [...new Set([...requiredPhrases, ...protectedPromptPhrases(input.positive)])];
    if (input.requiredPhrases.length > 64 || input.requiredPhrases.some(phrase => phrase.length > 1000)) throw fail(413, 'This prompt contains too many protected technical phrases. Shorten it before using AI tools.');
  }
  if (input.selectedCandidateId && !input.previousRunId) throw fail(400, 'A candidate reference needs its previous run identifier.');
  if (JSON.stringify(input).length > 40000) throw fail(413, 'This AI input is too large. Shorten the source prompts or exact phrases.');
  return input;
}
function summary(run) {
  return {
    id: run.id, kind: run.kind, status: run.status, phase: run.phase,
    promptOnly: run.input.promptOnly === true, ...(run.input.operation ? { operation: run.input.operation } : {}),
    completedStages: run.completedStages, totalStages: run.totalStages,
    currentCandidateId: run.currentCandidateId,
    createdAt: run.createdAt, updatedAt: run.updatedAt, finishedAt: run.finishedAt,
    title: run.input.topic.slice(0, 100) || (run.kind === 'refine' ? 'Refine prompt' : 'Prompt candidates'),
    candidateCount: run.candidates.filter(candidate => candidate.positive).length,
    error: run.error,
  };
}

export async function createPromptAiService({ dataDir, runtime: injectedRuntime, runtimeOptions = {}, onActivity = () => {} } = {}) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  if (!path.isAbsolute(dataDir || '')) throw fail(400, 'The AI data directory must be absolute.');
  await mkdir(dataDir, { recursive: true });
  const runtime = injectedRuntime || await (await import('./local-ai-runtime.mjs')).createLocalAiRuntime({ ...runtimeOptions, dataDir });
  const db = new DatabaseSync(path.join(dataDir, 'prompt-ai.sqlite3'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS prompt_ai_runs (id TEXT PRIMARY KEY, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, payload TEXT NOT NULL); CREATE INDEX IF NOT EXISTS prompt_ai_runs_created ON prompt_ai_runs(created_at DESC); CREATE INDEX IF NOT EXISTS prompt_ai_runs_status ON prompt_ai_runs(status);');
  let closed = false, draining = null, active = null, closing = null;
  const now = () => new Date().toISOString();
  function assertOpen() {
    if (closed) throw fail(503, 'Local AI is stopping.');
  }
  function requestSnapshot(value) {
    if (!object(value)) throw fail(400, 'Enter a prompt request.');
    try { return clone(value); }
    catch { throw fail(400, 'The prompt request must contain serializable data.'); }
  }
  function runId(value) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(value)) throw fail(404, 'This AI request could not be found.');
    return value;
  }
  const read = id => {
    const row = db.prepare('SELECT payload FROM prompt_ai_runs WHERE id=?').get(id);
    if (!row) throw fail(404, 'This AI request could not be found.');
    return JSON.parse(row.payload);
  };
  const list = () => db.prepare('SELECT payload FROM prompt_ai_runs ORDER BY created_at DESC, rowid DESC LIMIT 60').all().map(row => JSON.parse(row.payload));
  function save(run) {
    run.updatedAt = now();
    const payload = JSON.stringify(run);
    if (payload.length > 512 * 1024) throw fail(413, 'This AI result is too large to retain.');
    db.prepare('INSERT INTO prompt_ai_runs(id,status,created_at,updated_at,payload) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,payload=excluded.payload').run(run.id, run.status, run.createdAt, run.updatedAt, payload);
    onActivity({kind:'prompt-ai',data:summary(run)});
    db.prepare("DELETE FROM prompt_ai_runs WHERE id IN (SELECT id FROM prompt_ai_runs WHERE status NOT IN ('queued','running') ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 40)").run();
  }
  function event(run, phase, candidate, message = '') {
    run.phase = phase; run.currentCandidateId = candidate?.id || '';
    run.events.push({ at: now(), phase, candidateId: candidate?.id || '', message: message.slice(0, 1200) });
    run.events = run.events.slice(-48); save(run);
  }
  for (const row of db.prepare("SELECT payload FROM prompt_ai_runs WHERE status IN ('queued','running')").all()) {
    const run = JSON.parse(row.payload);
    run.status = 'interrupted'; run.phase = 'interrupted'; run.finishedAt = now();
    run.error = 'AWIW stopped before this request finished. Available candidates were kept.';
    for (const candidate of run.candidates) if (['planning', 'drafting', 'refining', 'reviewing', 'repairing'].includes(candidate.status)) candidate.status = candidate.positive ? 'needs_attention' : 'pending';
    save(run);
  }
  function assertRunning(signal) {
    if (signal.aborted || closed) throw Object.assign(new Error('AI generation canceled.'), { name: 'AbortError' });
  }
  async function generate(run, candidate, phase, schema, messages, modelId, signal) {
    assertRunning(signal); candidate.status = phase; event(run, phase, candidate);
    const sourceLength=Math.max(run.input.positive.length,run.input.composition?.basePrompt?.length||0);
    const started = Date.now(), maxTokens = phase === 'reviewing' ? 1100 : run.input.kind==='refine'?Math.min(4096,Math.max(1600,Math.ceil(sourceLength/3)+400)):1600;
    try {
      const input=run.input;
      if ((phase==='drafting' || (phase==='refining' && input.operation==='enhance')) &&
          !input.composition?.overrides?.some(row=>row.category==='composition')) {
        messages=await referenceFor(messages,{task:'picture',text:[input.topic,input.feedback,input.positive,...input.requiredPhrases].join(' ')},signal);
      }
      const output = await runtime.generate({ modelId, messages, schema, maxTokens, signal });
      assertRunning(signal); return output;
    } finally {
      candidate.timings ||= {};
      candidate.timings[phase] = { modelId, elapsedMs: Date.now() - started, maxTokens };
      save(run);
    }
  }
  function finishStage(run) { run.completedStages++; save(run); }
  async function execute(run, signal) {
    const outputSchema = run.input.promptOnly ? promptOnlyCandidateSchema : candidateSchema;
    run.status = 'running'; event(run, run.kind === 'refine' ? 'refining' : 'drafting');
    for (let index = 0; index < run.candidates.length; index++) {
      const candidate = run.candidates[index];
      try {
        let writerInput=run.input;
        if(run.input.operation==='remix'&&run.input.composition?.basePrompt){
          try{
            candidate.sourceEdits=normalizeSourceEdits(await generate(run,candidate,'planning',sourceEditSchema(run.input),sourceEditMessages(run.input),candidate.modelId,signal),run.input);
            // The writer receives only the edited copy. Obsolete traits remain in
            // the immutable input and review evidence, never as competing defaults.
            writerInput={...run.input,operation:'cleanup',positive:candidate.sourceEdits.prompt};delete writerInput.composition;
          }finally{finishStage(run);}
        }
        const earlierCandidates = run.candidates.slice(0, index).filter(candidate => candidate.positive).map(candidate => ({ positive: candidate.positive, negative: candidate.negative }));
        const output = normalizeCandidate(await generate(run, candidate, run.kind === 'refine' ? 'refining' : 'drafting', outputSchema, candidateMessages(writerInput, index, earlierCandidates), candidate.modelId, signal), run.input);
        Object.assign(candidate, output, { original: clone(output), status: 'draft' });
        candidate.validation = validateCandidate(candidate, run.input);
      } catch (error) {
        assertRunning(signal); candidate.status = 'failed'; candidate.error = errorMessage(error);
        event(run, 'drafting', candidate, candidate.error);
      }
      finishStage(run);
    }
    for (const candidate of run.candidates) {
      assertRunning(signal);
      if (candidate.positive) {
        const reviewerId = run.input.modelIds.find(id => id !== candidate.modelId);
        try {
          const output = await generate(run, candidate, 'reviewing', run.input.composition?materialReviewSchema(run.input):reviewSchema, reviewMessages(run.input, candidate), reviewerId, signal);
          candidate.review = { ...(run.input.composition?normalizeMaterialReview(output,candidate,run.input):normalizeReview(output, candidate, run.input)), modelId: reviewerId };
          candidate.status = 'draft';
        } catch (error) {
          assertRunning(signal); candidate.review = { status: 'failed', modelId: reviewerId, summary: '', issues: [], error: errorMessage(error) };
          candidate.status = 'needs_attention';
          event(run, 'reviewing', candidate, candidate.review.error);
        }
      }
      finishStage(run);
    }
    for (const candidate of run.candidates) {
      assertRunning(signal);
      if (candidate.positive) {
        // Peer reviews are advisory. Even evidence-backed model criticism can
        // misunderstand the user's intent and must never rewrite a valid draft.
        const shouldRepair = !candidate.validation.valid;
        if (shouldRepair) {
          candidate.repairAttempted = true;
          try {
            const repairInput=candidate.sourceEdits?{...run.input,operation:'cleanup',positive:candidate.sourceEdits.prompt,composition:undefined}:run.input;
            const proposal = normalizeCandidate(await generate(run, candidate, 'repairing', outputSchema, repairMessages(repairInput, candidate), candidate.modelId, signal), run.input);
            const repaired = { positive: candidate.positive, negative: candidate.negative, summary: candidate.summary };
            const repairedFields = [...new Set(candidate.validation.issues.map(issue => issue.field))];
            for (const field of repairedFields) if (['positive', 'negative'].includes(field)) repaired[field] = proposal[field];
            const validation = validateCandidate(repaired, run.input);
            candidate.repair = { ...clone(repaired), proposal, repairedFields, validation, accepted: validation.valid };
            // A correction with broken syntax or missing literal requirements
            // cannot silently replace a usable original candidate.
            if (validation.valid) {
              if(candidate.sourceEdits&&repaired.positive!==candidate.positive&&candidate.review?.status==='complete')candidate.review={...candidate.review,status:'stale',error:'The result changed during validation repair. Review the selected materials again before applying.'};
              Object.assign(candidate, repaired, { validation });
            }
            else candidate.repair.error = 'The correction did not satisfy the language, required phrases, or tag syntax. The original candidate was kept.';
          } catch (error) {
            assertRunning(signal); candidate.repair = { accepted: false, error: errorMessage(error) };
            event(run, 'repairing', candidate, candidate.repair.error);
          }
        }
        candidate.status = candidate.validation.valid && candidate.review?.status === 'complete' && !candidate.review.sourceConflicts?.length && !candidate.review.coverage?.some(check=>!check.verified) && (!candidate.repairAttempted || candidate.repair?.accepted) ? 'ready' : 'needs_attention';
      }
      finishStage(run);
    }
    const usable = run.candidates.filter(candidate => candidate.positive);
    run.status = !usable.length ? 'failed' : run.candidates.every(candidate => candidate.status === 'ready') ? 'complete' : 'partial';
    run.error = run.status === 'failed' ? 'No prompt candidate could be created. See the candidate errors.' : run.status === 'partial' ? 'Some candidates or review steps need attention. Available results were kept.' : '';
    run.finishedAt = now(); event(run, run.status);
  }
  const references=queuedReferences();
  async function drain() {
    while (!closed) {
      const row = db.prepare("SELECT payload FROM prompt_ai_runs WHERE status='queued' ORDER BY created_at,rowid LIMIT 1").get();
      if (!row) break;
      const run = JSON.parse(row.payload), controller = new AbortController();
      active = { run, controller };
      try { await references.run(run.id,()=>execute(run, controller.signal)); }
      catch (error) {
        const stopped = controller.signal.aborted || closed;
        run.status = stopped ? closed ? 'interrupted' : 'canceled' : 'failed';
        run.error = stopped ? closed ? 'AWIW stopped before this request finished. Available candidates were kept.' : '' : errorMessage(error);
        run.finishedAt = now();
        for (const candidate of run.candidates) if (['planning', 'drafting', 'refining', 'reviewing', 'repairing'].includes(candidate.status)) candidate.status = candidate.positive ? 'needs_attention' : 'pending';
        event(run, run.status);
      } finally { active = null; }
    }
  }
  function kick() {
    if (closed || draining) return;
    draining = drain().finally(() => {
      draining = null;
      if (!closed && db.prepare("SELECT 1 FROM prompt_ai_runs WHERE status='queued' LIMIT 1").get()) kick();
    });
  }
  async function startRun(body) {
    assertOpen();
    body = requestSnapshot(body);
    const runtimeStatus = await runtime.status();
    // Direct callers can close the service while the runtime is being read.
    // Never touch the database after shutdown or retain their mutable input.
    assertOpen();
    const input = normalizePromptAiInput(body, runtimeStatus.selectedModelIds || runtimeStatus.defaultModelIds);
    const available = new Map((runtimeStatus.models || []).map(model => [model.id, model]));
    if (input.modelIds.some(id => !available.has(id))) throw fail(400, 'Choose AI models from the prepared catalog.');
    if (new Set(input.modelIds.map(id => String(available.get(id).family || id).trim().toLowerCase())).size !== 2) throw fail(400, 'Choose two models from different model families.');
    const selected = runtimeStatus.selectedModelIds || runtimeStatus.defaultModelIds;
    if (input.modelIds.some((id, index) => id !== selected[index])) throw fail(409, 'Save this model pair in AI settings before creating candidates.');
    if (runtimeStatus.ready === false) throw fail(409, 'Prepare local AI before creating prompt candidates.');
    if (runtimeStatus.models?.some(model => input.modelIds.includes(model.id) && model.installed === false)) throw fail(409, 'Prepare both selected AI models before creating prompt candidates.');
    if (db.prepare("SELECT count(*) AS count FROM prompt_ai_runs WHERE status IN ('queued','running')").get().count >= 4) throw fail(409, 'Four AI requests are already active or queued. Wait for one to finish.');
    if (input.previousRunId) {
      const previous = read(input.previousRunId);
      if (input.selectedCandidateId && !previous.candidates.some(candidate => candidate.id === input.selectedCandidateId && candidate.positive)) throw fail(400, 'The selected candidate does not belong to this previous request.');
      input.previousCandidates = previous.candidates
        .filter(candidate => candidate.positive && (!input.selectedCandidateId || candidate.id === input.selectedCandidateId))
        .map(candidate => ({ id: candidate.id, positive: candidate.positive, negative: candidate.negative, summary: candidate.summary }));
      if (Buffer.byteLength(JSON.stringify(input)) > 44000) throw fail(413, 'The previous candidates and current input are too large for this AI request. Start a new request with the relevant text.');
    }
    const createdAt = now(), count = input.kind === 'refine' ? 1 : 3;
    const run = {
      id: 'prompt_ai_' + randomUUID(), kind: input.kind, status: 'queued', phase: 'queued',
      completedStages: 0, totalStages: count * 3+(input.operation==='remix'&&input.composition?.basePrompt?count:0), currentCandidateId: '',
      createdAt, updatedAt: createdAt, finishedAt: '', error: '', cancelRequested: false, input,
      candidates: Array.from({ length: count }, (_, index) => ({
        id: 'candidate_' + randomUUID(), label: count === 1 ? 'Refined prompt' : `Candidate ${index + 1}`,
        modelId: input.modelIds[index === 2 ? 1 : 0], status: 'pending',
        positive: '', negative: '', summary: '', original: null, review: null,
        validation: { valid: false, issues: [] }, repairAttempted: false, repair: null, error: '',
      })), events: [],
    };
    save(run); references.capture(run.id); kick(); return clone(run);
  }
  async function cancelRun(id) {
    assertOpen(); id = runId(id);
    const run = read(id);
    if (!ACTIVE.has(run.status)) return run;
    if (active?.run.id === id) {
      active.run.cancelRequested = true; save(active.run); active.controller.abort();
      // Return immediately; generate owns abort cleanup and persists the final
      // stopped state. Browsers can continue polling without holding this POST.
      return { ...read(id), cancelRequested: true };
    }
    references.forget(id);
    run.status = 'canceled'; run.phase = 'canceled'; run.finishedAt = now(); save(run); return run;
  }
  async function status() {
    assertOpen();
    const runs = list(), runtimeStatus = await runtime.status();
    assertOpen();
    return clone({ runtime: runtimeStatus, preferences: { modelIds: runtimeStatus.selectedModelIds || runtimeStatus.defaultModelIds }, activeRun: runs.find(run => run.status === 'running') || runs.find(run => run.status === 'queued') || null, runs: runs.map(summary) });
  }
  async function setPreferences(body) {
    assertOpen();
    if (db.prepare("SELECT 1 FROM prompt_ai_runs WHERE status IN ('queued','running') LIMIT 1").get()) throw fail(409, 'Wait for current prompt requests before changing AI models.');
    if (typeof runtime.setPreferences !== 'function') throw fail(503, 'This local AI runtime does not support model selection.');
    const input = requestSnapshot(body);
    const runtimeStatus = await runtime.setPreferences({ modelIds: input.modelIds });
    assertOpen();
    return clone({ preferences: { modelIds: runtimeStatus.selectedModelIds || runtimeStatus.defaultModelIds }, runtime: runtimeStatus });
  }
  async function prepareRuntime(body = {}) {
    assertOpen();
    if (db.prepare("SELECT 1 FROM prompt_ai_runs WHERE status IN ('queued','running') LIMIT 1").get()) throw fail(409, 'Wait for current prompt requests before preparing AI files.');
    const input = requestSnapshot(body);
    if (input.modelIds !== undefined && (!Array.isArray(input.modelIds) || input.modelIds.length > 8 || input.modelIds.some(id => typeof id !== 'string' || id.length > 120))) throw fail(400, 'Choose valid AI model identifiers.');
    const runtimeStatus = await runtime.prepare({ modelIds: input.modelIds });
    assertOpen();
    return clone(runtimeStatus);
  }
  async function cancelRuntimePreparation() {
    assertOpen();
    await runtime.cancelPreparation();
    assertOpen();
    const runtimeStatus = await runtime.status();
    assertOpen();
    return clone(runtimeStatus);
  }
  function listRuns() { assertOpen(); return list().map(summary); }
  function readRun(id) { assertOpen(); return read(runId(id)); }
  return {
    runtime,
    status, setPreferences, prepareRuntime, cancelRuntimePreparation,
    startRun, listRuns, readRun, cancelRun,
    async handle({ method, path: route, body = {}, query }) {
      if (route !== PREFIX && !route.startsWith(PREFIX + '/')) return null;
      assertOpen();
      if (route === PREFIX + '/status' && method === 'GET') return { data: await status() };
      if (route === PREFIX + '/preferences' && method === 'POST') return { data: await setPreferences(body) };
      if (route === PREFIX + '/runtime/prepare' && method === 'POST') return { status: 202, data: { runtime: await prepareRuntime(body) } };
      if (route === PREFIX + '/runtime/cancel' && method === 'POST') return { data: { runtime: await cancelRuntimePreparation() } };
      if (route === PREFIX + '/runs' && method === 'GET') return { data: { items: listRuns() } };
      if (route === PREFIX + '/runs' && method === 'POST') return { status: 202, data: await startRun(body) };
      const match = route.match(/^\/api\/prompts\/ai\/runs\/([a-zA-Z0-9_-]{1,120})(\/cancel)?$/);
      if (match && !match[2] && method === 'GET') { const run = readRun(match[1]); return { data: (query instanceof URLSearchParams ? query.get('view') : query?.view) === 'mcp-chunk' ? authoringDocumentChunk(run, query) : run }; }
      if (match?.[2] && method === 'POST') return { data: await cancelRun(match[1]) };
      throw fail(404, 'Prompt AI endpoint not found.');
    },
    activityJobs() { return list().map(summary); },
    jobs() { return list().map(run => ({ ...summary(run), name: summary(run).title, kind: 'prompt-ai', total: run.totalStages, completed: run.completedStages, canCancel: ACTIVE.has(run.status) })); },
    close() {
      if (closing) return closing;
      closed = true; active?.controller.abort();
      closing = (async () => {
        await runtime.close(); await draining;
        for (const run of list()) if (ACTIVE.has(run.status)) {
          run.status = 'interrupted'; run.phase = 'interrupted'; run.finishedAt = now(); run.error = 'AWIW stopped before this request finished.'; save(run);
        }
        db.close();
      })();
      return closing;
    },
  };
}
