// What is asked of the star from a screen, and what the AI is given of that screen with it.
import { getLocale } from '../../shared/i18n.js';
import { memoryData } from './reminique.js';
import type { Earlier } from './image-assistance.ts';

/** The parts of a screen the star looks at together with the person. Each can be left out. */
export type Part = 'words' | 'picture' | 'values' | 'found';
export type Values = { model?: string; size?: string; steps?: number; cfg?: number; loras?: { name: string; strength: number }[] };
type Seen = { words?: string; values?: Values; picture?: string };
export type Change = { what: 'words'; from: string; to: string } | { what: 'lora'; from: string; was: number; to: number } | { what: 'steps' | 'cfg'; was: number; to: number };
type Found = { status: 'ready' | 'paused' | 'busy'; items: Earlier[]; near: Earlier[]; otherDay?: boolean };
type Answer = { reply: string; show?: string[]; changes?: Change[]; saved?: string };
export type Work = { kind: string; id: string };
type Said = { message: string; reply: string };
const KEY = 'awiw.star.unseen', PARTS: Part[] = ['words', 'picture', 'values', 'found'], MOST = 12;

export class StarTalk {
  readonly #area: string;
  readonly #off: Set<Part>;
  #about = '';
  #said: Said[] = [];
  /** The AI that answers: `id` is empty while none is connected. Only a paid one can be shown a picture. */
  brain = { met: false, id: '', name: '', sees: false };
  constructor(area: string) {
    this.#area = area; let off: Part[] = [];
    try { off = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { /* Everything is on. */ }
    this.#off = new Set(PARTS.filter(part => off.includes(part)));
  }
  sees(part: Part) { return !this.#off.has(part); }
  turn(part: Part) { if (!this.#off.delete(part)) this.#off.add(part); try { localStorage.setItem(KEY, JSON.stringify([...this.#off])); } catch { /* Kept for this visit. */ } }
  /** Another work begins another talk. */
  about(key: string) { if (this.#about === key) return false; this.#about = key; this.#said = []; return true; }
  /** The first search is slow while the comparing model sleeps: opening the star wakes it. */
  wake() { void memoryData.earlierWorks({ soon: true }).catch(() => {}); }
  async meet(signal: AbortSignal, force = false) {
    const { kind, provider, modelId, name } = await memoryData.brain(force, signal), id = kind === 'paid' ? provider : kind === 'local' ? 'local/' + modelId : '';
    if (id !== this.brain.id) this.#said = [];
    this.brain = { met: true, id, name: kind === 'paid' ? name : '', sees: kind === 'paid' };
  }
  /** The pictures it means, on this PC only. A question asked while something is being made waits a little for its turn. */
  async find(question: string, words: string, canvas: string, signal: AbortSignal): Promise<Found> {
    for (let turn = 1; ; turn += 1) {
      const found = await memoryData.ask({ question, words: words.slice(0, 2000), ...(canvas ? { canvas } : {}) }, signal);
      if (found.status !== 'busy' || turn === 4) return { items: [], near: [], ...found };
      await new Promise((done, stop) => { const timer = setTimeout(done, turn * 700); signal.addEventListener('abort', () => { clearTimeout(timer); stop(signal.reason); }, { once: true }); });
    }
  }
  async answer(message: string, seen: Seen, pictures: { found: string[]; near: string[] }, { work, canvas }: { work?: Work; canvas: string }, signal: AbortSignal): Promise<Answer> {
    const found = this.sees('found') ? pictures.found.slice(0, MOST) : [], near = this.sees('found') ? pictures.near.filter(id => !found.includes(id)).slice(0, MOST - found.length) : [];
    const answer: Answer = await memoryData.companion({ brain: this.brain.id, message, history: this.#said.slice(-4), language: getLocale() === 'ko' ? 'ko' : 'en', area: this.#area, ...(work ? { work } : {}),
      seen: { ...(this.sees('words') && seen.words ? { words: seen.words.slice(0, 6000) } : {}), ...(this.sees('values') && seen.values ? { values: seen.values } : {}), ...(this.sees('picture') && this.brain.sees && seen.picture ? { picture: seen.picture } : {}), found, near, ...(canvas ? { canvas } : {}) } }, signal);
    signal.throwIfAborted();
    this.#said.push({ message, reply: answer.reply });
    return answer;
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
