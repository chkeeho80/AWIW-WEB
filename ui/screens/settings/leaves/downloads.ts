// ⑪ Downloads: how models are downloaded (automatic, built-in or aria2, with the size that goes to aria2 and the
// connections per file, and where aria2 is), the folder they are saved in, whether a download first says where it goes,
// a folder for each kind and family, folders for the Model Hub parts, and "where will it go?" worked out from what is on
// the page. Everything is a draft until Save; the bottom line says what changed and puts it back. Folders are chosen in
// the app's one folder window (context.chooseFolder), opened with the registered model folders as shortcuts.
import { css, html } from 'lit';
import { choices } from '../../../parts/choices.ts';
import '../../../parts/folder-field/folder-field.ts';
import { downloadSettings, readModelSources, saveDownloads } from '../../../data/download-settings.ts';
import { failureOf, isAbort } from '../../../data/live.ts';
import type { DownloadTransfer } from '../../../data/settings-types.ts';
import type { FolderShortcut } from '../../../parts/folder-field/folder-field.ts';
import { DOWNLOAD_GROUPS, HUB_DOWNLOAD_ROLES } from '../../../../shared/download-categories.js';
import { FAMILY_DESCRIPTIONS, FAMILY_ORDER } from '../../../../shared/model-families.js';
import { getLocale } from '../../../../shared/i18n.js';
import { Leaf, row } from '../rows.ts';
import { say, tr } from '../text.ts';
import type { Phrase } from '../../../text/phrase.ts';
import { HUB_KIND, customFolders, draftChanges, draftOf, folderRow, layOver, placesOf, withFolder, type DownloadDraft } from './downloads-draft.ts';

const FAMILIES = FAMILY_ORDER as unknown as Readonly<Record<string, readonly string[]>>;
const DESCRIPTIONS = FAMILY_DESCRIPTIONS as unknown as Readonly<Record<string, string>>;
const ENGINES = ['auto', 'builtin', 'aria2'] as const;
type Preview = { source: 'civitai' | 'hub'; group: string; family: string; role: string };
const words = (value: string | Phrase) => typeof value === 'string' ? value : say(value);

/** What is stored and what the person made of it. Kept here, so that leaving the page does not lose what is not saved yet. */
const held: { saved: DownloadDraft | null; draft: DownloadDraft | null } = { saved: null, draft: null };

