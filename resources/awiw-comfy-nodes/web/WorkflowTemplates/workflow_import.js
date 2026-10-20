import { patchWirelessInputs } from "../_awiw_core/wireless_autolink.js";
import { restoreWorkflowWirelessSources, sameExecutionPrompt } from "../_awiw_core/workflow_wireless_restore.js";

// Import the saved graph through ComfyUI's native loaders. This path deliberately
// does not instantiate an AWIW recipe, arrange UI nodes, or substitute models.
export const WORKFLOW_IMPORT_CHANNEL = "awiw-comfy-workflow-import";
export const MAX_IMPORT_BYTES = 3_500_000;
export const MAX_IMPORT_NODES = 2000;
const clone = (value) => structuredClone(value);
const error = (code, message) => Object.assign(new Error(message), { code });
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const same = (a, b) => Boolean(a && b && (a === b || (a.path && a.path === b.path)));
const rootOf = (app) => app?.rootGraph ?? app?.canvas?.graph?.rootGraph ?? app?.graph;
const id = () => globalThis.crypto?.randomUUID?.() ?? `awiw-import-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const validId = (value) => (typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f]/.test(value))
    || (Number.isSafeInteger(value) && value >= 0);

function jsonOnly(value, depth = 0) {
    if (depth > 128) throw error("invalid-workflow", "The workflow is nested too deeply.");
    if (value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return;
    if (!record(value) && !Array.isArray(value)) throw error("invalid-workflow", "The workflow must contain JSON data only.");
    if (record(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw error("invalid-workflow", "The workflow must contain JSON objects only.");
    for (const item of Object.values(value)) jsonOnly(item, depth + 1);
}

function nodeIds(nodes) {
    const ids = nodes.map((node) => String(node.id));
    if (new Set(ids).size !== ids.length) throw error("invalid-workflow", "The workflow contains duplicate node IDs.");
    return ids;
}

export function validateWorkflowImport(request) {
    if (!record(request) || !["comfy-ui", "comfy-api"].includes(request.format)) throw error("invalid-workflow", "Choose a ComfyUI workflow.");
    if (typeof request.name !== "string" || !request.name.trim() || request.name.length > 240 || /[\u0000-\u001f]/.test(request.name)) {
        throw error("invalid-workflow-name", "Use an image name of at most 240 characters.");
    }
    const workflow = request.workflow;
    if (!record(workflow)) throw error("invalid-workflow", "The image does not contain a valid workflow object.");
    jsonOnly(workflow);
    if (new TextEncoder().encode(JSON.stringify(workflow)).byteLength > MAX_IMPORT_BYTES) throw error("workflow-too-large", "The workflow exceeds the 3.5 MB import limit.");
    let nodes;
    let total = 0;
    if (request.format === "comfy-ui") {
        function validateGraph(graph) {
            if (!record(graph) || !Array.isArray(graph.nodes)) throw error("invalid-workflow", "The workflow has no node list.");
            total += graph.nodes.length;
            if (total > MAX_IMPORT_NODES) throw error("workflow-too-large", "The workflow exceeds the 2000 node import limit.");
            for (const node of graph.nodes) {
                if (!record(node) || !validId(node.id) || typeof node.type !== "string" || !node.type || node.type.length > 512) {
                    throw error("invalid-workflow", "The workflow contains an invalid node.");
                }
                for (const field of ["pos", "size"]) if (node[field] !== undefined) {
                    const pair = node[field];
                    // Older LiteGraph exports stringify typed arrays as {0:x,1:y}.
                    if ((!Array.isArray(pair) && !record(pair)) || !Number.isFinite(pair[0]) || !Number.isFinite(pair[1])
                        || (Array.isArray(pair) && pair.length !== 2)) throw error("invalid-workflow", "The workflow contains invalid node geometry.");
                }
            }
            nodeIds(graph.nodes);
            if (graph.links !== undefined && !Array.isArray(graph.links)) throw error("invalid-workflow", "The workflow contains an invalid link list.");
            if (graph.definitions?.subgraphs !== undefined) {
                if (!Array.isArray(graph.definitions.subgraphs)) throw error("invalid-workflow", "The workflow contains invalid subgraphs.");
                for (const subgraph of graph.definitions.subgraphs) validateGraph(subgraph);
            }
        }
        validateGraph(workflow);
        nodes = workflow.nodes;
    } else {
        const entries = Object.entries(workflow);
        total = entries.length;
        if (!total || total > MAX_IMPORT_NODES) throw error("workflow-too-large", "Use an API workflow with 1 to 2000 nodes.");
        const nativeIds = entries.map(([key]) => String(Number.isNaN(Number(key)) ? key : Number(key)));
        if (new Set(nativeIds).size !== entries.length) throw error("invalid-workflow", "The API workflow contains duplicate native node IDs.");
        for (const [key, node] of entries) {
            if (!validId(key) || !record(node) || typeof node.class_type !== "string" || !node.class_type || node.class_type.length > 512 || !record(node.inputs)) {
                throw error("invalid-workflow", "The API workflow contains an invalid node.");
            }
            for (const input of Object.values(node.inputs)) if (Array.isArray(input) && (input.length !== 2 || !validId(input[0])
                || !Number.isSafeInteger(input[1]) || input[1] < 0 || !Object.hasOwn(workflow, String(input[0])))) {
                throw error("invalid-workflow", "The API workflow contains an invalid node connection.");
            }
        }
        nodes = nativeIds.map((nodeId) => ({ id: nodeId }));
    }
    if (!nodes.length) throw error("invalid-workflow", "The image's workflow contains no nodes.");
    // The name becomes a native temporary filename, never a path supplied by the image.
    const name = request.name.trim().replace(/[\\/:*?"<>|]/g, "_").replace(/\.json$/i, "");
    return { name: `${name}.json`, workflow: clone(workflow), format: request.format, ids: nodeIds(nodes), total };
}

/** Owns a newly created unsaved tab; never edits or resets an existing tracker. */
export function createWorkflowImport({ app }) {
    let applying = false;
    let configuring = false;
    let revision = 0;
    let operation = null;
    const supported = () => {
        const store = app?.extensionManager?.workflow;
        return !!(store?.createNewTemporary && store?.openWorkflow && store?.closeWorkflow
            && typeof app?.loadGraphData === "function" && typeof rootOf(app)?.serialize === "function");
    };
    function readyStore() {
        const store = app?.extensionManager?.workflow;
        if (!store || configuring) throw error("workflow-loading", "Wait for ComfyUI to finish loading its workspace.");
        if (store.isBusy) throw error("workflow-busy", "Wait for the current workflow operation to finish.");
        // During cold startup the native extension is initialized before its
        // first workflow. Do not read app.graph/rootGraph until a tab exists:
        // some frontend versions expose getters that warn or throw this early.
        if (!store.activeWorkflow) throw error("no-workflow", "Wait for ComfyUI to finish opening its workspace.");
        if (typeof rootOf(app)?.serialize !== "function") throw error("workflow-loading", "Wait for ComfyUI to finish initializing its canvas.");
        return store;
    }
    function discover() {
        readyStore();
        return { formats: supported() ? ["comfy-ui", ...(typeof app.loadApiJson === "function" ? ["comfy-api"] : [])] : [],
            maxBytes: MAX_IMPORT_BYTES, maxNodes: MAX_IMPORT_NODES };
    }
    function verifies(expectedId, expectedIds) {
        const actual = rootOf(app)?.serialize?.();
        return !!actual && (expectedId === null || actual.id === expectedId) && Array.isArray(actual.nodes)
            && actual.nodes.length === expectedIds.length && actual.nodes.every((node) => expectedIds.includes(String(node.id)));
    }
    async function executionPrompt() {
        // The native extension patches queuePrompt, not graphToPrompt. Apply
        // that same pure compiler explicitly without submitting any execution.
        const queue = await app.graphToPrompt();
        patchWirelessInputs(queue);
        return queue.output;
    }
    async function apply(request, { isCurrent = () => true } = {}) {
        if (applying) throw error("transfer-busy", "Another workflow is opening.");
        const imported = validateWorkflowImport(request);
        if (!isCurrent()) throw error("stale-session", "The ComfyUI frame changed.");
        const store = readyStore();
        if (!supported() || (imported.format === "comfy-api" && typeof app.loadApiJson !== "function")) {
            throw error("unsupported-frontend", "This ComfyUI frontend cannot safely open this workflow in a separate tab.");
        }
        const previous = store.activeWorkflow;
        const root = rootOf(app);
        const snapshot = clone(root.serialize());
        const startRevision = revision;
        let created = null, started = false, completed = false;
        const graphId = id();
        const graph = imported.format === "comfy-ui" ? imported.workflow : { nodes: [], links: [], groups: [], extra: {}, version: 0.4 };
        graph.id = graphId;
        applying = true;
        operation = { id: graphId, restoringId: null };
        try {
            created = store.createNewTemporary(imported.name, graph);
            if (!created || same(created, previous)) throw error("create-failed", "ComfyUI did not create a separate workflow tab.");
            await created.load?.();
            if (!isCurrent() || revision !== startRevision || configuring || !same(store.activeWorkflow, previous) || rootOf(app) !== root) {
                throw error("stale-workflow", "The current workflow changed. Open the image again.");
            }
            started = true;
            // Native load freezes the old graph before activating the new record.
            // Passing the record (not its name) prevents filename-based tab reuse.
            if (imported.format === "comfy-ui") await app.loadGraphData(graph, true, true, created, { checkForRerouteMigration: true });
            else await app.loadApiJson(imported.workflow, created, {});
            if (!isCurrent() || revision !== startRevision) {
                throw error("stale-workflow", "The workflow changed while the image was opening.");
            }
            // Missing custom nodes remain valid native placeholders. Native
            // migrations may rename types/widgets, so verify identity and count.
            if (!same(store.activeWorkflow, created) || !verifies(imported.format === "comfy-ui" ? graphId : null, imported.ids)) throw error("load-failed", "ComfyUI could not preserve every imported node.");
            if (imported.format === "comfy-api" && typeof app.graphToPrompt === "function") {
                const ownsImported = () => isCurrent() && revision === startRevision && same(store.activeWorkflow, created);
                const wired = clone(rootOf(app).serialize());
                let originalMatches = false;
                try { originalMatches = sameExecutionPrompt(await executionPrompt(), imported.workflow); }
                catch { /* Missing native node implementations remain wired placeholders. */ }
                if (!ownsImported()) throw error("stale-workflow", "The workflow changed while its connections were being restored.");
                const restored = originalMatches ? restoreWorkflowWirelessSources(wired, imported.workflow) : null;
                if (restored?.converted) {
                    restored.workflow.id ??= id();
                    operation.restoringId = restored.workflow.id;
                    let proven = false;
                    try {
                        await app.loadGraphData(restored.workflow, true, true, created, { checkForRerouteMigration: false, skipAssetScans: true });
                        if (!ownsImported()) throw error("stale-workflow", "The workflow changed while its connections were being restored.");
                        proven = verifies(restored.workflow.id, imported.ids) && sameExecutionPrompt(await executionPrompt(), imported.workflow);
                        if (!ownsImported()) throw error("stale-workflow", "The workflow changed while its connections were being checked.");
                        if (proven) {
                            // Native beforeLoadNewGraph persists the outgoing
                            // tracker; afterLoadNewGraph resets the new baseline
                            // but does not persist it. Enter once more with the
                            // verified same owned graph so browser/tab recovery
                            // receives the wireless state, not the old wires.
                            const retained = clone(rootOf(app).serialize());
                            operation.restoringId = retained.id;
                            await app.loadGraphData(retained, true, true, created, { checkForRerouteMigration: false, skipAssetScans: true });
                            if (!ownsImported()) throw error("stale-workflow", "The workflow changed while its restored connections were being retained.");
                            proven = verifies(retained.id, imported.ids) && sameExecutionPrompt(await executionPrompt(), imported.workflow);
                        }
                    } catch (failure) {
                        if (!ownsImported()) throw failure;
                        proven = false;
                        // A native extension may not preserve a widget/socket
                        // during reload. Fall back to the original wired import.
                    }
                    if (!ownsImported()) throw error("stale-workflow", "The workflow changed while its connections were being checked.");
                    if (!proven) {
                        wired.id ??= id();
                        operation.restoringId = wired.id;
                        await app.loadGraphData(wired, true, true, created, { checkForRerouteMigration: false, skipAssetScans: true });
                        if (!ownsImported() || !verifies(wired.id, imported.ids)) throw error("load-failed", "ComfyUI could not preserve the original wired workflow.");
                        if (!sameExecutionPrompt(await executionPrompt(), imported.workflow)) throw error("load-failed", "ComfyUI could not preserve the original execution settings.");
                        if (!ownsImported()) throw error("stale-workflow", "The workflow changed while the original connections were being restored.");
                        // Persist the fallback too: the previous reload may
                        // have cached an unverified intermediate wireless state.
                        const retained = clone(rootOf(app).serialize());
                        operation.restoringId = retained.id;
                        await app.loadGraphData(retained, true, true, created, { checkForRerouteMigration: false, skipAssetScans: true });
                        if (!ownsImported() || !verifies(retained.id, imported.ids)) throw error("load-failed", "ComfyUI could not retain the original wired workflow.");
                        if (!sameExecutionPrompt(await executionPrompt(), imported.workflow)) throw error("load-failed", "ComfyUI could not retain the original execution settings.");
                        if (!ownsImported()) throw error("stale-workflow", "The workflow changed while its original settings were being retained.");
                    }
                }
            }
            completed = true;
            return { status: "opened", workflowName: created.name || imported.name.replace(/\.json$/i, ""), nodeCount: imported.total,
                format: imported.format, workflowId: rootOf(app).serialize().id };
        } catch (failure) {
            const ownsCurrent = same(store.activeWorkflow, created) || same(store.activeWorkflow, previous);
            if (created && started && ownsCurrent && revision === startRevision && isCurrent()) {
                try {
                    // A failed native configure can leave a partial imported
                    // canvas under the old tab. Capture it only into our own tab.
                    if (same(store.activeWorkflow, previous)) await store.openWorkflow(created);
                    if (!isCurrent() || revision !== startRevision || !same(store.activeWorkflow, created)) throw error("recovery-conflict", "The active workflow changed during recovery.");
                    operation.restoringId = snapshot.id;
                    await app.loadGraphData(snapshot, true, true, previous, { checkForRerouteMigration: false, skipAssetScans: true });
                    if (!same(store.activeWorkflow, previous) || !verifies(snapshot.id, nodeIds(snapshot.nodes))) throw error("recovery-failed", "The previous workflow could not be restored automatically.");
                } catch (recoveryFailure) {
                    throw error("recovery-failed", `${failure.message} ${recoveryFailure.message} The previous workflow remains in its tab.`);
                }
            }
            throw failure;
        } finally {
            if (!completed && created && !same(store.activeWorkflow, created)) {
                try { await store.closeWorkflow(created); } catch { /* Only our inactive temporary record is eligible for cleanup. */ }
            }
            operation = null; configuring = false; applying = false;
        }
    }
    return { discover, apply,
        beforeConfigureGraph(data) {
            configuring = true;
            if (!operation || (data?.id !== operation.id && data?.id !== operation.restoringId)) revision++;
        },
        afterConfigureGraph() { configuring = false; },
    };
}
