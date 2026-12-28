// The custom nodes of one ComfyUI as the Custom nodes screen shows them (GET …/node-board): every pack with its nodes,
// the saved workflows that use them and AWIW's own work that does, what did not come up at the last start and why, which
// workflow stopped at which node, what can be updated or set back, and nodes of different packs that do the same.
// ComfyUI's own node list is kept from every good start (node-board/<environment>.json), so a pack that broke still
// shows what was in it. Nothing here changes an installation; that is comfy-node-care.mjs.
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { nodeSketch, overlapsOf, ownByScreen, packOf, readStartup, screenNodeOwner, workflowSketch } from './comfy-node-facts.mjs';
import { projectParts, unmetParts } from './comfy-node-parts.mjs';
import { fail } from './app-error.mjs';

/** The packs AWIW's own screens run on; what each is for stands beside the person's workflows. */
const FEATURES = { Anythingwhatiwant: 'image', AWIWACEStep15Edit: 'music', ComfyUI_Nvidia_VFX_Nodes: 'upscale', 'ComfyUI-BEN3': 'walk', 'h3-relay': 'motion' };
const UPSCALE = 'Anythingwhatiwant_RTXVideoUpscale', SAMPLE = 'websocket_image_save.py';
const MAX_FILE = 8 * 1024 ** 2, MAX_FLOWS = 400;
export const packKey = name => name.replace(/^\.disabled\//, '').replace(/\.disabled$/, '').replace(/\.py$/i, '');
const whole = run => !/--disable-all-custom-nodes/.test(run?.config?.advancedArguments || '');

/** Packs taken out that can still be put back. */
function removalsOf(jobs) {
  const restored = new Set(jobs.filter(job => job.kind === 'node-restore' && job.status === 'complete').map(job => job.target));
  return jobs.filter(job => job.kind === 'node-remove' && job.status === 'complete' && job.backup && !job.purgedAt && !restored.has(job.backup)).map(job => ({ jobId: job.id, name: packKey(job.name), at: job.finishedAt })).reverse();
}
export function createComfyNodeBoard({ dir, management, runtime, request, getWorkflows, getJobs, getChanges, unmet = unmetParts }) {
  const folder = join(dir, 'node-board'), stores = new Map(), logs = new Map(), flowFiles = new Map(), screenFiles = new Map(), partsAsked = new Map(), writes = new Map();
  const file = id => join(folder, createHash('sha256').update(id).digest('hex').slice(0, 20) + '.json');
  async function store(id) {
    if (!stores.has(id)) stores.set(id, readFile(file(id), 'utf8').then(JSON.parse).catch(() => ({})).then(value => ({ packs: {}, core: [], results: {}, found: null, ...value })));
    return stores.get(id);
  }
  function keep(id) {
    const turn = (writes.get(id) || Promise.resolve()).then(async () => { const path = file(id); await mkdir(folder, { recursive: true }); await writeFile(path + '.new', JSON.stringify(await store(id))); await rename(path + '.new', path); });
    writes.set(id, turn.catch(() => {})); return turn;
  }
  const lastRun = id => runtime.activityRuns().filter(run => run.environmentId === id && whole(run)).at(-1) || null;

  /** What the last start of this ComfyUI said of its packs; null when this app never started it. */
  async function lastStart(id) {
    const run = lastRun(id); if (!run) return null;
    const path = join(dir, 'runtime-logs', run.id + '.log'), size = (await stat(path).catch(() => null))?.size;
    if (!size) return { run, ended: false, seen: [], failed: {}, skipped: [], crash: null };
    const known = logs.get(id); if (known?.id === run.id && known.size === size) return { run, ...known.value };
    const handle = await open(path, 'r');
    try {
      const read = async (length, at) => { const buffer = Buffer.alloc(length); const { bytesRead } = await handle.read(buffer, 0, length, at); return buffer.toString('utf8', 0, bytesRead); };
      const value = readStartup(size > MAX_FILE ? await read(MAX_FILE / 2, 0) + '\n' + await read(MAX_FILE / 2, size - MAX_FILE / 2) : await read(size, 0));
      logs.set(id, { id: run.id, size, value }); return { run, ...value };
    } finally { await handle.close(); }
  }

  /** ComfyUI's node list, taken once per start; packs that did not come up keep what they had. */
  async function takeCatalog(env, kept, run) {
    const mark = run?.id || env.url; if (kept.from === mark && run) return;
    const info = await request(env, 'object_info'), packs = {}, core = [];
    for (const [type, node] of Object.entries(info || {})) { const pack = packOf(node); if (pack) (packs[pack] ||= []).push(nodeSketch(type, node)); else core.push(type); }
    if (!core.length) return;
    kept.packs = { ...kept.packs, ...packs }; kept.core = core; kept.from = mark; kept.at = new Date().toISOString();
    await keep(env.id);
  }

  /** The person's saved workflows: this app's, and ComfyUI's own files (read again only when a file changed). */
  async function readFlows(root) {
    const flows = getWorkflows().map(row => ({ id: 'app:' + row.id, name: row.name, at: row.updatedAt, sketch: workflowSketch(row.graph || row.prompt) }));
    const base = join(root, 'user', 'default', 'workflows');
    const names = (await readdir(base, { recursive: true, withFileTypes: true }).catch(() => [])).filter(entry => entry.isFile() && /\.json$/i.test(entry.name) && !entry.name.startsWith('.')).slice(0, MAX_FLOWS);
    const rows = [], queue = names.map(entry => join(entry.parentPath, entry.name));
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let path; path = queue.pop();) {
        const info = await stat(path).catch(() => null); if (!info || info.size > MAX_FILE) continue;
        let known = flowFiles.get(path);
        if (known?.mark !== `${info.mtimeMs}:${info.size}`) { known = { mark: `${info.mtimeMs}:${info.size}`, sketch: await readFile(path, 'utf8').then(text => workflowSketch(JSON.parse(text))).catch(() => null) }; flowFiles.set(path, known); }
        const place = relative(base, path).replaceAll('\\', '/');
        if (known.sketch) rows.push({ id: 'file:' + place, name: place.replace(/\.json$/i, '').split('/').at(-1), at: info.mtime.toISOString(), sketch: known.sketch });
      }
    }));
    return [...flows, ...rows].filter(flow => flow.sketch?.nodes.length).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }

  /** The screen files of the packs that are on, for nodes Python does not list. */
  async function screenTexts(nodes) {
    return (await Promise.all(nodes.map(async node => {
      const mark = `${node.path}:${node.head || node.version}`; let known = screenFiles.get(node.path);
      if (known?.mark !== mark) {
        const texts = []; let bytes = 0;
        const walk = async (path, depth) => { for (const entry of await readdir(path, { withFileTypes: true }).catch(() => [])) {
          if (bytes > 24 * 1024 ** 2) return;
          if (entry.isDirectory()) { if (depth < 6 && !/^(?:node_modules|\.git|lib|libs|vendor|__pycache__|tests?|docs?)$/i.test(entry.name)) await walk(join(path, entry.name), depth + 1); }
          else if (/\.m?js$/i.test(entry.name)) { const text = await stat(join(path, entry.name)).then(info => info.size < 3 * 1024 ** 2 ? readFile(join(path, entry.name), 'utf8') : '').catch(() => ''); if (text) { bytes += text.length; texts.push(text); } }
        } };
        await walk(node.path, 0); known = { mark, texts }; screenFiles.set(node.path, known);
      }
      return known.texts.length ? { id: packKey(node.name), texts: known.texts } : null;
    }))).filter(Boolean);
  }

  const featureOf = (pack, type) => type === UPSCALE ? 'upscale' : FEATURES[pack];
  /** What ComfyUI still remembers of its last runs: which workflow came through, and at which node one stopped. */
  async function takeResults(env, kept, owner, flows) {
    const history = await request(env, 'history?max_items=64'), jobs = new Map(getJobs().filter(job => job.environmentId === env.id && job.promptId).slice(-600).map(job => [job.promptId, job]));
    let changed = false;
    for (const [id, record] of Object.entries(history || {})) {
      const messages = Array.isArray(record?.status?.messages) ? record.status.messages : [], error = messages.find(row => row[0] === 'execution_error')?.[1];
      const time = messages.findLast(row => Number.isFinite(row?.[1]?.timestamp))?.[1].timestamp, prompt = record?.prompt?.[2];
      if (!time || !prompt || messages.some(row => row[0] === 'execution_interrupted') || !error && !record.status?.completed) continue;
      const graph = record.prompt[3]?.extra_pnginfo?.workflow?.id, job = jobs.get(id), used = [...new Set(Object.values(prompt).map(node => owner(node?.class_type)).filter(Boolean))];
      const flow = flows.find(flow => graph && flow.sketch.key === graph) || job && !job.origin && flows.find(flow => flow.id.startsWith('app:') && flow.name === job.name);
      const target = flow?.id || (error && owner(error.node_type) && FEATURES[owner(error.node_type)] ? 'awiw:' + featureOf(owner(error.node_type), error.node_type) : !error && used.length === 1 && FEATURES[used[0]] ? 'awiw:' + FEATURES[used[0]] : null);
      // Too little graphics memory says nothing about a node.
      if (!target || /OutOfMemory/i.test(error?.exception_type || '') || kept.results[target]?.at >= time) continue;
      const text = JSON.stringify(prompt);
      kept.results[target] = error ? { ok: false, at: time, node: String(error.node_id), type: String(error.node_type || ''), pack: owner(error.node_type), text: String(error.exception_message || '').trim().slice(0, 600), before: kept.results[target]?.ok ? kept.results[target].at : kept.results[target]?.before || null, ...(text.length < 400_000 ? { prompt } : {}) } : { ok: true, at: time };
      if (!error && kept.found?.flow === target) kept.found = null;
      changed = true;
    }
    const names = Object.keys(kept.results); if (names.length > 300) for (const name of names.sort((a, b) => kept.results[a].at - kept.results[b].at).slice(0, names.length - 300)) delete kept.results[name];
    if (changed) await keep(env.id);
  }

  /** The Python parts a pack lacks, by name; asked again only when its files changed. */
  async function lacking(env, node, fresh = false) {
    const mark = `${node.path}:${node.head || node.version}`, known = partsAsked.get(node.path);
    if (!fresh && known?.mark === mark) return known.value;
    const read = name => readFile(join(node.path, name), 'utf8').catch(() => ''), needs = await read('requirements.txt');
    const lines = needs ? needs.split(/\r?\n/) : projectParts(await read('pyproject.toml'));
    const value = env.python && lines.length ? await unmet(env.python, lines) : [];
    partsAsked.set(node.path, { mark, value }); return value;
  }

  async function read(env) {
    if (!env.root) return { packs: [], flows: [], overlaps: [], removed: [], state: 'none' };
    const data = await management.getInventory(env.id, { includeCompletedOutput: false }), changes = getChanges(env.id), kept = await store(env.id), start = await lastStart(env.id);
    const live = data.runtime?.state === 'running' && (!start || start.run.readyAt || start.run.state !== 'running') && whole(runtime.activityRuns().filter(run => run.environmentId === env.id).at(-1));
    let connected = false;
    if (live) await takeCatalog(env, kept, data.runtime.owned ? start?.run : null).then(() => { connected = true; }, () => {});
    const mine = data.nodes.filter(node => node.id !== SAMPLE), core = new Set(kept.core), at = new Map();
    for (const [pack, nodes] of Object.entries(kept.packs)) for (const node of nodes) at.set(node.type, pack);
    const here = new Set(mine.map(node => packKey(node.name))), known = type => { const pack = at.get(type); return pack && here.has(pack) ? pack : null; };
    const flows = await readFlows(data.root);
    const asked = [...new Set(flows.flatMap(flow => flow.sketch.nodes.map(node => node.type)))].filter(type => !core.has(type) && !known(type) && !ownByScreen(type));
    const screens = asked.length ? await screenTexts(mine.filter(node => !node.disabled && !node.linked)) : [], drawn = new Map(asked.map(type => [type, screenNodeOwner(type, screens)]));
    const owner = type => known(type) || drawn.get(type) || null;
    if (connected) await takeResults(env, kept, owner, flows).catch(() => {});

    const uses = new Map(), use = (pack, type, flow) => { const types = uses.get(pack) || new Map(); uses.set(pack, types); types.set(type, new Set([...types.get(type) || [], flow])); };
    const drawnFlows = flows.map(flow => {
      const missing = new Map(), result = kept.results[flow.id];
      for (const node of flow.sketch.nodes) {
        const pack = owner(node.type);
        if (pack) use(pack, node.type, flow.id);
        else if (core.size && !core.has(node.type) && !ownByScreen(node.type)) missing.set(node.type, node.hint || missing.get(node.type) || null);
      }
      return { id: flow.id, name: flow.name, at: flow.at, nodes: flow.sketch.nodes.filter(node => node.w).slice(0, 160).map(node => [node.x, node.y, node.w, node.h, owner(node.type) || '']),
        missing: [...missing].map(([type, hint]) => ({ type, hint })), ...(result && !result.ok ? { failed: { type: result.type, pack: result.pack, text: result.text, at: result.at, retry: Boolean(result.prompt) } } : {}) };
    });
    // AWIW's own work counts like a workflow: a pack it runs on is never one nobody uses.
    const run = new Set(); for (const job of getJobs().filter(job => job.environmentId === env.id && job.prompt).slice(-500)) for (const node of Object.values(job.prompt)) if (node?.class_type) run.add(node.class_type);
    const own = new Map();
    for (const node of mine) { const pack = packKey(node.name); if (!FEATURES[pack]) continue;
      const types = (kept.packs[pack] || []).map(item => item.type), known = types.filter(type => run.has(type) || type === UPSCALE);
      for (const type of known.length ? known : types.slice(0, 1)) { const id = 'awiw:' + featureOf(pack, type), result = kept.results[id]; use(pack, type, id); own.set(id, { id, feature: id.slice(5), nodes: [], missing: [], ...(result && !result.ok ? { failed: { type: result.type, pack: result.pack, text: result.text, at: result.at, retry: Boolean(result.prompt) } } : {}) }); } }
    const all = [...drawnFlows, ...own.values()], doubled = [];

    const packs = await Promise.all(mine.map(async node => {
      const pack = packKey(node.name), used = uses.get(pack) || new Map(), row = data.check?.rows?.find(row => row.id === node.id), failure = start?.failed[pack] || start?.failed[node.name];
      const jobs = changes.filter(job => job.status === 'complete' && (packKey(job.name || '') === pack || (job.nodeNames || []).some(name => packKey(name) === pack) || packKey(String(job.target || '').split(/[\\/]/).at(-1)) === pack));
      const changedAfter = start && jobs.some(job => job.finishedAt > start.run.startedAt);
      const state = node.disabled ? 'off' : failure && !changedAfter ? 'broken' : changedAfter || start?.ended && !start.seen.includes(node.name) && !kept.packs[pack] ? 'new' : 'on';
      const nodes = [...kept.packs[pack] || [], ...[...used.keys()].filter(type => !at.has(type)).map(type => ({ type, title: type, need: [], in: [], out: [], screen: true }))];
      const back = undoOf(node, jobs), stop = all.find(flow => flow.failed?.pack === pack);
      return { id: node.id, key: pack, name: node.project?.title || node.name, folder: node.name, about: node.project?.description || '', maker: node.project?.maker || '', version: node.version || node.head?.slice(0, 8) || '', head: node.head || '', at: node.committedAt || null,
        repository: node.remote || node.project?.repository || '', source: node.linked ? 'linked' : node.sourceKind, registryId: node.registryId || node.project?.id || '', path: node.path, state, own: FEATURES[pack] || null, conflict: node.conflict, changed: Boolean(node.dirty), can: node.capabilities,
        nodes: nodes.map(({ need, ...item }) => ({ ...item, flows: [...used.get(item.type) || []] })),
        ...(state === 'broken' ? { failure: { ...failure, parts: node.linked ? [] : await lacking(env, node).catch(() => null) } } : {}),
        ...(stop && state !== 'off' ? { stop: { flow: stop.id, type: stop.failed.type, text: stop.failed.text, since: back && back.at <= new Date(stop.failed.at).toISOString() && (!kept.results[stop.id].before || new Date(kept.results[stop.id].before).toISOString() <= back.at) ? back.at : null } } : {}),
        ...(row?.availability === 'available' && (row.via === 'registry' || row.canReview) ? { update: { version: row.latestVersion || row.latest || '', revision: row.commit || '', at: row.latestAt || null, notes: row.notes || '' } } : {}),
        ...(back ? { back } : {}) };
    }));
    for (const group of overlapsOf(packs.filter(pack => ['on', 'new'].includes(pack.state)).flatMap(pack => (kept.packs[pack.key] || []).map(node => ({ ...node, pack: pack.key }))))) doubled.push(group);
    const usedType = (pack, type) => uses.get(pack)?.get(type)?.size || 0;
    doubled.sort((a, b) => Math.max(...b.nodes.map(node => usedType(node.pack, node.type))) - Math.max(...a.nodes.map(node => usedType(node.pack, node.type))) || b.nodes.length - a.nodes.length);
    if (kept.found && kept.found.pack && packs.find(pack => pack.key === kept.found.pack)?.state === 'off') kept.found = null;
    return { packs, flows: all, overlaps: doubled, found: kept.found, checkedAt: data.check?.checkedAt || null, listedAt: kept.at || null, state: data.runtime?.state || 'stopped', owned: Boolean(data.runtime?.owned),
      crash: start && !start.run.readyAt && start.run.state === 'failed' ? { ...start.crash || { text: start.run.error || '', pack: null }, at: start.run.finishedAt } : null,
      removed: removalsOf(changes) };
  }
  /** The version a pack had before its last change here, while that change still stands. */
  function undoOf(node, jobs) {
    const job = jobs.filter(job => ['nodes-update', 'git-update', 'node-version'].includes(job.kind)).at(-1); if (!job) return null;
    const source = job.sourceRecovery?.find(item => item.path === node.path);
    if (source && node.head === source.targetHead && source.originalHead !== source.targetHead) return { revision: source.originalHead, at: job.finishedAt };
    return job.previousVersion && job.version === node.version && job.previousVersion !== job.version ? { version: job.previousVersion, at: job.finishedAt } : null;
  }

  return { read, lacking,
    result: async (id, flow) => (await store(id)).results[flow] || null,
    setFound: async (id, found) => { (await store(id)).found = found; await keep(id); },
    lastRun,
    /** Which nodes of a dropped workflow are not here, and the packs to bring them in with. */
    async look(env, workflow) {
      const sketch = workflowSketch(workflow); if (!sketch) throw fail(400, 'This file is not a ComfyUI workflow.');
      const board = await read(env), kept = await store(env.id), core = new Set(kept.core), here = new Map(board.packs.flatMap(pack => pack.nodes.map(node => [node.type, pack])));
      if (!core.size) throw fail(409, 'Start ComfyUI once so its node list can be read.');
      const asked = [...new Set(sketch.nodes.map(node => node.type))].filter(type => !core.has(type) && !here.has(type) && !ownByScreen(type));
      const node = new Map((await management.getInventory(env.id, { includeCompletedOutput: false })).nodes.map(item => [item.id, item]));
      const screens = asked.length ? await screenTexts(board.packs.filter(pack => pack.state !== 'off' && pack.source !== 'linked').map(pack => node.get(pack.id)).filter(Boolean)) : [];
      const missing = asked.filter(type => !screenNodeOwner(type, screens)), found = new Map(), unknown = [];
      // The workflow itself names the pack of most nodes (a Registry ID, or owner/repository); the Registry is asked for the rest.
      await Promise.all(missing.map(async type => {
        const hint = sketch.nodes.find(node => node.type === type && node.hint)?.hint || '', repository = /^[\w.-]+\/[\w.-]+$/.test(hint) ? `https://github.com/${hint}` : '';
        const owner = hint && !repository ? { id: hint, name: hint } : repository ? { id: '', name: hint.split('/')[1] } : await management.findNodeOwner(env.id, { type });
        if (!owner) { unknown.push(type); return; }
        const key = owner.id || repository, row = found.get(key) || { ...(owner.id ? { nodeId: owner.id } : { repository }), name: owner.name, types: [] }; row.types.push(type); found.set(key, row);
      }));
      return { missing, packs: [...found.values()], unknown, off: [...new Set(sketch.nodes.map(node => here.get(node.type)).filter(pack => pack?.state === 'off').map(pack => pack.id))] };
    },
  };
}
