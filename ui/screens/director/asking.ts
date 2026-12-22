// What the talk box and the corner box both say of a request: who works on it, what it is at, what it asks leave for, and how it
// goes on once the AI has stopped.
import { css, html } from 'lit';
import type { Ask } from '../../data/director-types.ts';
import { aiName } from '../../data/director-ai.ts';
import type { Desk } from './desk.ts';
import { lookLetter } from './talk.ts';
import type { Rest } from './talk.ts';
import { tr } from './words.ts';

/** Laying a preset out the first time takes minutes: how long it usually does, measured on real boards, so nobody takes the wait for a hang. */
const LAY_MINUTES: Record<string, [number, number]> = { film: [7, 12], mv: [8, 18], drama: [7, 12], shorts: [3, 7] };
const KINDS = ['text', 'image', 'video', 'audio', 'character'];

export const askStyles = css`
  .ask { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--canvas-line); border-radius: var(--radius-12); color: var(--canvas-soft); font-size: var(--font-size-12); line-height: 1.5; }
  .ask ul { padding-left: 18px; color: var(--canvas-ink); list-style: disc; }
  .eta { padding: 6px 9px; border-radius: var(--radius-9); background: color-mix(in srgb, var(--canvas-ink) 6%, transparent); color: var(--canvas-soft); font-size: var(--font-size-12); line-height: 1.45; }
  .rest { display: flex; flex-direction: column; gap: 7px; margin-top: 4px; padding-top: 9px; border-top: 1px solid var(--canvas-line); }
  .rest > b { font-size: var(--font-size-13); font-weight: var(--weight-bold); }
  .rest textarea { width: 100%; min-height: 52px; padding: 8px 10px; resize: vertical; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); background: color-mix(in srgb, var(--canvas-ink) 4%, transparent); font-size: var(--font-size-13); line-height: 1.45; }
  .ends { justify-content: flex-end; }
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
/** How the work goes on: choosing a look, answering what was asked, or simply on. */
export function restOf(desk: Desk, { item, kind }: Rest) {
  const { talk } = desk, looks = talk.looks(), asked = kind === 'ask';
  const answer = (event: Event) => {
    const area = (event.target as HTMLElement).closest('.rest')!.querySelector('textarea')!, text = area.value.trim();
    if (text) desk.go(talk.answer(item, text)); else area.focus();
  };
  const field = (placeholder: string) => html`<textarea rows="2" placeholder=${tr(placeholder)}></textarea>`;
  if (looks.length) return html`<div class="rest"><b>${tr('lookChoose', { n: looks.length })}</b>
    <div class="row">${looks.map(card => html`<button type="button" class="btn lead" title=${card.title} @click=${() => desk.go(talk.chooseLook(card))}>${tr('lookChooseOne', { x: lookLetter(card) })}</button>`)}</div>
    <p class="note">${tr('lookNoneHint')}</p>${field('lookNonePlaceholder')}<div class="row ends"><button type="button" class="btn" @click=${answer}>${tr('answerSend')}</button></div></div>`;
  const on = html`<button type="button" class="btn ${asked ? 'plain' : 'lead'}" title=${tr(asked ? 'continueAskedHint' : 'continueHint')} @click=${() => desk.go(talk.goOn(item))}>${tr('continueGo')}</button>`;
  return html`<div class="rest"><b>${tr('pause_' + kind)}</b>${asked ? html`<p class="note">${tr('continueAskedHint')}</p>${field('answerPlaceholder')}` : ''}
    ${asked || kind === 'go' ? html`<div class="row ends">${on}${asked ? html`<button type="button" class="btn lead" @click=${answer}>${tr('answerSend')}</button>` : ''}</div>` : ''}</div>`;
}
/** The newest request at work, as it was last read in full. */
export function runningOf(desk: Desk) {
  const { items, running } = desk.boards.asks, last = [...running].sort((a, b) => b.at.localeCompare(a.at))[0];
  return last ? items.find(row => row.id === last.id) || last : null;
}
