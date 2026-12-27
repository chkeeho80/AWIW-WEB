// What the star has to say first, from the server, and whether it may: it is lively until it is asked to be quiet.
import { getLocale } from '../../shared/i18n.js';
import { continuity, memoryData } from './reminique.js';

type Remembered = { picture: string; first: string; then: string; add: string; answer: string; mark?: string; spot?: string; knows?: number };
type Opinion = { prefer: 'left' | 'right'; first: string; then: string; agree: string; differ: string; whys: string[]; spot?: string };
type Greeting = { work: { kind: string; id: string }; picture?: string; first: string; then: string; on: string; later: string; bye: string };
type Note = { words: string; picture: string };
/** What it knows of the person. `guess`: it wonders, and `yes` is what says so. */
export type KnownLine = { n: number; text: string; guess?: true; yes?: string; pictures: string[] };
export type Season = { id: string; season: 'now' | 'spring' | 'summer' | 'autumn' | 'winter'; last?: true; lines: KnownLine[] };
/** An answer that is kept: to what it knows (the number of the line), to an idea of its own, or to its favourite of two. */
type Learned = { about: 'known'; line: number; answer: 'yes' | 'no' | 'work' | 'was' } | { about: 'idea'; line: string; answer: 'taken' | 'passed' } | { about: 'choice'; line: string; answer: 'same' | 'other'; why?: string };
type Quiet = { quiet: true; why?: string };
const MOST = 3;

const speak = <T>(body: object, signal?: AbortSignal): Promise<T | Quiet> => memoryData.speak(body, signal);
const language = () => getLocale() === 'ko' ? 'ko' : 'en';
/** Nothing to say and not being able to say it are the same to the person: it stays quiet. */
async function heard<T>(asked: Promise<T | Quiet>): Promise<T | undefined> { try { const said = await asked; return said && !(said as Quiet).quiet ? said as T : undefined; } catch { return undefined; } }

export const remember = (words: string, canvas: string, signal: AbortSignal) => heard<Remembered>(speak({ moment: 'pause', words: words.slice(0, 6000), language: language(), ...(canvas ? { canvas } : {}) }, signal));
export const compare = (words: string, pictures: [string, string], signal: AbortSignal) => heard<Opinion>(speak({ moment: 'result', words: words.slice(0, 6000), pictures, language: language() }, signal));
export const greet = (signal: AbortSignal) => heard<Greeting>(speak({ moment: 'hello', language: language() }, signal));
export const tell = (notes: Note[], signal: AbortSignal) => heard<{ lines: string[] }>(speak({ moment: 'notes', notes, language: language() }, signal));
/** All it knows, the newest first; or why it says nothing. */
export async function knows(): Promise<Season[] | 'little' | 'paused' | 'lost'> { try { const said = await speak<{ seasons: Season[] }>({ moment: 'known', language: language() }); return 'seasons' in said ? said.seasons : said.why === 'little' || said.why === 'paused' ? said.why : 'lost'; } catch { return 'lost'; } }
/** False when it could not be kept. */
export async function learn(answer: Learned) { try { await speak({ moment: 'learn', language: language(), ...answer }); return true; } catch { return false; } }
/** Where in a picture (its number, or the picture itself) the thing is, in parts of its width and height. */
export const find = (picture: string, what: string, signal: AbortSignal) => heard<{ x: number; y: number }>(speak({ moment: 'spot', picture, what }, signal));

export class StarMind {
  #silent = false; #until = 0;
  /** Asked to be quiet, until it is told otherwise or only for today. */
  get quiet() { return this.#silent || this.#until > Date.now(); }
  /** What it kept to itself while it was quiet. */
  notes: Note[] = [];
  async meet() { try { const { pace, quietUntil } = await continuity({ action: 'pace' }); this.#silent = pace === 'manual'; this.#until = quietUntil || 0; } catch { this.#silent = true; } }
  async turn(quiet: boolean) {
    this.#silent = quiet; this.#until = 0; if (!quiet) this.notes = [];
    const { paceRevision, relationshipRevision } = await continuity({ action: 'pace' });
    await continuity({ action: 'pace', mode: quiet ? 'manual' : 'active', revision: paceRevision, relationshipRevision });
  }
  async note(words: string, canvas: string, signal: AbortSignal) {
    const found = await heard<{ picture: string }>(speak({ moment: 'note', words: words.slice(0, 6000), ...(canvas ? { canvas } : {}) }, signal));
    if (found && !this.notes.some(row => row.picture === found.picture)) this.notes = [...this.notes, { words, picture: found.picture }].slice(-MOST);
  }
}
