import { t, getLocale } from './i18n.js';
import './locales/production-assets.js';
import { createAssetNavigationPanel } from './asset-navigation-panel.js';
import { createWorkbenchRegionPanel } from './workbench-region-panel.js';
import { createProductionAssetsCanvas, layoutProductionGraph } from './production-assets-canvas.js';
import { mutateDirectorWorkTrash } from './director-work-trash.js';
import { createDirectorWorkDeletionDialog } from './director-work-delete-dialog.js';
import { createProductionMediaPreview, productionPreviewMediaUrl as productionMediaUrl } from './production-media-preview.js';

const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const knownKinds = new Set(['request', 'story', 'reference', 'shot', 'take', 'assembly', 'result', 'sound']);
const statuses = new Set(['planned', 'pending', 'running', 'succeeded', 'complete', 'completed', 'failed', 'uncertain', 'unknown', 'stopped', 'saved', 'missing', 'available', 'current', 'historical', 'draft', 'paused', 'in-progress', 'recorded', 'current-plan', 'not-planned', 'linked-reference', 'unverified-reference', 'generated', 'planned-not-generated', 'adopted-existing-asset', 'result', 'queued', 'canceled', 'cancelled', 'blocked', 'trashed']);

export { productionMediaUrl };

// Only the recorded historical state is excluded. A pending or ungenerated
// current shot remains part of the current plan.
export function productionCurrentGraph(value={},currentOnly=false){
  const nodes=(value.nodes||[]).filter(node=>!currentOnly||node.status!=='historical'),ids=new Set(nodes.map(node=>node.id));
  return {...value,nodes,edges:(value.edges||[]).filter(edge=>ids.has(edge.source)&&ids.has(edge.target))};
}

