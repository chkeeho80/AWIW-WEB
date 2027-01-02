// The menu itself. Wide windows: a small island of icons; pointing at one brings its name and pages out beside it, and a
// light rests on the section in use. Narrow windows (720 px and less): a drawer with names, opened by the page's button.
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import { koEn } from '../../../shared/i18n.js';
import { activeWork } from '../../data/active-work.ts';
import { appUpdates } from '../../data/app-updates.ts';
import { environmentList, environmentOnShow } from '../../data/comfy-environments.ts';
import { comfyReleaseOf, comfyReleaseSeen } from '../../data/comfy-release.ts';
import { base, deepFocus } from '../../parts/base.ts';
import { zoomOf } from '../../parts/side-menu.ts';
import { Gear } from './gear.ts';
import './logo.ts';
import { Machine } from './machine.ts';
import { menuStyles } from './menu-style.ts';

type Page = { name: string; href: string; current: boolean };
/** One section. `caption` starts a group of sections; `pages` are named beside the icon, or under it in the drawer. */
export type MenuItem = {
  id: string; name: string; icon: string; href?: string; current: boolean; caption?: string; pages: Page[];
  /** Opens a window instead of a page. */
  press?(): void;
  /** Something waits there. */
  waiting?: boolean;
};
type MenuShell = {
  search(): void;
  /** A section or one of its pages was pressed (the page decides whether it opens afresh). */
  go(event: MouseEvent, href: string): void;
  /** The drawer opened or closed: the page behind it holds still. */
  drawer(open: boolean): void;
  /** Where the focus goes when the drawer closes: to the page, or back to the button that opens it. */
  toPage(): void;
  toButton(): void;
};
type Beside = { name: string; pages: Page[]; key?: string; from: Element };

customElements.define('awiw-machine', Machine);

const isNarrow = () => document.documentElement.dataset.uiViewport === 'mobile';

export class SideMenu extends LitElement {
  static styles = [base, menuStyles];
  static properties = { sections: { attribute: false }, tools: { attribute: false }, open: { type: Boolean, reflect: true }, narrow: { type: Boolean, reflect: true },
    beside: { state: true }, working: { state: true }, percent: { state: true }, newer: { state: true }, newerComfy: { state: true }, comfySeen: { state: true } };
  declare sections: MenuItem[];
  /** Records and Settings, under the line. */
  declare tools: MenuItem[];
  declare shell: MenuShell;
  declare open: boolean;
  declare narrow: boolean;
  declare private beside: Beside | null;
  declare private working: boolean;
  /** How far the work on show is; null while that is not known. */
  declare private percent: number | null;
  /** A new AWIW version waits. */
  declare private newer: boolean;
  /** The newer ComfyUI version that is out ('' = none), and whether Launcher was opened for it. */
  declare private newerComfy: string;
  declare private comfySeen: boolean;
  private comfyId = '';
  private stopComfy?: () => void;
  private stops: (() => void)[] = [];
  private hiding = 0;
  private lit = false;
  private gear = new Gear();

