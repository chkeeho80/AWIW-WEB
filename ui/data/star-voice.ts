// What the star has to say first, from the server, and whether it may: it is lively until it is asked to be quiet.
import { getLocale } from '../../shared/i18n.js';
import { memoryData } from './reminique.js';
import type { Values } from './ask-star.ts';
import type { Earlier } from './image-assistance.ts';

type Remembered = { picture?: string; first: string; then: string; add: string; answer: string; mark?: string; spot?: string; knows?: number };
/** It would make one by its own taste: what it would change in the words, and what it says when both are there. */
export type Wish = { first: string; then: string; mark?: string; changes: { from: string; to: string }[]; why: string; spot?: string; taken: string; kept: string };
/** How their works like this one always were, and this one is not yet: `item` is an earlier picture a model or a LoRA is taken from. */
export type Habit = { what: 'shape' | 'seconds' | 'model' | 'lora'; value: string | number; days: number; pictures: { id: string; at: number }[]; width?: number; height?: number; item?: Earlier };
export type Always = { habit: Habit; first: string; then: string; answer: string };
/** For today it takes the other side of everything, or theirs: they choose first, and it has a word for either. */
export type Way = 'against' | 'with';
export type Played = { way: Way; prefer: 'left' | 'right'; sides: { left: string; right: string } };
/** Its own taste, the pictures it has a word for, and those both have said something of. `side`: what it says to take that picture's side. */
export type Tasted = { id: string; like: boolean; first: string; then: string; side: string; spot?: string };
export type Taste = { likes: { text: string; pictures: string[] }[]; pictures: Tasted[]; shared: { you: string[]; both: string[]; me: string[] }; way: Way | '' };
/** Its body as it has written it: formulas for threads and dust of light, read by shared/star-form.js. `dim`: they liked it darker. */
type Layer = { count: number; let: { name: string; is: string }[]; x: string; y: string; z: string; light: string; hue: string };
export type Look = { colours: string[]; speed: number; threads: Layer[]; dust: Layer[]; lights: { x: string; y: string; light: string; size: number; colour: string }[]; dim?: boolean };
/** What it wears (null: the look it began with), those before it, those it was not let have (`tried`), one it would like to have, and how far a new one is: `see`, when it has to see itself first. */
export type Looks = { now: { id: number; look: Look } | null; past: { id: number; at?: number; look: Look | null; line?: string }[]; tried?: { id: number; at: number; look: Look; line: string }[]; making: boolean; due: boolean; failed?: 'no-ai' | 'little' | 'lost'; see?: { id: number; looks: Look[] }; offer?: { id: number; look: Look; say: string[]; pictures: string[]; rested: boolean } };
type LookAct = { act: 'state' | 'begin' } | { act: 'offered' | 'pass'; id: number } | { act: 'seen'; id: number; picture: string } | { act: 'wear'; id: number; dim?: boolean };
type Opinion = { prefer: 'left' | 'right'; first: string; then: string; agree: string; differ: string; whys: string[]; spot?: string };
type Greeting = { work: { kind: string; id: string }; picture?: string; first: string; then: string; on: string; later: string; bye: string };
type Note = { words: string; picture: string };
/** What it knows of the person. `guess`: it wonders, and `yes` is what says so. */
export type KnownLine = { n: number; text: string; guess?: true; yes?: string; pictures: string[] };
export type Season = { id: string; season: 'now' | 'spring' | 'summer' | 'autumn' | 'winter'; last?: true; lines: KnownLine[] };
/** An answer that is kept: to what it knows (the number of the line), to an idea of its own, or to its favourite of two. */
type Learned = { about: 'known'; line: number; answer: 'yes' | 'no' | 'work' | 'was' } | { about: 'idea' | 'habit'; line: string; answer: 'taken' | 'passed' } | { about: 'choice'; line: string; answer: 'same' | 'other'; why?: string };
/** A thing it was told and keeps, by its number. */
export type Told = { n: number; short: string; changed?: true };
/** A day they had; the night of a dream follows its day. `of`: the picture each line is about. */
export type Day = { day: string; first?: true; now?: true; dream?: string; make?: string; lines: string[]; of: string[]; pictures: string[]; told: Told[]; made?: string[] };
/** What they told it goes against what they just chose. */
type Noticed = { n: number; first: string; then: string; back: string; once: string; now: string; text: string };
/** Something on its own mind, with the pictures it is about; `go`: what they press to hear more. */
type Mulled = { first: string; then: string; go: string; pictures: string[] };
/** They make the same again and again: what may be wrong with it, as they would say it. */
type Stuck = { first: string; then: string; replies: string[] };
export type Chosen = { model?: string; size?: string; seconds?: number };
type Quiet = { quiet: true; why?: string };
const MOST = 3;

const speak = <T>(body: object, signal?: AbortSignal): Promise<T | Quiet> => memoryData.speak(body, signal);
const language = () => getLocale() === 'ko' ? 'ko' : 'en';
/** Nothing to say and not being able to say it are the same to the person: it stays quiet. */
async function heard<T>(asked: Promise<T | Quiet>): Promise<T | undefined> { try { const said = await asked; return said && !(said as Quiet).quiet ? said as T : undefined; } catch { return undefined; } }

