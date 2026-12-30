// The pictures of the Studio and their movement. Every picture and video on the page is one tile that stays the same tile
// wherever it goes: in its post among the others, in the open post, large on its own, before sending, and in the wall of recent
// ones a new post is gathered from. The screen says what there is and where it looks (Scene); this file knows where each tile
// stands and lets it glide there. The page is measured in units of its own (W × H), drawn at `zoom`.
import { render, type TemplateResult } from 'lit';
import { motionReduced } from '../../parts/base.ts';
import { tr } from './text.ts';

export type Where = 'home' | 'open' | 'one' | 'look' | 'write' | 'rest' | 'blank';
/** A picture or video as a tile shows it: `ratio` width ÷ height, `video` its length, `large` when it is 4K, `words` in place of a picture. */
export type Shot = { id: string; ratio: number; video?: string; large?: boolean; label: string; dim?: boolean; note?: string; warn?: string; words?: string; wide?: boolean };
export type StagePost = { id: string; shots: Shot[]; sent: boolean; caption: TemplateResult; room: number };
type Scene = {
  at: Where; W: number; H: number; left: number; article: boolean; posts: StagePost[]; open: StagePost | null; one: string;
  wall: Shot[]; picks: Map<string, number>; adding: boolean; movable: boolean; pressable: boolean; words: [TemplateResult, TemplateResult] | null; wallShown: boolean;
};
type Host = {
  /** A picture of the wall, a post, or a picture of the open post was pressed. */
  press(what: 'wall' | 'post' | 'picture', post: string, id: string): void;
  /** The pictures of the open post stand in a new order. */
  order(ids: string[]): void;
  /** The wall is looked at close to its end. */
  more(): void;
};
type Tile = Shot & { el: HTMLElement; post: string; x: number; y: number; w: number; h: number; a: number; tx: number; ty: number; tw: number; th: number; ta: number; tz: number; row: 0 | 1 | 2; turn: number; big: string; set: boolean };
type Box = [number, number, number, number];

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const thumb = (id: string) => `/api/gallery/images/${encodeURIComponent(id)}/thumbnail`, file = (id: string) => `/api/gallery/images/${encodeURIComponent(id)}/file`;

/** A post on the page: its first picture whole, and every other one packed beside it, none left out. */
function block(shots: { ratio: number }[], height: number, gap = 3): { boxes: Box[]; width: number } {
  if (!shots.length) return { boxes: [], width: 0 };
  const cover = height * clamp(shots[0].ratio, .6, 1.7), boxes: Box[] = [[0, 0, cover, height]], rest = shots.slice(1), n = rest.length;
  if (!n) return { boxes, width: cover };
  const count = n < 2 ? 1 : n < 5 ? 2 : n < 10 ? 3 : 4, rows: { ratio: number }[][] = [];
  for (let row = 0, at = 0; row < count; row++) { const take = Math.floor(n / count) + (row < n % count ? 1 : 0); rows.push(rest.slice(at, at + take)); at += take; }
  // Every row is as wide as the others, so the heights follow from what each holds: one width satisfies them all.
  const sums = rows.map(row => row.reduce((total, shot) => total + shot.ratio, 0));
  const width = (height - gap * (count - 1) + rows.reduce((total, row, i) => total + (row.length - 1) * gap / sums[i], 0)) / sums.reduce((total, sum) => total + 1 / sum, 0);
  let y = 0;
  rows.forEach((row, i) => {
    const high = (width - (row.length - 1) * gap) / sums[i];
    let x = cover + gap;
    for (const shot of row) { boxes.push([x, y, shot.ratio * high, high]); x += shot.ratio * high + gap; }
    y += high + gap;
  });
  return { boxes, width: cover + gap + width };
}

/** All the pictures of the open post at the largest size at which every one of them fits. */
function table(shots: { ratio: number }[], width: number, height: number, gap = 12): { boxes: Box[]; width: number; height: number } {
  let boxes: Box[] = [];
  for (let size = height; size >= 60; size -= 4) {
    let x = 0, y = 0; boxes = [];
    for (const shot of shots) { const w = Math.min(shot.ratio * size, width); if (x && x + w > width + 1) { x = 0; y += size + gap; } boxes.push([x, y, w, w / shot.ratio]); x += w + gap; }
    if (y + size <= height + 1) break;
  }
  return { boxes, width: Math.max(0, ...boxes.map(b => b[0] + b[2])), height: Math.max(0, ...boxes.map(b => b[1] + b[3])) };
}

