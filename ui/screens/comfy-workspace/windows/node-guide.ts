// The AWIW node guide window (awiw-comfy-node-guide, W18): the basic image flow as a row of node names, a search over
// nodes and connection rules, the list (connection topics, then the nodes by group: image workflow · text & prompts ·
// workflow tools · internal helpers) and, for the chosen one, its real ComfyUI capture (or its port and settings
// diagram), summary, connection rules, steps, notes and related nodes. It never touches the open workflow.
// Rebuilt from src/comfy-node-guide.js (2026-12-20, round 6); the texts are its three data files, moved here as they
// were. Opened from the workspace's "Node guide" and from the AWIW node pack window (workspace and Updates).
import { LitElement, css, html, nothing } from 'lit';
import { getLocale } from '../../../../shared/i18n.js';
import { base, emit } from '../../../parts/base.ts';
import { controls } from '../../../parts/controls.ts';
import '../../../parts/dialog/dialog.ts';
import { tg } from '../text.ts';
import { CONNECTION_GUIDE, NODE_CONNECTIONS } from './guide-connections.js';
import { NODE_GUIDE } from './guide-data.js';
import { NODE_GUIDE_IMAGES } from './guide-images.js';

type Words = { en?: unknown; ko?: unknown };
type Entry = { id: string; name: string; group: string; kind?: string; summary?: Words; steps?: Words; notes?: Words; inputs?: string[]; outputs?: string[]; controls?: string[]; related?: string[] };
type Topic = { id: string; title: Words; summary: Words; sections?: { title: Words; items: Words }[] };
const entries = NODE_GUIDE as unknown as Entry[], topics = CONNECTION_GUIDE as unknown as Topic[];
const connections = NODE_CONNECTIONS as unknown as Record<string, Words>, images = NODE_GUIDE_IMAGES as unknown as Record<string, string>;
const GROUPS = ['core', 'prompt', 'utility', 'internal'];
const CORE_ORDER = ['ModelStudio', 'LoRAStudio', 'EmptyLatentStudio', 'PromptEncoder', 'SamplerStudio', 'VAEDecodeStudio', 'ImagePreview', 'ImageRefiner', 'UpscaleStudio', 'GenerationArchive'];
const FLOW = ['ModelStudio', 'LoRAStudio', 'PromptEncoder', 'SamplerStudio', 'VAEDecodeStudio', 'ImagePreview', 'GenerationArchive'];
const screenshotIds = new Set(entries.filter(entry => entry.group !== 'internal').map(entry => entry.id));
const text = <T = string>(value: Words | undefined): T => (value?.[getLocale() === 'ko' ? 'ko' : 'en'] ?? value?.en ?? '') as T;
const list = (value: Words | undefined) => text<string[] | ''>(value) || [];

export class ComfyNodeGuide extends LitElement {
  static properties = { selected: { state: true }, query: { state: true }, failed: { state: true } };
  declare selected: string;
  declare query: string;
  /** Captures that did not load: the diagram shows instead (old imageFailed). */
  declare failed: ReadonlySet<string>;

  constructor() {
    super();
    this.selected = topics.find(topic => topic.id === 'connections')?.id ?? topics[0]?.id ?? entries[0]?.id ?? ''; this.query = ''; this.failed = new Set();
  }

