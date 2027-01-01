import { keepChoice } from './app-choices.js';
import { escapeHtml } from './html-escape.js';

const sectionLine = /^[ \t]*\[[^\[\]\r\n]+\][ \t]*$/;
const escape = escapeHtml;
const sectionKind = line => /chorus|hook|후렴|코러스/i.test(line) ? 'chorus' : /bridge|브리지/i.test(line) ? 'bridge' : /outro|ending|아웃트로/i.test(line) ? 'outro' : 'verse';
const INK_MS = 900;
const PREFERENCES = 'awiw.music.notebook';

export function readNotebookPreferences(storage = globalThis.localStorage) {
  try { const value = JSON.parse(storage?.getItem(PREFERENCES) || '{}'); return { font:value.font === 'plain' ? 'plain' : 'pen', sound:value.sound !== false }; }
  catch { return { font:'pen', sound:true }; }
}

// Pen sounds are made in code: a short filtered noise scratch per letter and a soft tap on a new line.
function createPenSound(view) {
  let context = null, last = 0;
  return kind => {
    const Audio = view?.AudioContext || view?.webkitAudioContext; if (!Audio) return;
    const time = view.performance.now(); if (kind !== 'line' && time - last < 35) return; last = time;
    try {
      context ||= new Audio(); if (context.state === 'suspended') void context.resume();
      const line = kind === 'line', duration = line ? .05 : .03 + Math.random() * .03;
      const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate), data = buffer.getChannelData(0);
      for (let index = 0; index < data.length; index++) data[index] = (Math.random() * 2 - 1) * Math.pow(1 - index / data.length, line ? 6 : 2);
      const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
      source.buffer = buffer; filter.type = 'bandpass'; filter.frequency.value = line ? 900 : 2600 + Math.random() * 1800; filter.Q.value = line ? 1.2 : .9;
      gain.gain.value = line ? .16 : .07 + Math.random() * .03;
      source.connect(filter).connect(gain).connect(context.destination); source.start();
    } catch { /* sound is decoration only */ }
  };
}

