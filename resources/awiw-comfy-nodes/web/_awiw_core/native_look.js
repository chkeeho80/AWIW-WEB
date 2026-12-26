import { element, hideNativeWidget, installStyleOnce, restoreNativeWidget } from "./dom.js";

// The few rows AWIW nodes add between ComfyUI's own: the same height, corners and colours as a native field.

const PATHS = {
    down: "m6 9 6 6 6-6", up: "m6 15 6-6 6 6", x: "M7 7l10 10M17 7 7 17", save: "M6 4h12v16l-6-4-6 4z",
    back: "M4 9h11a5 5 0 0 1 0 10h-4M8 5 4 9l4 4", copy: "M9 9h10v10H9zM5 15V5h10",
};
const CSS = `
.awiw-row,.awiw-menu{--field:var(--component-node-widget-background,#313235);--field-hover:var(--component-node-widget-background-hovered,#393a3e);
 --ink:var(--component-node-foreground,#fff);--quiet:var(--component-node-foreground-secondary,#a0a0a0);
 font:12px/16px Inter,Arial,sans-serif;color:var(--quiet);box-sizing:border-box}
.dom-widget>.awiw-row{padding:0 15px}
.awiw-row *,.awiw-menu *{box-sizing:border-box}
.awiw-row button,.awiw-menu button,.awiw-row input,.awiw-menu input{appearance:none;margin:0;border:0;background:none;font:inherit;color:inherit;padding:0;outline:none}
.awiw-row button,.awiw-menu button{cursor:pointer}
.awiw-row button:focus-visible,.awiw-menu button:focus-visible,.awiw-row [tabindex]:focus-visible,.awiw-menu [tabindex]:focus-visible{box-shadow:inset 0 0 0 1px #8a8b92}
.awiw-row svg,.awiw-menu svg{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;width:13px;height:13px;display:block}
.awiw-line{display:flex;gap:4px;height:24px;min-width:0}
.awiw-row .awiw-field{flex:1;min-width:0;height:24px;padding:0 8px 0 10px;border-radius:6px;background:var(--field);display:flex;align-items:center;gap:10px;text-align:left}
.awiw-row button.awiw-field:hover{background:var(--field-hover)}
.awiw-field .v{margin-left:auto;min-width:0;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.awiw-field em{font-style:normal;color:var(--quiet)}
.awiw-row input.awiw-field{color:var(--ink);box-shadow:inset 0 0 0 1px #8a8b92}
.awiw-row input::placeholder,.awiw-menu input::placeholder{color:var(--quiet);opacity:.8}
.awiw-row .awiw-tool{flex:none;height:24px;min-width:24px;border-radius:6px;background:var(--field);display:grid;place-items:center;overflow:hidden;transition:width .22s,min-width .22s,opacity .18s,margin .22s}
.awiw-row .awiw-tool.word{padding:0 9px;color:var(--ink)}
.awiw-row .awiw-tool:hover{color:var(--ink);background:var(--field-hover)}
.awiw-row .awiw-tool.off{width:0;padding:0;min-width:0;margin-left:-4px;opacity:0;pointer-events:none;visibility:hidden}
.awiw-note{padding:3px 2px 0;color:#d9a57c}
.awiw-menu{position:fixed;z-index:10000;overflow:auto;scrollbar-width:thin;scrollbar-color:#55565e transparent;background:var(--comfy-menu-bg,#2b2c2f);
 border-radius:8px;box-shadow:0 14px 34px #000c;padding:5px;animation:awiw-drop .16s ease-out}
.awiw-menu b{display:block;font-weight:400;padding:6px 8px 3px;font-size:11px}
.awiw-menu [role=option]{display:flex;align-items:center;gap:8px;border-radius:5px;padding:0 4px 0 8px;height:26px;cursor:pointer;color:#dcdcde}
.awiw-menu [role=option]:hover,.awiw-menu [role=option]:focus,.awiw-menu [aria-selected=true]{color:#fff;background:#ffffff17;outline:none}
.awiw-menu .t{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.awiw-menu .d{color:var(--quiet);padding-right:4px;white-space:nowrap}
.awiw-menu .x{width:22px;height:22px;flex:none;display:grid;place-items:center;color:var(--quiet)}.awiw-menu .x:hover{color:#fff}
.awiw-menu input{display:block;position:sticky;top:0;width:100%;height:28px;padding:0 10px;margin-bottom:4px;border-radius:6px;background:#3a3b3f;color:#fff}
@keyframes awiw-drop{from{opacity:0;transform:translateY(-5px)}}
.awiw-lit{animation:awiw-lit 1.2s ease-out}
@keyframes awiw-lit{from{background-color:#ffffff38}}
`;

