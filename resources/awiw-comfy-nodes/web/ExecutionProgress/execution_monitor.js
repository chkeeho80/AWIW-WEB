import { createExecutionState } from './execution_state.js';

const CHANNEL = 'awiw-comfy-execution';
const VERSION = 1;
const HOST_CLASS = 'awiw-execution-hosted';
const STYLE_ID = 'awiw-execution-hosted-style';
const EVENTS = ['execution_start', 'executing', 'execution_cached', 'executed', 'progress',
    'progress_state', 'execution_success', 'execution_error', 'execution_interrupted', 'status'];

function parentOrigin(scope) {
    if (!scope?.parent || scope.parent === scope) return '';
    const raw = scope.location?.ancestorOrigins?.[0] || scope.document?.referrer;
    try {
        const url = new URL(raw);
        return ['http:', 'https:'].includes(url.protocol)
            && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
            && !url.username && !url.password ? url.origin : '';
    } catch { return ''; }
}

// The native canvas already receives events for its client_id. A second server
// websocket cannot reliably observe those targeted events. Relay only small
// progress snapshots; prompt text, graph inputs and paths stay inside ComfyUI.
export function installExecutionMonitor({ api, scope = globalThis.window, now = Date.now,
    state = createExecutionState({ now }) } = {}) {
    const origin = parentOrigin(scope);
    if (!origin || !api?.addEventListener || !scope?.addEventListener) return null;
    let subscriptionId = '', leaseTimer = null, disposed = false, pending = null, serial = 0, lastRecoveryAt = -Infinity;
    const parent = scope.parent;
    const bindings = [];
    function hosted(value) {
        const doc = scope.document;
        if (value && doc?.head && !doc.getElementById(STYLE_ID)) {
            const style = doc.createElement('style'); style.id = STYLE_ID;
            style.textContent = `.${HOST_CLASS} #anythingwhatiwant-execution-progress,
                .${HOST_CLASS} #anythingwhatiwant-workflow-timer-hud,
                .${HOST_CLASS} #anythingwhatiwant-workflow-timer-hud-popover { display:none !important; }`;
            doc.head.appendChild(style);
        }
        doc?.documentElement?.classList.toggle(HOST_CLASS, value);
    }
    function publish() {
        if (disposed || !subscriptionId) return;
        parent.postMessage({ channel: CHANNEL, version: VERSION, type: 'snapshot',
            subscriptionId, snapshot: state.snapshot() }, origin);
    }
    function release() {
        subscriptionId = ''; clearTimeout(leaseTimer); leaseTimer = null; hosted(false);
    }
    async function json(path) {
        const response = await api.fetchApi(path, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error('Execution status unavailable');
        return response.json();
    }
    function acceptGraph(row) {
        if (!Array.isArray(row) || !row[1] || !row[2] || !Array.isArray(row[4])) return;
        state.setGraph(String(row[1]), row[2], row[4]);
    }
    async function history(promptId) {
        const result = await json(`/history/${encodeURIComponent(promptId)}`);
        if (disposed || state.snapshot().promptId !== promptId) return;
        const item = result?.[promptId]; if (!item) return;
        acceptGraph(item.prompt);
        const start = item.status?.messages?.find(([type]) => type === 'execution_start')?.[1];
        if (Number.isFinite(start?.timestamp)) state.event('recover', { prompt_id: promptId, timestamp: start.timestamp });
        // Reconcile a missed terminal event after a socket reconnect, without
        // treating an empty queue or a node's completion as workflow success.
        for (const [type, detail] of item.status?.messages || []) {
            if (['execution_success', 'execution_error', 'execution_interrupted'].includes(type))
                state.event(type, detail);
        }
    }
    async function recover(promptId = state.snapshot().promptId) {
        if (disposed || typeof api.fetchApi !== 'function') return;
        const own = ++serial;
        try {
            const queue = await json('/queue');
            if (disposed || own !== serial) return;
            const current = state.snapshot();
            // A reload can resume this browser's job; never adopt another
            // client's unrelated execution merely because it is in the queue.
            const running = (queue.queue_running || []).filter(item => Array.isArray(item));
            const row = running.find(item => promptId && item[1] === promptId)
                || running.find(item => api.clientId && item[3]?.client_id === api.clientId);
            if (row) {
                if (current.promptId !== row[1] || current.status === 'disconnected') state.event('recover', { prompt_id: String(row[1]) });
                acceptGraph(row);
            } else if (promptId && current.promptId === promptId) await history(promptId);
            if (own === serial) publish();
        } catch { /* Unknown progress stays unknown; the next real event still works. */ }
        finally { if (own === serial) pending = null; }
    }
    function requestRecovery(promptId) {
        lastRecoveryAt = now();
        pending = recover(promptId);
        return pending;
    }
    for (const type of EVENTS) {
        const listener = ({ detail }) => {
            const current = state.snapshot(), incoming = detail?.prompt_id;
            // Untargeted API jobs can broadcast progress to every browser.
            // Only execution_start or a client-verified queue row may adopt a
            // new job. Unknown progress cannot turn into somebody else's run.
            if (!['execution_start', 'status'].includes(type)
                && ((incoming && incoming !== current.promptId) || !current.promptId)) {
                if (!pending && detail != null && now() - lastRecoveryAt >= 2000) requestRecovery();
                return;
            }
            state.event(type, detail);
            publish();
            if (type === 'execution_start') requestRecovery(detail?.prompt_id);
        };
        api.addEventListener(type, listener); bindings.push([type, listener]);
    }
    const onDisconnect = () => { ++serial; pending = null; state.event('disconnected', {}); publish(); };
    const onReconnect = () => requestRecovery();
    for (const [type, listener] of [['reconnecting', onDisconnect], ['reconnected', onReconnect]]) {
        api.addEventListener(type, listener); bindings.push([type, listener]);
    }
    const onMessage = event => {
        if (disposed || event.source !== parent || event.origin !== origin) return;
        const data = event.data;
        if (data?.channel !== CHANNEL || data.version !== VERSION
            || typeof data.subscriptionId !== 'string' || !data.subscriptionId || data.subscriptionId.length > 128) return;
        if (data.type === 'unsubscribe') { if (data.subscriptionId === subscriptionId) release(); return; }
        if (data.type !== 'subscribe') return;
        const changed = subscriptionId !== data.subscriptionId;
        subscriptionId = data.subscriptionId;
        clearTimeout(leaseTimer);
        leaseTimer = setTimeout(release, 20000); leaseTimer?.unref?.();
        hosted(true); publish();
        if (changed && !pending) requestRecovery();
    };
    scope.addEventListener('message', onMessage);
    parent.postMessage({ channel: CHANNEL, version: VERSION, type: 'ready' }, origin);
    return { snapshot: () => state.snapshot(), dispose() {
        disposed = true; ++serial; release();
        scope.removeEventListener('message', onMessage);
        for (const [type, listener] of bindings) api.removeEventListener?.(type, listener);
    } };
}
