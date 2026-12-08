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
  more.addEventListener('click', () => { win.setTimeout(() => { refresh(); if (workspace.dataset.eaMore) host.querySelector('[data-ie-field="scenePrompt"]')?.focus(); }, 0); }, { signal });
  const ruler = make('span', 'ea-ruler'); ruler.setAttribute('aria-hidden', 'true'); ruler.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;'; layout.append(ruler);
  const overlay = make('img', 'ea-map'); overlay.alt = ''; overlay.setAttribute('aria-hidden', 'true');
  let lastOperation = 'modify', looking = false, openedOnce = false, asked = false, shownArea = false;
  const note = make('p', 'ea-idea-note'); note.setAttribute('role', 'status'); layout.append(note);

  const stage = host.querySelector('[data-ie-stage]'), image = host.querySelector('[data-ie-image]');
  const canvas = () => host.querySelector('[data-ie-canvas]');
  const tool = () => host.querySelector('.ie-tools [aria-pressed="true"]')?.dataset.value || 'include';
  const size = () => host.querySelector('[data-ie-field="brushSize"]');

  function place() {
    if (!stageOn()) {
      // the three-column workbench of narrow windows keeps its own parts where they were
      const moved = layout.querySelector(':scope > [data-ie-work-save]'), home = host.querySelector('.ie-results-heading');
      if (moved && home) home.append(moved);
      host.querySelector('.ie-dock-setup select[data-ie-field="editEngine"]')?.style.removeProperty('width');
      delete workspace.dataset.eaTight;
    }
    if (!stageOn() || !stage || stage.hidden || !stage.offsetWidth) { workspace.style.removeProperty('--ea-words-l'); light.style.opacity = '0'; return; }
    const frame = layout.getBoundingClientRect(), picture = stage.getBoundingClientRect(), panel = host.querySelector('.ie-canvas-panel').getBoundingClientRect();
    const left = Math.min(picture.right - frame.left + 44, frame.width - 36 - 254);
    workspace.style.setProperty('--ea-words-l', Math.round(left) + 'px');
    workspace.style.setProperty('--ea-sheet-l', Math.round(Math.min(frame.left + left, win.innerWidth - 24 - 420)) + 'px');
    workspace.style.setProperty('--ea-pic-t', Math.max(0, Math.round(picture.top - panel.top)) + 'px');
    workspace.style.setProperty('--ea-pic-b', Math.max(0, Math.round(panel.bottom - picture.bottom)) + 'px');
    // the words never run onto the prints under them: past that they scroll
    const column = host.querySelector('.ie-selection-toolbar'), prints = host.querySelector('.ie-results');
    if (column && prints && prints.offsetHeight) workspace.style.setProperty('--ea-col-max', Math.max(120, Math.round(prints.getBoundingClientRect().top - column.getBoundingClientRect().top - 14)) + 'px');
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
    // the work's save marks stand by the work's name at the top, not by the prints
    const marks = host.querySelector('.ie-results [data-ie-work-save]'), pill = doc.querySelector('.cwb-work');
    if (marks) { layout.querySelector(':scope > [data-ie-work-save]')?.remove(); layout.append(marks); }
    if (pill) { const box = pill.getBoundingClientRect(); workspace.style.setProperty('--ea-save-l', Math.round(box.right - frame.left + 8) + 'px'); workspace.style.setProperty('--ea-save-t', Math.round(box.top - frame.top + (box.height - 28) / 2) + 'px'); }
    // the quiet line: when its two halves would meet, the right half says less
    const setup = host.querySelector('.ie-dock-setup');
    if (setup && setup.offsetWidth) {
      // the way of editing is as wide as its own name, not as the longest name in its list
      const way = setup.querySelector('select[data-ie-field="editEngine"]'), name = way?.selectedOptions[0]?.textContent.trim();
      if (way && name && !win.CSS?.supports?.('field-sizing', 'content')) { ruler.style.font = win.getComputedStyle(way).font; ruler.textContent = name; way.style.width = Math.ceil(ruler.getBoundingClientRect().width) + 44 + 'px'; }
      delete workspace.dataset.eaTight;
      const gap = () => setup.getBoundingClientRect().left - edge;
      const edge = Math.max(more.getBoundingClientRect().right, ...[...(cards?.querySelectorAll('.ie-method-card') || [])].filter(card => card.offsetWidth && !operations.includes(card)).map(card => card.getBoundingClientRect().right));
      if (gap() < 28) { workspace.dataset.eaTight = '1'; if (gap() < 28) workspace.dataset.eaTight = '2'; }
    }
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
    const verb = host.querySelector('.ie-method-card[data-ie-action="operation"][aria-pressed="true"]')?.dataset.value;
    if (mode !== 'guided' && verb) lastOperation = verb;
    const seeing = host.querySelector('.ie-guidance')?.dataset.ieGuidanceState, busy = ['loading', 'analyzing'].includes(seeing);
    if (busy) workspace.dataset.eaLooking = 'true'; else delete workspace.dataset.eaLooking;
    if (looking && !busy && seeing === 'error') host.querySelector('[data-ie-dialog="editing-ideas"]')?.showModal?.();
    looking = busy;
    const text = mode === 'moss' ? say('The whole picture:', '그림 전체를') : mode === 'guided' ? say('Following this picture’s structure:', '이 그림의 구도를 따라') : empty ? say('The painted place:', '칠한 곳을') : whole ? say('The whole picture:', '그림 전체를') : say('The painted place:', '칠한 곳을');
    const lit = mode !== 'mask' || !empty;
    workspace.style.setProperty('--ea-where', JSON.stringify(text));
    if (lit) workspace.dataset.eaHas = 'true'; else delete workspace.dataset.eaHas;
    const scene = host.querySelector('[data-ie-field="scenePrompt"]');
    if (scene?.value.trim()) more.dataset.filled = 'true'; else delete more.dataset.filled;
    if (!openedOnce && scene) { openedOnce = true; if (scene.value.trim()) workspace.dataset.eaMore = 'true'; }
    workspace.style.setProperty('--ea-scene', JSON.stringify(say('Scene', '장면')));
    workspace.style.setProperty('--ea-english', JSON.stringify(say('In English', '영문')));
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
  function lines() {
    if (!stageOn()) { workspace.style.removeProperty('--ea-extra'); workspace.style.removeProperty('--ea-over'); return; }
    let extra = 0, over = 0;
    const scene = host.querySelector('.ie-scene'), assist = host.querySelector('[data-ie-prompt-assistance]');
    if (workspace.dataset.eaMore && scene && assist) {
      const box = scene.querySelector('textarea');
      if (box) { box.style.height = '30px'; box.style.height = Math.min(78, Math.max(30, box.scrollHeight + 1)) + 'px'; }
      for (const english of assist.querySelectorAll('.ie-prepared-preview textarea')) { english.style.height = '22px'; english.style.height = Math.min(62, Math.max(22, english.scrollHeight)) + 'px'; }
      const under = assist.offsetHeight;
      workspace.style.setProperty('--ea-assist-h', under + 'px');
      extra = scene.offsetHeight + under + 26;
    } else host.querySelector('.ie-scene textarea')?.style.removeProperty('height');
    const ideas = host.querySelector('[data-ie-idea-preview]');
    if (ideas && !ideas.hidden && ideas.childElementCount) {
      const guide = host.querySelector('[data-ie-guidance]'), summary = guide?.querySelector('.ie-guidance-summary')?.textContent.trim() || '';
      let line = ideas.querySelector('.ea-idea-say');
      if (!line) { line = make('p', 'ea-idea-say'); ideas.prepend(line); }
      if (line.dataset.summary !== summary) { line.dataset.summary = summary; line.textContent = summary; }
      over = 26;
    }
    // while the picture is being looked at, or when asking could not start, one quiet line says so in the same place
    const guide = host.querySelector('[data-ie-guidance]'), seeing = guide?.querySelector('.ie-guidance')?.dataset.ieGuidanceState;
    const said = over ? '' : ['loading', 'analyzing'].includes(seeing) ? guide.querySelector('.ie-guidance-summary')?.textContent.trim() || '' : asked ? guide?.querySelector('.ie-guidance-error,.ie-guidance-note')?.textContent.trim() || '' : '';
    if (note.textContent !== said) note.textContent = said;
    if (said) over = 26;
    workspace.style.setProperty('--ea-extra', extra + 'px'); workspace.style.setProperty('--ea-over', over + 'px');
  }
  host.addEventListener('input', event => { if (event.target?.dataset?.ieField === 'scenePrompt') { lines(); words(); } }, { signal });
  // an idea says why when the pointer rests on it
  host.addEventListener('pointerover', event => {
    const chip = event.target.closest?.('[data-ie-idea-preview] .ie-guidance-chip'), line = host.querySelector('.ea-idea-say');
    if (chip && line && chip.title) { line.textContent = chip.title; line.dataset.why = 'true'; }
    const map = event.target.closest?.('.ie-selection-toolbar [data-ie-guide-preview]');
    if (map && stage && stageOn()) { if (overlay.parentElement !== stage) stage.append(overlay); overlay.src = map.src; overlay.dataset.shown = 'true'; }
  }, { signal });
  host.addEventListener('pointerout', event => {
    const line = host.querySelector('.ea-idea-say');
    if (line && event.target.closest?.('[data-ie-idea-preview] .ie-guidance-chip')) { line.textContent = line.dataset.summary || ''; delete line.dataset.why; }
    if (event.target.closest?.('.ie-selection-toolbar [data-ie-guide-preview]')) delete overlay.dataset.shown;
  }, { signal });
  // "edit ideas" asks straight away: the picture is looked at and the ideas come to rest above the sentence
  host.addEventListener('click', event => {
    const word = event.target.closest?.('.ie-method-card[data-ie-action="editing-ideas"]'); if (!word || !stageOn()) return;
    const state = host.querySelector('.ie-guidance')?.dataset.ieGuidanceState, found = host.querySelector('[data-ie-guidance] .ie-guidance-recommendations');
    const ask = host.querySelector('[data-ie-dialog="editing-ideas"] [data-ie-action="analyze-guidance"]');
    if (found || state !== 'idle' || !ask || ask.disabled) return;
    event.stopPropagation(); event.preventDefault(); asked = true; ask.click();
  }, { signal, capture: true });

  // guided making: the kinds of guide are words, there is a way back, and the map can be laid over the picture
  function guides() {
    const section = host.querySelector('.ie-selection-toolbar .ie-guide-section[data-ie-guide-kind="guided"]');
    if (!stageOn()) { for (const added of host.querySelectorAll('.ea-back,.ea-guides')) added.remove(); return; }
    if (!section || section.querySelector('.ea-back')) return;
    const back = make('button', 'ea-back'); back.type = 'button'; back.textContent = say('Back to painting an area', '칠해서 고치기로 돌아가기');
    back.addEventListener('click', () => host.querySelector('.ie-method-card[data-ie-action="operation"][data-value="' + lastOperation + '"]')?.click(), { signal });
    section.prepend(back);
    const select = section.querySelector('[data-ie-field="guideMode"]'); if (!select) return;
    const list = make('div', 'ea-guides'); list.setAttribute('role', 'group'); list.setAttribute('aria-label', select.closest('label')?.querySelector('span')?.textContent || '');
    for (const option of select.options) {
      const parts = option.textContent.split(' · '), word = make('button', 'ea-guide'); word.type = 'button';
      word.textContent = parts[0]; word.title = option.textContent; word.disabled = select.disabled;
      word.setAttribute('aria-pressed', String(option.selected)); if (parts.length > 2) word.dataset.away = 'true';
      word.addEventListener('click', () => { if (select.value === option.value) return; select.value = option.value; select.dispatchEvent(new win.Event('change', { bubbles: true })); }, { signal });
      list.append(word);
    }
    select.closest('label')?.after(list);
  }
  // refining the painted area lives beside the brush: two thin lines instead of a window
  const real = field => host.querySelector('[data-ie-dialog="area-settings"] [data-ie-field="' + field + '"]');
  function refine() {
    const row = host.querySelector('.ie-selection-toolbar .ie-selection-row');
    if (!stageOn()) { host.querySelector('.ea-refine')?.remove(); return; }
    if (!row || !real('maskExpansion')) return;
    let box = row.querySelector('.ea-refine');
    if (!box) {
      box = make('div', 'ea-refine');
      for (const [field, label] of [['maskExpansion', say('Grow', '넓히기')], ['feather', say('Soften', '번짐')], ['contextPadding', say('Around', '주변 폭')]]) {
        const source = real(field); if (!source) continue;
        const line = make('label', 'ea-refine-line'), name = make('span', ''), range = make('input', ''), out = make('output', '');
        name.textContent = label; range.type = 'range'; range.dataset.eaField = field; range.min = source.min || '0'; range.max = source.max || '100'; range.step = source.step || '1'; range.value = source.value; out.textContent = source.value;
        line.title = source.closest('section')?.querySelector('p.muted')?.textContent || '';
        range.addEventListener('input', () => { out.textContent = range.value; const target = real(field); if (!target) return; target.value = range.value; target.dispatchEvent(new win.Event('input', { bubbles: true })); }, { signal });
        line.append(name, range, out); box.append(line);
      }
      const foot = make('div', 'ea-refine-foot'), auto = make('button', 'ea-refine-word'), show = make('button', 'ea-refine-word');
      auto.type = show.type = 'button'; auto.dataset.eaRole = 'auto'; show.dataset.eaRole = 'show';
      auto.textContent = say('Read surroundings by itself', '주변은 알아서 살피기'); show.textContent = say('Show the refined area', '다듬은 영역 보기');
      auto.addEventListener('click', () => real('contextAutomatic')?.click(), { signal });
      show.addEventListener('click', () => { shownArea = true; host.querySelector('[data-ie-dialog="area-settings"] [data-ie-action="preview-region"]')?.click(); }, { signal });
      const told = make('p', 'ea-refine-say'); told.setAttribute('role', 'status');
      foot.append(auto, show); box.append(foot, told); row.append(box);
    }
    for (const range of box.querySelectorAll('input[type="range"]')) { const source = real(range.dataset.eaField); if (source && range.disabled !== source.disabled) range.disabled = source.disabled; }
    const auto = box.querySelector('[data-ea-role="auto"]'), show = box.querySelector('[data-ea-role="show"]'), check = real('contextAutomatic'), preview = host.querySelector('[data-ie-dialog="area-settings"] [data-ie-action="preview-region"]');
    if (auto && check) { const on = String(check.checked); if (auto.getAttribute('aria-pressed') !== on) auto.setAttribute('aria-pressed', on); if (auto.disabled !== check.disabled) auto.disabled = check.disabled; }
    if (show && preview && show.disabled !== preview.disabled) show.disabled = preview.disabled;
    const status = host.querySelector('[data-ie-region-status]')?.textContent.trim() || '';
    const told = box.querySelector('.ea-refine-say'), saying = shownArea ? status : '';
    if (told && told.textContent !== saying) told.textContent = saying;
  }
  // the sheets: every number gets a thin line to drag, memory shows as two bars, and the long guidance waits behind one word
  let memoryOpen = false;
  function sheets() {
    if (!stageOn()) { for (const added of host.querySelectorAll('.ea-line-range,.ea-mem-more')) added.remove(); return; }
    for (const number of host.querySelectorAll('[data-ie-dialog="engine-settings"] label.field > input[type="number"][min][max]')) {
      if (!(Number(number.max) > Number(number.min)) || Number(number.max) > 1000) continue;
      let range = number.parentElement.querySelector('.ea-line-range');
      if (!range) {
        range = make('input', 'ea-line-range'); range.type = 'range'; range.min = number.min; range.max = number.max; range.step = number.step || '1'; range.tabIndex = -1; range.setAttribute('aria-hidden', 'true');
        range.addEventListener('input', () => { number.value = range.value; number.dispatchEvent(new win.Event('input', { bubbles: true })); }, { signal });
        number.addEventListener('input', () => { range.value = number.value; }, { signal });
        number.before(range);
      }
      if (doc.activeElement !== range && range.value !== number.value) range.value = number.value;
      if (range.disabled !== number.disabled) range.disabled = number.disabled;
    }
    const memory = host.querySelector('[data-ie-dialog="memory-settings"]'); if (!memory) return;
    for (const row of memory.querySelectorAll('.ie-memory-readings > div')) {
      const amounts = (row.querySelector('dd')?.textContent.match(/[\d.]+/g) || []).map(Number);
      const used = amounts.length >= 2 && amounts[1] > 0 ? String(Math.round(Math.min(1, Math.max(0, 1 - amounts[0] / amounts[1])) * 100)) : '';
      if (row.dataset.eaUsed !== used) { row.dataset.eaUsed = used; row.style.setProperty('--ea-used', (used || '0') + '%'); }
    }
    const guidance = memory.querySelector('.ie-memory-guidance');
    if (guidance && !memory.querySelector('.ea-mem-more')) {
      const word = make('button', 'ea-mem-more'); word.type = 'button'; word.textContent = say('How this is judged', '어떻게 판단하나요');
      word.setAttribute('aria-expanded', String(memoryOpen)); guidance.dataset.eaOpen = String(memoryOpen);
      word.addEventListener('click', () => { memoryOpen = !memoryOpen; word.setAttribute('aria-expanded', String(memoryOpen)); guidance.dataset.eaOpen = String(memoryOpen); }, { signal });
      guidance.before(word);
    }
  }
  const refresh = () => { words(); guides(); refine(); sheets(); lines(); place(); grow(); };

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
  if (win.ResizeObserver && stage) { const resize = new win.ResizeObserver(place); resize.observe(stage); resize.observe(layout); const pill = doc.querySelector('.cwb-work'); if (pill) resize.observe(pill); signal?.addEventListener('abort', () => resize.disconnect()); }
  win.addEventListener('resize', () => { place(); win.setTimeout(refresh, 80); }, { signal });
  refresh(); win.setTimeout(refresh, 400);
}
