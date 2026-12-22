// The making box's fields: each shows one value of a card and puts what is chosen back on it. An empty choice takes the value off.
import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Card } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';
import { tr } from './words.ts';

export type Choice = [value: string | number, label: string];
type Extra = { hint?: string; cls?: string; field?: string };
export const seconds = (list: number[]): Choice[] => list.map(n => [n, tr('seconds', { n })]);
/** A file as a person reads it: without its folders and its ending. */
export const fileStem = (name = '') => name.replaceAll('\\', '/').split('/').pop()!.replace(/\.(safetensors|gguf|ckpt|pt|pth|bin)$/i, '');

/** One choice of several. (`field` names the two fields the companion may fill in.) */
export const pick = (label: string, choices: Choice[], now: string | number, choose: (value: string) => void, { hint = tr(label), cls = '', field }: Extra = {}) =>
  html`<select class="select ${cls}" data-dc-field=${field || nothing} aria-label=${tr(label)} title=${hint} @change=${(event: Event) => choose((event.target as HTMLSelectElement).value)}>
    ${choices.map(([value, text]) => html`<option value=${value} .selected=${live(String(value) === String(now))}>${text}</option>`)}</select>`;
/** A choice with its name before it. */
export const named = (label: string, field: unknown) => html`<label class="opt"><small>${tr(label)}</small>${field}</label>`;
export const tick = (label: string, on: boolean, change: (on: boolean) => void, hint = '') =>
  html`<label class="tick" title=${hint ? tr(hint) : nothing}><input type="checkbox" .checked=${live(on)} @change=${(event: Event) => change((event.target as HTMLInputElement).checked)}><span>${tr(label)}</span></label>`;
export const count = (label: string, now: number | undefined, change: (value: number | undefined) => void, { hint = '', max = 3600, step = 1, empty = '' } = {}) =>
  html`<label class="tick" title=${hint ? tr(hint) : nothing}><span>${tr(label)}</span><input type="number" class="input number" min="0" max=${max} step=${step} placeholder=${empty} .value=${live(now === undefined ? '' : String(now))} @change=${(event: Event) => {
    const field = event.target as HTMLInputElement, value = Number(field.value);
    change(field.value !== '' && Number.isFinite(value) && value >= 0 && value <= max ? value : undefined);
  }}></label>`;
/** A yes or no kept on the card only while it is yes. */
export const flag = (desk: Desk, card: Card, key: 'hold' | 'carry' | 'close' | 'tight' | 'mute' | 'sing' | 'titled' | 'subtitled', label: string, hint = '') =>
  tick(label, Boolean(card[key]), on => desk.set(card, { [key]: on || undefined }), hint);
/** Where in the song a card begins, and how many frames of it are left out before. */
export const songAt = (desk: Desk, card: Card, hint: string, empty: string) => count('songAt', card.at, at => desk.go(desk.moveInSong(card, at === undefined ? at : Math.round(at * 100) / 100)), { hint, step: .01, empty });
export const songSkip = (desk: Desk, card: Card, empty = 0) => count('songSkip', card.skip, skip => desk.set(card, { skip: skip === undefined ? skip : Math.round(skip) }), { hint: 'songSkipHint', max: 7200, empty: String(empty) });
/** Words typed into a card: kept as they are typed, without drawing the whole board again. */
export const words = (desk: Desk, card: Card, key: 'prompt' | 'lyrics', placeholder: string, readonly = false) =>
  html`<textarea class="words" ?data-dc-prompt=${key === 'prompt'} rows="3" placeholder=${tr(placeholder)} ?readonly=${readonly} .value=${live(card[key] || '')}
    @input=${(event: Event) => { card[key] = (event.target as HTMLTextAreaElement).value; desk.boards.touch(); if (key === 'prompt') desk.boards.recall?.input(event, card); }}
    @compositionend=${(event: Event) => { if (key === 'prompt') desk.boards.recall?.input(event, card); }}
    @keydown=${(event: KeyboardEvent) => { if (key === 'prompt' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); desk.go(desk.make(card)); } }}></textarea>`;
