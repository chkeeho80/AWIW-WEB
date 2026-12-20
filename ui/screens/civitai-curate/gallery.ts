// The moving part of Curate (the old gallery, src/civitai-curate-gallery.js, moved as it was): pictures hung in a row
// (walk), the same pictures stepped back onto one wall (wall), and the places standing side by side (street). The screen
// owns what is shown; this places and moves it on DOM it draws once, writing each node's transform every frame (one
// requestAnimationFrame at a time), never by redrawing the screen. With the app's "reduce motion" on, a step lands at once.
import { motionReduced } from '../../parts/base.ts';
import type { CurateImage } from '../../data/civitai-types.ts';
import { Glow } from './glow.ts';
import { clamp, DRAG_START, dragSteps, easeStep, fit, hallSize, streetStand, thumbnailUrl, walkStand, wallPlan, WHEEL_GAP } from './view.ts';

export type Level = 'walk' | 'wall' | 'street';
/** A place in the street: up to 9 thumbnails, and the picture whose colours light the room in front of it. */
export type Place = { key: string; name: string; sub: string; mine?: boolean; thumbs: string[]; light: { id: number | string; previewUrl?: string | null } | null };
type GalleryState = { level: Level; images: CurateImage[]; at: number | null; about: boolean; places: Place[]; streetAt: string; setKey: string };
type GalleryEvents = {
  /** The walk came to rest at this picture. */ walk(id: number): void;
  /** A picture was pressed; centred = it was the one in front (walk). */ picture(id: number, centred: boolean): void;
  /** The street came to rest at this place. */ street(key: string): void;
  /** A place was pressed; centred = it was the one in front. */ place(key: string, centred: boolean): void;
  /** Four pictures or fewer are left ahead, or the wall was scrolled within 500 px of its end. */ nearEnd(): void;
  label(): string;
};

const set = (node: HTMLElement, name: string, value: string) => { if (node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value); };

export class Gallery {
  private stage: HTMLElement | null = null;
  private strip!: HTMLElement; private street!: HTMLElement; private spacer!: HTMLElement; private cap!: HTMLElement; private count!: HTMLElement;
  private glow!: Glow;
  private controller: AbortController | null = null; private observer: ResizeObserver | null = null;
  private raf = 0; private timers = new Set<ReturnType<typeof setTimeout>>();
  private level: Level | '' = 'walk'; private about = false; private images: CurateImage[] = []; private places: Place[] = []; private setKey = '';
  private pos = 0; private target = 0; private spos = 0; private starget = 0; private wheelAt = 0;
  private drag: { x: number; from: number } | null = null; private dragged = false; private centre: number | null = null;
  private pics = new Map<number, HTMLButtonElement>(); private halls = new Map<string, HTMLButtonElement>();
  private on: GalleryEvents;
  constructor(on: GalleryEvents) { this.on = on; }

  private size() { return { w: this.stage?.clientWidth || 1, h: this.stage?.clientHeight || 1 }; }
  private later(run: () => void, ms: number) { const id = setTimeout(() => { this.timers.delete(id); run(); }, ms); this.timers.add(id); }

