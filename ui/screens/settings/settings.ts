// The settings screen: the globe of light with the 15 items going round it, and, with one open, its page on the right.
// The element makes the globe scene once and keeps it while it is on the page. show() moves between the 16 addresses:
// only the open item (the scene's focus) and the page element beside the globe change; the canvases, the samples, the
// turning and the six values the names read (each read by its own live value, shared with the pages) stay as they are.
import { LitElement, html, nothing } from 'lit';
import { base, motionReduced } from '../../parts/base.ts';
import { aiConnections, remoteConnection } from '../../data/ai-connections.ts';
import { appUpdates } from '../../data/app-updates.ts';
import { civitaiSettings } from '../../data/civitai-settings.ts';
import { downloadSettings } from '../../data/download-settings.ts';
import { youtubeStatus } from '../../data/youtube.ts';
import { getLocale } from '../../../shared/i18n.js';
import type { SettingsContext } from './index.ts';
import { placeOf, samePlace, type PageKind, type Place } from './route.ts';
import { globeView, pageHead, type GlobeItem } from './view.ts';
import { globe } from './globe/points.ts';
import { GlobeScene } from './globe/scene.ts';
import { frameStyles } from './styles.ts';
import { say, tr } from './text.ts';
import type { Leaf } from './rows.ts';
import { HomePage } from './leaves/home.ts';
import { ScreenPage } from './leaves/screen.ts';
import { StoragePage } from './leaves/storage.ts';
import { UpdatesPage } from './leaves/updates.ts';
import { CivitaiPage } from './leaves/civitai.ts';
import { YoutubePage } from './youtube/youtube.ts';
import { DownloadsPage } from './leaves/downloads.ts';
import { OpenAiPage } from './ai/openai.ts';
import { RemotePage } from './ai/remote.ts';
import { LocalAppPage } from './ai/local-app.ts';
import { serviceOf, type LocalApp } from './ai/view.ts';

/** Every page. A page is made for the open item: the web
 *  connection page learns which service, an app-on-this-PC page which app. */
const PAGES: Partial<Record<PageKind, (open: string, youtubeResult: string) => Leaf>> = {
  home: () => new HomePage(), screen: () => new ScreenPage(), storage: () => new StoragePage(), updates: () => new UpdatesPage(),
  civitai: () => new CivitaiPage(), downloads: () => new DownloadsPage(), youtube: (_, youtubeResult) => Object.assign(new YoutubePage(), { youtubeResult }), openai: () => new OpenAiPage(),
  remote: open => Object.assign(new RemotePage(), { service: serviceOf(open as 'remote' | 'grok' | 'gemini-web') }),
  'local-app': open => Object.assign(new LocalAppPage(), { app: open as LocalApp }),
};
const ARRIVAL = 1400;

export class Settings extends LitElement {
  static properties = { open: { type: Boolean, reflect: true } };
  static styles = [base, frameStyles];
  /** An item's page is open (the globe softens behind it). */
  declare open: boolean;
  context!: SettingsContext;
  #place: Place = { mode: 'globe', open: null };
  #page: Leaf | null = null;
  #scene: GlobeScene | null = null;
  #items: GlobeItem[] = [];
  #drawn = '';
  #watching: (() => void)[] = [];
  #arrival: ReturnType<typeof setTimeout> | undefined;

  constructor() { super(); this.open = false; }

