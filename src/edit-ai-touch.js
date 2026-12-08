// AI editing as one stage (edit-ai-stage.css): the small moving parts the stylesheet cannot do alone.
// The editor redraws its controls often, so everything added here lives in the layout (which stays) and is
// measured again whenever the controls change.
import { getLocale } from './i18n.js';

const say = (en, ko) => (String(getLocale?.() || 'en').toLowerCase().startsWith('ko') ? ko : en);

export function bindEditAiTouch(host, { signal } = {}) {
  const doc = host?.ownerDocument, win = doc?.defaultView;
  const workspace = host?.querySelector('.ie-workspace'), layout = host?.querySelector('.ie-layout');
  if (!workspace || !layout || !win) return;
  const stageOn = () => doc.documentElement.dataset.uiViewport === 'wide';
  const make = (tag, className) => { const node = doc.createElement(tag); node.className = className; return node; };

  const wash = make('div', 'ea-wash'); wash.setAttribute('aria-hidden', 'true');
  const washImage = make('img', ''); washImage.alt = ''; wash.append(washImage); layout.prepend(wash);
  const light = make('span', 'ea-light'); light.setAttribute('aria-hidden', 'true'); layout.append(light);
  const brush = make('span', 'ea-brush'); brush.setAttribute('aria-hidden', 'true'); layout.append(brush);
  const more = make('button', 'ea-more'); more.type = 'button'; more.textContent = say('Scene & language', '장면 · 언어'); layout.append(more);
  more.addEventListener('click', () => { if (workspace.dataset.eaMore) delete workspace.dataset.eaMore; else workspace.dataset.eaMore = 'true'; }, { signal });
  doc.addEventListener('pointerdown', event => {
    if (!workspace.dataset.eaMore || event.target.closest?.('.ea-more,.ie-scene,[data-ie-prompt-assistance],dialog')) return;
    delete workspace.dataset.eaMore;
  }, { signal, capture: true });

  const stage = host.querySelector('[data-ie-stage]'), image = host.querySelector('[data-ie-image]');
  const canvas = () => host.querySelector('[data-ie-canvas]');
  const tool = () => host.querySelector('.ie-tools [aria-pressed="true"]')?.dataset.value || 'include';
  const size = () => host.querySelector('[data-ie-field="brushSize"]');

  function place() {
    if (!stageOn() || !stage || stage.hidden || !stage.offsetWidth) { workspace.style.removeProperty('--ea-words-l'); light.style.opacity = '0'; return; }
    const frame = layout.getBoundingClientRect(), picture = stage.getBoundingClientRect(), panel = host.querySelector('.ie-canvas-panel').getBoundingClientRect();
    const left = Math.min(picture.right - frame.left + 44, frame.width - 36 - 254);
    workspace.style.setProperty('--ea-words-l', Math.round(left) + 'px');
    workspace.style.setProperty('--ea-sheet-l', Math.round(Math.min(frame.left + left, win.innerWidth - 24 - 420)) + 'px');
    workspace.style.setProperty('--ea-pic-t', Math.max(0, Math.round(picture.top - panel.top)) + 'px');
    workspace.style.setProperty('--ea-pic-b', Math.max(0, Math.round(panel.bottom - picture.bottom)) + 'px');
    const cards = host.querySelector('.ie-method-cards');
    const all = [...(cards?.querySelectorAll('.ie-method-card') || [])];
    const operations = all.filter(card => win.getComputedStyle(card).order === '0'), extras = all.filter(card => !operations.includes(card));
    if (cards && operations.length) {
      const last = operations.at(-1);
      workspace.style.setProperty('--ea-ops-w', Math.round(last.offsetLeft + last.offsetWidth + 18) + 'px');
      const chosen = operations.find(card => card.getAttribute('aria-pressed') === 'true');
      if (chosen) {
        const box = chosen.getBoundingClientRect();
        light.style.opacity = '1'; light.style.left = Math.round(box.left - frame.left) + 'px'; light.style.width = Math.round(box.width) + 'px'; light.style.top = Math.round(box.bottom - frame.top - 3) + 'px';
      } else light.style.opacity = '0';
    }
    const shown = extras.filter(card => card.offsetWidth), last = shown.at(-1);
    workspace.style.setProperty('--ea-extras-w', (last ? Math.round(last.offsetLeft + last.offsetWidth) : -16) + 'px');
    // an attached reference picture shows as a small print in front of its word
    const attached = host.querySelector('.ie-reference-attached'), word = all.find(card => card.dataset.value === 'reference-settings');
    if (attached && word) {
      workspace.dataset.eaRef = 'true';
      const box = word.getBoundingClientRect();
      if (box.width) { workspace.style.setProperty('--ea-ref-l', Math.round(box.left - frame.left) + 'px'); workspace.style.setProperty('--ea-ref-t', Math.round(box.top - frame.top + (box.height - 20) / 2) + 'px'); }
    } else delete workspace.dataset.eaRef;
  }

  // the sentence begins with where: "the painted place" / "the whole picture" / (nothing chosen yet)
  function words() {
    const state = host.querySelector('[data-ie-mask-state]')?.dataset.ieMaskState || 'none', empty = state === 'none', whole = state === 'whole';
    const mode = host.querySelector('[data-ie-moss-scope]') ? 'moss' : host.querySelector('.ie-selection-toolbar [data-ie-guide-kind="guided"]') ? 'guided' : 'mask';
    workspace.dataset.eaMode = mode;
    const text = mode === 'moss' ? say('The whole picture:', '그림 전체를') : mode === 'guided' ? say('Following this picture’s structure:', '이 그림의 구도를 따라') : empty ? say('The painted place:', '칠한 곳을') : whole ? say('The whole picture:', '그림 전체를') : say('The painted place:', '칠한 곳을');
    const lit = mode !== 'mask' || !empty;
    workspace.style.setProperty('--ea-where', JSON.stringify(text));
    if (lit) workspace.dataset.eaHas = 'true'; else delete workspace.dataset.eaHas;
    const scene = host.querySelector('[data-ie-field="scenePrompt"]');
    if (scene?.value.trim()) more.dataset.filled = 'true'; else delete more.dataset.filled;
    const url = image?.getAttribute('src');
    if (url && washImage.getAttribute('src') !== url) { washImage.classList.remove('is-shown'); washImage.onload = () => washImage.classList.add('is-shown'); washImage.src = url; }
  }
  // the sentence grows upward, line by line, as it gets longer
  function grow() {
    const box = host.querySelector('[data-ie-field="replacementPrompt"]'); if (!box) return;
    if (!stageOn()) { box.style.height = ''; return; }
    box.style.height = '42px'; box.style.height = Math.min(132, Math.max(42, box.scrollHeight + 1)) + 'px'; box.style.overflowY = box.scrollHeight > 133 ? 'auto' : 'hidden';
  }
  host.addEventListener('input', event => { if (event.target?.dataset?.ieField === 'replacementPrompt') grow(); }, { signal });
  const refresh = () => { words(); place(); grow(); };

  // the brush is a ring of its real size; the wheel changes that size
  function ring(event) {
    const surface = canvas(); if (!surface || !stageOn()) return;
    const current = tool(), scale = surface.clientWidth / (surface.width || surface.clientWidth || 1), value = Number(size()?.value) || 32;
    brush.dataset.tool = current; brush.style.width = brush.style.height = Math.max(8, value * scale) + 'px';
    if (event) { brush.style.left = event.clientX + 'px'; brush.style.top = event.clientY + 'px'; }
  }
  stage?.addEventListener('pointermove', event => { if (event.target === canvas()) { brush.dataset.shown = 'true'; ring(event); } else delete brush.dataset.shown; }, { signal });
  stage?.addEventListener('pointerleave', () => { delete brush.dataset.shown; }, { signal });
  stage?.addEventListener('wheel', event => {
    const range = size(); if (!stageOn() || !range || range.disabled || event.target !== canvas() || !['paint', 'erase'].includes(tool())) return;
    event.preventDefault();
    const next = Math.min(Number(range.max) || 240, Math.max(Number(range.min) || 4, (Number(range.value) || 32) + (event.deltaY < 0 ? 6 : -6)));
    range.value = String(next); range.dispatchEvent(new win.Event('input', { bubbles: true })); range.dispatchEvent(new win.Event('change', { bubbles: true })); ring(event);
  }, { signal, passive: false });

  // once a result is shown, holding the picture shows the original until release
  let peeking = false;
  stage?.addEventListener('pointerdown', event => {
    if (!stageOn() || workspace.dataset.ieReviewing !== 'true' || event.button !== 0) return;
    const source = host.querySelector('.ie-canvas-views [data-ie-action="view-source"]');
    if (!source || source.disabled || source.getAttribute('aria-pressed') === 'true') return;
    peeking = true; source.click();
  }, { signal });
  win.addEventListener('pointerup', () => {
    if (!peeking) return; peeking = false;
    const result = host.querySelector('.ie-canvas-views [data-ie-action="view-result"]'); if (result && !result.disabled) result.click();
  }, { signal });

  const Observer = win.MutationObserver;
  if (Observer) {
    let queued = 0;
    const observer = new Observer(() => { win.clearTimeout(queued); queued = win.setTimeout(refresh, 30); });
    observer.observe(layout, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'hidden', 'src', 'disabled'] });
    signal?.addEventListener('abort', () => { observer.disconnect(); win.clearTimeout(queued); });
  }
  if (win.ResizeObserver && stage) { const resize = new win.ResizeObserver(place); resize.observe(stage); resize.observe(layout); signal?.addEventListener('abort', () => resize.disconnect()); }
  win.addEventListener('resize', place, { signal });
  refresh(); win.setTimeout(refresh, 400);
}
