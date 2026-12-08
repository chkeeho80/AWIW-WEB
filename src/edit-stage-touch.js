// Edit › Image on the stage: the picture itself is the control.
// - One adjustment is "in hand" (the word standing large beside the picture). Dragging left/right
//   on the picture, or turning the wheel over it with Shift held, changes that adjustment, and
//   the value is written large over the picture while it moves.
// - Holding the picture still shows the original until it is let go.
// - A light under the tool words slides to the chosen tool.
// The sliders stay real inputs (keyboard, numbers and the MCP tools go through them as before):
// this only sets their value and sends the same input events a hand on the slider would.
import { getLocale } from './i18n.js';

const HOLD_MS = 340, SLOP = 5;
const say = (en, ko) => getLocale() === 'ko' ? ko : en;

export function bindEditStageTouch(host, { signal } = {}) {
  const workspace = host?.querySelector('.ipp-workspace'), editor = host?.querySelector('[data-ipp-editor]'), main = host?.querySelector('.ipp-main');
  if (!workspace || !editor || !main) return;
  const doc = host.ownerDocument, win = doc.defaultView;
  const hud = doc.createElement('div'); hud.className = 'es-hud'; hud.setAttribute('aria-hidden', 'true'); hud.innerHTML = '<span></span><b></b><i></i>';
  const hint = doc.createElement('p'); hint.className = 'es-hint';
  main.append(hud, hint);
  const rail = host.querySelector('.ipp-tool-rail'), light = doc.createElement('span'); light.className = 'es-light'; light.setAttribute('aria-hidden', 'true'); rail?.append(light);

  let inHand = 'exposure', drag = null, holdTimer = 0, peeking = false, hudTimer = 0;
  const rowOf = key => host.querySelector('[data-ipp-adjust-row="' + key + '"]');
  const rangeOf = key => host.querySelector('input[data-ipp-adjust="' + key + '"]');
  const nameOf = key => rowOf(key)?.querySelector('span')?.textContent?.trim() || '';
  const stageOn = () => doc.documentElement.dataset.uiViewport === 'wide';
  const colorOn = () => stageOn() && workspace.dataset.ippTool === 'color' && workspace.dataset.ippHasImage === 'true' && workspace.dataset.ippViewMode === 'edit';

  function paintHand() {
    for (const row of host.querySelectorAll('[data-ipp-adjust-row]')) row.toggleAttribute('data-es-in-hand', row.dataset.ippAdjustRow === inHand);
    const name = nameOf(inHand);
    hint.textContent = name ? say('Drag across the picture: ' + name + ' · hold still for the original', '그림 위에서 좌우로 끌기: ' + name + ' · 누르고 있으면 원본') : '';
  }
  function take(key) { if (key && rowOf(key)) { inHand = key; paintHand(); } }
  function showValue(key, value) {
    const range = rangeOf(key); if (!range) return;
    const min = Number(range.min) || -100, max = Number(range.max) || 100, span = Math.max(Math.abs(min), Math.abs(max)) || 100;
    hud.children[0].textContent = nameOf(key); hud.children[1].textContent = (value > 0 ? '+' : '') + value;
    hud.children[2].style.setProperty('--es-v', String(Math.max(-1, Math.min(1, value / span))));
    hud.dataset.shown = 'true';
  }
  function setValue(key, value, { settle = false } = {}) {
    const range = rangeOf(key); if (!range || range.disabled) return false;
    const min = Number(range.min), max = Number(range.max), step = Number(range.step) || 1;
    const next = Math.max(min, Math.min(max, Math.round(value / step) * step));
    if (String(next) !== range.value) { range.value = String(next); range.dispatchEvent(new win.Event('input', { bubbles: true })); }
    if (settle) range.dispatchEvent(new win.Event('change', { bubbles: true }));
    showValue(key, next); return true;
  }
  const view = mode => host.querySelector('[data-ipp-view="' + mode + '"]')?.click();
  function endPeek() { if (peeking) { peeking = false; view('edit'); workspace.removeAttribute('data-es-peek'); } }
  function finish() {
    win.clearTimeout(holdTimer);
    if (drag?.moved) setValue(inHand, Number(rangeOf(inHand)?.value) || 0, { settle: true });
    drag = null; endPeek(); delete hud.dataset.shown; workspace.removeAttribute('data-es-dragging');
  }

  // which word is in hand
  host.addEventListener('pointerdown', event => { const row = event.target.closest?.('[data-ipp-adjust-row]'); if (row) take(row.dataset.ippAdjustRow); }, { signal });
  host.addEventListener('focusin', event => { const row = event.target.closest?.('[data-ipp-adjust-row]'); if (row) take(row.dataset.ippAdjustRow); }, { signal });

  // the picture as the control
  editor.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || !colorOn() || peeking) return;
    if (event.target.closest?.('.ipp-review-histogram,button,input,select,a') || host.querySelector('[data-ipp-action="pan"][aria-pressed="true"]')) return;
    const range = rangeOf(inHand); if (!range || range.disabled) return;
    drag = { id: event.pointerId, x: event.clientX, start: Number(range.value) || 0, span: (Number(range.max) - Number(range.min)) || 200, moved: false };
    holdTimer = win.setTimeout(() => { if (drag && !drag.moved && colorOn()) { peeking = true; workspace.setAttribute('data-es-peek', 'true'); view('original'); } }, HOLD_MS);
  }, { signal });
  doc.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id || peeking) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < SLOP) return;
    if (!drag.moved) { drag.moved = true; win.clearTimeout(holdTimer); workspace.setAttribute('data-es-dragging', 'true'); }
    // The whole range over about 600 px of travel.
    setValue(inHand, drag.start + dx * drag.span / 600);
  }, { signal });
  doc.addEventListener('pointerup', event => { if (drag && event.pointerId === drag.id) finish(); }, { signal });
  doc.addEventListener('pointercancel', event => { if (drag && event.pointerId === drag.id) finish(); }, { signal });
  win.addEventListener('blur', finish, { signal });
  // Shift + wheel nudges the adjustment in hand (the plain wheel keeps zooming the picture).
  editor.addEventListener('wheel', event => {
    if (!event.shiftKey || !colorOn()) return;
    const range = rangeOf(inHand); if (!range || range.disabled) return;
    event.preventDefault(); event.stopPropagation();
    const step = (Number(range.step) || 1) * (Math.abs(Number(range.max) - Number(range.min)) > 50 ? 2 : 1), delta = (event.deltaY || event.deltaX) < 0 ? step : -step;
    setValue(inHand, (Number(range.value) || 0) + delta, { settle: true });
    win.clearTimeout(hudTimer); hudTimer = win.setTimeout(() => { if (!drag) delete hud.dataset.shown; }, 700);
  }, { capture: true, passive: false, signal });

  // the light under the chosen tool
  function moveLight() {
    const chosen = rail?.querySelector('.ipp-tool[aria-pressed="true"]');
    if (!chosen || !stageOn()) { light.style.opacity = '0'; return; }
    light.style.opacity = '1'; light.style.left = chosen.offsetLeft + 'px'; light.style.width = chosen.offsetWidth + 'px';
  }
  const Observer = win.MutationObserver;
  if (Observer) {
    const observer = new Observer(() => { moveLight(); if (!colorOn()) { delete hud.dataset.shown; } });
    observer.observe(workspace, { attributes: true, attributeFilter: ['data-ipp-tool', 'data-ipp-has-image'] });
    // The adjustment words are written when the editor is ready.
    const words = host.querySelector('[data-ipp-adjustments]');
    const wordsObserver = new Observer(() => { if (words.querySelector('[data-ipp-adjust-row]') && !words.querySelector('[data-es-in-hand]')) paintHand(); });
    if (words) wordsObserver.observe(words, { childList: true, subtree: true });
    signal?.addEventListener('abort', () => { observer.disconnect(); wordsObserver.disconnect(); win.clearTimeout(holdTimer); win.clearTimeout(hudTimer); });
  }
  // where the picture's right edge is: the words (and the faint histogram) stand right beside it, not at the screen's edge
  function place() {
    const editor = host.querySelector('[data-ipp-editor]'), main = host.querySelector('.ipp-main');
    const size = host.querySelector('[data-ipp-output-dimensions]')?.textContent.match(/(\d+)\D+(\d+)/);
    if (!editor || !main || !size || !stageOn() || !editor.offsetWidth) { workspace.style.removeProperty('--es-words-l'); return; }
    const aspect = Number(size[1]) / Number(size[2]) || 1, pad = 16;
    const width = Math.min(editor.offsetWidth - pad * 2, (editor.offsetHeight - pad * 2) * aspect), height = width / aspect;
    const column = 254, gap = 44, edge = editor.offsetLeft + editor.offsetWidth / 2 + width / 2;
    const left = Math.max(editor.offsetLeft, Math.min(edge + gap, main.clientWidth - 36 - column));
    workspace.style.setProperty('--es-words-l', Math.round(left) + 'px');
    workspace.style.setProperty('--es-hist-l', Math.round(left - editor.offsetLeft + 18) + 'px');
    workspace.style.setProperty('--es-hist-b', Math.round((editor.offsetHeight - height) / 2) + 'px');
  }
  const sizeText = host.querySelector('[data-ipp-output-dimensions]');
  if (Observer && sizeText) { const sizeObserver = new Observer(place); sizeObserver.observe(sizeText, { childList: true, characterData: true, subtree: true }); signal?.addEventListener('abort', () => sizeObserver.disconnect()); }
  if (Observer) { const toolObserver = new Observer(() => win.setTimeout(place, 0)); toolObserver.observe(workspace, { attributes: true, attributeFilter: ['data-ipp-tool', 'data-ipp-has-image'] }); signal?.addEventListener('abort', () => toolObserver.disconnect()); }
  if (win.ResizeObserver) { const resizeObserver = new win.ResizeObserver(place); const editor = host.querySelector('[data-ipp-editor]'); if (editor) resizeObserver.observe(editor); signal?.addEventListener('abort', () => resizeObserver.disconnect()); }
  win.addEventListener('resize', () => { moveLight(); place(); }, { signal });
  paintHand(); win.requestAnimationFrame?.(moveLight); win.setTimeout(() => { moveLight(); place(); }, 400);
}
