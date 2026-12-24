// What the board says about itself, worked out from its cards, wires, groups and results. Nothing here draws or asks the server.
// A BoardView is made anew whenever the board changed, so what it looks up by id is looked up once.
import { goesIn } from './direct.ts';
import type { Ask, Board, Card, Group, Kind, Result, Size, Song } from '../../data/director-types.ts';

export const RATIOS: Record<string, Size> = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '4:3': [4, 3], '3:4': [3, 4], '2:3': [2, 3], '3:2': [3, 2] };
export const WIDTH: Record<Kind, number> = { text: 300, image: 360, video: 360, audio: 300, character: 240 };
/** What may be wired into what: a text takes nothing in; a sound takes words; a picture takes words, pictures and people; a video takes everything. */
export const TAKES: Record<Kind, Kind[]> = { text: [], character: ['image'], audio: ['text'], image: ['text', 'image', 'video', 'character'], video: ['text', 'image', 'video', 'audio', 'character'] };
/** The reference views a character card shows under its picture, in this order. */
export const REF_VIEWS = ['portrait', 'front', 'back', 'fullbody', 'fullbodyBack', 'smile', 'talking', 'seated', 'hands', 'profileLeft', 'profileRight'];
/** The picture models a new character's faces can come from, by the names people know them by. */
export const CAST_MODELS: Record<string, string> = { 'z-image-turbo': 'Z-Image', 'moss-image-sft': 'MOSS', 'flux3-image-klein': 'FLUX.3 Klein' };

export const nearestRatio = (size?: Size | null) => {
  if (!size) return '16:9';
  const off = (key: string) => Math.abs(RATIOS[key][0] / RATIOS[key][1] - size[0] / size[1]);
  return Object.keys(RATIOS).sort((a, b) => off(a) - off(b))[0];
};
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
/** The cut a title names: "C3 · …" is cut 3. */
export const cutNumber = (title?: string) => (/^\s*C(\d{1,3}[a-z]?)(?=$|[\s·:.]|-(?!\d))/i.exec(title || '') || [])[1] || '';
const cutGroup = (group: Group) => /^\s*C\d{1,3}[a-z]?\b/i.test(group.name || '');
const isSong = (card: Card) => card.kind === 'audio' && card.mode === 'music';

const STAGE_GROUP = /^(?:연출|Direction|장소|Places|소품|Props|기본 그림|Base pictures|생성된 장소|Made here)$/;
const BASE_GROUP = /^(?:기본 그림|Base pictures|생성된 장소|Made here)$/;
const STEP_GROUPS: Record<string, RegExp> = {
  direction: /^(?:연출|Direction)$/, voices: /^(?:소리|Sound)$/, pictures: BASE_GROUP, places: /^(?:생성된 장소|Made here)$/, props: /^(?:소품|Props)$/,
};
const PRESET_STEPS: Record<string, string[]> = { drama: ['direction', 'voices', 'places', 'props', 'pictures', 'videos', 'join'], shorts: ['direction', 'voices', 'pictures', 'videos', 'join'] };
const REFERENCE_STEPS = ['direction', 'voices', 'places', 'props', 'videos', 'join'];

export type StageStep = { key: string; done: boolean; current: boolean; ids: string[]; group: Group | null };
type Judged = { done: boolean; ids?: string[]; unready?: boolean } | null;

const later = (row?: Result) => Math.max(Date.parse(row?.at || '') || 0, Date.parse(row?.placedAt || '') || 0);
const byTime = (rows: Ask[]) => rows.filter(row => row.status !== 'stopped').sort((a, b) => String(a.at).localeCompare(String(b.at)));

/** How alike is alike enough, by how far the face is turned (the server's own bars). */
export const faceBar = (angle?: number) => {
  const turned = Math.abs(Number(angle) || 0);
  return turned >= 40 ? { good: 0.55, fine: 0.45 } : turned >= 20 ? { good: 0.65, fine: 0.55 } : { good: 0.75, fine: 0.65 };
};

export class BoardView {
  readonly board: Board;
  readonly #cards: Map<string, Card>;
  readonly #into = new Map<string, Card[]>();
  readonly #from = new Map<string, Card[]>();
  readonly #takes = new Map<string, Card[]>();
  readonly #hasVoice: (characterId: string) => boolean;
  readonly #kindName: (kind: Kind) => string;
  #unused?: Set<string>;
  #steps?: StageStep[];