  show(leaf: string, params: URLSearchParams) {
    const place = placeOf(leaf, params);
    if (samePlace(place, this.#place) && (place.mode === 'globe' || this.#page)) return;
    const moved = place.open !== this.#place.open;
    this.#place = place;
    this.open = place.mode === 'page';
    this.#scene?.focus(place.open);
    if (moved || place.mode === 'globe') {
      this.#page = place.mode === 'page' ? PAGES[place.page]?.(place.open, place.youtubeResult) ?? null : null;
      if (this.#page) {
        this.#page.context = this.context;
        this.#page.group = String(this.#items.find(item => item.id === place.open)?.group ?? 0);
        this.#page.item = place.mode === 'page' && this.#items.some(item => item.id === place.open) ? pageHead(this.#items, place.open) : null;
        this.#page.arriving = !motionReduced();
        const page = this.#page;
        clearTimeout(this.#arrival);
        this.#arrival = setTimeout(() => { page.arriving = false; }, ARRIVAL);
      }
    }
    this.requestUpdate();
    void this.updateComplete.then(() => { const inner = this.renderRoot.querySelector('.in'); if (inner) inner.scrollTop = 0; });
  }

  connectedCallback() {
    super.connectedCallback();
    const redraw = () => this.requestUpdate();
    this.#watching = [aiConnections, remoteConnection, civitaiSettings, youtubeStatus, downloadSettings, appUpdates].map(live => (live as { subscribe(watch: () => void): () => void }).subscribe(redraw));
    window.addEventListener('awiw:languagechange', redraw);
    this.#watching.push(() => window.removeEventListener('awiw:languagechange', redraw));
    this.addEventListener('mouseover', this.#over);
    this.addEventListener('mouseout', this.#out);
    this.addEventListener('pointermove', this.#move);
    if (this.#scene) this.#scene.start();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.#watching) stop();
    this.#watching = [];
    this.removeEventListener('mouseover', this.#over);
    this.removeEventListener('mouseout', this.#out);
    this.removeEventListener('pointermove', this.#move);
    clearTimeout(this.#arrival);
    this.#scene?.stop();
  }

  /** Whether the globe draws frames (the screen test reads it after the screen is left). */
  get drawing() { return this.#scene?.running ?? false; }

  firstUpdated() {
    const sheets = this.renderRoot.querySelectorAll('canvas');
    this.#scene = new GlobeScene(this, sheets[0], sheets[1]);
    this.#scene.focus(this.#place.open);
    this.#scene.start();
  }

  updated() {
    // The scene places the names it is given; given again only when a name, its words or its state changed.
    const labels = [...this.renderRoot.querySelectorAll<HTMLElement>('.names a')];
    const drawn = labels.map(label => label.className + label.textContent).join('|');
    if (drawn === this.#drawn || !this.#scene) return;
    this.#drawn = drawn;
    this.#scene.setItems(this.#items.map((item, index) => ({ id: item.id, group: item.group, near: item.near, tone: item.tone, label: labels[index] })));
  }

  #over = (event: Event) => {
    const path = event.composedPath() as HTMLElement[];
    const name = path.find(node => node.dataset?.id), legend = path.find(node => node.dataset?.group);
    this.#scene?.hover(name?.dataset.id ?? null);
    const group = legend?.dataset.group;
    this.#scene?.highlight(group === undefined ? null : group === 'cut' ? 3 : Number(group));
  };
  #out = (event: MouseEvent) => {
    if (event.relatedTarget && this.contains(event.relatedTarget as Node)) return;
    this.#scene?.hover(null); this.#scene?.highlight(null);
  };
  #move = (event: PointerEvent) => {
    const edge = this.getBoundingClientRect();
    this.#scene?.pointer((event.clientX - edge.left) / edge.width - .5, (event.clientY - edge.top) / edge.height - .5);
  };

  render() {
    const updates = appUpdates.get();
    const view = globeView({ ai: aiConnections.get(), remote: remoteConnection.get(), civitai: civitaiSettings.get(), youtube: youtubeStatus.get(),
      downloads: downloadSettings.get(), updates: { data: updates.data, error: updates.error }, locale: getLocale() === 'ko' ? 'ko' : 'en', city: globe().home.city });
    this.#items = view.items;
    if (this.#page && this.#place.open) { this.#page.group = String(view.items.find(item => item.id === this.#place.open)?.group ?? 0); this.#page.item = pageHead(view.items, this.#place.open); }
    return html`<canvas class="globe"></canvas><canvas class="moon"></canvas>
      <h1>${tr('title')}</h1>
      <div class="names">${view.items.map(item => html`<a href=${item.href} data-id=${item.id} class=${item.tone === 'bad' ? 'cut' : item.tone}
        tabindex=${this.open ? -1 : 0}><b>${say(item.name)}</b><small>${item.status ? say(item.status).replace(/^ · /, '') : ''}</small></a>`)}</div>
      <div class="foot"><div class="legend">${view.legend.map(entry => html`<button type="button" data-group=${entry.group}><i></i>${tr('legend', { name: tr(`group${entry.group}`), count: entry.count })}</button>`)}</div>
        <p>${tr('hint')}</p></div>
      <a class="back" href="#settings/general">${tr('back')}</a>
      <div class="pane"><div class="in">${this.#page ?? nothing}</div></div>`;
  }
}
customElements.define('awiw-settings', Settings);
declare global { interface HTMLElementTagNameMap { 'awiw-settings': Settings } }
