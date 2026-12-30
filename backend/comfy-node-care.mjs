// One press on the Custom nodes screen, carried through to the end: ComfyUI is stopped when nothing is being made, each
// reviewed change runs as its own management job (copies, checks and going back are theirs), ComfyUI is started again as
// it was, and what came up is read. Also the search for the pack that breaks something: ComfyUI is started with half of
// the packs, again and again, without moving a single folder (--whitelist-custom-nodes).
import { randomUUID } from 'node:crypto';
import { fail } from './app-error.mjs';

const ACTIONS = new Set(['update', 'version', 'parts', 'install', 'git', 'folder', 'off', 'on', 'remove', 'restore']);
const later = ms => new Promise(done => setTimeout(done, ms));
const quote = name => `"${name.replace(/"/g, '')}"`;

export function createComfyNodeCare({ management, board, runtime, stopReadiness, request, log = () => {}, ownPack = null, isLooking = () => false, wait = later, readyWithin = 15 * 60_000 }) {
  const states = new Map(), launching = new Set();
  const publicState = id => structuredClone(states.get(id) || null);
  const busy = id => Boolean(states.get(id) && !states.get(id).finishedAt);

  async function stopOwned(env) {
    const activity = runtime.activity(env.id);
    if (!activity.owned) return false;
    const ready = await stopReadiness(env);
    if (!ready.canStopForUpdate) throw fail(409, ready.blocker?.message || 'ComfyUI cannot be stopped now.');
    await launch(env.id, () => runtime.operations.stopRuntime({ environmentId: env.id, runId: ready.runId, view: 'summary' }));
    return true;
  }
  async function launch(id, work) { launching.add(id); try { return await work(); } finally { launching.delete(id); } }
  /** Starts ComfyUI as `run` was started, or with only the named packs; false when it ended before it was ready. */
  async function startAs(env, run, only = null) {
    const config = structuredClone(run?.config || null);
    if (only) { if (!config) throw fail(409, 'Start ComfyUI once from the Launcher first.'); config.advancedArguments = [config.advancedArguments, '--disable-all-custom-nodes', ...(only.length ? ['--whitelist-custom-nodes', ...only.map(quote)] : [])].filter(Boolean).join(' '); }
    await launch(env.id, () => runtime.operations.startRuntime({ environmentId: env.id, ...(run?.presetId ? { presetId: run.presetId } : {}), ...(config ? { config } : {}) }));
    for (const until = Date.now() + readyWithin; Date.now() < until; await wait(500)) {
      const { state, owned } = runtime.activity(env.id);
      if (state === 'running') return true;
      if (!owned) return false;
    }
    return false;
  }

  /** What each named thing needs, as the management's own reviews. */
  async function plansOf(env, action, items) {
    const { nodes, check } = await management.getInventory(env.id, { includeCompletedOutput: false });
    const pack = item => nodes.find(node => node.id === item.id) || (() => { throw fail(404, 'This package is not installed any more.'); })();
    const script = { runInstallScript: true };
    if (['off', 'on', 'remove'].includes(action)) { const kind = { off: 'node-disable', on: 'node-enable', remove: 'node-remove' }[action];
      return items.map(item => ({ name: pack(item).name, id: item.id, steps: [{ kind, name: item.id }] })); }
    if (action === 'restore') return items.map(item => ({ name: item.name || '', steps: [{ kind: 'node-restore', jobId: item.jobId }] }));
    if (action === 'version') return items.map(item => ({ name: pack(item).name, id: item.id, steps: [{ kind: 'node-version', name: item.id, version: item.version, revision: item.revision, ...script }] }));
    if (action === 'parts') return items.map(item => { const node = pack(item);
      return { name: node.name, id: item.id, steps: [node.git && node.capabilities.canChooseVersion ? { kind: 'node-version', name: item.id, revision: node.head } : node.registryId && !node.git ? { kind: 'node-version', name: item.id, version: node.version } : { kind: 'node-dependencies', name: item.id }] }; });
    const own = action === 'update' && await ownPack?.offered(env);
    if (action === 'update') return items.map(item => { const node = pack(item), row = check?.rows?.find(row => row.id === item.id);
      if (own && node.name === 'Anythingwhatiwant') return { name: node.name, id: item.id, own };
      return { name: node.name, id: item.id, steps: [node.git ? { kind: 'nodes-update', names: [item.id], ...script } : { kind: 'node-version', name: item.id, version: row?.latestVersion, ...script }] }; });
    if (action === 'install') return Promise.all(items.map(async item => {
      const { node, versions } = await management.getRegistryPackage(env.id, { packageId: item.nodeId }), version = item.version || versions.find(row => row.status === 'NodeVersionStatusActive' && !row.deprecated)?.version;
      if (version) return { name: node.name || item.nodeId, steps: [{ kind: 'node-registry-install', nodeId: item.nodeId, version, ...script }] };
      // Listed without a published version: the maker's repository is the package.
      if (!node.repository) throw fail(409, 'This package has no version that can be installed.');
      return { name: node.name || item.nodeId, steps: [{ kind: 'node-git-install', repository: node.repository }], parts: true };
    }));
    return items.map(item => ({ name: item.repository || item.source, steps: [action === 'git' ? { kind: 'node-git-install', repository: item.repository } : { kind: 'node-local-install', source: item.source }], parts: true }));
  }
  /** A look for newer versions, or at AWIW's own nodes, holds the installation for as long as it takes: this comes after it. */
  async function whenFree(env, work) {
    for (;; await wait(400)) {
      if (isLooking(env.id)) continue;
      try { return await work(); } catch (error) { if (error.code !== 'management_busy') throw error; }
    }
  }
  async function carry(env, state, body, follow = () => {}) {
    const { plan, job } = await whenFree(env, async () => { const plan = await management.reviewAction(env.id, body); return { plan, job: await management.applyAction(env.id, { planId: plan.id }) }; });
    state.jobId = job.id;
    for (;;) {
      const now = (await management.getJobs(env.id, { includeCompletedOutput: false })).jobs.find(row => row.id === job.id);
      if (now) { state.stage = now.stage || ''; follow(now); if (!['queued', 'running'].includes(now.status)) { state.jobId = null; state.stage = ''; if (now.status !== 'complete') throw Object.assign(fail(409, now.error || 'The change did not finish.'), { jobId: job.id }); return plan; } }
      await wait(400);
    }
  }
  /** Looks at the changes while ComfyUI still runs: when not one of them can be made, it says why of each, and ComfyUI stays on. */
  async function refusals(env, plans) {
    const refused = [];
    for (const plan of plans) {
      if (plan.own) return null;
      try { await whenFree(env, () => management.tryAction(env.id, plan.steps[0])); return null; }
      catch (error) { refused.push({ name: plan.name, id: plan.id || '', ok: false, error: error.message, jobId: null }); }
    }
    return refused;
  }
  function begin(env, value, work) {
    if (busy(env.id)) throw fail(409, 'Another change of ComfyUI or its nodes is running. Wait for it to finish.');
    const state = { id: randomUUID(), step: 'checking', startedAt: new Date().toISOString(), finishedAt: null, results: [], error: '', ...value };
    states.set(env.id, state);
    void work(state).catch(error => { state.error = error.message; log(env.id, 'error', `Change of ComfyUI: ${error.message}`); }).finally(() => { state.step = 'done'; state.finishedAt = new Date().toISOString(); });
    return publicState(env.id);
  }

  async function act(env, { action, items }) {
    if (!ACTIONS.has(action) || !Array.isArray(items) || !items.length || items.length > 200 || items.some(item => !item || typeof item !== 'object')) throw fail(400, 'Choose what to change on the custom nodes.');
    if (busy(env.id)) throw fail(409, 'Another change of the custom nodes is running. Wait for it to finish.');
    const activity = runtime.activity(env.id), plans = await plansOf(env, action, items);
    if (activity.owned) { const ready = await stopReadiness(env); if (!ready.canStopForUpdate) throw fail(409, ready.blocker?.message || 'ComfyUI cannot be stopped now.'); }
    return begin(env, { action, names: plans.map(plan => plan.name), ids: items.map(item => item.id || item.nodeId || item.jobId || item.repository || item.source || '') }, async state => {
      const refused = runtime.activity(env.id).owned && await refusals(env, plans);
      if (refused) { state.results = refused; return; }
      const run = board.lastRun(env.id), stopped = await stopOwned(env);
      try {
        for (const [at, plan] of plans.entries()) {
          state.at = at; state.step = 'changing'; let came = false;
          try {
            if (plan.own) await ownPack.bring(env);
            let done; for (const step of plan.steps || []) done = await carry(env, state, step);
            if (plan.parts) {
              came = true;
              // What came from Git or a folder says nothing of its parts beforehand: they are put in once it is there.
              const node = (await management.getInventory(env.id, { includeCompletedOutput: false })).nodes.find(node => node.name === done.name);
              if (node && (node.dependencies.includes('install.py') || (await board.lacking(env, node, true))?.length !== 0)) await carry(env, state, node.git && node.capabilities.canChooseVersion ? { kind: 'node-version', name: node.id, revision: node.head, runInstallScript: true } : { kind: 'node-dependencies', name: node.id });
            }
            state.results.push({ name: plan.name, id: plan.id || done.name || '', ok: true });
          } catch (error) { state.results.push({ name: plan.name, id: plan.id || '', ok: false, came, error: error.message, jobId: error.jobId || null }); }
        }
      } finally {
        if (stopped) { state.step = 'starting'; state.started = await startAs(env, run).catch(error => { log(env.id, 'error', `ComfyUI did not start again: ${error.message}`); return false; }); }
      }
    });
  }

  /** The part of a stopped run that leads to the node it stopped at: nothing further is made, and nothing is saved. */
  function upTo(prompt, node) {
    const kept = {}, take = id => { if (kept[id] || !prompt[id]) return; kept[id] = prompt[id]; for (const value of Object.values(prompt[id].inputs || {})) if (Array.isArray(value) && value.length === 2 && prompt[value[0]]) take(String(value[0])); };
    take(node); let probe = 'awiw-probe'; while (kept[probe]) probe += '_';
    return { ...kept, [probe]: { class_type: 'PreviewAny', inputs: { source: [node, 0] } } };
  }
  async function comesThrough(env, failed) {
    const send = prompt => request(env, 'prompt', { method: 'POST', body: { prompt, client_id: 'awiw-node-search' } });
    let sent; try { sent = await send(upTo(failed.prompt, failed.node)); } catch { sent = await send(failed.prompt); }
    for (const until = Date.now() + 20 * 60_000; Date.now() < until; await wait(1000)) {
      if (runtime.activity(env.id).state !== 'running') return false;
      const status = (await request(env, `history/${encodeURIComponent(sent.prompt_id)}`).catch(() => ({})))[sent.prompt_id]?.status;
      if (status?.status_str === 'error') return false;
      if (status?.completed) return true;
    }
    throw fail(504, 'The workflow did not finish while searching.');
  }
  async function search(env, { flow = null }) {
    if (busy(env.id)) throw fail(409, 'Another change of the custom nodes is running. Wait for it to finish.');
    const failed = flow ? await board.result(env.id, flow) : null, view = await board.read(env), run = board.lastRun(env.id);
    if (flow && (!failed || failed.ok || !failed.prompt)) throw fail(409, 'Run this workflow once more in ComfyUI, then search.');
    if (!run) throw fail(409, 'Start ComfyUI once from the Launcher first.');
    if (view.state === 'running' && !view.owned) throw fail(409, 'This ComfyUI process was not started by AWIW. Stop it yourself before applying updates.');
    if (runtime.activity(env.id).owned) { const ready = await stopReadiness(env); if (!ready.canStopForUpdate) throw fail(409, ready.blocker?.message || 'ComfyUI cannot be stopped now.'); }
    const on = view.packs.filter(pack => pack.state !== 'off'), types = failed ? new Set(Object.values(failed.prompt).map(node => node.class_type)) : new Set();
    // What the workflow itself is made of has to stay on; the others are what is halved.
    const need = on.filter(pack => pack.nodes.some(node => types.has(node.type))), rest = on.filter(pack => !need.includes(pack));
    const names = packs => packs.map(pack => pack.folder);
    return begin(env, { action: 'search', flow, left: on.map(pack => pack.key), round: 0 }, async state => {
      const breaks = async packs => {
        if (state.stopping) throw Object.assign(new Error('stopped'), { stopped: true });
        state.round++; state.step = 'starting'; await stopOwned(env);
        if (!await startAs(env, run, names([...need, ...packs]))) return true;
        if (!failed) return false;
        state.step = 'trying'; return !await comesThrough(env, failed);
      };
      const wasOn = runtime.activity(env.id).owned; let found = null;
      try {
        if (await breaks([])) found = { pack: need.length === 1 ? need[0].key : null, within: need.map(pack => pack.key), alone: true };
        else {
          let left = rest;
          while (left.length > 1) { state.left = left.map(pack => pack.key); const half = left.slice(0, Math.ceil(left.length / 2)); left = await breaks(half) ? half : left.slice(half.length); }
          state.left = left.map(pack => pack.key);
          // The last one left is only named after it broke things by itself.
          if (left.length && await breaks(left)) found = { pack: left[0].key, within: [left[0].key] };
          else found = { pack: null, within: rest.map(pack => pack.key), together: true };
        }
        await board.setFound(env.id, { ...found, flow, at: new Date().toISOString() });
      } catch (error) { if (!error.stopped) throw error; }
      finally { state.step = 'starting'; if (runtime.activity(env.id).owned) await stopOwned(env); if (wasOn) state.started = await startAs(env, run); }
    });
  }
  return { act, search, state: publicState, live: id => states.get(id) || null, busy, begin, carry, stopOwned, startAs,
    /** ComfyUI is being started or stopped by this change, or the change still waits for what is being made: nothing is held. */
    launching: id => launching.has(id) || states.get(id)?.step === 'waiting',
    stop(id) { const state = states.get(id); if (!busy(id) || state.action !== 'search') throw fail(409, 'No search is running.'); state.stopping = true; return publicState(id); },
    /** The line about a finished change was read. */
    close(id) { if (!busy(id)) states.delete(id); return publicState(id); },
  };
}
