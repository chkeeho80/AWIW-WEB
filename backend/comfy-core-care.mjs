// ComfyUI itself taken to its new version, or back to the one before, from one press in the Launcher: it waits until
// nothing is being made, looks at the change while ComfyUI still runs, stops it, lets the management job keep the present
// version and change it, starts ComfyUI again and reads which packs came up. The carrying (stop, job, start) is
// comfy-node-care.mjs's, so a change of the nodes and one of ComfyUI never run at once.
import { join } from 'node:path';
import { readdir } from 'node:fs/promises';
import { fail } from './app-error.mjs';
import { packKey } from './comfy-node-board.mjs';

const KINDS = { update: 'core-update', back: 'core-restore' };
/** The step a stage of the management job belongs to. */
const STEP = [[/^(?:backing-up|checking-dependencies-before)/, 'keep'], [/^(?:updating|checking-dependencies-after)/, 'parts'], [/^restoring-version/, 'swap'], [/^restoring$/, 'restore']];
const linesOf = text => String(text || '').split(/[\r\n]+/).map(line => line.trim()).filter(Boolean);
const median = values => values.length ? values.sort((a, b) => a - b)[Math.floor(values.length / 2)] : 0;

export function createComfyCoreCare({ care, management, board, runtime, stopReadiness, wait = ms => new Promise(done => setTimeout(done, ms)) }) {
  const core = id => { const state = care.live(id); return state?.action === 'core' ? state : null; };
  const seconds = state => Math.round((Date.now() - Date.parse(state.startedAt)) / 100) / 10;
  function enter(state, step) {
    if (state.step === step) return;
    // `lines`: how long each line is that the management wrote during this step (the marks on its row).
    state.steps.push({ key: step, at: seconds(state), lines: [] }); state.step = step;
  }
  const brokenOf = view => view.packs.filter(pack => pack.state === 'broken');

  /** `version`: the version the caller expects to go to (an outside AI names it); another one is refused. */
  async function act(env, { way, version = null }) {
    const kind = KINDS[way]; if (!kind || !env.root) throw fail(400, 'Choose whether ComfyUI goes to its new version or back.');
    const [release, history] = await Promise.all([management.getRelease(env.id).catch(() => null), management.getCoreHistory(env.id)]);
    if (way === 'back' && !history.previous) throw fail(409, 'No earlier ComfyUI version is kept here.');
    const to = way === 'back' ? history.previous.version : release?.latest || null;
    if (version && version !== to) throw fail(409, `That is not the version ComfyUI would go to now (${to || 'unknown'}). Read it again.`);
    const activity = runtime.activity(env.id);
    // Only work being made is waited for; everything else says at once why it cannot start.
    if (activity.owned) { const ready = await stopReadiness(env); if (!ready.canStopForUpdate && ready.blocker?.code !== 'generation_busy') throw fail(409, ready.blocker?.message || 'ComfyUI cannot be stopped now.'); }
    return care.begin(env, { action: 'core', way, from: release?.installed || null, to, steps: [], line: '', cancelable: true, canceled: false, outputJobId: null, lacking: [], outcome: null }, async state => {
      const changes = { kind }, halted = () => { if (state.canceled) throw Object.assign(fail(409, 'Canceled.'), { canceled: true }); };
      const before = new Set(brokenOf(await board.read(env).catch(() => ({ packs: [] }))).map(pack => pack.key));
      const run = board.lastRun(env.id), wasOn = runtime.activity(env.id).owned;
      // Without an earlier start nobody knows which packs came up before the change.
      state.compared = Boolean(run);
      try {
        try {
          for (; runtime.activity(env.id).owned; await wait(2000)) {
            halted();
            const ready = await stopReadiness(env); if (ready.canStopForUpdate) break;
            if (ready.blocker?.code !== 'generation_busy') throw fail(409, ready.blocker?.message || 'ComfyUI cannot be stopped now.');
            state.step = 'waiting';
          }
          // The seconds shown are those of the change, not of the wait.
          state.startedAt = new Date().toISOString();
          if (way === 'update') { enter(state, 'fetch'); const plan = await management.reviewAction(env.id, changes); state.from = plan.targets[0].installedVersion || state.from; state.to = plan.targets[0].latestVersion || state.to; halted(); }
          if (runtime.activity(env.id).owned) { enter(state, 'stop'); await care.stopOwned(env); state.stopped = true; halted(); }
          enter(state, way === 'back' ? 'swap' : 'keep');
          let written = 0;
          await care.carry(env, state, changes, job => {
            const lines = linesOf(job.output); state.outputJobId = job.id; state.line = (lines.at(-1) || '').slice(0, 300); state.cancelable = Boolean(job.canCancel && !job.cancelRequested);
            const step = STEP.find(([pattern]) => pattern.test(job.stage || ''))?.[1]; if (step) enter(state, step);
            const { lines: marks } = state.steps.at(-1); marks.push(...lines.slice(written).map(line => Math.min(line.length, 200))); marks.splice(0, marks.length - 300); written = lines.length;
            if (state.canceled && state.cancelable) { state.cancelable = false; void management.cancelJob(env.id, { jobId: job.id }).catch(() => {}); }
          });
          state.outcome = 'done';
          // Older copies cannot be gone back to any more; the version just left stays.
          await sweep(env);
        } catch (error) {
          state.outcome = state.canceled ? 'canceled' : 'failed'; state.failedAt = state.steps.findLast(step => step.key !== 'restore')?.key || 'fetch';
          if (!state.canceled) state.reason = error.message;
          if (state.outputJobId) await sweep(env);
        }
        state.cancelable = false; state.line = '';
        // A changed ComfyUI is started to see whether the packs come up; one that stands as it was only if it was on.
        if (state.outcome === 'done' || state.stopped && wasOn) {
          enter(state, 'start'); state.started = await care.startAs(env, run).catch(error => { state.startError = error.message; return false; });
          enter(state, 'packs');
          const view = await board.read(env).catch(() => ({ packs: [] })), broken = brokenOf(view).filter(pack => !before.has(pack.key));
          state.lacking = broken.map(pack => ({ key: pack.key, name: pack.name, flows: [...new Set(pack.nodes.flatMap(node => node.flows))] }));
          state.packs = view.packs.filter(pack => pack.state !== 'off').map(pack => pack.key);
        }
      } finally { state.took = seconds(state); }
    });
  }
  async function sweep(env) {
    const { backups } = await management.getRecoveryBackups(env.id).catch(() => ({ backups: [] })), ids = backups.filter(copy => copy.removable).map(copy => copy.id).slice(0, 64);
    if (ids.length) await management.pruneRecoveryBackups(env.id, { ids }).catch(() => {});
  }
  /** What the Launcher shows of ComfyUI's own version. */
  async function read(env, { fresh = false } = {}) {
    if (!env.root) return { installed: null, latest: null, available: false, url: null, unread: '', previous: null, past: [], typicalSeconds: null, copies: [], packs: [], care: null };
    let unread = '';
    const [release, history, { backups }, names] = await Promise.all([
      management.getRelease(env.id, { fresh }).catch(async error => { unread = error.message; return { installed: error.installed ?? null, latest: null, available: false, url: null }; }),
      management.getCoreHistory(env.id), management.getRecoveryBackups(env.id).catch(() => ({ backups: [] })),
      readdir(join(env.root, 'custom_nodes'), { withFileTypes: true }).catch(() => [])]);
    const { previous } = history, starts = runtime.activityRuns().filter(run => run.environmentId === env.id && run.readyAt).slice(-5).map(run => Date.parse(run.readyAt) - Date.parse(run.startedAt));
    return { ...release, unread, halfway: history.halfway, past: history.past, typicalSeconds: history.typicalMs ? Math.round((history.typicalMs + median(starts)) / 1000) : null,
      previous: previous && { version: previous.version, since: previous.since, bytes: backups.find(copy => copy.id === previous.backupId)?.bytes ?? null },
      // Copies made by changes of the nodes: nothing goes back to them once the change is done.
      copies: backups.filter(copy => copy.removable).map(copy => ({ id: copy.id, bytes: copy.bytes })),
      packs: names.filter(entry => !/^(?:\.|__)|\.disabled$/.test(entry.name) && (entry.isDirectory() || /\.py$/i.test(entry.name))).map(entry => packKey(entry.name)).sort((a, b) => a.localeCompare(b)), care: care.state(env.id) };
  }
  /** Work is being made on this ComfyUI: a change would wait for it. */
  async function making(env) {
    if (care.busy(env.id) || !runtime.activity(env.id).owned) return false;
    return (await stopReadiness(env).catch(() => null))?.blocker?.code === 'generation_busy';
  }
  return { act, read, making,
    cancel(id) { const state = core(id); if (!state || state.finishedAt || !state.cancelable) throw fail(409, 'This change cannot be stopped now.'); state.canceled = true; return care.state(id); },
    async output(env) { const job = (await management.getJobs(env.id)).jobs.find(row => row.id === care.state(env.id)?.outputJobId); return { output: job?.output || '' }; },
    clear: env => sweep(env),
  };
}

export function createComfyCoreHttpHandler({ getEnvironment, core, care }) {
  return async function handle({ method, path, body = {} }) {
    const match = /^\/api\/comfy\/environments\/([^/]+)\/core(?:\/(care|output|check|change|cancel|close|clear))?$/.exec(path); if (!match) return null;
    const env = getEnvironment(decodeURIComponent(match[1])), action = match[2] || 'read', reads = ['read', 'care', 'output'].includes(action);
    if (method !== (reads ? 'GET' : 'POST')) throw fail(405, reads ? 'Use GET to read the version of ComfyUI.' : 'Use POST to change the version of ComfyUI.');
    if (action === 'care') return { data: { care: care.state(env.id), making: await core.making(env) } };
    if (action === 'output') return { data: await core.output(env) };
    if (action === 'change') return { status: 202, data: { care: await core.act(env, { way: body.way, version: body.version }) } };
    if (action === 'cancel') return { status: 202, data: { care: core.cancel(env.id) } };
    if (action === 'close') return { data: { care: care.close(env.id) } };
    if (action === 'clear') await core.clear(env);
    return { data: await core.read(env, { fresh: action === 'check' }) };
  };
}
