import { t, getLocale } from '../shared/i18n.js';
import './locales/director-work-delete-dialog.js';
import { escapeHtml } from '../shared/html-escape.js';

const escape = escapeHtml;
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const finalEntry = item => item.role === 'final-result' || item.reason === 'final-result' || item.reason === 'final-result-preserved';
const roleKeys = { 'scene-take': 'roleScene', 'generated-native-clip': 'roleScene', 'generated-reference': 'roleReference', reference: 'roleReference', 'final-result': 'roleFinal', 'film-assembly': 'roleAssembly', 'assembly-preview': 'roleAssembly', 'linked-existing-asset': 'roleExisting' };
const reasonKeys = { 'final-result': 'keepFinal', 'final-result-preserved': 'keepFinal', 'materials-kept-by-choice': 'keepChoice', 'asset-unavailable': 'keepUnavailable', 'generation-ownership-unconfirmed': 'keepOwnership', 'ownership-not-established': 'keepOwnership', 'existing-or-borrowed-asset': 'keepExisting', 'generated-or-owned-by-another-work': 'keepOtherWork', 'used-by-another-work': 'keepOtherWork', 'used-by-another-saved-work': 'keepOtherWork', 'source-used-by-another-work': 'keepOtherWork', 'other-saved-work-usage-unconfirmed': 'keepUsageUnconfirmed', 'gallery-file-alias': 'keepSharedFile', 'file-alias-check-unavailable': 'keepFileUnconfirmed', 'other-reference-origin-unconfirmed': 'keepReferenceUnconfirmed' };