  private attach(element: HTMLElement) {
    this.detach(); this.stage = element; this.controller = new AbortController();
    const options = { signal: this.controller.signal }, doc = element.ownerDocument;
    element.innerHTML = '<div class="cg-glow cg-glow-a"></div><div class="cg-glow cg-glow-b"></div><div class="cg-street"></div><div class="cg-strip"><div class="cg-spacer"></div></div><div class="cg-floor"></div><div class="cg-veil cg-veil-top"></div><div class="cg-veil cg-veil-bottom"></div><div class="cg-cap"><strong></strong><small></small><span class="cg-dots"><i hidden></i><i hidden></i><i hidden></i><i hidden></i></span></div><div class="cg-count"></div>';
    const [a, b] = element.querySelectorAll<HTMLElement>('.cg-glow');
    this.street = element.querySelector('.cg-street')!; this.strip = element.querySelector('.cg-strip')!; this.spacer = element.querySelector('.cg-spacer')!;
    this.cap = element.querySelector('.cg-cap')!; this.count = element.querySelector('.cg-count')!;
    this.glow = new Glow(a, b, () => [...this.cap.querySelectorAll('i')]);
    element.addEventListener('wheel', event => {
      if (this.level === 'wall') return;
      const now = Date.now(); if (now - this.wheelAt < WHEEL_GAP) return; this.wheelAt = now;
      this.step(event.deltaY > 0 || event.deltaX > 0 ? 1 : -1);
    }, { ...options, passive: true });
    this.strip.addEventListener('scroll', () => { if (this.level === 'wall' && this.strip.scrollTop + this.strip.clientHeight > this.strip.scrollHeight - 500) this.on.nearEnd(); }, { ...options, passive: true });
    element.addEventListener('pointerdown', event => { if (event.button !== 0) return; this.dragged = false; this.drag = { x: event.clientX, from: this.level === 'street' ? this.starget : this.target }; }, options);
    doc.addEventListener('pointermove', event => {
      if (!this.drag || this.level === 'wall') return;
      const dx = event.clientX - this.drag.x; if (Math.abs(dx) < DRAG_START) return; this.dragged = true;
      const { w } = this.size();
      if (this.level === 'street') this.starget = clamp(this.drag.from - dragSteps(dx, w, true), 0, Math.max(0, this.places.length - 1));
      else this.target = clamp(this.drag.from - dragSteps(dx, w, false), 0, Math.max(0, this.images.length - 1));
      this.kick();
    }, options);
    doc.addEventListener('pointerup', () => {
      if (!this.drag) return; this.drag = null; if (!this.dragged) return;
      this.target = Math.round(this.target); this.starget = Math.round(this.starget); this.kick(); this.announce();
      this.later(() => { this.dragged = false; }, 0);
    }, options);
    element.addEventListener('click', event => {
      if (this.dragged) return;
      const from = event.target as Element, pic = from.closest<HTMLElement>('.cg-pic'), hall = from.closest<HTMLElement>('.cg-hall');
      if (pic) { const id = Number(pic.dataset.id), index = this.images.findIndex(image => image.id === id); this.on.picture(id, this.level === 'walk' && index === Math.round(this.target)); }
      else if (hall) { const index = this.places.findIndex(place => place.key === hall.dataset.key); this.on.place(hall.dataset.key!, index === Math.round(this.starget)); }
    }, options);
    this.observer = new ResizeObserver(() => this.layout()); this.observer.observe(element);
  }
  /** Stops everything (leaving the screen): listeners, the frame loop, timers. */
  detach() {
    if (!this.stage) return;
    this.controller?.abort(); this.observer?.disconnect(); this.observer = null;
    cancelAnimationFrame(this.raf); this.raf = 0;
    for (const id of this.timers) clearTimeout(id); this.timers.clear();
    this.pics.clear(); this.halls.clear(); this.stage = null; this.centre = null; this.drag = null;
  }
  get running() { return { frame: this.raf !== 0, timers: this.timers.size }; }

  private announce() {
    if (this.level === 'street') { const place = this.places[Math.round(this.starget)]; if (place) this.on.street(place.key); return; }
    const image = this.images[Math.round(this.target)]; if (image) this.on.walk(image.id);
    if (this.images.length - Math.round(this.target) <= 4) this.on.nearEnd();
  }
  /** One picture (walk) or place (street) on, -1 back; false at an end or on the wall. */
  step(direction: number) {
    if (!this.stage || this.level === 'wall') return false;
    if (this.level === 'street') { const next = clamp(Math.round(this.starget) + direction, 0, Math.max(0, this.places.length - 1)); if (next === Math.round(this.starget)) return false; this.starget = next; }
    else { const next = clamp(Math.round(this.target) + direction, 0, Math.max(0, this.images.length - 1)); if (next === Math.round(this.target)) return false; this.target = next; }
    this.kick(); this.announce(); return true;
  }

