// ④ Storage: what goes by itself (previews over their cap, logs past their days, the last automatic cleanup), what works
// and downloads still need, the
// working copies and the ownerless ones (find, move to the cleanup trash), the trash batches (put back, delete now).
// Deleting for good asks in place first, naming what goes (decision 5: the app's own question, not the browser's).
import { html } from 'lit';
import '../../../parts/question/question.ts';
import type { Question } from '../../../parts/question/question.ts';
import { emptyTrash, findOwnerless, moveOwnerless, restoreBatch, storageCleanup, type StepResult } from '../../../data/storage-cleanup.ts';
import { failureOf } from '../../../data/live.ts';
import { getLocale } from '../../../../shared/i18n.js';
import { storageView } from '../view.ts';
import { Leaf, row } from '../rows.ts';
import { count, say, size, tr, when } from '../text.ts';

const named = (item: { labelEn: string; labelKo: string }) => getLocale() === 'ko' ? item.labelKo : item.labelEn;
const amount = (files: number, bytes: number) => files ? html`${size(bytes)} <span class="dim">${tr('files', { count: count(files) })}</span>` : html`<span class="dim">${tr('none')}</span>`;
type Action = 'find' | 'move' | 'restore' | 'empty' | 'empty-all';
const reasonOf = (reason: string) => ['ownerless', 'deleted-video-work', 'deleted-canvas'].includes(reason) ? tr(`reason-${reason}`) : /^deleted-/.test(reason) ? tr('reason-deleted') : reason;

export class StoragePage extends Leaf {
  #busy = '';
  #asking: { batchId: string } | { all: true } | null = null;
  #watching: (() => void) | null = null;
  #failureShown: unknown = null;
  /** A move or a putting back that went on after its quick answer: its result is said when it ends. */
  #waiting: 'lastMove' | 'lastRestore' | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.#watching = storageCleanup.subscribe(value => {
      if (value.error && value.error !== this.#failureShown) { this.#failureShown = value.error; this.context.toast(value.error.message, { kind: 'error' }); }
      if (this.#waiting && value.data && !value.data.task) {
        const ended = value.data.failure ? null : value.data[this.#waiting];
        this.#waiting = null;
        if (ended) this.#tell({ ...ended, failedCount: ended.failed });
      }
      this.requestUpdate();
    });
    // the list reads it once; the page shows it as it is now
    if (storageCleanup.get().data) storageCleanup.nudge();
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#watching?.(); }