// A local UI for a reviewed permanent deletion. The caller supplies its owner's
// review, read and confirm steps; this never classifies or deletes files itself.
export function createReviewedWorkDeletionDialog({ getRoot, request, isCurrent = () => true, escapeHtml = escape,
  namespace = 'directorWorkDelete', reviewDeletion, readDeletion,
  confirmDeletion, deletedField = 'workDeleted', className = 'director-work-delete-dialog', extraReasons = {}, leftNote = '' } = {}) {
  // A file whose record is already gone is not 'kept': it is not listed or counted as kept.
  const kept = items => items.filter(item => item.reason !== 'asset-record-absent');
  const text = (key, values) => t(`${namespace}.${key}`, values), h = escapeHtml;
  let current = null;
  function finish(run, result) {
    if (run.closed) return;
    run.closed = true; clearTimeout(run.expiryTimer); run.events.abort();
    if (run.dialog?.open) run.dialog.close();
    run.dialog?.remove(); run.dialog = null;
    if (current === run) current = null;
    run.resolve(result);
  }
  function files(items, emptyText) {
    if (!items.length) return `<p class="asset-delete-note">${h(emptyText)}</p>`;
    return `<ul class="asset-operation-targets">${items.map(item => `<li><strong>${h(item.name)}</strong><small>${h(text(roleKeys[item.role] || 'roleMaterial'))}${item.reason ? ` · ${h(text(extraReasons[item.reason] || reasonKeys[item.reason] || 'keepUnknown'))}` : ''}</small>${item.path ? `<small class="asset-operation-path">${h(item.path)}</small>` : ''}${finalEntry(item) && idPattern.test(item.assetId || '') ? `<a class="button" href="#assets/videos?asset=${encodeURIComponent(item.assetId)}" data-work-delete-final>${h(text('openFinal'))}</a>` : ''}</li>`).join('')}</ul>`;
  }
  function fileResults(run) {
    const rows = run.operation?.assetResults;
    if (!rows?.length) return `<p class="asset-delete-note" data-work-delete-file-results>${h(text('fileResultsUnknown'))}</p>`;
    return `<p class="asset-operation-count">${h(text('fileResults'))}</p><ul class="asset-operation-results" data-work-delete-file-results>${rows.map(item => {
      const issued = run.review.deleting.find(file => file.assetId === item.assetId);
      const name = String(item.name || issued?.name || text('unnamedFile')).split(/[\\/]/).at(-1) || text('unnamedFile');
      return `<li><strong>${h(name)}</strong><span>${h(text(item.fileRemoval === 'confirmed' ? 'fileRemoved' : 'fileRemovalUnknown'))}</span><span>${h(text(item.metadataRemoved ? 'recordRemoved' : 'recordRemovalUnknown'))}</span></li>`;
    }).join('')}</ul>${rows.length < run.review.deleting.length ? `<p class="asset-delete-note">${h(text('missingFileResults', { count: run.review.deleting.length - rows.length }))}</p>` : ''}`;
  }
  function render(run) {
    if (run.closed || run.detached || !run.dialog) return;
    const review = run.review, applying = run.phase === 'confirming', done = run.phase === 'result';
    const error = run.errorKey ? `<p class="asset-delete-error" role="alert">${h(text(run.errorKey))}${run.errorDetail ? ` ${h(run.errorDetail)}` : ''}</p>` : '';
    const valid = run.phase === 'review' && review?.status === 'review' && Date.parse(review.expiresAt) > Date.now() && !run.expired;
    run.dialog.innerHTML = `<header><div><span class="asset-delete-step">${h(text('label'))}</span><h2 id="director-work-delete-title">${h(run.title || text('title'))}</h2></div><button type="button" class="button" data-work-delete-action="close" ${applying ? 'disabled' : ''}>${h(text(done || run.phase === 'error' ? 'close' : 'cancel'))}</button></header><div class="asset-operation-body">
      <p class="asset-delete-note"><strong>${h(text('warning'))}</strong></p>
      ${!done ? `<label class="asset-delete-check"><input type="checkbox" data-work-delete-materials ${run.deleteMaterials ? 'checked' : ''} ${applying ? 'disabled' : ''}><span><strong>${h(text('option'))}</strong><small>${h(text('optionHelp'))}</small></span></label>` : ''}
      ${run.phase === 'reviewing' ? `<p class="asset-delete-pending" role="status">${h(text('reviewLoading'))}</p>` : applying ? `<p class="asset-delete-pending" role="status">${h(text('confirming'))}</p>` : ''}
      ${error}
      ${review ? `<p class="asset-operation-count">${h(text('deleting', { count: review.deleting.length }))}</p>${files(review.deleting, text('emptyDelete'))}<p class="asset-operation-count">${h(text('preserved', { count: kept(review.preserved).length }))}</p>${files(kept(review.preserved), text('emptyKeep'))}` : ''}
      ${run.operation ? `<p class="asset-delete-note">${h(text('deletedCount', { count: run.operation.deletedAssets.length }))} · ${h(text('keptCount', { count: kept(run.operation.preservedAssets).length }))}</p>${fileResults(run)}${done && leftNote && kept(run.operation.preservedAssets).length ? `<p class="asset-delete-pending" data-work-delete-left>${h(text(leftNote, { count: kept(run.operation.preservedAssets).length }))}</p>` : ''}` : ''}
      ${!done && !applying ? `<p class="asset-delete-pending">${h(text('nothingDeleted'))}</p>` : ''}
      ${review && !done ? `<p class="asset-delete-note">${h(text('expires', { time: new Date(review.expiresAt).toLocaleTimeString(getLocale() === 'ko' ? 'ko-KR' : 'en-US') }))}</p>` : ''}
    </div><footer>${done ? `<button type="button" class="button" data-work-delete-action="close">${h(text('close'))}</button>` : `<button type="button" class="button" data-work-delete-action="review" ${applying || run.phase === 'reviewing' ? 'disabled' : ''}>${h(text('reviewAgain'))}</button><button type="button" class="button asset-delete-danger asset-delete-permanent" data-work-delete-action="confirm" ${valid ? '' : 'disabled'}>${h(text(applying ? 'confirming' : 'confirm'))}</button>`}</footer>`;
  }
  function expiry(run) {
    clearTimeout(run.expiryTimer);
    const remaining = Date.parse(run.review.expiresAt) - Date.now();
    run.expiryTimer = setTimeout(() => {
      if (current !== run || run.phase !== 'review' || run.closed) return;
      run.expired = true; run.errorKey = 'expired'; render(run);
    }, Math.max(0, Math.min(2147483647, remaining)));
  }
  async function prepare(run) {
    if (run.closed || run.phase === 'confirming') return;
    const serial = ++run.readSerial;
    clearTimeout(run.expiryTimer); run.review = null; run.phase = 'reviewing'; run.errorKey = ''; run.errorDetail = ''; run.expired = false; render(run);
    try {
      const review = await reviewDeletion({ request, ...run.snapshot, deleteMaterials: run.deleteMaterials });
      if (current !== run || run.closed || run.detached || serial !== run.readSerial) return;
      if (!isCurrent(run.snapshot)) { finish(run, { kind: 'cancel' }); return; }
      run.review = review; run.phase = 'review'; expiry(run); render(run);
    } catch (error) {
      if (current !== run || run.closed || serial !== run.readSerial) return;
      run.phase = 'error'; run.errorKey = error?.code === 'director_revision_conflict' ? 'stale' : 'reviewError'; run.errorDetail = typeof error?.detail === 'string' ? error.detail.slice(0, 600) : ''; render(run);
    }
  }
  async function confirm(run) {
    if (run.closed || run.phase !== 'review' || run.expired || !run.review) return;
    if (!isCurrent(run.snapshot)) { run.phase = 'error'; run.errorKey = 'stale'; render(run); return; }
    if (Date.parse(run.review.expiresAt) <= Date.now()) { run.expired = true; run.errorKey = 'expired'; render(run); return; }
    const pinned = run.review;
    run.phase = 'confirming'; run.confirmIssued = true; run.readSerial++; clearTimeout(run.expiryTimer); render(run);
    let result = null;
    try { result = await confirmDeletion({ request, id: run.snapshot.id, review: pinned }); } catch { /* Read the saved receipt once; never resend confirmation. */ }
    if (result?.operation?.status !== 'completed' || result?.operation?.[deletedField] !== true) {
      try { result = await readDeletion({ request, id: run.snapshot.id, review: pinned }); } catch { /* The current deletion state remains unconfirmed. */ }
    }
    if (result?.operation?.status === 'completed' && result.operation[deletedField] === true) { finish(run, { kind: 'deleted', ...result }); return; }
    run.review = result?.review || pinned; run.operation = result?.operation || null; run.phase = 'result';
    const status = run.operation?.status || run.review?.status;
    run.errorKey = ['partial', 'failed', 'interrupted'].includes(status) ? status : status === 'applying' ? 'pending' : 'incomplete';
    if (run.detached) finish(run, { kind: 'incomplete', review: run.review, operation: run.operation }); else render(run);
  }
  function open({ id, revision, title = '' } = {}) {
    const host = getRoot?.();
    if (current || !host) return Promise.resolve({ kind: 'cancel' });
    const run = { snapshot: { id, revision }, title, deleteMaterials: true, phase: 'reviewing', review: null, operation: null, readSerial: 0, closed: false, detached: false, expired: false, errorKey: '', confirmIssued: false };
    current = run; run.events = new host.ownerDocument.defaultView.AbortController();
    const outcome = new Promise(resolve => { run.resolve = resolve; });
    const dialog = host.ownerDocument.createElement('dialog'); run.dialog = dialog;
    dialog.className = 'asset-delete-dialog ' + className; dialog.setAttribute('data-work-delete-dialog', ''); dialog.setAttribute('aria-labelledby', 'director-work-delete-title');
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (run.phase !== 'confirming') finish(run, { kind: run.confirmIssued ? 'incomplete' : 'cancel', review: run.review, operation: run.operation }); }, { signal: run.events.signal });
    dialog.addEventListener('close', () => { if (!run.closed && run.phase !== 'confirming') finish(run, { kind: run.confirmIssued ? 'incomplete' : 'cancel', review: run.review, operation: run.operation }); }, { signal: run.events.signal });
    dialog.addEventListener('click', event => {
      const action = event.target.closest('[data-work-delete-action]')?.dataset.workDeleteAction;
      if (run.phase === 'confirming') return;
      if (action === 'close') finish(run, { kind: run.confirmIssued ? 'incomplete' : 'cancel', review: run.review, operation: run.operation });
      else if (action === 'review') void prepare(run);
      else if (action === 'confirm') void confirm(run);
    }, { signal: run.events.signal });
    dialog.addEventListener('change', event => {
      if (!event.target.matches('[data-work-delete-materials]') || run.phase === 'confirming' || run.phase === 'result') return;
      run.deleteMaterials = event.target.checked; void prepare(run);
    }, { signal: run.events.signal });
    host.append(dialog); render(run);
    try { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); } catch { finish(run, { kind: 'cancel' }); return outcome; }
    void prepare(run); return outcome;
  }
  function unmount() {
    if (!current) return;
    if (current.phase !== 'confirming') { finish(current, { kind: current.confirmIssued ? 'incomplete' : 'cancel', review: current.review, operation: current.operation }); return; }
    current.detached = true; current.events.abort(); current.dialog?.remove(); current.dialog = null;
  }
  return { open, unmount, isOpen: () => Boolean(current) };
}

