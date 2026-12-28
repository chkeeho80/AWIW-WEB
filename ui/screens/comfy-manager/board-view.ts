// The decisions of the custom nodes board, without document, clock or server: what a pack needs, where every card and
// workflow stands, what the sentences at the top say, and what a typed word means to the Registry.
import type { BoardFlow, BoardNode, BoardOverlap, BoardPack, NodeBoard, NodeCare, RegistryNode } from '../../data/comfy-types.ts';

/** ComfyUI's socket colours, by type (values in ui/design-values.css). */
const SOCKETS: Record<string, string> = { MODEL: 'model', CLIP: 'clip', VAE: 'vae', CONDITIONING: 'conditioning', LATENT: 'latent', IMAGE: 'image', MASK: 'mask', CLIP_VISION: 'vision', CLIP_VISION_OUTPUT: 'vision', CONTROL_NET: 'control', AUDIO: 'audio', STRING: 'string' };
export const socket = (type = '') => `--color-socket-${SOCKETS[type] ?? 'other'}`;
/** A pack takes the colour of what most of its nodes give out. */
export function tint(pack: BoardPack) {
  const count: Record<string, number> = {};
  for (const node of pack.nodes) if (SOCKETS[node.out[0]]) count[node.out[0]] = (count[node.out[0]] ?? 0) + 1;
  return socket(Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0]);
}
export const shortName = (pack: { name: string }) => pack.name.replace(/^comfy-?ui[-_ ]+/i, '').replace(/_/g, ' ') || pack.name;

type Need = 'broken' | 'found' | 'stop' | 'update' | 'back' | '';
const DAY = 86_400_000;
/** What a pack needs a hand with, the gravest first; a change just made can be taken back for a day right on the card. */
export function needOf(pack: BoardPack, board: Pick<NodeBoard, 'found'>, now: number): Need {
  if (pack.state === 'off') return '';
  if (pack.state === 'broken') return 'broken';
  if (board.found?.pack === pack.key) return 'found';
  if (pack.stop) return 'stop';
  if (pack.update) return 'update';
  return pack.back?.at && now - Date.parse(pack.back.at) < DAY ? 'back' : '';
}
/** In use: by a workflow, or because AWIW itself makes something with it. */
export const isUsed = (pack: BoardPack) => Boolean(pack.own) || pack.nodes.some(node => node.flows.length > 0);
export const usedFlows = (pack: BoardPack) => [...new Set(pack.nodes.flatMap(node => node.flows))];
export const nodesInOrder = (nodes: readonly BoardNode[]) => [...nodes].sort((a, b) => Number(b.flows.length > 0) - Number(a.flows.length > 0));

export type PlacedPack = { key: string; pack: BoardPack; need: Need; x: number; y: number; w: number; h: number; rows: BoardNode[]; rest: number; foot: boolean; plain: boolean };
export type PlacedFlow = { key: string; flow: BoardFlow; small: boolean; cut: boolean; x: number; y: number; w: number; h: number };
type PlacedPill = { key: string; pack: BoardPack; x: number; y: number; w: number };
type Wire = { from: string; to: string; at: number; type: string; cut: boolean; off: boolean };
export type Layout = { packs: PlacedPack[]; flows: PlacedFlow[]; idle: PlacedPill[]; idleY: number; idleOn: BoardPack[]; removedY: number; wires: Wire[]; height: number; many: boolean };
export const HEAD = 46, ROW = 36, EDGE = 60, LEFT = 124;
const RANK: Need[] = ['broken', 'found', 'stop', 'update', 'back'];

