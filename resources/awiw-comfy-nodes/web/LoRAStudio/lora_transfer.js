import { indexLiveGraph } from "../_awiw_core/live_graph.js";
import { changeGraph, widgetOf } from "../_awiw_core/preset_flow.js";
import { transferError } from "./lora_handoff.js";
import { MAX_ROWS, MAX_TRIGGER_LENGTH, MAX_TRIGGER_WORDS, nameKey, NODE_ID, parseRows, usableName } from "./lora_rows.js";

// A LoRA sent from the AWIW app into the workflow that is open: which LoRA Studios there are, and adding it to the chosen ones.

const targetIds = new WeakMap();
const text = (value) => String(value ?? "");
let context = null, revision = 0, configuring = false, opened = false;

export const workflowOpening = () => { revision += 1; configuring = true; };
export const workflowOpened = () => { configuring = false; opened = true; };


function currentContext(app) {
    if (configuring) throw transferError("workflow-loading", "Wait for the current workflow to finish loading.");
    const root = app.canvas?.graph?.rootGraph ?? app.rootGraph ?? app.graph;
    if (!root) throw transferError("no-workflow", "Open a ComfyUI workflow first.");
    const workflow = app.extensionManager?.workflow?.activeWorkflow ?? null;
    const identity = [workflow?.id, workflow?.path].map(text).join("\n");
    if (context?.root !== root || context.workflow !== workflow || context.identity !== identity || context.revision !== revision) {
        context = { root, workflow, identity, revision, token: `workflow-${crypto.randomUUID()}` };
    }
    return context;
}


/** The LoRA Studios of the open workflow. One inside a subgraph used twice has no single place, so it is left out. */
function records({ root }) {
    const found = indexLiveGraph(root).filter((record) => (record.node.comfyClass ?? record.node.type) === NODE_ID);
    return found.filter((record) => found.filter((other) => other.node === record.node).length === 1).map((record) => {
        if (!targetIds.has(record.node)) targetIds.set(record.node, `studio-${crypto.randomUUID()}`);
        return { ...record, targetId: targetIds.get(record.node) };
    });
}


export async function discover(app) {
    // The app may ask while ComfyUI is still starting. Its workflow is opened first and named a moment later, and only then is it
    // the one a LoRA can be sent to.
    for (let tries = 0; tries < 80 && !(opened && app.extensionManager?.workflow?.activeWorkflow); tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const now = currentContext(app);
    return {
        workflowToken: now.token,
        workflowName: text(now.workflow?.name || now.workflow?.title || now.workflow?.filename || "Current workflow"),
        targets: records(now).map(({ node, targetId, scope }) => ({
            targetId, nodeId: node.id, title: text(node.title || "LoRA Studio"), scope: scope || "root",
            rowCount: parseRows(widgetOf(node, "lora_stack_json")?.value).rows.length,
        })),
    };
}


function chosenRecords(request, now) {
    if (request.workflowToken !== now.token) throw transferError("stale-workflow", "The workflow changed. Choose a target again.");
    const ids = request.targetIds;
    if (request.create === true) {
        if (ids !== undefined && (!Array.isArray(ids) || ids.length)) throw transferError("invalid-target", "Choose existing targets or create one node.");
        return [];
    }
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_ROWS || new Set(ids).size !== ids.length
        || ids.some((id) => typeof id !== "string" || !id || id.length > 200)) throw transferError("invalid-target", "Choose an exact LoRA Studio target.");
    const live = new Map(records(now).map((record) => [record.targetId, record])), chosen = ids.map((id) => live.get(id));
    if (chosen.some((record) => !record)) throw transferError("stale-target", "A selected LoRA Studio is no longer in this workflow.");
    return chosen;
}


function checkedLoRA({ lora }) {
    const name = typeof lora?.name === "string" ? usableName(lora.name) : "";
    if (!name || lora.name.length > 1024) throw transferError("invalid-lora", "Choose an installed LoRA file.");
    const strengths = [lora.strengthModel ?? 1, lora.strengthClip ?? 1], words = lora.trainedWords ?? [];
    if (strengths.some((value) => typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 100)) {
        throw transferError("invalid-strength", "LoRA weights must be numbers between -100 and 100.");
    }
    if (!Array.isArray(words) || words.length > MAX_TRIGGER_WORDS || words.some((word) => typeof word !== "string" || word.length > MAX_TRIGGER_LENGTH)) {
        throw transferError("invalid-triggers", "The LoRA trigger words are invalid.");
    }
    return { name, strengthModel: strengths[0], strengthClip: strengths[1], words };
}


/** The middle of what is on screen, or beside the other nodes when a subgraph is open. */
function placeFor(app, node, root) {
    const canvas = app.canvas, [width, height] = node.size;
    if (canvas?.graph === root && canvas.visible_area) {
        const [left, top, wide, high] = canvas.visible_area;
        if (wide > 0 && high > 0) return [left + (wide - width) / 2, top + (high - height) / 2];
    }
    const others = (root._nodes ?? []).filter((item) => item !== node);
    return others.length ? [Math.max(...others.map((item) => item.pos[0] + item.size[0])) + 48, Math.min(...others.map((item) => item.pos[1]))] : [100, 100];
}


/** `studioOf(node)` gives a node's LoRA list, `readCatalog()` asks ComfyUI which LoRAs it has now. */
export async function apply(app, request, { isCurrent = () => true } = {}, { studioOf, readCatalog }) {
    const now = currentContext(app), lora = checkedLoRA(request);
    chosenRecords(request, now);
    let catalog;
    try { catalog = await readCatalog(); } catch { throw transferError("catalog-unavailable", "ComfyUI could not verify its installed LoRA catalog."); }
    if (!isCurrent() || currentContext(app) !== now) throw transferError("stale-workflow", "The workflow changed while checking the LoRA.");
    const slashes = (value) => text(value).replaceAll("\\", "/");
    const name = catalog.find((candidate) => slashes(candidate) === slashes(lora.name));
    if (!name) throw transferError("not-installed", "This LoRA is not installed in the connected ComfyUI environment.");
    // Everything that could fail is checked before the first node is changed.
    const targets = chosenRecords(request, now).map((record) => ({ ...record, studio: studioOf(record.node) }));
    for (const { studio, node } of targets) {
        if (!studio) throw transferError("unavailable-target", "A selected LoRA Studio cannot be edited.");
        if (["invalid", "oversized"].includes(parseRows(widgetOf(node, "lora_stack_json")?.value).kind)) throw transferError("invalid-stack", "A selected LoRA Studio has invalid saved stack data.");
        if (studio.rows.length >= MAX_ROWS) throw transferError("stack-full", `A LoRA Studio holds up to ${MAX_ROWS} LoRAs.`);
    }
    return changeGraph(app, now.root, () => {
        if (request.create === true) {
            const node = globalThis.LiteGraph?.createNode?.(NODE_ID);
            if (!node) throw transferError("create-unavailable", "ComfyUI cannot create a LoRA Studio node here.");
            now.root.add(node);
            node.pos = placeFor(app, node, now.root);
            const record = records(now).find((candidate) => candidate.node === node), studio = studioOf(node);
            if (!record || !studio) { now.root.remove?.(node); throw transferError("create-failed", "The new LoRA Studio could not be added to the workflow."); }
            targets.push({ ...record, studio });
        }
        return {
            workflowToken: now.token, created: request.create === true,
            results: targets.map(({ studio, targetId }) => {
                if (studio.rows.some((row) => nameKey(row.name) === nameKey(name))) return { targetId, status: "already-present", name };
                return { targetId, status: "added", rowId: studio.add(name, lora), name };
            }),
        };
    });
}
