// What is said to the star, and what the AI is given of the screen with it.
import { keepChoice } from '../../shared/app-choices.js';
import { getLocale } from '../../shared/i18n.js';
import { memoryData } from './reminique.js';
import type { Earlier } from './image-assistance.ts';

/** The parts of a screen the star looks at together with the person. Each can be left out. */
export type Part = 'words' | 'picture' | 'values' | 'found';
export type Values = { model?: string; size?: string; seconds?: number; steps?: number; cfg?: number; loras?: { name: string; strength: number }[] };
export type Seen = { words?: string; values?: Values; picture?: string };
export type Change = { what: 'words'; from: string; to: string } | { what: 'lora'; from: string; was: number; to: number } | { what: 'steps' | 'cfg'; was: number; to: number };
type Found = { status: 'ready' | 'paused' | 'busy'; items: Earlier[]; near: Earlier[]; otherDay?: boolean };
export type Work = { kind: string; id: string };
/** `kept`: what it will remember, with the words of the message it is from. `hush`: they want it to be still, or to speak up again. */
export type Reply = { lines: string[]; show: { id: string; work?: Work }[]; spot?: string; changes: Change[]; kept: { n: number; short: string; words?: string }[]; hush?: 'now' | 'until' | 'lively' };
const KEY = 'awiw.star.unseen', PARTS: Part[] = ['words', 'picture', 'values', 'found'], MOST = 12;

export class StarTalk {
  readonly #off: Set<Part>;
  /** The connected AI that answers; `id` is empty while there is none. */
  brain = { met: false, id: '', name: '' };
  constructor() {
    let off: Part[] = [];
    try { off = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { /* Everything is on. */ }
    this.#off = new Set(PARTS.filter(part => off.includes(part)));
  }
  sees(part: Part) { return !this.#off.has(part); }
  turn(part: Part) { if (!this.#off.delete(part)) this.#off.add(part); try { keepChoice(localStorage, KEY, JSON.stringify([...this.#off])); } catch { /* Kept for this visit. */ } }
  /** The first search is slow while the comparing model sleeps: calling the star wakes it. */
  wake() { void memoryData.earlierWorks({ soon: true }).catch(() => {}); }
  async meet(signal: AbortSignal, force = false) {
    const { kind, provider, name } = await memoryData.brain(force, signal);
    this.brain = { met: true, id: kind === 'paid' ? provider : '', name: kind === 'paid' ? name : '' };
  }
  /** The pictures it means, on this PC only. What is said while something is being made waits a little for its turn. */
  async find(question: string, words: string, canvas: string, signal: AbortSignal): Promise<Found> {
    for (let turn = 1; ; turn += 1) {
      const found = await memoryData.ask({ question, words: words.slice(0, 2000), ...(canvas ? { canvas } : {}) }, signal);
      if (found.status !== 'busy' || turn === 4) return { items: [], near: [], ...found };
      await new Promise((done, stop) => { const timer = setTimeout(done, turn * 700); signal.addEventListener('abort', () => { clearTimeout(timer); stop(signal.reason); }, { once: true }); });
    }
  }
  /** Its answer, or why there is none. `screen`: where they are in the app. */
  async answer(message: string, screen: string, seen: Seen, pictures: { found: string[]; near: string[] }, canvas: string, signal: AbortSignal): Promise<Reply | 'no-ai' | 'lost'> {
    const found = this.sees('found') ? pictures.found.slice(0, MOST) : [], near = this.sees('found') ? pictures.near.filter(id => !found.includes(id)).slice(0, MOST - found.length) : [];
    const said = await memoryData.speak({ moment: 'talk', message: message.slice(0, 2000), screen, language: getLocale() === 'ko' ? 'ko' : 'en',
      seen: { ...(this.sees('words') && seen.words ? { words: seen.words.slice(0, 6000) } : {}), ...(this.sees('values') && seen.values ? { values: seen.values } : {}), ...(this.sees('picture') && seen.picture ? { picture: seen.picture } : {}), found, near, ...(canvas ? { canvas } : {}) } }, signal);
    signal.throwIfAborted();
    return said.quiet ? said.why === 'no-ai' ? 'no-ai' : 'lost' : said;
  }
}

/** The picture on the screen, small enough to be shown to the AI. */
export function smallPicture(from: HTMLImageElement | HTMLVideoElement | null | undefined) {
  const [width, height] = from instanceof HTMLVideoElement ? [from.videoWidth, from.videoHeight] : [from?.naturalWidth || 0, from?.naturalHeight || 0];
  if (!from || !width || !height) return;
  const by = Math.min(1, 896 / Math.max(width, height)), canvas = document.createElement('canvas');
  canvas.width = Math.round(width * by); canvas.height = Math.round(height * by);
  try { canvas.getContext('2d')!.drawImage(from, 0, 0, canvas.width, canvas.height); return canvas.toDataURL('image/jpeg', .84); } catch { return undefined; }
}
