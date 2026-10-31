import { t, getLocale } from './i18n.js';
import './locales/production-assets.js';
import { createAssetNavigationPanel } from './asset-navigation-panel.js';
import { createWorkbenchRegionPanel } from './workbench-region-panel.js';
import { createProductionAssetsCanvas, layoutProductionGraph } from './production-assets-canvas.js';

const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const knownKinds = new Set(['request', 'story', 'reference', 'shot', 'take', 'assembly', 'result', 'sound']);
const statuses = new Set(['planned', 'pending', 'running', 'succeeded', 'complete', 'completed', 'failed', 'uncertain', 'unknown', 'stopped', 'saved', 'missing', 'available', 'current', 'historical', 'draft', 'paused', 'in-progress', 'recorded', 'current-plan', 'not-planned', 'linked-reference', 'unverified-reference', 'generated', 'planned-not-generated', 'adopted-existing-asset', 'result', 'queued', 'canceled', 'cancelled', 'blocked']);

// Media remains owned by the existing local handlers. Never turn arbitrary data
// from a saved plan into an external request, a file URL or an executable link.
export function productionMediaUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || !/^\/api\/(?:gallery|comfy|director|production-materials)\//.test(value)) return '';
  if (/[\s\\\u0000-\u001f\u007f]/.test(value) || /%2f|%5c/i.test(value)) return '';
  try {
    const url = new URL(value, 'http://awiw.local');
    const path = decodeURIComponent(value.split(/[?#]/)[0]);
    if (url.origin !== 'http://awiw.local' || path.split('/').some(part => part === '.' || part === '..')) return '';
    return value;
  } catch { return ''; }
}

export function createProductionAssets({ icon = () => '', escapeHtml = escapeText, openMedia = () => {}, fetcher = (...args) => fetch(...args) } = {}) {
  const text = (key, values) => t(`productionAssets.${key}`, values), h = escapeHtml;
  const navigation = createAssetNavigationPanel({ key: 'production-materials' });
  const inspector = createWorkbenchRegionPanel({ key: 'production-materials', label: () => text('details'), prefix: 'pa-inspector', direction: 'right', defaultWidth: 330, min: 260, max: 520, maxRatio: .5 });
  let root = null, win = null, events = null, listController = null, detailController = null, searchTimer = null;
  let listSequence = 0, detailSequence = 0, items = [], total = 0, query = '', listBusy = false, listError = false;
  let workId = '', payload = null, graph = null, selectedId = '', detailKey = '', currentGraphId = null;
  let lastWorkId = '', canvas = null;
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
    const hash = '#assets/production' + (id ? `?work=${encodeURIComponent(id)}` : '');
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
    const dialog = element('[data-pa-preview]');
    if (!dialog) return;
    releaseMedia(dialog);
    if (dialog.open && dialog.close) dialog.close(); else dialog.removeAttribute('open');
    dialog.remove();
  }
  async function getJson(url, controller) {
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetcher(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
      if (!response.ok) throw new Error('production-materials-read-failed');
      return await response.json();
    } finally { clearTimeout(timeout); }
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
    feedback.innerHTML = listError ? `<p role="alert">${h(text('error'))}</p>${button(text('retry'), 'retry-list')}` : listBusy ? `<p role="status">${h(text('loading'))}</p>` : !items.length ? `<p>${h(text(query ? 'noMatches' : 'noWorks'))}</p>` : '';
    const more = element('[data-pa-more]'); more.hidden = listBusy || listError || items.length >= total;
    element('[data-pa-work-count]').textContent = text('workCount', { count: total });
  }
  async function loadList(append = false) {
    listController?.abort(); const request = ++listSequence, mounted = root;
    listController = new AbortController(); const controller = listController;
    listBusy = true; listError = false; renderList();
    const offset = append ? items.length : 0;
    const params = new URLSearchParams({ offset: String(offset), limit: '40', q: query, withMaterials: 'true' });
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
    element('[data-pa-canvas-toolbar]').hidden = true;
  }
  function renderHeader() {
    const header = element('[data-pa-work-heading]'); if (!header) return;
    header.innerHTML = payload ? `<div><span class="pa-eyebrow">${h(text('savedWork'))}</span><h2>${h(payload.work.title || text('savedWork'))}</h2></div><span class="pa-work-state">${h(statusText(payload.work.status))} · ${h(text('nodeCount', { count: graph?.nodes.length || 0 }))}</span>` : `<div><span class="pa-eyebrow">${h(text('works'))}</span><h2>${h(text('title'))}</h2></div>`;
  }
  function mediaMarkup(node, expanded = false) {
    const url = productionMediaUrl(node.mediaUrl), thumbnail = productionMediaUrl(node.thumbnailUrl);
    if (!url) return thumbnail ? `<img class="pa-media-image" src="${h(thumbnail)}" alt="${h(node.title || '')}">` : `<p class="pa-hint">${h(text('noPreview'))}</p>`;
    const mediaType = node.mediaType;
    if (mediaType === 'video') return `<video class="pa-media-video" src="${h(url)}" ${thumbnail ? `poster="${h(thumbnail)}"` : ''} controls playsinline preload="none" aria-label="${h(node.title || text('play'))}"></video>`;
    if (mediaType === 'audio') return `<audio class="pa-media-audio" src="${h(url)}" controls preload="none" aria-label="${h(node.title || text('play'))}"></audio>`;
    if (mediaType === 'image') return `<img class="pa-media-image${expanded ? ' is-expanded' : ''}" src="${h(url)}" alt="${h(node.title || '')}">`;
    return `<p class="pa-hint">${h(text('noPreview'))}</p>`;
  }
  function renderDetail() {
    const node = graph?.nodes.find(item => item.id === selectedId), detail = element('[data-pa-detail]');
    if (!detail) return;
    const key = node ? JSON.stringify(node) : '';
    if (detailKey === key && detail.childNodes.length) return;
    releaseMedia(detail); closePreview(); detailKey = key;
    if (!node) { detail.innerHTML = `<p class="pa-hint">${h(text('selectNode'))}</p>`; return; }
    const fullText = typeof node.details?.text === 'string' ? node.details.text : '';
    const facts = (Array.isArray(node.details?.facts) ? node.details.facts : []).filter(fact => fact && typeof fact.label === 'string' && ['string', 'number', 'boolean'].includes(typeof fact.value));
    const media = productionMediaUrl(node.mediaUrl), hasAsset = typeof node.assetId === 'string' && node.assetId.length > 0;
    detail.innerHTML = `<div class="pa-detail-heading"><span class="pa-eyebrow">${h(kindText(node.kind))}</span><h3>${h(node.title || kindText(node.kind))}</h3><span class="pa-status" data-status="${h(statuses.has(node.status) ? node.status : 'unknown')}">${h(statusText(node.status))}</span></div>
      ${node.mediaType || node.thumbnailUrl ? `<div class="pa-media" data-pa-media>${mediaMarkup(node)}</div>` : ''}
      <div class="pa-detail-actions">${button(text('focus'), 'focus')}${media ? button(text('expand'), 'expand') : ''}${hasAsset ? button(text('openAsset'), 'open-asset') : ''}</div>
      ${node.summary && node.summary !== fullText ? `<p class="pa-summary">${h(node.summary)}</p>` : ''}
      ${fullText ? `<div class="pa-detail-text">${h(fullText)}</div>` : !facts.length && !node.summary ? `<p class="pa-hint">${h(text('noText'))}</p>` : ''}
      ${facts.length ? `<dl class="pa-facts">${facts.map(fact => `<div><dt>${h(fact.label)}</dt><dd>${h(fact.value)}</dd></div>`).join('')}</dl>` : ''}`;
  }
  function selectNode(id, focus = false) {
    const node = graph?.nodes.find(item => item.id === id); if (!node) return;
    selectedId = id;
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
      ${graph.columns.map(column => `<span class="pa-column" style="left:${column.x}px">${h(kindText(column.kind))}</span>`).join('')}
      ${graph.nodes.map(node => { const thumbnail = productionMediaUrl(node.thumbnailUrl); return `<button type="button" class="pa-node" data-pa-node="${h(node.id)}" data-kind="${h(knownKinds.has(node.kind) ? node.kind : 'other')}" aria-pressed="${node.id === selectedId}" style="left:${node.x}px;top:${node.y}px;width:${node.width}px;height:${node.height}px"><span class="pa-node-top"><span>${h(kindText(node.kind))}</span><span class="pa-node-dot" data-status="${h(statuses.has(node.status) ? node.status : 'unknown')}" title="${h(statusText(node.status))}"></span></span><span class="pa-node-body">${thumbnail ? `<img src="${h(thumbnail)}" alt="" loading="lazy">` : ''}<span><strong>${h(node.title || kindText(node.kind))}</strong><span class="pa-node-summary">${h(node.summary || '')}</span></span></span><span class="pa-node-footer">${h(statusText(node.status))}<span aria-hidden="true">↗</span></span></button>`; }).join('')}
    </div></div><div class="pa-canvas-caption"><span id="pa-canvas-help">${h(text('canvasHelp'))}</span><span class="sr-only">${h(text('keyboardHelp'))}</span></div>`;
    const toolbar = element('[data-pa-canvas-toolbar]'); toolbar.hidden = !graph.nodes.length;
    canvas = createProductionAssetsCanvas({ getViewport: () => element('[data-pa-viewport]'), getLayer: () => element('[data-pa-layer]'), onChange: view => {
      const output = element('[data-pa-zoom]'); if (output) output.textContent = `${Math.round(view.scale * 100)}%`;
      if (currentGraphId) views.set(currentGraphId, { view, selectedId });
    } });
    canvas.setBounds(graph); canvas.mount();
    if (saved?.view) canvas.setView(saved.view); else canvas.fit();
    currentGraphId = workId;
    selectedId = graph.nodes.some(node => node.id === saved?.selectedId) ? saved.selectedId : graph.nodes.some(node => node.id === selectedId) ? selectedId : graph.nodes[0]?.id || '';
    if (selectedId) selectNode(selectedId); else renderDetail();
    const partial = element('[data-pa-partial]'); partial.hidden = !payload.graph.truncated && graph.nodes.length >= Number(payload.graph.totalNodes || graph.nodes.length);
    partial.textContent = text('partial', { shown: graph.nodes.length, total: Number(payload.graph.totalNodes) || graph.nodes.length });
    renderHeader(); rememberView();
  }
  async function loadWork(id, { refresh = false } = {}) {
    if (!root || !id || !refresh && workId === id && payload) return;
    rememberView(); detailController?.abort(); const request = ++detailSequence, mounted = root;
    detailController = new AbortController(); const controller = detailController;
    workId = id; lastWorkId = id; payload = graph = null; selectedId = ''; renderHeader(); renderList();
    stageMessage(text('loadingWork'));
    try {
      const data = await getJson(`/api/production-materials/works/${encodeURIComponent(id)}`, controller);
      if (!root || root !== mounted || request !== detailSequence || controller.signal.aborted || workId !== id) return;
      if (data?.work?.id !== id || !Array.isArray(data.graph?.nodes) || !Array.isArray(data.graph?.edges)) throw new Error('production-materials-invalid-response');
      payload = data; graph = layoutProductionGraph(data.graph); renderGraph();
    } catch {
      if (!root || root !== mounted || request !== detailSequence) return;
      stageMessage(text('error'), '', true);
    }
  }
  function openPreview() {
    const node = graph?.nodes.find(item => item.id === selectedId); if (!node || !productionMediaUrl(node.mediaUrl)) return;
    closePreview(); releaseMedia(element('[data-pa-detail]'));
    // Rebuild the inline player after releasing it; it never starts by itself.
    detailKey = ''; renderDetail();
    const dialog = root.ownerDocument.createElement('dialog'); dialog.className = 'pa-preview-dialog'; dialog.setAttribute('data-pa-preview', ''); dialog.setAttribute('aria-label', node.title || text('expand'));
    dialog.innerHTML = `<header><strong>${h(node.title || text('expand'))}</strong>${button(text('close'), 'close-preview')}</header><div class="pa-preview-body">${mediaMarkup(node, true)}</div>`;
    root.append(dialog); dialog.addEventListener('cancel', event => { event.preventDefault(); closePreview(); }, { signal: events.signal });
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
  }
  function click(event) {
    const work = event.target.closest('[data-pa-work]');
    if (work) { writeWorkId(work.dataset.paWork); loadWork(work.dataset.paWork); return; }
    const node = event.target.closest('[data-pa-node]'); if (node) { selectNode(node.dataset.paNode); return; }
    const action = event.target.closest('[data-pa-action]')?.dataset.paAction;
    if (action === 'more') loadList(true);
    else if (action === 'retry-list') loadList();
    else if (action === 'retry-work') loadWork(workId, { refresh: true });
    else if (action === 'refresh') { loadList(); if (workId) loadWork(workId, { refresh: true }); }
    else if (action === 'zoom-in') canvas?.zoomBy(1.2);
    else if (action === 'zoom-out') canvas?.zoomBy(1 / 1.2);
    else if (action === 'fit') canvas?.fit();
    else if (action === 'reset') canvas?.reset();
    else if (action === 'focus') canvas?.focusNode(graph?.nodes.find(item => item.id === selectedId));
    else if (action === 'expand') openPreview();
    else if (action === 'close-preview') closePreview();
    else if (action === 'open-asset') {
      const selected = graph?.nodes.find(item => item.id === selectedId);
      if (selected?.assetId) { rememberView(); openMedia(selected.assetId, { mediaType: selected.mediaType, origin: event.target.closest('button') }); }
    }
  }
  function routeChanged() {
    if (!root || win.location.hash.split('?')[0] !== '#assets/production') return;
    const id = readWorkId();
    if (id && id !== workId) loadWork(id);
    else if (!id && workId) {
      rememberView(); detailController?.abort(); detailSequence++; workId = ''; lastWorkId = ''; payload = graph = null;
      renderHeader(); renderList(); stageMessage(text('empty'), text('emptyHelp'));
    }
  }
  function mount(target) {
    unmount(); root = target; win = target.ownerDocument.defaultView;
    events = new win.AbortController(); const signal = events.signal;
    target.innerHTML = `<section class="production-assets"><header class="pa-heading"><div><span class="pa-eyebrow">${h(text('kicker'))}</span><h1>${h(text('title'))}</h1><p>${h(text('description'))}</p></div>${button(text('refresh'), 'refresh')}</header>
      <div class="pa-layout" ${navigation.layoutAttributes()}>
      ${navigation.render({ id: 'pa-work-navigation', label: text('works'), icon, escapeHtml: h, className: 'pa-navigation', content: `<label class="pa-search"><span class="sr-only">${h(text('search'))}</span><input type="search" data-pa-search placeholder="${h(text('search'))}" value="${h(query)}" maxlength="200"></label><div class="pa-work-list" data-pa-works></div><div class="pa-list-feedback" data-pa-list-feedback></div>`, actions: `<span class="pa-work-count" data-pa-work-count></span><button type="button" class="button" data-pa-action="more" data-pa-more hidden>${h(text('more'))}</button>` })}
      <div class="pa-workspace" ${inspector.layoutAttributes()}><div class="pa-map"><header class="pa-map-heading" data-pa-work-heading></header><div class="pa-canvas-toolbar" data-pa-canvas-toolbar hidden>${button('−', 'zoom-out', `aria-label="${h(text('zoomOut'))}"`)}<output data-pa-zoom>100%</output>${button('+', 'zoom-in', `aria-label="${h(text('zoomIn'))}"`)}<span></span>${button(text('fit'), 'fit')}${button(text('reset'), 'reset')}</div><div class="pa-partial" data-pa-partial hidden></div><div class="pa-stage" data-pa-stage></div></div>${inspector.render({ id: 'pa-selected-material', content: '<div data-pa-detail></div>' })}</div></div></section>`;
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
      const media = event.target.closest('[data-pa-media],.pa-preview-body'); if (!media || media.querySelector('[data-pa-media-error]')) return;
      const message = root.ownerDocument.createElement('p'); message.className = 'pa-hint'; message.dataset.paMediaError = ''; message.textContent = text('mediaError'); media.append(message);
    }, { capture: true, signal });
    win.addEventListener('hashchange', routeChanged, { signal }); win.addEventListener('popstate', routeChanged, { signal });
    renderHeader(); stageMessage(text('empty'), text('emptyHelp')); renderList(); loadList();
    const id = readWorkId() || lastWorkId;
    if (id) { writeWorkId(id, true); loadWork(id); }
  }
  function unmount() {
    rememberView(); currentGraphId = null; canvas?.dispose(); canvas = null;
    clearTimeout(searchTimer); listSequence++; detailSequence++; listController?.abort(); detailController?.abort();
    closePreview(); releaseMedia(); events?.abort(); navigation.dispose(); inspector.dispose();
    root = win = events = null; payload = graph = null; detailKey = ''; workId = ''; listBusy = false;
  }
  return { mount, unmount };
}
