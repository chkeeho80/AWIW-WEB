import { createAiRuns } from './ai-runs.mjs';
import path from 'node:path';
import { fail } from './app-error.mjs';
import { isObject as object } from './plain-values.mjs';

// Prompt writing runs are no longer started (the Prompt composer was removed); the service owns the
// managed local AI runtime and keeps the retained run history visible in tasks and activity.
const PREFIX = '/api/prompts/ai';
const clone = value => structuredClone(value);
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
  if (!path.isAbsolute(dataDir || '')) throw fail(400, 'The AI data directory must be absolute.');
  const runtime = injectedRuntime || await (await import('./local-ai-runtime.mjs')).createLocalAiRuntime({ ...runtimeOptions, dataDir });
  const runs = await createAiRuns({ dataDir, file: 'prompt-ai.sqlite3', table: 'prompt_ai_runs', updatedColumn: true, shown: 60, keep: 40, maxBytes: 512 * 1024, kind: 'prompt-ai', summary, onActivity,
    errors: { stopping: () => fail(503, 'Local AI is stopping.'), tooLarge: () => fail(413, 'This AI result is too large to retain.') },
    interrupted: ['AWIW stopped before this request finished. Available candidates were kept.'],
    tidy(run) { for (const candidate of run.candidates) if (['planning', 'drafting', 'refining', 'reviewing', 'repairing'].includes(candidate.status)) candidate.status = candidate.positive ? 'needs_attention' : 'pending'; } });
  const { assertOpen } = runs;
  let closing = null;
  function requestSnapshot(value) {
    if (!object(value)) throw fail(400, 'Enter a prompt request.');
    try { return clone(value); }
    catch { throw fail(400, 'The prompt request must contain serializable data.'); }
  }
  async function status() {
    assertOpen();
    const kept = runs.overview(), runtimeStatus = await runtime.status();
    assertOpen();
    return clone({ runtime: runtimeStatus, preferences: { modelIds: runtimeStatus.selectedModelIds || runtimeStatus.defaultModelIds }, ...kept });
  }
  async function setPreferences(body) {
    assertOpen();
    if (typeof runtime.setPreferences !== 'function') throw fail(503, 'This local AI runtime does not support model selection.');
    const input = requestSnapshot(body);
    const runtimeStatus = await runtime.setPreferences({ modelIds: input.modelIds });
    assertOpen();
    return clone({ preferences: { modelIds: runtimeStatus.selectedModelIds || runtimeStatus.defaultModelIds }, runtime: runtimeStatus });
  }
  async function prepareRuntime(body = {}) {
    assertOpen();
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
  return {
    runtime,
    status, setPreferences, prepareRuntime, cancelRuntimePreparation,
    async handle({ method, path: route, body = {} }) {
      if (route !== PREFIX && !route.startsWith(PREFIX + '/')) return null;
      assertOpen();
      if (route === PREFIX + '/status' && method === 'GET') return { data: await status() };
      if (route === PREFIX + '/preferences' && method === 'POST') return { data: await setPreferences(body) };
      if (route === PREFIX + '/runtime/prepare' && method === 'POST') return { status: 202, data: { runtime: await prepareRuntime(body) } };
      if (route === PREFIX + '/runtime/cancel' && method === 'POST') return { data: { runtime: await cancelRuntimePreparation() } };
      throw fail(404, 'Prompt AI endpoint not found.');
    },
    activityJobs: runs.summaries,
    close() {
      return closing ??= Promise.all([runs.close(), runtime.close()]).then(() => {});
    },
  };
}
