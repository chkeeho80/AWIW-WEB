const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const iconName = view => view.active && !['disconnected','failed'].includes(view.state) ? 'rotate-ccw' : view.state === 'complete' ? 'check' : view.state === 'failed' ? 'x' : view.state === 'ready' ? 'play' : 'sliders-horizontal';
const duration = ms => { const seconds = Math.floor(ms / 1000); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2,'0')}`; };

// Only presentation is shared. Each composer owns its job, actions and readiness.
// Attribute and action markup is supplied by the application's own renderers.
export function renderComposerExecution({label, className='', attributes='', titleAttributes='', detailAttributes='', markerAttributes='', elapsedAttributes='', progressAttributes='', actions='', statusNotices=''} = {}) {
  return `<footer class="composer-execution creation-dock ${escape(className)}" data-composer-execution data-state="blocked" data-active="false" aria-label="${escape(label)}" ${attributes}>
    <div class="creation-dock-status"><span class="composer-execution-marker" data-composer-marker aria-hidden="true" ${markerAttributes}><img class="icon" src="/public/icons/sliders-horizontal.svg" alt="" width="18" height="18"></span><div class="composer-execution-copy"><div class="composer-execution-heading"><span data-composer-title role="status" aria-live="polite" ${titleAttributes}></span><span data-composer-elapsed hidden ${elapsedAttributes}></span></div><span data-composer-detail hidden ${detailAttributes}></span>${statusNotices}</div></div>
    <div class="composer-execution-progress" data-composer-progress hidden ${progressAttributes}><progress></progress><span data-composer-measurement></span></div>
    <div class="composer-execution-actions">${actions}</div>
  </footer>`;
}

export function paintComposerExecution(host, {state='blocked', active=false, title='', detail='', value=null, max=null, elapsedMs=null, progressLabel='', elapsedLabel=''} = {}) {
  const dock = host?.matches?.('[data-composer-execution]') ? host : host?.querySelector('[data-composer-execution]');
  if (!dock) return;
  dock.dataset.state = state;
  dock.dataset.active = String(active && !['disconnected','failed'].includes(state));
  for (const [selector, content] of [['[data-composer-title]',title],['[data-composer-detail]',detail]]) {
    const node = dock.querySelector(selector); if (node && node.textContent !== content) node.textContent = content;
    if (node) node.title = content;
  }
  // With nothing to say the status steps aside, as when ComfyUI is off and the line under the composer says so.
  dock.toggleAttribute('data-quiet', !active && !title && !detail);
  const detailNode = dock.querySelector('[data-composer-detail]');
  if (detailNode) detailNode.hidden = !detail || detail === title;
  const marker = dock.querySelector('[data-composer-marker]'), name = iconName({state,active});
  if (marker?.dataset.icon !== name) { marker.dataset.icon = name; marker.querySelector('img').src = `/public/icons/${name}.svg`; }
  const elapsed = dock.querySelector('[data-composer-elapsed]');
  elapsed.hidden = !Number.isFinite(elapsedMs) || elapsedMs < 0;
  if (!elapsed.hidden) elapsed.textContent = `${elapsedLabel ? elapsedLabel+' ' : ''}${duration(elapsedMs)}`;
  const slot = dock.querySelector('[data-composer-progress]'), gauge = slot.querySelector('progress');
  slot.hidden = !active;
  gauge.setAttribute('aria-label',progressLabel || title || labelFallback(dock));
  const measured = active && state !== 'disconnected' && Number.isFinite(value) && Number.isFinite(max) && max > 0 && value >= 0;
  if (measured) { gauge.max = max; gauge.value = Math.min(value,max); }
  else { gauge.removeAttribute('value'); gauge.removeAttribute('max'); }
  dock.querySelector('[data-composer-measurement]').textContent = measured ? `${Math.floor(Math.min(value,max) / max * 100)}%` : '';
}
const labelFallback = dock => dock.getAttribute('aria-label') || '';