export function createProductionAssets({ icon = () => '', escapeHtml = escapeText, openMedia = () => {}, fetcher = (...args) => fetch(...args), confirmWorkChange = null } = {}) {
  const text = (key, values) => t(`productionAssets.${key}`, values), h = escapeHtml;
  const navigation = createAssetNavigationPanel({ key: 'production-materials', externalResize: true });
  const inspector = createWorkbenchRegionPanel({ key: 'production-materials', label: () => text('details'), prefix: 'pa-inspector', direction: 'right', defaultWidth: 420, min: 260, max: 520, maxRatio: .5,collapsed:true });
  let root = null, win = null, events = null, listController = null, detailController = null, searchTimer = null;
  let listSequence = 0, detailSequence = 0, items = [], total = 0, query = '', listBusy = false, listError = false;
  let workId = '', payload = null, graph = null, selectedId = '', detailKey = '', currentGraphId = null;
  let lastWorkId = '', canvas = null, trashed = false, lastTrashed = false, mountEpoch = 0,currentOnly=false;
  let mutationBusy = false, mutationWorkId = '', mutationKind = '', mutationError = null, mutationBlockedId = '';
  let pendingConfirmation = null;
  const mediaPreview = createProductionMediaPreview({ getRoot: () => root, labels: key => text({ preview: 'expand', close: 'close', error: 'mediaError' }[key]) });
  const permanentDeletion = createDirectorWorkDeletionDialog({ getRoot: () => root, request: trashRequest, escapeHtml: h,
    isCurrent: snapshot => Boolean(root && workId === snapshot.id && payload?.work?.id === snapshot.id && payload.work.revision === snapshot.revision && payload.work.deletedAt) });
  const views = new Map();
  const button = (label, action, extra = '') => `<button type="button" class="button" data-pa-action="${action}" ${extra}>${h(label)}</button>`;
  const statusText = value => statuses.has(value) ? text(value) : String(value || text('unknown'));
  const kindText = value => text(knownKinds.has(value) ? value : 'other');
  const dateText = value => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toLocaleDateString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : ''; };
  const element = selector => root?.querySelector(selector);
  const readWorkId = () => {
    if (win?.location.hash.split('?')[0] !== '#assets/production') return '';
    return new URLSearchParams(win.location.hash.split('?')[1] || '').get('work')?.slice(0, 300) || '';
  };
  function writeWorkId(id, replace = false) {
    if (!win || win.location.hash.split('?')[0] !== '#assets/production') return;
    const params = new URLSearchParams();
    if (trashed) params.set('trashed', 'true');
    if (id) params.set('work', id);
    const hash = '#assets/production' + (params.size ? `?${params}` : '');
    if (hash !== win.location.hash) win.history[replace ? 'replaceState' : 'pushState'](win.history.state, '', hash);
  }
  function rememberView() {
    if (currentGraphId && canvas) views.set(currentGraphId, { view: canvas.getView(), selectedId });
  }
  function releaseMedia(scope = root) {
    scope?.querySelectorAll('video,audio').forEach(media => {
      try { media.pause(); } catch { /* disconnected media still gets released */ }
      media.removeAttribute('src');
      try { media.load(); } catch { /* unavailable decoder */ }
    });
  }
  function closePreview() {
    mediaPreview.close();
  }
  async function getJson(url, controller) {
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetcher(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
      if (!response.ok) throw new Error('production-materials-read-failed');
      return await response.json();
    } finally { clearTimeout(timeout); }
  }
  // This exact write is independent of workspace read cancellation. Closing a
  // view must not abort an admitted delete/restore or turn it into a retry.
  async function trashRequest(url, body) {
    const read = body === undefined, controller = read ? new AbortController() : null;
    const timeout = read ? setTimeout(() => controller.abort(), 15000) : null;
    try {
      const response = await fetcher(url, { method: read ? 'GET' : 'POST', headers: { 'X-AWIW-Request': '1', ...(read ? { Accept: 'application/json' } : { 'Content-Type': 'application/json' }) }, ...(read ? { signal: controller.signal } : { body: JSON.stringify(body) }) });
      const data = await response.json();
      if (!response.ok) throw Object.assign(new Error('production-work-change-failed'), { status: response.status, code: data?.error?.code });
      return data;
    } finally { clearTimeout(timeout); }
  }
  function retireReads() {
    listController?.abort(); detailController?.abort();
    listSequence++; detailSequence++; listBusy = false;
  }
  function cancelTrashConfirmation() {
    pendingConfirmation?.cancel(); pendingConfirmation = null;
  }
  function beginTrashConfirmation(snapshot, title) {
    const message = text(snapshot.deleted ? 'confirmTrash' : 'confirmRestore', { title });
    const record = { dialog: null, settled: false, promise: null, cancel: null };
    record.promise = new Promise(resolve => {
      const finish = accepted => {
        if (record.settled) return;
        record.settled = true;
        if (record.dialog?.open) record.dialog.close();
        record.dialog?.remove(); resolve(Boolean(accepted));
      };
      record.cancel = () => finish(false);
      // Fixtures may supply a bounded answer. The actual workspace always uses
      // its own dialog and never opens a browser/OS confirmation popup.
      if (typeof confirmWorkChange === 'function') {
        Promise.resolve().then(() => confirmWorkChange(message, { ...snapshot })).then(finish, record.cancel); return;
      }
      closePreview();
      const dialog = root.ownerDocument.createElement('dialog');
      record.dialog = dialog; dialog.className = 'pa-trash-dialog'; dialog.setAttribute('data-pa-trash-confirm', '');
      dialog.setAttribute('aria-labelledby', 'pa-trash-confirm-title'); dialog.setAttribute('aria-describedby', 'pa-trash-confirm-message');
      dialog.innerHTML = `<header><h2 id="pa-trash-confirm-title">${h(text(snapshot.deleted ? 'moveToTrash' : 'restore'))}</h2></header><p id="pa-trash-confirm-message">${h(message)}</p><footer><button type="button" class="button" data-pa-trash-answer="cancel" autofocus>${h(text('cancel'))}</button><button type="button" class="button" data-pa-trash-answer="confirm">${h(text(snapshot.deleted ? 'moveToTrash' : 'restore'))}</button></footer>`;
      dialog.addEventListener('click', event => {
        const answer = event.target.closest('[data-pa-trash-answer]'); if (answer) finish(answer.dataset.paTrashAnswer === 'confirm');
      }, { signal: events.signal });
      dialog.addEventListener('cancel', event => { event.preventDefault(); finish(false); }, { signal: events.signal });
      dialog.addEventListener('close', () => finish(false), { signal: events.signal });
      root.append(dialog);
      try { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); } catch { finish(false); }
    });
    pendingConfirmation = record; return record;
  }
  function renderMode() {
    const panel = element('.pa-navigation'), control = element('[data-pa-mode]');
    const label = text(trashed ? 'trash' : 'works');
    panel?.setAttribute('aria-label', label);
    panel?.querySelectorAll('.asset-navigation-title,.asset-navigation-rail-label').forEach(node => { node.textContent = label; });
    if (control) {
      control.dataset.paMode = trashed ? 'active' : 'trash';
      control.innerHTML = `<img class="icon" src="/public/icons/${trashed ? 'chevron-left' : 'trash-2'}.svg" alt=""><span>${h(text(trashed ? 'backToWorks' : 'trash'))}</span>`;
    }
  }
  function renderList() {
    const list = element('[data-pa-works]'); if (!list) return;
    list.setAttribute('aria-busy', String(listBusy));
    list.innerHTML = items.map(work => {
      const thumb = productionMediaUrl(work.thumbnailUrl);
      return `<button type="button" class="pa-work" data-pa-work="${h(work.id)}" aria-pressed="${work.id === workId}">
        ${thumb ? `<img src="${h(thumb)}" loading="lazy" alt="">` : '<span class="pa-work-placeholder" aria-hidden="true">◇</span>'}
        <span class="pa-work-copy"><strong>${h(work.title || text('savedWork'))}</strong><span>${h(statusText(work.status))}${dateText(work.updatedAt) ? ` · ${h(dateText(work.updatedAt))}` : ''}</span><small>${h(text('materialCount', { count: Number(work.materialCount) || 0 }))} · ${h(text('sceneCount', { count: Number(work.sceneCount) || 0 }))}</small></span>
      </button>`;
    }).join('');
    const feedback = element('[data-pa-list-feedback]');
    feedback.innerHTML = listError ? `<p role="alert">${h(text('error'))}</p>${button(text('retry'), 'retry-list')}` : listBusy ? `<p role="status">${h(text('loading'))}</p>` : !items.length ? `<p>${h(text(query ? 'noMatches' : trashed ? 'trashEmpty' : 'noWorks'))}</p>` : '';
    const more = element('[data-pa-more]'); more.hidden = listBusy || listError || items.length >= total;
    element('[data-pa-work-count]').textContent = text('workCount', { count: total });
  }
  async function loadList(append = false) {
    listController?.abort(); const request = ++listSequence, mounted = root;
    listController = new AbortController(); const controller = listController;
    listBusy = true; listError = false; renderList();
    const offset = append ? items.length : 0;
    const params = new URLSearchParams({ offset: String(offset), limit: '40', q: query, withMaterials: String(!trashed), trashed: String(trashed) });
    try {
      const data = await getJson(`/api/production-materials/works?${params}`, controller);
      if (!root || root !== mounted || request !== listSequence || controller.signal.aborted) return;
      const next = (Array.isArray(data.items) ? data.items : []).slice(0, 40).filter(work => typeof work?.id === 'string');
      items = [...new Map([...(append ? items : []), ...next].map(work => [work.id, work])).values()];
      total = Math.max(items.length, Number(data.total) || 0);
    } catch {
      if (!root || root !== mounted || request !== listSequence) return;
      listError = true;
    } finally {
      if (root === mounted && request === listSequence) { listBusy = false; renderList(); }
    }
  }
  function stageMessage(title, detail = '', retry = false) {
    currentGraphId = null; canvas?.dispose(); canvas = null;
    releaseMedia(element('[data-pa-detail]')); closePreview(); detailKey = '';
    const stage = element('[data-pa-stage]'); if (!stage) return;
    stage.innerHTML = `<div class="pa-empty"><span class="pa-empty-mark" aria-hidden="true">${icon('assets') || '◇'}</span><h2>${h(title)}</h2>${detail ? `<p>${h(detail)}</p>` : ''}${retry ? button(text('retry'), 'retry-work') : ''}</div>`;
    element('[data-pa-detail]').innerHTML = `<p class="pa-hint">${h(text('selectNode'))}</p>`;
    inspector.setCollapsed(true,{persist:false});
    element('[data-pa-canvas-toolbar]').hidden = true;
    element('[data-pa-partial]').hidden = true;
  }
  function renderHeader() {
    const header = element('[data-pa-work-heading]'); if (!header) return;
    const busy = mutationBusy && mutationWorkId === workId && mutationKind === 'trash', deleted = Boolean(payload?.work.deletedAt);
    const canMutate = Number.isSafeInteger(payload?.work.revision) && payload.work.revision >= 0;
    const errorKey = mutationError?.id === workId ? mutationError.key : '';
    const disabled = mutationBusy || !canMutate || mutationBlockedId === workId;
    // Production's owner is Director Film. Older detail responses omit kind,
    // while the matching list receipt supplies it; neither needs a new lookup.
    const ownerKind=payload?.work.kind||items.find(work=>work.id===workId)?.kind||'film';
    const openWork=ownerKind==='film'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(workId)?`<a class="button" href="#director/film?project=${encodeURIComponent(workId)}">${h(getLocale()==='ko'?'필름에서 작품 열기':'Open work in Film')}</a>`:'';
    header.innerHTML = payload ? `<div class="pa-map-title"><span class="pa-eyebrow">${h(text(deleted ? 'trash' : 'savedWork'))}</span><h2>${h(payload.work.title || text('savedWork'))}</h2></div><div class="pa-work-actions"><span class="pa-work-state">${h(statusText(payload.work.status))} · ${h(text('nodeCount', { count: graph?.nodes.length || 0 }))}</span>${button(text(busy ? deleted ? 'restoring' : 'movingToTrash' : deleted ? 'restore' : 'moveToTrash'), 'change-trash', `${disabled ? 'disabled' : ''}${busy ? ' aria-busy="true"' : ''}`)}${deleted ? button(text('permanentDelete'), 'permanent-delete', `${disabled ? 'disabled' : ''} data-pa-permanent-delete`) : ''}${openWork}</div>${errorKey ? `<div class="pa-mutation-error" role="alert"><span>${h(text(errorKey))}</span>${button(text('refreshWork'), 'refresh-work', mutationBusy ? 'disabled' : '')}</div>` : ''}` : `<div><span class="pa-eyebrow">${h(text(trashed ? 'trash' : 'works'))}</span><h2>${h(text('title'))}</h2></div>`;
  }
  function mediaMarkup(node) {
    const url = productionMediaUrl(node.mediaUrl), thumbnail = productionMediaUrl(node.thumbnailUrl);
    if (!url) return thumbnail ? `<img class="pa-media-image" src="${h(thumbnail)}" alt="${h(node.title || '')}">` : `<p class="pa-hint">${h(text('noPreview'))}</p>`;
    const mediaType = node.mediaType;
    if (mediaType === 'video') return `<video class="pa-media-video" src="${h(url)}" ${thumbnail ? `poster="${h(thumbnail)}"` : ''} controls playsinline preload="none" aria-label="${h(node.title || text('play'))}"></video>`;
    if (mediaType === 'audio') return `<audio class="pa-media-audio" src="${h(url)}" controls preload="none" aria-label="${h(node.title || text('play'))}"></audio>`;
    if (mediaType === 'image') return `<img class="pa-media-image" src="${h(url)}" alt="${h(node.title || '')}">`;
    return `<p class="pa-hint">${h(text('noPreview'))}</p>`;
  }
  function renderDetail() {
    const node = graph?.nodes.find(item => item.id === selectedId), detail = element('[data-pa-detail]');
    if (!detail) return;
    const key = node ? JSON.stringify(node) : '';
    if (detailKey === key && detail.childNodes.length) return;
    releaseMedia(detail); closePreview(); detailKey = key;
    if (!node) { detail.innerHTML = `<p class="pa-hint">${h(text('selectNode'))}</p>`;inspector.setCollapsed(true,{persist:false});return; }
    const fullText = typeof node.details?.text === 'string' ? node.details.text : '';
    const facts = (Array.isArray(node.details?.facts) ? node.details.facts : []).filter(fact => fact && typeof fact.label === 'string' && ['string', 'number', 'boolean'].includes(typeof fact.value));
    const media = productionMediaUrl(node.mediaUrl) || (node.mediaType === 'image' ? productionMediaUrl(node.thumbnailUrl) : ''), hasAsset = typeof node.assetId === 'string' && node.assetId.length > 0;
    detail.innerHTML = `<div class="pa-detail-heading"><span class="pa-eyebrow">${h(kindText(node.kind))}</span><h3>${h(node.title || kindText(node.kind))}</h3><span class="pa-status" data-status="${h(statuses.has(node.status) ? node.status : 'unknown')}">${h(statusText(node.status))}</span></div>
      ${node.mediaType || node.thumbnailUrl ? `<div class="pa-media" data-pa-media>${mediaMarkup(node)}</div>` : ''}
      ${node.summary && node.summary !== fullText ? `<p class="pa-summary">${h(node.summary)}</p>` : ''}
      ${fullText ? `<div class="pa-detail-text">${h(fullText)}</div>` : !facts.length && !node.summary ? `<p class="pa-hint">${h(text('noText'))}</p>` : ''}
      ${facts.length ? `<dl class="pa-facts">${facts.map(fact => `<div><dt>${h(fact.label)}</dt><dd>${h(fact.value)}</dd></div>`).join('')}</dl>` : ''}<footer class="pa-detail-actions">${media ? button(text('expand'), 'expand') : ''}${hasAsset ? button(text('openAsset'), 'open-asset') : ''}${button(text('focus'), 'focus')}</footer>`;
  }
  function selectNode(id, focus = false) {
    const node = graph?.nodes.find(item => item.id === id); if (!node) return;
    selectedId = id;inspector.setCollapsed(false,{persist:false});
    root.querySelectorAll('[data-pa-node]').forEach(card => card.setAttribute('aria-pressed', String(card.dataset.paNode === id)));
    renderDetail(); if (focus) canvas?.focusNode(node); rememberView();
  }
  function renderGraph() {
    const saved = views.get(workId); currentGraphId = null; canvas?.dispose();
    const stage = element('[data-pa-stage]'); if (!stage) return;
    stage.innerHTML = `<div class="pa-viewport" data-pa-viewport role="region" tabindex="0" aria-label="${h(text('canvas'))}" aria-describedby="pa-canvas-help"><div class="pa-layer" data-pa-layer style="width:${graph.width}px;height:${graph.height}px">
      <svg class="pa-connections" width="${graph.width}" height="${graph.height}" aria-hidden="true">${graph.edges.map(edge => {
        const from = graph.nodes.find(node => node.id === edge.source), to = graph.nodes.find(node => node.id === edge.target);
        const x = from.x + from.width, y = from.y + from.height / 2, endX = to.x, endY = to.y + to.height / 2;
        const middle = Math.max(32, Math.abs(endX - x) / 2);
        return `<path d="M ${x} ${y} C ${x + middle} ${y},${endX - middle} ${endY},${endX} ${endY}" class="pa-edge"/>${edge.label ? `<text x="${(x + endX) / 2}" y="${(y + endY) / 2 - 8}">${h(edge.label)}</text>` : ''}`;
      }).join('')}</svg>
      ${graph.columns.map(column => `<span class="pa-column" style="left:${column.x}px">${h(column.kind==='result'?text('resultsColumn'):kindText(column.kind))}</span>`).join('')}
      ${graph.nodes.map(node => { const thumbnail = productionMediaUrl(node.thumbnailUrl); return `<button type="button" class="pa-node" data-pa-node="${h(node.id)}" data-kind="${h(knownKinds.has(node.kind) ? node.kind : 'other')}" data-status="${h(statuses.has(node.status)?node.status:'unknown')}" aria-pressed="${node.id === selectedId}" style="left:${node.x}px;top:${node.y}px;width:${node.width}px;height:${node.height}px"><span class="pa-node-top"><span>${h(kindText(node.kind))}</span><span class="pa-node-dot" data-status="${h(statuses.has(node.status) ? node.status : 'unknown')}" title="${h(statusText(node.status))}"></span></span><span class="pa-node-body">${thumbnail ? `<img src="${h(thumbnail)}" alt="" loading="lazy">` : ''}<span><strong>${h(node.title || kindText(node.kind))}</strong><span class="pa-node-summary">${h(node.summary || '')}</span></span></span><span class="pa-node-footer">${h(statusText(node.status))}<span class="pa-node-dot" data-status="${h(statuses.has(node.status)?node.status:'unknown')}" aria-hidden="true"></span></span></button>`; }).join('')}
    </div></div><div class="pa-canvas-caption"><span class="pa-map-legend">${['saved','running','uncertain','historical'].map(status=>`<span><i class="pa-node-dot" data-status="${status}" aria-hidden="true"></i>${h(text(status))}</span>`).join('')}</span><span id="pa-canvas-help">${h(text('canvasHelp'))}</span><span class="sr-only">${h(text('keyboardHelp'))}</span></div>`;
    const toolbar = element('[data-pa-canvas-toolbar]'); toolbar.hidden = !graph.nodes.length;
    canvas = createProductionAssetsCanvas({ getViewport: () => element('[data-pa-viewport]'), getLayer: () => element('[data-pa-layer]'), alignTop:true, onChange: view => {
      const output = element('[data-pa-zoom]'); if (output) output.textContent = `${Math.round(view.scale * 100)}%`;
      if (currentGraphId) views.set(currentGraphId, { view, selectedId });
    } });
    canvas.setBounds(graph); canvas.mount();
    if (saved?.view) canvas.setView(saved.view); else canvas.readable();
    currentGraphId = workId;
    selectedId = graph.nodes.some(node => node.id === saved?.selectedId) ? saved.selectedId : graph.nodes.some(node => node.id === selectedId) ? selectedId : '';
    if (selectedId) selectNode(selectedId); else renderDetail();
    const partial = element('[data-pa-partial]'); partial.hidden = !payload.graph.truncated && graph.nodes.length >= Number(payload.graph.totalNodes || graph.nodes.length);
    partial.textContent = text('partial', { shown: graph.nodes.length, total: Number(payload.graph.totalNodes) || graph.nodes.length });
    renderHeader(); rememberView();
  }
  async function loadWork(id, { refresh = false } = {}) {
    if (!root || !id || !refresh && workId === id && payload) return;
    if (id !== workId) { cancelTrashConfirmation(); permanentDeletion.unmount(); }
    rememberView(); detailController?.abort(); const request = ++detailSequence, mounted = root;
    detailController = new AbortController(); const controller = detailController;
    workId = id; lastWorkId = id; payload = graph = null; selectedId = ''; renderHeader(); renderList();
    stageMessage(text('loadingWork'));
    try {
      const data = await getJson(`/api/production-materials/works/${encodeURIComponent(id)}`, controller);
      if (!root || root !== mounted || request !== detailSequence || controller.signal.aborted || workId !== id) return;
      if (data?.work?.id !== id || !Array.isArray(data.graph?.nodes) || !Array.isArray(data.graph?.edges)) throw new Error('production-materials-invalid-response');
      if (Boolean(data.work.deletedAt) !== trashed) {
        trashed = Boolean(data.work.deletedAt); lastTrashed = trashed;
        items = []; total = 0; writeWorkId(id, true); renderMode(); loadList();
      }
      if (mutationError?.id === id) mutationError = null;
      if (mutationBlockedId === id) mutationBlockedId = '';
      payload = data; graph = layoutProductionGraph(productionCurrentGraph(data.graph,currentOnly),{compact:true,combineFinishing:true}); renderGraph();
    } catch {
      if (!root || root !== mounted || request !== detailSequence) return;
      stageMessage(text('error'), '', true);
    }
  }
  function clearSelection(title = text(trashed ? 'trashEmptyTitle' : 'empty'), description = text(trashed ? 'trashHelp' : 'emptyHelp')) {
    cancelTrashConfirmation(); permanentDeletion.unmount();
    rememberView(); detailController?.abort(); detailSequence++; workId = ''; lastWorkId = ''; payload = graph = null;
    renderHeader(); renderList(); stageMessage(title, description);
  }
  function changeMode(value, { history = true, id = '' } = {}) {
    if (value === trashed) return;
    trashed = value; lastTrashed = trashed;
    clearTimeout(searchTimer); listController?.abort(); listSequence++; items = []; total = 0; listError = false; listBusy = false;
    clearSelection(); renderMode();
    if (history) writeWorkId(id);
    loadList(); if (id) loadWork(id);
  }
  async function changeTrash() {
    if (mutationBusy || pendingConfirmation || !payload || mutationBlockedId === workId || !Number.isSafeInteger(payload.work.revision) || payload.work.revision < 0) return;
    const snapshot = { id: workId, revision: payload.work.revision, deleted: !payload.work.deletedAt };
    const title = payload.work.title || text('savedWork');
    const mounted = root, epoch = mountEpoch;
    const confirmation = beginTrashConfirmation(snapshot, title);
    const accepted = await confirmation.promise;
    if (pendingConfirmation !== confirmation) return;
    pendingConfirmation = null;
    if (!accepted || !root || root !== mounted || mountEpoch !== epoch) return;
    if (mutationBusy || workId !== snapshot.id || payload?.work?.id !== snapshot.id) return;
    if (payload.work.revision !== snapshot.revision || Boolean(payload.work.deletedAt) === snapshot.deleted) {
      mutationBlockedId = snapshot.id; mutationError = { id: snapshot.id, key: 'trashStale' }; renderHeader(); return;
    }
    // A read admitted before this write must not later present an old revision
    // as a fresh confirmation of the write's outcome.
    retireReads();
    mutationBusy = true; mutationWorkId = snapshot.id; mutationKind = 'trash'; mutationError = null; renderList(); renderHeader();
    let failure = null;
    try {
      await mutateDirectorWorkTrash({ request: trashRequest, ...snapshot });
    } catch (error) {
      failure = error || {};
    }
    const sameMount = root === mounted && mountEpoch === epoch;
    const selectionWasLoading = Boolean(workId && !payload);
    // Reads begun during a pending write are also pre-outcome reads. Retire
    // them before they can clear an unconfirmed/stale guard or restore old UI.
    retireReads(); mutationBusy = false; mutationWorkId = ''; mutationKind = '';
    if (!root) return;
    if (!sameMount) {
      // Refresh the current mount's selection, never the old write's target.
      loadList(); if (workId) loadWork(workId, { refresh: true }); renderHeader(); return;
    }
    if (failure) {
      mutationBlockedId = snapshot.id;
      mutationError = { id: snapshot.id, key: failure.code === 'director_project_active' ? 'trashActive' : failure.code === 'director_revision_conflict' ? 'trashStale' : 'trashUnconfirmed' };
      if (selectionWasLoading && workId) loadWork(workId, { refresh: true });
    } else {
      if (workId === snapshot.id) {
        if (trashed === snapshot.deleted) loadWork(snapshot.id, { refresh: true });
        else { clearSelection(text(snapshot.deleted ? 'movedToTrash' : 'restored'), text('filesPreserved')); writeWorkId('', true); }
      } else if (selectionWasLoading && workId) loadWork(workId, { refresh: true });
      items = items.filter(item => item.id !== snapshot.id);
    }
    loadList(); renderHeader();
  }
  async function permanentlyDeleteWork() {
    if (mutationBusy || pendingConfirmation || mutationBlockedId === workId || !payload?.work?.deletedAt || !Number.isSafeInteger(payload.work.revision) || payload.work.revision < 0) return;
    const snapshot = { id: workId, revision: payload.work.revision, title: payload.work.title };
    const mounted = root, epoch = mountEpoch;
    retireReads(); closePreview(); mutationBusy = true; mutationKind = 'permanent'; mutationWorkId = snapshot.id; mutationError = null; renderList(); renderHeader();
    let result;
    try { result = await permanentDeletion.open(snapshot); } catch { result = { kind: 'incomplete' }; }
    const sameMount = root === mounted && mountEpoch === epoch, selectionWasLoading = Boolean(workId && !payload);
    retireReads(); mutationBusy = false; mutationKind = ''; mutationWorkId = '';
    if (!root) return;
    if (!sameMount) { loadList(); if (workId) loadWork(workId, { refresh: true }); renderHeader(); return; }
    if (result.kind === 'deleted') {
      views.delete(snapshot.id); items = items.filter(item => item.id !== snapshot.id);
      if (workId === snapshot.id) { clearSelection(text('permanentlyDeleted'), text('permanentPreserved')); writeWorkId('', true); }
      else if (selectionWasLoading && workId) loadWork(workId, { refresh: true });
    } else if (result.kind !== 'cancel') {
      mutationBlockedId = snapshot.id; mutationError = { id: snapshot.id, key: 'permanentUnconfirmed' };
      if (workId === snapshot.id || selectionWasLoading && workId) loadWork(workId, { refresh: true });
    } else if (selectionWasLoading && workId) loadWork(workId, { refresh: true });
    loadList(); renderHeader();
  }
  function openPreview(origin) {
    const node = graph?.nodes.find(item => item.id === selectedId); if (!node) return;
    // Canvas layout adds card width/height. Only the owner's original media
    // dimensions can size a full preview before its real media metadata loads.
    const source=Array.isArray(payload?.graph?.nodes)?payload.graph.nodes.find(item=>item?.id===selectedId):null;
    mediaPreview.open({...node,width:source?.width,height:source?.height}, { origin, inlineMedia: element('[data-pa-detail]')?.querySelector('video,audio') });
  }
  function click(event) {
    const mode = event.target.closest('[data-pa-mode]');
    if (mode) { changeMode(mode.dataset.paMode === 'trash'); return; }
    const work = event.target.closest('[data-pa-work]');
    if (work) { writeWorkId(work.dataset.paWork); loadWork(work.dataset.paWork); return; }
    const node = event.target.closest('[data-pa-node]'); if (node) { selectNode(node.dataset.paNode); return; }
    const action = event.target.closest('[data-pa-action]')?.dataset.paAction;
    if (action === 'more') loadList(true);
    else if (action === 'change-trash') changeTrash();
    else if (action === 'permanent-delete') permanentlyDeleteWork();
    else if (action === 'refresh-work') loadWork(workId, { refresh: true });
    else if (action === 'retry-list') loadList();
    else if (action === 'retry-work') loadWork(workId, { refresh: true });
    else if (action === 'refresh') { loadList(); if (workId) loadWork(workId, { refresh: true }); }
    else if (action === 'zoom-in') canvas?.zoomBy(1.2);
    else if (action === 'zoom-out') canvas?.zoomBy(1 / 1.2);
    else if (action === 'fit') canvas?.fit();
    else if (action === 'reset') canvas?.readable();
    else if (action === 'current-only') {currentOnly=!currentOnly;const toggle=element('[data-pa-action="current-only"]');toggle?.setAttribute('aria-pressed',String(currentOnly));if(payload){rememberView();graph=layoutProductionGraph(productionCurrentGraph(payload.graph,currentOnly),{compact:true,combineFinishing:true});renderGraph();}}
    else if (action === 'focus') canvas?.focusNode(graph?.nodes.find(item => item.id === selectedId));
    else if (action === 'expand') openPreview(event.target.closest('button'));
    else if (action === 'open-asset') {
      const selected = graph?.nodes.find(item => item.id === selectedId);
      if (selected?.assetId) { rememberView(); openMedia(selected.assetId, { mediaType: selected.mediaType, origin: event.target.closest('button') }); }
    }
  }
  function routeChanged() {
    if (!root || win.location.hash.split('?')[0] !== '#assets/production') return;
    const mode = new URLSearchParams(win.location.hash.split('?')[1] || '').get('trashed') === 'true';
    const id = readWorkId();
    if (mode !== trashed) { changeMode(mode, { history: false, id }); return; }
    if (id && id !== workId) loadWork(id);
    else if (!id && workId) {
      clearSelection();
    }
  }
  function mount(target) {
    unmount(); root = target; win = target.ownerDocument.defaultView;
    mountEpoch++;
    const params = new URLSearchParams(win.location.hash.split('?')[1] || '');
    trashed = params.has('trashed') || params.has('work') ? params.get('trashed') === 'true' : lastTrashed;
    events = new win.AbortController(); const signal = events.signal;
    target.innerHTML = `<section class="production-assets"><header class="pa-heading studio-heading"><div><span class="studio-kicker">${h(text('kicker'))}</span><h1>${h(text('title'))}</h1></div><p>${h(text('description'))}</p></header>
      <div class="pa-layout" ${navigation.layoutAttributes()}>
      ${navigation.render({ id: 'pa-work-navigation', label: text(trashed ? 'trash' : 'works'), icon, escapeHtml: h, className: 'pa-navigation', headerActions: `<button type="button" class="panel-header-toggle pa-navigation-refresh" data-pa-action="refresh" aria-label="${h(text('refresh'))}" title="${h(text('refresh'))}"><img class="icon" src="/public/icons/refresh-cw.svg" alt=""></button>`, content: `<label class="pa-search"><span class="sr-only">${h(text('search'))}</span><input type="search" data-pa-search placeholder="${h(text('search'))}" value="${h(query)}" maxlength="200"></label><div id="pa-work-list" class="pa-work-list" data-pa-works></div><div class="pa-list-feedback" data-pa-list-feedback></div>`, actions: `<div class="pa-list-summary"><span class="pa-work-count" data-pa-work-count></span><button type="button" class="button" data-pa-action="more" data-pa-more hidden>${h(text('more'))}</button></div><button type="button" class="pa-trash-navigation" data-pa-mode="${trashed ? 'active' : 'trash'}" aria-controls="pa-work-list"></button>` })}
      ${navigation.renderResizeGap({ id: 'pa-work-navigation' })}<div class="pa-workspace" ${inspector.layoutAttributes()}><div class="pa-map"><header class="pa-map-heading" data-pa-work-heading></header><div class="pa-canvas-toolbar" data-pa-canvas-toolbar hidden><strong class="pa-map-label">${h(text('mapTitle'))}</strong>${button(text('fit'), 'fit')}${button('−', 'zoom-out', `aria-label="${h(text('zoomOut'))}"`)}<output data-pa-zoom>100%</output>${button('+', 'zoom-in', `aria-label="${h(text('zoomIn'))}"`)}${button(text('reset'), 'reset')}${button(getLocale()==='ko'?'현재 계획만':'Current plan only','current-only',`aria-pressed="${currentOnly}"`)}<span></span></div><div class="pa-partial" data-pa-partial hidden></div><div class="pa-stage" data-pa-stage></div></div>${inspector.render({ id: 'pa-selected-material', content: '<div data-pa-detail></div>', railToggleContent: '<img class="icon" src="/public/icons/chevron-left.svg" alt="">' })}</div></div></section>`;
    navigation.mount(root, { signal }); inspector.mount(root, { signal });
    root.addEventListener('click', click, { signal });
    root.addEventListener('dblclick', event => { const node = event.target.closest('[data-pa-node]'); if (node) selectNode(node.dataset.paNode, true); }, { signal });
    root.addEventListener('input', event => {
      if (!event.target.matches('[data-pa-search]')) return;
      query = event.target.value.trim().slice(0, 200); clearTimeout(searchTimer);
      // Invalidate now, rather than allowing an earlier response to arrive during debounce.
      listController?.abort(); listSequence++; listBusy = false;
      searchTimer = setTimeout(() => loadList(), 220);
    }, { signal });
    root.addEventListener('error', event => {
      if (event.target.matches('img')) { event.target.hidden = true; return; }
      if (!event.target.matches('video,audio')) return;
      const media = event.target.closest('[data-pa-media]'); if (!media || media.querySelector('[data-pa-media-error]')) return;
      const message = root.ownerDocument.createElement('p'); message.className = 'pa-hint'; message.dataset.paMediaError = ''; message.textContent = text('mediaError'); media.append(message);
    }, { capture: true, signal });
    win.addEventListener('hashchange', routeChanged, { signal }); win.addEventListener('popstate', routeChanged, { signal });
    renderMode(); renderHeader(); stageMessage(text(trashed ? 'trashEmptyTitle' : 'empty'), text(trashed ? 'trashHelp' : 'emptyHelp')); renderList(); loadList();
    const id = readWorkId() || lastWorkId;
    if (id) { writeWorkId(id, true); loadWork(id); }
    else if (trashed) writeWorkId('', true);
  }
  function unmount() {
    cancelTrashConfirmation(); permanentDeletion.unmount();
    mountEpoch++;
    rememberView(); currentGraphId = null; canvas?.dispose(); canvas = null;
    clearTimeout(searchTimer); listSequence++; detailSequence++; listController?.abort(); detailController?.abort();
    closePreview(); releaseMedia(); events?.abort(); navigation.dispose(); inspector.dispose();
    root = win = events = null; payload = graph = null; detailKey = ''; workId = ''; listBusy = false;
  }
  return { mount, unmount };
}
