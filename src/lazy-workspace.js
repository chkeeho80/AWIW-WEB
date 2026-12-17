import { createWorkspaceLoading } from './workspace-loading.js';

// Keep route-only CSS in its original cascade position, even when routes open
// in a different order. Loaded styles stay available for later visits.
/** @type {WeakMap<Document, Map<string, Promise<void>>>} */
const stylesByDocument = new WeakMap();

/**
 * @param {Document} document
 * @param {readonly string[]} paths
 * @returns {Promise<void[]>}
 */
export function loadWorkspaceStyles(document, paths) {
  let styles = stylesByDocument.get(document);
  if (!styles) { styles = new Map(); stylesByDocument.set(document, styles); }
  return Promise.all(paths.map(path => {
    if (styles.has(path)) return styles.get(path);
    const marker = [...document.querySelectorAll('[data-workspace-style]')]
      .find(node => /** @type {HTMLElement} */ (node).dataset.workspaceStyle === path);
    if (!marker) return Promise.reject(new Error('Workspace stylesheet position is missing: ' + path));
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = path;
    /** @type {Promise<void>} */
    const ready = new Promise((resolve, reject) => {
      link.onload = () => { link.onload = null; link.onerror = null; resolve(); };
      link.onerror = () => {
        link.onload = null; link.onerror = null; link.remove(); styles.delete(path);
        reject(new Error('Workspace stylesheet could not be loaded: ' + path));
      };
    });
    styles.set(path, ready);
    marker.before(link);
    return ready;
  }));
}

// After AWIW is rebuilt (an update or a restart from a new main), a page opened earlier still
// asks for its own build's screen files, whose hashed names no longer exist. Retrying cannot help;
// only a fresh page can. A failed import names the file it asked for: when the server answers that
// file with 404, the page is out of date. An unreachable server or another error stays a plain failure.
/**
 * @param {unknown} error
 * @param {typeof globalThis.fetch} [fetcher]
 * @returns {Promise<boolean>}
 */