export class Stage {
  readonly el = document.createElement('div');
  /** The colours of the picture looked at, over the page's ground. */
  readonly glow = document.createElement('div');
  private readonly tiles = new Map<string, Tile>();
  private readonly captions = new Map<string, { el: HTMLElement; x: number; tx: number; set: boolean }>();
  private readonly labels = [document.createElement('div'), document.createElement('div')].map(el => { el.className = 'sd-label'; return { el, x: 0, tx: 0, y: 0, on: false, set: false }; });
  private readonly missing = new Set<string>();
  private readonly host: Host;
  private scene: Scene | null = null;
  private frame = 0; private last = 0;
  /** How far the posts and the wall are moved along, and how far they can be. */
  private along = { posts: 0, wall: 0, postsEnd: 0, wallEnd: 0 };
  private pointed = '';
  private down: { x: number; y: number; tile: Tile | null; on: boolean; from: number; posts: boolean; ox: number; oy: number } | null = null;
  private held: Tile | null = null;
  private order: string[] | null = null;
  private lit = '';
  /** Where the open post stands: its box, for the words under and beside it. */
  box = { x: 0, y: 0, w: 0, h: 0 };

  constructor(host: Host) {
    this.host = host;
    this.el.className = 'sd-world'; this.glow.className = 'sd-glow'; this.glow.append(document.createElement('i'), document.createElement('i'));
    for (const label of this.labels) this.el.append(label.el);
    this.el.addEventListener('pointerover', this.over); this.el.addEventListener('pointerout', this.out);
    this.el.addEventListener('pointerdown', this.press); this.el.addEventListener('keydown', this.key);
    this.el.addEventListener('dragstart', event => event.preventDefault());
    this.el.addEventListener('focusin', event => { const tile = this.tileOf(event); if (tile?.row) this.reveal(tile); });
  }

  show(scene: Scene) {
    this.scene = scene;
    if (scene.at !== 'home') this.pointed = '';
    this.fill(); this.place(); this.wake();
  }
  /** A gathered post has got its own name: its tiles go on under it. */
  rename(from: string, to: string) {
    for (const [key, tile] of [...this.tiles]) if (tile.post === from) { this.tiles.delete(key); tile.post = to; this.tiles.set(to + '/' + tile.id, tile); }
    const caption = this.captions.get(from);
    if (caption) { this.captions.delete(from); this.captions.set(to, caption); }
  }
  /** Back to the first post (a new one stands there, a search began). */
  toStart() { this.along.posts = 0; }
  /** The picture the keyboard is on, when it is one of the open post's. */
  focused(active: Element | null | undefined) { for (const tile of this.tiles.values()) if (tile.el === active && this.scene?.open && tile.post === this.scene.open.id) return tile.id; return ''; }
  focus(id: string) { this.tiles.get(this.scene?.open?.id + '/' + id)?.el.focus({ preventScroll: true }); }
  leave() { cancelAnimationFrame(this.frame); this.frame = 0; this.drop(); for (const tile of this.tiles.values()) tile.el.querySelector('video')?.pause(); }