  constructor(board: Board, hasVoice: (characterId: string) => boolean, kindName: (kind: Kind) => string) {
    this.board = board; this.#hasVoice = hasVoice; this.#kindName = kindName;
    this.#cards = new Map(board.nodes.map(card => [card.id, card]));
    const put = (map: Map<string, Card[]>, key: string, card?: Card) => { if (card) { const list = map.get(key); if (list) list.push(card); else map.set(key, [card]); } };
    for (const wire of board.wires) { put(this.#into, wire.to, this.#cards.get(wire.from)); put(this.#from, wire.from, this.#cards.get(wire.to)); }
    for (const card of board.nodes) { const take = this.takeName(card); if (take && this.result(card)?.status === 'done') put(this.#takes, card.kind + '|' + take.base, card); }
  }

  card(id?: string | null) { return id ? this.#cards.get(id) : undefined; }
  cards(ids: Iterable<string>) { return [...ids].map(id => this.#cards.get(id)).filter(card => card !== undefined); }
  result(card?: Card | null): Result | undefined { return card ? this.board.results?.[card.id] : undefined; }
  made(card?: Card | null) { return this.result(card)?.status === 'done'; }
  working(card?: Card | null) { return ['queued', 'running'].includes(this.result(card)?.status || ''); }
  /** About how many seconds one like it takes: the middle one of those this board has made, else what is usual here. */
  usualSeconds(card: Card) {
    const took = this.board.nodes.filter(row => row.kind === card.kind && (row.mode === 'join') === (card.mode === 'join')).map(row => this.result(row)?.took || 0).filter(Boolean).sort((a, b) => a - b);
    return took[took.length >> 1] || (card.kind === 'video' && card.mode !== 'join' ? 240 : 45);
  }
  live(card?: Card | null) { return !!card && !this.result(card)?.earlier; }
  inputs(card: Card) { return this.#into.get(card.id) || []; }
  outputs(card: Card) { return this.#from.get(card.id) || []; }
  titleOf(card: Card) { return card.title || this.#kindName(card.kind); }
  /** A card that only holds something (a file, a library item, a character) is not made and has no making box. */
  holds(card: Card) { return card.kind === 'character' && (this.board.direct ? Boolean(card.characterId) : !card.casting) || Boolean(card.fileId || card.assetId) && !this.result(card); }

  // --- takes: the earlier takes of a card are shown in the card, not as cards of their own ---
  /** An earlier take is named "<card> · 이전 N": its name and its number apart. */
  takeName(card: Card) {
    const found = /^(.*) · (이전|earlier) (\d+)$/.exec(card.title || '');
    return found && this.result(card)?.earlier ? { base: found[1], no: `${found[2]} ${found[3]}` } : null;
  }
  takeNo(card: Card) { return Number(/(\d+)$/.exec(card.title || '')?.[1]) || 0; }
  takesOf(card?: Card | null) {
    if (!card || this.result(card)?.earlier || !['image', 'video', 'audio'].includes(card.kind)) return [];
    return [...this.#takes.get(card.kind + '|' + this.titleOf(card)) || []].sort((a, b) => this.takeNo(a) - this.takeNo(b));
  }
  takeOwner(card: Card) {
    const base = this.takeName(card)?.base;
    return base ? this.board.nodes.find(row => row.kind === card.kind && this.live(row) && this.titleOf(row) === base) : undefined;
  }
  earlierTakes() { return this.board.nodes.filter(card => this.result(card)?.earlier && this.made(card)); }

  /** The cards this one was made from that were made again after it: it still shows the one that is gone. */
  outdated(card: Card) {
    const own = this.result(card);
    if (own?.status !== 'done' || own.earlier || !['image', 'video'].includes(card.kind) || card.mode === 'join' || own.check?.by === 'person') return [];
    if (this.board.preset?.id !== 'shorts' && this.board.groups.some(group => group.nodeIds?.includes(card.id) && group.approved && !group.approved.changed)) return [];
    const mine = later(own);
    return this.inputs(card).filter(from => ['image', 'video'].includes(from.kind) && this.made(from) && this.live(from) && later(this.result(from)) > mine);
  }
  /** Made cards that no joining card uses, all the way back (none when nothing is joined). */
  unused() {
    if (this.#unused) return this.#unused;
    const used = new Set(this.board.nodes.filter(card => card.kind === 'video' && card.mode === 'join' && this.live(card)).map(card => card.id));
    if (!used.size) return this.#unused = new Set<string>();
    for (const id of used) for (const from of this.#into.get(id) || []) used.add(from.id);
    return this.#unused = new Set(this.board.nodes.filter(card => ['image', 'video', 'audio'].includes(card.kind) && !used.has(card.id) && this.live(card) && this.made(card)).map(card => card.id));
  }
  /** The characters a picture takes from the picture it is made from (the same walk back as the server's). */
  inheritedCast(card: Card, always = false) {
    if (card.kind !== 'image' || card.inherit === false && !always) return [];
    const own = this.inputs(card);
    if (own.some(row => row.kind === 'character') || own.filter(row => row.kind === 'image').length !== 1) return [];
    const seen = new Set<string>(), cast = new Map<string, Card>();
    let open = own.filter(row => row.kind === 'image');
    for (let depth = 0; open.length && depth < 12 && !cast.size; depth += 1) {
      const next: Card[] = [];
      for (const row of open) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        for (const from of this.inputs(row)) if (from.kind === 'character' && !from.casting && from.pictures?.length) cast.set(from.id, from); else if (from.kind === 'image') next.push(from);
      }
      open = next;
    }
    return [...cast.values()];
  }
  /** A video of one character alone, with no picture to begin on: made to hear their voice. Returns that character. */
  voiceCandidate(card?: Card | null) {
    if (card?.kind !== 'video' || card.mode === 'join') return null;
    const ins = this.inputs(card), cast = ins.filter(row => row.kind === 'character' && row.characterId);
    return cast.length === 1 && !ins.some(row => row.kind === 'image' || row.kind === 'video') ? cast[0] : null;
  }
  /** The song laid along the canvas on this card (a wide music card that was measured). */
  songOf(card: Card, hasSound: boolean): Song | null { return isSong(card) && card.w > 600 && hasSound ? this.board.songs?.[card.id] || null : null; }
  cutsOf(card: Card) { return this.outputs(card).filter(row => row.kind === 'video' && Number.isFinite(row.at) && this.live(row)).sort((a, b) => a.at! - b.at!); }
  /** The film's joining card (not one that joins the pieces of a single cut). */
  filmJoin() { return this.board.nodes.find(card => card.kind === 'video' && card.mode === 'join' && this.live(card) && !/^C\d/.test(card.title || '')); }
  /** The one whose sound the panel at the bottom opens with. */
  soundJoin() { return this.board.nodes.find(card => card.kind === 'video' && card.mode === 'join' && !Number.isFinite(card.at) && this.live(card) && !/^C\d/.test(card.title || '')) || null; }

  canWire(fromId: string, toId: string) {
    const from = this.card(fromId), to = this.card(toId);
    if (!from || !to || from === to || !(this.board.direct ? goesIn(this.board, from, to) : TAKES[to.kind].includes(from.kind)) || this.holds(to) || this.inputs(to).includes(from)) return false;
    const seen = new Set<string>(), open = [toId];
    for (const id of open) { if (id === fromId) return false; if (seen.has(id)) continue; seen.add(id); for (const next of this.#from.get(id) || []) open.push(next.id); }
    return true;
  }

  // --- the stages of a preset's work ---------------------------------------
  /** A drama, or a short laid out the way a scene is: its places and things are stages of their own. */
  sceneLike() { return this.board.preset?.id === 'drama' || this.board.preset?.id === 'shorts' && this.board.preset.options?.way === 'reference'; }
  /** A short's cut pictures stand each in its own cut's column, in no group: their stage is the pictures it holds now. */
  #stagePictures(): Group | null {
    if (this.board.preset?.id !== 'shorts') return null;
    const cuts = this.board.nodes.filter(card => card.kind === 'video' && card.mode !== 'join' && /^C\d/.test(card.title || '') && this.live(card));
    const ids = [...new Set(cuts.flatMap(cut => this.inputs(cut).filter(card => card.kind === 'image' && this.live(card) && /^C\d/.test(card.title || '')).map(card => card.id)))];
    return ids.length ? { id: 'stage:pictures', name: '', nodeIds: ids, approved: this.board.stages?.pictures || null, virtual: true } : null;
  }
  stepGroup(key: string): Group | null {
    const name = key === 'places' && this.sceneLike() ? /^(?:장소|Places)$/ : STEP_GROUPS[key];
    if (!name) return null;
    return this.board.groups.find(group => name.test(group.name || '')) || (key === 'pictures' ? this.#stagePictures() : null);
  }
  group(id: string) { return this.board.groups.find(row => row.id === id) || (id === 'stage:pictures' ? this.#stagePictures() : null); }
  isCutGroup(group: Group) { return cutGroup(group); }
  /**
   * What the person approves in a stage group: in the direction, all of it; among the made pictures, those a cut's video
   * begins on. A picture only cut out of another follows from it, so what is approved is the picture it was cut from.
   */
  stageTargets(group: Group) {
    const cards = this.cards(group.nodeIds), ids = new Set(cards.map(card => card.id));
    if (STEP_GROUPS.voices.test(group.name || '')) return cards.filter(card => this.voiceCandidate(card)).map(card => card.id);
    if (!BASE_GROUP.test(group.name || '')) return [...ids];
    const used = cards.filter(card => this.outputs(card).some(to => !ids.has(to.id) && ['video', 'image'].includes(to.kind) && this.live(to)));
    const cutOnly = (card: Card) => card.close === true || card.carry === true || Boolean(card.cut) || this.result(card)?.cut === true;
    const root = (card: Card) => {
      for (let hop = 0; cutOnly(card) && hop < 8; hop += 1) { const from = this.inputs(card).find(row => row.kind === 'image' && ids.has(row.id)); if (!from) break; card = from; }
      return card.id;
    };
    return [...new Set(used.map(root))];
  }
  /** Each stage in order: done, current (the first not done) or to come. A stage with a group waits for the person's approval. */
  steps(): StageStep[] {
    if (this.#steps) return this.#steps;
    const preset = this.board.preset?.id || '', shorts = preset === 'shorts', keys = shorts && this.sceneLike() ? REFERENCE_STEPS : PRESET_STEPS[preset];
    if (!keys) return this.#steps = [];
    // A short is approved once — its direction; what changed since needs no new approval.
    const approved = (key: string) => { const group = this.stepGroup(key); return Boolean(group?.approved && (shorts || !group.approved.changed)); };
    const anyMade = (group: Group) => this.cards(group.nodeIds).some(card => this.made(card));
    const allMade = (group: Group): Judged => {
      const cards = this.cards(group.nodeIds).filter(card => ['image', 'video'].includes(card.kind) && this.live(card));
      return { done: cards.length > 0 && cards.every(card => this.made(card)), ids: cards.map(card => card.id), unready: true };
    };
    const join = this.filmJoin(), joined = join ? this.inputs(join).filter(card => card.kind === 'video' && this.live(card)) : [];
    // The shots are what the joining card joins; before there is one, the videos titled as shots or set on the song.
    const cuts = joined.length ? joined : this.board.nodes.filter(card => card.kind === 'video' && card.mode !== 'join' && this.live(card) && (/^(?:C\d|S\d)/.test(card.title || '') || Number.isFinite(card.at)));
    const pictures = [...new Set(cuts.flatMap(cut => this.inputs(cut).filter(card => card.kind === 'image' && this.live(card))))], pictureIds = pictures.map(card => card.id);
    const judge: Record<string, () => Judged> = {
      // (A board laid out before stages were approved has no direction group: its direction is done once anything is drawn.)
      direction: () => ({ done: this.stepGroup('direction') ? approved('direction') : [...pictures, ...cuts].some(card => this.made(card)) }),
      // The step is there only while someone who speaks has no voice of their own, or their candidates are on the canvas.
      voices: () => {
        const voiceless = this.board.nodes.some(card => card.kind === 'character' && card.characterId && !card.casting && !this.#hasVoice(card.characterId)), candidates = this.board.nodes.filter(card => this.voiceCandidate(card));
        return voiceless || candidates.length ? { done: !voiceless, ids: candidates.map(card => card.id) } : null;
      },
      places: () => {
        const group = this.stepGroup('places');
        if (!group) return null;
        if (shorts) return anyMade(group) ? allMade(group) : null;
        // (Places wait for the person only while one was made here to look at.)
        return anyMade(group) ? { done: approved('places') || approved('pictures') } : null;
      },
      props: () => { const group = this.stepGroup('props'); return group && anyMade(group) ? shorts ? allMade(group) : { done: approved('props') } : null; },
      pictures: () => {
        const group = this.stepGroup('pictures');
        // (Cut pictures are approved together once every one is made.)
        if (group?.virtual && !(pictures.length && pictures.every(card => this.made(card)))) return { done: false, ids: pictureIds, unready: true };
        return group ? { done: approved('pictures') } : { done: pictures.length > 0 && pictures.every(card => this.made(card) && this.result(card)?.check?.ok !== false), ids: pictureIds };
      },
      videos: () => ({ done: cuts.length > 0 && cuts.every(card => this.made(card)), ids: cuts.map(card => card.id) }),
      join: () => ({ done: Boolean(join && this.made(join)), ids: join ? [join.id] : [] }),
    };
    const rows = keys.map(key => ({ key, judged: judge[key]() })).filter((row): row is { key: string; judged: NonNullable<Judged> } => row.judged !== null);
    const current = rows.findIndex(row => !row.judged.done);
    return this.#steps = rows.map(({ key, judged }, index) => ({ key, done: judged.done, ids: judged.ids || [], current: index === current, group: judged.unready ? null : this.stepGroup(key) }));
  }
  currentStep() { return this.steps().find(row => row.current); }
  /** The stage group a card waits in, not approved yet (or changed since): its "checked" is the AI's look, not the person's yes. */
  pendingIn(card: Card) {
    if (this.board.preset?.gated !== true && !this.board.groups.some(group => group.approved)) return null;
    return this.board.groups.find(group => STAGE_GROUP.test(group.name || '') && group.nodeIds.includes(card.id) && !(group.approved && !group.approved.changed)) || null;
  }
  /** Made by hand while an earlier stage waits for approval: the group that still waits. */
  waitsBefore(card: Card) {
    const preset = this.board.preset?.id || '', shorts = preset === 'shorts';
    if (!['shorts', 'drama'].includes(preset) || !['image', 'video'].includes(card.kind) || !this.board.groups.some(group => group.approved)) return null;
    const inside = (group: Group | null) => Boolean(group?.nodeIds.includes(card.id)), open = (group: Group | null) => Boolean(group && !(group.approved && (shorts || !group.approved.changed)));
    const direction = this.stepGroup('direction'), base = this.stepGroup('pictures'), places = this.sceneLike() ? this.stepGroup('places') : null;
    if (inside(direction)) return null;
    if (open(direction)) return direction;
    if (shorts || places && inside(places)) return null;
    if (open(places) && !(base?.approved && !base.approved.changed) && this.cards(places!.nodeIds).some(row => this.made(row))) return places;
    return !inside(base) && open(base) ? base : null;
  }
  /** A drama's base picture made before the picture of an earlier cut was made: it shows a moment that is no longer there. */
  behindOf(card: Card) {
    if (this.board.preset?.id !== 'drama' || card.kind !== 'image') return null;
    const base = this.board.groups.find(group => /^(?:기본 그림|Base pictures)$/.test(group.name || '')), live = (row: Card) => this.made(row) && this.live(row);
    if (!base?.nodeIds.includes(card.id) || !live(card)) return null;
    const order = (row: Card) => Math.min(Infinity, ...this.outputs(row).filter(to => to.kind === 'video').map(to => /^\s*C(\d{1,3})([a-z]?)/i.exec(to.title || '')).filter(found => found !== null)
      .map(found => Number(found[1]) + (found[2] ? (found[2].toLowerCase().charCodeAt(0) - 96) / 100 : 0)));
    const at = (row: Card) => Date.parse(this.result(row)?.at || '') || 0, mine = order(card), when = at(card);
    return this.cards(base.nodeIds).filter(row => row.id !== card.id && row.kind === 'image' && live(row) && order(row) < mine && at(row) > when).sort((a, b) => order(b) - order(a))[0] || null;
  }
  /** The cuts a shared picture starts (2 · 5 · 7). */
  cutsStarted(card: Card) {
    if (card.kind !== 'image' || cutNumber(card.title)) return [];
    return [...new Set(this.outputs(card).filter(row => row.kind === 'video').map(row => cutNumber(row.title)).filter(Boolean))];
  }
  /** Seen large, what is next to a picture: the made ones of the group it stands in, in reading order. */
  neighbours(card: Card, shows: (card: Card) => boolean) {
    const groups = this.board.groups.filter(row => row.nodeIds.includes(card.id)), group = groups.find(row => !cutGroup(row)) || groups[0] || null;
    const rows = this.cards(group ? group.nodeIds : [card.id]).filter(row => ['image', 'video'].includes(row.kind) && shows(row) && this.made(row) && this.live(row)).sort((a, b) => a.y - b.y || a.x - b.x);
    return { group, rows: rows.includes(card) ? rows : [card, ...rows] };
  }
  /** The cards the last request stopped on, while nothing runs: what the person decides about next. */
  stuck(items: Ask[], running: Ask[]) {
    if (running.length || this.board.state?.active || this.board.state?.queued?.length) return [];
    const last = byTime(items).at(-1), now = this.currentStep();
    return (last?.stuck || []).map(title => this.board.nodes.find(card => card.title === title && this.live(card))).filter(card => card !== undefined)
      .filter(card => { const own = this.result(card); return own?.status === 'done' && own.check?.ok === false && own.check.by !== 'person' && (!now?.group || now.group.nodeIds.includes(card.id)); });
  }
  /** The other ways the AI offered for a card it could not get right. */
  stuckWays(card: Card, items: Ask[]) { return (byTime(items).at(-1)?.another?.[card.title] || []).filter(way => way.how) as { how: string }[]; }
}
