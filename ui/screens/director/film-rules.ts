// What the film view reads from a board: how long is left, the pictures of its place, and what its cuts are about.
import type { Card } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';
import { cutNo } from './sound-rules.ts';

const DIRECTION = /^(?:연출|Direction)$/, CUT_LIST = /컷 목록|cut list/i, NOT_STORY = /컷 목록|cut list|물건표|thing table|things? list|^look$/i;
const LOOK = /·\s*(?:안|look)\s*[A-Z]\s*$/i;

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

/** The pictures of a place offered to choose from ("장소 · 안 A"), on a board made before a short was planned by its cuts. */
export function lookCards(desk: Desk) { return desk.board!.nodes.filter(card => card.kind === 'image' && desk.view.live(card) && LOOK.test(card.title || '') && !/^\s*\(/.test(card.title)); }
export const cutName = (title = '') => title.replace(/^(?:C\d{1,3}[a-z]?\s*[·:.-]?\s*|\d{1,2}\s+)/i, '') || title;

/** What the film is called and what happens in a cut: from the plan of a short (shared/canvas-short.js), or on an older board from the AI's text cards. */
export function storyOf(desk: Desk): { title: string; of: (card: Card) => string | undefined } {
  const { nodes, groups, short } = desk.board!;
  if (short) return { title: short.title, of: card => { const cut = short.cuts.find(row => short.cards?.[row.id] === card.id); return cut && [cut.what, cut.line && `“${cut.line}”`].filter(Boolean).join(' '); } };
  const direction = groups.find(group => DIRECTION.test(group.name || '')), texts = nodes.filter(card => card.kind === 'text'), title = texts.find(card => !NOT_STORY.test(card.title || '') && (!direction || direction.nodeIds.includes(card.id)))?.title || '';
  const cuts = new Map((texts.find(card => CUT_LIST.test(card.title || ''))?.text || '').split(/\r?\n/).flatMap((line): [number, string][] => { const found = /^\s*C(\d{1,3}[a-z]?)\s*[·:.-]\s*(.+)$/.exec(line); return found ? [[parseInt(found[1], 10), found[2].split(/\s+·\s+/)[0].trim()]] : []; }));
  return { title, of: card => cuts.get(cutNo(card)) };
}
