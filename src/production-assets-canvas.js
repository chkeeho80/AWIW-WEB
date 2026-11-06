import { readUiScale } from './ui-geometry.js';

const kinds = ['request', 'story', 'reference', 'shot', 'take', 'sound', 'assembly', 'result'];
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

// The owner supplies every node and relationship. Layout adds view coordinates,
// never missing production stages or inferred media relationships.
export function layoutProductionGraph(graph = {}, { kinds: requestedKinds = kinds, alignments = [], compact = false, combineFinishing = false } = {}) {
  const order = [...new Set((Array.isArray(requestedKinds) ? requestedKinds : kinds).filter(value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(value) && value !== 'other'))].slice(0, 20);
  const seen = new Set(), groups = new Map();
  for (const node of (Array.isArray(graph.nodes) ? graph.nodes : []).slice(0, 800)) {
    if (!node || typeof node.id !== 'string' || !node.id || seen.has(node.id)) continue;
    seen.add(node.id);
    const kind = combineFinishing && ['sound','assembly','result'].includes(node.kind) ? 'result' : order.includes(node.kind) ? node.kind : 'other';
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(node);
  }
  const columns = [...order, 'other'].filter(kind => groups.has(kind)), nodes = [];
  const columnStep=compact?184:308,rowStep=compact?188:204,nodeWidth=compact?160:242,nodeHeight=compact?156:164;
  columns.forEach((kind, column) => groups.get(kind).forEach((node, row) => {
    nodes.push({ ...node, x: 32 + column * columnStep, y: 72 + row * rowStep, width: nodeWidth, height: nodeHeight });
  }));
  const byId = new Map(nodes.map(node => [node.id, node]));
  const edges = (Array.isArray(graph.edges) ? graph.edges : []).filter(edge => edge && byId.has(edge.source) && byId.has(edge.target));
  // Opt-in row alignment follows an owner's explicit relationship. A failed
  // take need not acquire a fictional result just to reserve its visual row.
  const alignedKinds = new Set();
  for (const alignment of (Array.isArray(alignments) ? alignments : []).slice(0,20)) {
    const {sourceKind,targetKind} = alignment || {};
    if (!groups.has(sourceKind) || !groups.has(targetKind) || columns.indexOf(sourceKind) >= columns.indexOf(targetKind) || alignedKinds.has(targetKind)) continue;
    alignedKinds.add(targetKind);
    const targets = nodes.filter(node => node.kind === targetKind), reserved = new Set(), pending = [];
    for (const target of targets) {
      const sources = [...new Set(edges.filter(edge => edge.target === target.id && byId.get(edge.source).kind === sourceKind).map(edge => edge.source))];
      const row = sources.length === 1 ? (byId.get(sources[0]).y - 72) / rowStep : null;
      if (row === null || reserved.has(row)) { pending.push(target); continue; }
      target.y = 72 + row * rowStep; reserved.add(row);
    }
    let row = 0;
    for (const target of pending) { while (reserved.has(row)) row++; target.y = 72 + row * rowStep; reserved.add(row); }
  }
  return { nodes, edges, columns: columns.map((kind, index) => ({ kind, x: 32 + index * columnStep })),
    width: Math.max(400, columns.length * columnStep + (compact?32:0)), height: Math.max(300, 108 + Math.max(0, ...nodes.map(node => (node.y - 72) / rowStep + 1)) * rowStep) };
}

