// The app's one folder window: walks the folders of this PC inside the app and answers with the chosen one, or null.
// It only answers; what the folder is for (saving, registering) is the asking screen's.
import { css, html, nothing } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { readPcFolder, type PcFolder, type PcFolderList } from '../../data/pc-folders.ts';
import { isAbort } from '../../data/live.ts';
import { AskWindow, askFrame } from '../ask-window.ts';
import { base } from '../base.ts';
import { controls } from '../controls.ts';

type Request = { initialPath?: string; title?: string; signal?: AbortSignal; shortcuts?: readonly PcFolder[] };

/** Shortcuts that share a name (two folders called "models") are told apart by the folder they stand in. */
export const namedShortcuts = (shortcuts: readonly PcFolder[]) => shortcuts.map(({ name, path }) => ({ path,
  name: shortcuts.filter(other => other.name === name).length > 1 ? path.split(/[\\/]/).filter(Boolean).slice(-2).join(' › ') : name || path }));

class FolderWindow extends AskWindow<string | null> {
  static properties = { heading: {}, shortcuts: { attribute: false }, typed: { state: true }, folder: { state: true }, roots: { state: true }, loading: { state: true }, error: { state: true } };
  declare heading: string;
  declare shortcuts: PcFolder[];
  /** The path in the field: the person's own words until a folder answers. */
  declare typed: string;
  declare folder: PcFolderList | null;
  declare roots: PcFolder[];
  declare loading: boolean;
  declare error: string;
  protected readonly none = null;
  #reading = new AbortController();

  constructor() { super(); this.heading = ''; this.shortcuts = []; this.typed = ''; this.folder = null; this.roots = []; this.loading = true; this.error = ''; }

  static styles = [base, controls, askFrame, css`
    dialog { --ask-width: 820px; display: grid; grid-template-rows: auto auto auto minmax(0, 1fr) auto; height: min(750px, 88dvh); padding: 36px 40px 30px; overflow: hidden; }
    header { display: flex; align-items: baseline; gap: var(--spacing-24); margin-bottom: var(--spacing-24); }
    h2 { flex: 1; font-size: var(--font-size-28); }
    form { display: flex; align-items: flex-end; gap: var(--spacing-16); }
    label { flex: 1; }
    form .word { height: var(--spacing-48); }
    .places { display: flex; flex-wrap: wrap; gap: var(--spacing-8) var(--spacing-24); margin: var(--spacing-16) 0; font-size: var(--font-size-14); }
    .folders { display: grid; grid-template-columns: 190px minmax(0, 1fr); min-height: 0; border-top: 1px solid var(--color-line); border-bottom: 1px solid var(--color-line); }
    .folders:not(:has(aside)) { grid-template-columns: minmax(0, 1fr); }
    aside { border-right: 1px solid var(--color-line); }
    aside, .list { --focus-gap: -2px; min-height: 0; padding: var(--spacing-8) 0; overflow: auto; scrollbar-width: thin; outline: 0; }
    aside { padding-right: var(--spacing-8); }
    .list { padding-left: var(--spacing-8); }
    .row { display: flex; align-items: center; gap: var(--spacing-12); width: 100%; min-height: 42px; padding: 0 var(--spacing-12); border-radius: var(--radius-10); text-align: left; transition: background var(--duration-fast); }
    .row:hover:not(:disabled) { background: var(--color-line); }
    .row span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    svg { flex: none; width: 17px; height: 17px; fill: none; stroke: var(--color-ink-subtle); stroke-width: 1.5; }
    .list p { margin: var(--spacing-16) var(--spacing-12); color: var(--color-ink-muted); }
    .error { margin: 0 0 var(--spacing-12); color: var(--color-danger); overflow-wrap: anywhere; }
    footer { display: flex; align-items: center; gap: var(--spacing-24); margin-top: var(--spacing-24); }
    footer p { flex: 1; min-width: 0; margin: 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    footer b { display: block; color: var(--color-ink); font-weight: var(--weight-regular); overflow-wrap: anywhere; }
    .primary { height: 44px; }
  `];

