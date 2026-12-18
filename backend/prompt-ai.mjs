import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fail } from './app-error.mjs';

// Prompt writing runs are no longer started (the Prompt composer was removed); the service owns the
// managed local AI runtime and keeps the retained run history visible in tasks and activity.
const PREFIX = '/api/prompts/ai';
const ACTIVE = new Set(['queued', 'running']);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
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
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  if (!path.isAbsolute(dataDir || '')) throw fail(400, 'The AI data directory must be absolute.');
  await mkdir(dataDir, { recursive: true });
  const runtime = injectedRuntime || await (await import('./local-ai-runtime.mjs')).createLocalAiRuntime({ ...runtimeOptions, dataDir });
  const db = new DatabaseSync(path.join(dataDir, 'prompt-ai.sqlite3'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS prompt_ai_runs (id TEXT PRIMARY KEY, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, payload TEXT NOT NULL); CREATE INDEX IF NOT EXISTS prompt_ai_runs_created ON prompt_ai_runs(created_at DESC); CREATE INDEX IF NOT EXISTS prompt_ai_runs_status ON prompt_ai_runs(status);');
  let closed = false, closing = null;
  const now = () => new Date().toISOString();
  function assertOpen() {
    if (closed) throw fail(503, 'Local AI is stopping.');
  }
  function requestSnapshot(value) {
    if (!object(value)) throw fail(400, 'Enter a prompt request.');
    try { return clone(value); }
    catch { throw fail(400, 'The prompt request must contain serializable data.'); }
  }
  const list = () => db.prepare('SELECT payload FROM prompt_ai_runs ORDER BY created_at DESC, rowid DESC LIMIT 60').all().map(row => JSON.parse(row.payload));
  function save(run) {
    run.updatedAt = now();
    const payload = JSON.stringify(run);
    if (payload.length > 512 * 1024) throw fail(413, 'This AI result is too large to retain.');
    db.prepare('INSERT INTO prompt_ai_runs(id,status,created_at,updated_at,payload) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,payload=excluded.payload').run(run.id, run.status, run.createdAt, run.updatedAt, payload);
    onActivity({kind:'prompt-ai',data:summary(run)});
    db.prepare("DELETE FROM prompt_ai_runs WHERE id IN (SELECT id FROM prompt_ai_runs WHERE status NOT IN ('queued','running') ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 40)").run();
  }
  for (const row of db.prepare("SELECT payload FROM prompt_ai_runs WHERE status IN ('queued','running')").all()) {
    const run = JSON.parse(row.payload);
    run.status = 'interrupted'; run.phase = 'interrupted'; run.finishedAt = now();
    run.error = 'AWIW stopped before this request finished. Available candidates were kept.';
    for (const candidate of run.candidates) if (['planning', 'drafting', 'refining', 'reviewing', 'repairing'].includes(candidate.status)) candidate.status = candidate.positive ? 'needs_attention' : 'pending';
    save(run);
  }
  async function status() {
    assertOpen();
    const runs = list(), runtimeStatus = await runtime.status();
    assertOpen();
    return clone({ runtime: runtimeStatus, preferences: { modelIds: runtimeStatus.selectedModelIds || runtimeStatus.defaultModelIds }, activeRun: runs.find(run => run.status === 'running') || runs.find(run => run.status === 'queued') || null, runs: runs.map(summary) });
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
    activityJobs() { return list().map(summary); },
    jobs() { return list().map(run => ({ ...summary(run), name: summary(run).title, kind: 'prompt-ai', total: run.totalStages, completed: run.completedStages, canCancel: ACTIVE.has(run.status) })); },
    close() {
      if (closing) return closing;
      closed = true;
      closing = (async () => {
        await runtime.close();
        db.close();
      })();
      return closing;
    },
  };
}
