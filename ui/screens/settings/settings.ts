// The settings screen: twelve names down one line, what each is now beside it. A few words to choose from are changed right
// there; anything longer opens beside the names, which stay where they are. The element is made once and keeps the values
// its lines read (each by its own live value, shared with the pages) while show() moves between the addresses.
import { LitElement, html, nothing } from 'lit';
import { base } from '../../parts/base.ts';
import { choices, choicesStyles } from '../../parts/choices.ts';
import { controls } from '../../parts/controls.ts';
import { aiConnections, remoteConnection } from '../../data/ai-connections.ts';
import { chooseLanguage } from '../../data/app-language.ts';
import { appUpdates } from '../../data/app-updates.ts';
import { nodeUpdates } from '../../data/node-updates.ts';
import { civitaiSettings } from '../../data/civitai-settings.ts';
import { downloadSettings, saveDownloads } from '../../data/download-settings.ts';
import { failureOf } from '../../data/live.ts';
import type { DownloadTransfer, Locale } from '../../data/settings-types.ts';
import { chooseWriter, homeWriter } from '../../data/home-writer.ts';
import type { WriterMode } from '../../data/home.ts';
import { starIsHere } from '../../data/star-presence.ts';
import { reminiqueSettings } from '../../data/reminique-settings.ts';
import { starPlace, watchStarPlace } from '../../data/star-place.ts';
import { storageCleanup } from '../../data/storage-cleanup.ts';
import { youtubeStatus } from '../../data/youtube.ts';
import { getLocale } from '../../../shared/i18n.js';
import type { SettingsContext } from './index.ts';
import { placeOf, samePlace, type PageKind, type Place } from './route.ts';
import { lineHref, lineOfItem, linesOf, screenView, type Entry, type Line } from './view.ts';
import { frameStyles } from './styles.ts';
import { say, tr } from './text.ts';
import type { Leaf } from './rows.ts';
import { HomePage } from './leaves/home.ts';
import { StoragePage } from './leaves/storage.ts';
import { ReminiquePage } from './leaves/reminique.ts';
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
const PAGES: Record<PageKind, (open: string, youtubeResult: string) => Leaf> = {
  home: () => new HomePage(), storage: () => new StoragePage(), updates: () => new UpdatesPage(), reminique: () => new ReminiquePage(),
  civitai: () => new CivitaiPage(), downloads: () => new DownloadsPage(), youtube: (_, youtubeResult) => Object.assign(new YoutubePage(), { youtubeResult }), openai: () => new OpenAiPage(),
  remote: open => Object.assign(new RemotePage(), { service: serviceOf(open as 'remote' | 'grok' | 'gemini-web') }),
  'local-app': open => Object.assign(new LocalAppPage(), { app: open as LocalApp }),
};
const LIST = '#settings/general';

export class Settings extends LitElement {
  static properties = { open: { type: Boolean, reflect: true } };
  static styles = [base, controls, choicesStyles, frameStyles];
  /** An item's page is open beside the names. */
  declare open: boolean;
  context!: SettingsContext;
  #place: Place = { mode: 'list', open: null };
  #page: Leaf | null = null;
  #motionNotSaved = false;
  #watching: (() => void)[] = [];

  constructor() { super(); this.open = false; }

  show(leaf: string, params: URLSearchParams) {
    const place = placeOf(leaf, params);
    if (samePlace(place, this.#place) && (place.mode === 'list' || this.#page)) return;
    if (place.open !== this.#place.open) {
      this.#page = place.mode === 'page' ? PAGES[place.page](place.open, place.youtubeResult) : null;
      if (this.#page) this.#page.context = this.context;
    }
    this.#place = place;
    this.open = place.mode === 'page';
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const pane = this.renderRoot.querySelector('.pane');
      if (pane) pane.scrollTop = 0;
      // what was pressed has stepped back: the keyboard goes on from the lit name
      if (this.open && this.shadowRoot?.activeElement?.closest('.v')) this.renderRoot.querySelector<HTMLElement>('.k[aria-current]')?.focus();
    });
  }

  connectedCallback() {
    super.connectedCallback();
    const redraw = () => this.requestUpdate();
    this.#watching = [aiConnections, remoteConnection, civitaiSettings, youtubeStatus, downloadSettings, appUpdates, nodeUpdates, storageCleanup, reminiqueSettings, homeWriter].map(live => (live as { subscribe(watch: () => void): () => void }).subscribe(redraw));
    this.#watching.push(watchStarPlace(redraw));
    for (const event of ['awiw:languagechange', 'awiw:uiscalechange', 'awiw:motionchange', 'awiw:star-here']) {
      window.addEventListener(event, redraw);
      this.#watching.push(() => window.removeEventListener(event, redraw));
    }
    window.addEventListener('keydown', this.#key);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.#watching) stop();
    this.#watching = [];
    window.removeEventListener('keydown', this.#key);
  }

  /** Escape closes the open item, unless something in it (a window, a question, a field being typed in) has its own use for it. */
  #key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !this.open) return;
    if (event.composedPath().some(node => node instanceof HTMLElement && node.matches('input, select, textarea, dialog, awiw-dialog, [popover]'))) return;
    location.hash = LIST;
  };

  /** A choice made on its own line. */
  #pick(line: Line, id: string) {
    if (line.id === 'language') void this.#language(id as Locale);
    else if (line.id === 'size') this.context.screen.setScale(id);
    else if (line.id === 'motion') { this.#motionNotSaved = !this.context.screen.setReducedMotion(id === 'less'); this.requestUpdate(); }
    else if (line.id === 'writer') void chooseWriter(id as WriterMode).catch(error => this.context.toast(failureOf(error).message, { kind: 'error' }));
    else void this.#engine(id as DownloadTransfer['engine']);
  }
  async #language(locale: Locale) {
    // said as a message: the shell draws the page again in the new language
    try { await chooseLanguage(locale); }
    catch { this.context.toast(tr('languageNotSaved'), { kind: 'error' }); }
  }
  async #engine(engine: DownloadTransfer['engine']) {
    try { await saveDownloads({ downloadTransfer: { ...downloadSettings.get().data!.downloadTransfer, engine } }); }
    catch (error) { this.context.toast(failureOf(error).message, { kind: 'error' }); }
  }

