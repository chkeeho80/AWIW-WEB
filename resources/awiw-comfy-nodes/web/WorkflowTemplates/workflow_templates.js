import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { listRecipes, buildRecipe } from "./workflow_recipes.js";
import { createWorkflowTemplates } from "./workflow_open.js";
import { installWorkflowHandoffBridge } from "./workflow_handoff.js";
import { createWorkflowImport, MAX_IMPORT_BYTES, WORKFLOW_IMPORT_CHANNEL } from "./workflow_import.js";

function schemaChoices(info, nodeType, name) {
    const input = info?.[nodeType]?.input;
    const definition = input?.required?.[name] ?? input?.optional?.[name];
    const values = Array.isArray(definition?.[0]) ? definition[0] : definition?.[1]?.options;
    return Array.isArray(values) ? values.filter((value) => typeof value === "string" && value && !value.startsWith("__")) : [];
}

const transfer = createWorkflowTemplates({
    app, listRecipes, buildRecipe,
    createNode: (type) => globalThis.LiteGraph?.createNode?.(type),
    async fetchCatalog() {
        const urls = ["/anythingwhatiwant/model-studio", "/object_info/Anythingwhatiwant_LoRAStudio", "/object_info/Anythingwhatiwant_SamplerStudio"];
        const [snapshot, loraInfo, samplerInfo] = await Promise.all(urls.map(async (url) => {
            const response = await api.fetchApi(url, { cache: "no-store" });
            if (!response.ok) throw Object.assign(new Error("The installed model and sampler catalog could not be read."), { code: "catalog-unavailable" });
            return response.json();
        }));
        if (!Array.isArray(snapshot?.profiles)) throw Object.assign(new Error("The installed model catalog is incomplete."), { code: "catalog-unavailable" });
        const samplers = schemaChoices(samplerInfo, "Anythingwhatiwant_SamplerStudio", "sampler_name");
        const schedulers = schemaChoices(samplerInfo, "Anythingwhatiwant_SamplerStudio", "scheduler");
        if (!samplers.length || !schedulers.length || !loraInfo?.Anythingwhatiwant_LoRAStudio?.input) {
            throw Object.assign(new Error("The installed AWIW node schemas are incomplete. Update the nodes and reload ComfyUI."), { code: "catalog-unavailable" });
        }
        return { ...snapshot, workflowOptions: { loras: schemaChoices(loraInfo, "Anythingwhatiwant_LoRAStudio", "lora_name"),
            samplers, schedulers, vaes: snapshot.assets?.vae ?? [] } };
    },
});
const importer = createWorkflowImport({ app });
let bridge = null;
let importBridge = null;
let opening = false;
const exclusive = (apply) => async (...args) => {
    if (opening) throw Object.assign(new Error("Another workflow is opening."), { code: "transfer-busy" });
    opening = true;
    try { return await apply(...args); }
    finally { opening = false; }
};
function ensureBridge() {
    const scope = globalThis.window;
    if (bridge?.scope === scope) return;
    bridge?.dispose();
    importBridge?.dispose();
    bridge = installWorkflowHandoffBridge({ scope, discover: transfer.discover, apply: exclusive(transfer.apply) });
    importBridge = installWorkflowHandoffBridge({ scope, channel: WORKFLOW_IMPORT_CHANNEL, maxRequestBytes: MAX_IMPORT_BYTES + 4096,
        discover: importer.discover, apply: exclusive(importer.apply) });
}
app.registerExtension({
    name: "Anythingwhatiwant.WorkflowTemplates",
    init() { ensureBridge(); },
    setup() { ensureBridge(); },
    beforeConfigureGraph(data) { transfer.beforeConfigureGraph(data); importer.beforeConfigureGraph(data); },
    afterConfigureGraph() { transfer.afterConfigureGraph(); importer.afterConfigureGraph(); },
});
