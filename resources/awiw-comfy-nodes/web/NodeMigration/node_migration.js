import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";

import {
    collectLegacySystemPromptNames,
    hasStableResolutionPresetNodes,
    hasStableSamplerNodes,
    hasStableSamplerPresetNodes,
    migrateWorkflowGraph,
    migrateWorkflowGraphInPlace,
} from "../_awiw_core/node_migration.js";

const EXTENSION_NAME = "Anythingwhatiwant.CanonicalNodeMigration";
const SYSTEM_PROMPT_API = "/anythingwhatiwant/system-prompt-library/prompt";
const SAMPLER_PRESET_API = "/anythingwhatiwant/sampler-presets";
const RESOLUTION_PRESET_API = "/anythingwhatiwant/resolution-presets";
const LOAD_GRAPH_DATA_MIGRATION_WRAPPER = Symbol.for(
    "Anythingwhatiwant.CanonicalNodeMigration.loadGraphData",
);

async function responseJson(path) {
    const response = await api.fetchApi(path, { cache: "no-store" });
    let payload = {};
    try {
        payload = await response.json();
    } catch {
        payload = {};
    }
    if (!response?.ok) {
        throw new Error(String(payload?.error || `HTTP ${response?.status ?? "?"}`));
    }
    return payload;
}

function showMigrationError(error) {
    const detail = String(error?.message || error || "알 수 없는 변환 오류");
    console.error("[Anythingwhatiwant] 정식 노드 워크플로 변환을 완료하지 못했습니다.", error);
    const toast = app?.extensionManager?.toast;
    if (typeof toast?.add === "function") {
        toast.add({
            severity: "error",
            summary: "정식 노드 변환 중단",
            detail,
            life: 15000,
        });
    }
}

async function migrationOptions(graphData) {
    const systemPromptNames = collectLegacySystemPromptNames(graphData);
    const systemPromptRecords = new Map();
    await Promise.all(systemPromptNames.map(async (name) => {
        const record = await responseJson(`${SYSTEM_PROMPT_API}?prompt=${encodeURIComponent(name)}`);
        systemPromptRecords.set(name, record);
    }));

    let samplerPresets = [];
    if (hasStableSamplerNodes(graphData)) {
        try {
            const snapshot = await responseJson(SAMPLER_PRESET_API);
            samplerPresets = Array.isArray(snapshot?.presets) ? snapshot.presets : [];
        } catch (error) {
            if (hasStableSamplerPresetNodes(graphData)) throw error;
            console.warn(
                "[Anythingwhatiwant] 샘플러 preset provenance를 확인하지 못해 deterministic fallback ID를 사용합니다.",
                error,
            );
        }
    }
    let resolutionPresets = [];
    if (hasStableResolutionPresetNodes(graphData)) {
        const snapshot = await responseJson(RESOLUTION_PRESET_API);
        resolutionPresets = Array.isArray(snapshot?.presets) ? snapshot.presets : [];
    }
    return { resolutionPresets, samplerPresets, systemPromptRecords };
}

function installLoadGraphDataMigration(targetApp = app) {
    const originalLoadGraphData = targetApp?.loadGraphData;
    if (typeof originalLoadGraphData !== "function") return false;
    if (originalLoadGraphData[LOAD_GRAPH_DATA_MIGRATION_WRAPPER]) return false;

    const loadCanonicalGraphData = async function (graphData, ...args) {
        let canonicalGraphData = graphData;
        if (graphData && typeof graphData === "object") {
            try {
                const options = await migrationOptions(graphData);
                canonicalGraphData = migrateWorkflowGraph(graphData, options);
            } catch (error) {
                showMigrationError(error);
                throw error;
            }
        }
        return originalLoadGraphData.call(this, canonicalGraphData, ...args);
    };
    Object.defineProperty(loadCanonicalGraphData, LOAD_GRAPH_DATA_MIGRATION_WRAPPER, {
        configurable: false,
        enumerable: false,
        value: true,
        writable: false,
    });
    targetApp.loadGraphData = loadCanonicalGraphData;
    return true;
}

app.registerExtension({
    name: EXTENSION_NAME,

    setup() {
        // ComfyUI materializes definitions.subgraphs before it invokes
        // beforeConfigureGraph.  Wrap the public load boundary so every saved
        // graph is canonical before subgraph node definitions are registered.
        installLoadGraphDataMigration(app);
    },

    async beforeConfigureGraph(graphData) {
        try {
            const options = await migrationOptions(graphData);
            migrateWorkflowGraphInPlace(graphData, options);
        } catch (error) {
            showMigrationError(error);
            throw error;
        }
    },
});

export {
    EXTENSION_NAME,
    RESOLUTION_PRESET_API,
    SAMPLER_PRESET_API,
    SYSTEM_PROMPT_API,
    installLoadGraphDataMigration,
    migrationOptions,
    responseJson,
};
