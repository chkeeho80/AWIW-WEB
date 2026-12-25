// What every settings page is made of: the element a page is (its context, redrawn in the language that is chosen) and a
// line (its name small on the left, what is so or can be chosen large beside it, a note under that). One row function for
// every page (the old pages had four copies of it).
import { LitElement, html, type TemplateResult } from 'lit';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { choices, choicesStyles } from '../../parts/choices.ts';
import type { SettingsContext } from './index.ts';
import { pageStyles } from './styles.ts';
import { tr } from './text.ts';

type Body = TemplateResult | string | readonly unknown[];

export abstract class Leaf extends LitElement {
  static styles = [base, controls, choicesStyles, pageStyles];
  context!: SettingsContext;
  /** The language changed: draw again in it. */
  #language = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); window.addEventListener('awiw:languagechange', this.#language); }
  disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('awiw:languagechange', this.#language); }
}

/** The first words of an AI page: from across the network or on this PC. */
export const aiHead = (key: 'headFar' | 'headNear') => html`<p class="say">${tr(key)}</p>`;

/** kind: '' choices, fields and buttons · fact: plain words, large · step: a numbered part. */
export const row = (label: string, body: Body, note?: Body | null, kind: '' | 'fact' = '') => html`
  <div class="row ${kind}"><span class="label">${label}</span><div>${body}${note ? html`<small class="note">${note}</small>` : ''}</div></div>`;

/** A numbered part (the apps on this PC): its number stands before its name. */
export const step = (number: number, label: string, body: Body, note?: Body | null) => html`
  <div class="row step"><span class="label" data-step=${number}>${label}</span><div>${body}${note ? html`<small class="note">${note}</small>` : ''}</div></div>`;

/** Something that is on or off: a line whose two words say what each means (On/Off unless given), a short note under them. */
export const toggle = (id: string, label: string, brief: string, checked: boolean, disabled: boolean, onChange: (on: boolean) => void, words: readonly [string, string] = [tr('on'), tr('off')]) => html`
  <div class="row" data-toggle=${id}><span class="label">${label}</span><div>${choices({ label, size: 'large', value: checked ? 'on' : 'off', disabled,
    onPick: picked => onChange(picked === 'on'), options: [{ id: 'on', label: words[0] }, { id: 'off', label: words[1] }] })}<small class="note">${brief}</small></div></div>`;