  #tell(result: StepResult) {
    const left = result.failedCount ? ' ' + tr('leftOver', { count: count(result.failedCount) }) : '';
    if (result.moved !== undefined) this.context.toast(tr('moved', { count: count(result.moved), size: size(result.movedBytes ?? 0) }) + left);
    if (result.restored !== undefined) this.context.toast(tr('restored', { count: count(result.restored) }) + left);
    if (result.deleted !== undefined) this.context.toast(tr('deleted', { size: size(result.deletedBytes ?? 0) }));
  }
  async #act(action: Action, batchId = '') {
    if (action === 'empty' || action === 'empty-all') {
      this.#asking = action === 'empty' ? { batchId } : { all: true }; this.requestUpdate(); await this.updateComplete;
      const question = this.renderRoot.querySelector<Question>('awiw-question')!, answer = question.ask();
      await question.updateComplete; question.scrollIntoView({ block: 'nearest' });
      const yes = await answer;
      this.#asking = null;
      if (!yes) { this.requestUpdate(); return; }
    }
    this.#busy = action; this.requestUpdate();
    try {
      const found = storageCleanup.get().data?.found;
      const result = action === 'find' ? await findOwnerless() : action === 'move' ? await moveOwnerless(found?.findId ?? '')
        : action === 'restore' ? await restoreBatch(batchId) : await emptyTrash(action === 'empty' ? { batchId } : { all: true });
      if (result.running) this.#waiting = action === 'move' ? 'lastMove' : action === 'restore' ? 'lastRestore' : null;
      else this.#tell(result);
    } catch (error) { if (this.isConnected) this.context.toast(failureOf(error).message, { kind: 'error' }); }
    this.#busy = ''; this.requestUpdate();
  }

  render() {
    const view = storageView({ reading: storageCleanup.get(), busy: this.#busy, asking: this.#asking });
    if (view.state !== 'ready') return html`<div class="page"><p class="say">${view.error?.message ?? tr('measuring')}</p></div>`;
    const button = (action: Action, label: string, disabled: boolean, batchId = '', danger = false) => html`
      <button type="button" class="act ${danger ? 'danger' : ''}" data-action=${action} ?disabled=${disabled} @click=${() => void this.#act(action, batchId)}>${label}</button>`;
    const auto = view.lastAuto;
    return html`<div class="page">
      <p class="say">${tr('storageSay').split(/\{(auto|asked)\}/).map((part, index) => index % 2 ? html`<b>${tr(part === 'auto' ? 'storageAuto' : 'storageAsked')}</b>` : part)}</p>
      ${view.task ? html`<p class="tell" role="status">${view.task.values ? tr('taskProgress', { task: tr(view.task.key), ...view.task.values }) : say(view.task)}</p>` : ''}
      ${view.failure ? html`<p class="warn" role="alert">${view.failure}</p>` : ''}
      ${view.caches.map((cache, index) => row(named(cache), html`${size(cache.bytes)} <span class="dim">${tr('capOf', { size: size(cache.capBytes) })}</span>`, index === view.caches.length - 1 ? tr('capNote') : null, 'fact'))}
      ${view.logs.map((log, index) => row(named(log), amount(log.files, log.bytes), index === view.logs.length - 1 ? tr('logsNote', { days: view.keepDays.logs }) : null, 'fact'))}
      ${row(tr('lastAuto'), html`<span class="dim">${auto ? `${when(auto.at)} · ${auto.freed ? tr('freed', { size: size(auto.freed) }) : tr('nothingFreed')}` : tr('notYet')}</span>`, auto?.errors.length ? auto.errors.join(' · ') : null, 'fact')}
      <div class="apart">
      ${view.held.map((entry, index) => row(named(entry), amount(entry.files, entry.bytes), index === view.held.length - 1 ? tr('heldNote') : null, 'fact'))}
      </div><div class="apart">
      ${view.copies.map(store => row(named(store), html`${amount(store.files, store.bytes)}${store.found ? html` <span class=${store.found.count ? 'good' : 'dim'}>· ${store.found.error ? tr('unreadStore')
        : tr('ownerlessFound', { count: count(store.found.count), size: size(store.found.bytes) })}</span>` : ''}`,
        store.found?.recent ? tr('recentStay', { count: count(store.found.recent), days: view.keepDays.copiesOlderThan, size: size(store.found.recentBytes ?? 0) }) : null, 'fact'))}
      ${row(tr('ownerless'), html`<div class="line">${button('find', tr('find'), view.find.disabled)}${view.move ? button('move', tr('move', { count: count(view.move.count), size: size(view.move.bytes) }), view.move.disabled) : ''}</div>`,
        view.found ? view.found.count ? tr('foundAt', { at: when(view.found.at) }) : tr('foundNone') : tr('ownerlessHelp', { days: view.keepDays.copiesOlderThan }))}
      </div><div class="apart">
      ${view.batches.length ? view.batches.map(batch => batch.unreadable
        ? row(when(batch.createdAt), html`<div class="line"><span>${tr('unreadBatch', { size: size(batch.bytes) })}</span>${button('empty', tr('deleteNow'), batch.disabled, batch.id, true)}</div>`)
        : row(when(batch.createdAt), html`<div class="line"><span>${tr('batchLine', { reason: reasonOf(batch.reason), count: count(batch.items), size: size(batch.bytes) })}</span>
        ${button('restore', tr('putBack'), batch.disabled, batch.id)}${button('empty', tr('deleteNow'), batch.disabled, batch.id, true)}</div>`, tr('deletedOn', { at: when(batch.deleteAfter) })))
        : row(tr('cleanupTrash'), html`<span class="dim">${tr('empty')}</span>`, null, 'fact')}
      ${view.emptyAll ? row(tr('allBatches'), button('empty-all', tr('deleteAll', { size: size(view.emptyAll.bytes) }), view.emptyAll.disabled, '', true)) : ''}</div>
    <awiw-question danger yes-label=${tr('deleteForGood')} no-label=${tr('keep')} text=${view.question ? say(view.question) : ''}></awiw-question>
    </div>`;
  }
}
customElements.define('awiw-settings-storage', StoragePage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-storage': StoragePage } }
