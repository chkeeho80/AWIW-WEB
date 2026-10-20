// JSDOM has no layout. Supply the image editor's geometry before the vendor is
// constructed, and notify ResizeObserver only when visibility changes its size.
// This models a hidden editor honestly instead of bypassing production readiness.
export function installFilerobotLayout(window) {
  const prototype = window.HTMLElement.prototype;
  const originalBounds = prototype.getBoundingClientRect;
  prototype.getBoundingClientRect = function () {
    if (!this.matches('[data-ipp-editor]')) return originalBounds.call(this);
    const hidden = Boolean(this.closest('[hidden]'));
    const width = hidden ? 0 : 900, height = hidden ? 0 : 650;
    return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height };
  };
  window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
      this.targets = new Map();
      this.queued = false;
      this.observer = new window.MutationObserver(() => this.schedule());
      this.observer.observe(window.document.documentElement, { attributes: true, subtree: true, attributeFilter: ['hidden', 'style', 'class'] });
    }
    observe(target) { this.targets.set(target, null); this.schedule(); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); this.observer.disconnect(); }
    schedule() {
      if (this.queued) return;
      this.queued = true;
      queueMicrotask(() => {
        this.queued = false;
        const entries = [];
        for (const [target, previous] of this.targets) {
          const bounds = target.getBoundingClientRect(), signature = bounds.width + ':' + bounds.height;
          if (signature === previous) continue;
          this.targets.set(target, signature);
          entries.push({ target, contentRect: bounds });
        }
        if (entries.length) this.callback(entries, this);
      });
    }
  };
}
