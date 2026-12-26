import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";

// What a LoRA Studio keeps: its rows, their trigger words, and the family each LoRA file is for. No screen here.

export const NODE_ID = NODE_IDS.loraStudio;
export const NO_LORA = "__awiw_no_lora_selected__";
export const MAX_ROWS = 128;
export const MAX_TRIGGER_WORDS = 64;
export const MAX_TRIGGER_LENGTH = 4096;
const EMPTY_NAMES = new Set(["", NO_LORA, "none", "(none)", "no loras found", "(no loras found)"]);
const MODEL_FAMILIES = Object.freeze({
    illustrious: { key: "illustrious", code: "IL", label: "Illustrious" },
    zimage_turbo: { key: "zimage_turbo", code: "ZIT", label: "Z-Image Turbo" },
    zimage_base: { key: "zimage_base", code: "ZIB", label: "Z-Image Base" },
    krea2: { key: "krea2", code: "KR2", label: "Krea 2" },
    anima: { key: "anima", code: "ANI", label: "Anima" },
    sdxl: { key: "sdxl", code: "XL", label: "SDXL" },
    chroma: { key: "chroma", code: "CHR", label: "Chroma" },
    pony: { key: "pony", code: "PONY", label: "Pony" },
    noobai: { key: "noobai", code: "NAI", label: "NoobAI" },
    flux1_dev: { key: "flux1_dev", code: "F1D", label: "FLUX.1 Dev" },
    flux1_schnell: { key: "flux1_schnell", code: "F1S", label: "FLUX.1 Schnell" },
    flux1_krea: { key: "flux1_krea", code: "F1K", label: "FLUX.1 Krea" },
    flux2_dev: { key: "flux2_dev", code: "F2D", label: "FLUX.2 Dev" },
    flux2_klein: { key: "flux2_klein", code: "F2K", label: "FLUX.2 Klein" },
    qwen21: { key: "qwen21", code: "QWEN21", label: "Qwen Image 2.1" },
    qwen: { key: "qwen", code: "QWEN", label: "Qwen" },
    ideogram4: { key: "ideogram4", code: "ID4", label: "Ideogram 4" },
    sd15: { key: "sd15", code: "SD15", label: "SD 1.5" },
    wan: { key: "wan", code: "WAN", label: "Wan" },
    ltxv: { key: "ltxv", code: "LTX", label: "LTX Video" },
    ernie: { key: "ernie", code: "ERN", label: "Ernie" },
    flux3_klein: { key: "flux3_klein", code: "F3K", label: "FLUX.3 Klein" },
    moss: { key: "moss", code: "MOSS", label: "MOSS-Image" },
    h3: { key: "h3", code: "H3", label: "MiniMax H3" },
    other: { key: "other", code: "OTHER", label: "Other" },
});
let rowSequence = 0;


function text(value) { return String(value ?? ""); }


export function usableName(value) {
    const name = text(value).trim().slice(0, 1024);
    return EMPTY_NAMES.has(name.toLowerCase()) ? "" : name;
}


export function nameKey(value) {
    return usableName(value).replace(/\\/gu, "/").replace(/\/{2,}/gu, "/").toLocaleLowerCase();
}


export function basename(value) {
    return text(value).replace(/\\/gu, "/").split("/").at(-1) || text(value);
}


export function clampStrength(value, fallback = 1) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(100, Math.max(-100, number)) : fallback;
}