  /** One tile for every picture there is; those that are gone leave the page. */
  private fill() {
    const scene = this.scene!, keep = new Set<string>(), posts = [...scene.posts];
    if (scene.open && !posts.some(post => post.id === scene.open!.id)) posts.push(scene.open);
    for (const post of posts) {
      const now = scene.open?.id === post.id ? scene.open : post;
      for (const shot of now.shots) this.tile(post.id, shot, keep);
    }
    for (const shot of scene.wall) this.tile('', shot, keep);
    for (const [key, tile] of this.tiles) if (!keep.has(key)) { tile.el.remove(); this.tiles.delete(key); }
    const shown = new Set(scene.posts.map(post => post.id));
    for (const [id, caption] of this.captions) if (!shown.has(id)) { caption.el.remove(); this.captions.delete(id); }
    for (const post of scene.posts) {
      let caption = this.captions.get(post.id);
      if (!caption) { const el = document.createElement('div'); el.className = 'sd-cap'; this.el.append(el); this.captions.set(post.id, caption = { el, x: 0, tx: 0, set: false }); }
      render(post.caption, caption.el);
    }
    this.labels.forEach(({ el }, i) => { if (scene.words) render(scene.words[i], el); });
  }
  private tile(post: string, shot: Shot, keep: Set<string>) {
    const key = post + '/' + shot.id, known = this.tiles.get(key);
    keep.add(key);
    if (known) { Object.assign(known, shot); known.dim = shot.dim; known.note = shot.note; known.warn = shot.warn; return; }
    const el = document.createElement('div'), from = post ? this.tiles.get('/' + shot.id) : undefined;
    el.className = 'sd-tile'; el.setAttribute('role', 'button'); el.tabIndex = 0;
    if (shot.words !== undefined) { const words = document.createElement('p'); words.className = 'sd-first'; words.textContent = shot.words; el.append(words); }
    else {
      const img = document.createElement('img');
      img.alt = ''; img.draggable = false; img.decoding = 'async'; img.loading = 'lazy'; img.src = thumb(shot.id);
      img.addEventListener('error', () => { this.missing.add(shot.id); this.gone(el); });
      el.append(img); if (this.missing.has(shot.id)) this.gone(el);
    }
    el.append(document.createElement('i'), document.createElement('em'), document.createElement('s'));
    this.el.append(el);
    // A picture put into a post comes out of the wall, from where it stands there.
    const start = from?.set && from.a > 0 ? { x: from.x, y: from.y, w: from.w, h: from.h, a: 1, set: true } : { x: 0, y: 0, w: 0, h: 0, a: 0, set: false };
    this.tiles.set(key, { ...shot, el, post, ...start, tx: 0, ty: 0, tw: 0, th: 0, ta: 0, tz: 0, row: 0, turn: 0, big: '' });
  }
  private gone(el: HTMLElement) {
    if (el.classList.contains('is-gone')) return;
    el.classList.add('is-gone');
    const words = document.createElement('p'); words.textContent = tr('originalGone'); el.prepend(words);
  }

