// Local, bounded startup evidence for the current document. Nothing is
// displayed, persisted, or sent anywhere. These are mount times, not a claim
// that a workspace's later data reads, previews, or media have finished.
/**
 * @param {{document?: Document | null,
 * performance?: (Pick<Performance, 'now' | 'getEntriesByType'> & Partial<Pick<Performance,'setResourceTimingBufferSize'>>) | null,
 * window?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null,
 * readRoute?: (() => string) | null}} [options]
 */
export function createStartupDiagnostics({document = globalThis.document,
  performance = globalThis.performance, window = document?.defaultView, readRoute = null} = {}) {
  let firstRoute = '', retired = false, shellMarked = false, workspaceMarked = false;
  let currentRoute = '', routeStarted = 0, disposed = false;
  const phases={code:'appWorkspaceCodeReadyMs',styles:'appWorkspaceStylesReadyMs',mount:'appWorkspaceMountStartMs'};
  const markedPhases=new Set();
  /** @param {unknown} value @returns {value is number} */
  const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  // Keep bounded, local-only evidence for later SPA visits too. Browser tools
  // can read these numeric DOM summaries without exposing credentials, query
  // strings, response payloads or native CLI output.
  try { performance?.setResourceTimingBufferSize?.(1200); } catch { /* Optional. */ }
  function routeResources(since=routeStarted,key='appRouteSlowResources') {
    try {
      const data=document?.body?.dataset;
      if(disposed||!data||!performance||!currentRoute)return;
      const rows=performance.getEntriesByType('resource').filter(item=>item.startTime>=since).map(item=>{
        const entry=/** @type {PerformanceResourceTiming} */(item),url=new URL(entry.name);
        if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))return null;
        if(!/^\/(?:api|src|public)\//.test(url.pathname))return null;
        const path=url.pathname.startsWith('/api/')?url.pathname.split('/').slice(0,4).map(part=>/^[A-Za-z][A-Za-z-]{0,40}$/.test(part)?part:part?'item':'').join('/'):url.pathname;
        return {path,ms:Math.round(entry.duration),queue:Math.round(Math.max(0,entry.requestStart-entry.fetchStart)),ttfb:Math.round(Math.max(0,entry.responseStart-entry.requestStart)),bytes:Math.round(entry.transferSize||0)};
      }).filter(Boolean).sort((a,b)=>/** @type {NonNullable<typeof a>} */(b).ms-/** @type {NonNullable<typeof b>} */(a).ms).slice(0,12);
      data[key]=JSON.stringify(rows);
    } catch { /* Timing support never blocks an actual route. */ }
  }
  function routeReady(){
    try {
      const data=document?.body?.dataset,time=performance?.now();
      if(disposed||!data||!currentRoute||!number(time))return;
      data.appRouteReadyMs=String(Math.round(time));data.appRouteElapsedMs=String(Math.round(time-routeStarted));routeResources();
    } catch { /* Optional evidence only. */ }
  }
  let resourceObserver;
  try {
    if(typeof globalThis.PerformanceObserver==='function'){
      resourceObserver=new globalThis.PerformanceObserver(()=>{routeResources();if(initialRoute())routeResources(0,'appStartupSlowResources');});
      resourceObserver.observe({type:'resource',buffered:true});
    }
  } catch { /* Older browsers retain mount-time summaries. */ }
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
      routeResources(0,'appStartupSlowResources');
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
      try {
        currentRoute=route.split('?')[0];routeStarted=performance?.now()||0;
        const data=document?.body?.dataset;
        if(data){data.appRoute=currentRoute;data.appRouteStartMs=String(Math.round(routeStarted));delete data.appRouteReadyMs;delete data.appRouteElapsedMs;delete data.appRouteSlowResources;}
      } catch { /* Optional evidence only. */ }
      if (!firstRoute) firstRoute = route;
      else if (route !== firstRoute) retired = true;
    },
    shellReady() { if (!shellMarked) shellMarked = mark('appShellReadyMs'); },
    workspaceReady() { routeReady();if (!workspaceMarked) workspaceMarked = mark('appWorkspaceReadyMs'); },
    /** @param {'code' | 'styles' | 'mount'} phase */
    workspacePhase(phase) {
      if(!workspaceMarked&&!markedPhases.has(phase)&&phases[phase]&&mark(phases[phase]))markedPhases.add(phase);
    },
    dispose() {
      retired = true;disposed=true;resourceObserver?.disconnect();
      try { window?.removeEventListener('load', snapshotResources); } catch { /* Optional diagnostics only. */ }
    },
  };
}
