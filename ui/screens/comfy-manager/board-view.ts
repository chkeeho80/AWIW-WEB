// The decisions of the custom nodes screen, without document, clock or server: what a pack needs, what is said of all of
// them together, what a pack does in words, and what a typed word means to the Registry.
import type { BoardPack, NodeBoard, NodeCare, RegistryNode } from '../../data/comfy-types.ts';

export const shortName = (pack: { name: string }) => pack.name.replace(/^comfy-?ui[-_ ]+/i, '').replace(/_/g, ' ') || pack.name;

export type Need = 'broken' | 'found' | 'stop' | 'update' | 'back' | '';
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
export const nodesInOrder = (nodes: BoardPack['nodes']) => [...nodes].sort((a, b) => Number(b.flows.length > 0) - Number(a.flows.length > 0));

/* ---------- the sentences ---------- */
/** What a line points out in the list while the pointer is on it. */
export type Only = 'new' | 'idle' | 'twin' | 'slow';
export type Line = { tone: 'bad' | 'good' | ''; key: string; values?: Record<string, string | number>; only?: Only; act?: { key: string; does: string; lead?: boolean; arg?: string } };
/** A Korean particle after a word: `jo('책', '이', '가')` is 책이. Latin words are read by their last sound as far as that is plain. */
export function jo(word: string, closed: string, open: string) {
  const heard = word.replace(/[\s’'")]+$/, ''), last = heard.at(-1) ?? '', code = last.charCodeAt(0) - 0xac00;
  const shut = code >= 0 && code < 11172 ? code % 28 > 0 : /[013678lmnr]/i.test(last) || /(?:[^aeiou][lgk]e|[pkt])$/i.test(heard);
  return word + (shut ? closed : open);
}
/** 1.3.0으로, 1.3.1로: the particle after a version, read by its last digit. */
export const ro = (version: string) => version + (/[036]$/.test(version) ? '으로' : '로');
const WEEK = 7 * DAY, SLOW = 2;
const isSlow = (pack: BoardPack) => (pack.seconds ?? 0) >= SLOW;
/** Unused is only said where a workflow uses any pack at all: without one no pack is told apart from the others. */
const anyUsed = (board: NodeBoard) => board.packs.some(pack => usedFlows(pack).length);
export const isIdle = (pack: BoardPack, board: NodeBoard) => pack.state !== 'off' && !isUsed(pack) && anyUsed(board);
export function isHit(pack: BoardPack, only: Only | '', board: NodeBoard, twin: number) {
  return only === 'new' ? needOf(pack, board, 0) === 'update' : only === 'idle' ? isIdle(pack, board) : only === 'slow' ? isSlow(pack) : only === 'twin' && Boolean(board.overlaps[twin]?.nodes.some(node => node.pack === pack.key));
}
/** The name of a workflow, or of what AWIW was making where a pack stopped it. */
export function flowName(board: NodeBoard | null, id: string | null | undefined, feature: (id: string) => string) { return id?.startsWith('awiw:') ? feature(id.slice(5)) : board?.flows.find(item => item.id === id)?.name ?? ''; }

/** What is said while no single pack is pointed at: what is wrong first, else that all is well; under it what else there is. */
export function overall(board: NodeBoard, care: NodeCare | null, { now, core = false, feature, korean }: { now: number; core?: boolean; feature(id: string): string; korean: boolean }): { head: Line; lines: Line[]; count?: number } {
  if (core) return { head: { tone: '', key: 'coreMoving', act: { key: 'goLauncher', does: 'launcher' } }, lines: [] };
  const flow = (id: string | null | undefined) => flowName(board, id, feature);
  if (care && !care.finishedAt && care.action === 'search') {
    const name = flow(care.flow);
    return { count: care.left?.length || undefined, head: { tone: '', key: care.flow ? 'huntFlow' : 'huntStart', values: { flow: name, eul: jo(`‘${name}’`, '을', '를') }, ...(care.stopping ? {} : { act: { key: 'huntStop', does: 'stop' } }) }, lines: [{ tone: '', key: care.stopping ? 'huntEnding' : (care.round ?? 0) < 2 ? 'huntFirst' : 'huntLeft' }] };
  }
  const wrong: Line[] = [], lines: Line[] = [], of = (need: Need) => board.packs.filter(pack => needOf(pack, board, now) === need);
  const words = (key: string, packs: BoardPack[]): Line => { const name = packs.length === 1 ? shortName(packs[0]) : (korean && ['둘', '셋', '넷', '다섯'][packs.length - 2]) || String(packs.length) + (korean ? '개' : ' packs'); return { tone: 'bad', key, values: { name, i: jo(name, '이', '가'), eun: jo(name, '은', '는') } }; };
  if (care?.finishedAt) {
    const failed = care.results.filter(row => !row.ok);
    if (failed.length || care.error) wrong.push({ tone: 'bad', key: failed.length ? 'careFailed' : 'careError', values: { name: failed.map(row => shortName(row)).join(', '), why: String(failed[0]?.error || care.error).split('\n')[0].slice(0, 160) }, act: { key: 'careClose', does: 'close' } });
    if (care.started === false) wrong.push({ tone: 'bad', key: 'careNotStarted', act: { key: 'goLauncher', does: 'launcher' } });
  }
  if (board.crash && board.state !== 'running') {
    const pack = board.packs.find(item => item.key === board.crash?.pack);
    wrong.push({ tone: 'bad', key: pack ? 'crashBy' : 'crash', values: { name: pack ? shortName(pack) : '' }, ...(board.found ? {} : { act: { key: 'do.hunt', does: 'hunt', lead: true, arg: '' } }) });
  }
  const { found } = board;
  if (found) {
    const pack = board.packs.find(item => item.key === found.pack), within = board.packs.filter(item => found.within.includes(item.key)).map(shortName).slice(0, 4).join(', ');
    wrong.push(found.alone ? { tone: 'bad', key: within ? 'foundAlone' : 'foundNone', values: { names: within } } : pack ? { tone: 'bad', key: 'found', values: { name: jo(shortName(pack), '이었어요', '였어요'), plain: shortName(pack) } } : { tone: 'bad', key: 'foundTogether' });
  }
  const broken = of('broken'), since = board.packs.filter(pack => needOf(pack, board, now) === 'stop' && pack.stop?.since);
  if (broken.length) wrong.push(words('broken', broken));
  if (since.length) wrong.push(words('stopsSince', since));
  // A workflow that stopped lately, and not at a pack that was just changed: nobody knows yet what does it.
  const puzzle = found ? undefined : board.flows.filter(item => item.failed && now - item.failed.at < WEEK && !since.some(pack => pack.stop?.flow === item.id)).sort((a, b) => b.failed!.at - a.failed!.at)[0];
  if (puzzle) wrong.push({ tone: 'bad', key: 'puzzle', values: { flow: puzzle.name ?? '', i: jo(`‘${puzzle.name}’`, '이', '가') }, ...(puzzle.failed!.retry ? { act: { key: 'do.hunt', does: 'hunt', lead: true, arg: puzzle.id } } : {}) });
  const updates = of('update').length, idle = board.packs.filter(pack => isIdle(pack, board)).length, slow = board.packs.filter(isSlow).length, off = board.packs.filter(pack => pack.state === 'off').length, all = board.packs.length;
  if (updates) lines.push({ tone: '', key: 'updates', values: { count: updates }, only: 'new', act: { key: updates > 1 ? 'updateAll' : 'do.update', does: 'updateAll' } });
  if (idle) lines.push({ tone: '', key: 'idle', values: { count: idle }, only: 'idle', act: { key: 'idleOnly', does: 'idle' } });
  if (board.overlaps.length) lines.push({ tone: '', key: 'twins', values: { count: board.overlaps.length }, only: 'twin', act: { key: 'twinsSee', does: 'twins' } });
  if (slow) lines.push({ tone: '', key: 'slow', values: { count: slow }, only: 'slow' });
  if (wrong.length) return { head: wrong[0], lines: [...wrong.slice(1), ...lines] };
  if (board.state === 'none') return { head: { tone: '', key: 'noFolder' }, lines };
  if (!all) return { head: { tone: '', key: 'zero' }, lines };
  if (!board.listedAt) return { head: { tone: '', key: 'neverStarted', act: { key: 'goLauncher', does: 'launcher', lead: true } }, lines };
  return { head: { tone: 'good', key: off ? 'fineSome' : all === 1 ? 'fineOne' : 'fine', values: { count: all - off, all } }, lines: lines.length ? lines : [{ tone: '', key: board.checkedAt ? 'calm' : 'calmUnchecked' }] };
}
/** The words two nodes share, in Korean where every one of them is known; things first, what is done with them after. */
const THINGS: Record<string, string> = { image: '그림', mask: '마스크', latent: '잠재 그림', video: '영상', audio: '소리', model: '모델', color: '색', depth: '깊이', face: '얼굴', lora: 'LoRA', batch: '묶음' };
const DEEDS: Record<string, string> = { resize: '크기 조절', load: '불러오기', save: '저장', preview: '미리보기', blur: '흐리기', crop: '자르기', blend: '섞기', switch: '바꿔 끼우기', combine: '합치기', upscale: '키우기', compare: '비교', concat: '이어 붙이기', stack: '쌓기', pad: '여백' };
export function twinWords(words: readonly string[], korean: boolean) {
  const things = words.filter(word => THINGS[word]), deeds = words.filter(word => DEEDS[word]);
  return korean && things.length + deeds.length === words.length ? [...things.map(word => THINGS[word]), ...deeds.map(word => DEEDS[word])].join(' ') : words.join(' ');
}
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

/** The pack a finished install brought in: known by its Registry id, its repository or its folder's name. */
export const cameIn = (packs: readonly BoardPack[], ids: readonly string[]) => packs.find(pack => ids.some(id => [pack.registryId, pack.key].some(name => name && name.toLowerCase() === id.toLowerCase()) || /[\\/]/.test(id) && (repo(pack.repository) === repo(id) || pack.key.toLowerCase() === id.replace(/\.git$|[\\/]+$/g, '').split(/[\\/]/).at(-1)!.toLowerCase())));

/* ---------- what a pack does, in words ---------- */
const KOREAN = /[가-힣]/;
/** The maker's own text as one paragraph (some write "\n" into it); a line of its own without an end gets one. */
export const plainText = (text = '') => text.replace(/([\p{L}\d)])\s*(?:\\n|\r?\n\s*\n)\s*(?=\p{L})/gu, '$1. ').replace(/\\[nrt]|\s+/g, ' ').trim();
export const needsKorean = (text: string) => Boolean(text) && !KOREAN.test(text);
/** Cut at a sentence, or else at a word, when it is too long to be read at a glance. */
export function shortened(text: string, most = 300) {
  if (text.length <= most) return text;
  const part = text.slice(0, most), end = Math.max(part.lastIndexOf('. '), part.lastIndexOf('! '), part.lastIndexOf('다. '), part.lastIndexOf('요. '));
  return end > most * .4 ? part.slice(0, end + 1) : part.slice(0, part.lastIndexOf(' ')) + '…';
}
/** How large a sentence is written: a Korean letter is about twice as wide as a Latin one. */
export function sizeOf(text: string): '' | 'mid' | 'long' {
  let wide = 0; for (const letter of text) wide += KOREAN.test(letter) ? 1 : .56;
  return wide > 72 ? 'long' : wide > 36 ? 'mid' : '';
}

/* ---------- a dropped workflow ---------- */
type RawNode = { type?: unknown; class_type?: unknown } | null;
/** ComfyUI's own file, or a prompt made for its API. */
export function isWorkflow(value: unknown): value is object {
  if (!value || typeof value !== 'object') return false;
  const { nodes } = value as { nodes?: unknown };
  return Array.isArray(nodes) ? nodes.some((node: RawNode) => typeof node?.type === 'string') : Object.values(value as Record<string, RawNode>).some(node => typeof node?.class_type === 'string');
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