  private reconcilePictures() {
    const doc = this.stage!.ownerDocument, wanted = new Set(this.images.map(image => image.id));
    for (const [id, node] of this.pics) if (!wanted.has(id)) { node.remove(); this.pics.delete(id); }
    for (const image of this.images) {
      if (this.pics.has(image.id)) continue;
      const node = doc.createElement('button'), small = thumbnailUrl(image.previewUrl) || image.previewUrl || '';
      node.type = 'button'; node.className = 'cg-pic'; node.dataset.id = String(image.id);
      node.setAttribute('aria-label', `${this.on.label()} ${image.username || 'Civitai'}`);
      const picture = doc.createElement('img'); picture.alt = ''; picture.decoding = 'async'; picture.draggable = false;
      if (small) picture.src = small;
      const reflection = doc.createElement('span'); reflection.className = 'cg-refl';
      if (small) reflection.style.backgroundImage = `url("${small}")`;
      node.append(picture, reflection); this.strip.append(node); this.pics.set(image.id, node);
    }
  }
  private reconcilePlaces() {
    const doc = this.stage!.ownerDocument, wanted = new Set(this.places.map(place => place.key));
    for (const [key, node] of this.halls) if (!wanted.has(key)) { node.remove(); this.halls.delete(key); }
    for (const place of this.places) {
      let node = this.halls.get(place.key);
      if (!node) {
        node = doc.createElement('button'); node.type = 'button'; node.className = 'cg-hall'; node.dataset.key = place.key;
        node.append(doc.createElement('span'), doc.createElement('strong'), doc.createElement('small'));
        node.firstElementChild!.className = 'cg-hall-grid';
        this.street.append(node); this.halls.set(place.key, node);
      }
      const signature = place.thumbs.join('|'), grid = node.firstElementChild as HTMLElement;
      if (node.dataset.thumbs !== signature) {
        node.dataset.thumbs = signature;
        grid.replaceChildren(...Array.from({ length: 9 }, (_, index) => {
          const cell = doc.createElement('span'), url = place.thumbs[index];
          if (url) { const img = doc.createElement('img'); Object.assign(img, { src: url, alt: '', loading: 'lazy', decoding: 'async', draggable: false }); cell.append(img); }
          return cell;
        }));
      }
      const [title, sub] = [node.children[1], node.children[2]];
      if (title.textContent !== place.name) title.textContent = place.name;
      if (sub.textContent !== place.sub) sub.textContent = place.sub;
      node.classList.toggle('is-mine', Boolean(place.mine));
    }
  }

  private layout(offset = 0) {
    if (!this.stage) return;
    const { w, h } = this.size();
    if (this.level === 'street') {
      const { width, grid } = hallSize(w, h);
      this.places.forEach((place, index) => {
        const node = this.halls.get(place.key); if (!node) return;
        const d = index - this.spos, stand = streetStand(d, w);
        node.style.width = width + 'px'; node.style.marginLeft = -width / 2 + 'px'; node.style.marginTop = -(grid + 80) / 2 + 'px';
        (node.firstElementChild as HTMLElement).style.height = grid + 'px';
        node.style.zIndex = String(stand.z); node.style.opacity = String(stand.opacity); node.style.visibility = stand.opacity <= 0 ? 'hidden' : '';
        set(node, '--dim', String(stand.dim)); node.style.transform = stand.transform;
        node.classList.toggle('is-centre', Math.round(this.spos) === index); node.tabIndex = Math.round(this.spos) === index ? 0 : -1;
      });
      const at = clamp(Math.round(this.spos), 0, Math.max(0, this.places.length - 1)), place = this.places[at];
      this.count.textContent = this.places.length ? `${at + 1} / ${this.places.length}` : '';
      if (place?.light) this.glow.light('place:' + place.key + ':' + place.light.id, place.light, true);
      return;
    }
    if (this.level === 'wall') {
      const { plan, height } = wallPlan(this.images, w, h);
      this.spacer.style.height = height + 'px';
      this.images.forEach((image, index) => {
        const node = this.pics.get(image.id), g = plan[index]; if (!node || !g) return;
        node.style.width = g.w + 'px'; node.style.height = g.h + 'px'; node.style.marginLeft = -g.w / 2 + 'px'; node.style.marginTop = -g.h / 2 + 'px';
        node.style.opacity = '1'; node.style.visibility = ''; node.style.zIndex = '1'; set(node, '--dim', '0'); node.tabIndex = 0;
        node.style.transform = `translate(${g.x - w / 2}px,${g.y - h * .46 + offset}px)`;
      });
      this.count.textContent = this.images.length ? String(this.images.length) : '';
      return;
    }
    this.spacer.style.height = '0px';
    const at = clamp(Math.round(this.pos), 0, Math.max(0, this.images.length - 1)), centreWidth = this.images[at] ? fit(this.images[at], w, h)[0] : 0;
    this.images.forEach((image, index) => {
      const node = this.pics.get(image.id); if (!node) return;
      const stand = walkStand(image, index - this.pos, centreWidth, w, h, this.about, offset);
      node.style.width = stand.w + 'px'; node.style.height = stand.h + 'px'; node.style.marginLeft = -stand.w / 2 + 'px'; node.style.marginTop = -stand.h / 2 + 'px';
      node.style.zIndex = String(stand.z); node.style.opacity = String(stand.opacity); node.style.visibility = stand.opacity <= 0 ? 'hidden' : '';
      set(node, '--dim', String(stand.dim)); node.tabIndex = index === at ? 0 : -1;
      node.style.transform = stand.transform;
    });
    const image = this.images[at];
    this.count.textContent = this.images.length ? `${at + 1} / ${this.images.length}` : '';
    if (this.centre !== (image?.id ?? null)) {
      this.centre = image?.id ?? null;
      this.cap.firstElementChild!.textContent = image?.username || (image ? 'Civitai' : '');
      this.cap.children[1].textContent = image ? [(image.createdAt || '').slice(0, 10), (image.width || 0) > 0 && (image.height || 0) > 0 ? `${image.width} × ${image.height}` : ''].filter(Boolean).join(' · ') : '';
      for (const dot of this.cap.querySelectorAll('i')) dot.hidden = true;
    }
    if (image) this.glow.light('image:' + image.id, image, false);
  }
  // The large file replaces the small one only once the walk has come to rest; decoded aside first (old G:210-226).
  private sharpen() {
    if (this.level !== 'walk') return;
    const at = Math.round(this.pos);
    for (const index of [at, at + 1, at - 1]) {
      const image = this.images[index], node = image && this.pics.get(image.id), picture = node?.firstElementChild as HTMLImageElement | undefined;
      if (!picture || !node || node.dataset.full || !image.previewUrl) continue;
      node.dataset.full = '1';
      if (picture.getAttribute('src') === image.previewUrl) continue;
      const large = new Image(), url = image.previewUrl; large.decoding = 'async';
      large.onload = () => { const swap = () => { if (picture.isConnected) picture.src = url; }; large.decode().then(swap, swap); };
      large.onerror = () => { delete node.dataset.full; };
      large.src = url;
    }
  }
  private kick() {
    if (!this.stage || this.raf) return;
    let last = 0;
    const frame = (now: number) => {
      this.raf = 0; if (!this.stage) return;
      // With "reduce motion" a step lands at once; otherwise the same time whatever the frame rate.
      const k = motionReduced() ? 1 : easeStep(last ? now - last : 16.7); last = now;
      const d = this.target - this.pos, e = this.starget - this.spos; let moving = false;
      if (Math.abs(d) > .002 && k < 1) { this.pos += d * k; moving = true; } else this.pos = this.target;
      if (Math.abs(e) > .002 && k < 1) { this.spos += e * k; moving = true; } else this.spos = this.starget;
      this.stage.classList.toggle('is-moving', moving); this.layout();
      if (moving) this.raf = requestAnimationFrame(frame); else this.sharpen();
    };
    this.raf = requestAnimationFrame(frame);
  }