  static styles = [base, controls, css`
    .intro { margin: calc(-1 * var(--spacing-16)) 0 0; color: var(--color-ink-muted); font-size: var(--font-size-14); line-height: 1.6; }
    .flow { display: flex; align-items: center; gap: 6px 10px; flex-wrap: wrap; margin: 40px 0 28px; color: var(--color-ink-subtle); font-size: var(--font-size-13); }
    .flow > span:first-child { margin-right: 8px; }
    .flow button { color: var(--color-ink-muted); font-size: var(--font-size-14); white-space: nowrap; transition: color var(--duration-fast); }
    .flow button:hover, .flow button[aria-pressed=true] { color: var(--color-ink); }
    .flow i { color: var(--color-ink-faint); font-style: normal; }
    .layout { display: grid; grid-template-columns: 236px minmax(0, 1fr); gap: 20px; height: min(614px, calc(88dvh - 290px)); min-height: 280px; }
    aside { display: flex; flex-direction: column; min-height: 0; }
    input[type=search] { box-sizing: border-box; width: 100%; min-height: 48px; padding: 10px 20px; border: 0; border-radius: var(--radius-pill); outline: 0;
      background: var(--color-raised-2); color: var(--color-ink); font: inherit; font-size: var(--font-size-14); }
    input[type=search]:focus-visible { box-shadow: var(--shadow-ring-accent); }
    input[type=search]::placeholder { color: var(--color-ink-subtle); }
    nav { flex: 1; min-height: 0; overflow: auto; padding-top: 22px; scrollbar-width: thin; }
    nav section.topics { padding-bottom: 12px; margin-bottom: 18px; border-bottom: 1px solid var(--color-line); }
    nav h3 { margin: 0 0 12px; color: var(--color-ink-subtle); font-size: var(--font-size-12); font-weight: var(--weight-regular); }
    nav section + section h3 { margin-top: 18px; }
    nav button { position: relative; display: block; width: 100%; padding: 6px 0 6px 18px; color: var(--color-ink-muted); font-size: var(--font-size-14); line-height: 1.6; text-align: left; transition: color var(--duration-fast); }
    nav button:hover { color: var(--color-ink); }
    nav button[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
    nav button[aria-pressed=true]::before { content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 2px; border-radius: var(--radius-4); background: var(--color-ink); }
    .empty { color: var(--color-ink-subtle); font-size: var(--font-size-13); }
    .content { display: grid; grid-template-columns: minmax(210px, .8fr) minmax(0, 1fr); align-content: start; gap: 24px; min-height: 0; overflow: auto; scrollbar-width: thin; }
    .content.topic { grid-template-columns: minmax(0, 1fr); }
    article h2 { margin: 0; font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.02em; }
    .summary { margin: 10px 0 22px; color: var(--color-ink-muted); font-size: var(--font-size-16); line-height: 1.65; }
    article h3 { margin: 22px 0 10px; font-size: var(--font-size-16); font-weight: var(--weight-bold); }
    article ol, article ul { margin: 0; padding-left: 19px; }
    article li { margin: 7px 0; font-size: var(--font-size-14); line-height: 1.85; overflow-wrap: anywhere; }
    .box { padding: 1px 16px 14px; border-radius: var(--radius-12); background: var(--color-raised-2); margin-bottom: 21px; }
    .box.notes { margin: 20px 0 0; }
    .related { display: flex; gap: 6px 14px; flex-wrap: wrap; }
    .card { margin: 0; overflow: hidden; border-radius: var(--radius-12); background: var(--color-raised-2); }
    .card figcaption { padding: 17px; background: color-mix(in srgb, var(--color-accent) 8%, transparent); }
    .card small { color: var(--color-accent); font-size: var(--font-size-10); letter-spacing: .05em; text-transform: uppercase; }
    .card h3 { margin: 6px 0 0; font-size: var(--font-size-16); }
    .ports { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; padding: 16px; }
    .port { display: flex; flex-direction: column; gap: 10px; min-width: 0; font-size: var(--font-size-11); }
    .port strong, .settings > strong { color: var(--color-ink-subtle); font-size: var(--font-size-10); font-weight: var(--weight-regular); letter-spacing: .05em; text-transform: uppercase; }
    .port span { position: relative; padding-left: 8px; overflow-wrap: anywhere; }
    .port span::before { content: ''; position: absolute; left: -5px; top: 4px; width: 5px; height: 5px; border-radius: 50%; background: var(--color-accent); }
    .port.outputs { text-align: right; }
    .port.outputs span { padding: 0 8px 0 0; }
    .port.outputs span::before { left: auto; right: -5px; background: var(--color-info); }
    .settings { display: flex; flex-direction: column; gap: 7px; padding: 4px 16px 17px; }
    .settings span { padding: 7px 9px; border-radius: var(--radius-8); background: var(--color-raised-1); font-size: var(--font-size-11); overflow-wrap: anywhere; }
    .settings details { margin-top: 3px; color: var(--color-ink-muted); font-size: var(--font-size-11); }
    .settings summary { padding: 4px 0; cursor: pointer; }
    .settings details > div { display: grid; gap: 7px; margin-top: 8px; color: var(--color-ink); }
    .note { margin: 12px 4px; color: var(--color-ink-subtle); font-size: var(--font-size-11); line-height: 1.6; }
    .shot { margin: 0; }
    .frame { padding: 10px; border-radius: var(--radius-12); background: var(--color-raised-2); }
    .shot img { display: block; width: auto; max-width: 100%; height: auto; margin: 0 auto; }
    .shot figcaption { margin: 10px 3px 16px; color: var(--color-ink-subtle); font-size: var(--font-size-11); line-height: 1.6; }
    .shot figcaption small { display: block; margin-top: 6px; }
    .structure > summary { padding: 8px 2px; color: var(--color-ink-muted); font-size: var(--font-size-12); cursor: pointer; }
    .structure > .card { margin-top: 8px; }
    footer { margin-top: var(--spacing-24); color: var(--color-ink-subtle); font-size: var(--font-size-13); line-height: 1.6; }
  `];