function enabledValue(value) {
    if (typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value !== 0;
    const normalized = text(value).trim().toLowerCase();
    if (["false", "0", "off", "no", "disabled"].includes(normalized)) return false;
    if (["true", "1", "on", "yes", "enabled"].includes(normalized)) return true;
    return true;
}


export function normalizeWords(value) {
    const candidates = typeof value === "string"
        ? value.split(",")
        : Array.isArray(value) ? value.flatMap((item) => typeof item === "string" ? item.split(",") : []) : [];
    const output = [];
    const seen = new Set();
    let remaining = MAX_TRIGGER_LENGTH;
    for (const candidate of candidates) {
        if (output.length >= MAX_TRIGGER_WORDS || remaining <= 0) break;
        const word = text(candidate).trim().replace(/\s+/gu, " ").slice(0, 160);
        const key = word.toLocaleLowerCase();
        if (!word || seen.has(key)) continue;
        const bounded = word.slice(0, remaining);
        if (!bounded) break;
        output.push(bounded);
        seen.add(key);
        remaining -= bounded.length;
    }
    return output;
}


export function normalizeSelected(value, available) {
    const words = normalizeWords(available);
    if (value === null || value === undefined) return [...words];
    const selected = new Set(normalizeWords(value).map((word) => word.toLocaleLowerCase()));
    return words.filter((word) => selected.has(word.toLocaleLowerCase()));
}


function nextRowId(existing = new Set()) {
    let id;
    do {
        rowSequence += 1;
        id = typeof globalThis.crypto?.randomUUID === "function"
            ? `lora-${globalThis.crypto.randomUUID()}`
            : `lora-${Date.now().toString(36)}-${rowSequence.toString(36)}`;
    } while (existing.has(id));
    return id;
}


export function normalizeRows(rows) {
    if (!Array.isArray(rows)) return [];
    const output = [];
    const ids = new Set();
    const names = new Set();
    for (const candidate of rows) {
        if (output.length >= MAX_ROWS || !candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
        const name = usableName(candidate.name);
        const key = nameKey(name);
        if (!name || names.has(key)) continue;
        let id = text(candidate.id).trim().slice(0, 128);
        if (!id || ids.has(id)) id = nextRowId(ids);
        const words = normalizeWords(candidate.trigger_text);
        ids.add(id);
        names.add(key);
        output.push({
            id,
            name,
            enabled: enabledValue(candidate.enabled),
            strength_model: clampStrength(candidate.strength_model),
            strength_clip: clampStrength(candidate.strength_clip),
            trigger_text: words.join(", "),
            selected_triggers: normalizeSelected(candidate.selected_triggers, words),
        });
    }
    return output;
}


export function serializeRows(rows) {
    return JSON.stringify({ version: 1, rows: normalizeRows(rows) });
}


export function parseRows(value) {
    const raw = text(value);
    if (!raw.trim()) return { kind: "blank", rows: [] };
    if (raw.length > 2 * 1024 * 1024) return { kind: "oversized", rows: [] };
    try {
        const parsed = JSON.parse(raw);
        if (parsed?.version !== 1 || !Array.isArray(parsed.rows)) return { kind: "invalid", rows: [] };
        return { kind: "valid", rows: normalizeRows(parsed.rows) };
    } catch {
        return { kind: "invalid", rows: [] };
    }
}


export function promptActiveRows(rows) {
    return (Array.isArray(rows) ? rows : []).filter((row) => (
        row.enabled
        && (Number(row.strength_model) !== 0 || Number(row.strength_clip) !== 0)
    ));
}


export function triggerEntries(rows) {
    const byKey = new Map();
    const entries = [];
    for (const row of promptActiveRows(rows)) {
        for (const word of normalizeWords(row.trigger_text)) {
            const key = word.toLocaleLowerCase();
            let entry = byKey.get(key);
            if (!entry) {
                entry = { key, word, sources: [] };
                byKey.set(key, entry);
                entries.push(entry);
            }
            entry.sources.push(row);
        }
    }
    return entries;
}


export function triggerEntryActive(entry, mode = "all") {
    if (mode === "all") return true;
    if (mode === "none") return false;
    return entry.sources.some((row) => {
        const words = normalizeWords(row.trigger_text);
        return normalizeSelected(row.selected_triggers, words)
            .some((word) => word.toLocaleLowerCase() === entry.key);
    });
}


export function updateTriggerText(row, value) {
    const previousWords = normalizeWords(row.trigger_text);
    const previousKeys = new Set(previousWords.map((word) => word.toLocaleLowerCase()));
    const selectedKeys = new Set(
        normalizeSelected(row.selected_triggers, previousWords)
            .map((word) => word.toLocaleLowerCase()),
    );
    const nextWords = normalizeWords(value);
    row.trigger_text = nextWords.join(", ");
    row.selected_triggers = nextWords.filter((word) => {
        const key = word.toLocaleLowerCase();
        return !previousKeys.has(key) || selectedKeys.has(key);
    });
}


export function assetWords(asset) {
    return normalizeWords(asset?.metadata?.trained_words);
}


export function assetNameKeys(asset) {
    const keys = [];
    const append = (value) => {
        const key = nameKey(value);
        if (key && !keys.includes(key)) keys.push(key);
    };
    append(asset?.name);
    append(asset?.local_name);
    for (const alias of Array.isArray(asset?.aliases) ? asset.aliases : []) {
        const type = text(alias?.type ?? alias?.asset_type).trim().toLocaleLowerCase();
        if (type === "lora") append(alias?.name);
    }
    return keys;
}


function canonicalModelFamily(rawValue) {
    const value = text(rawValue).trim().toLocaleLowerCase()
        .replace(/[_.-]+/gu, " ")
        .replace(/\bflux(?=\d)/u, "flux ").replace("stable diffusion xl", "sdxl")
        .replace(/\s+/gu, " ");
    if (!value || value === "other" || value === "unknown") return MODEL_FAMILIES.other;
    if (value.includes("illustrious")) return MODEL_FAMILIES.illustrious;
    if (/z\s*image/u.test(value) && value.includes("turbo")) return MODEL_FAMILIES.zimage_turbo;
    if (/z\s*image/u.test(value) && value.includes("base")) return MODEL_FAMILIES.zimage_base;
    if (value.includes("krea 2") || value === "krea2") return MODEL_FAMILIES.krea2;
    if (value.includes("anima")) return MODEL_FAMILIES.anima;
    if (value.includes("sdxl")) return MODEL_FAMILIES.sdxl;
    if (value.includes("chroma")) return MODEL_FAMILIES.chroma;
    if (value.includes("pony")) return MODEL_FAMILIES.pony;
    if (value.includes("noobai") || value.includes("noob ai")) return MODEL_FAMILIES.noobai;
    if (value.includes("flux 2") && value.includes("klein")) return MODEL_FAMILIES.flux2_klein;
    if (value.includes("flux 2") && (value.includes("dev") || /\bflux 2 d\b/u.test(value))) return MODEL_FAMILIES.flux2_dev;
    if (value.includes("flux 1") && value.includes("krea")) return MODEL_FAMILIES.flux1_krea;
    if (value.includes("flux 1") && (value.includes("schnell") || /\bflux 1 s\b/u.test(value))) return MODEL_FAMILIES.flux1_schnell;
    if (value.includes("flux 3")) return MODEL_FAMILIES.flux3_klein;
    if (value.includes("moss")) return MODEL_FAMILIES.moss;
    if (value.includes("minimax h3")) return MODEL_FAMILIES.h3;
    if (value.includes("flux 1")) return MODEL_FAMILIES.flux1_dev;
    if (/qwen[._ -]?image[._ -]?2[._ -]?1|qwen21/.test(value)) return MODEL_FAMILIES.qwen21;
    if (value.includes("qwen")) return MODEL_FAMILIES.qwen;
    if (value.includes("ideogram")) return MODEL_FAMILIES.ideogram4;
    if (/\bsd\s*1[ .]?5\b/u.test(value)) return MODEL_FAMILIES.sd15;
    if (value.includes("wan")) return MODEL_FAMILIES.wan;
    if (value.includes("ltx")) return MODEL_FAMILIES.ltxv;
    if (value.includes("ernie")) return MODEL_FAMILIES.ernie;
    return MODEL_FAMILIES.other;
}


function normalizeModelFamily(value, fallbackBaseModel = "") {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const key = text(value.key).trim().toLocaleLowerCase();
        if (key === "other" || key === "unknown") return MODEL_FAMILIES.other;
        if (MODEL_FAMILIES[key]) return MODEL_FAMILIES[key];
        const code = text(value.code).trim().slice(0, 16).toUpperCase();
        const label = text(value.label).trim().slice(0, 80);
        if (key && code && label) return { key: key.slice(0, 80), code, label };
        const described = canonicalModelFamily(label || code);
        if (described.key !== "other") return described;
    } else {
        const described = canonicalModelFamily(value);
        if (described.key !== "other") return described;
    }
    return canonicalModelFamily(fallbackBaseModel);
}


/** The folder a person put it in says the family; the file itself often only names the model it was trained from. */
export function familyFromAsset(asset) {
    const folder = text(asset?.folder).split("/")[0].toUpperCase();
    return Object.values(MODEL_FAMILIES).find((family) => family.code === folder)
        ?? normalizeModelFamily(asset?.model_family, asset?.metadata?.base_model);
}


export function objectInfoCatalog(payload) {
    const definition = payload?.[NODE_ID]?.input?.required?.lora_name;
    const candidates = [
        definition?.[1]?.options,
        Array.isArray(definition?.[0]) ? definition[0] : null,
        definition?.options,
    ];
    for (const values of candidates) {
        if (!Array.isArray(values)) continue;
        const catalog = values.map((value) => text(value).trim()).filter(Boolean);
        if (catalog.length) return catalog;
    }
    return [];
}
