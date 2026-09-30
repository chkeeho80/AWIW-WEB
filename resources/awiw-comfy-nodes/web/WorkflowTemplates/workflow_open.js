import { arrangeRecipeNodes, recipeNodeGeometry, validateRecipeInputs, workflowOptions } from "./workflow_recipes.js";

const MAX_PROMPT_LENGTH = 262_144;
const copy = (value) => structuredClone(value);
const uuid = () => globalThis.crypto?.randomUUID?.()
    ?? `awiw-workflow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
export const workflowError = (code, message) => Object.assign(new Error(message), { code });
const sameWorkflow = (a, b) => Boolean(a && b && (a === b || (a.path && a.path === b.path)));
const rootOf = (app) => app?.rootGraph ?? app?.canvas?.graph?.rootGraph ?? app?.graph?.rootGraph ?? app?.graph;

function nextLayoutFrame() {
    return new Promise((resolve) => {
        // Background tabs can suspend RAF. Keep creation bounded there too.
        let frame = null;
        const timer = setTimeout(() => {
            if (frame !== null) globalThis.cancelAnimationFrame?.(frame);
            resolve();
        }, 80);
        if (typeof globalThis.requestAnimationFrame === "function") {
            frame = globalThis.requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
        }
    });
}

export async function settleRecipeLayout(app, workflow, { isCurrent = () => true, waitForFrame = nextLayoutFrame } = {}) {
    const root = rootOf(app);
    const nodes = workflow.nodes.map((entry) => root?.getNodeById?.(entry.id)
        ?? root?._nodes?.find((node) => String(node.id) === String(entry.id)));
    if (nodes.some((node) => !node || !node.pos || !node.size)) return false;
    let expectedPositions = nodes.map((node) => [...node.pos]);
    let lastSizes = "";
    let quietFrames = 0;
    let arranged = false;
    for (let frame = 0; frame < 36; frame++) {
        await waitForFrame();
        if (!isCurrent() || rootOf(app) !== root) return false;
        if (nodes.some((node) => (root.getNodeById?.(node.id)
            ?? root._nodes?.find((entry) => String(entry.id) === String(node.id))) !== node)) return false;
        // This is initial placement only. Once the user starts arranging the
        // canvas, no delayed panel measurement may undo their own placement.
        if (nodes.some((node, index) => node.pos[0] !== expectedPositions[index][0]
            || node.pos[1] !== expectedPositions[index][1])) return false;
        const sizes = JSON.stringify(nodes.map((node) => recipeNodeGeometry(node)));
        quietFrames = sizes === lastSizes ? quietFrames + 1 : 0;
        if (sizes !== lastSizes) {
            arrangeRecipeNodes(nodes);
            expectedPositions = nodes.map((node) => [...node.pos]);
            lastSizes = sizes;
            arranged = true;
        }
        // Give Vue mount, DOM panel hydration and ResizeObserver feedback
        // several frames, then stop; this is not a persistent auto-layout.
        if (frame >= 11 && quietFrames >= 8) break;
    }
    if (arranged && isCurrent() && rootOf(app) === root) {
        app.canvas?.setDirty?.(true, true);
        try { app.canvas?.fitViewToSelectionAnimated?.(); } catch { /* A view animation must not invalidate a valid workflow. */ }
    }
    return arranged;
}

/** Owns only newly generated tabs. Existing tabs and their Undo trackers remain native. */
export function createWorkflowTemplates({ app, fetchCatalog, listRecipes, buildRecipe, createNode, waitForLayoutFrame }) {
    let catalog = null;
    let catalogFingerprint = "";
    let catalogToken = "";
    let applying = false;
    let configuring = false;
    let foreignLoadRevision = 0;
    let operation = null;

    const recipesFor = (snapshot) => listRecipes(snapshot);
    function remember(snapshot, recipes) {
        const fingerprint = JSON.stringify({ recipes, options: workflowOptions(snapshot) });
        if (fingerprint !== catalogFingerprint) {
            catalogToken = uuid();
            catalogFingerprint = fingerprint;
        }
        catalog = snapshot;
        return fingerprint;
    }
    async function discover() {
        const snapshot = await fetchCatalog();
        const recipes = recipesFor(snapshot);
        remember(snapshot, recipes);
        return { catalogToken, recipes, options: workflowOptions(snapshot) };
    }

    function verifyGraph(workflow) {
        const actual = rootOf(app)?.serialize?.();
        if (!actual || actual.id !== workflow.id || actual.nodes?.length !== workflow.nodes?.length) return false;
        const expectedNodes = new Map(workflow.nodes.map((node) => [String(node.id), node]));
        if (!actual.nodes.every((node) => {
            const expected = expectedNodes.get(String(node.id));
            return expected && node.type === expected.type
                && JSON.stringify(node.widgets_values ?? []) === JSON.stringify(expected.widgets_values ?? [])
                && JSON.stringify(node.properties?.awiw_wireless_sources ?? {}) === JSON.stringify(expected.properties?.awiw_wireless_sources ?? {});
        })) return false;
        return JSON.stringify(actual.links ?? []) === JSON.stringify(workflow.links ?? []);
    }

    async function apply(request, { isCurrent = () => true } = {}) {
        if (applying) throw workflowError("transfer-busy", "Another workflow is being created.");
        if (!catalog || !catalogToken || request.catalogToken !== catalogToken) throw workflowError("stale-catalog", "Refresh the workflow choices before creating a workflow.");
        if (typeof request.recipeId !== "string" || !request.recipeId || request.recipeId.length > 100) throw workflowError("invalid-recipe", "Choose a workflow template.");
        if (typeof request.prompt !== "string" || request.prompt.length > MAX_PROMPT_LENGTH) throw workflowError("invalid-prompt", "Use a prompt of at most 262144 characters.");
        validateRecipeInputs(request);
        if (request.useMultilineText !== undefined && typeof request.useMultilineText !== "boolean") throw workflowError("invalid-option", "Choose whether to include a Multiline Text node.");
        for (const key of ["useRefiner", "useUpscale"]) {
            if (request[key] !== undefined && typeof request[key] !== "boolean") throw workflowError("invalid-option", "Choose which processing nodes to include.");
        }
        for (const key of ["width", "height"]) {
            if (!Number.isInteger(request[key]) || request[key] < 512 || request[key] > 2048 || request[key] % 64) {
                throw workflowError("invalid-resolution", "Choose a width and height from 512 to 2048, in multiples of 64.");
            }
        }
        applying = true;
        let created = null;
        let previous = null;
        let previousSnapshot = null;
        let store = null;
        let loadStarted = false;
        let completed = false;
        let startRevision;
        try {
            const expectedFingerprint = catalogFingerprint;
            const fresh = await fetchCatalog();
            const recipes = recipesFor(fresh);
            const freshFingerprint = remember(fresh, recipes);
            if (request.catalogToken !== catalogToken || freshFingerprint !== expectedFingerprint) {
                throw workflowError("stale-catalog", "The available models changed. Refresh the workflow choices.");
            }
            const recipe = recipes.find((entry) => entry.id === request.recipeId);
            if (!recipe?.available) throw workflowError("recipe-unavailable", recipe?.reason || "This workflow is not available with the installed models.");
            if (!isCurrent()) throw workflowError("stale-session", "The ComfyUI frame changed.");
            if (configuring) throw workflowError("workflow-loading", "Wait for the current workflow to finish loading.");
            store = app?.extensionManager?.workflow;
            const root = rootOf(app);
            if (!store?.createNewTemporary || !store?.openWorkflow || !store?.closeWorkflow
                || typeof app?.loadGraphData !== "function" || typeof root?.serialize !== "function") {
                throw workflowError("unsupported-frontend", "This ComfyUI frontend cannot safely create a separate workflow tab.");
            }
            if (store.isBusy) throw workflowError("workflow-busy", "Wait for the current workflow operation to finish.");
            previous = store.activeWorkflow;
            if (!previous) throw workflowError("no-workflow", "Wait for ComfyUI to finish opening its workspace.");
            const generated = buildRecipe({ recipeId: request.recipeId, snapshot: fresh, createNode,
                width: request.width, height: request.height, prompt: request.prompt, useMultilineText: request.useMultilineText ?? false,
                useRefiner: request.useRefiner ?? false, useUpscale: request.useUpscale ?? false,
                modelName: request.modelName ?? "", vaeName: request.vaeName ?? "", negativePrompt: request.negativePrompt ?? "",
                generation: request.generation ?? {}, loras: request.loras ?? [],
                output: request.output, refiner: request.refiner, upscale: request.upscale });
            let workflow;
            try { workflow = copy(generated.workflow); }
            finally { generated.dispose?.(); }
            workflow.id = uuid();
            previousSnapshot = copy(root.serialize());
            startRevision = foreignLoadRevision;
            operation = { id: workflow.id, restoringId: null };
            created = store.createNewTemporary(`${generated.name || recipe.name}.json`, workflow);
            if (!created || sameWorkflow(created, previous)) throw workflowError("create-failed", "ComfyUI did not create a separate workflow tab.");
            // Loading the temporary record does not activate it. The native load
            // must still freeze the OLD canvas while the OLD tab is active.
            await created.load?.();
            if (!isCurrent() || foreignLoadRevision !== startRevision || configuring
                || !sameWorkflow(store.activeWorkflow, previous) || rootOf(app) !== root) {
                throw workflowError("stale-workflow", "The current workflow changed. Try creating the template again.");
            }
            loadStarted = true;
            await app.loadGraphData(workflow, true, true, created, {
                checkForRerouteMigration: false,
            });
            if (!isCurrent() || foreignLoadRevision !== startRevision) {
                throw workflowError("stale-workflow", "The workflow changed while the template was opening.");
            }
            // Native configure errors can be swallowed by loadGraphData. A
            // resolved Promise alone is not proof that our graph was loaded.
            if (!sameWorkflow(store.activeWorkflow, created) || !verifyGraph(workflow)) throw workflowError("load-failed", "ComfyUI could not verify the generated workflow.");
            await settleRecipeLayout(app, workflow, {
                isCurrent: () => isCurrent() && foreignLoadRevision === startRevision && sameWorkflow(store.activeWorkflow, created),
                waitForFrame: waitForLayoutFrame,
            });
            if (!isCurrent() || foreignLoadRevision !== startRevision || !sameWorkflow(store.activeWorkflow, created)) {
                throw workflowError("stale-workflow", "The workflow changed while the template was opening.");
            }
            completed = true;
            return { ok: true, status: "created", recipeId: request.recipeId, catalogToken: request.catalogToken,
                workflowName: created.name || generated.name || recipe.name, nodeCount: workflow.nodes.length,
                useMultilineText: request.useMultilineText ?? false,
                useRefiner: request.useRefiner ?? false, useUpscale: request.useUpscale ?? false,
                ...generated.settings };
        } catch (error) {
            const ownsCurrent = store && (sameWorkflow(store.activeWorkflow, created) || sameWorkflow(store.activeWorkflow, previous));
            const noForeignLoad = startRevision === undefined || foreignLoadRevision === startRevision;
            if (created && loadStarted && previousSnapshot && ownsCurrent && noForeignLoad && isCurrent()) {
                try {
                    // A failed configure can leave a partial NEW graph under
                    // the OLD active tab. Give that canvas to our disposable
                    // tab before native recovery captures it into a tracker.
                    if (sameWorkflow(store.activeWorkflow, previous)) await store.openWorkflow(created);
                    if (!isCurrent() || foreignLoadRevision !== startRevision || !sameWorkflow(store.activeWorkflow, created)) {
                        throw workflowError("recovery-conflict", "The active workflow changed during recovery.");
                    }
                    operation.restoringId = previousSnapshot.id;
                    await app.loadGraphData(previousSnapshot, true, true, previous, {
                        checkForRerouteMigration: false, skipAssetScans: true,
                    });
                    if (!sameWorkflow(store.activeWorkflow, previous) || !verifyGraph(previousSnapshot)) {
                        throw workflowError("recovery-failed", "The previous workflow could not be restored automatically.");
                    }
                } catch (recoveryError) {
                    throw workflowError("recovery-failed", `${error.message} ${recoveryError.message} The previous workflow remains in its tab.`);
                }
            }
            throw error;
        } finally {
            // Never remove another tab or close the active graph. A concurrent
            // user switch can leave our successfully opened tab visible; keep it.
            if (!completed && created && store && !sameWorkflow(store.activeWorkflow, created)) {
                try { await store.closeWorkflow(created); } catch { /* An inactive temporary tab can be closed normally by the user. */ }
            }
            operation = null;
            configuring = false;
            applying = false;
        }
    }
    return {
        discover, apply,
        beforeConfigureGraph(data) {
            configuring = true;
            if (!operation || (data?.id !== operation.id && data?.id !== operation.restoringId)) foreignLoadRevision++;
        },
        afterConfigureGraph() { configuring = false; },
    };
}
