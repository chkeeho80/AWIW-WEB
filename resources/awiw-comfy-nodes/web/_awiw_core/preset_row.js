import { element } from "./dom.js";
import { addRow, button, icon, openMenu, option, say } from "./native_look.js";
import { findPreset, forgetPreset, keepPreset, loadShelf, officialPresets, ownPresets, presetValues, sameValues } from "./preset_shelf.js";


/**
 * The preset row of a node: what is chosen, whether it was changed since, and the way back. With `body` it also keeps presets.
 * `chosen` is the id the node holds, `now` the values standing on the nodes, `choose(preset)` puts a preset on them.
 */
export function mountPresetRow(node, app, { chosen, now, choose, body }) {
    let naming = false;
    const { root, widget } = addRow(node, "awiw_preset", { first: true });
    const line = element("div", "awiw-line");
    root.append(line);
    const failed = (error) => say(app, "error", error.message);

    const value = element("span", "v");
    const open = button("awiw-field", element("span", "l", "preset"), "Choose a preset", () => {
        const close = openMenu(open, list, { minWidth: 260, onClose: () => open.setAttribute("aria-expanded", "false") });
        open.setAttribute("aria-expanded", String(Boolean(close)));
    });
    open.setAttribute("aria-haspopup", "listbox");
    open.append(value, icon("down"));
    const back = button("awiw-tool", icon("back"), "Back to the preset", () => choose(findPreset(chosen())));
    const save = button("awiw-tool", icon("save"), "Save the changes", () => {
        const preset = findPreset(chosen());
        keepPreset({ ...body(preset), id: preset.id, name: preset.name }).catch(failed);
    });
    const begin = button("awiw-tool word", "New", "New preset", () => { naming = true; draw(); name.value = ""; name.focus({ preventScroll: true }); });
    const name = element("input", "awiw-field");
    Object.assign(name, { placeholder: "Name the new preset", maxLength: 60, spellcheck: false });
    name.setAttribute("aria-label", "Preset name");
    const stop = () => { naming = false; draw(); };
    const make = async () => {
        if (!name.value.trim()) return name.focus();
        try {
            const row = await keepPreset({ ...body(findPreset(chosen())), name: name.value.trim() });
            naming = false;
            choose(findPreset(row.id));
        } catch (error) { failed(error); }
    };
    name.addEventListener("keydown", (event) => {
        if (event.isComposing) return;
        if (event.key === "Enter") make();
        if (event.key === "Escape") stop();
    });
    const keep = button("awiw-tool word", "Save", "Save the preset", make), cancel = button("awiw-tool", icon("x"), "Cancel", stop);

    const list = (menu, close) => {
        const fill = () => {
            const at = findPreset(chosen())?.id, official = officialPresets();
            const part = (title, rows) => rows.length ? [element("b", "", title), ...rows.map((preset) => {
                const row = option(preset.name, `${preset.steps} steps`, preset.id === at, () => { close(); choose(preset); });
                if (preset.profile === undefined) row.append(button("x", icon("x"), `Delete ${preset.name}`, (event) => {
                    event.stopPropagation();
                    forgetPreset(preset.id).then(fill, failed);
                }));
                return row;
            })] : [];
            const parts = [...part("Mine", ownPresets()), ...part("Official", official.filter((preset) => !preset.later)),
                ...part("Loads here, cannot be sampled yet", official.filter((preset) => preset.later))];
            menu.replaceChildren(...(parts.length ? parts : [element("b", "", "No model of a known family is here yet.")]));
        };
        fill();
        loadShelf().then(fill, failed);
    };

    let drawn = "";
    const draw = () => {
        const preset = findPreset(chosen()), edited = Boolean(preset) && !sameValues(now(), presetValues(preset));
        const state = JSON.stringify([naming, preset?.name, edited, preset?.profile === undefined]);
        if (state === drawn) return;
        drawn = state;
        value.replaceChildren(preset?.name ?? element("em", "", "not saved"), ...(edited ? [" ", element("em", "", "edited")] : []));
        value.title = preset?.name ?? "";
        back.classList.toggle("off", !edited);
        save.classList.toggle("off", !edited || !body || preset.profile !== undefined);
        line.replaceChildren(...(naming ? [name, keep, cancel] : [open, back, save, ...(body ? [begin] : [])]));
    };
    return { widget, draw, get naming() { return naming; } };
}