/** Where everything stands on a board `width` wide with `room` high to fill: packs in columns, workflows at the right, the packs nobody uses below. */
export function placeBoard(board: NodeBoard, { width, room, now, measure, search = false }: { width: number; room: number; now: number; measure(text: string): number; search?: boolean }): Layout {
  const need = new Map(board.packs.map(pack => [pack, needOf(pack, board, now)])), many = board.packs.length > 6;
  const drawn = board.flows.some(flow => flow.failed || flow.missing.length) || board.packs.some(pack => usedFlows(pack).length);
  // Without a workflow that uses one, no pack is told apart from the others: all of them are cards, over the whole width.
  const main = board.packs.filter(pack => !drawn || isUsed(pack) || need.get(pack)), idlePacks = board.packs.filter(pack => !main.includes(pack));
  if (many && !search) main.sort((a, b) => ((RANK.indexOf(need.get(a)!) + 1) || 9) - ((RANK.indexOf(need.get(b)!) + 1) || 9));
  const using = new Set(main.flatMap(usedFlows)), shown = board.flows.filter(flow => using.has(flow.id) || flow.failed || flow.missing.length);
  const wide = many ? 270 : 290, gap = 16, cols = Math.max(1, many ? Math.min(4, Math.floor((width - 520) / 290)) : Math.min(drawn ? 3 : 4, main.length));
  const span = width - LEFT - EDGE - (shown.length ? wide + (many ? 90 : 130) : 0), w = Math.min(!drawn ? 440 : many ? 400 : 390, (span - (cols - 1) * gap) / cols), least = many ? 0 : main.length < 3 || !drawn ? 9 : 5;
  const heights = Array<number>(cols).fill(0), wires: Wire[] = [];
  const packs = main.map((pack, index): PlacedPack => {
    const list = nodesInOrder(pack.nodes), used = list.filter(node => node.flows.length).length, shown = Math.max(used, Math.min(least, list.length)), rows = list.slice(0, least && list.length - shown === 1 ? list.length : shown), rest = least ? pack.nodes.length - rows.length : 0;
    const foot = Boolean(need.get(pack)), h = HEAD + rows.length * ROW + (rest ? 30 : 4) + (foot ? 54 : 6), column = many || !drawn ? heights.indexOf(Math.min(...heights)) : index % cols;
    const place = { key: 'p:' + pack.key, pack, need: need.get(pack)!, x: LEFT + column * (w + gap), y: heights[column], w, h, rows, rest, foot, plain: !used };
    heights[column] += h + gap;
    const cut = ['broken', 'stop', 'found'].includes(place.need);
    rows.forEach((node, at) => { for (const flow of node.flows) wires.push({ from: place.key, to: 'f:' + flow, at: HEAD + at * ROW + 15.5, type: node.out[0] || node.in[0] || '', cut, off: pack.state === 'off' }); });
    return place;
  });
  const small = shown.length > 3, fh = small ? 52 : Math.min(230, (room - 114) / 3), fg = small ? 12 : 22;
  const cutFlows = new Set(wires.filter(wire => wire.cut).map(wire => wire.to));
  const flows = shown.map((flow, index): PlacedFlow => ({ key: 'f:' + flow.id, flow, small, cut: Boolean(flow.failed || flow.missing.length) || cutFlows.has('f:' + flow.id), x: width - EDGE - wide, y: index * (fh + fg), w: wide, h: fh }));
  const top = Math.max(0, ...heights, shown.length * (fh + fg));
  let x = 0, line = 0;
  const pills = idlePacks.map(pack => { const pw = Math.min(230, Math.ceil(measure(shortName(pack))) + 28); if (x + pw > width - LEFT - EDGE && x) { x = 0; line++; } const pill = { key: 'p:' + pack.key, pack, x: LEFT + x, y: line * 37 + 44, w: pw }; x += pw + 8; return pill; });
  const idleHeight = idlePacks.length ? (line + 1) * 37 + 44 : 0, below = board.removed.length ? 46 : 0;
  // The packs nobody uses stand at the bottom of the window as long as there is room for them there.
  const idleY = Math.max(top + 22, room - idleHeight - below - 22), removedY = idleHeight ? idleY + idleHeight + 10 : Math.max(top + 22, room - 58);
  return { packs, flows, idle: pills.map(pill => ({ ...pill, y: pill.y + idleY })), idleY, idleOn: idlePacks.filter(pack => pack.state !== 'off'), removedY, wires, many, height: Math.max(room, idleHeight ? idleY + idleHeight + below + 22 : removedY + 58) };
}

