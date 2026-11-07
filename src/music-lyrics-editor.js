const sectionLine = /^[ \t]*\[[^\[\]\r\n]+\][ \t]*$/;
const escape = value => value.replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));

// The textarea remains the sole editor. This aria-hidden mirror only paints
// section headings; it never changes values, selection, input events or undo.
export function mountMusicLyricsEditor({ textarea, highlight, signal } = {}) {
  if (!textarea || !highlight || textarea.tagName !== 'TEXTAREA') return { sync() {}, dispose() {} };
  let disposed = false, previousValue = null, previousWidth = null;
  const attached = () => !disposed && textarea.isConnected && highlight.isConnected;
  function scroll() {
    if (!attached()) return;
    highlight.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`;
  }
  function sync() {
    if (!attached()) return;
    const value = textarea.value;
    if (value !== previousValue) {
      highlight.innerHTML = value.split('\n').map(line => sectionLine.test(line)
        ? `<span class="cm-lyric-section">${escape(line)}</span>` : escape(line)).join('\n');
      previousValue = value;
    }
    const width = textarea.clientWidth;
    if (width !== previousWidth) { highlight.style.width = width + 'px'; previousWidth = width; }
    scroll();
  }
  const Observer = textarea.ownerDocument.defaultView?.ResizeObserver;
  const observer = Observer ? new Observer(sync) : null;
  function dispose() {
    if (disposed) return;
    disposed = true;
    textarea.removeEventListener('input', sync);
    textarea.removeEventListener('scroll', scroll);
    signal?.removeEventListener('abort', dispose);
    observer?.disconnect();
  }
  if (signal?.aborted) { disposed = true; return { sync, dispose }; }
  highlight.setAttribute('aria-hidden', 'true');
  textarea.addEventListener('input', sync);
  textarea.addEventListener('scroll', scroll);
  signal?.addEventListener('abort', dispose, { once: true });
  observer?.observe(textarea);
  sync();
  return { sync, dispose };
}
