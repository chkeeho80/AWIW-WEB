// What the rooms of its home (today, lists, looks, days) have from the page around them, and the pictures it holds out.
import { html } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { mediaFile, thumbnail } from '../../data/reminique.js';
import type { Work } from '../../data/ask-star.ts';
import { address } from '../../parts/work-words.ts';
import type { GreatStar } from './great-star.ts';

export type Way = 'today' | 'me' | 'look' | 'you' | 'us';
export type Draw = () => unknown;
/** A place in units: x, y, and how wide and high. */
export type Place = readonly [x: number, y: number, w?: number, h?: number];
export interface Nest {
  readonly star: GreatStar; readonly tall: boolean; readonly signal: AbortSignal;
  /** What is there goes back into the star, and this comes out of it. False when something else was asked for meanwhile. */
  show(draw: Draw | null): Promise<boolean>;
  /** What came in since comes out of the star as well. */
  redraw(): void;
  place(wide: Place, tall: Place): string;
  /** What is said there is said anew: it comes out of the star again. */
  fresh(): void;
  /** These go back into it. */
  away(what: string): void;
  settled(): Promise<unknown>;
  focus(what: string): void;
  canvases(): Iterable<HTMLCanvasElement>;
  /** The picture beside a list; nothing takes it away. */
  beside(id?: string): void;
  say(text: string, ms?: number): void;
  here(way: Way): boolean;
  talk(): void;
}
/** A picture that is here: its number, and how wide it is for its height. */
export type Held = { id: string; ratio: number };
const held = new Map<string, Promise<Held | undefined>>();
export const hold = (id?: string) => { if (!id) return Promise.resolve(undefined); let one = held.get(id); if (!one) held.set(id, one = (async () => { const image = new Image(); image.src = thumbnail(id); try { await image.decode(); return { id, ratio: image.naturalWidth / image.naturalHeight || 1 }; } catch { return undefined; } })()); return one; };

const BOXES = { land: [[830, 60, 1120, 640], [110, 670, 860, 480]], even: [[1120, 30, 690, 690], [280, 655, 520, 520]], high: [[1340, 20, 540, 900], [310, 655, 460, 590]] } as const;
const ASIDE = { land: [[1430, 300, 460, 260], [560, 700, 480, 270]], even: [[1440, 240, 440, 440], [640, 690, 400, 400]], high: [[1450, 120, 430, 720], [690, 680, 340, 560]] } as const;
/** `aside`: beside a list, smaller. `to`: where a press leads. */
export function picture(nest: Nest, { id, ratio }: Held, aside = false, to = '#assets/images?asset=' + encodeURIComponent(id)) {
  const kind = ratio > 1.15 ? 'land' : ratio < .87 ? 'high' : 'even', [wide, tall] = (aside ? ASIDE : BOXES)[kind];
  return html`<a class="o pic ${kind}" ?data-aside=${aside} style=${nest.place(wide, tall)} href=${to} aria-label=${koEn('작품 보기', 'See this work')} data-picture=${id}><img alt="" src=${thumbnail(id)}></a>`;
}
export const linkOf = (work?: Work) => work && address(work);
/** As it was made, over its small picture: a film plays. */
export async function sharpen(frame: HTMLElement, signal: AbortSignal) {
  const { picture: id } = frame.dataset, image = new Image(); if (!id || frame.dataset.sharp) return; frame.dataset.sharp = 'on'; image.alt = ''; image.src = mediaFile(id);
  try { await image.decode(); if (!signal.aborted) frame.append(image); } catch {
    if (signal.aborted || !frame.isConnected) return; const film = document.createElement('video'); film.muted = film.loop = film.playsInline = film.autoplay = true; film.addEventListener('error', () => film.remove()); film.addEventListener('playing', () => film.classList.add('on'), { once: true }); film.src = mediaFile(id); frame.append(film);
  }
}

export const plain = (text: string) => text.replace(/[[\]]/g, '').replace(/^\*/, '');
/** About how wide words stand, in letters of Hangul. */
export const width = (text: string) => [...text].reduce((sum, letter) => sum + (/[ᄀ-힣]/.test(letter) ? 1 : .56), 0);
/** Large words: as large as the longest of their lines lets them be. */
export function large(lines: string[], style: string, tone = '') {
  const long = Math.max(...lines.map(width));
  return html`<p class="o at big ${long > 24 ? 'low' : long > 17 ? 'mid' : ''} ${tone}" style=${style}>${lines.map(line => html`<span>${line}</span>`)}</p>`;
}
export type Act = { label: string; run: () => void; go?: boolean };
export const acts = (rows: Act[], style: string) => html`<div class="o at acts" style=${style}>${rows.map(({ label, run, go }) => html`<button type="button" ?data-go=${go} @click=${run}>${label}</button>`)}</div>`;
export const small = (text: string, style: string) => html`<p class="o at small" style=${style}>${text}</p>`;
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
export const daysAgo = (at: number) => Math.round((midnight(Date.now()) - midnight(at)) / 86_400_000);
export const dated = (at: number) => daysAgo(at) < 1 ? koEn('오늘', 'Today') as string : daysAgo(at) < 2 ? koEn('어제', 'Yesterday') as string : new Date(at).toLocaleDateString(koEn('ko', 'en') as string, { ...new Date(at).getFullYear() === new Date().getFullYear() || daysAgo(at) < 90 ? {} : { year: 'numeric' }, month: 'long', day: 'numeric' });
/** Written down for them in Create. */
export const makeIt = (words: string) => { location.hash = `#composer/${/영상|비디오|필름|video|film|clip/i.test(words) ? 'video' : 'image'}?newWork=1&idea=` + encodeURIComponent(words); };
