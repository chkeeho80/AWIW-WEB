const terminal = new Set(['success', 'error', 'interrupted']);
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 256 ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
const promptFrom = detail => id(detail?.prompt_id ?? detail?.promptId);
const nodeFrom = detail => id(typeof detail === 'string' || typeof detail === 'number' ? detail : detail?.node_id ?? detail?.node);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function graphInfo(graph, outputIds) {
    const nodes = new Map();
    if (graph && typeof graph === 'object' && !Array.isArray(graph)) {
        for (const [nodeId, node] of Object.entries(graph)) {
            if (id(nodeId) === null || !node || typeof node !== 'object' || Array.isArray(node)) continue;
            const dependencies = Object.values(node.inputs ?? {}).filter(value => Array.isArray(value)
                && value.length === 2 && typeof value[0] === 'string' && value[0].length && Number.isInteger(value[1]) && value[1] >= 0).map(value => value[0]);
            const title = typeof node._meta?.title === 'string' && node._meta.title.trim() ? node._meta.title : null;
            nodes.set(nodeId, { label: (title ?? (typeof node.class_type === 'string' ? node.class_type : nodeId)).slice(0, 512), dependencies });
        }
    }
    if (!graph || typeof graph !== 'object' || Array.isArray(graph) || !Array.isArray(outputIds)) return { nodes, reachable: null };
    const reachable = new Set(), pending = outputIds.map(id);
    while (pending.length) {
        const nodeId = pending.pop();
        if (nodeId === null || !nodes.has(nodeId)) return { nodes, reachable: null };
        if (reachable.has(nodeId)) continue;
        reachable.add(nodeId);
        pending.push(...nodes.get(nodeId).dependencies);
    }
    return { nodes, reachable };
}