  render() {
    const { folder, loading } = this, rows = folder?.path ? folder.items ?? [] : this.roots;
    const word = (text: string, path: string, disabled = false) => html`<button type="button" class="word" title=${path || nothing} ?disabled=${loading || disabled} @click=${() => this.browse(path)}>${text}</button>`;
    return html`<dialog aria-labelledby="heading">
      <header><h2 id="heading">${this.heading}</h2><button type="button" class="quiet" @click=${this.leave}>${koEn('취소', 'Cancel')}</button></header>
      <form @submit=${(event: Event) => { event.preventDefault(); void this.browse(this.typed); }}>
        <label class="field box"><span>${koEn('폴더 경로', 'Folder path')}</span><input .value=${this.typed} placeholder=${koEn('폴더의 전체 경로 입력', 'Enter a full folder path')} autocomplete="off" spellcheck="false"
          @input=${(event: Event) => { this.typed = (event.target as HTMLInputElement).value; }}></label>
        <button class="word" ?disabled=${loading}>${koEn('이동', 'Go')}</button></form>
      <div><div class="places">${word(koEn('내 PC / 홈', 'Locations'), '')}${word(koEn('상위 폴더', 'Up one folder'), folder?.parent ?? '', !folder?.parent)}
        ${this.shortcuts.map(({ name, path }) => word(name, path))}</div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}</div>
      <div class="folders" aria-busy=${loading}>
        ${folder?.path && this.roots.length ? html`<aside aria-label=${koEn('내 PC / 홈', 'Locations')}>${this.roots.map(this.#row)}</aside>` : nothing}
        <div class="list" tabindex="-1" aria-label=${koEn('현재 폴더', 'Current folder')}>${loading ? html`<p role="status">${koEn('폴더 불러오는 중…', 'Loading folders…')}</p>`
          : rows.length ? rows.map(this.#row) : this.error ? nothing : html`<p>${koEn('하위 폴더가 없습니다.', 'This folder has no subfolders.')}</p>`}</div></div>
      <footer><p>${koEn('선택할 폴더', 'Folder to select')}<b>${folder?.path || koEn('위치를 선택하세요', 'Choose a location')}</b></p>
        <button type="button" class="primary" ?disabled=${loading || Boolean(this.error) || !folder?.path} @click=${() => this.answer(folder!.path)}>${koEn('현재 폴더 선택', 'Select this folder')}</button></footer>
    </dialog>`;
  }
  #row = ({ name, path }: PcFolder) => html`<button type="button" class="row" title=${path} ?disabled=${this.loading} @click=${() => this.browse(path)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5h6l2 2h10v12H3Z"/></svg><span>${name === 'Home' ? koEn('홈', 'Home') : name || path}</span></button>`;

  async browse(path: string) {
    this.#reading.abort();
    const { signal } = this.#reading = new AbortController();
    this.loading = true; this.error = ''; this.typed = path;
    // The places at the side do not wait for the folder: a folder that cannot be opened still leaves a way on.
    if (path && !this.roots.length) void readPcFolder('', signal).then(({ roots }) => { this.roots = roots ?? []; }).catch(() => {});
    try {
      const folder = await readPcFolder(path, signal);
      this.folder = folder; this.typed = folder.path || ''; if (folder.roots?.length) this.roots = folder.roots;
    } catch (error) {
      if (isAbort(error)) return;
      this.error = (error as Error).message || koEn('폴더를 불러오지 못했습니다.', 'The folders could not be loaded.');
    }
    if (signal.aborted) return;
    this.loading = false;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(this.error ? 'input' : '.list')?.focus();
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#reading.abort(); }
}
customElements.define('awiw-folder-window', FolderWindow);

export function chooseFolder({ initialPath = '', title = koEn('폴더 선택', 'Choose a folder'), signal, shortcuts = [] }: Request = {}) {
  const view = new FolderWindow();
  view.heading = title; view.shortcuts = namedShortcuts(shortcuts.filter(item => item?.path));
  const answered = view.ask(signal);
  if (view.isConnected) void view.browse(String(initialPath || ''));
  return answered;
}