export function createProductionAssetsCanvas({ getViewport, getLayer, onChange = () => {}, minScale = .2, maxScale = 2.5, alignTop = false } = {}) {
  let viewport, events, observer, drag = null, space = false, autoFit = false;
  let bounds = { width: 400, height: 300 }, view = { x: 28, y: 28, scale: 1 };
  const uiScale = () => readUiScale(viewport?.ownerDocument?.defaultView);
  const size = () => {
    const rect = viewport?.getBoundingClientRect?.();
    return { width: rect?.width ? rect.width / uiScale() : viewport?.clientWidth || 960, height: rect?.height ? rect.height / uiScale() : viewport?.clientHeight || 600 };
  };
  function paint() {
    const layer = getLayer?.();
    if (layer) {
      // Layout zoom redraws text and SVG at their displayed size. Scaling a
      // promoted bitmap layer makes enlarged cards soft in Chromium.
      layer.style.zoom = String(view.scale);
      layer.style.transform = `translate(${view.x / view.scale}px, ${view.y / view.scale}px)`;
    }
    if (viewport) { viewport.dataset.zoom = String(Math.round(view.scale * 100)); viewport.classList.toggle('is-panning', Boolean(drag)); }
    onChange({ ...view });
  }
  function setView(next = {}) {
    view = { x: Number.isFinite(next.x) ? next.x : 28, y: Number.isFinite(next.y) ? next.y : 28,
      scale: clamp(Number.isFinite(next.scale) ? next.scale : 1, minScale, maxScale) };
    autoFit = false; paint();
  }
  function fit() {
    const available = size(), scale = clamp(Math.min((available.width - 64) / bounds.width, (available.height - 64) / bounds.height, 1), minScale, maxScale);
    view = { scale, x: (available.width - bounds.width * scale) / 2, y: alignTop?16:(available.height - bounds.height * scale) / 2 };
    autoFit = true; paint();
  }
  function readable() {
    const available=size(),scale=clamp(Math.max(.85,Math.min((available.width-64)/bounds.width,1)),minScale,maxScale);
    view={scale,x:24,y:16};autoFit=false;paint();
  }
  function zoomBy(factor, anchor) {
    const available = size(), point = anchor || { x: available.width / 2, y: available.height / 2 };
    const scale = clamp(view.scale * factor, minScale, maxScale), ratio = scale / view.scale;
    view = { scale, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio };
    autoFit = false; paint();
  }
  function focusNode(node) {
    if (!node) return;
    const available = size(), scale = clamp(Math.max(view.scale, 1.15), minScale, maxScale);
    view = { scale, x: available.width / 2 - (node.x + node.width / 2) * scale, y: available.height / 2 - (node.y + node.height / 2) * scale };
    autoFit = false; paint();
  }
  function finish() {
    const previous = drag; drag = null; space = false;
    if (previous) try { viewport?.releasePointerCapture?.(previous.id); } catch { /* pointer already released */ }
    paint();
  }
  const control = target => Boolean(target?.closest?.('button,a,input,textarea,select,video,audio,[contenteditable=true]'));
  function mount() {
    dispose(); viewport = getViewport?.(); if (!viewport) return;
    const win = viewport.ownerDocument.defaultView, Controller = win.AbortController || globalThis.AbortController;
    events = new Controller(); const options = { signal: events.signal };
    viewport.addEventListener('wheel', event => {
      if (control(event.target) || !Number.isFinite(event.deltaY) || !event.deltaY) return;
      const rect = viewport.getBoundingClientRect(), unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height || 600 : 1;
      event.preventDefault(); zoomBy(Math.exp(clamp(-event.deltaY * unit * .002, -2, 2)), { x: (event.clientX - rect.left) / uiScale(), y: (event.clientY - rect.top) / uiScale() });
    }, { ...options, passive: false });
    viewport.addEventListener('pointerdown', event => {
      if (event.isPrimary === false || drag || control(event.target) || ![0, 1].includes(event.button)) return;
      event.preventDefault(); viewport.focus({ preventScroll: true });
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      try { viewport.setPointerCapture?.(event.pointerId); } catch { /* document handlers still finish dragging */ }
      paint();
    }, options);
    win.document.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      event.preventDefault(); view.x += (event.clientX - drag.x) / uiScale(); view.y += (event.clientY - drag.y) / uiScale();
      drag.x = event.clientX; drag.y = event.clientY; autoFit = false; paint();
    }, options);
    const up = event => { if (drag?.id === event.pointerId) finish(); };
    win.document.addEventListener('pointerup', up, options); win.document.addEventListener('pointercancel', up, options);
    viewport.addEventListener('lostpointercapture', up, options); win.addEventListener('blur', finish, options);
    win.addEventListener('awiw:uiscalechange', () => { finish(); if(autoFit)fit(); }, options);
    viewport.addEventListener('keydown', event => {
      if (control(event.target)) return;
      if (event.code === 'Space') { event.preventDefault(); space = true; return; }
      if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomBy(1.2); }
      else if (event.key === '-') { event.preventDefault(); zoomBy(1 / 1.2); }
      else if (event.key === '0') { event.preventDefault(); fit(); }
      else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault(); autoFit = false;
        view.x += event.key === 'ArrowLeft' ? 48 : event.key === 'ArrowRight' ? -48 : 0;
        view.y += event.key === 'ArrowUp' ? 48 : event.key === 'ArrowDown' ? -48 : 0; paint();
      }
    }, options);
    win.document.addEventListener('keyup', event => { if (space && event.code === 'Space') space = false; }, options);
    if (typeof win.ResizeObserver === 'function') { observer = new win.ResizeObserver(() => autoFit ? fit() : paint()); observer.observe(viewport); }
    paint();
  }
  function dispose() { finish(); events?.abort(); observer?.disconnect(); events = observer = null; viewport = null; }
  return { mount, dispose, fit, readable, zoomBy, focusNode, setView, reset: () => setView({ x: 28, y: 28, scale: 1 }),
    getView: () => ({ ...view }), setBounds(value) { bounds = value; if (autoFit) fit(); else paint(); } };
}
