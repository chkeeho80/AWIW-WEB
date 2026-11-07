import { t } from './i18n.js';
import './locales/composer-video-ai.js';
import { createVideoIdeasAssistant } from './video-ideas.js';
import { createVideoPromptAssistant, restoreVideoPromptAssistance } from './composer-video-prompt.js';
import { renderIcon } from './icons.js';

const tr = (key, values) => t(`composerVideoAI.${key}`, values);
let nextPanelId = 0;

// Planning and revision share one surface. Previously started native jobs can still finish.
export function createVideoAIAssistant({ fetcher, storage, escapeHtml, getContext = () => ({}), applyPrompt,
  onBusyChange = () => {}, openSetup, openModels, pollMs } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])));
  let host, controller, opened = false, syncing = false, ideas, recovery;
  const context = () => getContext() || {};
  const busyMode = () => ideas?.busy() ? 'ideas' : recovery?.busy() ? 'recovery' : '';
  const busy = () => Boolean(busyMode());
  const changed = () => { sync(); onBusyChange(); };
  const shared = { fetcher, storage, escapeHtml: esc, applyPrompt, onBusyChange: changed, pollMs, embedded: true };
  ideas = createVideoIdeasAssistant({ ...shared, openSetup, getContext: () => {
    const value = context();
    return { ...value, duration: value.durationSeconds, includeAudio: value.includeAudio === true, disabled: Boolean(value.disabled || recovery?.busy()) };
  } });
  let saved;
  try { saved = JSON.parse(storage?.getItem('awiw.composer.video.prompt-assist.v1') || 'null'); } catch {}
  if (restoreVideoPromptAssistance(saved).run) recovery = createVideoPromptAssistant({ ...shared, openModels, getContext: () => {
    const value = context();
    return { ...value, includeAudio: value.includeAudio === true, disabled: Boolean(value.disabled || ideas?.busy()) };
  } });

  function paint() {
    const panel = host?.querySelector('[data-cvai-panel]'); if (!panel) return;
    const value = context(), duration = Number(value.durationSeconds);
    panel.querySelector('[data-cvai-title]').textContent = tr('title');
    panel.querySelector('[data-cvai-panel-title]').textContent = tr('title');
    panel.querySelector('[data-cvai-trigger]').setAttribute('aria-expanded', String(opened));
    const label = panel.querySelector('[data-cvai-context]');
    const first = value.mode === 'reference' ? tr('referenceVideo', { count: Array.isArray(value.referenceSourceIds) ? value.referenceSourceIds.length : 0 }) : value.mode === 'image' ? value.sourceName || tr('noImage') : tr('textVideo');
    const source=value.lastSourceId?[first,value.lastSourceName||tr('endingFrame')].join(' → '):first;
    label.textContent = [source, ...(Number.isFinite(duration) && duration > 0 ? [tr('duration', { seconds: Number(duration.toFixed(2)) })] : []), tr(value.includeAudio === true ? 'audioOn' : 'audioOff')].join(' · ');
    label.title = label.textContent;
    if (value.mode === 'reference' && Array.isArray(value.referenceNames)) label.title += ' · ' + value.referenceNames.map((name, index) => `<Picture ${index + 1}> ${name}`).join(' · ');
    const status = panel.querySelector('[data-cvai-busy]'), running = busyMode();
    status.hidden = !running; status.textContent = running ? tr(running === 'ideas' ? 'planning' : 'recovering') : '';
    const heading = panel.querySelector('[data-cvai-recovery-title]'); if (heading) heading.textContent = tr('recovery');
  }
  function sync() {
    if (!host || syncing) return;
    syncing = true;
    try { paint(); ideas.setVisible(opened); recovery?.setVisible(opened); }
    finally { syncing = false; }
  }
  function close({ focus = false } = {}) {
    const panel = host?.querySelector('[data-cvai-panel]'); if (!panel?.open) return;
    panel.open = false; opened = false; sync();
    if (focus) panel.querySelector('[data-cvai-trigger]')?.focus({ preventScroll: true });
  }
  function mount(element) {
    unmount(); ideas.setVisible(false); recovery?.setVisible(false);
    host = element?.matches?.('[data-cv-ai-assistant]') ? element : element?.querySelector('[data-cv-ai-assistant]');
    if (!host) return;
    controller = new AbortController(); const signal = controller.signal;
    const panelId = 'video-ai-panel-' + ++nextPanelId;
    host.innerHTML = `<details class="cv-ai-assistant" data-cvai-panel><summary class="cv-ai-trigger" data-cvai-trigger aria-label="${esc(tr('title'))}" title="${esc(tr('title'))}" aria-controls="${panelId}" aria-expanded="false">${renderIcon('sparkles', { size: 16 })}<span class="sr-only" data-cvai-title>${esc(tr('title'))}</span><span class="cv-ai-busy" data-cvai-busy role="status" hidden></span></summary>
      <div class="cv-ai-body" id="${panelId}" role="region" aria-label="${esc(tr('title'))}"><header class="cv-ai-panel-header"><h3 data-cvai-panel-title>${esc(tr('title'))}</h3><button type="button" class="button composer-control-bare" data-cvai-close aria-label="${esc(tr('close'))}" title="${esc(tr('close'))}">${renderIcon('x', { size: 16 })}</button></header><p class="cv-ai-context" data-cvai-context></p><div data-cv-video-ideas></div>${recovery ? `<section class="cv-ai-recovery"><h4 data-cvai-recovery-title>${esc(tr('recovery'))}</h4><div data-cv-prompt-assist></div></section>` : ''}</div></details>`;
    host.addEventListener('toggle', event => { if (!event.target.matches?.('[data-cvai-panel]')) return; opened = event.target.open; sync(); }, { signal, capture: true });
    host.addEventListener('click', event => { if (event.target.closest?.('[data-cvai-close]')) close({ focus: true }); }, { signal });
    host.addEventListener('keydown', event => { if (event.key === 'Escape' && opened) { event.preventDefault(); event.stopPropagation(); close({ focus: true }); } }, { signal });
    host.ownerDocument.addEventListener('pointerdown', event => { const panel = host?.querySelector('[data-cvai-panel]'); if (opened && panel && !panel.contains(event.target)) close(); }, { signal });
    // A recovery surface can review/cancel its old job but cannot start another native job.
    host.addEventListener('click', event => { if (event.target.closest?.('[data-cvp-action=generate]')) event.stopImmediatePropagation(); }, { signal });
    ideas.mount(host); recovery?.mount(host); sync();
  }
  function unmount() {
    controller?.abort(); controller = undefined; ideas.unmount(); recovery?.unmount(); host = undefined; opened = false; syncing = false;
  }
  return { mount, unmount, sync, busy, busyMode, refresh:()=>ideas.refresh() };
}
