// One line to type on, over any page: the app's pages by name, and pictures, videos and sounds from the library.
// It only opens things; it never changes the work on show or starts anything.
import { LitElement, html, nothing } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { koEn } from '../../../shared/i18n.js';
import { findAnyMedia, thumbnail, type FoundMedia } from '../../data/library-media.ts';
import { base, deepFocus } from '../../parts/base.ts';
import { placesFor, type Place } from './places.ts';
import { searchStyles } from './style.ts';

type Shell = { places(): Place[]; go(route: string): void; openMedia(id: string, options: { mediaType: string }): void };

export class AppSearch extends LitElement {
  static styles = [base, searchStyles];
  static properties = { words: { state: true }, found: { state: true }, looking: { state: true }, unread: { state: true } };
  declare shell: Shell;
  declare private words: string;
  declare private found: FoundMedia[];
  /** The library has been asked and has not answered: "nothing found" is not true yet. */
  declare private looking: boolean;
  /** The library did not answer. */
  declare private unread: boolean;
  private request = new AbortController();
  private pause = 0;

  constructor() { super(); this.words = ''; this.found = []; this.looking = this.unread = false; }
  connectedCallback() {
    super.connectedCallback();
    document.addEventListener('keydown', this.shortcut);
    window.addEventListener('awiw:languagechange', this.again);
    window.addEventListener('popstate', this.away);
  }
  disconnectedCallback() {
    super.disconnectedCallback(); this.stop();
    document.removeEventListener('keydown', this.shortcut);
    window.removeEventListener('awiw:languagechange', this.again);
    window.removeEventListener('popstate', this.away);
  }
  private again = () => this.requestUpdate();
  /** Back and Forward change the page under it: it does not stay over another one. */
  private away = () => this.dialog.close();
  private shortcut = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); void this.show(); }
  };
  private get dialog() { return this.renderRoot.querySelector('dialog')!; }

  async show() {
    if (this.dialog.open) return;
    this.look('');
    await this.updateComplete;
    this.dialog.showModal();
    this.renderRoot.querySelector('input')!.focus();
  }

  private stop = () => { clearTimeout(this.pause); this.request.abort(); };
  private look(words: string) {
    this.stop();
    this.words = words; this.found = []; this.unread = false; this.looking = words.trim().length > 1;
    if (this.looking) this.pause = window.setTimeout(this.ask, 240);
  }
  private ask = async () => {
    const { signal } = this.request = new AbortController();
    // Without the library the pages can still be reached.
    const found = await findAnyMedia(this.words.trim(), signal).catch(() => null);
    if (!signal.aborted) { this.found = found || []; this.unread = !found; this.looking = false; }
  };

  private keys(event: KeyboardEvent) {
    if (event.isComposing || !['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const input = this.renderRoot.querySelector('input')!, lines = [...this.renderRoot.querySelectorAll<HTMLElement>('.line')];
    const at = lines.indexOf(deepFocus()!);
    if (event.key === 'Enter') { if (event.target !== input) return; lines[0]?.click(); }
    else (event.key === 'ArrowDown' ? lines[Math.min(at + 1, lines.length - 1)] : at > 0 ? lines[at - 1] : input)?.focus();
    event.preventDefault();
  }
  private go(event: Event, place: Place) { event.preventDefault(); this.dialog.close(); this.shell.go(place.route); }
  private open(item: FoundMedia) { this.dialog.close(); this.shell.openMedia(item.id, { mediaType: item.mediaType }); }

  private icon(name: string) { return html`<i class="icon" style=${styleMap({ '--icon': `url("/public/icons/${name}.svg")` })}></i>`; }
  private media(item: FoundMedia) {
    const size = item.width && item.height ? `${item.width} × ${item.height}` : '';
    return html`<button class="line" @click=${() => this.open(item)}>
      ${item.mediaType === 'audio' ? this.icon('music') : html`<img src=${thumbnail(item.id)} alt="" loading="lazy">`}
      <span>${item.name || item.file}</span><small>${[item.format, size].filter(Boolean).join(' · ')}</small></button>`;
  }

  protected render() {
    const places = placesFor(this.shell?.places() ?? [], this.words), hint = koEn('자산·작업 공간·설정 찾기', 'Find assets, workspaces and settings');
    return html`<dialog aria-label=${koEn('검색 · 이동', 'Search and navigate')} @keydown=${this.keys} @close=${this.stop}>
      <div class="ask">
        <label>${this.icon('search')}<input type="search" autocomplete="off" aria-label=${hint} placeholder=${hint}
          .value=${this.words} @input=${(event: InputEvent) => this.look((event.target as HTMLInputElement).value)}></label>
        <button class="close" aria-label=${koEn('패널 닫기', 'Close panel')} @click=${() => this.dialog.close()}>Esc</button>
      </div>
      <div class="results" aria-live="polite">
        ${places.length ? html`<h3>${koEn('작업 공간', 'Workspaces')}</h3>${places.map(place => html`<a class="line" href=${'#' + place.route} @click=${(event: Event) => this.go(event, place)}>
          <span>${place.title}</span><small>${place.section}</small></a>`)}` : nothing}
        ${this.found.length ? html`<h3>${koEn('자산', 'Assets')}</h3>${this.found.map(item => this.media(item))}` : nothing}
        ${places.length || this.found.length || this.looking ? nothing : html`<p>${this.unread ? koEn('지금은 자산을 찾지 못했어요. 잠시 뒤에 다시 찾아 주세요.', 'Assets could not be searched just now. Try again in a moment.') : koEn('일치하는 작업 공간이나 자산이 없어요.', 'No matching workspaces or assets.')}</p>`}
      </div>
    </dialog>`;
  }
}