  constructor() {
    super();
    this.sections = []; this.tools = []; this.open = false; this.narrow = isNarrow();
    this.beside = null; this.working = false; this.percent = null; this.newer = false; this.newerComfy = ''; this.comfySeen = false;
  }
  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('awiw:uiscalechange', this.resized);
    document.addEventListener('keydown', this.keys);
    this.stops = [
      activeWork.subscribe(work => { this.working = !!work?.primary; this.percent = work?.percent ?? null; }),
      appUpdates.subscribe(({ data }) => { this.newer = data?.available === true; }),
      environmentList.subscribe(this.followComfy),
    ];
  }
  /** The mark speaks of the ComfyUI on show. */
  private followComfy = () => {
    const id = environmentOnShow()?.id ?? '';
    if (id === this.comfyId) return;
    this.stopComfy?.(); this.comfyId = id; this.newerComfy = '';
    this.stopComfy = id ? comfyReleaseOf(id).subscribe(({ data }) => {
      this.newerComfy = data?.available && data.latest || ''; this.comfySeen = comfyReleaseSeen() === this.newerComfy;
    }) : undefined;
  };
  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('awiw:uiscalechange', this.resized);
    document.removeEventListener('keydown', this.keys);
    for (const stop of this.stops) stop();
    this.stopComfy?.(); this.stopComfy = undefined; this.comfyId = '';
    clearTimeout(this.hiding); this.gear.stop();
  }

  /** How far into the window the island reaches (screen px); 0 for the drawer. */
  edge() { return this.narrow ? 0 : this.dock?.getBoundingClientRect().right ?? 0; }
  private get dock() { return this.renderRoot.querySelector('.dock'); }

  private resized = () => {
    const narrow = isNarrow();
    // Keyboard focus stays visible when the island becomes a drawer.
    if (narrow && !this.narrow && this.contains(document.activeElement)) this.shell.toButton();
    this.narrow = narrow; this.beside = null;
    if (narrow) this.gear.stop(); else this.open = false;
    void this.updateComplete.then(this.light);
  };
  private keys = (event: KeyboardEvent) => {
    if (event.key === 'Escape') this.beside = null;
    if (!this.open || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') this.close('toButton');
    if (event.key === 'Tab') {
      const stops = this.focusStops(), at = deepFocus();
      const next = event.shiftKey ? at === stops[0] ? stops.at(-1) : null : at === stops.at(-1) ? stops[0] : null;
      if (next) { event.preventDefault(); next.focus(); }
    }
  };
  private focusStops() {
    const machine = this.renderRoot.querySelector('awiw-machine')!;
    return [...this.renderRoot.querySelectorAll<HTMLElement>('a, button'), ...machine.shadowRoot!.querySelectorAll<HTMLElement>('a, [tabindex], select')]
      .filter(node => node.getClientRects().length && node !== this.renderRoot.querySelector('.scrim'));
  }
  private close(to: 'toPage' | 'toButton') {
    if (!this.open) return;
    this.open = false;
    void this.updateComplete.then(() => this.shell[to]());
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('sections')) this.beside = null;
  }
  protected updated(changed: PropertyValues<this>) {
    if (changed.has('open') && (this.open || changed.get('open'))) {
      this.shell.drawer(this.open);
      if (this.open) this.renderRoot.querySelector<HTMLElement>('nav a')?.focus();
    }
    this.light();
    this.turnGear();
    this.placeBeside();
  }

  /** The light slides along the island's edge to the section in use; it is out while that one is scrolled away. */
  private light = () => {
    const light = this.renderRoot.querySelector<HTMLElement>('.light'), current = this.dock?.querySelector('.item[aria-current]');
    if (!light) { this.lit = false; return; }
    if (!current) { light.hidden = true; this.lit = false; return; }
    const at = current.getBoundingClientRect(), view = this.dock!.getBoundingClientRect(), top = this.getBoundingClientRect().top;
    light.hidden = at.top < view.top - 2 || at.bottom > view.bottom + 2;
    if (light.hidden) return;
    if (!this.lit) light.style.transition = 'none';
    light.style.translate = `0 ${(at.top - top + at.height / 2) / zoomOf(this) - 10}px`;
    if (!this.lit) { void light.offsetWidth; light.style.transition = ''; this.lit = true; }
  };
  private turnGear(pointed = false) {
    const gear = this.renderRoot.querySelector('[data-id=settings] .icon');
    if (gear) this.gear.turn(gear, this.newer, pointed);
  }

  private show(event: Event, name: string, pages: Page[] = [], key?: string) {
    const from = event.currentTarget as Element;
    if (this.narrow || event.type === 'focus' && !from.matches(':focus-visible') || (event as PointerEvent).pointerType === 'touch') return;
    clearTimeout(this.hiding);
    if (this.beside?.from !== from) this.beside = { name, pages, key, from };
  }
  private hideSoon = () => { clearTimeout(this.hiding); this.hiding = window.setTimeout(() => { this.beside = null; }, 180); };
  private hide = () => { clearTimeout(this.hiding); this.beside = null; };
  private placeBeside() {
    const card = this.renderRoot.querySelector<HTMLElement>('.beside');
    if (!card || !this.beside) return;
    if (!card.matches(':popover-open')) card.showPopover();
    const at = this.beside.from.getBoundingClientRect(), zoom = zoomOf(this), height = card.getBoundingClientRect().height;
    card.style.left = `${this.edge() / zoom + 8}px`;
    card.style.top = `${Math.max(8, Math.min(innerHeight - height - 8, at.top + at.height / 2 - 21)) / zoom}px`;
  }
  private scrolled = () => { this.hide(); this.light(); };

  private go(event: MouseEvent, href: string) {
    this.hide(); this.shell.go(event, href); this.close('toPage');
  }

  private icon(name: string) { return html`<i class="icon" style=${styleMap({ '--icon': `url("/public/icons/${name}.svg")` })}></i>`; }
  private item(item: MenuItem) {
    const { press } = item;
    if (press) return html`<button class="item" data-id=${item.id} aria-label=${item.name} @click=${() => { this.hide(); this.close('toPage'); press(); }}
        @focus=${(event: Event) => this.show(event, item.name)} @blur=${this.hideSoon}
        @pointerenter=${(event: Event) => this.show(event, item.name)} @pointerleave=${this.hideSoon}>
        ${this.icon(item.icon)}${this.narrow ? item.name : nothing}${item.waiting ? html`<span class="new" aria-hidden="true"></span>` : nothing}</button>`;
    const own = item.id === 'settings' && this.newer, comfy = item.id === 'comfy' && this.newerComfy && !this.comfySeen, waiting = own || comfy;
    const name = own ? `${item.name} · ${koEn('AWIW 새 버전이 있습니다', 'AWIW update available')}`
      : comfy ? `${item.name} · ${koEn(`새 버전 ${this.newerComfy}`, `${this.newerComfy} is out`)}` : item.name;
    const href = own ? '#settings/updates' : item.href!, turn = (pointed: boolean) => { if (item.id === 'settings') this.turnGear(pointed); };
    return html`${this.narrow && item.caption ? html`<p class="caption" role="presentation">${item.caption}</p>` : nothing}
      <a class="item" data-id=${item.id} href=${href} part=${item.current ? 'current' : nothing} aria-label=${name} aria-current=${item.current ? 'page' : nothing}
        @click=${(event: MouseEvent) => this.go(event, href)} @focus=${(event: Event) => this.show(event, name, item.pages)} @blur=${this.hideSoon}
        @pointerenter=${(event: Event) => { this.show(event, name, item.pages); turn(true); }} @pointerleave=${() => { this.hideSoon(); turn(false); }}>
        ${this.icon(item.icon)}${this.narrow ? item.name : nothing}
        ${waiting ? html`<span class="new" aria-hidden="true">${this.narrow ? koEn('새 버전', 'New version') : nothing}</span>` : nothing}</a>
      ${this.narrow && item.current && item.pages.length ? html`<div class="pages">${item.pages.map(page => html`
        <a href=${page.href} aria-current=${page.current ? 'page' : nothing} @click=${(event: MouseEvent) => this.go(event, page.href)}>${page.name}</a>`)}</div>` : nothing}`;
  }
  protected render() {
    const search = koEn('검색 · 이동', 'Search and navigate'), beside = this.beside;
    return html`
      ${this.narrow ? html`<button class="scrim" tabindex="-1" aria-label=${koEn('메뉴 닫기', 'Close the menu')} @click=${() => this.close('toButton')}></button>` : nothing}
      <div class="body">
        <div class="dock glass">
          <a class="brand" href="#home/overview" aria-label=${koEn('AWIW 홈', 'AWIW home')} @click=${() => { this.hide(); this.close('toPage'); }}
            @focus=${(event: Event) => this.show(event, koEn('AWIW 홈', 'AWIW home'))} @blur=${this.hideSoon}
            @pointerenter=${(event: Event) => { this.show(event, koEn('AWIW 홈', 'AWIW home')); this.renderRoot.querySelector('awiw-logo')?.point(); }} @pointerleave=${this.hideSoon}>${this.narrow
              ? html`<img src="/public/brand/awiw-wordmark-light.png" width="98" alt="" draggable="false">`
              : html`<awiw-logo .working=${this.working} .percent=${this.percent}></awiw-logo>`}</a>
          <button class="item" data-id="search" aria-label=${search} @click=${() => { this.hide(); this.shell.search(); }}
            @focus=${(event: Event) => this.show(event, search, [], 'Ctrl K')} @blur=${this.hideSoon}
            @pointerenter=${(event: Event) => this.show(event, search, [], 'Ctrl K')} @pointerleave=${this.hideSoon}>
            ${this.icon('search')}${this.narrow ? html`${koEn('검색', 'Search')}<kbd>Ctrl K</kbd>` : nothing}</button>
          <nav class="sections" aria-label=${koEn('작업 공간', 'Workspaces')} @scroll=${this.scrolled}>${repeat(this.sections, item => item.id, item => this.item(item))}</nav>
          <nav class="tools" aria-label=${koEn('공통 도구', 'Utilities')}>${repeat(this.tools, item => item.id, item => this.item(item))}</nav>
        </div>
        ${this.narrow ? nothing : html`<i class="light" hidden></i>`}
        <awiw-machine ?narrow=${this.narrow} .quiet=${this.sections.some(item => ['home', 'edit'].includes(item.id) && item.current)}><slot name="work" slot="work"></slot></awiw-machine>
      </div>
      ${beside ? html`<nav class="beside glass" popover="manual" aria-label=${beside.name} @pointerenter=${() => clearTimeout(this.hiding)} @pointerleave=${this.hideSoon}>
        <p>${beside.name}${beside.key ? html`<kbd>${beside.key}</kbd>` : nothing}</p>
        ${beside.pages.map(page => html`<a href=${page.href} aria-current=${page.current ? 'page' : nothing} @click=${this.hide}>${page.name}${this.newerComfy && page.href.endsWith('comfy/launcher') ? html`<small>${this.newerComfy}</small>` : nothing}</a>`)}</nav>` : nothing}`;
  }
}