export function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    path.setAttribute("d", PATHS[name]);
    svg.append(path);
    return svg;
}


export function button(className, content, label, press) {
    const made = element("button", className);
    made.type = "button";
    made.append(content);
    made.title = label;
    made.setAttribute("aria-label", label);
    made.addEventListener("click", press);
    return made;
}


/** A row of our own among the native ones. `height` says how tall it is now; call `resize` when that changes. */
export function addRow(node, name, { height = () => 24, first = false } = {}) {
    installStyleOnce("awiw-native-look", CSS);
    const root = element("div", "awiw-row");
    for (const type of ["pointerdown", "mousedown", "dblclick", "keydown", "wheel"]) root.addEventListener(type, (event) => event.stopPropagation());
    const widget = node.addDOMWidget(name, name, root, {
        serialize: false, hideOnZoom: false, margin: 0, getMinHeight: height, getMaxHeight: height,
    });
    widget.serialize = false;
    if (first) {
        // Older ComfyUI writes a gap for a widget that is not saved, which moves every value after it when the workflow is opened.
        const { onSerialize } = node;
        node.onSerialize = function (saved) {
            if (Array.isArray(saved?.widgets_values)) saved.widgets_values = node.widgets.filter((item) => item.serialize !== false).map((item) => item.value ?? null);
            return onSerialize?.call(this, saved);
        };
    }
    if (first) node.widgets.unshift(node.widgets.splice(node.widgets.indexOf(widget), 1)[0]);
    return { root, widget };
}


export function showWidget(widget, shown, label) {
    if (!widget) return;
    if (label !== undefined) widget.label = label;
    if (shown) restoreNativeWidget(widget);
    else if (widget.hidden !== true) hideNativeWidget(widget);
}


/** Rows that people seldom need stay behind the "show advanced" button of Nodes 2.0. The classic canvas shows them all, as it does for ComfyUI's own nodes. */
export function setAdvanced(widget, advanced) {
    if (widget && widget.options?.advanced !== advanced) (widget.options ??= {}).advanced = advanced;
}


const shownRows = new WeakMap();
/** Lets the node's height follow its rows. Only when they change, so a size a person dragged stays until then. */
export function fitHeight(node) {
    const rows = JSON.stringify(node.widgets.map((widget) => widget.hidden === true ? 0 : widget.element ? widget.options.getMinHeight?.() : widget.name));
    if (shownRows.get(node) === rows) return;
    shownRows.set(node, rows);
    const height = node.computeSize?.()[1];
    if (!height) return;
    node.setSize?.([node.size[0], height]);
    node.setDirtyCanvas?.(true, true);
    if (!globalThis.LiteGraph?.vueNodesMode) return;
    // Nodes 2.0 draws the rows in the page with its own spacing, and only it knows how high they came out.
    const box = () => document.querySelector(`[data-node-id="${escapeName(String(node.id))}"]`), next = (work) => requestAnimationFrame(() => requestAnimationFrame(work));
    const measure = (tries) => next(() => {
        if (shownRows.get(node) !== rows) return;
        if (!box()?.offsetHeight) { if (tries) measure(tries - 1); return; }
        node.setSize?.([node.size[0], 60]);
        next(() => node.setSize?.([node.size[0], (box()?.offsetHeight ?? height + globalThis.LiteGraph.NODE_TITLE_HEIGHT) - globalThis.LiteGraph.NODE_TITLE_HEIGHT]));
    });
    measure(60);
}


