// What the film view reads from a board: which cuts there are, where the work stands, and the story, people, places and things the AI
// wrote down in its text cards.
import type { Card, Group } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';

/** The step the person is at. "film" is watching; the rest are the steps before there is anything to watch. */
export type Phase = 'wait' | 'ask' | 'writing' | 'story' | 'materials' | 'drawing' | 'looks' | 'idle' | 'film';
/** One line of the thing table: its name, all that is said of it, and the first sentence. */
export type Item = { name: string; text: string; short: string };
type Section = 'who' | 'where' | 'things';

const DIRECTION = /^(?:연출|Direction)$/, CUT_LIST = /컷 목록|cut list/i, THINGS = /물건표|thing table|things? list|prop table/i, NOT_STORY = /컷 목록|cut list|물건표|thing table|things? list|^look$/i;
const HEADS: [RegExp, Section][] = [[/^(?:사람|인물|등장인물|people|persons?|cast)/i, 'who'], [/^(?:옷|의상|clothes|wear|outfits?)/i, 'who'], [/^(?:장소|곳|places?|where|시간과 빛|시간|빛|time)/i, 'where'], [/^(?:물건|소품|things?|props?)/i, 'things']];
const LOOK = /·\s*(?:안|look)\s*[A-Z]\s*$/i;
export const alike = (a = '', b = '') => Boolean(a && b && (a.includes(b) || b.includes(a)));

/**
 * About how long the film still takes, in seconds: each cut still to make takes as long as it took the last time it was made, else as
 * long as the cuts made so far took on average; the one being made now has run for a while already. Nothing is said before one cut has
 * been made. (took: seconds it took; since: when the one being made now began.)
 */
export function filmTimeLeft(rows: { made: boolean; took?: number; since?: string }[], now = Date.now()) {
  const took = rows.map(row => Number(row.took)).filter(value => value > 0);
  if (!took.length) return null;
  const each = took.reduce((sum, value) => sum + value, 0) / took.length;
  const left = rows.filter(row => !row.made).reduce((sum, row) => { const whole = Number(row.took) > 0 ? Number(row.took) : each, ran = Math.max(0, (now - Date.parse(row.since || '')) / 1000) || 0; return sum + Math.max(whole * .1, whole - ran); }, 0);
  return left > 0 ? Math.round(left) : null;
}

