// One server preference controls both navigation and the Models list scope.
export function createComponentPreferences({request = (...args) => fetch(...args), onChange = () => {}} = {}) {
  let state = {loaded: false, visibility: 'auto', activated: false, visible: false, busy: false, error: ''};
  let sequence = 0, pending = null, controller = null, disposed = false;
  const listeners = new Set();
  const get = () => ({...state});
  function notify(previous) {
    onChange(get(), previous);
    for (const listener of listeners) listener(get());
  }
  function apply(value) {
    if (disposed || !value || typeof value.visible !== 'boolean' || !['auto', 'show', 'hide'].includes(value.visibility)) return false;
    const previous = get();
    state = {loaded: true, visibility: value.visibility, activated: Boolean(value.activated), visible: value.visible, busy: false, error: ''};
    if (JSON.stringify(previous) !== JSON.stringify(state)) notify(previous);
    return true;
  }
  function accept(value) {
    if(disposed||state.busy||!value||typeof value.visible!=='boolean'||!['auto','show','hide'].includes(value.visibility))return false;
    sequence++;controller?.abort();pending=null;
    return apply(value);
  }
  async function load(visibility) {
    const own = ++sequence;
    controller?.abort(); const ownController = new AbortController(); controller = ownController;
    if (visibility !== undefined) {
      const previous = get(); state = {...state, busy: true, error: ''}; notify(previous);
    }
    try {
      // Let the caller retain the promise even when a transport throws synchronously.
      await Promise.resolve();
      if(disposed||own!==sequence)return get();
      const response = await request('/api/components/settings', {method: visibility === undefined ? 'GET' : 'PUT', cache: 'no-store', signal: ownController.signal,
        headers: {Accept: 'application/json', ...(visibility === undefined ? {} : {'Content-Type': 'application/json', 'X-AWIW-Request': '1'})},
        ...(visibility === undefined ? {} : {body: JSON.stringify({visibility})})});
      const value = await response.json();
      if (disposed || own !== sequence) return get();
      if (!response.ok) throw new Error(value?.error?.message || 'Could not load component library settings.');
      if (!apply(value)) throw new Error('The component library settings response is invalid.');
      return get();
    } catch (error) {
      if (disposed || own !== sequence || error.name === 'AbortError') return get();
      const previous = get(); state = {...state, busy: false, error: error.message}; notify(previous);
      return get();
    } finally { if (own === sequence) pending = null; }
  }
  function refresh({force=false}={}) { if (disposed) return Promise.resolve(get()); if (!pending || force && !state.busy) pending = load(); return pending; }
  function setVisibility(value) {
    if (!['auto', 'show', 'hide'].includes(value)) return Promise.reject(new Error('Unknown component visibility setting.'));
    if (disposed) return Promise.resolve(get());
    pending = load(value); return pending;
  }
  return {get, accept, refresh, setVisibility, subscribe(listener) {listeners.add(listener); return () => listeners.delete(listener);}, dispose() {disposed = true; sequence++; controller?.abort(); listeners.clear();}};
}

export function assetLeavesWithComponents(leaves, visible) {
  return leaves.filter(leaf => leaf[0] !== 'components' || visible);
}