  private found(values: unknown[]) { return values.join(' ').toLocaleLowerCase().includes(this.query.toLocaleLowerCase()); }
  private choose(id: string, label: string, className = '') {
    return html`<button type="button" class=${className} data-id=${id} aria-pressed=${String(this.selected === id)} @click=${(event: Event) => this.pick(id, event)}>${label}</button>`;
  }
  /** Choosing from the flow, a related node or the overview link clears the search (old click handler). */
  private pick(id: string, event: Event) {
    if (!entries.some(entry => entry.id === id) && !topics.some(topic => topic.id === id)) return;
    const fromList = Boolean((event.currentTarget as HTMLElement).closest('nav'));
    if (!fromList) this.query = '';
    this.selected = id;
    void this.updateComplete.then(() => {
      this.renderRoot.querySelector('.content')?.scrollTo?.({ top: 0 });
      this.renderRoot.querySelector<HTMLElement>(`nav button[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    });
  }
  private navigation() {
    const nodes = entries.filter(entry => this.found([entry.name, text(entry.summary), ...list(entry.steps), ...(entry.controls ?? []), ...list(connections[entry.id])]));
    const guides = topics.filter(topic => this.found([text(topic.title), text(topic.summary), ...(topic.sections ?? []).flatMap(section => [text(section.title), ...list(section.items)])]));
    const groups = GROUPS.map(group => {
      const rows = nodes.filter(entry => entry.group === group);
      if (group === 'core') rows.sort((a, b) => CORE_ORDER.indexOf(a.id) - CORE_ORDER.indexOf(b.id));
      return rows.length ? html`<section><h3>${tg(group)}</h3>${rows.map(entry => this.choose(entry.id, entry.name))}</section>` : nothing;
    });
    if (!guides.length && !nodes.length) return html`<p class="empty">${tg('noResults')}</p>`;
    return html`${guides.length ? html`<section class="topics"><h3>${tg('connections')}</h3>${guides.map(topic => this.choose(topic.id, text(topic.title)))}</section>` : nothing}${groups}`;
  }
  private diagram(entry: Entry) {
    const port = (values: string[], side: string) => html`<div class="port ${side}"><strong>${tg(side)}</strong>${values.length ? values.map(value => html`<span>${value}</span>`) : html`<small>—</small>`}</div>`;
    const settings = entry.controls ?? [], spans = (values: string[]) => values.map(value => html`<span>${value}</span>`);
    return html`<figure class="card" data-group=${entry.group}><figcaption><small>AWIW ${tg(entry.group)}</small><h3>${entry.name}</h3></figcaption>
      ${entry.kind === 'frontend-tool' ? nothing : html`<div class="ports">${port(entry.inputs ?? [], 'inputs')}${port(entry.outputs ?? [], 'outputs')}</div>`}
      ${settings.length ? html`<div class="settings"><strong>${tg('controls')}</strong>${spans(settings.slice(0, 6))}${settings.length > 6 ? html`<details><summary>${tg('moreSettings')} (${settings.length - 6})</summary><div>${spans(settings.slice(6))}</div></details>` : nothing}</div>` : nothing}
    </figure><p class="note">${entry.id === 'NodePocket' ? tg('extension') : tg('diagram')}</p>`;
  }
  private visual(entry: Entry) {
    const path = images[entry.id];
    const source = entry.group !== 'internal' && screenshotIds.has(entry.id) && !this.failed.has(entry.id) && path === `/public/assets/node-guide/${entry.id}.webp` ? path : '';
    if (!source) return this.diagram(entry);
    const caption = tg(entry.kind === 'frontend-tool' ? 'actualTool' : 'actual');
    return html`<figure class="shot"><div class="frame"><img src=${source} alt=${`${entry.name} · ${caption}`} decoding="async" @error=${() => { this.failed = new Set([...this.failed, entry.id]); }}></div>
      <figcaption>${caption}${entry.kind === 'frontend-tool' ? nothing : html`<small>${tg('exampleNote')}</small>`}</figcaption></figure>
      <details class="structure"><summary>${tg('structure')}</summary>${this.diagram(entry)}</details>`;
  }
  private content() {
    const topic = topics.find(item => item.id === this.selected);
    if (topic) return html`<div class="content topic"><article><h2>${text(topic.title)}</h2><p class="summary">${text(topic.summary)}</p>
      ${(topic.sections ?? []).map(section => html`<section><h3>${text(section.title)}</h3><ul>${list(section.items).map(item => html`<li>${item}</li>`)}</ul></section>`)}</article></div>`;
    const entry = entries.find(item => item.id === this.selected) ?? entries[0];
    if (!entry) return html`<div class="content"></div>`;
    const rules = list(connections[entry.id]), notes = list(entry.notes);
    const related = (entry.related ?? []).map(id => entries.find(item => item.id === id)).filter((item): item is Entry => Boolean(item));
    return html`<div class="content"><div class="visual">${this.visual(entry)}</div>
      <article><h2>${entry.name}</h2><p class="summary">${text(entry.summary)}</p>
        ${rules.length ? html`<section class="box"><h3>${tg('connectionRules')}</h3><ul>${rules.map(item => html`<li>${item}</li>`)}</ul>${topics.some(item => item.id === 'connections') ? this.choose('connections', tg('connectionOverview'), 'word') : nothing}</section>` : nothing}
        <h3>${tg('steps')}</h3><ol>${list(entry.steps).map(step => html`<li>${step}</li>`)}</ol>
        ${notes.length ? html`<section class="box notes"><h3>${tg('notes')}</h3><ul>${notes.map(note => html`<li>${note}</li>`)}</ul></section>` : nothing}
        ${related.length ? html`<h3>${tg('related')}</h3><div class="related">${related.map(item => this.choose(item.id, item.name, 'word'))}</div>` : nothing}
      </article></div>`;
  }
  render() {
    const flow = FLOW.map(id => entries.find(entry => entry.id === id)).filter((entry): entry is Entry => Boolean(entry));
    return html`<awiw-dialog open size="wide" heading=${tg('title')} close-label=${tg('close')} @awiw-close=${(event: Event) => { event.stopPropagation(); emit(this, 'guide-close', {}); }}>
      <p class="intro">${tg('intro')}</p>
      <div class="flow"><span>${tg('flow')}</span>${flow.map((entry, index) => html`${index ? html`<i aria-hidden="true">→</i>` : nothing}${this.choose(entry.id, entry.name)}`)}</div>
      <div class="layout">
        <aside><input type="search" aria-label=${tg('search')} placeholder=${tg('search')} .value=${this.query} @input=${(event: Event) => { this.query = (event.target as HTMLInputElement).value; }}>
          <nav aria-label=${tg('title')}>${this.navigation()}</nav></aside>
        ${this.content()}
      </div>
      <footer>${tg('footer')}</footer>
    </awiw-dialog>`;
  }
}
customElements.define('awiw-comfy-node-guide', ComfyNodeGuide);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-node-guide': ComfyNodeGuide }
}
/** The guide as a screen opens it. */
export const nodeGuideWindow = (close: () => void) => html`<awiw-comfy-node-guide @guide-close=${close}></awiw-comfy-node-guide>`;