/** Counts actual API-prompt work, independently of the editor's visible graph. */
export function createExecutionState({ now = Date.now } = {}) {
    const graphs = new Map();
    let status = 'idle', promptId = null, startedAt = null, endedAt = null, queueRemaining = null;
    let graph = { nodes: new Map(), reachable: null }, records = new Map(), completed = new Map();
    let active = null, progressStateSeen = false;

    function reset(nextPrompt, startTime) {
        status = 'running'; promptId = nextPrompt; startedAt = startTime; endedAt = null;
        graph = graphs.get(nextPrompt) ?? { nodes: new Map(), reachable: null };
        records = new Map(); completed = new Map(); active = null; progressStateSeen = false;
    }
    function clock(detail) { return number(detail?.timestamp) ?? number(now()); }
    function record(nodeId, detail = {}, measured = false) {
        const previous = records.get(nodeId) ?? { id: nodeId, value: null, max: null, progressKnown: false, display: null, parent: null, real: null, state: null };
        const result = { ...previous };
        const display = id(detail?.display_node_id ?? detail?.display_node);
        const parent = id(detail?.parent_node_id ?? detail?.parent_node);
        const real = id(detail?.real_node_id);
        if (display !== null) result.display = display;
        if (parent !== null) result.parent = parent;
        if (real !== null) result.real = real;
        const progress = detail?.progress && typeof detail.progress === 'object' ? detail.progress : detail;
        if (progress && typeof progress === 'object' && ('value' in progress || 'max' in progress || 'maximum' in progress || 'total' in progress)) {
            result.value = number(progress.value);
            result.max = number(progress.max ?? progress.maximum ?? progress.total);
            if (result.value !== null) result.value = Math.max(0, result.value);
            if (result.max !== null && result.max <= 0) result.max = null;
            // ProgressRegistry starts every node at 0/1, including loaders that
            // report no steps. Only a measured update gives that pair meaning.
            result.progressKnown ||= measured || result.value > 0 || result.max > 1;
        }
        if (typeof detail?.state === 'string') result.state = detail.state;
        records.set(nodeId, result);
        return result;
    }
    function displayId(item) {
        const pending = [item.display, item.parent, item.real, item.id].filter(value => value !== null), visited = new Set();
        while (pending.length) {
            const candidate = pending.shift();
            if (visited.has(candidate)) continue;
            visited.add(candidate);
            if (graph.nodes.has(candidate)) return candidate;
            const ancestor = records.get(candidate);
            if (ancestor) pending.push(...[ancestor.display, ancestor.parent, ancestor.real].filter(value => value !== null));
        }
        return item.display ?? item.parent ?? item.real ?? item.id;
    }
    function child(item) { return Boolean(item && (item.parent !== null || item.real !== null && item.real !== item.id || item.display !== null && item.display !== item.id)); }
    function finishNode(nodeId, source) {
        if (nodeId === null) return;
        if (!records.has(nodeId)) record(nodeId);
        completed.set(nodeId, source);
    }
    function nodeProgress(item) { return item?.progressKnown && item.value !== null && item.max !== null && item.max > 0 ? clamp(item.value / item.max * 100, 0, 100) : null; }
    function snapshot() {
        const total = graph.reachable?.size ?? null;
        const counted = [...completed.keys()].filter(nodeId => graph.reachable ? graph.reachable.has(nodeId) : !child(records.get(nodeId)));
        const count = status === 'success' && total !== null ? total : counted.length;
        const current = active === null ? null : records.get(active);
        const shownId = current ? displayId(current) : null;
        // (part: the step inside a node that opened into steps of its own, whose measure value and max then are.)
        const node = current ? { id: shownId, ...(child(current) ? { part: current.id } : {}), label: graph.nodes.get(shownId)?.label ?? shownId, value: current.progressKnown ? current.value : null, max: current.progressKnown ? current.max : null, percent: nodeProgress(current) } : null;
        let percent = null;
        if (total !== null) {
            const fraction = current && graph.reachable.has(current.id) && !completed.has(current.id) && !child(current) ? (node?.percent ?? 0) / 100 : 0;
            percent = status === 'success' ? 100 : total > 0 ? Math.min(99, (count + fraction) / total * 100) : 0;
        }
        return { status, promptId, startedAt, endedAt, completed: count, total, percent, node, queueRemaining };
    }
    function setGraph(incoming, apiGraph, outputIds) {
        const graphPrompt = id(incoming);
        if (graphPrompt === null) return snapshot();
        const next = graphInfo(apiGraph, outputIds);
        graphs.delete(graphPrompt); graphs.set(graphPrompt, next);
        while (graphs.size > 8) graphs.delete(graphs.keys().next().value);
        if (promptId === graphPrompt || promptId === null && status === 'idle') {
            promptId = graphPrompt; graph = next;
        }
        return snapshot();
    }
    function event(type, detail = {}) {
        if (type === 'status') {
            const queue = number(detail?.exec_info?.queue_remaining ?? detail?.queue_remaining ?? detail?.status?.exec_info?.queue_remaining);
            if (queue !== null && queue >= 0) queueRemaining = Math.floor(queue);
            return snapshot();
        }
        if (type === 'disconnected') {
            if (!terminal.has(status)) status = 'disconnected';
            queueRemaining = null;
            return snapshot();
        }
        if (type === 'reconnected') return snapshot(); // A socket alone does not prove the run is still active.
        const incoming = promptFrom(detail);
        if ((detail?.prompt_id ?? detail?.promptId) != null && incoming === null) return snapshot();
        if (type === 'execution_start') {
            reset(incoming, clock(detail));
            return snapshot();
        }
        if (type === 'recover') {
            if (incoming === null) return snapshot();
            const knownStart = number(detail?.timestamp);
            if (incoming !== promptId) reset(incoming, knownStart);
            else {
                if (startedAt === null && knownStart !== null) startedAt = knownStart;
                if (!terminal.has(status)) status = 'running';
            }
            return snapshot();
        }
        if (!['executing', 'execution_cached', 'progress', 'progress_state', 'executed', 'execution_success', 'execution_error', 'execution_interrupted'].includes(type)) return snapshot();
        if (promptId !== null && incoming !== null && incoming !== promptId) return snapshot();
        if (terminal.has(status)) return snapshot();
        if (promptId === null && incoming !== null) {
            promptId = incoming; graph = graphs.get(incoming) ?? graph;
        }
        const nodeId = nodeFrom(detail);
        // Browser api.js dispatches executing as a string or null. Neither an
        // empty event nor the end-of-node marker is proof of workflow success.
        if (type === 'executing' && nodeId === null) { active = null; return snapshot(); }
        status = 'running';
        if (type === 'executing' || type === 'progress') {
            const currentId = nodeId ?? active;
            if (currentId !== null) {
                const item = record(currentId, detail, type === 'progress');
                item.state = 'running'; active = currentId;
                completed.delete(currentId);
            }
        } else if (type === 'execution_cached') {
            if (Array.isArray(detail?.nodes)) for (const cached of detail.nodes) finishNode(id(cached), 'cached');
        } else if (type === 'progress_state') {
            progressStateSeen = true;
            const nodes = detail?.nodes;
            const incomingRecords = nodes && typeof nodes === 'object' && !Array.isArray(nodes) ? Object.entries(nodes) : [];
            const running = [];
            for (const [fallbackId, value] of incomingRecords) {
                if (!value || typeof value !== 'object' || promptFrom(value) !== null && promptId !== null && promptFrom(value) !== promptId) continue;
                const currentId = nodeFrom(value) ?? id(fallbackId);
                if (currentId === null) continue;
                const item = record(currentId, value);
                if (item.state === 'finished') finishNode(currentId, 'finished');
                else if (item.state === 'running') { completed.delete(currentId); running.push(currentId); }
            }
            if (running.length) active = running.at(-1);
            else if (active !== null && records.get(active)?.state === 'finished') active = null;
        } else if (type === 'executed') {
            if (nodeId !== null) {
                record(nodeId, detail);
                // New Comfy versions can emit UI output before dynamic children
                // finish; progress_state is the authoritative completion event.
                if (!progressStateSeen) finishNode(nodeId, 'executed');
            }
        } else {
            if (Array.isArray(detail?.executed)) for (const finished of detail.executed) finishNode(id(finished), 'terminal');
            if (nodeId !== null) { record(nodeId, detail); active = nodeId; }
            status = type === 'execution_success' ? 'success' : type === 'execution_error' ? 'error' : 'interrupted';
            endedAt = clock(detail);
            if (status === 'success') active = null;
        }
        return snapshot();
    }
    return { event, setGraph, snapshot };
}