  /** Where every tile should stand in this scene. */
  place() {
    const scene = this.scene;
    if (!scene) return;
    const { W, H, left, at } = scene, home = at === 'home', images = !scene.article;
    for (const tile of this.tiles.values()) { tile.ta = 0; tile.el.classList.remove('is-told', 'is-timed', 'is-picked'); }
    const aim = (tile: Tile | undefined, x: number, y: number, w: number, h: number, a: number, z: number, row: 0 | 1 | 2 = 0, turn = 0) => { if (tile) Object.assign(tile, { tx: x, ty: y, tw: w, th: h, ta: a, tz: z, row, turn }); };
    // The posts, in one row: those still written on this PC first, then those Civitai has.
    const high = H * .285, top = 146;
    let x = left, drafts = -1, sent = -1;
    for (const post of scene.posts) {
      const boxes = block(post.shots, high);
      if (post.sent && sent < 0) { if (x > left) x += 34; sent = x; }
      if (!post.sent && drafts < 0) drafts = x;
      const caption = this.captions.get(post.id)!, room = Math.max(boxes.width, post.room);
      caption.tx = x; caption.el.style.maxWidth = room + 'px';
      if (home) post.shots.forEach((shot, i) => { const b = boxes.boxes[i], tile = this.tiles.get(post.id + '/' + shot.id); aim(tile, x + b[0], top + b[1], b[2], b[3], shot.dim ? .32 : 1, 2, 1, i); if (shot.video && b[3] > 70) tile!.el.classList.add('is-timed'); });
      x += room + 30;
    }
    this.along.postsEnd = Math.max(0, x - W + 30); this.along.posts = clamp(this.along.posts, 0, this.along.postsEnd);
    [drafts, sent].forEach((at, i) => Object.assign(this.labels[i], { tx: at, y: top - 34, on: home && !!scene.words && at >= 0 }));
    this.captionTop = top + high + 12;
    // The wall: two rows filled evenly.
    const wallTop = this.wallTop(), shown = scene.adding || home && images && scene.wallShown, rows = scene.adding ? 116 : Math.max(70, (H - wallTop - 62 - 12) / 2), ends = [left, left];
    scene.wall.forEach((shot, i) => {
      const row = ends[0] <= ends[1] + 1 ? 0 : 1, tile = this.tiles.get('/' + shot.id)!, w = shot.ratio * rows;
      if (shown) { aim(tile, ends[row], wallTop + row * (rows + 12), w, rows, 1, scene.adding ? 34 : 3, 2, i % 20); if (shot.video || shot.large) tile.el.classList.add('is-timed'); } else aim(tile, ends[row], H + 40, w, rows, 0, 3, 2);
      const picked = scene.picks.get(shot.id);
      if (picked) { tile.el.classList.add('is-picked'); tile.el.querySelector('s')!.textContent = String(picked); }
      ends[row] += w + 12;
    });
    this.along.wallEnd = Math.max(0, Math.max(...ends) - W + 50); this.along.wall = clamp(this.along.wall, 0, this.along.wallEnd);
    if (shown && this.along.wall > this.along.wallEnd - W) this.host.more();
    if (scene.open) this.placeOpen(scene.open, aim);
    for (const tile of this.tiles.values()) this.mark(tile);
  }
  private captionTop = 0;
  wallTop() { const { H, posts, adding } = this.scene!; return adding ? H - 318 : Stage.wall(H, posts.length > 0); }
  /** Where the recent pictures begin on the first page: under the posts, their three lines and the words between. */
  static wall(H: number, posts: boolean) { return posts ? Math.max(H * .6, 146 + H * .285 + 200) : H * .27; }

  /** The width there is for the open post's pictures, left of the words beside them. */
  static room(W: number, left: number) { const side = Math.min(570, W * .3), at = W - side - Math.max(44, W * .052); return { side, at, width: at - left - W * .06 }; }
  private placeOpen(post: StagePost, aim: (tile: Tile | undefined, x: number, y: number, w: number, h: number, a: number, z: number, row?: 0 | 1 | 2, turn?: number) => void) {
    const { at, W, H, left, adding, one } = this.scene!, { width } = Stage.room(W, left), top = 98, bottom = adding ? H - 452 : H - 92;
    const shots = this.order ? this.order.map(id => post.shots.find(shot => shot.id === id)!) : post.shots, tile = (shot: Shot) => this.tiles.get(post.id + '/' + shot.id);
    if (at === 'open') {
      const t = table(shots, width, bottom - top - (shots.length > 1 ? 0 : 20)), ox = left + (shots.length > 1 ? 0 : (width - t.width) / 2), oy = top + Math.max(0, (bottom - top - t.height) / 2);
      shots.forEach((shot, i) => { const b = t.boxes[i], one = tile(shot); if (one !== this.held) aim(one, ox + b[0], oy + b[1], b[2], b[3], shot.dim ? .4 : 1, 10, 0, i); one?.el.classList.add('is-told'); if (shot.video) one?.el.classList.add('is-timed'); });
      this.box = { x: ox, y: oy, w: t.width, h: t.height }; this.boxes = t.boxes;
    } else if (at === 'one') {
      const big = shots.find(shot => shot.id === one) || shots[0], high = bottom - top - 92, h = Math.min(high, width / big.ratio), sum = shots.reduce((total, shot) => total + shot.ratio * 62 + 6, 0), strip = 62 * Math.min(1, width / sum);
      let x = left;
      shots.forEach((shot, i) => { if (shot !== big) aim(tile(shot), x, bottom - 66, shot.ratio * strip, strip, .6, 10, 0, i); x += shot.ratio * strip + 6; });
      aim(tile(big), left + (width - h * big.ratio) / 2, top + (high - h) / 2, h * big.ratio, h, 1, 20);
    } else if (at === 'look') {
      // Between the words on both sides (styles.ts .sd-stay, .sd-goes: 21% of the width each).
      const from = left + W * .22 + 36, to = W * .79 - 96, most = Math.min(820, to - from), cards = shots.length ? shots : [];
      let h = H * .46, b = block(cards, h, 4);
      if (b.width > most) { h *= most / b.width; b = block(cards, h, 4); }
      const x = (from + to - b.width) / 2, y = Math.max(110, H * .43 - h / 2);
      shots.forEach((shot, i) => aim(tile(shot), x + b.boxes[i][0], y + b.boxes[i][1], b.boxes[i][2], b.boxes[i][3], shot.dim ? .25 : 1, 20, 0, i));
      this.box = { x, y, w: b.width, h };
    }
  }
  private boxes: Box[] = [];

