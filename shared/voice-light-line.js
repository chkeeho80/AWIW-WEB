
// The Voice stage draws sound as a few layered lines of light across the room.
// The lines breathe when idle, swell while a voice plays, lean toward the
// pointer and take the colour of the voice. Pure decoration: aria-hidden.
const LINES = [[1, 3.2, 0, 3, 1], [.7, 4.6, 1.3, 2, .7], [.45, 6.1, 2.4, 1.5, .5], [.25, 8.3, .7, 1, .35]];

function rgb(hex) {
  const value = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim())?.[1] || 'd4f25a';
  return [0, 2, 4].map(at => parseInt(value.slice(at, at + 2), 16));
}

/** @param {HTMLCanvasElement} canvas @param {{signal?: AbortSignal, isMotionReduced?: () => boolean}} options */
export function mountVoiceLightLine(canvas, { signal, isMotionReduced = () => false } = {}) {
  if (!canvas?.getContext) return { set() {}, pulse() {}, dispose() {} };
  let context = null; try { context = canvas.getContext('2d'); } catch { /* no drawing surface */ }
  if (!context) return { set() {}, pulse() {}, dispose() {} };
  const view = canvas.ownerDocument.defaultView;
  let first = true, level = .12, target = .12, color = rgb(), toColor = rgb(), lean = .5, toLean = .5, phase = 0, frame = 0, kick = 0, last = 0, disposed = false, width = 0, height = 0;
  function size() {
    const box = canvas.getBoundingClientRect(), ratio = Math.min(2, view.devicePixelRatio || 1);
    width = Math.max(1, Math.round(box.width)); height = Math.max(1, Math.round(box.height));
    if (canvas.width !== Math.round(width * ratio)) { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  function draw() {
    context.clearRect(0, 0, width, height);
    const mid = height / 2, amp = Math.min(height * .42, 10 + (level + kick) * height * .5), [r, g, b] = color.map(Math.round);
    const gradient = context.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, `rgba(${r},${g},${b},0)`); gradient.addColorStop(Math.max(.15, Math.min(.85, lean)), `rgba(${r},${g},${b},1)`); gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
    context.strokeStyle = gradient; context.lineCap = 'round';
    const centre = lean * width, spread = width * .5;
    for (const [scale, wave, offset, weight, alpha] of LINES) {
      context.beginPath();
      for (let x = 0; x <= width; x += 5) {
        const distance = (x - centre) / spread, envelope = Math.exp(-distance * distance * 2.6);
        const y = mid + Math.sin(x / width * Math.PI * 2 * wave + phase * (1 + scale) + offset) * amp * scale * envelope * (.75 + .25 * Math.sin(x * .03 + phase + offset));
        x ? context.lineTo(x, y) : context.moveTo(x, y);
      }
      context.globalAlpha = alpha * .35; context.lineWidth = weight * 6; context.filter = 'blur(6px)'; context.stroke();
      context.globalAlpha = alpha; context.lineWidth = weight; context.filter = 'none'; context.stroke();
    }
    context.globalAlpha = 1;
  }
  function tick(time) {
    if (disposed || !canvas.isConnected) { frame = 0; return; }
    const step = Math.min(64, time - (last || time)) / 1000; last = time;
    level += (target - level) * Math.min(1, step * 3); lean += (toLean - lean) * Math.min(1, step * 2.4); kick *= Math.pow(.04, step);
    color = color.map((value, index) => value + (toColor[index] - value) * Math.min(1, step * 3));
    phase += step * (.9 + level * 2.6);
    draw(); frame = view.requestAnimationFrame(tick);
  }
  function start() {
    size();
    if (isMotionReduced()) { level = target; color = toColor; lean = toLean; kick = 0; draw(); return; }
    if (!frame) { last = 0; frame = view.requestAnimationFrame(tick); }
  }
  const pointer = event => { const box = canvas.getBoundingClientRect(); if (box.width) toLean = Math.max(.25, Math.min(.75, .5 + ((event.clientX - box.left) / box.width - .5) * .5)); if (isMotionReduced()) start(); };
  const leave = () => { toLean = .5; };
  const area = canvas.closest('[data-voice-line-area]') || canvas.parentElement;
  area?.addEventListener('pointermove', pointer, { signal });
  area?.addEventListener('pointerleave', leave, { signal });
  const Observer = view?.ResizeObserver, observer = Observer ? new Observer(start) : null;
  observer?.observe(canvas);
  function dispose() { disposed = true; if (frame) view.cancelAnimationFrame(frame); frame = 0; observer?.disconnect(); area?.removeEventListener('pointermove', pointer); area?.removeEventListener('pointerleave', leave); }
  signal?.addEventListener('abort', dispose, { once: true });
  start();
  return {
    // level: 0 (still) … 1 (a voice speaking); colour: the voice's colour.
    set({ level: next, color: hex } = {}) { if (Number.isFinite(next)) target = Math.max(0, Math.min(1, next)); if (hex) toColor = rgb(hex); if (first) { first = false; color = toColor; level = target; } start(); },
    // A short swell, e.g. while words are typed.
    pulse(amount = .18) { kick = Math.min(.5, kick + amount); start(); },
    dispose,
  };
}
