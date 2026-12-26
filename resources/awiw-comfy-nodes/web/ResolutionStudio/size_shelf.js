import { PRESETS_CHANGE_EVENT } from "../_awiw_core/preset_shelf.js";

// The sizes kept on this computer, one list for every Resolution Studio. The name of a size is its id.

const API = "/anythingwhatiwant/resolution-presets";
let sizes = [], shipped = [], revision = null;


async function ask(path = "", body) {
    const { api } = await import("/scripts/api.js");
    const response = await api.fetchApi(API + path, {
        cache: "no-store", ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(answer.error || `ComfyUI answered ${response.status}`), { code: answer.code });
    if (Array.isArray(answer.presets)) {
        sizes = answer.presets.map((row) => ({ ...row, id: row.name }));
        shipped = answer.shipped ?? shipped;
        revision = answer.revision;
        globalThis.dispatchEvent(new CustomEvent(PRESETS_CHANGE_EVENT));
    }
    return answer;
}


/** Another window may have changed the list since: then it is read again and the same thing is tried once more. */
async function change(path, body) {
    if (revision === null) await ask();
    try { return await ask(path, { ...body, expected_revision: revision }); } catch (error) {
        if (error.code !== "stale_revision") throw error;
        await ask();
        return ask(path, { ...body, expected_revision: revision });
    }
}


const asShipped = (size) => shipped.some((row) => ["name", "width", "height", "alignment"].every((key) => row[key] === size[key]));
export const SIZE_SHELF = {
    find: (id) => sizes.find((size) => size.id === id) ?? null,
    load: () => ask(),
    /** With an id a kept size is overwritten, without one a new size is made. */
    async keep({ id, name, width, height, alignment }) {
        const { record } = await change("/save", { name, width, height, alignment, overwrite: Boolean(id) });
        return { ...record, id: record.name };
    },
    forget: (id) => change("/delete", { preset: id }),
    /** The one chosen last is what a new node starts with. */
    recent: (id) => { ask("/recent", { preset: id }).catch(() => {}); },
    own: () => true,
    same: (now, size) => ["width", "height", "alignment"].every((key) => now[key] === size[key]),
    detail: (size) => `${size.width} × ${size.height}`,
    groups: () => [["Mine", sizes.filter((size) => !asShipped(size))], ["Built in", sizes.filter(asShipped)]],
    names: () => sizes.map((size) => size.name),
    empty: "No size is kept yet.",
};