  #entry = (entry: Entry) => html`<a href=${entry.href} data-id=${entry.id} class=${entry.tone} title=${entry.status ? say(entry.status) : nothing}>${say(entry.word)}</a>
    ${entry.status && (entry.tone === 'bad' || entry.tone === 'unread') ? html`<small class=${entry.tone}>${say(entry.status)}</small>` : ''}`;

  #line = (line: Line, index: number) => {
    const current = this.#place.open !== null && lineOfItem(this.#place.open) === line.id, href = current || !lineHref(line) ? LIST : lineHref(line), name = say(line.name);
    return html`<div class="r" data-line=${line.id} style="--i:${index}">
      ${lineHref(line) || this.open ? html`<a class="k" href=${href} aria-current=${current ? 'page' : nothing}>${name}</a>` : html`<span class="k">${name}</span>`}
      <div class="v">${line.choice ? choices({ label: name, size: 'large', value: line.choice.value, onPick: id => this.#pick(line, id),
        options: line.choice.options.map(option => ({ id: option.id, label: say(option.label) })) }) : line.entries.map(this.#entry)}
        ${line.note ? html`<small class=${line.bad ? 'bad' : line.id === 'size' ? 'hint' : ''}>${say(line.note)}</small>` : ''}</div></div>`;
  };

  /** The open item's title: what its line says now; for the AIs their names, the open one large and the others one press away. */
  #title(line: Line) {
    if (line.entries.length > 1) return html`<h2>${line.entries.map(entry => html`<a href=${entry.href} data-id=${entry.id} aria-current=${entry.id === this.#place.open ? 'page' : nothing}>${say(entry.word)}</a>`)}</h2>`;
    return html`<h2 class=${line.entries[0]?.tone === 'bad' ? 'bad' : ''}>${say(line.id === 'downloads' ? line.name : line.entries[0].word)}</h2>`;
  }

  render() {
    const updates = appUpdates.get(), prefs = this.context.screen, open = this.#place.open;
    const groups = linesOf({ screen: screenView({ scale: prefs.scale(), locale: getLocale() === 'ko' ? 'ko' : 'en', reducedMotion: prefs.reducedMotion(), motionNotSaved: this.#motionNotSaved }),
      ai: aiConnections.get(), remote: remoteConnection.get(), civitai: civitaiSettings.get(), youtube: youtubeStatus.get(),
      downloads: downloadSettings.get(), updates: { data: updates.data, error: updates.error }, node: nodeUpdates.get(), storage: storageCleanup.get(),
      reminique: reminiqueSettings.get(), starShown: !starPlace().hidden, starHere: starIsHere(), writer: homeWriter.get(), now: Date.now() });
    const lines = groups.flat();
    return html`<nav aria-label=${tr('title')}>${groups.map(group => html`<div class="g">${group.map(line => this.#line(line, lines.indexOf(line)))}</div>`)}</nav>
      <div class="pane">${open ? this.#title(lines.find(line => line.id === lineOfItem(open))!) : ''}<div class="in">${this.#page ?? nothing}</div></div>
      <a class="close" href=${LIST}>${tr('close')}</a>`;
  }
}
customElements.define('awiw-settings', Settings);
declare global { interface HTMLElementTagNameMap { 'awiw-settings': Settings } }
