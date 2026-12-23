// The permanent deletion of a character in the trash. The server first says what would go and what stays; nothing is deleted until the
// red button, which confirms exactly that list. A lost reply is answered by reading the saved result once, never by asking again.
import { css, html, nothing } from 'lit';
import '../../../shared/locales/character-delete.js';
import { characterDeletion, characterKeepReasons } from '../../../shared/character-deletion.js';
import { deletionReason, deletionRole, kept } from '../../../shared/director-work-trash.js';
import { getLocale, t } from '../../../shared/i18n.js';
import { AskWindow, askFrame } from '../ask-window.ts';
import { base } from '../base.ts';
import { controls } from '../controls.ts';

type Deletion = ReturnType<typeof characterDeletion>;
type Files = { name: string; role: string; path?: string; reason?: string; assetId?: string }[];
type Review = Omit<Awaited<ReturnType<Deletion['reviewDeletion']>>, 'deleting' | 'preserved'> & { deleting: Files; preserved: Files };
type Operation = {
  status: string; characterDeleted: boolean; deletedAssets: unknown[]; preservedAssets: Files;
  assetResults: { assetId?: string; name?: string; fileRemoval: string; metadataRemoved: boolean }[];
};
type Request = {
  deletion: Deletion; id: string; name: string;
  /** The saved revision to review. */
  revision(): number | Promise<number>;
  /** False once the character changed: nothing is sent. */
  current(revision: number): boolean;
  /** Whether the pictures made for it are ticked at first. */
  withFiles: boolean; signal?: AbortSignal;
};
/** Incomplete: the deletion was sent, but the character is not confirmed gone. */
type Answer = 'deleted' | 'incomplete' | 'cancel';
const word = (key: string, values = {}) => t('characterDelete.' + key, values);

class CharacterDelete extends AskWindow<Answer> {
  static properties = { request: { attribute: false }, phase: { state: true }, review: { state: true }, operation: { state: true }, withFiles: { state: true }, problem: { state: true }, detail: { state: true } };
  declare request: Request;
  declare phase: 'reviewing' | 'review' | 'confirming' | 'error' | 'result';
  declare review: Review | null;
  declare operation: Operation | null;
  declare withFiles: boolean;
  /** The word for what went wrong, and the server's own reason. */
  declare problem: string;
  declare detail: string;
  #revision = 0;
  #round = 0;
  #expiry = 0;

  constructor() { super(); this.phase = 'reviewing'; this.review = null; this.operation = null; this.withFiles = false; this.problem = ''; this.detail = ''; }
  protected get none(): Answer { return this.phase === 'result' ? 'incomplete' : 'cancel'; }
  protected get held() { return this.phase === 'confirming'; }

  static styles = [base, controls, askFrame, css`
    dialog { --ask-width: 560px; padding: 26px 26px 20px; }
    dialog[open] { display: flex; flex-direction: column; gap: var(--spacing-16); overflow: hidden; }
    header, footer { display: flex; align-items: flex-start; gap: var(--spacing-24); }
    header > div { flex: 1; min-width: 0; }
    header small { color: var(--color-ink-subtle); font-size: var(--font-size-12); }
    h2 { margin-top: var(--spacing-4); font-size: var(--font-size-22); }
    .body { min-height: 0; overflow: auto; scrollbar-width: thin; }
    p { margin: 0 0 var(--spacing-12); }
    .faint, h3 { color: var(--color-ink-subtle); font-size: var(--font-size-12); }
    h3 { margin: var(--spacing-16) 0 0; font-weight: var(--weight-regular); }
    label { display: flex; align-items: flex-start; gap: var(--spacing-12); cursor: pointer; }
    label input { flex: none; width: 17px; height: 17px; margin: 3px 0; accent-color: var(--color-accent); }
    label small { display: block; color: var(--color-ink-subtle); font-size: var(--font-size-12); }
    ul { max-height: 200px; margin: 0 0 var(--spacing-16); padding: 0; overflow: auto; scrollbar-width: thin; list-style: none; }
    li { padding: 9px 0; border-top: 1px solid var(--color-line); overflow-wrap: anywhere; }
    li small { display: block; color: var(--color-ink-subtle); font-size: var(--font-size-11); }
    .wait, .error { padding-left: var(--spacing-12); border-left: 2px solid var(--color-attention); color: var(--color-ink-muted); }
    .error { border-color: var(--color-danger); color: var(--color-danger); }
    footer { align-items: center; justify-content: flex-end; }
    .primary { height: 40px; font-size: var(--font-size-14); }
  `];

