// What every settings page is made of: the element a page is (its context, its group colour, the arrival the frame
// starts, how its item is now), the head (group, title) and a row (a light on the line: name small above, what is
// chosen large below, a note under it). One row function for every page (the old pages had four copies of it).
import { LitElement, html, type TemplateResult } from 'lit';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { choicesStyles } from '../../parts/choices.ts';
import type { SettingsContext } from './index.ts';
import type { pageHead } from './view.ts';
import { pageStyles } from './styles.ts';
import { say, tr } from './text.ts';

type ItemHead = ReturnType<typeof pageHead>;

export abstract class Leaf extends LitElement {
  static properties = { group: { reflect: true }, arriving: { type: Boolean, reflect: true }, item: { attribute: false } };
  static styles = [base, controls, choicesStyles, pageStyles];
  /** 0 AWIW itself · 1 the AIs · 2 where AWIW goes: the colour of the line. */
  declare group: string;
  declare arriving: boolean;
  /** How the open item is (its name and state on the globe); the frame keeps it current. The AI pages' head reads it. */
  declare item: ItemHead | null;
  context!: SettingsContext;
  constructor() { super(); this.group = '0'; this.arriving = false; this.item = null; }
  /** The language changed: draw again in it. */
  #language = () => this.requestUpdate();
  connectedCallback() { super.connectedCallback(); window.addEventListener('awiw:languagechange', this.#language); }
  disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('awiw:languagechange', this.#language); }
}

export const head = (group: number, title: string) => html`<p class="group">${tr(`group${group}`)}</p><h2>${title}</h2>`;

/** The head of an AI page: the group, the item's name, on this PC or across the network, and how it is now. The parts
 * of the page follow in `.body`; head and body each carry their part of the line of light (styles.ts). */
export const aiHead = (item: ItemHead | null) => html`<header class="head">${item ? html`<p class="group">${tr('group1')}</p><h2>${say(item.name)}</h2>
  <p class="say">${say(item.say)} ${item.status ? html`<b class=${item.tone === 'ok' ? 'good' : item.tone === 'bad' ? 'bad' : ''}>${say(item.status).replace(/^ · /, '')}</b>` : ''}</p>` : ''}</header>`;

/** A switch row: the name large (lit when on), a short note under it, the switch at the far end. */
export const toggle = (id: string, label: string, brief: string, checked: boolean, disabled: boolean, onChange: (on: boolean) => void) => html`
  <label class="toggle" data-toggle=${id}><span>${label}<small>${brief}</small></span>
    <span class="switch soft"><input type="checkbox" .checked=${checked} ?disabled=${disabled} @change=${(event: Event) => onChange((event.target as HTMLInputElement).checked)}></span></label>`;

type Body = TemplateResult | string | readonly unknown[];
export const row = (label: string, body: Body, note?: Body | null, kind = '') => html`
  <div class="row ${kind}"><span class="label">${label}</span><div>${body}${note ? html`<small class="note">${note}</small>` : ''}</div></div>`;

/** A numbered part (the apps on this PC): the number sits on the line instead of the small light. */
export const step = (number: number, label: string, body: Body, note?: Body | null) => html`
  <div class="row step" data-step=${number}><span class="label">${label}</span><div>${body}${note ? html`<small class="note">${note}</small>` : ''}</div></div>`;