// The textarea remains the sole editor. The aria-hidden mirror paints the
// handwriting: section labels, and fresh letters that spread like ink. It never
// changes values, selection, input events or undo.
/** @param {{textarea?:HTMLTextAreaElement,highlight?:HTMLElement|null,notebook?:HTMLElement|null,isMotionReduced?:()=>boolean,storage?:Storage|null,signal?:AbortSignal}} options */
export function mountMusicLyricsEditor({ isMotionReduced = () => false, textarea, highlight, notebook = null, storage = globalThis.localStorage, signal } = {}) {
  if (!textarea || !highlight || textarea.tagName !== 'TEXTAREA') return { sync() {}, pen() {}, dispose() {} };
  const view = textarea.ownerDocument.defaultView, now = () => view.performance.now();
  const fonts=textarea.ownerDocument.fonts;
  if (fonts && view.FontFace && !Array.from(fonts).some(face=>face.family==='Nanum Pen Script')) {
    fonts.add(new view.FontFace('Nanum Pen Script',"url('/public/fonts/NanumPenScript-Regular.ttf')",{display:'swap'}));
    fonts.add(new view.FontFace('Kalam',"url('/public/fonts/Kalam-Regular.ttf')",{display:'swap',sizeAdjust:'72%',
      unicodeRange:'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2212'}));
  }
  let disposed = false, previousValue = '', previousHtml = null, previousWidth = null, stamps = [], inkTimer = 0, penNext = false, reveal = null;
  const preferences = readNotebookPreferences(storage), scratch = createPenSound(view);
  const attached = () => !disposed && textarea.isConnected && highlight.isConnected;
  const inking = () => !isMotionReduced();
  function scroll() {
    if (!attached()) return;
    highlight.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`;
  }
  function paintPreferences() {
    if (!notebook) return;
    notebook.dataset.font = preferences.font;
    for (const button of notebook.querySelectorAll('[data-cm-notebook-font]')) button.setAttribute('aria-pressed', String(button.dataset.cmNotebookFont === preferences.font));
    const sound = notebook.querySelector('[data-cm-notebook-sound]');
    if (sound) { sound.setAttribute('aria-pressed', String(preferences.sound)); sound.dataset.on = String(preferences.sound); }
  }
  function render() {
    if (!attached()) return;
    const value = textarea.value, shown = reveal ? value.slice(0, reveal.at) : value;
    highlight.classList.toggle('is-placeholder', value === '');
    let html;
    if (value === '') html = escape(textarea.placeholder || '');
    else {
      const time = now(), caret = labelCaret(); let fresh = false, index = 0; const lines = [];
      for (const line of shown.split('\n')) {
        if (sectionLine.test(line)) {
          // The textarea's own caret is drawn at the big handwriting size; on a small label it is hidden and drawn here instead.
          const at = caret !== null && caret >= index && caret <= index + line.length ? caret - index : -1;
          const text = at < 0 ? escape(line) : `${escape(line.slice(0, at))}<b class="cm-lyric-caret"></b>${escape(line.slice(at))}`;
          lines.push(`<span class="cm-lyric-section" data-kind="${sectionKind(line)}">${text}</span>`);
        }
        else {
          let out = '';
          for (let offset = 0; offset < line.length; offset++) {
            const char = line[offset], age = time - (stamps[index + offset] || 0);
            if (age < INK_MS) { fresh = true; out += `<i style="--cm-ink:${(-age / 1000).toFixed(3)}s">${escape(char)}</i>`; }
            else out += escape(char);
          }
          lines.push(out);
        }
        index += line.length + 1;
      }
      html = lines.join('\n');
      clearTimeout(inkTimer); if (fresh) inkTimer = setTimeout(render, 300);
    }
    if (html !== previousHtml) { highlight.innerHTML = html; previousHtml = html; }
    textarea.classList.toggle('is-caret-on-label', Boolean(highlight.querySelector('.cm-lyric-caret')));
  }
  // Where the caret stands when it is a plain caret (no selection) in the focused textarea; null otherwise.
  function labelCaret() {
    if (textarea.getRootNode().activeElement !== textarea || reveal) return null;
    const { selectionStart:start, selectionEnd:end } = textarea;
    return start === end ? start : null;
  }
  // The caret moved without the text changing (arrows, clicks, focus): repaint only when a label line is involved.
  function moved() {
    if (!attached()) return;
    const at = labelCaret(), value = textarea.value;
    const lineStart = at === null ? -1 : value.lastIndexOf('\n', at - 1) + 1, lineEnd = at === null ? -1 : (value.indexOf('\n', at) + 1 || value.length + 1) - 1;
    const onLabel = at !== null && sectionLine.test(value.slice(lineStart, lineEnd));
    if (onLabel || textarea.classList.contains('is-caret-on-label')) render();
  }
  function selectionMoved() { if (textarea.getRootNode().activeElement === textarea) moved(); }
  // Letters typed or written since the last look are stamped so they spread like fresh ink.
  function stamp(value) {
    let start = 0; while (start < previousValue.length && start < value.length && previousValue[start] === value[start]) start++;
    let end = 0; while (end < previousValue.length - start && end < value.length - start && previousValue[previousValue.length - 1 - end] === value[value.length - 1 - end]) end++;
    const inserted = value.slice(start, value.length - end), time = inking() ? now() : 0;
    stamps = [...stamps.slice(0, start), ...Array.from({ length:inserted.length }, () => time), ...stamps.slice(previousValue.length - end)];
    stamps.length = value.length; previousValue = value;
    return { start, inserted };
  }
  function stopReveal() { if (!reveal) return; clearInterval(reveal.timer); reveal = null; for (let index = 0; index < stamps.length; index++) if (stamps[index] === Infinity) stamps[index] = 0; }
  // Text written by the writing AI (or a section button) appears letter by letter, like a pen, in about five seconds at most.
  function writeOut(start, value) {
    stopReveal();
    const total = value.length - start; if (total <= 0 || !inking()) { render(); return; }
    const tick = 42, perTick = Math.max(1, Math.ceil(total / (5000 / tick)));
    reveal = { at:start, timer:0 };
    for (let index = start; index < value.length; index++) stamps[index] = Infinity;
    reveal.timer = setInterval(() => {
      if (!attached() || !reveal) { stopReveal(); return; }
      const from = reveal.at, to = Math.min(value.length, from + perTick), time = now();
      for (let index = from; index < to; index++) stamps[index] = time;
      reveal.at = to;
      if (preferences.sound) scratch(value.slice(from, to).includes('\n') ? 'line' : 'char');
      if (to >= value.length) stopReveal();
      render();
    }, tick);
    render();
  }
  function sync() {
    if (!attached()) return;
    const value = textarea.value;
    if (value !== previousValue) {
      const { start } = stamp(value);
      if (penNext) writeOut(start, value); else { stopReveal(); stamps.fill(0); render(); }
    } else if (previousHtml === null) render();
    penNext = false;
    const width = textarea.clientWidth;
    if (width !== previousWidth) { highlight.style.width = width + 'px'; previousWidth = width; }
    scroll();
  }
  function typed() {
    if (!attached()) return;
    stopReveal();
    const { inserted } = stamp(textarea.value);
    if (inserted && preferences.sound) for (const char of inserted.slice(-3)) scratch(char === '\n' ? 'line' : 'char');
    render(); scroll();
  }
  function choose(event) {
    const font = event.target.closest?.('[data-cm-notebook-font]'), sound = event.target.closest?.('[data-cm-notebook-sound]');
    if (!font && !sound) return;
    if (font) preferences.font = font.dataset.cmNotebookFont === 'plain' ? 'plain' : 'pen';
    else preferences.sound = !preferences.sound;
    try { keepChoice(storage, PREFERENCES, JSON.stringify(preferences)); } catch { /* preference stays for this visit */ }
    paintPreferences(); if (font) textarea.focus({ preventScroll:true });
  }
  const Observer = view?.ResizeObserver;
  const observer = Observer ? new Observer(sync) : null;
  function dispose() {
    if (disposed) return;
    disposed = true; stopReveal(); clearTimeout(inkTimer);
    textarea.removeEventListener('input', typed);
    textarea.removeEventListener('scroll', scroll);
    textarea.removeEventListener('focus', moved); textarea.removeEventListener('blur', moved);
    textarea.ownerDocument.removeEventListener('selectionchange', selectionMoved);
    notebook?.removeEventListener('click', choose);
    signal?.removeEventListener('abort', dispose);
    observer?.disconnect();
  }
  const pen = () => { penNext = true; };
  if (signal?.aborted) { disposed = true; return { sync, pen, dispose }; }
  highlight.setAttribute('aria-hidden', 'true');
  previousValue = textarea.value; stamps = Array.from({ length:previousValue.length }, () => 0);
  textarea.addEventListener('input', typed);
  textarea.addEventListener('scroll', scroll);
  textarea.addEventListener('focus', moved); textarea.addEventListener('blur', moved);
  textarea.ownerDocument.addEventListener('selectionchange', selectionMoved);
  notebook?.addEventListener('click', choose);
  signal?.addEventListener('abort', dispose, { once: true });
  observer?.observe(textarea);
  paintPreferences(); sync();
  return { sync, pen, dispose };
}
