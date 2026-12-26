import { OFFICIAL_PRESETS } from "./official_presets.js";

// The one shelf of model presets, as the nodes read it (preset_shelf.py serves it, the AWIW app reads and writes the same files).
// Everything here works on one plain shape, the same as a kept preset:
// { source, primary, second, clips, clipType, vae, steps, cfg, sampler, scheduler, loras: [{ name, strengthModel, strengthClip? }] }

export const PRESETS_CHANGE_EVENT = "anythingwhatiwant:presets-change";
const API = "/anythingwhatiwant/presets";
const folderOf = (file) => String(file ?? "").split(/[\\/]/).slice(0, -1)[0]?.toUpperCase() ?? "";
const leaf = (file) => String(file ?? "").split(/[\\/]/).at(-1).toLowerCase();

let shelf = { own: [], official: OFFICIAL_PRESETS.map((preset) => ({ ...preset, files: [], ready: false, settings: null })) };


async function ask(path = "", options = {}) {
    const { api } = await import("/scripts/api.js");
    const response = await api.fetchApi(API + path, {
        cache: "no-store", ...options, headers: { "Content-Type": "application/json" },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `ComfyUI answered ${response.status}`);
    return body;
}


export async function loadShelf() {
    shelf = await ask();
    globalThis.dispatchEvent(new CustomEvent(PRESETS_CHANGE_EVENT));
    return shelf;
}
// The app may have kept or deleted one meanwhile: the shelf is read again when the pointer comes back to ComfyUI.
document.documentElement.addEventListener("pointerenter", () => { loadShelf().catch(() => {}); });


export async function keepPreset(body) {
    const row = await ask("", { method: "POST", body: JSON.stringify(body) });
    await loadShelf();
    return row;
}


export async function forgetPreset(id) {
    await ask(`/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadShelf();
}


export const ownPresets = () => shelf.own;
/** The makers' presets whose files are here: the ones a sampler node can run, and the ones that only load. */
export const officialPresets = () => shelf.official.filter((preset) => preset.ready || preset.files.length);


/** A workflow made before the shelf names the maker's preset by its Model Studio profile. */
export function findPreset(id) {
    if (!id || id === "manual") return null;
    const named = shelf.own.find((preset) => preset.id === id) ?? shelf.official.find((preset) => preset.id === id);
    const loadedBy = shelf.official.filter((preset) => preset.profile === id);
    return named ?? (loadedBy.length === 1 ? loadedBy[0] : null);
}


/** The maker's preset a model file is made with: by the file itself, else by the folder of its family. */
export function wayOf(file) {
    if (!file) return null;
    const name = leaf(file), folder = folderOf(file);
    return shelf.official.find((preset) => preset.auto?.sources?.some((source) => leaf(source) === name))
        ?? shelf.official.find((preset) => preset.files.some((candidate) => leaf(candidate) === name))
        ?? (folder ? shelf.official.find((preset) => preset.folders?.includes(folder)) : null) ?? null;
}


/** Everything a preset sets. A text encoder, VAE, sampler or scheduler a kept preset leaves empty is the one of its way. */
export function presetValues(preset) {
    const official = preset.profile !== undefined;
    const way = official ? preset : shelf.official.find((row) => row.id === preset.recipeId) ?? wayOf(preset.primary);
    const settings = way?.settings ?? {};
    const checkpoint = official ? preset.group === "checkpoints" : preset.source === "checkpoint";
    const own = official ? {} : preset;
    return {
        source: checkpoint ? "checkpoint" : "diffusion",
        primary: own.primary ?? (checkpoint ? preset.files[0] : settings.diffusion_name) ?? "",
        second: own.second ?? settings.secondary_diffusion_name ?? "",
        clips: own.clips?.length ? own.clips : checkpoint ? [] : settings.encoder_names ?? [],
        clipType: own.clipType || (checkpoint && !own.clips?.length ? "" : settings.clip_type ?? ""),
        vae: own.vae || (checkpoint ? "" : settings.vae_name ?? ""),
        steps: preset.steps ?? way?.steps, cfg: preset.cfg ?? way?.cfg,
        sampler: preset.sampler || way?.sampler || "", scheduler: preset.scheduler || way?.scheduler || "",
        loras: own.loras ?? [],
    };
}


const file = (name) => typeof name === "string" ? name.replaceAll("\\", "/").toLowerCase() : name;
const clipStrength = (lora) => lora.strengthClip ?? lora.strengthModel ?? 1;

/** Whether what stands on the nodes is what the preset sets. A part no node holds (null) is not compared. */
export function sameValues(now, preset) {
    const loras = (rows) => JSON.stringify(rows.map((row) => [file(row.name), row.strengthModel ?? 1, clipStrength(row)]));
    return ["source", "primary", "second", "vae", "steps", "cfg", "sampler", "scheduler"]
        .every((key) => now[key] == null || file(now[key]) === file(preset[key]))
        && (now.clips == null || (JSON.stringify(now.clips.map(file)) === JSON.stringify(preset.clips.map(file))
            && (!now.clips.length || now.clipType === preset.clipType)))
        && (now.loras == null || loras(now.loras) === loras(preset.loras));
}