/** Lights the native rows whose value a preset just changed (Nodes 2.0 draws them in the page; the canvas ones only change). */
export function lightRows(node, names) {
    if (typeof requestAnimationFrame !== "function") return;
    requestAnimationFrame(() => {
        const box = document.querySelector(`[data-node-id="${escapeName(String(node.id))}"]`);
        for (const name of box ? names : []) {
            const row = box.querySelector(`[data-widget-name="${escapeName(name)}"] [data-part^="widget-"]`);
            row?.classList.remove("awiw-lit");
            void row?.offsetWidth;
            row?.classList.add("awiw-lit");
        }
    });
}
const escapeName = (text) => globalThis.CSS?.escape?.(text) ?? text;


let closeOpen = null;
/** A list that hangs from a row. It is on the page, not in the node, so nothing cuts it and zooming the canvas does not shrink it. */
export function openMenu(anchor, fill, { minWidth = 220, onClose } = {}) {
    const again = closeOpen?.anchor === anchor;
    closeOpen?.();
    if (again) return null;
    installStyleOnce("awiw-native-look", CSS);
    const menu = element("div", "awiw-menu");
    const place = () => {
        const box = anchor.getBoundingClientRect(), width = Math.max(minWidth, Math.min(box.width, 460));
        const below = innerHeight - box.bottom - 12, above = box.top - 12, up = below < 200 && above > below;
        Object.assign(menu.style, {
            width: `${width}px`, left: `${Math.max(8, Math.min(box.left, innerWidth - width - 8))}px`,
            maxHeight: `${Math.min(520, up ? above : below)}px`, ...(up ? { bottom: `${innerHeight - box.top + 4}px` } : { top: `${box.bottom + 4}px` }),
        });
    };
    const close = () => {
        if (closeOpen !== close) return;
        closeOpen = null;
        menu.remove();
        for (const [type, act] of outside) removeEventListener(type, act, true);
        onClose?.();
    };
    close.anchor = anchor;
    const away = (event) => { if (!menu.contains(event.target) && !anchor.contains(event.target)) close(); };
    const outside = [["pointerdown", away], ["wheel", away], ["resize", close], ["keydown", (event) => {
        if (event.key === "Escape") { event.stopPropagation(); close(); anchor.focus?.({ preventScroll: true }); return; }
        if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key) || !menu.contains(event.target)) return;
        const options = [...menu.querySelectorAll("[role=option]")], at = options.indexOf(document.activeElement);
        if (event.key === "Enter") { if (event.target.closest("button")) return; (options[at] ?? options[0])?.click(); }
        else options[(at + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length]?.focus();
        event.preventDefault();
        event.stopPropagation();
    }]];
    for (const type of ["keydown", "wheel", "pointerdown"]) menu.addEventListener(type, (event) => event.stopPropagation());
    for (const [type, act] of outside) addEventListener(type, act, true);
    closeOpen = close;
    menu.setAttribute("role", "listbox");
    fill(menu, close);
    document.body.append(menu);
    place();
    (menu.querySelector("input") ?? menu.querySelector("[aria-selected=true]") ?? menu.querySelector("[role=option]"))?.focus({ preventScroll: true });
    menu.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    return close;
}


export function option(text, detail, selected, press) {
    const row = element("div");
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(selected));
    row.tabIndex = -1;
    row.title = text;
    row.append(element("span", "t", text), element("span", "d", detail));
    row.addEventListener("click", press);
    return row;
}


export function say(app, severity, detail) {
    app.extensionManager?.toast?.add?.({ severity, summary: "AWIW", detail, life: 6000 });
}