  /** What a tile says: its length, its note, its number in the new post, its name for a screen reader. */
  private mark(tile: Tile) {
    const { el } = tile, scene = this.scene!, open = !!scene.open && tile.post === scene.open.id;
    el.querySelector('i')!.textContent = [tile.large && '4K', tile.video && '▶ ' + tile.video].filter(Boolean).join(' · ');
    const em = el.querySelector('em')!, note = open && scene.at === 'open' ? tile.note || '' : '', warn = open && scene.at === 'open' ? tile.warn || '' : '';
    if (em.dataset.said !== note + '|' + warn) { em.dataset.said = note + '|' + warn; em.textContent = note; if (warn) { const u = document.createElement('u'); u.textContent = warn; em.append(note ? ' · ' : '', u); } }
    const picked = scene.picks.get(tile.id), first = tile.turn === 0, reach = tile.ta > 0 && (tile.row !== 1 || first) && !(open && (scene.at === 'look' || !scene.pressable));
    el.setAttribute('aria-label', tile.label + (tile.large ? ' · 4K' : '') + (picked && !tile.post ? ' · ' + picked : ''));
    if (!tile.post) el.setAttribute('aria-pressed', String(!!picked));
    el.tabIndex = reach ? 0 : -1;
    // Large, a tile shows the original itself; a video on its own plays.
    const alone = scene.at === 'one' ? scene.one === tile.id : scene.at === 'open' && scene.open!.shots.length === 1;
    const want = !open || tile.words !== undefined || this.missing.has(tile.id) ? '' : tile.video ? alone ? 'video' : '' : ['open', 'one'].includes(scene.at) && tile.th > 300 ? 'img' : '';
    if (want === tile.big) return;
    el.querySelector('.sd-big')?.remove(); tile.big = want;
    if (!want) return;
    const big = document.createElement(want) as HTMLImageElement | HTMLVideoElement;
    big.className = 'sd-big';
    if (big instanceof HTMLVideoElement) { Object.assign(big, { controls: true, playsInline: true, preload: 'metadata' }); big.addEventListener('loadeddata', () => big.classList.add('is-on')); }
    else { big.alt = ''; big.draggable = false; big.addEventListener('load', () => big.classList.add('is-on')); }
    big.src = file(tile.id); el.querySelector('img')?.after(big);
  }