/* ---------- the sentences ---------- */
export type Say = { tone: 'bad' | 'new' | 'same' | ''; key: string; values?: Record<string, string | number>; act?: { key: string; values?: Record<string, string | number>; does: string; lead?: boolean; arg?: string } };
/** A Korean particle after a word: `jo('책', '이', '가')` is 책이. Latin words are read by their last sound as far as that is plain. */
export function jo(word: string, closed: string, open: string) {
  const heard = word.replace(/[\s’'")]+$/, ''), last = heard.at(-1) ?? '', code = last.charCodeAt(0) - 0xac00;
  const shut = code >= 0 && code < 11172 ? code % 28 > 0 : /[013678lmnr]/i.test(last) || /(?:[^aeiou][lgk]e|[pkt])$/i.test(heard);
  return word + (shut ? closed : open);
}
type Counted = (count: number) => string;
const nameAll = (packs: readonly { name: string }[], counted: Counted) => packs.length === 1 ? shortName(packs[0]) : counted(packs.length);
const WEEK = 7 * DAY;
/** The name of a workflow, or of what AWIW was making where a pack stopped it. */
export function flowName(board: NodeBoard | null, id: string | null | undefined, feature: (id: string) => string) { return id?.startsWith('awiw:') ? feature(id.slice(5)) : board?.flows.find(item => item.id === id)?.name ?? ''; }

/** At most two lines: what is wrong first, then what is new and what is there twice. */
export function sentences(board: NodeBoard, care: NodeCare | null, { now, core = false, counted, feature, korean }: { now: number; core?: boolean; counted: Counted; feature(id: string): string; korean: boolean }): Say[][] {
  if (core) return [[{ tone: '', key: 'coreMoving', act: { key: 'goLauncher', does: 'launcher' } }]];
  const flow = (id: string | null | undefined) => flowName(board, id, feature);
  if (care && !care.finishedAt && care.action === 'search') {
    return [[{ tone: 'bad', key: care.flow ? 'huntFlow' : 'huntStart', values: { flow: flow(care.flow), eul: jo(`‘${flow(care.flow)}’`, '을', '를') } }], [{ tone: '', key: care.stopping ? 'huntEnding' : (care.round ?? 0) < 2 ? 'huntFirst' : 'huntLeft', values: { count: care.left?.length ?? 0 }, ...(care.stopping ? {} : { act: { key: 'huntStop', does: 'stop' } }) }]];
  }
  const first: Say[] = [], second: Say[] = [], of = (need: Need) => board.packs.filter(pack => needOf(pack, board, now) === need);
  const words = (key: string, packs: BoardPack[], tone: Say['tone']): Say => { const name = (korean && ['', '', '둘', '셋', '넷', '다섯'][packs.length]) || nameAll(packs, counted); return { tone, key, values: { name, i: jo(name, '이', '가'), eun: jo(name, '은', '는'), count: packs.length } }; };
  if (care?.finishedAt) {
    const failed = care.results.filter(row => !row.ok);
    if (failed.length || care.error) first.push({ tone: 'bad', key: failed.length ? 'careFailed' : 'careError', values: { name: failed.map(row => shortName(row)).join(', '), why: String(failed[0]?.error || care.error).split('\n')[0].slice(0, 160) }, act: { key: 'careClose', does: 'close' } });
    if (care.started === false) first.push({ tone: 'bad', key: 'careNotStarted', act: { key: 'goLauncher', does: 'launcher' } });
  }
  if (board.crash && board.state !== 'running') {
    const pack = board.packs.find(item => item.key === board.crash?.pack);
    first.push({ tone: 'bad', key: pack ? 'crashBy' : 'crash', values: { name: pack ? shortName(pack) : '' }, ...(board.found ? {} : { act: { key: 'hunt', does: 'hunt', lead: true, arg: '' } }) });
  }
  const { found } = board;
  if (found) {
    const pack = board.packs.find(item => item.key === found.pack), within = board.packs.filter(item => found.within.includes(item.key)).map(shortName).slice(0, 4).join(', ');
    first.push(found.alone ? { tone: 'bad', key: within ? 'foundAlone' : 'foundNone', values: { names: within } } : pack ? { tone: 'bad', key: 'found', values: { name: jo(shortName(pack), '이에요', '예요'), plain: shortName(pack) } } : { tone: 'bad', key: 'foundTogether' });
  }
  const broken = of('broken'), since = board.packs.filter(pack => needOf(pack, board, now) === 'stop' && pack.stop?.since);
  if (broken.length) first.push(words('broken', broken, 'bad'));
  if (since.length) first.push(words('stopsSince', since, 'bad'));
  // A workflow that stopped lately, and not at a pack that was just changed: nobody knows yet what does it.
  const puzzle = found ? undefined : board.flows.filter(item => item.failed && now - item.failed.at < WEEK && !since.some(pack => pack.stop?.flow === item.id)).sort((a, b) => b.failed!.at - a.failed!.at)[0];
  if (puzzle) first.push({ tone: 'bad', key: 'puzzle', values: { flow: puzzle.name ?? '', i: jo(`‘${puzzle.name}’`, '이', '가') }, ...(puzzle.failed!.retry ? { act: { key: 'hunt', does: 'hunt', lead: true, arg: puzzle.id } } : {}) });
  const updates = of('update'), twin = board.overlaps[0];
  if (updates.length) { const say = words('updates', updates, 'new'); second.push(updates.length > 1 ? { ...say, act: { key: 'updateAll', values: say.values, does: 'updateAll' } } : say); }
  if (twin) second.push({ tone: 'same', key: board.overlaps.length > 1 ? 'twinsMore' : 'twins', values: { words: twinWords(twin.words, korean), count: (korean && ['', '', '두', '세', '네', '다섯'][twin.nodes.length]) || twin.nodes.length, more: board.overlaps.length - 1 }, act: { key: '', does: 'twins' } });
  if (!first.length && !second.length) first.push(board.state === 'none' ? { tone: '', key: 'noFolder' } : !board.packs.length ? { tone: '', key: 'zero' } : !board.listedAt ? { tone: '', key: 'neverStarted', act: { key: 'goLauncher', does: 'launcher' } } : { tone: '', key: board.packs.some(pack => pack.state === 'off') ? 'fineSome' : 'fine', values: { count: board.packs.filter(pack => pack.state !== 'off').length, off: board.packs.filter(pack => pack.state === 'off').length } });
  return [first, second].filter(line => line.length);
}
/** The words two nodes share, in Korean where every one of them is known; things first, what is done with them after. */
const THINGS: Record<string, string> = { image: '그림', mask: '마스크', latent: '잠재 그림', video: '영상', audio: '소리', model: '모델', color: '색', depth: '깊이', face: '얼굴', lora: 'LoRA', batch: '묶음' };
const DEEDS: Record<string, string> = { resize: '크기 조절', load: '불러오기', save: '저장', preview: '미리보기', blur: '흐리기', crop: '자르기', blend: '섞기', switch: '바꿔 끼우기', combine: '합치기', upscale: '키우기', compare: '비교', concat: '이어 붙이기', stack: '쌓기', pad: '여백' };
function twinWords(words: readonly string[], korean: boolean) {
  const things = words.filter(word => THINGS[word]), deeds = words.filter(word => DEEDS[word]);
  return korean && things.length + deeds.length === words.length ? [...things.map(word => THINGS[word]), ...deeds.map(word => DEEDS[word])].join(' ') : words.join(' ');
}
export const inOverlap = (group: BoardOverlap | undefined, pack: string, type: string) => Boolean(group?.nodes.some(node => node.pack === pack && node.type === type));

/* ---------- finding ---------- */
const MEAN: Record<string, string[]> = { 업스케일: ['upscale'], 키우: ['upscale'], 얼굴: ['face'], 배경: ['background'], 마스크: ['mask'], 영상: ['video'], 비디오: ['video'], 소리: ['audio'], 음악: ['music'], 목소리: ['voice', 'tts'], 자세: ['pose'], 포즈: ['pose'], 깊이: ['depth'], 번역: ['translat'], 로라: ['lora'], 크기: ['resize'], 이미지: ['image'], 그림: ['image'], 프롬프트: ['prompt'], 색: ['color'], 저장: ['save'], 자르: ['crop'], 인페인트: ['inpaint'], 지우: ['remove'], 자막: ['caption', 'subtitle'], 옷: ['cloth'], 머리: ['hair'], 눈: ['eye'], 손: ['hand'] };
const wordsOf = (query: string) => query.trim().toLowerCase().split(/\s+/).filter(Boolean).map(word => [word, ...Object.entries(MEAN).filter(([ko]) => word.startsWith(ko)).flatMap(([, en]) => en)]);
/** What the Registry is asked: its descriptions are English, so a Korean word goes as the English one it means. */
export const registryQuery = (query: string) => wordsOf(query).map(([word, english]) => english ?? word).join(' ');
const hits = (text: string, words: string[][]) => words.every(any => any.some(word => text.includes(word)));
export function findMine(packs: readonly BoardPack[], query: string) {
  const words = wordsOf(query), near = (pack: BoardPack) => Number(hits(`${pack.name} ${pack.folder}`.toLowerCase(), words));
  return packs.filter(pack => hits(`${pack.name} ${pack.folder} ${pack.about} ${pack.maker} ${pack.nodes.map(node => `${node.type} ${node.title}`).join(' ')}`.toLowerCase(), words)).sort((a, b) => near(b) - near(a))
    .map(pack => ({ pack, nodes: pack.nodes.filter(node => words.some(any => any.some(word => `${node.type} ${node.title}`.toLowerCase().includes(word)))).map(node => node.title).slice(0, 4) }));
}
const repo = (value = '') => value.toLowerCase().replace(/\.git$|\/+$/g, '').split('/').slice(-2).join('/');
export function findNew(rows: readonly RegistryNode[], packs: readonly BoardPack[], query: string) {
  const words = wordsOf(query), here = new Set(packs.flatMap(pack => [pack.registryId.toLowerCase(), pack.key.toLowerCase(), repo(pack.repository)]).filter(Boolean));
  const near = (row: RegistryNode) => Number(hits(`${row.name} ${row.id} ${row.description}`.toLowerCase(), words));
  return rows.filter(row => !here.has(row.id.toLowerCase()) && !(row.repository && here.has(repo(row.repository)))).sort((a, b) => near(b) - near(a) || (b.downloads ?? 0) - (a.downloads ?? 0));
}
/** How long ago, as a text key and its number. */
export function ago(value: string | null | undefined, now: number): { key: string; values?: { count: number }; old?: boolean } | null {
  const at = Date.parse(value ?? ''); if (!Number.isFinite(at)) return null;
  const days = Math.max(0, Math.floor((now - at) / DAY));
  return days < 1 ? { key: 'today' } : days < 2 ? { key: 'yesterday' } : days < 31 ? { key: 'daysAgo', values: { count: days } } : days < 365 ? { key: days < 61 ? 'monthAgo' : 'monthsAgo', values: { count: Math.floor(days / 30.4) } } : { key: days < 730 ? 'yearStill' : 'yearsStill', values: { count: Math.floor(days / 365) }, old: true };
}

/* ---------- a dropped workflow ---------- */
type Drawn = { type: string; title: string; x: number; y: number; w: number; h: number; in: string[]; out: string[] };
export type Drawing = { nodes: Drawn[]; links: { from: number; out: number; to: number; in: number; type: string }[] };
type RawNode = { id?: unknown; type?: unknown; title?: unknown; pos?: number[]; size?: number[]; inputs?: { type?: unknown; link?: unknown }[]; outputs?: { type?: unknown }[]; class_type?: unknown };
const typeName = (value: unknown) => typeof value === 'string' ? value : Array.isArray(value) ? 'COMBO' : '*';
/** The nodes and links of a ComfyUI file as far as a drawing needs them; null when it is not one (an API prompt has no places and is laid in rows). */
export function drawingOf(value: unknown): Drawing | null {
  const graph = value as { nodes?: RawNode[]; links?: (unknown[] | { origin_id: unknown; origin_slot: number; target_id: unknown; target_slot: number; type: unknown })[] } | null;
  if (!graph || typeof graph !== 'object') return null;
  if (!Array.isArray(graph.nodes)) {
    const rows = Object.values(graph as Record<string, RawNode>).filter(node => typeof node?.class_type === 'string');
    return rows.length ? { nodes: rows.map((node, at) => ({ type: String(node.class_type), title: String(node.class_type), x: at % 5 * 300, y: Math.floor(at / 5) * 170, w: 240, h: 110, in: [], out: [] })), links: [] } : null;
  }
  const kept = graph.nodes.filter(node => typeof node?.type === 'string').slice(0, 300), index = new Map(kept.map((node, at) => [String(node.id), at]));
  const nodes = kept.map((node): Drawn => ({ type: String(node.type), title: String(node.title || node.type), x: Number(node.pos?.[0]) || 0, y: Number(node.pos?.[1]) || 0, w: Math.max(140, Math.min(900, Number(node.size?.[0]) || 210)), h: Math.max(60, Math.min(900, Number(node.size?.[1]) || 100)),
    in: (node.inputs ?? []).filter(item => item.link != null).map(item => typeName(item.type)), out: (node.outputs ?? []).map(item => typeName(item.type)) }));
  const places = kept.map(node => { let at = 0; return (node.inputs ?? []).map(item => item.link != null ? at++ : -1); });
  const links = (graph.links ?? []).flatMap(row => {
    const [from, out, to, into, type] = Array.isArray(row) ? row.slice(1) : row ? [row.origin_id, row.origin_slot, row.target_id, row.target_slot, row.type] : [];
    const a = index.get(String(from)), b = index.get(String(to)); return a === undefined || b === undefined ? [] : [{ from: a, out: Number(out) || 0, to: b, in: Math.max(0, places[b][Number(into)] ?? 0), type: typeName(type) }];
  });
  return nodes.length ? { nodes, links } : null;
}
/** The drawing made to fit a room, no larger than life. */
export function fitDrawing(drawing: Drawing, room: { x: number; y: number; w: number; h: number }) {
  const left = Math.min(...drawing.nodes.map(node => node.x)), top = Math.min(...drawing.nodes.map(node => node.y)), right = Math.max(...drawing.nodes.map(node => node.x + node.w)), bottom = Math.max(...drawing.nodes.map(node => node.y + node.h));
  const k = Math.min(1, room.w / Math.max(1, right - left), room.h / Math.max(1, bottom - top));
  return { k, x: room.x + (room.w - (right - left) * k) / 2 - left * k, y: room.y + (room.h - (bottom - top) * k) / 2 - top * k };
}
/** The workflow ComfyUI writes into its PNG files (a tEXt part named "workflow", else "prompt"); null when there is none. */
export function workflowInPng(bytes: Uint8Array): unknown {
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), found: Record<string, string> = {}, read = (from: number, to: number) => new TextDecoder().decode(bytes.subarray(from, to));
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = view.getUint32(at), kind = read(at + 4, at + 8), from = at + 8, to = from + size; if (to > bytes.length) break;
    if (kind === 'tEXt') { const end = bytes.indexOf(0, from); if (end > 0 && end < to) found[read(from, end)] = read(end + 1, to); }
    if (kind === 'IDAT') break; at = to + 4;
  }
  for (const text of [found.workflow, found.prompt]) if (text) try { return JSON.parse(text); } catch { /* another part may read */ }
  return null;
}
/** ComfyUI's own nodes at work, for the empty screen. */
export const CORE: Drawing = {
  nodes: [['Load Checkpoint', 0, 150, 250, 121, [], ['MODEL', 'CLIP', 'VAE']], ['CLIP Text Encode', 340, 40, 240, 94, ['CLIP'], ['CONDITIONING']], ['Empty Latent Image', 340, 320, 240, 94, [], ['LATENT']],
    ['KSampler', 680, 150, 230, 121, ['MODEL', 'CONDITIONING', 'LATENT'], ['LATENT']], ['VAE Decode', 1000, 90, 210, 94, ['LATENT', 'VAE'], ['IMAGE']], ['Save Image', 1300, 60, 250, 300, ['IMAGE'], []]]
    .map(([type, x, y, w, h, input, output]) => ({ type, title: type, x, y, w, h, in: input, out: output }) as Drawn),
  links: [[0, 0, 3, 0, 'MODEL'], [0, 1, 1, 0, 'CLIP'], [1, 0, 3, 1, 'CONDITIONING'], [2, 0, 3, 2, 'LATENT'], [3, 0, 4, 0, 'LATENT'], [0, 2, 4, 1, 'VAE'], [4, 0, 5, 0, 'IMAGE']].map(([from, out, to, into, type]) => ({ from, out, to, in: into, type }) as Drawing['links'][number]),
};