  sync(stage: HTMLElement | null, next: GalleryState) {
    if (!stage) { this.detach(); return; }
    if (stage !== this.stage) { this.attach(stage); this.level = ''; this.setKey = ''; }
    const previous = this.level, changedSet = next.setKey !== this.setKey, root = this.stage!;
    this.images = next.images; this.places = next.places; this.about = next.about; this.setKey = next.setKey;
    this.reconcilePictures(); this.reconcilePlaces();
    const index = Math.max(0, this.images.findIndex(image => image.id === next.at));
    const placeIndex = Math.max(0, this.places.findIndex(place => place.key === next.streetAt));
    if (previous !== next.level) {
      // Leaving the wall: every picture stays where it is on screen while the scrolled wall goes back to the top, then travels from there.
      if (previous === 'wall' && this.strip.scrollTop) { const scrolled = this.strip.scrollTop; root.classList.add('is-moving'); this.layout(-scrolled); this.strip.scrollTop = 0; void root.offsetWidth; }
      this.level = next.level; root.dataset.level = next.level; root.classList.remove('is-moving');
      if (next.level === 'walk') { this.pos = this.target = index; this.centre = null; }
      if (next.level === 'street') { this.spos = this.starget = placeIndex; this.glow.reset(); }
      if (next.level === 'wall') { this.strip.scrollTop = 0; this.centre = null; }
    }
    root.dataset.about = String(this.about);
    if (changedSet || !this.drag && Math.round(this.target) !== index) { this.target = index; if (changedSet || this.level !== 'walk') this.pos = index; }
    if (!this.drag && Math.round(this.starget) !== placeIndex) { this.starget = placeIndex; if (this.level !== 'street') this.spos = placeIndex; }
    this.layout(); this.kick();
    if (this.level === 'wall' && previous !== 'wall') {
      const node = this.images[index] && this.pics.get(this.images[index].id);
      this.later(() => { if (this.stage && this.level === 'wall' && node?.isConnected) node.scrollIntoView({ block: 'nearest', behavior: motionReduced() ? 'auto' : 'smooth' }); }, 750);
    }
  }
}