  private step(dt: number): boolean {
    const scene = this.scene!, now = motionReduced() || document.hidden, home = scene.at === 'home';
    let live = false;
    for (const tile of this.tiles.values()) {
      const x = tile.tx - (tile.row === 1 ? this.along.posts : tile.row === 2 ? this.along.wall : 0);
      if (!tile.set) { if (!tile.ta) { this.hide(tile); continue; } Object.assign(tile, { set: true, x, y: tile.ty + 36, w: tile.tw, h: tile.th }); }
      const go = now || tile === this.held ? 1 : 1 - Math.exp(-dt * (11 - Math.min(tile.turn, 19) * .22));
      const to = (name: 'x' | 'y' | 'w' | 'h', aim: number) => { const by = aim - tile[name]; if (Math.abs(by) < .15) tile[name] = aim; else { tile[name] += by * go; live = true; } };
      to('x', x); to('y', tile.ty); to('w', tile.tw); to('h', tile.th);
      const aim = home && this.pointed && tile.post && tile.post !== this.pointed ? tile.ta * .42 : tile.ta, by = aim - tile.a;
      if (now || Math.abs(by) < .004) tile.a = aim; else { tile.a += by * (1 - Math.exp(-dt * 9)); live = true; }
      if (!(tile.a > .004 && tile.x < scene.W + 30 && tile.x + tile.w > -30)) { this.hide(tile); continue; }
      const { style } = tile.el;
      style.visibility = ''; style.width = tile.w.toFixed(1) + 'px'; style.height = tile.h.toFixed(1) + 'px'; style.transform = `translate(${tile.x.toFixed(2)}px,${tile.y.toFixed(2)}px)`;
      style.opacity = tile.a.toFixed(3); style.zIndex = String(tile === this.held ? 90 : tile.tz); style.pointerEvents = tile.ta ? '' : 'none';
    }
    const glide = (part: { x: number; tx: number; set: boolean }) => { const aim = part.tx - this.along.posts, by = aim - part.x; if (now || !part.set || Math.abs(by) < .3) part.x = aim; else { part.x += by * (1 - Math.exp(-dt * 11)); live = true; } part.set = true; return part.x.toFixed(1); };
    for (const [id, caption] of this.captions) {
      caption.el.style.transform = `translate(${glide(caption)}px,${this.captionTop.toFixed(1)}px)`;
      caption.el.style.opacity = home ? this.pointed && this.pointed !== id ? '.35' : '1' : '0'; caption.el.inert = !home;
    }
    for (const label of this.labels) { label.el.style.opacity = label.on ? '1' : '0'; label.el.style.transform = `translate(${label.on ? glide(label) : 0}px,${label.y.toFixed(1)}px)`; }
    return live;
  }
  private hide(tile: Tile) { tile.el.style.visibility = 'hidden'; }
  private draw = (now: number) => { this.frame = 0; const dt = clamp((now - this.last) / 1000, .001, .04); this.last = now; if (this.step(dt)) this.wake(); };
  private wake() {
    if (!this.scene) return;
    // A hidden page draws no frames: everything stands where it should at once.
    if (document.hidden) { this.step(1); return; }
    if (!this.frame) { this.last = performance.now(); this.frame = requestAnimationFrame(this.draw); }
  }

  /** The page takes the colours of the picture that is looked at. */
  light(id: string) {
    if (!id || id === this.lit || this.missing.has(id)) return;
    this.lit = id;
    const next = [...this.glow.children].find(one => !one.classList.contains('is-on')) as HTMLElement;
    next.style.backgroundImage = `url("${thumb(id)}")`;
    for (const one of this.glow.children) one.classList.toggle('is-on', one === next);
  }