export class DownloadsPage extends Leaf {
  static styles = [...Leaf.styles, css`
    /* a folder line: on the page the field with Choose and Clear beside it, the inheritance and the real folder under it */
    .path .where { margin: 8px 0 0; font-size: var(--font-size-credit-note); color: var(--color-ink-faint); overflow-wrap: anywhere; }
    .path.custom .inheritance { color: var(--color-ink); }
    .path.base { max-width: calc(var(--credit) * 820); }
    .mono-field { max-width: calc(var(--credit) * 1090); }
    /* in the folds: the name, then the folder it goes to; the field shows when the line is pointed at or set */
    .folders { padding: 12px 0 6px; }
    .more .path { display: grid; grid-template-columns: max(150px, var(--credit) * 230) minmax(0, 1fr); align-items: center; gap: 18px; min-height: 46px; padding: 2px 12px; margin: 0 -12px;
      border-radius: var(--radius-12); transition: background var(--duration-fast); }
    .more .path:is(:hover, :focus-within) { background: var(--color-raised-1); }
    .more .path .name { font-size: var(--font-size-credit-act); font-weight: var(--weight-medium); color: var(--color-ink-muted); overflow-wrap: anywhere; }
    .more .path.custom .name { color: var(--color-ink); }
    .more .path .main { min-width: 0; }
    .more .path .where { margin: 0; font: var(--font-size-credit-note) var(--font-family-mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .more .path .inheritance, .more .path .inheritance + * { display: none; }
    .more .path .where span:last-child { display: inline; }
    .more .path.inherited:not(:hover, :focus-within) awiw-folder-field { display: none; }
    .more .path:is(:hover, :focus-within, .custom) .where { display: none; }
    .more.in .path { min-height: 42px; }
    .more.in .path .name { font-size: var(--font-size-credit-act); font-weight: var(--weight-regular); }
    details.more > summary small { font-size: var(--font-size-credit-note); color: var(--color-ink-faint); }
    details.more.in { padding: 0 0 6px 22px; }
    details.more.in > summary { font-size: var(--font-size-credit-note); }
    .fold-note { margin: 10px 0 0; max-width: calc(var(--credit) * 900); font-size: var(--font-size-credit-note); line-height: 1.6; color: var(--color-ink-subtle); }
    .fold-note.foot { margin-top: 18px; }
    /* the numbers for aria2 on one line */
    .numbers { margin-top: 14px; font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
    .numbers label { color: var(--color-ink-muted); }
    .numbers > span:not(.field) { margin-right: 14px; }
    .numbers .num { flex: 0 0 max(96px, var(--credit) * 110); } .numbers .num.short { flex-basis: max(64px, var(--credit) * 72); }
    .num input { text-align: right; }
    .mono-field input { font-family: var(--font-family-mono); }
    /* where will it go */
    .try { padding-top: 12px; }
    .try .line .field { flex: 1 1 0; }
    .try-path { margin: 14px 0 6px; font: var(--font-size-credit-act) var(--font-family-mono); color: var(--color-ink); overflow-wrap: anywhere; }
    .try small { display: block; font-size: var(--font-size-credit-note); color: var(--color-ink-faint); }
    /* the changes and their save stay at the bottom of the page */
    .save-row { position: sticky; bottom: 0; display: flex; align-items: center; flex-direction: row-reverse; justify-content: flex-end; gap: 18px; margin-top: 10px; padding: 18px 0 10px;
      background: linear-gradient(to top, var(--color-stage) 62%, transparent); }
    .save-row.idle { visibility: hidden; }
    .save-row [role=status] { font-size: var(--font-size-credit-note); color: var(--color-ink); }
  `];
  #busy = false;
  #error = '';
  #open = new Set<string>();
  #preview: Preview = { source: 'civitai', group: 'loras', family: 'IL', role: 'loras' };
  #shortcuts: FolderShortcut[] = [];
  #reading = new AbortController();
  #watching: (() => void) | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.#reading = new AbortController();
    // the registered model folders are only shortcuts in the folder window: a failed read changes nothing on the page
    readModelSources(this.#reading.signal).then(items => {
      this.#shortcuts = items.filter(item => typeof item.path === 'string').map(item => ({ name: item.name || item.path, path: item.path }));
      this.requestUpdate();
    }, () => {});
    this.#watching = downloadSettings.subscribe(({ data }) => {
      // another window may have saved: only what was changed here is laid over a new reading
      if (data) { const now = draftOf(data); held.draft = held.saved && held.draft ? layOver(held.saved, held.draft, now) : now; held.saved = now; }
      this.requestUpdate();
    });
    downloadSettings.nudge();
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#watching?.(); this.#reading.abort(); }

  #changes() { return held.saved && held.draft ? draftChanges(held.saved, held.draft) : null; }
  #edit(draft: DownloadDraft) { held.draft = draft; this.#error = ''; this.requestUpdate(); }
  #transfer(change: Partial<DownloadTransfer>) { this.#edit({ ...held.draft!, transfer: { ...held.draft!.transfer, ...change } }); }
  #toggle(id: string, event: Event) {
    const open = (event.target as HTMLDetailsElement).open;
    if (open) this.#open.add(id); else this.#open.delete(id);
    this.requestUpdate();
  }

  async #save() {
    let changes = this.#changes();
    if (!changes?.count || this.#busy) return;
    if (changes.error) { this.#error = say(changes.error); this.context.toast(this.#error, { kind: 'error' }); this.requestUpdate(); return; }
    this.#busy = true; this.#error = ''; this.requestUpdate();
    try {
      // whole sections are sent, so they are made from what is stored at this moment
      const { error } = await downloadSettings.fresh();
      if (error) throw error;
      changes = this.#changes()!;
      const saved = changes.count ? await saveDownloads(changes.body) : {};
      held.saved = draftOf({ ...downloadSettings.get().data!, ...saved }); held.draft = held.saved;
      this.context.toast(tr('dlSaved'), { kind: 'success' });
    } catch (error) {
      if (!isAbort(error) && this.isConnected) {
        this.#error = failureOf(error).message; this.context.toast(this.#error, { kind: 'error' });
        // saved in part: the data module reads again; the page takes the stored settings as the new start
        if ((error as { committed?: boolean }).committed) { held.saved = null; held.draft = null; }
      }
    }
    this.#busy = false; this.requestUpdate();
  }

  /** A folder line: on the page the field with its words; in the folds the name, and the folder it goes to until pointed at. */
  #folder(key: string, label: string, places: ReturnType<typeof placesOf>, disabled: boolean, base = false) {
    const { value, set } = folderRow(held.draft!, key), inherited = places.inherited(key), destination = words(places.destination(key));
    const placeholder = key.startsWith('hub:') ? destination : inherited || (base ? words(places.hint) : tr('dlInherit'));
    return html`<div class="path ${set ? 'custom' : 'inherited'} ${base ? 'base' : ''}" data-path=${key}>
      ${base ? '' : html`<span class="name">${label}</span>`}
      <div class="main">
        <awiw-folder-field box .value=${value} .start=${places.effective('default')} placeholder=${placeholder} pick-title=${tr('dlChooseFolder')} browse-label=${tr('dlChoose')} clear-label=${tr('dlClear')}
          title=${tr('dlChooseFor', { name: label })} ?disabled=${disabled} .choose=${this.context.chooseFolder} .shortcuts=${this.#shortcuts}
          @awiw-input=${(event: CustomEvent<{ value: string }>) => this.#edit(withFolder(held.draft!, key, event.detail.value))}></awiw-folder-field>
        <p class="where"><span class="inheritance">${set ? tr('dlCustom') : key.startsWith('hub:') ? tr('dlComfyDefault') : tr('dlInherited')}</span> · <span data-effective=${key}>${destination}</span></p>
      </div></div>`;
  }

  #fold(id: string, summary: unknown, body: () => unknown, count?: number, inner = false) {
    const open = this.#open.has(id);
    return html`<details class="more ${inner ? 'in' : ''}" data-fold=${id} ?open=${open} @toggle=${(event: Event) => this.#toggle(id, event)}>
      <summary><span>${summary}</span>${count === undefined ? '' : html` <small data-count=${id}>${count === 1 ? tr('dlCountOne') : tr('dlCount', { count })}</small>`}</summary>
      ${open ? body() : ''}</details>`;
  }

  #labelOf(key: string) {
    if (key === 'default') return tr('dlDefault');
    if (key.startsWith('hub:')) { const role = HUB_DOWNLOAD_ROLES.find(item => item.id === key.slice(4)); return role ? (getLocale() === 'ko' ? role.ko : role.label) : key; }
    if (key in { engine: 1, thresholdMiB: 1, connections: 1, aria2Path: 1 }) return tr(`dlField-${key}`);
    if (key === 'notice') return tr('dlNoticeField');
    const [group, family] = key.split(':');
    return family ? `${family} · ${DESCRIPTIONS[family] ?? ''}` : group === 'other' ? tr('dlOther') : DOWNLOAD_GROUPS.find(item => item.id === group)?.label ?? key;
  }

  #tryOne(places: ReturnType<typeof placesOf>, disabled: boolean) {
    const preview = this.#preview, group = preview.source === 'civitai' ? preview.group : HUB_KIND[preview.role];
    const families = (group && FAMILIES[group]) || [];
    const result = places.tryOne(preview);
    const pick = (change: Partial<Preview>) => {
      const next = { ...this.#preview, ...change }, kind = next.source === 'civitai' ? next.group : HUB_KIND[next.role];
      const list = (kind && FAMILIES[kind]) || ['OTHER'];
      if (!list.includes(next.family)) next.family = list[0];
      this.#preview = next; this.requestUpdate();
    };
    const kinds = preview.source === 'civitai' ? DOWNLOAD_GROUPS.map(item => ({ id: item.id, label: item.id === 'other' ? tr('dlOther') : item.label }))
      : HUB_DOWNLOAD_ROLES.map(item => ({ id: item.id, label: getLocale() === 'ko' ? item.ko : item.label }));
    return html`<div class="try">
      <div class="line">
        <label class="field box compact"><select aria-label=${tr('dlTryKind')} ?disabled=${disabled}
          @change=${(event: Event) => pick(preview.source === 'civitai' ? { group: (event.target as HTMLSelectElement).value } : { role: (event.target as HTMLSelectElement).value })}>
          ${kinds.map(item => html`<option value=${item.id} ?selected=${item.id === (preview.source === 'civitai' ? preview.group : preview.role)}>${item.label}</option>`)}</select></label>
        <label class="field box compact"><select aria-label=${tr('dlTryFamily')} ?disabled=${disabled || !families.length} @change=${(event: Event) => pick({ family: (event.target as HTMLSelectElement).value })}>
          ${(families.length ? families : ['OTHER']).map(family => html`<option value=${family} ?selected=${family === preview.family}>${family === 'OTHER' ? tr('dlAnyFamily') : family}</option>`)}</select></label>
        <label class="field box compact"><select aria-label=${tr('dlTrySource')} ?disabled=${disabled} @change=${(event: Event) => pick({ source: (event.target as HTMLSelectElement).value as Preview['source'] })}>
          <option value="civitai" ?selected=${preview.source === 'civitai'}>Civitai</option><option value="hub" ?selected=${preview.source === 'hub'}>${tr('dlHubSource')}</option></select></label>
      </div>
      <p class="try-path" data-try-path>${result.path ?? say(result.fallback)}</p>
      <small data-try-rule>${tr(`dlRule-${result.rule}`)}</small><small>${tr('dlTryCounted')}</small>
      ${result.needsSetup ? html`<p class="warn" role="status">${tr('dlNeedsSetup')} <a href="#comfy/launcher" @click=${(event: Event) => { event.preventDefault(); this.context.navigate('comfy', 'launcher'); }}>${tr('dlOpenLauncher')}</a></p>` : ''}
    </div>`;
  }

  render() {
    const reading = downloadSettings.get(), data = reading.data, draft = held.draft, ready = Boolean(data && draft && held.saved);
    const disabled = this.#busy || !ready, changes = this.#changes();
    const places = ready ? placesOf(data!, draft!) : null;
    const transfer = draft?.transfer;
    const unsaved = this.#busy ? tr('dlSaving') : changes?.count ? tr('dlUnsaved', { count: changes.count,
      names: changes.names.slice(0, 3).map(name => this.#labelOf(name)).join(', ') + (changes.count > 3 ? tr('dlMore', { count: changes.count - 3 }) : '') }) : '';
    return html`<div class="page">
      <p class="say">${places ? tr('dlSay', { path: '\u0000' }).split('\u0000').map((part, index) => index ? html`<b data-effective="default">${words(places.destination('default'))}</b>${part}` : part) : tr(reading.error ? 'dlUnread' : 'dlReading')}</p>
      ${reading.error && !data ? html`<p class="warn" role="alert">${reading.error.message}</p>` : ''}
      ${this.#error ? html`<p class="warn" role="alert">${this.#error}</p>` : ''}
      ${ready ? html`
        ${row(tr('dlHow'), html`${choices({ label: tr('dlHow'), size: 'large', value: transfer!.engine, disabled,
            onPick: id => this.#transfer({ engine: id as DownloadTransfer['engine'] }),
            options: ENGINES.map(id => ({ id, label: tr(`dlEngine-${id}`) })) })}
          <small class="note" data-transfer-help>${transfer!.engine === 'auto' ? tr('dlHow-auto', { size: Number.isFinite(transfer!.thresholdMiB) ? transfer!.thresholdMiB : '…' }) : tr(`dlHow-${transfer!.engine}`)}</small>
          <div class="line numbers">
            <label for="threshold">${tr('dlFrom')}</label>
            <span class="field box compact num"><input id="threshold" type="number" min="1" max="1048576" step="1" title=${tr('dlThresholdHelp')}
              .value=${String(Number.isFinite(transfer!.thresholdMiB) ? transfer!.thresholdMiB : '')} ?disabled=${disabled || transfer!.engine !== 'auto'}
              @input=${(event: Event) => this.#transfer({ thresholdMiB: (event.target as HTMLInputElement).value === '' ? Number.NaN : Number((event.target as HTMLInputElement).value) })}></span><span>MiB</span>
            <label for="connections">${tr('dlConnections')}</label>
            <span class="field box compact num short"><input id="connections" type="number" min="1" max="16" step="1" .value=${String(Number.isFinite(transfer!.connections) ? transfer!.connections : '')} ?disabled=${disabled}
              @input=${(event: Event) => this.#transfer({ connections: (event.target as HTMLInputElement).value === '' ? Number.NaN : Number((event.target as HTMLInputElement).value) })}></span><span>${tr('dlUpTo')}</span>
          </div>`)}
        ${this.#fold('transfer', tr('dlAria2'), () => html`<label class="field box compact mono-field"><input id="aria2-path" .value=${transfer!.aria2Path}
            placeholder=${tr('dlAria2Found')} aria-label=${tr('dlAria2Label')} autocomplete="off" spellcheck="false" ?disabled=${disabled}
            @input=${(event: Event) => this.#transfer({ aria2Path: (event.target as HTMLInputElement).value })}></label><small class="note">${tr('dlAria2Help')}</small>`)}
        ${row(tr('dlFolder'), this.#folder('default', tr('dlDefault'), places!, disabled, true))}
        ${row(tr('dlBefore'), html`${choices({ label: tr('dlBefore'), size: 'large', value: draft!.notice ? 'say' : 'quiet', disabled,
          onPick: id => this.#edit({ ...draft!, notice: id === 'say' }), options: [{ id: 'say', label: tr('dlSayWhere') }, { id: 'quiet', label: tr('dlSayNothing') }] })}`)}
        <div class="apart">${this.#fold('kinds', tr('dlKinds'), () => html`<p class="fold-note">${tr('dlKindsNote')}</p>
          <div class="folders">${DOWNLOAD_GROUPS.map(group => html`<section>${this.#folder(group.id, this.#labelOf(group.id), places!, disabled)}
            ${group.id === 'other' ? '' : this.#fold(group.id, tr('dlByFamily', { name: this.#labelOf(group.id) }), () => html`<div class="folders">
              ${(FAMILIES[group.id] ?? []).filter(family => family !== 'OTHER').map(family => this.#folder(`${group.id}:${family}`, this.#labelOf(`${group.id}:${family}`), places!, disabled))}</div>`,
              customFolders(draft!, group.id), true)}</section>`)}</div>`, customFolders(draft!))}
        ${this.#fold('hub', tr('dlHub'), () => html`<p class="fold-note">${tr('dlHubNote')}</p>
          <div class="folders">${HUB_DOWNLOAD_ROLES.map(role => this.#folder('hub:' + role.id, this.#labelOf('hub:' + role.id), places!, disabled))}</div>`, customFolders(draft!, 'hub'))}
        ${this.#fold('try', tr('dlTry'), () => this.#tryOne(places!, disabled))}
        </div><p class="fold-note foot">${tr('dlFoot')}</p>
    ` : ''}
      <footer class="save-row ${unsaved || !data ? '' : 'idle'}"><span role="status" data-status>${unsaved}</span><div class="line">
        ${!data && reading.error ? html`<button type="button" class="act" data-action="reload" @click=${() => downloadSettings.nudge()}>${tr('retry')}</button>` : ''}
        <button type="button" class="act" data-action="revert" ?disabled=${disabled || !changes?.count}
          @click=${() => { held.draft = held.saved; this.#error = ''; this.requestUpdate(); }}>${tr('dlPutBack')}</button>
        <button type="button" class="act main" data-action="save" ?disabled=${disabled || !changes?.count} @click=${() => void this.#save()}>${this.#busy ? tr('dlSaving') : tr('save')}</button>
      </div></footer>
    </div>`;
  }
}
customElements.define('awiw-settings-downloads', DownloadsPage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-downloads': DownloadsPage } }
