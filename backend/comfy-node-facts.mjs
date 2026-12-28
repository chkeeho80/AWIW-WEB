// What can be read off a ComfyUI's custom nodes without asking anyone: which packs came up at its last start and why one
// did not, which pack draws a node Python does not list, which nodes of different packs do the same, and what a saved
// workflow is made of. Pure functions; the reading itself is in comfy-node-board.mjs.

/** Nodes ComfyUI's own screen draws; Python never lists them, and no pack owns them. */
const SCREEN_NODES = new Set(['Note', 'MarkdownNote', 'PrimitiveNode', 'Reroute', 'Subgraph', 'GraphInput', 'GraphOutput']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ownByScreen = type => SCREEN_NODES.has(type) || UUID.test(type) || /^workflow[>/]/.test(type);

const folderOf = path => (path.trim().split(/custom_nodes[\\/]/i).at(-1) || '').split(/[\\/]/)[0];
const plain = text => text.replace(/\x1b\[[0-9;]*m/g, '').replace(/^\[[^\]\n]*\] \[(?:stdout|stderr|system)\] /gm, '').replace(/^\[(?:INFO|WARNING|ERROR|DEBUG)\] ?/gm, '');

/** The packs of the last start in a run's log: `seen` came up, `failed` says why each one did not, `skipped` were left out on purpose. */
export function readStartup(log) {
  const lines = plain(log).split(/\r?\n/), failed = {}, seen = [], skipped = [];
  let trace = [], ended = false, tracing = false;
  for (const line of lines) {
    if (/^Traceback \(most recent call last\)/.test(line)) { trace = [line]; tracing = true; continue; }
    const cannot = /^(?:Cannot import (.+?) module for custom nodes: (.*)|Error while calling comfy_entrypoint in (.+?): (.*)|Skip (.+?) module for custom nodes due to (.*))$/.exec(line);
    if (cannot) {
      const path = cannot[1] ?? cannot[3] ?? cannot[5], why = cannot[2] ?? cannot[4] ?? cannot[6];
      if (/custom_nodes[\\/]/i.test(path)) failed[folderOf(path)] = { ...reasonOf(why || trace.at(-1) || ''), trace: trace.slice(-40).join('\n').slice(-6000) };
      trace = []; tracing = false; continue;
    }
    if (tracing && trace.length < 400) trace.push(line);
    const left = /^Skipping (.+) due to disable_all_custom_nodes/.exec(line);
    if (left) skipped.push(left[1]);
    // ComfyUI can start again inside one run: the names below belong to the newest start only.
    if (/^Import times for custom nodes:/.test(line)) { seen.length = 0; ended = true; }
    const row = /^\s*[\d.]+ seconds( \(IMPORT FAILED\))?: (.+)$/.exec(line);
    if (row && ended && /custom_nodes[\\/]/i.test(row[2])) { const name = folderOf(row[2]); if (row[1]) failed[name] ??= { kind: 'other', text: '', trace: '' }; else { seen.push(name); delete failed[name]; } }
  }
  const suspect = [...trace].reverse().find(line => /File ".*custom_nodes[\\/]/i.test(line));
  return { ended, seen, failed, skipped, crash: trace.length ? { text: trace.filter(Boolean).at(-1)?.slice(0, 400) || '', pack: suspect ? folderOf(/File "([^"]+)"/.exec(suspect)?.[1] || '') : null } : null };
}
/** An import error in the words that matter: a missing part by name, or the first line as the maker's code said it. */
export function reasonOf(text) {
  const part = /No module named ['"]([^'"]+)['"]/.exec(text)?.[1];
  if (part) return { kind: 'missing', part: part.split('.')[0], text: text.slice(0, 400) };
  const name = /cannot import name ['"]([^'"]+)['"] from ['"]([^'"]+)['"]/.exec(text);
  if (name) return { kind: 'mismatch', part: name[2].split('.')[0], text: text.slice(0, 400) };
  return { kind: 'other', text: text.split('\n')[0].slice(0, 400) };
}

/** The pack whose screen files make this node, or null when that is not certain (a name merely mentioned proves nothing). */
export function screenNodeOwner(type, packs) {
  const quoted = text => `["'\`]${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'\`]`, q = quoted(type), bare = /^(.+?)\s*\(([^)]+)\)$/.exec(type);
  const registers = new RegExp(`registerNodeType\\(\\s*${q}`), named = new RegExp(`(?:(?:\\.type|static type|comfyClass)|(?:const|let|var)\\s+[A-Za-z_$][\\w$]*)\\s*=\\s*${q}`);
  let best = 0, who = [];
  for (const { id, texts } of packs) {
    const suffix = bare && id.toLowerCase().includes(bare[2].toLowerCase()) ? new RegExp(quoted(bare[1])) : null;
    const score = Math.max(0, ...texts.map(text => registers.test(text) ? 2 : named.test(text) || suffix?.test(text) ? 1 : 0));
    if (score > best) { best = score; who = [id]; } else if (score && score === best) who.push(id);
  }
  return who.length === 1 ? who[0] : null;
}

const SAME = { scale: 'resize', resizer: 'resize', rescale: 'resize', masks: 'mask', images: 'image', img: 'image', latents: 'latent', loader: 'load', loading: 'load', saver: 'save', preprocessor: 'preprocess', switcher: 'switch', randomizer: 'random', concatenate: 'concat', comparer: 'compare' };
const EMPTY = new Set('node nodes simple advanced adv plus pro ultra easy custom the of to and with by from for a an basic util utils new comfyui comfy'.split(' '));
/** Plain values anyone has many of; two packs offering a number node is nothing to tidy. */
const VALUES = new Set(['int', 'float', 'boolean', 'bool', 'string', 'text', 'number', 'seed', 'prompt', 'sleep', 'any switch']);
function wordsOf(name, pack) {
  const spaced = name.replace(/\([^)]*\)|\[[^\]]*\]|\|.*|\/\/.*/g, '').trim().replace(/v\d+$/i, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase();
  const all = spaced.split(/[^a-z0-9]+/).filter(Boolean), of = new Set(pack.toLowerCase().split(/[^a-z0-9]+/));
  const kept = all.map(word => SAME[word] || word).filter(word => !EMPTY.has(word) && !of.has(word) && !/^v?\d+$|^[a-z]{1,2}$/.test(word));
  // "list to batch" is not "batch to list": where a name says "to", the order counts.
  return all.includes('to') ? kept.join('>') : [...new Set(kept)].sort().join(' ');
}
/** Nodes of different packs with the same name words, the same needed inputs and the same first output. Only sure ones. */
export function overlapsOf(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    if (node.old || !node.pack) continue;
    const words = wordsOf(node.type, node.pack);
    if (!words || VALUES.has(words)) continue;
    const key = [words, [...new Set(node.need)].sort().join(), node.out[0] || ''].join('|');
    groups.set(key, [...groups.get(key) || [], node]);
  }
  return [...groups].flatMap(([key, list]) => {
    const one = list.filter((node, at) => list.findIndex(other => other.pack === node.pack) === at);
    return one.length > 1 ? [{ id: key, words: key.split('|')[0].split(/[ >]/), nodes: one.map(node => ({ pack: node.pack, type: node.type })) }] : [];
  });
}