  private tileOf(event: Event) { const el = (event.target as Element | null)?.closest?.('.sd-tile'); if (el) for (const tile of this.tiles.values()) if (tile.el === el) return tile; return null; }
  private over = (event: PointerEvent) => {
    if (this.scene?.at !== 'home' || this.down?.on) return;
    const tile = this.tileOf(event), post = tile?.post || '';
    if (post !== this.pointed) { this.pointed = post; this.wake(); }
    if (tile && tile.words === undefined) this.light(tile.id);
  };
  private out = (event: PointerEvent) => { if (this.pointed && !(event.relatedTarget as Element | null)?.closest?.('.sd-tile')) { this.pointed = ''; this.wake(); } };
  /** Page pixels per unit of the stage. */
  private unit() { return this.el.getBoundingClientRect().width / this.scene!.W || 1; }
  private onPosts(y: number) { const scene = this.scene!; return !scene.adding && scene.at === 'home' && scene.posts.length > 0 && y < this.wallTop() - 100; }
  /** The wheel moves the row it is over. */
  wheel(event: WheelEvent) {
    const scene = this.scene;
    if (!scene || scene.article || !(scene.at === 'home' || scene.adding)) return;
    const y = (event.clientY - this.el.getBoundingClientRect().top) / this.unit(), by = (event.deltaY + event.deltaX) * (event.deltaMode ? 40 : 1) * 1.4;
    if (this.onPosts(y)) this.along.posts = clamp(this.along.posts + by, 0, this.along.postsEnd); else this.toWall(this.along.wall + by);
    this.wake();
  }
  /** The wall stands at its newest picture. */
  get atNewest() { return this.along.wall < 1; }
  toNewest() { this.along.wall = 0; }
  private toWall(to: number) { this.along.wall = clamp(to, 0, this.along.wallEnd); if (this.along.wall > this.along.wallEnd - this.scene!.W) this.host.more(); }
  private reveal(tile: Tile) {
    const name = tile.row === 1 ? 'posts' : 'wall', end = this.along[tile.row === 1 ? 'postsEnd' : 'wallEnd'], { W, left } = this.scene!, x = tile.tx - this.along[name];
    if (x < left || x + tile.tw > W - 40) { this.along[name] = clamp(tile.tx - (x < left ? left : W - 40 - tile.tw), 0, end); this.wake(); }
  }
  private act(tile: Tile) {
    const { at, open, pressable, adding } = this.scene!;
    if (!tile.post) this.host.press('wall', '', tile.id);
    else if (at === 'home') this.host.press('post', tile.post, tile.id);
    else if (pressable && !adding && tile.post === open?.id && (at === 'open' || at === 'one')) this.host.press('picture', tile.post, tile.id);
  }
  private key = (event: KeyboardEvent) => {
    const tile = this.tileOf(event);
    if (!tile || event.target !== tile.el || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault(); this.act(tile);
  };
  private press = (event: PointerEvent) => {
    if (event.button || (event.target as Element).closest('button, a, video')) return;
    const box = this.el.getBoundingClientRect(), unit = this.unit(), posts = this.onPosts((event.clientY - box.top) / unit);
    this.down = { x: event.clientX, y: event.clientY, tile: this.tileOf(event), on: false, posts, from: posts ? this.along.posts : this.along.wall, ox: 0, oy: 0 };
    addEventListener('pointermove', this.move); addEventListener('pointerup', this.up); addEventListener('pointercancel', this.drop);
  };
  private move = (event: PointerEvent) => {
    const down = this.down, scene = this.scene!;
    if (!down) return;
    const unit = this.unit(), dx = (event.clientX - down.x) / unit, dy = (event.clientY - down.y) / unit;
    if (!down.on && Math.hypot(dx, dy) < 6) return;
    down.on = true;
    const tile = down.tile;
    if (scene.at === 'home' || scene.adding && !tile?.post) {
      if (down.posts) this.along.posts = clamp(down.from - dx * 1.2, 0, this.along.postsEnd); else this.toWall(down.from - dx * 1.2);
      this.wake(); return;
    }
    if (scene.at !== 'open' || !scene.movable || !tile || tile.post !== scene.open?.id || scene.open.shots.length < 2) return;
    if (!this.held) { this.held = tile; down.ox = tile.x; down.oy = tile.y; tile.el.classList.add('is-held'); this.order = scene.open.shots.map(shot => shot.id); }
    tile.tx = down.ox + dx; tile.ty = down.oy + dy;
    const cx = tile.tx + tile.w / 2 - this.box.x, cy = tile.ty + tile.h / 2 - this.box.y, order = this.order!, from = order.indexOf(tile.id);
    let near = from, least = Infinity;
    this.boxes.forEach((b, i) => { const far = Math.hypot(b[0] + b[2] / 2 - cx, b[1] + b[3] / 2 - cy); if (far < least) { least = far; near = i; } });
    if (near !== from) { order.splice(from, 1); order.splice(near, 0, tile.id); this.place(); tile.ta = 1; }
    this.wake();
  };
  private up = () => {
    const down = this.down, order = this.order, moved = !!this.held;
    this.drop();
    if (moved && order) { this.host.order(order); return; }
    if (down && !down.on && down.tile) this.act(down.tile);
  };
  private drop = () => {
    removeEventListener('pointermove', this.move); removeEventListener('pointerup', this.up); removeEventListener('pointercancel', this.drop);
    this.down = null; this.held?.el.classList.remove('is-held');
    if (this.held) { this.held = null; this.order = null; this.place(); this.wake(); }
  };
}
