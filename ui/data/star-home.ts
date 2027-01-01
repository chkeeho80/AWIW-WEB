// The star at home (ui/screens/reminique): how it finds them when they come in, what it has to tell today, and what it made of their works.
import { getLocale } from '../../shared/i18n.js';
import { memoryData } from './reminique.js';
import type { Work } from './ask-star.ts';

/** `away`: how long they were gone, when that is worth saying; `last`: when they were here before; `strangers`: nothing was ever made. */
export type Came = { away?: string; last?: number; paused?: true; strangers?: true; told?: { n: number; short: string }[] };
/** One thing it tells. Without `lines` nobody could put it into words. `make`: a dream as a picture to be made. */
export type Story = { id: string; kind: 'dream' | 'seen' | 'plan' | 'work'; at: number; pictures: string[]; lines: string[]; replies: { label: string; back: string }[]; make?: string; work?: Work };
type Viewed = { text: string; picture: string; at: number };
type Quiet = { quiet: true; why?: string };

const ask = <T>(body: object, signal?: AbortSignal): Promise<T | Quiet> => memoryData.speak({ language: getLocale() === 'ko' ? 'ko' : 'en', ...body }, signal);
const or = async <T extends object, Else>(asked: Promise<T | Quiet>, otherwise: Else): Promise<T | Else> => { try { const said = await asked; return 'quiet' in said ? otherwise : said; } catch { return otherwise; } };

export const comeIn = () => or(ask<Came>({ moment: 'home' }), {} as Came);
/** What it tells today; `another`: something else. */
export const tellToday = (another: boolean, signal: AbortSignal) => or(ask<Story>({ moment: 'story', ...(another ? { another } : {}) }, signal), undefined);
export const replied = (id: string, reply: number) => or(ask<{ saved: true }>({ moment: 'replied', id, reply }), undefined);
export const viewed = (from: number, signal: AbortSignal) => or(ask<{ items: Viewed[]; more?: number }>({ moment: 'seen', ...(from ? { from } : {}) }, signal), { items: [] as Viewed[], more: undefined as number | undefined });
