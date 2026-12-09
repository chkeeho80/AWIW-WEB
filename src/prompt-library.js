import { t, getLocale } from './i18n.js';
import './locales/prompts.js';
import { createAssetNavigationPanel, renderAssetNavigationActions } from './asset-navigation-panel.js';
import { renderComposerIconButton } from './composer-controls.js';
import { ARCHIVE_SCOPES, isArchiveId, renderArchiveCard, renderArchiveStage, renderArchiveTabs } from './prompt-archive.js';
import { draftOutput } from './prompts-core.js';

// Library › Prompts: the automatic generation record and the prompts a person saved.
// Prompts are written where pictures, videos and music are made; this screen only keeps,
// reads, copies and hands a saved prompt to Image or ComfyUI. It never edits a working draft,
// so everything else in the shared prompt state (drafts, boards) passes through untouched.
const tr = (key, values) => t(`prompts.${key}`, values);
const exportDocument = state => ({ format: 'awiw-prompts', schema_version: 1, exported_at: new Date().toISOString(), state });
const GENERATED_ID = /^generated_[a-f0-9]{64}$/;

export function createPromptLibrary({ icon, escapeHtml, toast, openComfyPrompt, openImagePrompt }) {
  const e = value => escapeHtml(String(value ?? ''));
  const navigation = createAssetNavigationPanel({ key: 'prompts', externalResize: true });
  const ui = { query: '', format: 'all', favorites: false, source: 'all', read: null, archiveScope: 'made', archiveOpen: null, archiveRun: null, limit: 48, editor: null, confirm: null, disclosures: {} };
  let state = null, revision = 0, root = null, listeners = null, loading = true, loadError = '', bootPromise = null, epoch = 0, sending = false, saving = false;
  let archiveCounts = {}, archiveDetail = null, archiveDetailError = '', archiveAudio = null;
  let generatedItems = [], generatedTotal = 0, generatedTotalAll = 0, generatedBusy = false, generatedError = '', generatedRequest = null, generatedSequence = 0, generatedTimer = null, searchTimer = null;
  const archiveMode = () => !ui.favorites && ['all', 'generated'].includes(ui.source);
  const ko = () => getLocale() === 'ko';

  async function api(route, body, method = body ? 'POST' : 'GET', options = {}) {
    const response = await fetch(`/api/prompts/${route}`, { method, ...options, ...(body ? { headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error?.message || data.message || response.statusText), { status: response.status });
    return data;
  }
  const adopt = value => { state = value.state; revision = value.revision; state.saved ||= []; state.favorites ||= []; state.workMetadata ||= { rows: [] }; state.workMetadata.rows ||= []; };
  async function boot() {
    if (bootPromise) return bootPromise;
    bootPromise = (async () => {
      loading = true; loadError = '';
      try { adopt(await api('state')); loading = false; refresh(); void loadGenerated(); }
      catch (error) { loading = false; loadError = error.message; refresh(); }
      finally { bootPromise = null; }
    })();
    return bootPromise;
  }
  // Every change is made on the newest stored state and written at once, so a change made
  // elsewhere (an AI partner saving a prompt) is never overwritten by an old copy held here.
  async function change(mutate, extra = {}) {
    if (saving) return false;
    saving = true;
    try {
      for (let attempt = 0; ; attempt++) {
        const latest = await api('state'), next = structuredClone(latest.state);
        next.saved ||= []; next.favorites ||= []; next.workMetadata ||= { rows: [] }; next.workMetadata.rows ||= [];
        if (mutate(next) === false) { adopt(latest); return false; }
        try { const result = await api('state', { revision: latest.revision, state: next, ...extra }, 'PUT'); adopt({ state: result.state || next, revision: result.revision }); return true; }
        catch (error) { if (error.status !== 409 || attempt) throw error; }
      }
    } catch (error) { toast(tr('failed', { error: error.message }), { kind: 'error' }); return false; }
    finally { saving = false; refresh(); }
  }

  async function loadGenerated({ append = false, quiet = false } = {}) {
    if (!root || !state) return;
    if (quiet && ui.archiveOpen) { scheduleGeneratedRefresh(); return; }
    generatedRequest?.abort(); const request = generatedRequest = new AbortController(), sequence = ++generatedSequence, query = ui.query, trashed = ui.source === 'trash', archive = archiveMode(), scope = ui.archiveScope;
    if (!quiet) { generatedBusy = true; generatedError = ''; refresh(); }
    try {
      const params = new URLSearchParams({ q: query, trashed: String(trashed), offset: String(append ? generatedItems.length : 0), limit: String(append ? 48 : Math.max(48, Math.min(generatedItems.length, 100))) });
      if (archive) params.set('scope', scope);
      const value = await api((archive ? 'generated-groups?' : 'generated?') + params, undefined, 'GET', { signal: request.signal });
      if (request.signal.aborted || sequence !== generatedSequence || !root || query !== ui.query || trashed !== (ui.source === 'trash') || archive !== archiveMode() || scope !== ui.archiveScope) return;
      if (archive && value.counts && typeof value.counts === 'object') { const next = Object.fromEntries(ARCHIVE_SCOPES.map(name => [name, Number(value.counts[name]) || 0])); if (JSON.stringify(next) !== JSON.stringify(archiveCounts)) { archiveCounts = next; if (quiet) refresh(); } }
      const rows = Array.isArray(value.items) ? value.items.filter(row => GENERATED_ID.test(row?.id || '')) : [];
      const next = append ? [...new Map([...generatedItems, ...rows].map(row => [row.id, row])).values()] : rows, total = Math.max(next.length, Number(value.total) || 0);
      const changed = JSON.stringify(next) !== JSON.stringify(generatedItems) || total !== generatedTotal || generatedBusy || Boolean(generatedError);
      generatedItems = next; generatedTotal = total; if (!query && !trashed && !archive) generatedTotalAll = total; generatedBusy = false; generatedError = '';
      if (changed) refresh();
    } catch (error) { if (request.signal.aborted || sequence !== generatedSequence) return; generatedBusy = false; generatedError = error.message; refresh(); }
    finally { if (generatedRequest === request) { generatedRequest = null; scheduleGeneratedRefresh(); } }
  }
  function scheduleGeneratedRefresh() { clearTimeout(generatedTimer); if (root && state && !generatedError) generatedTimer = setTimeout(() => { if (!document.hidden) void loadGenerated({ quiet: true }); else scheduleGeneratedRefresh(); }, 5000); }
  function resetGenerated() { generatedRequest?.abort(); generatedSequence++; generatedItems = []; generatedTotal = 0; }
  async function openArchive(id) {
    if (!isArchiveId(id)) return;
    const own = epoch; ui.archiveOpen = id; ui.archiveRun = null; archiveDetailError = ''; if (archiveDetail?.item?.id !== id) archiveDetail = null; refresh();
    try { const value = await api('generated/' + encodeURIComponent(id) + '/runs'); if (own !== epoch || ui.archiveOpen !== id) return; archiveDetail = value; }
    catch (error) { if (ui.archiveOpen !== id) return; archiveDetailError = error.message; }
    refresh(); root?.querySelector('[data-focus="archive-close"]')?.focus({ preventScroll: true });
  }
  function closeArchive() {
    const id = ui.archiveOpen; ui.archiveOpen = null; ui.archiveRun = null; archiveDetail = null; archiveDetailError = ''; refresh();
    root?.querySelector(`[data-focus="archive-open-${id}"]`)?.focus({ preventScroll: true });
  }
  function playArchive(url) {
    if (typeof url !== 'string' || !url.startsWith('/api/')) return;
    if (archiveAudio?.dataset.src === url && !archiveAudio.paused) { archiveAudio.pause(); return; }
    archiveAudio?.pause(); archiveAudio = new Audio(url); archiveAudio.dataset.src = url; void archiveAudio.play().catch(error => toast(error.message, { kind: 'error' }));
  }
  async function readGenerated(id) {
    if (!GENERATED_ID.test(id || '')) return null; const value = await api('generated/' + encodeURIComponent(id));
    if (value.item?.id !== id || typeof value.item.positive !== 'string') throw new Error(tr('generatedFailed')); return value.item;
  }
  async function changeGenerated(id, operation) {
    await api('generated/' + encodeURIComponent(id) + (operation === 'delete' ? '' : '/' + operation), {}, operation === 'delete' ? 'DELETE' : 'POST');
    ui.read = null; if (ui.archiveOpen === id) { ui.archiveOpen = null; archiveDetail = null; } if (operation === 'trash') generatedTotalAll = Math.max(0, generatedTotalAll - 1); else if (operation === 'restore') generatedTotalAll++;
    await loadGenerated();
  }

  const button = (action, label, value = '', extra = '', disabled = false) => `<button type="button" class="button ${extra}" data-p-action="${e(action)}" data-p-value="${e(value)}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  const iconButton = (action, label, iconName, value = '', extra = '', disabled = false, attributes = '') => renderComposerIconButton({ icon: iconName, label, className: extra, disabled, attributes: `data-p-action="${e(action)}" data-p-value="${e(value)}" data-focus="${e(action + '-' + value)}" ${attributes}` });
  const empty = message => `<div class="empty-state"><p>${e(message)}</p></div>`;
  const showsFinal = item => (item.savedView || (item.final ? 'final' : 'draft')) === 'final' && !!item.final;
  const savedText = item => showsFinal(item) ? item.final.text : draftOutput(item).positive;
  const isFavorite = item => item.favorite || state.favorites.includes(item.id);
  const findSaved = id => state?.saved.find(item => item.id === id);
  function matches(item) {
    const output = draftOutput(item), search = [item.title, savedText(item), output.negative, ...(Array.isArray(item.tags) ? item.tags : [])].join(' ').toLocaleLowerCase();
    const format = showsFinal(item) ? item.final.authoring_format : item.authoring_format;
    return search.includes(ui.query.toLocaleLowerCase()) && (!ui.favorites || isFavorite(item)) && (!format || ui.format === 'all' || format === ui.format);
  }
  function savedCard(item) {
    const final = showsFinal(item), format = final ? item.final.authoring_format : item.authoring_format;
    const text = savedText(item), negative = draftOutput(item).negative, tags = Array.isArray(item.tags) ? item.tags : [], disclosure = 'saved-text-' + item.id, favorite = isFavorite(item);
    return `<article class="prompt-v2-card p-saved-card" data-p-saved="${e(item.id)}">
      <div class="p-card-heading"><div><div class="p-saved-card-labels"><span class="p-saved-kind ${final ? 'is-final' : 'is-draft'}">${tr(final ? 'finalTab' : 'draftTab')}</span><span class="p-saved-format">${tr(format === 'tags' ? 'tags' : 'natural')}</span></div><h3>${e(item.title || tr('untitled'))}</h3></div><button type="button" class="button small-button" aria-pressed="${favorite}" aria-label="${e(tr(favorite ? 'unfavorite' : 'favorite'))}" data-p-action="favorite" data-p-value="${e(item.id)}">${favorite ? '★' : '☆'}</button></div>
      <div class="p-saved-card-text"><p class="prompt-v2-preview p-clamp">${e(text)}</p><details class="p-saved-reader" data-p-disclosure="${e(disclosure)}"${ui.disclosures[disclosure] ? ' open' : ''}><summary data-focus="${e(disclosure)}">${tr('readPrompt')}${icon('chevron-down')}</summary><div class="p-saved-reader-content" data-p-scroll="${e(disclosure)}"><h4>${tr('positive')}</h4><pre>${e(text)}</pre>${negative ? `<h4>${tr('negative')}</h4><pre>${e(negative)}</pre>` : ''}</div></details></div>
      <div class="p-saved-card-meta"><span>${tr('selectedCount', { count: (item.materials || []).length })}</span>${tags.length ? `<div class="p-keywords">${tags.map(tag => `<span>${e(tag)}</span>`).join('')}</div>` : ''}</div>
      <div class="p-saved-card-actions">${button('saved-copy', icon('copy') + tr('copy'), item.id, 'small-button', !text.trim())}${final && typeof openImagePrompt === 'function' ? button('saved-image', icon('image') + tr('createImage'), item.id, 'small-button p-saved-image', sending || !item.final.text?.trim()) : ''}</div>
      <div class="p-saved-card-tools">${button('saved-details', icon('pencil') + tr('assetDetails'), item.id, 'small-button p-saved-metadata')}<span>${final && typeof openComfyPrompt === 'function' ? iconButton('saved-send', tr('sendToComfy'), 'workflow', item.id, 'p-saved-tool', sending || !item.final.text?.trim()) : ''}${iconButton('delete', tr('remove'), 'trash-2', item.id, 'p-saved-tool danger')}</span></div>
    </article>`;
  }
  function generatedCard(item) {
    const kind = tr('generatedKind_' + item.kind), date = new Date(item.createdAt), created = Number.isFinite(date.getTime()) ? date.toLocaleString(ko() ? 'ko-KR' : 'en-US') : '';
    return `<article class="prompt-v2-card p-saved-card p-generated-card" data-p-generated="${e(item.id)}"><div class="p-card-heading"><div><div class="p-saved-card-labels"><span class="p-saved-kind is-final">${e(tr('generatedPrompt'))}</span><span class="p-saved-format">${e(kind)}</span></div><h3>${e(item.title || tr('untitled'))}</h3></div></div><div class="p-saved-card-text"><p class="prompt-v2-preview p-clamp">${e(item.positive)}</p></div><div class="p-generated-origin"><span>${e(created)}</span>${item.model ? `<span title="${e(item.model)}">${e(item.model)}</span>` : ''}</div><div class="p-saved-card-actions">${button('generated-read', icon('circle-info') + tr('readPrompt'), item.id, 'small-button')}${button('generated-copy', icon('copy') + tr('copy'), item.id, 'small-button')}</div><div class="p-saved-card-tools">${item.deletedAt ? button('generated-restore', tr('generatedRestore'), item.id, 'small-button') : ''}${iconButton(item.deletedAt ? 'generated-delete' : 'generated-trash', tr(item.deletedAt ? 'generatedPermanentDelete' : 'generatedTrash'), 'trash-2', item.id, 'p-saved-tool danger')}</div></article>`;
  }
  function archiveResults() {
    if (ui.archiveOpen) return renderArchiveStage({ detail: archiveDetail, selected: ui.archiveRun, ko: ko(), esc: e, icon, error: archiveDetailError });
    const scopeLabel = ko() ? '같은 프롬프트는 하나로 묶고 몇 번 만들었는지 표시해요' : 'The same words are one prompt, with how many times they were run';
    return `<div class="parch-controls"><label class="search-field">${icon('search')}<input type="search" data-p-field="query" data-focus="query" value="${e(ui.query)}" placeholder="${e(ko() ? '프롬프트, 모델, 만든 곳 검색' : 'Search words, models or where it was made')}" aria-label="${e(tr('search'))}"></label>${renderArchiveTabs({ scope: ui.archiveScope, counts: archiveCounts, ko: ko(), esc: e })}</div>
      <div class="p-saved-scroll asset-library-scroll parch-scroll" data-p-scroll="saved-results">${generatedError ? `<p class="p-notice" role="alert">${e(generatedError)} ${button('generated-refresh', tr('retry'))}</p>` : ''}<div class="parch-grid">${generatedItems.map(item => renderArchiveCard(item, { esc: e, icon, ko: ko() })).join('') || (generatedBusy ? empty(tr('loading')) : empty(ui.query.trim() ? tr('noMatches') : tr('generatedEmpty')))}</div>${generatedItems.length < generatedTotal ? `<div class="parch-more">${button('more', ko() ? '더 보기' : 'Show more', '', '', generatedBusy)}</div>` : ''}</div>
      <footer class="asset-list-footer"><p class="results-meta" role="status" aria-live="polite" title="${e(scopeLabel)}">${e(ko() ? `프롬프트 ${generatedTotal.toLocaleString()}개` : `${generatedTotal.toLocaleString()} prompts`)}</p><div class="asset-list-pagination">${button('generated-refresh', tr('refreshArchive'), '', 'small-button', generatedBusy)}</div></footer>`;
  }
  function browse() {
    const trash = ui.source === 'trash', manualOnly = ui.source === 'manual' || ui.favorites || ui.format === 'tags';
    const manual = trash ? [] : state.saved.filter(matches), automatic = manualOnly ? [] : generatedItems;
    const items = [...manual.map(item => ({ item, type: 'manual', date: item.updated_at || '' })), ...automatic.map(item => ({ item, type: 'generated', date: item.createdAt || '' }))].sort((a, b) => b.date.localeCompare(a.date));
    const total = manual.length + (manualOnly ? 0 : generatedTotal), scope = ui.favorites ? 'favorites' : ui.source;
    const emptyKey = ui.query.trim() || ui.favorites || ui.format !== 'all' ? 'noMatches' : trash ? 'generatedTrashEmpty' : ui.source === 'manual' ? 'emptySaved' : 'emptyAllSaved';
    const scopeItem = (value, label, count) => `<button type="button" class="p-saved-scope${scope === value ? ' is-active' : ''}" data-asset-navigation-item data-p-action="saved-scope" data-p-value="${value}" data-focus="saved-scope-${value}" aria-pressed="${scope === value}"><span>${e(label)}</span><span>${count}</span></button>`;
    const archived = Object.values(archiveCounts).length ? archiveCounts.made + archiveCounts.edit : generatedTotalAll;
    const content = `<nav aria-label="${e(tr('promptAssets'))}">${scopeItem('all', ko() ? '생성 기록' : 'Generation record', archived)}${scopeItem('manual', tr('manualPrompts'), state.saved.length)}${scopeItem('favorites', tr('favorites'), state.saved.filter(isFavorite).length)}</nav><p class="p-saved-navigation-help">${tr('generatedHelp')}</p><button type="button" class="p-saved-scope" data-asset-navigation-item data-p-action="saved-scope" data-p-value="trash" aria-pressed="${scope === 'trash'}">${icon('trash-2')}<span>${e(tr('generatedTrash'))}</span></button>`;
    const actions = renderAssetNavigationActions({ primary: '', tools: `${button('import', tr('import'), '', 'small-button')}${button('export', tr('export'), '', 'small-button')}`, accessory: '<input type="file" data-p-import accept="application/json,.json" hidden>' });
    return `<header class="studio-prompts-heading"><div><span class="studio-kicker">${tr('libraryKicker')}</span><h1>${tr('libraryHeading')}</h1></div><p>${tr('libraryIntro')}</p></header><section class="p-saved-workspace" ${navigation.layoutAttributes()}>
      ${navigation.render({ id: 'prompts-navigation', label: tr('promptAssets'), content, actions, icon, escapeHtml: e })}
      ${navigation.renderResizeGap({ id: 'prompts-navigation' })}
      <div class="p-saved-results" data-asset-list-region="prompts">
        ${archiveMode() ? archiveResults() : `<div class="asset-browse-controls"><div class="asset-library-toolbar"><label class="search-field">${icon('search')}<input type="search" data-p-field="query" data-focus="query" value="${e(ui.query)}" placeholder="${e(tr('search'))}" aria-label="${e(tr('search'))}"></label></div><div class="asset-library-filters"><label><span>${tr('format')}</span><select data-p-field="format" data-focus="saved-format" aria-label="${e(tr('format'))}">${[['all', tr('allFormats')], ['natural', tr('natural')], ['tags', tr('tags')]].map(([key, label]) => `<option value="${key}" ${ui.format === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div></div>
        <div class="p-saved-scroll asset-library-scroll" data-p-scroll="saved-results">${generatedError ? `<p class="p-notice" role="alert">${e(generatedError)} ${button('generated-refresh', tr('retry'))}</p>` : ''}<div class="prompt-v2-grid">${items.slice(0, ui.limit).map(row => row.type === 'generated' ? generatedCard(row.item) : savedCard(row.item)).join('') || (generatedBusy ? empty(tr('loading')) : empty(tr(emptyKey)))}</div></div>
        <footer class="asset-list-footer"><p class="results-meta" role="status" aria-live="polite">${tr('results', { count: total })}</p><div class="asset-list-pagination">${button('generated-refresh', tr('refreshArchive'), '', 'small-button', generatedBusy)}${total > ui.limit ? button('more', tr('more'), '', '', generatedBusy) : ''}</div></footer>`}
      </div>
    </section>`;
  }
  function dialog() {
    if (ui.read) { const item = ui.read; return `<dialog class="about-dialog p-dialog p-generated-dialog" data-p-dialog><div class="panel-title"><h2>${e(item.title)}</h2>${iconButton('cancel', tr('close'), 'x')}</div><p class="p-notice">${e(tr('generatedExact'))}</p>${(item.channels || []).map(channel => `<section><h3>${e(tr('generatedChannel_' + channel.name))}</h3><pre>${e(channel.text)}</pre></section>`).join('')}<div class="p-generated-output-links">${(item.outputs || []).map(output => output.assetId ? `<a class="button" href="#assets/${output.mediaType === 'audio' ? 'music' : output.mediaType === 'video' ? 'videos' : 'images'}?asset=${encodeURIComponent(output.assetId)}">${icon(output.mediaType === 'audio' ? 'music' : output.mediaType === 'video' ? 'video' : 'image')}${e(output.filename || tr('generatedOutput'))}</a>` : `<a class="button" href="${e(output.url)}" target="_blank" rel="noopener">${icon('arrow-up-right')}${e(output.filename || tr('generatedOutput'))}</a>`).join('')}</div><div class="dialog-actions">${button('generated-copy', tr('copy'), item.id, 'primary')}</div></dialog>`; }
    if (ui.confirm) return `<dialog class="about-dialog p-dialog" data-p-dialog><h2>${e(ui.confirm.title)}</h2><p>${e(ui.confirm.message)}</p><div class="dialog-actions">${button('cancel', tr('cancel'))}${button('confirm', tr('confirm'), '', 'primary')}</div></dialog>`;
    if (ui.editor) return `<dialog class="about-dialog p-dialog p-saved-details-dialog" data-p-dialog aria-labelledby="p-saved-details-title"><div class="panel-title"><h2 id="p-saved-details-title">${tr('assetDetails')}</h2>${iconButton('cancel', tr('close'), 'x')}</div><p class="muted small">${tr('assetDetailsHelp')}</p><label class="prompt-field">${tr('title')}<input data-p-edit="title" value="${e(ui.editor.title)}" maxlength="160" autofocus></label><label class="prompt-field">${tr('keywords')}<input data-p-edit="tags" value="${e(ui.editor.tags)}" maxlength="2000"></label><div class="dialog-actions">${button('cancel', tr('cancel'))}${button('editor-save', tr('save'), '', 'primary')}</div></dialog>`;
    return '';
  }
  function render() {
    if (loading || !state) return `<div class="prompt-v2">${empty(loading ? tr('loading') : loadError)}${!loading ? button('retry', tr('retry')) : ''}</div>`;
    return `<div class="prompt-v2 p-workspace p-library-workspace">${browse()}${dialog()}</div>`;
  }
  function refresh() {
    if (!root?.isConnected) return;
    const active = root.contains(document.activeElement) ? document.activeElement : null, focusKey = active?.dataset.focus, selection = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
    const navigationFocused = active?.hasAttribute?.('data-asset-navigation-toggle'), navigationScroll = root.querySelector('.asset-navigation-content')?.scrollTop;
    const scrolls = [...root.querySelectorAll('[data-p-scroll]')].map(node => [node.dataset.pScroll, node.scrollTop, node.scrollLeft]);
    for (const detail of root.querySelectorAll('[data-p-disclosure]')) ui.disclosures[detail.dataset.pDisclosure] = detail.open;
    const media = root.querySelector('[data-pa-media]');
    root.innerHTML = render();
    // A playing video in the opened record keeps playing through a repaint.
    const nextMedia = root.querySelector('[data-pa-media]'); if (media && nextMedia && media.dataset.paMedia && media.dataset.paMedia === nextMedia.dataset.paMedia) nextMedia.replaceWith(media);
    bind(root);
    for (const node of root.querySelectorAll('[data-p-scroll]')) { const saved = scrolls.find(([key]) => key === node.dataset.pScroll); if (saved) { node.scrollTop = saved[1]; node.scrollLeft = saved[2]; } }
    const navigationContent = root.querySelector('.asset-navigation-content'); if (navigationContent && navigationScroll !== undefined) navigationContent.scrollTop = navigationScroll;
    if (focusKey) { const field = [...root.querySelectorAll('[data-focus]')].find(node => node.dataset.focus === focusKey); field?.focus({ preventScroll: true }); if (selection) try { field?.setSelectionRange(...selection); } catch { /* not a text field */ } }
    else if (navigationFocused) root.querySelector('[data-asset-navigation-toggle]:not([hidden])')?.focus({ preventScroll: true });
  }

  async function copy(value) {
    const own = epoch;
    try { await navigator.clipboard.writeText(value); if (own === epoch) toast(tr('copied'), { kind: 'success' }); }
    catch { if (own === epoch) toast(tr('copyFailed'), { kind: 'error' }); }
  }
  function download(document, name = 'awiw-prompts.json') {
    const link = window.document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }));
    link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function syncSendButtons() {
    root?.querySelectorAll('[data-p-action="saved-send"], [data-p-action="saved-image"]').forEach(control => { control.disabled = sending || !findSaved(control.dataset.pValue)?.final?.text?.trim(); });
  }
  async function send(item, destination) {
    if (sending || typeof destination !== 'function' || !item || !showsFinal(item) || !item.final.text?.trim()) return;
    const payload = { text: item.final.text, negativePrompt: draftOutput(item).negative, name: item.title || tr('untitled') };
    sending = true; syncSendButtons();
    try { await destination(payload); } finally { sending = false; syncSendButtons(); }
  }
  async function saveDetails() {
    const editor = ui.editor; if (!editor) return;
    const title = editor.title.trim(), tags = [...new Set(editor.tags.split(',').map(value => value.trim()).filter(Boolean))];
    if (!title || tags.length > 64 || tags.some(tag => tag.length > 80)) { toast(tr('required'), { kind: 'error' }); return; }
    ui.editor = null;
    if (await change(next => { const item = next.saved.find(row => row.id === editor.id); if (!item) return false; item.title = title; item.tags = tags; item.updated_at = new Date().toISOString(); })) toast(tr('savedNotice'), { kind: 'success' });
  }
  async function importFile(file) {
    if (file.size > 12 * 1024 * 1024) throw new Error('Import files must be smaller than 12 MiB.');
    const result = await api('import', { document: JSON.parse(await file.text()) });
    adopt(result); refresh();
    toast(tr(result.alreadyImported ? 'alreadyImported' : 'imported', { count: result.imported }), { kind: result.alreadyImported ? 'info' : 'success' });
  }
  function ask(title, message, apply) { ui.read = null; ui.editor = null; ui.confirm = { title: tr(title), message: tr(message), apply }; refresh(); }
  async function action(name, value) {
    if (name === 'retry') { await boot(); return; }
    if (!state) return;
    if (name === 'saved-scope') { ui.favorites = value === 'favorites'; ui.source = ['manual', 'generated', 'trash'].includes(value) ? value : 'all'; ui.limit = 48; ui.archiveOpen = null; archiveDetail = null; resetGenerated(); refresh(); void loadGenerated(); return; }
    if (name === 'generated-refresh') { void loadGenerated(); return; }
    if (name === 'archive-scope' && ARCHIVE_SCOPES.includes(value)) { if (ui.archiveScope !== value) { ui.archiveScope = value; resetGenerated(); ui.archiveOpen = null; archiveDetail = null; const scroll = root?.querySelector('[data-p-scroll="saved-results"]'); if (scroll) scroll.scrollTop = 0; refresh(); void loadGenerated(); } return; }
    if (name === 'archive-open') { await openArchive(value); return; }
    if (name === 'archive-run') { if (archiveDetail?.runs?.some(row => row.id === value)) { ui.archiveRun = value; refresh(); } return; }
    if (name === 'archive-close') { closeArchive(); return; }
    if (name === 'archive-play') { playArchive(value); return; }
    if (['generated-trash', 'generated-restore', 'generated-delete'].includes(name)) {
      const operation = name.slice('generated-'.length); if (operation === 'restore') { await changeGenerated(value, operation); return; }
      ui.read = null; ui.confirm = { title: tr(operation === 'delete' ? 'generatedPermanentDelete' : 'generatedTrash'), message: tr(operation === 'delete' ? 'generatedDeleteConfirm' : 'generatedTrashConfirm'), apply: async () => { try { await changeGenerated(value, operation); } catch (error) { toast(error.message, { kind: 'error' }); } } }; refresh(); return;
    }
    // A picture's recorded prompt goes straight back to where pictures are made.
    if (name === 'generated-image') { const own = epoch, item = await readGenerated(value); if (item && own === epoch && typeof openImagePrompt === 'function') await openImagePrompt({ text: item.positive, negativePrompt: item.negative || '' }); return; }
    if (name === 'generated-read' || name === 'generated-copy') {
      const own = epoch, item = await readGenerated(value); if (!item || own !== epoch) return;
      if (name === 'generated-read') { ui.read = item; refresh(); } else await copy(item.positive + (item.negative ? '\n\n' + tr('negative') + '\n' + item.negative : ''));
      return;
    }
    if (name === 'more') { ui.limit += 48; refresh(); if (generatedItems.length < generatedTotal) void loadGenerated({ append: true }); return; }
    if (name === 'saved-copy') { const item = findSaved(value), text = item ? savedText(item) : ''; if (text.trim()) await copy(text); return; }
    if (name === 'saved-image') { await send(findSaved(value), openImagePrompt); return; }
    if (name === 'saved-send') { await send(findSaved(value), openComfyPrompt); return; }
    if (name === 'saved-details') { const item = findSaved(value); if (item) { ui.editor = { id: item.id, title: item.title || '', tags: (item.tags || []).join(', ') }; refresh(); } return; }
    if (name === 'favorite') { await change(next => { const item = next.saved.find(row => row.id === value); if (!item) return false; item.favorite = !item.favorite; }); return; }
    if (name === 'delete') { if (findSaved(value)) ask('deleteTitle', 'deleteHelp', () => void change(next => { next.saved = next.saved.filter(row => row.id !== value); next.favorites = next.favorites.filter(id => id !== value); next.workMetadata.rows = next.workMetadata.rows.filter(row => row.type !== 'saved' || row.id !== value); }, { permanentSavedDeletes: [value] })); return; }
    if (name === 'editor-save') { await saveDetails(); return; }
    if (name === 'cancel') { ui.editor = null; ui.confirm = null; ui.read = null; refresh(); return; }
    if (name === 'confirm') { const apply = ui.confirm?.apply; ui.confirm = null; refresh(); apply?.(); return; }
    if (name === 'export') { const latest = await api('state'); adopt(latest); download(exportDocument(latest.state)); return; }
    if (name === 'import') root.querySelector('[data-p-import]')?.click();
  }
  function bind(element) {
    root = element;
    listeners?.abort(); listeners = new AbortController(); const options = { signal: listeners.signal };
    if (state) navigation.mount(root, options);
    root.addEventListener('toggle', event => { const detail = event.target; if (detail.dataset?.pDisclosure && root?.contains(detail)) ui.disclosures[detail.dataset.pDisclosure] = detail.open; }, { ...options, capture: true });
    root.addEventListener('error', event => { const image = event.target; if (image?.matches?.('img[data-pa-face]')) { image.dataset.failed = 'true'; image.closest('.parch-card')?.setAttribute('data-no-face', 'true'); } }, { ...options, capture: true });
    root.addEventListener('keydown', event => { const play = event.target.closest?.('.parch-face-play'); if (play && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); playArchive(play.dataset.pValue); } if (event.key === 'Escape' && ui.archiveOpen && !root.querySelector('dialog[open]')) { event.preventDefault(); closeArchive(); } }, options);
    root.addEventListener('input', event => {
      const target = event.target;
      if (target.dataset.pEdit && ui.editor) { ui.editor[target.dataset.pEdit] = target.value; return; }
      if (target.dataset.pField === 'query') { ui.query = target.value; ui.limit = 48; resetGenerated(); generatedBusy = true; clearTimeout(searchTimer); searchTimer = setTimeout(() => void loadGenerated(), 250); refresh(); }
    }, options);
    root.addEventListener('change', event => {
      const target = event.target;
      if (target.dataset.pField === 'format') { ui.format = target.value; ui.limit = 48; refresh(); return; }
      if (target.matches('[data-p-import]') && target.files[0]) void importFile(target.files[0]).catch(error => toast(error.message, { kind: 'error' }));
    }, options);
    root.addEventListener('click', event => { const control = event.target.closest('[data-p-action]'); if (control && root.contains(control)) void action(control.dataset.pAction, control.dataset.pValue).catch(error => toast(error.message, { kind: 'error' })); }, options);
    const modal = root.querySelector('[data-p-dialog]');
    if (modal && root.isConnected) { modal.showModal(); modal.addEventListener('cancel', () => { ui.confirm = null; ui.editor = null; ui.read = null; }, options); }
    scheduleGeneratedRefresh();
    window.addEventListener('focus', () => void loadGenerated({ quiet: true }), options);
  }
  function mount(element) {
    epoch++; element.innerHTML = render(); bind(element);
    if (!state) void boot(); else { void api('state').then(value => { if (root === element) { adopt(value); refresh(); } }).catch(() => {}); void loadGenerated(); }
  }
  function unmount() {
    epoch++; generatedRequest?.abort(); generatedRequest = null; generatedSequence++; clearTimeout(generatedTimer); clearTimeout(searchTimer);
    archiveAudio?.pause(); listeners?.abort(); listeners = null; root = null;
  }
  return { render, mount, unmount };
}