/** The pictures of a place offered to choose from ("장소 · 안 A"). */
export function lookCards(desk: Desk) { return desk.board!.nodes.filter(card => card.kind === 'image' && desk.view.live(card) && LOOK.test(card.title || '') && !/^\s*\(/.test(card.title)); }
export const placeOf = (card: Card) => (card.title || '').replace(LOOK, '').trim().replace(/^(?:장소|Place)\s*·\s*/i, '');
export const cutName = (title = '') => title.replace(/^C\d{1,3}[a-z]?\s*[·:.-]?\s*/i, '') || title;
const directionOf = (desk: Desk): Group | undefined => desk.board!.groups.find(group => DIRECTION.test(group.name || ''));

export function phaseOf(desk: Desk, { anyMade, cuts, chosen, materials }: { anyMade: boolean; cuts: number; chosen: boolean; materials: boolean }): Phase {
  const board = desk.board!, { asks } = desk.boards, running = asks.running.length > 0, shorts = board.preset?.id === 'shorts', direction = directionOf(desk);
  if (anyMade) return 'film';
  if (!asks.known && board.nodes.length) return 'wait';
  if (chosen && cuts) return 'film';
  if (!running && !board.nodes.length) return 'ask';
  if (!running && !shorts) return 'film';
  if (direction && !direction.approved && !running) return materials ? 'materials' : 'story';
  if (!direction?.approved && running) return 'writing';
  // Once the direction stands: the looks while one is still to be chosen; after that the film, even before its first cut is made.
  if (!running && desk.talk.looks().length) return 'looks';
  if (running && lookCards(desk).length > 1) return 'drawing';
  return cuts ? 'film' : running ? 'drawing' : 'idle';
}

/**
 * The thing table is written under headings (people, places, things), one "· name: sentence" line each with the English line the
 * pictures copy under it (backend/director-canvas-short.mjs). An older table ("name — sentence" lines under a first paragraph) is read too.
 */
function readTable(text: string, people: Card[]) {
  const rows: Record<Section, { name: string; text: string }[]> = { who: [], where: [], things: [] }, lines = text.split(/\r?\n/).map(line => line.trim());
  let section: Section | '' = '', last: { text: string } | null = null, headed = false;
  for (const line of lines) {
    if (!line) { last = null; continue; }
    if (/^EN\s*[:：]/i.test(line)) continue;
    const bullet = /^[·•\-–]\s*(.+)$/.exec(line)?.[1];
    if (!bullet && !/^C\d/.test(line)) {
      const head = line.replace(/[:：].*$/, '').trim(), found = HEADS.find(([words]) => words.test(head))?.[1];
      if (found || line.length < 24 && !/[:：—]\s*\S/.test(line)) {
        const rest = line.slice(head.length).replace(/^[:：]\s*/, '');
        section = found || ''; headed ||= Boolean(found); last = null;
        if (rest && found === 'where') rows.where.push({ name: head, text: rest });
        continue;
      }
    }
    if (bullet && section) { const found = /^([^:：]{1,60})[:：]\s*(.*)$/.exec(bullet), item = found ? { name: found[1].replace(/\s*\([^)]*\)\s*$/, '').trim(), text: found[2] } : { name: '', text: bullet }; rows[section].push(item); last = item; }
    else if (last && !bullet) last.text += ' ' + line;
  }
  if (headed) return rows;
  for (const line of lines) {
    const found = /^([^—:]{1,40})\s+—\s+(.+)$/.exec(line);
    if (!line || /^C\d{1,3}[a-z]?\s*[:：]/.test(line)) continue;
    if (found) rows.things.push({ name: found[1].trim(), text: found[2].split(/(?<=[.!?。:])\s+/).filter(part => /[가-힣]/.test(part)).join(' ') || found[2] });
    else if (!rows.things.length && !rows.where.length) rows.where.push({ name: '', text: line });
  }
  const person = (item: { name: string }, at: number) => people.some(card => alike(card.title, item.name)) || people.length === 1 && !at;
  return { who: rows.things.filter(person), where: rows.where, things: rows.things.filter((item, at) => !person(item, at)) };
}
const withShort = (item: { name: string; text: string }): Item => ({ ...item, short: (/^(.{12,150}?[.!?。다요])(?:\s|$)/.exec(item.text)?.[1] || item.text).trim() });

/** The story the AI wrote, as its text cards say it. */
export function storyOf(desk: Desk) {
  const { nodes } = desk.board!, direction = directionOf(desk), texts = nodes.filter(card => card.kind === 'text'), people = nodes.filter(card => card.kind === 'character');
  const title = texts.find(card => !NOT_STORY.test(card.title || '') && (!direction || direction.nodeIds.includes(card.id))), list = texts.find(card => CUT_LIST.test(card.title || ''))?.text || '';
  const cuts = list.split(/\r?\n/).map(line => /^\s*C(\d{1,3}[a-z]?)\s*[·:.-]\s*(.+)$/.exec(line)).filter(found => found !== null).map(([, number, text]) => ({ number: parseInt(number, 10), text: text.split(/\s+·\s+/)[0].trim() }));
  const { who, where, things } = readTable(texts.find(card => THINGS.test(card.title || ''))?.text || '', people);
  return { direction, title, cuts, seconds: /(?:합계|total)[^\d]*(\d+)/i.exec(list)?.[1] || '', people, who: who.map(withShort), where: where.map(withShort), things: things.map(withShort) };
}
