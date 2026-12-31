// AWIW open in several windows of one browser: a setting saved in one is read again at once by the others.
// (Lists and works look for changes in their own ways; this is for what is chosen once and then stays.)
const SETTINGS = /^\/api\/(?:settings\/|civitai\/content-ratings$|ai-connections\/|youtube\/|comfy\/model-notices\/|comfy\/environments\/[^/]+\/launch-options\/presets$)/;

/** One line between the windows; none outside a browser (tests, the server). */
const line = globalThis.document && globalThis.BroadcastChannel ? new BroadcastChannel('awiw.settings') : null;
line?.unref?.(); // (Node, in tests: an open line must not keep the process alive.)

/** Called after every change the server took. @param {string} url */
export function tellOtherWindows(url) { if (SETTINGS.test(url.split('?')[0])) line?.postMessage('saved'); }
/** `heard` runs when another window saved a setting. @param {() => void} heard */
export function onSavedElsewhere(heard) { line?.addEventListener('message', heard); }
