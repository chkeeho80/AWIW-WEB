import { t } from './i18n.js';
import './locales/composer-video-ai.js';
import { createVideoIdeasAssistant } from './video-ideas.js';
import { createVideoPromptAssistant, restoreVideoPromptAssistance } from './composer-video-prompt.js';

const tr = (key, values) => t(`composerVideoAI.${key}`, values);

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
  function mount(element) {
    unmount(); ideas.setVisible(false); recovery?.setVisible(false);
    host = element?.matches?.('[data-cv-ai-assistant]') ? element : element?.querySelector('[data-cv-ai-assistant]');
    if (!host) return;
    controller = new AbortController(); const signal = controller.signal;
    host.innerHTML = `<details class="cv-ai-assistant" data-cvai-panel><summary><span data-cvai-title>${esc(tr('title'))}</span><span class="cv-ai-busy" data-cvai-busy role="status" hidden></span></summary>
      <div class="cv-ai-body"><p class="cv-ai-context" data-cvai-context></p><div data-cv-video-ideas></div>${recovery ? `<section class="cv-ai-recovery"><h4 data-cvai-recovery-title>${esc(tr('recovery'))}</h4><div data-cv-prompt-assist></div></section>` : ''}</div></details>`;
    host.addEventListener('toggle', event => { if (!event.target.matches?.('[data-cvai-panel]')) return; opened = event.target.open; sync(); }, { signal, capture: true });
    // A recovery surface can review/cancel its old job but cannot start another native job.
    host.addEventListener('click', event => { if (event.target.closest?.('[data-cvp-action=generate]')) event.stopImmediatePropagation(); }, { signal });
    ideas.mount(host); recovery?.mount(host); sync();
  }
  function unmount() {
    controller?.abort(); controller = undefined; ideas.unmount(); recovery?.unmount(); host = undefined; opened = false; syncing = false;
  }
  return { mount, unmount, sync, busy, busyMode, refresh:()=>ideas.refresh() };
}
