// AI editing as one stage (edit-ai-stage.css): the small moving parts the stylesheet cannot do alone.
// The editor redraws its controls often, so everything added here lives in the layout (which stays) and is
// measured again whenever the controls change.
import { getLocale } from '../shared/i18n.js';
import { logicalRect, logicalViewport } from './ui-geometry.js';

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
    // Every box in the page's own pixels: large screens zoom the whole page and a bounding box comes back multiplied by it.
    const frame = logicalRect(layout), picture = logicalRect(stage), panel = logicalRect(host.querySelector('.ie-canvas-panel'));
    const left = Math.min(picture.right - frame.left + 44, frame.width - 36 - 254);
    workspace.style.setProperty('--ea-words-l', Math.round(left) + 'px');
    workspace.style.setProperty('--ea-sheet-l', Math.round(Math.min(frame.left + left, logicalViewport(win).width - 24 - 420)) + 'px');
    workspace.style.setProperty('--ea-pic-t', Math.max(0, Math.round(picture.top - panel.top)) + 'px');
    workspace.style.setProperty('--ea-pic-b', Math.max(0, Math.round(panel.bottom - picture.bottom)) + 'px');
    // the words never run onto the prints under them: past that they scroll
    const column = host.querySelector('.ie-selection-toolbar'), prints = host.querySelector('.ie-results');
    if (column && prints && prints.offsetHeight) workspace.style.setProperty('--ea-col-max', Math.max(120, Math.round(logicalRect(prints).top - logicalRect(column).top - 14)) + 'px');
    const cards = host.querySelector('.ie-method-cards');
    const all = [...(cards?.querySelectorAll('.ie-method-card') || [])];
    const operations = all.filter(card => win.getComputedStyle(card).order === '0'), extras = all.filter(card => !operations.includes(card));
    if (cards && operations.length) {
      const last = operations.at(-1);
      workspace.style.setProperty('--ea-ops-w', Math.round(last.offsetLeft + last.offsetWidth + 18) + 'px');
      const chosen = operations.find(card => card.getAttribute('aria-pressed') === 'true');
      if (chosen) {
        const box = logicalRect(chosen);
        light.style.opacity = '1'; light.style.left = Math.round(box.left - frame.left) + 'px'; light.style.width = Math.round(box.width) + 'px'; light.style.top = Math.round(box.bottom - frame.top - 3) + 'px';
      } else light.style.opacity = '0';
    }
    const shown = extras.filter(card => card.offsetWidth), last = shown.at(-1);
    workspace.style.setProperty('--ea-extras-w', (last ? Math.round(last.offsetLeft + last.offsetWidth) : -16) + 'px');
    // the work's save marks stand by the work's name at the top, not by the prints
    const marks = host.querySelector('.ie-results [data-ie-work-save]'), pill = doc.querySelector('.cwb-work');
    if (marks) { layout.querySelector(':scope > [data-ie-work-save]')?.remove(); layout.append(marks); }
    if (pill) { const box = logicalRect(pill); workspace.style.setProperty('--ea-save-l', Math.round(box.right - frame.left + 8) + 'px'); workspace.style.setProperty('--ea-save-t', Math.round(box.top - frame.top + (box.height - 28) / 2) + 'px'); }
    // the quiet line: when its two halves would meet, the right half says less
    const setup = host.querySelector('.ie-dock-setup');
    if (setup && setup.offsetWidth) {
      // the way of editing is as wide as its own name, not as the longest name in its list
      const way = setup.querySelector('select[data-ie-field="editEngine"]'), name = way?.selectedOptions[0]?.textContent.trim();
      if (way && name && !win.CSS?.supports?.('field-sizing', 'content')) { ruler.style.font = win.getComputedStyle(way).font; ruler.textContent = name; way.style.width = Math.ceil(logicalRect(ruler).width) + 44 + 'px'; }
      delete workspace.dataset.eaTight;
      const gap = () => setup.getBoundingClientRect().left - edge;
      const edge = Math.max(more.getBoundingClientRect().right, ...[...(cards?.querySelectorAll('.ie-method-card') || [])].filter(card => card.offsetWidth && !operations.includes(card)).map(card => card.getBoundingClientRect().right));
      if (gap() < 28) { workspace.dataset.eaTight = '1'; if (gap() < 28) workspace.dataset.eaTight = '2'; if (gap() < 28) workspace.dataset.eaTight = '3'; }
    }
    // an attached reference picture shows as a small print in front of its word
    const attached = host.querySelector('.ie-reference-attached'), word = all.find(card => card.dataset.value === 'reference-settings');
    if (attached && word) {
      workspace.dataset.eaRef = 'true';
      const box = logicalRect(word);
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
    // one line above the sentence is where the stage speaks
    const guide = host.querySelector('[data-ie-guidance]'), seeing = guide?.querySelector('.ie-guidance')?.dataset.ieGuidanceState, resting = over > 0;
    const busy = !resting && ['loading', 'analyzing'].includes(seeing) ? guide.querySelector('.ie-guidance-summary')?.textContent.trim() || '' : '';
    const refusal = !resting && asked ? guide?.querySelector('.ie-guidance-error,.ie-guidance-note')?.textContent.trim() || '' : '';
    const told = speak(busy, refusal), key = told && (told.text || told.acts.length) ? told.text + '|' + told.acts.map(act => act.label + (act.off ? '-' : '')).join('|') : '';
    if ((note.dataset.key || '') !== key) {
      note.dataset.key = key; note.replaceChildren();
      if (key) {
        if (told.text) { const text = make('span', 'ea-voice-text'); text.textContent = told.text; note.append(text); }
        for (const act of told.acts) { const word = make('button', 'ea-voice-act'); word.type = 'button'; word.textContent = act.label; word.disabled = Boolean(act.off); word.addEventListener('click', act.run, { signal }); note.append(word); }
      }
    }
    workspace.style.setProperty('--ea-voice-up', resting ? '26px' : '0px');
    if (key) over += note.offsetHeight + 4;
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
    if (!stageOn()) {
      for (const added of host.querySelectorAll('.ea-back,.ea-guides,.ea-guide-title')) added.remove();
      const moved = host.querySelector('.ie-selection-toolbar .ie-guide-section[data-ie-guide-dialog]');
      if (moved) host.querySelector('[data-ie-dialog="selection-guide"] .ie-dialog-body')?.append(moved);
      return;
    }
    // the optional structure guide of a painted area lives in the column too, not in a window
    const loose = host.querySelector('[data-ie-dialog="selection-guide"] .ie-guide-section'), door = host.querySelector('.ie-selection-toolbar .ie-selection-guide-button');
    if (loose && door) door.after(loose);
    const section = host.querySelector('.ie-selection-toolbar .ie-guide-section[data-ie-guide-kind]');
    if (!section || section.querySelector('.ea-guides')) return;
    if (section.dataset.ieGuideKind === 'guided') {
      const back = make('button', 'ea-back'); back.type = 'button'; back.textContent = say('Back to painting an area', '칠해서 고치기로 돌아가기');
      back.addEventListener('click', () => host.querySelector('.ie-method-card[data-ie-action="operation"][data-value="' + lastOperation + '"]')?.click(), { signal });
      section.prepend(back);
    } else {
      const title = make('p', 'ea-guide-title'); title.textContent = door?.querySelector('span')?.textContent.trim() || say('Structure guide', '구조 가이드');
      title.title = host.querySelector('[data-ie-dialog="selection-guide"] .ie-selection-guide-help')?.textContent.trim() || ''; section.prepend(title);
    }
    const select = section.querySelector('[data-ie-field="guideMode"],[data-ie-field="selectionGuide"]'); if (!select) return;
    const list = make('div', 'ea-guides'); list.setAttribute('role', 'group'); list.setAttribute('aria-label', select.closest('label')?.querySelector('span')?.textContent || '');
    for (const option of select.options) {
      const parts = option.textContent.split(' · '), word = make('button', 'ea-guide'); word.type = 'button';
      word.textContent = parts[0]; word.title = option.textContent; word.disabled = select.disabled;
      word.setAttribute('aria-pressed', String(option.selected)); if (parts.length > 2 || (parts.length > 1 && parts.at(-1).trim().includes(' '))) word.dataset.away = 'true';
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
  // nothing opens a window here. The settings of the way of editing are words on the quiet line; what the stage
  // has to say (help, the reference picture's ways in, a way of editing that is not ready, memory that is short)
  // is said in one line above the sentence, with the words that act on it.
  let voice = '';
  const press = selector => () => { voice = ''; host.querySelector(selector)?.click(); win.setTimeout(refresh, 0); };
  function speak(busy, refusal) {
    if (busy) return { text: busy, acts: [] };
    if (voice === 'help') {
      const text = [...host.querySelectorAll('[data-ie-dialog="editing-help"] .ie-operation-help > p:not([data-ie-engine])')].map(line => line.textContent.trim()).filter(Boolean).join(' ');
      if (text) return { text, acts: [] };
    }
    if (voice === 'guide') {
      const text = [...host.querySelectorAll('[data-ie-dialog="guide-settings"] .ie-guide-help-content > p')].map(line => line.textContent.trim()).filter(Boolean).join(' ');
      if (text) return { text, acts: [] };
    }
    if (voice === 'ref') {
      const sheet = '[data-ie-dialog="reference-settings"] ', pick = host.querySelector(sheet + '[data-ie-action="reference-assets"]'), file = host.querySelector(sheet + '[data-ie-field="referenceFile"]');
      const attached = host.querySelector('.ie-reference-attached'), out = host.querySelector('[data-ie-action="remove-reference"]');
      if (pick || file) return { text: attached ? attached.textContent.trim() : host.querySelector(sheet + '.ie-reference-content > p')?.textContent.trim() || '', acts: [
        { label: attached ? say('Another from assets', '자산에서 다른 것') : say('Choose from assets', '자산에서 고르기'), off: !pick || pick.disabled, run: press(sheet + '[data-ie-action="reference-assets"]') },
        { label: say('From a file', '파일에서'), off: !file || file.disabled, run: press(sheet + '[data-ie-field="referenceFile"]') },
        ...(out ? [{ label: say('Take it out', '빼기'), off: out.disabled, run: press('[data-ie-action="remove-reference"]') }] : []),
      ] };
    }
    if (refusal) return { text: refusal, acts: [] };
    const engine = '[data-ie-dialog="engine-settings"] ', ready = host.querySelector('.ie-dock-setup .ie-model-readiness');
    if (ready && ready.dataset.ready === 'false') {
      const text = [...host.querySelectorAll(engine + ':is([data-ie-native-status],[data-ie-reference-status],[data-ie-flux3-status],[data-ie-moss-status],.ie-help)')].map(line => line.textContent.trim()).filter(Boolean).join(' ') || ready.title || ready.textContent.trim();
      const acts = [...host.querySelectorAll(engine + '.ie-control-actions .button[data-ie-action]')].filter(button => button.dataset.ieAction !== 'reset-steps').map(button => ({ label: button.textContent.trim() || button.getAttribute('aria-label') || '', off: button.disabled, run: press(engine + '[data-ie-action="' + button.dataset.ieAction + '"]' + (button.dataset.value ? '[data-value="' + button.dataset.value + '"]' : '')) }));
      return { text, acts: acts.filter(act => act.label && !act.off) };
    }
    const memory = host.querySelector('.ie-memory-compact'), sheet = '[data-ie-dialog="memory-settings"] ';
    if (memory && ['caution', 'blocked'].includes(memory.dataset.status)) {
      const lines = [host.querySelector(sheet + '[data-ie-memory-status]'), ...host.querySelectorAll(sheet + '.ie-memory-issues li')].map(line => line?.textContent.trim()).filter(Boolean);
      const free = host.querySelector(sheet + '[data-ie-action="release-models"]');
      return { text: [...new Set(lines)].join(' '), acts: [
        ...(free && !free.disabled ? [{ label: free.textContent.trim(), run: press(sheet + '[data-ie-action="release-models"]') }] : []),
        { label: say('Check again', '다시 확인'), run: press(sheet + '[data-ie-action="check-resources"]') },
      ] };
    }
    const pinned = host.querySelector(engine + '[data-ie-action="moss-current-models"]');
    if (pinned) return { text: pinned.previousElementSibling?.textContent.trim() || '', acts: [{ label: pinned.textContent.trim(), off: pinned.disabled, run: press(engine + '[data-ie-action="moss-current-models"]') }] };
    return null;
  }
  host.addEventListener('click', event => {
    if (!stageOn()) return;
    const dot = event.target.closest?.('.ie-dock-setup .ie-model-readiness');
    if (dot) { host.querySelector('[data-ie-dialog="engine-settings"] [data-ie-action="refresh"]')?.click(); return; }
    const target = event.target.closest?.('[data-ie-action]'); if (!target || target.closest('dialog')) return;
    const name = target.dataset.ieAction, value = target.dataset.value;
    if (name === 'open-dialog' && value === 'reference-settings') voice = voice === 'ref' ? '' : 'ref';
    else if (name === 'open-dialog' && value === 'editing-help') voice = voice === 'help' ? '' : 'help';
    else if (name === 'open-dialog' && value === 'guide-settings') voice = voice === 'guide' ? '' : 'guide';
    else if (name === 'memory-settings') host.querySelector('[data-ie-dialog="memory-settings"] [data-ie-action="check-resources"]')?.click();
    else return;
    event.stopPropagation(); event.preventDefault(); win.setTimeout(refresh, 0);
  }, { signal, capture: true });
  doc.addEventListener('pointerdown', event => {
    if (!voice || note.contains(event.target) || event.target.closest?.('[data-value="reference-settings"],[data-value="editing-help"],[data-value="guide-settings"]')) return;
    voice = ''; win.setTimeout(refresh, 0);
  }, { signal, capture: true });
  doc.addEventListener('keydown', event => { if (voice && event.key === 'Escape') { voice = ''; win.setTimeout(refresh, 0); } }, { signal });
  const setting = field => host.querySelector('[data-ie-dialog="engine-settings"] [data-ie-field="' + field + '"]');
  function settings() {
    const dock = host.querySelector('.ie-dock-setup'), sheet = host.querySelector('[data-ie-dialog="engine-settings"]');
    if (!stageOn()) { host.querySelector('.ea-set')?.remove(); return; }
    if (!dock || !sheet) return;
    const fields = [...sheet.querySelectorAll('input[data-ie-field]')].filter(field => field.type === 'number' || field.type === 'checkbox');
    const reset = sheet.querySelector('[data-ie-action="reset-steps"]'), resettable = Boolean(reset && !reset.disabled);
    const key = fields.map(field => field.dataset.ieField + (field.type === 'checkbox' ? field.checked : '') + field.disabled).join('|') + '|' + resettable;
    let box = dock.querySelector('.ea-set');
    if (!box) { box = make('div', 'ea-set'); const model = dock.querySelector('.ie-editing-model'); if (model) model.after(box); else dock.prepend(box); }
    if (box.dataset.key !== key) {
      box.dataset.key = key; box.replaceChildren();
      for (const field of fields) {
        const id = field.dataset.ieField, name = field.closest('label')?.textContent.trim() || '';
        if (field.type === 'checkbox') {
          const word = make('button', 'ea-set-word'); word.type = 'button'; word.title = name; word.disabled = field.disabled; word.setAttribute('aria-pressed', String(field.checked));
          word.textContent = id === 'seedRandom' ? (field.checked ? say('new seed', '새 시드') : say('fixed seed', '고정 시드')) : name;
          word.addEventListener('click', () => setting(id)?.click(), { signal }); box.append(word); continue;
        }
        const label = make('label', 'ea-set-num'), input = make('input', ''); label.title = name; input.type = 'number'; input.dataset.eaField = id; input.setAttribute('aria-label', name);
        for (const limit of ['min', 'max', 'step']) if (field.getAttribute(limit) !== null) input.setAttribute(limit, field.getAttribute(limit));
        input.disabled = field.disabled;
        input.addEventListener('change', () => { const target = setting(id); if (!target) return; target.value = input.value; target.dispatchEvent(new win.Event('input', { bubbles: true })); }, { signal });
        input.addEventListener('input', () => { input.style.width = Math.max(1, input.value.length) + .6 + 'ch'; }, { signal });
        input.addEventListener('keydown', event => { if (event.key === 'Enter') input.blur(); }, { signal });
        const lead = id === 'steps' || id === 'seed' ? '' : id === 'controlStrength' ? say('strength', '강도') : name, unit = id === 'steps' ? say('steps', '스텝') : '';
        if (lead) { const before = make('span', ''); before.textContent = lead; label.append(before); }
        label.append(input);
        if (unit) { const after = make('span', ''); after.textContent = unit; label.append(after); }
        box.append(label);
      }
      if (resettable) { const word = make('button', 'ea-set-word'); word.type = 'button'; word.dataset.eaRole = 'reset'; word.textContent = say('default', '기본값'); word.title = reset.textContent.trim(); word.addEventListener('click', () => sheet.isConnected ? host.querySelector('[data-ie-dialog="engine-settings"] [data-ie-action="reset-steps"]')?.click() : null, { signal }); box.append(word); }
    }
    for (const input of box.querySelectorAll('input')) { const field = setting(input.dataset.eaField); if (!field || doc.activeElement === input) continue; if (input.value !== field.value) input.value = field.value; input.style.width = Math.max(1, input.value.length) + .6 + 'ch'; }
  }
  const refresh = () => { words(); guides(); refine(); settings(); lines(); place(); grow(); };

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