  render() {
    const { phase, review, operation } = this, done = phase === 'result', held = this.held;
    return html`<dialog aria-labelledby="heading">
      <header><div><small>${word('label')}</small><h2 id="heading">${this.request.name || word('title')}</h2></div>
        <button type="button" class="quiet" ?disabled=${held} @click=${this.leave}>${word(done || phase === 'error' ? 'close' : 'cancel')}</button></header>
      <div class="body"><p class="faint">${word('warning')}</p>
        ${done ? nothing : html`<label><input type="checkbox" .checked=${this.withFiles} ?disabled=${held} @change=${this.#pickFiles}><span>${word('option')}<small>${word('optionHelp')}</small></span></label>`}
        ${phase === 'reviewing' || held ? html`<p class="wait" role="status">${word(held ? 'confirming' : 'reviewLoading')}</p>` : nothing}
        ${this.problem ? html`<p class="error" role="alert">${word(this.problem)} ${this.detail}</p>` : nothing}
        ${review ? html`${this.#files('deleting', 'emptyDelete', review.deleting)}${this.#files('preserved', 'emptyKeep', kept(review.preserved))}` : nothing}
        ${operation && review ? this.#results(operation, review) : nothing}
        ${done || held ? nothing : html`<p class="wait">${word('nothingDeleted')}</p>`}
        ${review && !done ? html`<p class="faint">${word('expires', { time: new Date(review.expiresAt).toLocaleTimeString(getLocale()) })}</p>` : nothing}</div>
      <footer>${done ? html`<button type="button" class="word" @click=${this.leave}>${word('close')}</button>` : html`
        <button type="button" class="word" ?disabled=${held || phase === 'reviewing'} @click=${() => this.prepare()}>${word('reviewAgain')}</button>
        <button type="button" class="primary danger" data-confirm-delete ?disabled=${phase !== 'review'} @click=${this.#confirm}>${word(held ? 'confirming' : 'confirm')}</button>`}</footer>
    </dialog>`;
  }
  #files(title: string, empty: string, files: Files) {
    return html`<h3>${word(title, { count: files.length })}</h3>${files.length ? html`<ul>${files.map(file => html`<li>${file.name}
      <small>${word(deletionRole(file.role))}${file.reason ? ' · ' + word(deletionReason(file.reason, characterKeepReasons)) : nothing}</small>
      ${file.path ? html`<small>${file.path}</small>` : nothing}</li>`)}</ul>` : html`<p class="faint">${word(empty)}</p>`}`;
  }
  #results(operation: Operation, review: Review) {
    const rows = operation.assetResults, left = kept(operation.preservedAssets).length, missing = review.deleting.length - rows.length;
    const name = (row: Operation['assetResults'][number]) => row.name || review.deleting.find(file => file.assetId === row.assetId)?.name || word('unnamedFile');
    return html`<p class="faint">${word('deletedCount', { count: operation.deletedAssets.length })} · ${word('keptCount', { count: left })}</p>
      ${rows.length ? html`<h3>${word('fileResults')}</h3><ul>${rows.map(row => html`<li>${name(row)}
        <small>${word(row.fileRemoval === 'confirmed' ? 'fileRemoved' : 'fileRemovalUnknown')} · ${word(row.metadataRemoved ? 'recordRemoved' : 'recordRemovalUnknown')}</small></li>`)}</ul>
        ${missing > 0 ? html`<p class="faint">${word('missingFileResults', { count: missing })}</p>` : nothing}` : html`<p class="faint">${word('fileResultsUnknown')}</p>`}
      ${left ? html`<p class="wait">${word('keptLeft', { count: left })}</p>` : nothing}`;
  }
  #pickFiles = (event: Event) => { this.withFiles = (event.target as HTMLInputElement).checked; void this.prepare(); };
  #fail(problem: string, error?: unknown) { this.phase = 'error'; this.problem = problem; this.detail = String((error as { detail?: string } | undefined)?.detail ?? '').slice(0, 600); }

  async prepare() {
    const round = ++this.#round, { deletion, id } = this.request;
    clearTimeout(this.#expiry); this.review = null; this.phase = 'reviewing'; this.problem = this.detail = '';
    try {
      const revision = await this.request.revision();
      const review = await deletion.reviewDeletion({ request: deletion.request, id, revision, deleteMaterials: this.withFiles });
      if (round !== this.#round || !this.isConnected) return;
      if (!this.request.current(revision)) { this.leave(); return; }
      this.#revision = revision; this.review = review; this.phase = 'review';
      this.#expiry = window.setTimeout(() => this.#fail('expired'), Math.max(0, Date.parse(review.expiresAt) - Date.now()));
    } catch (error) {
      if (round === this.#round) this.#fail((error as { code?: string }).code === 'director_revision_conflict' ? 'stale' : 'reviewError', error);
    }
  }
  #confirm = async () => {
    const { deletion, id, current } = this.request, { review } = this;
    if (this.phase !== 'review' || !review) return;
    clearTimeout(this.#expiry);
    if (!current(this.#revision)) { this.#fail('stale'); return; }
    this.phase = 'confirming';
    const input = { request: deletion.request, id, review }, gone = (result: { operation?: Operation | null } | null) => Boolean(result?.operation?.characterDeleted);
    let result = await deletion.confirmDeletion(input).catch(() => null);
    if (!gone(result)) result = await deletion.readDeletion(input).catch(() => null) ?? result;
    this.phase = 'result';
    if (gone(result)) { this.answer('deleted'); return; }
    this.review = result?.review ?? review; this.operation = result?.operation ?? null;
    const status = this.operation?.status ?? '';
    this.problem = ['partial', 'failed', 'interrupted'].includes(status) ? status : status === 'applying' ? 'pending' : 'incomplete';
  };
  disconnectedCallback() { super.disconnectedCallback(); clearTimeout(this.#expiry); }
}
customElements.define('awiw-character-delete', CharacterDelete);

export function askCharacterDelete(request: Request) {
  const view = new CharacterDelete();
  view.request = request; view.withFiles = request.withFiles;
  const answered = view.ask(request.signal);
  if (view.isConnected) void view.prepare();
  return answered;
}
