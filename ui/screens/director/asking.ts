// What the talk box and the corner box both say of a request: who works on it, what it is at, and what it asks leave for.
import { css, html } from 'lit';
import type { Ask } from '../../data/director-types.ts';
import { aiName } from '../../data/director-ai.ts';
import type { Desk } from './desk.ts';
import { tr } from './words.ts';

/** Writing a preset's plan takes minutes: how long it usually does, measured on real boards, so nobody takes the wait for a hang. */
const LAY_MINUTES: Record<string, [number, number]> = { mv: [8, 18], shorts: [3, 7] };
const KINDS = ['text', 'image', 'video', 'audio', 'character'];

export const askStyles = css`
  .ask { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--canvas-line); border-radius: var(--radius-12); color: var(--canvas-soft); font-size: var(--font-size-12); line-height: 1.5; }
  .ask ul { padding-left: 18px; color: var(--canvas-ink); list-style: disc; }
  .eta { padding: 6px 9px; border-radius: var(--radius-9); background: color-mix(in srgb, var(--canvas-ink) 6%, transparent); color: var(--canvas-soft); font-size: var(--font-size-12); line-height: 1.45; }
  .row { gap: 6px; }
`;

/** Which AI and model did it. */
export const whoOf = (desk: Desk, { provider, model }: Ask) => [aiName(provider), desk.ai.providers?.find(row => row.id === provider)?.models.find(row => row.id === model)?.name || model].filter(Boolean).join(' · ');
export function doingOf(item: Ask) {
  return item.status === 'checking' ? tr('aiChecking') : item.status === 'making' ? tr('aiMaking', { count: item.watching?.length || 1 }) : item.status === 'looking' ? tr('aiWatching') : item.status === 'waiting' ? tr('pulseWaiting') : tr('aiThinking');
}
export function etaOf(item: Ask) {
  const step = ['thinking', 'checking', 'making'].indexOf(item.status) + 1, [min, max] = LAY_MINUTES[item.preset || ''] || [4, 9];
  return item.preset && step ? html`<p class="eta">${tr('layEta', { min, max, step })}</p>` : '';
}
/** What it would do that a person should agree to first. */
export function leaveOf(desk: Desk, item: Ask) {
  const kind = (value = '') => KINDS.includes(value) ? tr(value) : value, lines = new Map<string, number>(), say = (go: boolean) => () => desk.go(desk.boards.answerAsk(item.id, go));
  if (item.status !== 'waiting' || !item.wants?.length) return '';
  for (const row of item.wants) { const line = tr(row.op === 'remove' ? 'aiWantRemove' : row.op === 'unwire' ? 'aiWantUnwire' : 'aiWantSet', { title: kind(row.title), from: kind(row.from), to: kind(row.to) }); lines.set(line, (lines.get(line) || 0) + 1); }
  return html`<div class="ask"><p>${tr('aiWants')}</p><ul>${[...lines].map(([line, count]) => html`<li>${line}${count > 1 ? ` × ${count}` : ''}</li>`)}</ul>
    <div class="row"><button type="button" class="btn lead small" @click=${say(true)}>${tr('aiGo')}</button><button type="button" class="btn small" @click=${say(false)}>${tr('aiNo')}</button></div></div>`;
}
/** The newest request at work, as it was last read in full. */
export function runningOf(desk: Desk) {
  const { items, running } = desk.boards.asks, last = [...running].sort((a, b) => b.at.localeCompare(a.at))[0];
  return last ? items.find(row => row.id === last.id) || last : null;
}