/** `make`: a picture can be made here when they say so. `now`: what the work has so far, for what they always do. */
export const remember = (words: string, canvas: string, make: boolean, now: { values: Values; making: 'image' | 'video' } | undefined, signal: AbortSignal) => heard<Remembered | Wish | Always>(speak({ moment: 'pause', words: words.slice(0, 6000), language: language(), ...(canvas ? { canvas } : {}), ...(make ? { make } : {}), ...now }, signal));
export const compare = (words: string, pictures: [string, string], signal: AbortSignal) => heard<Opinion | Played>(speak({ moment: 'result', words: words.slice(0, 6000), pictures, language: language() }, signal));
export const greet = (signal: AbortSignal) => heard<Greeting>(speak({ moment: 'hello', language: language() }, signal));
export const mull = (signal: AbortSignal) => heard<Mulled>(speak({ moment: 'mull', language: language() }, signal));
export const stuck = (words: string, times: number, values: Chosen, signal: AbortSignal) => heard<Stuck>(speak({ moment: 'stuck', words: words.slice(0, 6000), times: Math.min(99, times), values, language: language() }, signal));
export const tell = (notes: Note[], signal: AbortSignal) => heard<{ lines: string[] }>(speak({ moment: 'notes', notes, language: language() }, signal));
/** All it knows, the newest first; or why it says nothing. */
export async function knows(): Promise<Season[] | 'little' | 'paused' | 'lost'> { try { const said = await speak<{ seasons: Season[] }>({ moment: 'known', language: language() }); return 'seasons' in said ? said.seasons : said.why === 'little' || said.why === 'paused' ? said.why : 'lost'; } catch { return 'lost'; } }
/** What it likes itself; or why it says nothing. */
export async function tastes(): Promise<Taste | 'little' | 'paused' | 'lost'> { try { const said = await speak<Taste>({ moment: 'taste', language: language() }); return 'likes' in said ? said : said.why === 'little' || said.why === 'paused' ? said.why : 'lost'; } catch { return 'lost'; } }
/** What they make of a picture; with it, the kind of picture where the two meet or part by now. */
export const share = (picture: string, yours: boolean) => heard<{ saved: true; meet?: string; part?: string }>(speak({ moment: 'share', picture, yours, language: language() }));
/** How it is to be for today; '' is itself again. */
export const be = (way: Way | '') => heard<{ way: Way | '' }>(speak({ moment: 'today', way }));
export const ownLook = (body: LookAct) => heard<Looks>(speak({ moment: 'look', language: language(), ...body }));
let thinking: Promise<Looks | undefined> | undefined;
/** A new look is written, seen in the mirror and written again; over when it can be shown, or when nothing came of it. */
export const thinkUp = (begin: boolean, portrait: (looks: Look[]) => string | undefined) => thinking ||= (async () => {
  let told = await ownLook({ act: begin ? 'begin' : 'state' });
  while (told?.making || told?.see) {
    const { see } = told, picture = see && portrait(see.looks);
    if (!see) await new Promise(done => setTimeout(done, 3000));
    told = await ownLook(see ? picture ? { act: 'seen', id: see.id, picture } : { act: 'pass', id: see.id } : { act: 'state' });
  }
  return told;
})().finally(() => { thinking = undefined; });
export const notice = (making: 'image' | 'video' | 'music', before: Chosen, after: Chosen, signal: AbortSignal) => heard<Noticed>(speak({ moment: 'notice', making, before, after, language: language() }, signal));
/** What becomes of a thing it was told: forgotten, not so any more, or changed to `text`. */
export const mind = (n: number, act: 'forget' | 'no-more' | 'changed', text?: string) => heard<{ saved: true }>(speak({ moment: 'mind', act, n, ...(text ? { text } : {}), language: language() }));
/** With `known` only the days it has thought back to before, at once. */
export async function daysGone(signal: AbortSignal, known = false): Promise<{ days: Day[]; more?: true } | 'paused' | 'lost'> { try { const said = await speak<{ days: Day[]; more?: true }>({ moment: 'days', language: language(), ...(known ? { known } : {}) }, signal); return 'days' in said ? said : said.why === 'paused' ? 'paused' : 'lost'; } catch { return 'lost'; } }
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
  async meet() { try { const { pace, quietUntil } = await memoryData.continuity({ action: 'pace' }); this.#silent = pace === 'manual'; this.#until = quietUntil || 0; } catch { this.#silent = true; } }
  async turn(quiet: boolean) {
    this.#silent = quiet; this.#until = 0; if (!quiet) this.notes = [];
    const { paceRevision, relationshipRevision } = await memoryData.continuity({ action: 'pace' });
    await memoryData.continuity({ action: 'pace', mode: quiet ? 'manual' : 'active', revision: paceRevision, relationshipRevision });
  }
  async note(words: string, canvas: string, signal: AbortSignal) {
    const found = await heard<{ picture: string }>(speak({ moment: 'note', words: words.slice(0, 6000), ...(canvas ? { canvas } : {}) }, signal));
    if (found && !this.notes.some(row => row.picture === found.picture)) this.notes = [...this.notes, { words, picture: found.picture }].slice(-MOST);
  }
}