const SOCKET_FREE = new Set(['INT', 'FLOAT', 'BOOLEAN', 'STRING', 'COMBO']);
const typeOf = value => Array.isArray(value) ? 'COMBO' : String(value ?? '*').slice(0, 60);
/** One node of ComfyUI's list in the few words the board draws: title, sockets, whether it is retired. */
export function nodeSketch(type, info) {
  const sockets = part => Object.values(info?.input?.[part] || {}).filter(Array.isArray).flatMap(([kind, options]) => { const name = typeOf(kind); return SOCKET_FREE.has(name) && !options?.forceInput || /^COMFY_/.test(name) || options?.socketless ? [] : [name]; });
  const need = sockets('required');
  return { type, title: String(info?.display_name || type).slice(0, 120), need, in: [...need, ...sockets('optional')].slice(0, 12), out: (info?.output || []).map(typeOf).slice(0, 12), ...(info?.deprecated ? { old: true } : {}) };
}
export const packOf = info => /^custom_nodes\.(.+)$/.exec(info?.python_module || '')?.[1] || null;

const point = value => Array.isArray(value) ? value : [value?.[0], value?.[1]];
const size = (value, least, most, other) => Number.isFinite(+value) ? Math.round(Math.max(least, Math.min(most, +value))) : other;
/** The nodes of a saved workflow (ComfyUI's own file or an API prompt), with their places for a small drawing of it. */
export function workflowSketch(value) {
  if (!value || typeof value !== 'object') return null;
  if (!Array.isArray(value.nodes)) {
    const rows = Object.values(value).filter(node => typeof node?.class_type === 'string');
    return rows.length ? { nodes: rows.slice(0, 2000).map((node, at) => ({ type: node.class_type, x: at % 5 * 260, y: Math.floor(at / 5) * 180, w: 220, h: 130 })) } : null;
  }
  const inner = (value.definitions?.subgraphs || []).flatMap(graph => Array.isArray(graph?.nodes) ? graph.nodes : []);
  const read = (node, drawn) => {
    const [x, y] = point(node.pos), [w, h] = point(node.size), from = node.properties || {};
    const hint = [from.cnr_id, from.aux_id].find(value => typeof value === 'string' && value && value !== 'comfy-core');
    return { type: node.type.slice(0, 200), ...(drawn ? { x: size(x, -1e6, 1e6, 0), y: size(y, -1e6, 1e6, 0), w: size(w, 40, 4000, 200), h: size(h, 20, 4000, 100) } : {}), ...(hint ? { hint: hint.slice(0, 180) } : {}) };
  };
  const named = node => typeof node?.type === 'string' && node.type;
  return { ...(typeof value.id === 'string' ? { key: value.id } : {}), nodes: [...value.nodes.filter(named).map(node => read(node, true)), ...inner.filter(named).map(node => read(node, false))].slice(0, 2000) };
}
