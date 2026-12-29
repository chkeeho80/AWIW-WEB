// What the talk box and the hand of the AI both say of a request: who works on it, what it is at, what it asks leave for and what it offers.
import { css, html } from 'lit';
import type { Ask } from '../../data/director-types.ts';
import { aiName } from '../../data/director-ai.ts';
import type { Desk } from './desk.ts';
import { assetUrl } from '../../data/director-board.ts';
import { ICON } from './icons.ts';
import { tr } from './words.ts';

const KINDS = ['text', 'image', 'video', 'audio', 'character'];

export const askStyles = css`
  .ask { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--canvas-line); border-radius: var(--radius-12); color: var(--canvas-soft); font-size: var(--font-size-12); line-height: 1.5; }
  .ask ul { padding-left: 18px; color: var(--canvas-ink); list-style: disc; }
  .row { gap: 6px; }
  .offer { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 6px; }
  .offer button { position: relative; aspect-ratio: 4 / 3; padding: 0; overflow: hidden; border: 1px solid var(--canvas-line); border-radius: var(--radius-10); background: var(--canvas-black); cursor: pointer; }
  .offer button:hover, .offer button:focus-visible { border-color: var(--canvas-accent); }
  .offer img { width: 100%; height: 100%; object-fit: cover; }
  .offer em { position: absolute; left: 6px; bottom: 6px; padding: 3px 8px; border-radius: var(--radius-8); background: var(--canvas-shade); color: var(--canvas-white); font-size: var(--font-size-11); font-style: normal; }
  .heard { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; height: 100%; padding: 6px; background: var(--canvas-card); color: var(--canvas-soft); font-size: var(--font-size-11); }
  .heard svg { width: 22px; height: 22px; }
`;

/** The colour of an AI's hand. */
export const toneOf = ({ provider }: Ask) => `var(--ai-${provider || 'claude'})`;
/** Which AI and model did it. */
export const whoOf = (desk: Desk, { provider, model }: Ask) => [aiName(provider), desk.ai.providers?.find(row => row.id === provider)?.models.find(row => row.id === model)?.name || model].filter(Boolean).join(' · ');
export function doingOf(item: Ask) {
  return item.status === 'checking' ? tr('aiChecking') : item.status === 'making' ? tr('aiMaking', { count: item.watching?.length || 1 }) : item.status === 'looking' ? tr('aiWatching') : item.status === 'waiting' ? tr('aiWaits') : tr(item.writing ? 'aiWriting' : 'aiThinking');
}
/** It has gone quiet, or could not answer: the person hands the request on, waits, or stops it. */
export function quietOf(desk: Desk, { id, provider, quiet }: Ask) {
  if (!quiet) return '';
  const { boards } = desk, { why, since, next } = quiet, name = aiName(provider), minutes = since ? Math.max(1, Math.floor((Date.now() - Date.parse(since)) / 60000)) : 0;
  const act = (label: string, does: () => Promise<unknown>, lead = false) => html`<button type="button" class="btn small ${lead ? 'lead' : ''}" @click=${() => desk.go(does())}>${label}</button>`;
  return html`<div class="ask"><p role="status">${tr(since ? 'aiQuiet' : 'aiStuck_' + why, { name, who: name + (provider === 'grok' ? '이' : '가'), minutes })}${next ? html`<br>${tr('aiHandNote')}` : ''}</p>
    <div class="row">${next ? act(tr('aiHandTo', { name: aiName(next) }), () => boards.handAsk(id, next), true) : ''}${since ? act(tr('aiWaitOn'), () => boards.waitAsk(id)) : ''}${act(tr('aiStop'), () => boards.answerAsk(id, false))}</div></div>`;
}
/** Library things it found that fit: a press takes one. */
export const offersOf = ({ offer }: Ask, take: (assetId: string) => void) => offer?.length ? html`<div class="offer">${offer.map(row => html`<button type="button" title=${row.name || ''} @click=${() => take(row.assetId)}>${row.kind === 'audio' ? html`<span class="heard">${ICON.audio}<span class="cut">${row.name || tr('audio')}</span></span>` : html`<img src=${assetUrl(row.assetId, 'thumbnail')} alt=${row.name || ''} loading="lazy">`}<em>${tr('aiUse')}</em></button>`)}</div>` : '';
/** What it would do that a person should agree to first. `said`: hears the answer as it is given. */
export function leaveOf(desk: Desk, item: Ask, said?: (go: boolean) => void) {
  const kind = (value = '') => KINDS.includes(value) ? tr(value) : value, lines = new Map<string, number>(), say = (go: boolean) => () => { said?.(go); desk.go(desk.boards.answerAsk(item.id, go)); };
  if (item.status !== 'waiting' || !item.wants?.length) return '';
  for (const row of item.wants) { const line = tr(row.op === 'remove' ? 'aiWantRemove' : row.op === 'unwire' ? 'aiWantUnwire' : 'aiWantSet', { title: kind(row.title), from: kind(row.from), to: kind(row.to) }); lines.set(line, (lines.get(line) || 0) + 1); }
  return html`<div class="ask"><p>${tr('aiWants')}</p><ul>${[...lines].map(([line, count]) => html`<li>${line}${count > 1 ? ` × ${count}` : ''}</li>`)}</ul>
    <div class="row"><button type="button" class="btn lead small" @click=${say(true)}>${tr('aiGo')}</button><button type="button" class="btn small" @click=${say(false)}>${tr('aiNo')}</button></div></div>`;
}
