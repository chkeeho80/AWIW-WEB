// Local, numeric-only startup evidence for the current document. Nothing is
// displayed, persisted, or sent anywhere. These are mount times, not a claim
// that a workspace's later data reads, previews, or media have finished.
/**
 * @param {{document?: Document | null,
 * performance?: Pick<Performance, 'now' | 'getEntriesByType'> | null,
 * window?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null,
 * readRoute?: (() => string) | null}} [options]
 */
export function createStartupDiagnostics({document = globalThis.document,
  performance = globalThis.performance, window = document?.defaultView, readRoute = null} = {}) {
  let firstRoute = '', retired = false, shellMarked = false, workspaceMarked = false;
  const phases={code:'appWorkspaceCodeReadyMs',styles:'appWorkspaceStylesReadyMs',mount:'appWorkspaceMountStartMs'};
  const markedPhases=new Set();
  /** @param {unknown} value @returns {value is number} */
  const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  function initialRoute() {
    if (retired || !firstRoute) return false;
    // Read the hash too: a mount promise can settle before hashchange is handled.
    try { if (readRoute && readRoute() !== firstRoute) retired = true; } catch { return false; }
    return !retired;
  }
  function snapshotResources() {
    if (!initialRoute()) return;
    try {
      const data = document?.documentElement?.dataset;
      if (!data || !performance) return;
      const entries = performance.getEntriesByType('resource');
      let transfer = 0, encoded = 0, decoded = 0, cached = 0, revalidated = 0, statusSamples = 0;
      for (const item of entries) {
        const entry = /** @type {PerformanceResourceTiming & {responseStatus?: number}} */ (item);
        if (number(entry.transferSize)) transfer += entry.transferSize;
        if (number(entry.encodedBodySize)) encoded += entry.encodedBodySize;
        if (number(entry.decodedBodySize)) decoded += entry.decodedBodySize;
        if (entry.transferSize === 0 && entry.decodedBodySize > 0) cached++;
        if (number(entry.responseStatus) && /** @type {number} */ (entry.responseStatus) >= 100) statusSamples++;
        if (entry.responseStatus === 304) revalidated++;
      }
      // EncodedBodySize is the resource size even when the body was reused;
      // transferSize is actual reported transfer including headers, not body bytes.
      data.appResourceCount = String(entries.length);
      data.appResourceTransferBytes = String(Math.round(transfer));
      data.appResourceEncodedBodyBytes = String(Math.round(encoded));
      data.appResourceDecodedBodyBytes = String(Math.round(decoded));
      data.appResourceCachedCount = String(cached);
      data.appResourceRevalidatedCount = String(revalidated);
      data.appResourceStatusSamples = String(statusSamples);
      const time = performance.now();
      if (number(time)) data.appResourceSnapshotMs = String(Math.round(time));
    } catch { /* Unsupported or restricted timing must not affect the application. */ }
  }
  /** @param {string} key */
  function mark(key) {
    if (!initialRoute()) return false;
    try {
      const time = performance?.now(), data = document?.documentElement?.dataset;
      if (!number(time) || !data) return false;
      data[key] = String(Math.round(/** @type {number} */ (time)));
      snapshotResources();
      return true;
    } catch { return false; }
  }
  // One bounded follow-up captures parser/module resources completed after the
  // shell mark. Lazy workspace completion can provide the later final snapshot.
  try { window?.addEventListener('load', snapshotResources, {once: true}); } catch { /* Optional diagnostics only. */ }
  return {
    /** @param {string} route */
    beginRoute(route) {
      if (!firstRoute) firstRoute = route;
      else if (route !== firstRoute) retired = true;
    },
    shellReady() { if (!shellMarked) shellMarked = mark('appShellReadyMs'); },
    workspaceReady() { if (!workspaceMarked) workspaceMarked = mark('appWorkspaceReadyMs'); },
    /** @param {'code' | 'styles' | 'mount'} phase */
    workspacePhase(phase) {
      if(!workspaceMarked&&!markedPhases.has(phase)&&phases[phase]&&mark(phases[phase]))markedPhases.add(phase);
    },
    dispose() {
      retired = true;
      try { window?.removeEventListener('load', snapshotResources); } catch { /* Optional diagnostics only. */ }
    },
  };
}