export async function isOutdatedBuild(error, fetcher = globalThis.fetch) {
  const address = /(https?:\/\/[^\s'"]+\.js)\b/.exec(String(/** @type {Error} */ (error)?.message || ''))?.[1];
  if (!address || typeof fetcher !== 'function') return false;
  try { return (await fetcher(address, { method: 'HEAD', cache: 'no-store' })).status === 404; }
  catch { return false; }
}

// A part a screen loads by itself (a settings window, a guide, a picker) follows the same rule as a whole
// workspace. When the page is out of date the page says so once, through 'awiw:outdated-build', and the
// error carries outdated so the caller does not show the bare import failure as well.
/**
 * @template T
 * @param {() => T | PromiseLike<T>} load
 * @param {{ document?: Document, isOutdated?: (error: unknown) => Promise<boolean> }} [options]
 * @returns {Promise<T>}
 */
export async function loadPart(load, { document = globalThis.document, isOutdated = isOutdatedBuild } = {}) {
  try { return await load(); }
  catch (error) {
    if (!await isOutdated(error)) throw error;
    document?.dispatchEvent(new globalThis.CustomEvent('awiw:outdated-build'));
    throw Object.assign(new Error('AWIW was updated after this page opened.'), { outdated: true, cause: error });
  }
}

/**
 * @typedef {object} Workspace
 * @property {(target: HTMLElement, ...args: unknown[]) => unknown} mount
 * @property {() => unknown} unmount
 * @property {((value: unknown) => unknown)} [openAsset]
 * @property {((value: unknown) => unknown)} [openWork]
 * @property {((value: unknown) => unknown)} [openImage]
 * @property {((value: unknown) => unknown)} [openSettings]
 * @property {((value: unknown) => unknown)} [openPrompt]
 * @property {((value: unknown) => unknown)} [openPhoto]
 * @property {((value: unknown) => unknown)} [receiveEditedAsset]
 * @property {((value: unknown) => unknown)} [receiveVideo]
 */

/**
 * @template TModule
 * @typedef {object} LazyWorkspaceOptions
 * @property {() => TModule | PromiseLike<TModule>} load
 * @property {(module: TModule) => Workspace} create
 * @property {readonly string[]} [styles]
 * @property {Document} [document]
 * @property {(document: Document, paths: readonly string[]) => PromiseLike<unknown>} [styleLoader]
 * @property {() => unknown | PromiseLike<unknown>} [prepare]
 * @property {(key: 'workspaceLoading' | 'workspaceLoadError' | 'workspaceUpdated' | 'retry' | 'reload') => string} text
 * @property {(error: unknown) => Promise<boolean>} [isOutdated]
 * @property {() => void} [reload]
 * @property {(message: string) => void} [onError]
 * @property {() => void} [onReady]
 */

// Creating this proxy does not import the workspace, read its drafts, or start
// its polling. Both route visits and existing asset handoffs can load it.
/**
 * @template TModule
 * @param {LazyWorkspaceOptions<TModule>} options
 */
export function createLazyWorkspace({ load, create, styles = [], document = globalThis.document,
  styleLoader = loadWorkspaceStyles, prepare: prepareService = () => {}, text, onError = () => {}, onReady = () => {}, isOutdated = isOutdatedBuild, reload = () => document.defaultView?.location.reload() }) {
  let /** @type {Promise<TModule> | null | undefined} */ modulePromise,
    /** @type {Workspace | undefined} */ instance,
    /** @type {HTMLElement | null} */ host = null, generation = 0, mounted = false;
  let /** @type {(() => void) | null} */ cancelPaint = null;
  const prepare = () => {
    if (!modulePromise) {
      modulePromise = Promise.all([load(), styleLoader(document, styles), prepareService()])
        .then(([module]) => module)
        .catch(error => { modulePromise = null; throw error; });
    }
    return modulePromise;
  };
  /** @param {TModule} module */
  const workspace = module => instance || (instance = create(module));

  function unmount() {
    generation++;
    cancelPaint?.();
    host?.removeAttribute('aria-busy');
    host = null;
    if (mounted) { mounted = false; /** @type {Workspace} */ (instance).unmount(); }
  }

  // A resolved import resumes in a microtask, before the browser can paint the
  // loader. Yield through a rendering frame and its following task before any
  // workspace construction/mount work. Hidden documents cannot wait on rAF.
  function paintOpportunity() {
    const win = document.defaultView, scheduler = win || globalThis;
    return new Promise(resolve => {
      let /** @type {number | undefined} */ frame,
        /** @type {ReturnType<typeof setTimeout> | undefined} */ task, finished = false;
      const finish = () => {
        if (finished) return; finished = true;
        if (frame !== undefined) win?.cancelAnimationFrame?.(frame);
        if (task !== undefined) scheduler.clearTimeout(task);
        if (cancelPaint === finish) cancelPaint = null;
        resolve(undefined);
      };
      cancelPaint = finish;
      if (!document.hidden && typeof win?.requestAnimationFrame === 'function') {
        frame = win.requestAnimationFrame(() => { frame = undefined; task = scheduler.setTimeout(finish, 0); });
      } else task = scheduler.setTimeout(finish, 0);
    });
  }

  /**
   * @param {HTMLElement} target
   * @param {boolean} [failed]
   * @param {unknown[]} [args]
   * @param {boolean} [outdated]
   */
  function message(target, failed = false, args = [], outdated = false) {
    target.setAttribute('aria-busy', String(!failed));
    if (!failed) { target.replaceChildren(createWorkspaceLoading({document,label:text('workspaceLoading')})); return; }
    const box = document.createElement('div');
    box.className = failed ? 'empty-state workspace-load-error' : 'workspace-loading';
    box.setAttribute('role', failed ? 'alert' : 'status');
    box.setAttribute('aria-live', 'polite');
    const label = document.createElement('p');
    label.textContent = text(outdated ? 'workspaceUpdated' : failed ? 'workspaceLoadError' : 'workspaceLoading');
    box.append(label);
    if (failed) {
      const retry = document.createElement('button');
      retry.type = 'button'; retry.className = 'button'; retry.textContent = text(outdated ? 'reload' : 'retry');
      retry.onclick = () => { if (outdated) reload(); else void mount(target, ...args); };
      box.append(retry);
    }
    target.replaceChildren(box);
  }

  /** @param {HTMLElement} target @param {unknown[]} args */
  async function mount(target, ...args) {
    unmount(); host = target;
    const own = generation;
    // An already-created workspace owns its saved state and can mount directly.
    // Do not insert a loading page and intentionally yield on every revisit.
    const existing=instance;
    if(!existing)message(target, false, args);
    try {
      if(!existing)await paintOpportunity();
      if (generation !== own || host !== target) return;
      const ui = existing||workspace(await prepare());
      if (generation !== own || host !== target) return;
      mounted = true;
      await ui.mount(target, ...args);
      if (generation === own && host === target) {
        target.removeAttribute('aria-busy');
        try { onReady(); } catch { /* Optional diagnostics cannot fail a successful mount. */ }
      }
    } catch (error) {
      if (generation !== own || host !== target) return;
      if (mounted) { mounted = false; /** @type {Workspace} */ (instance).unmount(); }
      const outdated = !instance && await isOutdated(error);
      if (generation !== own || host !== target) return;
      message(target, true, args, outdated);
    }
  }

  /**
   * @param {string} method
   * @param {unknown[]} values
   */
  async function invoke(method, ...values) {
    // A handoff from Gallery/Music may precede the first route visit. If the
    // user navigates elsewhere while loading, it must not pull them back later.
    const own = generation;
    try {
      const module = await prepare();
      if (generation !== own) return false;
      // A workspace may have no asset handoffs. Calling an absent optional handler follows
      // the same caught failure path as a handler error.
      const ui = workspace(module), handler = /** @type {Workspace & Record<string, unknown>} */ (ui)[method];
      if (typeof handler !== 'function') throw new Error('Workspace handler is unavailable.');
      return handler.apply(ui, values);
    } catch (error) {
      const outdated = !instance && await isOutdated(error);
      if (generation === own) onError(text(outdated ? 'workspaceUpdated' : 'workspaceLoadError'));
      return false;
    }
  }

  return { mount, unmount, invoke,
    openAsset: /** @param {unknown} value */ value => invoke('openAsset', value),
    openWork: /** @param {unknown} value */ value => invoke('openWork', value),
    openImage: /** @param {unknown} value */ value => invoke('openImage', value),
    openSettings: /** @param {unknown} value */ value => invoke('openSettings', value),
    openPrompt: /** @param {unknown} value */ value => invoke('openPrompt', value),
    openPhoto: /** @param {unknown} value */ value => invoke('openPhoto', value),
    receiveEditedAsset: /** @param {unknown} value */ value => invoke('receiveEditedAsset', value),
    receiveVideo: /** @param {unknown} value */ value => invoke('receiveVideo', value) };
}

// Only first use prepares a backend owner. Failed attempts remain retryable;
// concurrent routes/handoffs share the request rather than preparing twice.
/** @param {{ fetcher?: typeof globalThis.fetch }} [options] */
export function createWorkspacePreparation({ fetcher = globalThis.fetch } = {}) {
  /** @type {Map<string, Promise<void>>} */
  const pending = new Map();
  const allowed = new Set(['canvas', 'voice', 'composer-works', 'music-ai', 'video-ideas', 'image-remix', 'synavique', 'civitai-curate']);
  /** @param {string} id */
  return function prepare(id) {
    if (!allowed.has(id)) return Promise.reject(new Error('Unknown workspace.'));
    if (!pending.has(id)) {
      const request = Promise.resolve().then(async () => {
        const response = await fetcher('/api/workspaces/' + id + '/ready', { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error('The workspace could not be prepared.');
      }).catch(error => { pending.delete(id); throw error; });
      pending.set(id, request);
    }
    return pending.get(id);
  };
}
