import { app } from "/scripts/app.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import { ensureComfyNodeBadge } from "../_awiw_core/frontend_node_badge.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
    V3_PANEL_CONFIGURE_OPEN_PROPERTY,
    V3_PANEL_CONFIGURE_PRESENTATIONS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";


const NODE_TYPE = "Anythingwhatiwant_GroupBypassControl";
const NODE_TITLE = "Group Bypass Control";
const NODE_CATEGORY = "Anythingwhatiwant/Utility";
const NODE_DESCRIPTION = "Choose ComfyUI groups, then enable or bypass their nodes together.";
const NODE_PYTHON_MODULE = "custom_nodes.Anythingwhatiwant";
const EXTENSION_NAME = "Anythingwhatiwant.GroupBypassControl";
const STYLE_ID = "anythingwhatiwant-group-bypass-control-style";

const PROPERTY_SORT = "awiw_group_bypass_control_sort";
const PROPERTY_FILTER = "awiw_group_bypass_control_filter";
const PROPERTY_COLOR_FILTER = "awiw_group_bypass_control_color_filter";
const PROPERTY_CONFIG_OPEN = "awiw_group_bypass_control_config_open";
const PROPERTY_VERSION = "awiw_group_bypass_control_version";
const PROPERTY_SELECTION = "awiw_group_bypass_control_selection";
const SETTINGS_VERSION = 2;
const DEFAULT_SETTINGS = Object.freeze({
    sort: "position",
    filter: "",
    colorFilter: "",
    configOpen: false,
    version: SETTINGS_VERSION,
    selection: Object.freeze({ graphId: "", items: Object.freeze([]) }),
});

const DEFAULT_NODE_WIDTH = 320;
const ROW_PITCH = 34;
const MAX_VISIBLE_ROWS = 3;
const FALLBACK_REFRESH_MS = 1_800;
const EVENT_DEBOUNCE_MS = 36;
const GRAPH_EVENTS = [
    "change",
    "changed",
    "node-added",
    "node-removed",
    "node-moved",
    "node-mode-changed",
    "group-added",
    "group-removed",
    "group-changed",
    "group-moved",
    "group-resized",
];
const GROUP_EVENTS = [
    "change",
    "changed",
    "title-changed",
    "moved",
    "resized",
    "nodes-changed",
];

const GRAPH_OBJECT_IDS = new WeakMap();
const GROUP_OBJECT_IDS = new WeakMap();
const GRAPH_CHANGE_HUBS = new WeakMap();
let nextGraphObjectId = 1;
let nextGroupObjectId = 1;
let registeredNodeClass = null;


registerV3PanelThemeExtension(app);


function liteGraph() {
    return globalThis.LiteGraph ?? {};
}


function activeMode() {
    return liteGraph().ALWAYS ?? 0;
}


function bypassMode() {
    return liteGraph().BYPASS ?? 4;
}


function weakObjectId(map, object, prefix) {
    if (!object || (typeof object !== "object" && typeof object !== "function")) {
        return `${prefix}:missing`;
    }
    let value = map.get(object);
    if (!value) {
        if (map === GRAPH_OBJECT_IDS) value = `${prefix}:${nextGraphObjectId++}`;
        else value = `${prefix}:${nextGroupObjectId++}`;
        map.set(object, value);
    }
    return value;
}


function serialIdentity(object) {
    for (const key of ["uuid", "id", "_id"]) {
        const value = object?.[key];
        if (typeof value === "string" || typeof value === "number") {
            return `${key}:${String(value)}`;
        }
    }
    return "anonymous";
}


function createGroupLocator(graph, group) {
    const graphObjectKey = weakObjectId(GRAPH_OBJECT_IDS, graph, "graph-object");
    const groupObjectKey = weakObjectId(GROUP_OBJECT_IDS, group, "group-object");
    const graphKey = `${serialIdentity(graph)}@${graphObjectKey}`;
    const groupKey = `${serialIdentity(group)}@${groupObjectKey}`;
    return {
        graph,
        group,
        graphKey,
        groupKey,
        key: `${graphKey}::${groupKey}`,
    };
}


function valuesOf(candidate) {
    if (!candidate) return [];
    if (Array.isArray(candidate)) return candidate;
    if (candidate instanceof Map || candidate instanceof Set) return [...candidate.values()];
    if (typeof candidate.values === "function") {
        try {
            return [...candidate.values()];
        } catch {
            return [];
        }
    }
    if (typeof candidate === "object") return Object.values(candidate);
    return [];
}


function graphNodes(graph) {
    const seen = new Set();
    const nodes = [];
    for (const candidate of [graph?.nodes, graph?._nodes, graph?._nodes_by_id]) {
        for (const node of valuesOf(candidate)) {
            if (!node || seen.has(node)) continue;
            seen.add(node);
            nodes.push(node);
        }
    }
    return nodes;
}


function collectGroups(graph) {
    const seen = new Set();
    const groups = [];
    for (const candidate of [graph?.groups, graph?._groups]) {
        for (const group of valuesOf(candidate)) {
            if (!group || seen.has(group)) continue;
            seen.add(group);
            groups.push(group);
        }
    }
    return groups;
}


function resolveNode(graph, candidate) {
    if (candidate && typeof candidate === "object") return candidate;
    try {
        return graph?.getNodeById?.(candidate) ?? null;
    } catch {
        return null;
    }
}


function isGroupBypassControlNode(node) {
    return node?.type === NODE_TYPE || node?.comfyClass === NODE_TYPE;
}


function rectangleOf(item) {
    let computedBounding = null;
    try {
        computedBounding = typeof item?.getBounding === "function" ? item.getBounding() : null;
    } catch {
        // A node can be between renderer mounts while a workflow tab changes.
    }
    for (const candidate of [
        item?._bounding,
        item?.boundingRect,
        computedBounding,
    ]) {
        if (
            candidate
            && candidate.length >= 4
            && [...candidate].slice(0, 4).every((value) => Number.isFinite(Number(value)))
        ) {
            return [...candidate].slice(0, 4).map(Number);
        }
    }
    const position = item?._pos ?? item?.pos;
    const size = item?._size ?? item?.size;
    if (
        position?.length >= 2
        && size?.length >= 2
        && [position[0], position[1], size[0], size[1]].every(
            (value) => Number.isFinite(Number(value)),
        )
    ) {
        return [Number(position[0]), Number(position[1]), Number(size[0]), Number(size[1])];
    }
    return null;
}


function nodeInsideGroup(node, group) {
    const groupRect = rectangleOf(group);
    const nodeRect = rectangleOf(node);
    if (!groupRect || !nodeRect) return false;
    const centerX = nodeRect[0] + nodeRect[2] * 0.5;
    const centerY = nodeRect[1] + nodeRect[3] * 0.5;
    return (
        centerX >= groupRect[0]
        && centerX < groupRect[0] + groupRect[2]
        && centerY >= groupRect[1]
        && centerY < groupRect[1] + groupRect[3]
    );
}


function collectGroupMembers(graph, group, excludeNode = null) {
    try {
        group?.recomputeInsideNodes?.();
    } catch {
        // Geometry fallback below handles groups whose cache is temporarily unavailable.
    }

    const allNodes = graphNodes(graph);
    const validNodes = new Set(allNodes);
    const members = [];
    const seen = new Set();
    const add = (candidate) => {
        const node = resolveNode(graph, candidate);
        if (!node || node === excludeNode || isGroupBypassControlNode(node) || seen.has(node)) return;
        if (allNodes.length && !validNodes.has(node)) return;
        if (node.graph && node.graph !== graph) return;
        seen.add(node);
        members.push(node);
    };

    let foundMembershipCollection = false;
    for (const candidate of [group?.children, group?._children, group?.nodes, group?._nodes]) {
        if (!candidate) continue;
        foundMembershipCollection = true;
        for (const member of valuesOf(candidate)) add(member);
    }
    if (foundMembershipCollection) return members;

    for (const node of allNodes) {
        if (node !== excludeNode && nodeInsideGroup(node, group)) add(node);
    }
    return members;
}


function classifyMembers(members) {
    if (!members.length) return "MIXED";
    const enabled = activeMode();
    const bypassed = bypassMode();
    let activeCount = 0;
    let bypassCount = 0;
    for (const node of members) {
        if (node?.mode === enabled) activeCount += 1;
        else if (node?.mode === bypassed) bypassCount += 1;
    }
    if (activeCount === members.length) return "ACTIVE";
    if (bypassCount === members.length) return "BYPASSED";
    return "MIXED";
}


function canonicalGroupId(groupOrId) {
    const value = typeof groupOrId === "object" ? groupOrId?.id : groupOrId;
    return value === undefined || value === null ? "" : String(value);
}


function graphIdentity(graph) {
    for (const key of ["uuid", "id", "_id"]) {
        const value = graph?.[key];
        if (typeof value === "string" || typeof value === "number") return `${key}:${String(value)}`;
    }
    // Root graphs do not always expose a serialized ID. The object-scoped
    // fallback still prevents same-number group IDs in two live tabs from
    // colliding; reload then uses the guarded title+color rebind path.
    return weakObjectId(GRAPH_OBJECT_IDS, graph, "graph-selection");
}


function canonicalColor(value) {
    let color = String(value ?? "").trim().toLocaleLowerCase();
    const palettes = globalThis.LGraphCanvas?.node_colors
        ?? liteGraph().LGraphCanvas?.node_colors
        ?? {};
    if (palettes?.[color]?.groupcolor) color = String(palettes[color].groupcolor);
    color = color.trim().toLocaleLowerCase();
    if (!color) color = String(palettes?.pale_blue?.groupcolor ?? "#335").toLocaleLowerCase();
    if (!color.startsWith("#")) return color;
    let hex = color.slice(1);
    if (/^[0-9a-f]{3}$/.test(hex)) hex = hex.replace(/(.)(.)(.)/, "$1$1$2$2$3$3");
    if (/^[0-9a-f]{4}$/.test(hex)) hex = hex.replace(/(.)(.)(.)(.)/, "$1$1$2$2$3$3$4$4");
    return `#${hex}`;
}


function groupColor(group) {
    return canonicalColor(group?.color);
}


function normalizeSelection(value) {
    const source = value && typeof value === "object" ? value : {};
    const rawItems = Array.isArray(source.items)
        ? source.items
        : (Array.isArray(value) ? value : []);
    const items = [];
    const seen = new Set();
    for (const raw of rawItems.slice(0, 500)) {
        const item = raw && typeof raw === "object" ? raw : { id: raw };
        const id = canonicalGroupId(item.id);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        items.push({
            id,
            title: String(item.title ?? "").slice(0, 240),
            color: canonicalColor(item.color),
        });
    }
    return {
        graphId: String(source.graphId ?? "").slice(0, 240),
        items,
    };
}


function selectionRecord(group) {
    return {
        id: canonicalGroupId(group),
        title: groupTitle(group),
        color: groupColor(group),
    };
}


function normalizeSettings(properties = {}) {
    const sort = properties?.[PROPERTY_SORT] === "name" ? "name" : "position";
    const filter = String(properties?.[PROPERTY_FILTER] ?? "").slice(0, 160);
    const rawColorFilter = String(properties?.[PROPERTY_COLOR_FILTER] ?? "").trim();
    const colorFilter = rawColorFilter ? canonicalColor(rawColorFilter) : "";
    const configOpen = properties?.[PROPERTY_CONFIG_OPEN] === true;
    const version = Number(properties?.[PROPERTY_VERSION]) === SETTINGS_VERSION
        ? SETTINGS_VERSION
        : 1;
    const selection = normalizeSelection(properties?.[PROPERTY_SELECTION]);
    return { sort, filter, colorFilter, configOpen, version, selection };
}


function applySettingsToProperties(node, settings) {
    node.properties ??= {};
    node.properties[PROPERTY_SORT] = settings.sort;
    node.properties[PROPERTY_FILTER] = settings.filter;
    node.properties[PROPERTY_COLOR_FILTER] = settings.colorFilter;
    node.properties[PROPERTY_CONFIG_OPEN] = settings.configOpen;
    node.properties[V3_PANEL_CONFIGURE_OPEN_PROPERTY] = settings.configOpen;
    node.properties[PROPERTY_VERSION] = SETTINGS_VERSION;
    node.properties[PROPERTY_SELECTION] = {
        graphId: settings.selection.graphId,
        items: settings.selection.items.map((item) => ({ ...item })),
    };
}


function groupTitle(group) {
    const title = String(group?.title ?? "").trim();
    return title || "Untitled group";
}


function groupPosition(group) {
    const position = group?._pos ?? group?.pos;
    return [Number(position?.[0]) || 0, Number(position?.[1]) || 0];
}


function groupStructureSignature(graph) {
    return collectGroups(graph).map((group) => {
        const locator = createGroupLocator(graph, group);
        const bounds = rectangleOf(group) ?? [0, 0, 0, 0];
        return `${locator.key}\u001f${groupTitle(group)}\u001f${groupColor(group)}\u001f${bounds.join(",")}`;
    }).join("\u001e");
}


function compareRows(left, right, sort) {
    if (sort === "name") {
        const titleResult = left.title.localeCompare(right.title, undefined, {
            numeric: true,
            sensitivity: "base",
        });
        return titleResult || left.locator.key.localeCompare(right.locator.key);
    }
    const [leftX, leftY] = groupPosition(left.locator.group);
    const [rightX, rightY] = groupPosition(right.locator.group);
    const rowResult = Math.floor(leftY / 30) - Math.floor(rightY / 30);
    if (rowResult) return rowResult;
    const columnResult = Math.floor(leftX / 30) - Math.floor(rightX / 30);
    return columnResult || left.locator.key.localeCompare(right.locator.key);
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-gbm {
            --gbm-accent: #66dbc7;
            box-sizing: border-box;
            display: grid;
            grid-template-rows: auto auto minmax(0, 1fr) auto;
            gap: 6px;
            width: 100%;
            min-width: 0;
            max-width: 100%;
            padding: 8px;
            overflow: hidden;
            border: 1px solid rgba(119, 216, 198, 0.16);
            border-radius: 10px;
            background:
                radial-gradient(circle at 100% 0%, rgba(45, 212, 191, 0.13), transparent 42%),
                linear-gradient(148deg, rgba(29, 39, 41, 0.985), rgba(17, 23, 27, 0.985));
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.045);
            color: #e7f1ef;
            font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            line-height: 1.2;
            pointer-events: auto;
            user-select: none;
            position: relative;
        }

        .awiw-gbm *, .awiw-gbm *::before, .awiw-gbm *::after { box-sizing: border-box; }

        .awiw-gbm__actions,
        .awiw-gbm__row,
        .awiw-gbm__row-main,
        .awiw-gbm__row-meta,
        .awiw-gbm__config-heading,
        .awiw-gbm__field-row {
            display: flex;
            align-items: center;
        }

        .awiw-gbm > .awiw-dom-panel-header { margin-bottom: 0; }
        .awiw-gbm__count {
            min-width: 50px;
            padding: 3px 6px;
            border: 1px solid rgba(142, 167, 163, 0.16);
            border-radius: 999px;
            background: rgba(7, 13, 16, 0.32);
            color: #aebdbb;
            font-size: 7.5px;
            font-weight: 760;
            letter-spacing: 0.08em;
            text-align: center;
        }

        .awiw-gbm__actions {
            display: grid;
            min-width: 0;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 5px;
        }
        .awiw-gbm button,
        .awiw-gbm select,
        .awiw-gbm input {
            /* Preserve the shared V3 type tiers; shorthand would reset the
             * component sizes, weight and line-height below. */
            font-family: inherit;
        }
        .awiw-gbm__action {
            min-width: 0;
            min-height: var(--awiw-v3-control-height-compact, 28px);
            border: 1px solid rgba(142, 167, 163, 0.17);
            border-radius: 7px;
            background: rgba(8, 14, 17, 0.35);
            color: #bfcdca;
            cursor: pointer;
            font-size: var(--awiw-v3-font-action, 8.5px);
            font-weight: 780;
            letter-spacing: 0.075em;
            line-height: 1;
            overflow: visible;
            text-overflow: clip;
            white-space: nowrap;
        }
        .awiw-gbm__action[data-kind="enable"] {
            border-color: rgba(93, 220, 197, 0.24);
            background: rgba(45, 212, 191, 0.075);
            color: #b5f2e7;
        }
        .awiw-gbm__action[data-kind="add"] { color: #d8e6e3; }
        .awiw-gbm__action:hover:not(:disabled) { border-color: rgba(126, 238, 219, 0.42); }
        .awiw-gbm button:disabled { cursor: default; opacity: 0.35; }

        .awiw-gbm__list {
            min-height: 0;
            max-height: ${ROW_PITCH * MAX_VISIBLE_ROWS}px;
            padding-right: 2px;
            overflow-x: hidden;
            overflow-y: auto;
            scrollbar-color: rgba(111, 143, 138, 0.38) transparent;
            scrollbar-width: thin;
        }
        .awiw-gbm__list,
        .awiw-gbm__candidate-list { overscroll-behavior: contain; }
        .awiw-gbm__content { min-height: 0; overflow: hidden; }
        .awiw-gbm__row {
            height: 31px;
            gap: 3px;
            margin-bottom: 3px;
            padding: 2px 3px 2px 6px;
            border: 1px solid rgba(132, 157, 153, 0.12);
            border-radius: 8px;
            background: rgba(8, 14, 17, 0.29);
        }
        .awiw-gbm__row[data-state="active"] { border-left: 2px solid rgba(91, 220, 196, 0.72); }
        .awiw-gbm__row[data-state="bypassed"] { border-left: 2px solid rgba(124, 139, 139, 0.42); }
        .awiw-gbm__row[data-state="mixed"] { border-left: 2px solid rgba(244, 190, 91, 0.65); }
        .awiw-gbm__row[data-selected="true"] {
            border-color: rgba(102, 219, 199, 0.52);
            background: rgba(45, 212, 191, 0.075);
            box-shadow: inset 0 0 0 1px rgba(102, 219, 199, 0.09);
        }
        .awiw-gbm__row-main {
            min-width: 0;
            flex: 1 1 auto;
            justify-content: space-between;
            gap: 8px;
            padding: 1px 2px;
            border: 0;
            background: transparent;
            color: inherit;
            cursor: pointer;
            text-align: left;
        }
        .awiw-gbm__row-copy { min-width: 0; }
        .awiw-gbm__row-title {
            overflow: hidden;
            color: #dce7e5;
            font-size: 9px;
            font-weight: 680;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .awiw-gbm__row-meta { gap: 5px; margin-top: 1px; color: #71827f; font-size: 7px; }
        .awiw-gbm__swatch {
            width: 7px;
            height: 7px;
            flex: 0 0 auto;
            border: 1px solid rgba(255,255,255,0.24);
            border-radius: 50%;
        }
        .awiw-gbm__status {
            flex: 0 0 auto;
            padding: 2px 4px;
            border: 0;
            border-radius: 999px;
            background: rgba(129, 148, 146, 0.09);
            color: #93a3a1;
            cursor: pointer;
            font-size: 7px;
            font-weight: 800;
            letter-spacing: 0.065em;
        }
        .awiw-gbm__row[data-state="active"] .awiw-gbm__status { background: rgba(45, 212, 191, 0.11); color: #9de8da; }
        .awiw-gbm__row[data-state="mixed"] .awiw-gbm__status { background: rgba(245, 158, 11, 0.10); color: #ebc77e; }
        .awiw-gbm__nav {
            width: 22px;
            height: 22px;
            flex: 0 0 auto;
            border: 1px solid rgba(138, 163, 159, 0.13);
            border-radius: 6px;
            background: rgba(6, 11, 14, 0.26);
            color: #829895;
            cursor: pointer;
            font-size: 9px;
        }
        .awiw-gbm__remove {
            width: 18px;
            height: 22px;
            flex: 0 0 auto;
            border: 0;
            background: transparent;
            color: #7f8f8c;
            cursor: pointer;
            font-size: 9px;
        }
        .awiw-gbm__remove:hover { color: #e7a0a8; }
        .awiw-gbm__nav:hover { border-color: rgba(102, 219, 199, 0.32); color: #a9eadd; }
        .awiw-gbm__empty {
            display: grid;
            height: 100%;
            min-height: 31px;
            place-items: center;
            padding: 7px;
            border: 1px dashed rgba(134, 157, 154, 0.14);
            border-radius: 8px;
            color: #71817f;
            font-size: 7.5px;
            text-align: center;
        }

        .awiw-gbm__config {
            min-height: 0;
            overflow: hidden;
            border-top: 1px solid rgba(134, 157, 154, 0.11);
            color: #a5b5b2;
        }
        .awiw-gbm__config[open] {
            display: flex;
            flex-direction: column;
        }
        .awiw-gbm__config > summary { flex: 0 0 auto; padding-top: 5px; cursor: pointer; list-style: none; }
        .awiw-gbm__config > summary::-webkit-details-marker { display: none; }
        .awiw-gbm__config-heading { justify-content: space-between; font-size: 8px; font-weight: 780; letter-spacing: 0.07em; }
        .awiw-gbm__chevron { color: #68817d; transition: transform 120ms ease; }
        .awiw-gbm__config[open] .awiw-gbm__chevron { transform: rotate(180deg); }
        .awiw-gbm__config-body {
            display: grid;
            min-height: 0;
            flex: 1 1 auto;
            gap: 6px;
            padding-top: 7px;
            overflow-y: auto;
            overscroll-behavior: contain;
        }
        .awiw-gbm__field-row { gap: 6px; }
        .awiw-gbm__field { display: grid; min-width: 0; flex: 1 1 0; gap: 4px; }
        .awiw-gbm__field > span { color: #71817f; font-size: 7px; font-weight: 720; letter-spacing: 0.055em; }
        .awiw-gbm__field select,
        .awiw-gbm__field input {
            width: 100%;
            height: var(--awiw-v3-control-height-configure, 29px);
            padding: 0 6px;
            border: 1px solid rgba(137, 160, 157, 0.16);
            border-radius: 6px;
            outline: 0;
            background: rgba(5, 10, 13, 0.38);
            color: #bdcbc8;
            font-size: var(--awiw-v3-font-control, 9.5px);
        }
        .awiw-gbm__field input:focus,
        .awiw-gbm__field select:focus { border-color: rgba(102, 219, 199, 0.42); }

        .awiw-gbm__manager {
            display: grid;
            min-height: 0;
            max-height: ${ROW_PITCH * MAX_VISIBLE_ROWS}px;
            grid-template-rows: var(--awiw-v3-control-height-compact, 28px) minmax(0, 1fr);
            gap: 5px;
        }
        .awiw-gbm__manager[hidden], .awiw-gbm__list[hidden] { display: none; }
        .awiw-gbm__manager-tools { display: grid; grid-template-columns: minmax(0, 1fr) 86px; gap: 5px; }
        .awiw-gbm__manager input,
        .awiw-gbm__manager select {
            min-width: 0;
            height: var(--awiw-v3-control-height-compact, 28px);
            padding: 0 6px;
            border: 1px solid rgba(137,160,157,.16);
            border-radius: 6px;
            outline: 0;
            background: rgba(5,10,13,.48);
            color: #bdcbc8;
            font-size: var(--awiw-v3-font-control, 9.5px);
        }
        .awiw-gbm__candidate-list { min-height: 0; overflow-y: auto; scrollbar-width: thin; }
        .awiw-gbm__candidate {
            display: flex;
            align-items: center;
            width: 100%;
            height: 31px;
            gap: 6px;
            margin-bottom: 3px;
            padding: 0 7px;
            border: 1px solid rgba(132,157,153,.12);
            border-radius: 7px;
            background: rgba(8,14,17,.34);
            color: #dce7e5;
            cursor: pointer;
            font-size: var(--awiw-v3-font-control, 9.5px);
            text-align: left;
        }
        .awiw-gbm__candidate-title { min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .awiw-gbm__candidate-add { color: #8fe1d2; font-size: 9px; }

        /* The feature block owns interaction only; mountV3Panel owns the shell,
         * theme, width and all node geometry. */
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm {
            --gbm-accent: var(--awiw-v3-accent);
            grid-template-rows: auto minmax(0, 1fr);
            gap: 5px;
            padding: 0;
            border: 0;
            border-radius: 0;
            background: transparent;
            box-shadow: none;
            color: var(--awiw-v3-text);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__actions {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 4px;
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__action {
            min-height: var(--awiw-v3-control-height-compact);
            padding: 0 5px;
            border-color: var(--awiw-v3-border-control);
            background: var(--awiw-v3-control);
            color: var(--awiw-v3-muted);
            font-size: var(--awiw-v3-font-action);
            letter-spacing: .035em;
            overflow: visible;
            text-overflow: clip;
            white-space: nowrap;
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__action[data-kind="enable"] {
            border-color: color-mix(in srgb, var(--awiw-v3-accent) 42%, var(--awiw-v3-border-control));
            background: color-mix(in srgb, var(--awiw-v3-accent) 10%, var(--awiw-v3-control));
            color: var(--awiw-v3-text);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__action[data-kind="add"] {
            color: var(--awiw-v3-text);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__action:hover:not(:disabled) {
            border-color: var(--awiw-v3-border-strong);
            background: var(--awiw-v3-control-hover);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__list,
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__candidate-list {
            scrollbar-color: color-mix(in srgb, var(--awiw-v3-accent) 32%, transparent) transparent;
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row,
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__candidate {
            border-color: var(--awiw-v3-border-subtle);
            background: color-mix(in srgb, var(--awiw-v3-surface-raised) 92%, transparent);
            color: var(--awiw-v3-text);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row[data-state="active"] {
            border-left-color: var(--awiw-v3-accent);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row[data-state="bypassed"] {
            border-left-color: var(--awiw-v3-muted);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row[data-state="mixed"] {
            border-left-color: var(--awiw-v3-warning);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row[data-selected="true"] {
            border-color: color-mix(in srgb, var(--awiw-v3-accent) 58%, var(--awiw-v3-border-control));
            background: color-mix(in srgb, var(--awiw-v3-accent) 9%, var(--awiw-v3-selected));
            box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--awiw-v3-accent) 10%, transparent);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row-main {
            border: 0;
            background: transparent;
            color: var(--awiw-v3-text);
            box-shadow: none;
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row-title { color: var(--awiw-v3-text); }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row-meta,
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__empty { color: var(--awiw-v3-faint); }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__status {
            background: color-mix(in srgb, var(--awiw-v3-muted) 8%, transparent);
            color: var(--awiw-v3-muted);
            box-shadow: none;
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row[data-state="active"] .awiw-gbm__status {
            background: color-mix(in srgb, var(--awiw-v3-accent) 11%, transparent);
            color: var(--awiw-v3-accent);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__row[data-state="mixed"] .awiw-gbm__status {
            background: var(--awiw-v3-warning-surface);
            color: var(--awiw-v3-warning);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__nav {
            border-color: var(--awiw-v3-border-control);
            background: var(--awiw-v3-control);
            color: var(--awiw-v3-muted);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__nav:hover {
            border-color: var(--awiw-v3-border-strong);
            background: var(--awiw-v3-control-hover);
            color: var(--awiw-v3-accent);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__swatch {
            border-color: var(--awiw-v3-border-strong);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__empty {
            border-color: var(--awiw-v3-border-subtle);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__manager :is(input, select),
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__field :is(input, select) {
            border-color: var(--awiw-v3-border-control);
            background: var(--awiw-v3-control);
            color: var(--awiw-v3-text);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm :is(input, select):focus {
            border-color: var(--awiw-v3-focus);
        }
        .awiw-v3-panel.awiw-group-bypass-control-v3-panel .awiw-gbm__candidate-add {
            color: var(--awiw-v3-accent);
        }
        .awiw-group-bypass-control-v3-panel .awiw-gbm__config-root {
            display: grid;
            gap: 6px;
        }
        .awiw-group-bypass-control-v3-panel .awiw-gbm__config-root .awiw-gbm__field-row {
            gap: var(--awiw-v3-field-gap);
        }
        .awiw-group-bypass-control-v3-panel .awiw-gbm__config-root .awiw-gbm__field { gap: 0; }
        .awiw-group-bypass-control-v3-panel .awiw-gbm__config-root .awiw-gbm__field > span {
            color: var(--awiw-v3-muted);
            margin: 0 0 3px 1px;
            font-size: var(--awiw-v3-font-label);
            font-weight: 610;
            letter-spacing: 0;
            text-transform: none;
        }
        .awiw-group-bypass-control-v3-panel .awiw-gbm__config-root .awiw-gbm__field :is(select, input) {
            height: var(--awiw-v3-control-height-configure);
            border-color: var(--awiw-v3-border-control);
            background: var(--awiw-v3-control);
            color: var(--awiw-v3-text);
            font-size: var(--awiw-v3-font-control);
        }
    `);
}


function subscribe(target, names, callback) {
    if (!target || typeof target.addEventListener !== "function") return () => {};
    const subscribed = [];
    for (const name of names) {
        try {
            target.addEventListener(name, callback);
            subscribed.push(name);
        } catch {
            // Older graph event buses may reject event names they do not know.
        }
    }
    return () => {
        for (const name of subscribed) {
            try {
                target.removeEventListener?.(name, callback);
            } catch {
                // The target may already have been disposed with its graph.
            }
        }
    };
}


function bindImmediateActivation(target, callback) {
    if (!target || typeof target.addEventListener !== "function") return;
    let suppressCompatibilityClick = false;

    target.addEventListener("pointerdown", () => {
        // A fresh pointer gesture must never inherit suppression from an older
        // gesture whose compatibility click was omitted by the browser.
        suppressCompatibilityClick = false;
    });

    target.addEventListener("pointerup", (event) => {
        if (target.disabled) return;
        if (event?.button !== undefined && event.button !== 0) return;
        suppressCompatibilityClick = true;
        event?.preventDefault?.();
        event?.stopPropagation?.();
        callback(event);
    });

    target.addEventListener("pointercancel", () => {
        suppressCompatibilityClick = false;
    });

    target.addEventListener("click", (event) => {
        if (target.disabled) return;
        if (event?.detail === 0) {
            // Keyboard and assistive clicks are independent activations. Keep
            // any pending pointer compatibility-click suppression intact.
            callback(event);
            return;
        }
        if (suppressCompatibilityClick) {
            suppressCompatibilityClick = false;
            event?.preventDefault?.();
            event?.stopPropagation?.();
            return;
        }
        callback(event);
    });
}


function subscribeGraphChanges(graph, callback) {
    if (!graph || typeof callback !== "function") return () => {};
    let hub = GRAPH_CHANGE_HUBS.get(graph);
    if (!hub) {
        const listeners = new Set();
        const notify = (...args) => {
            for (const listener of [...listeners]) {
                try {
                    listener(...args);
                } catch (error) {
                    console.error("[Anythingwhatiwant] Group Bypass Control refresh hook failed", error);
                }
            }
        };
        hub = {
            listeners,
            notify,
            changeDepth: 0,
            afterChangeDepth: 0,
            previousChange: undefined,
            previousAfterChange: undefined,
            changeWrapper: undefined,
            afterChangeWrapper: undefined,
        };
        GRAPH_CHANGE_HUBS.set(graph, hub);
    }

    const install = (property, previousKey, wrapperKey, depthKey) => {
        if (hub[wrapperKey] && graph[property] === hub[wrapperKey]) return;
        const previous = graph[property];
        const wrapper = function (...args) {
            hub[depthKey] += 1;
            let result;
            try {
                result = previous?.apply(this, args);
            } finally {
                hub[depthKey] -= 1;
                // An extension can wrap our prior callback and then be wrapped
                // again here. Only the outermost shared wrapper notifies, so a
                // rebased chain still produces one debounced refresh.
                if (hub[depthKey] === 0) hub.notify(...args);
            }
            return result;
        };
        hub[previousKey] = previous;
        hub[wrapperKey] = wrapper;
        graph[property] = wrapper;
    };
    // Another extension may replace either callback after our first node was
    // attached. Every subscription verifies and safely rebases both channels.
    install("on_change", "previousChange", "changeWrapper", "changeDepth");
    install("onAfterChange", "previousAfterChange", "afterChangeWrapper", "afterChangeDepth");

    hub.listeners.add(callback);
    return () => {
        hub.listeners.delete(callback);
        if (hub.listeners.size) return;
        if (graph.on_change === hub.changeWrapper) graph.on_change = hub.previousChange;
        if (graph.onAfterChange === hub.afterChangeWrapper) {
            graph.onAfterChange = hub.previousAfterChange;
        }
        // Retire the hub even if a later extension currently owns a callback.
        // A future controller then wraps that live callback instead of reusing
        // a detached stale wrapper.
        GRAPH_CHANGE_HUBS.delete(graph);
    };
}


function setNodesMode(graph, nodes, mode) {
    const changed = [...new Set(nodes)].filter((node) => node && node.mode !== mode);
    if (!changed.length) return false;
    const failures = [];
    let transactionOpen = false;
    let mutated = false;
    try {
        if (typeof graph?.beforeChange === "function") {
            try {
                graph.beforeChange();
                transactionOpen = true;
            } catch (error) {
                console.error(
                    "[Anythingwhatiwant] Group Bypass Control could not start its history transaction",
                    error,
                );
                return false;
            }
        }
        for (const node of changed) {
            try {
                // A subgraph node is intentionally treated as one member.  Its internal
                // graph is not traversed or overwritten.
                node.mode = mode;
                mutated = true;
                node.setDirtyCanvas?.(true, false);
            } catch (error) {
                failures.push({ stage: "member", node, error });
            }
        }
    } finally {
        if (transactionOpen) {
            try {
                graph?.afterChange?.();
            } catch (error) {
                failures.push({ stage: "afterChange", error });
            }
        }
    }
    graph?.change?.();
    graph?.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);
    if (failures.length) {
        console.error(
            "[Anythingwhatiwant] Group Bypass Control completed with member/update errors",
            failures,
        );
    }
    return mutated;
}


class GroupBypassControlController {
    constructor(node) {
        this.node = node;
        this.graph = node.graph ?? null;
        this.live = false;
        this.destroyed = false;
        this.rowsData = [];
        this.graphCleanup = () => {};
        this.groupCleanups = new Map();
        this.refreshFrame = null;
        this.refreshTimer = null;
        this.fallbackTimer = null;
        this.lastRefreshAt = 0;
        this.visibleHint = true;
        this.structureSignature = "";
        this.allRowsData = [];
        this.rowElements = new Map();
        this.managerOpen = false;
        this.managerQuery = "";
        this.managerColor = "";
        this.selectedRowId = "";
        this.pendingLegacySelectAll = false;
        this.suppressGraphRefresh = false;
        this.localModeMutation = false;
        this.panel = null;
        this.domWidget = null;

        this.settings = normalizeSettings(node.properties);
        node.properties ??= {};
        const sharedConfigureOpen = node.properties[V3_PANEL_CONFIGURE_OPEN_PROPERTY];
        if (typeof sharedConfigureOpen === "boolean") {
            this.settings.configOpen = sharedConfigureOpen;
        } else {
            node.properties[V3_PANEL_CONFIGURE_OPEN_PROPERTY] = this.settings.configOpen;
        }
        applySettingsToProperties(node, this.settings);
        this.buildPanel();
        this.mountPanel();
        this.installListeners();
        this.installVisibilityWatcher();
        this.applySettingsToPanel();
    }

    buildPanel() {
        this.root = element("section", "awiw-gbm");
        this.root.dataset.configOpen = "false";
        this.root.dataset.awiwV3Density = "dense";
        this.root.setAttribute("aria-label", "Group bypass controller");

        const actions = element("div", "awiw-gbm__actions");
        this.addButton = element("button", "awiw-gbm__action", "ADD");
        this.addButton.type = "button";
        this.addButton.dataset.kind = "add";
        this.addButton.title = "Choose groups to control";
        this.removeButton = element("button", "awiw-gbm__action", "REMOVE");
        this.removeButton.type = "button";
        this.removeButton.disabled = true;
        this.removeButton.title = "Remove the selected row from this controller";
        this.enableAllButton = element("button", "awiw-gbm__action", "ENABLE");
        this.enableAllButton.type = "button";
        this.enableAllButton.disabled = true;
        this.enableAllButton.dataset.kind = "enable";
        this.bypassAllButton = element("button", "awiw-gbm__action", "BYPASS");
        this.bypassAllButton.type = "button";
        this.bypassAllButton.disabled = true;
        this.bypassAllButton.dataset.kind = "bypass";
        this.enableAllButton.title = "Enable visible selected groups";
        this.bypassAllButton.title = "Bypass visible selected groups";
        actions.append(this.addButton, this.removeButton, this.enableAllButton, this.bypassAllButton);

        this.list = element("div", "awiw-gbm__list awiw-v3-scroll-region");
        this.list.setAttribute("role", "list");

        this.manager = element("div", "awiw-gbm__manager");
        this.manager.hidden = true;
        const managerTools = element("div", "awiw-gbm__manager-tools");
        this.managerSearchInput = element("input");
        this.managerSearchInput.type = "text";
        this.managerSearchInput.placeholder = "Search groups to add…";
        this.managerSearchInput.autocomplete = "off";
        this.managerSearchInput.spellcheck = false;
        this.managerSearchInput.setAttribute("aria-label", "Search groups to add");
        this.managerColorSelect = element("select");
        this.managerColorSelect.setAttribute("aria-label", "Filter addable groups by color");
        managerTools.append(this.managerSearchInput, this.managerColorSelect);
        this.candidateList = element("div", "awiw-gbm__candidate-list awiw-v3-scroll-region");
        this.manager.append(managerTools, this.candidateList);

        this.configRoot = element("section", "awiw-gbm__config-root awiw-v3-panel__section");
        const fieldRow = element("div", "awiw-gbm__field-row awiw-v3-panel__fields");
        fieldRow.dataset.awiwV3Columns = "2";

        const sortField = element("label", "awiw-gbm__field awiw-v3-panel__field");
        sortField.append(element("span", "awiw-v3-panel__label", "Sort"));
        this.sortSelect = element("select");
        this.sortSelect.setAttribute("aria-label", "Group sort order");
        for (const [value, label] of [["position", "Canvas position"], ["name", "Group name"]]) {
            const option = element("option", "", label);
            option.value = value;
            this.sortSelect.append(option);
        }
        sortField.append(this.sortSelect);

        const colorField = element("label", "awiw-gbm__field awiw-v3-panel__field");
        colorField.append(element("span", "awiw-v3-panel__label", "Color filter"));
        this.colorSelect = element("select");
        this.colorSelect.setAttribute("aria-label", "Filter selected groups by color");
        colorField.append(this.colorSelect);

        const filterField = element("label", "awiw-gbm__field awiw-v3-panel__field");
        filterField.append(element("span", "awiw-v3-panel__label", "Title filter"));
        this.filterInput = element("input");
        this.filterInput.type = "text";
        this.filterInput.placeholder = "e.g. caption";
        this.filterInput.autocomplete = "off";
        this.filterInput.spellcheck = false;
        this.filterInput.setAttribute("aria-label", "Filter group titles");
        filterField.append(this.filterInput);

        fieldRow.append(sortField, colorField);
        this.configRoot.append(fieldRow, filterField);
        const content = element("div", "awiw-gbm__content");
        content.append(this.list, this.manager);
        this.root.append(actions, content);
    }

    mountPanel() {
        installStyles();
        const panel = mountV3Panel({
            node: this.node,
            canvas: app.canvas,
            title: NODE_TITLE,
            subtitle: "Control selected groups together.",
            status: () => `${this.rowsData.length} / ${this.allRowsData.length}`,
            identity: "group-bypass-control",
            widthClass: DEFAULT_NODE_WIDTH,
            compactBlocks: [{ root: this.root }],
            configureLabel: () => {
                const suffix = [
                    this.settings.sort === "name" ? "name" : "position",
                    this.settings.colorFilter || "all colors",
                ];
                return `Configure · ${suffix.join(" · ")}`;
            },
            configurePresentation: V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED,
            initialOpen: this.settings.configOpen,
            footer: "Anythingwhatiwant",
        });
        if (!panel) return null;
        panel.root.classList.add("awiw-group-bypass-control-v3-panel");
        panel.appendConfigure(this.configRoot);
        this.panel = panel;
        this.domWidget = panel.domWidget;
        this.details = panel.details;
        this.countBadge = panel.header.statusSlot;
        panel.addDisposeHook(() => {
            if (this.panel !== panel) return;
            this.panel = null;
            this.domWidget = null;
            this.detachRuntime();
            this.intersectionObserver?.disconnect?.();
            this.intersectionObserver = null;
            this.visibilityCleanup?.();
            this.visibilityCleanup = () => {};
            this.destroyed = true;
        });
        panel.sync();
        return panel;
    }

    installListeners() {
        bindImmediateActivation(this.addButton, () => this.setManagerOpen(!this.managerOpen));
        bindImmediateActivation(this.removeButton, () => this.removeSelectedGroup());
        bindImmediateActivation(this.enableAllButton, () => this.setAll(activeMode()));
        bindImmediateActivation(this.bypassAllButton, () => this.setAll(bypassMode()));
        this.sortSelect.addEventListener("change", () => {
            this.updateSettings({ sort: this.sortSelect.value });
        });
        this.filterInput.addEventListener("input", () => {
            this.updateSettings({ filter: this.filterInput.value });
        });
        this.colorSelect.addEventListener("change", () => {
            this.updateSettings({ colorFilter: this.colorSelect.value });
        });
        this.managerSearchInput.addEventListener("input", () => {
            this.managerQuery = this.managerSearchInput.value;
            this.renderCandidates();
        });
        this.managerColorSelect.addEventListener("change", () => {
            this.managerColor = this.managerColorSelect.value;
            this.renderCandidates();
        });
        this.details.addEventListener("toggle", () => {
            const configOpen = Boolean(this.details.open);
            // Assigning details.open while restoring a workflow also queues a
            // native toggle event. If it already matches persisted state,
            // this is hydration rather than a user edit and must not dirty the
            // graph again.
            if (configOpen === this.settings.configOpen) return;
            this.settings.configOpen = configOpen;
            applySettingsToProperties(this.node, this.settings);
            this.applySettingsToPanel();
        });
        for (const eventName of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick"] ) {
            this.root.addEventListener(eventName, (event) => event.stopPropagation());
        }
        this.root.addEventListener("keydown", (event) => event.stopPropagation());
    }

    installVisibilityWatcher() {
        this.visibilityCleanup?.();
        this.intersectionObserver?.disconnect?.();
        this.intersectionObserver = null;
        this.visibilityCleanup = subscribe(globalThis.document, [
            "visibilitychange",
            "input",
            "change",
            "focusout",
            "pointerup",
            "keyup",
        ], (event) => {
            if (event?.type !== "visibilitychange") {
                if (!this.isVisible()) return;
                // Nodes 2.0 does not invoke LiteGraph's onDrawForeground hook.
                // Document-level edit/gesture completion is renderer-neutral
                // and covers ComfyUI's canvas-only inline group-title editor.
                if (!this.checkStructure()) this.scheduleRefresh(EVENT_DEBOUNCE_MS);
                return;
            }
            if (this.isVisible()) {
                this.scheduleRefresh(0);
                this.armFallback();
            } else {
                this.clearFallback();
            }
        });
        if (typeof globalThis.IntersectionObserver === "function") {
            this.intersectionObserver = new globalThis.IntersectionObserver((entries) => {
                const entry = entries.find((candidate) => candidate.target === this.root);
                if (!entry) return;
                this.visibleHint = Boolean(entry.isIntersecting);
                if (this.visibleHint) {
                    this.scheduleRefresh(0);
                    this.armFallback();
                } else {
                    this.clearFallback();
                }
            });
            this.intersectionObserver.observe(this.root);
        }
    }

    isVisible() {
        if (globalThis.document?.visibilityState === "hidden") return false;
        if (this.root?.isConnected === false) return false;
        return this.visibleHint !== false;
    }

    attach(graph = this.node.graph) {
        if (!graph) return;
        if (this.live && this.graph === graph) {
            this.scheduleRefresh(0);
            this.armFallback();
            return;
        }
        const restoreVisibilityLifecycle = this.destroyed;
        this.detachRuntime();
        this.graph = graph;
        this.destroyed = false;
        this.live = true;
        if (restoreVisibilityLifecycle) this.installVisibilityWatcher();
        const eventTarget = graph.events ?? graph;
        const schedule = () => {
            if (this.suppressGraphRefresh || this.localModeMutation) return;
            this.scheduleRefresh(EVENT_DEBOUNCE_MS);
        };
        const eventCleanup = subscribe(eventTarget, GRAPH_EVENTS, schedule);
        const changeCleanup = subscribeGraphChanges(graph, schedule);
        this.graphCleanup = () => {
            eventCleanup();
            changeCleanup();
        };
        this.refresh();
        this.armFallback();
    }

    activate() {
        if (!this.panel || this.panel.disposed) this.mountPanel();
        else this.panel = refreshV3PanelLifecycle(this.panel) ?? this.panel;
        this.settings = normalizeSettings(this.node.properties);
        const sharedConfigureOpen = this.node.properties?.[V3_PANEL_CONFIGURE_OPEN_PROPERTY];
        if (typeof sharedConfigureOpen === "boolean") {
            this.settings.configOpen = sharedConfigureOpen;
        }
        applySettingsToProperties(this.node, this.settings);
        this.applySettingsToPanel();
        if (this.node.graph) this.attach(this.node.graph);
        else this.scheduleRefresh(0);
        this.panel?.sync();
        return this;
    }

    updateSettings(partial, refresh = true) {
        this.settings = normalizeSettings({
            [PROPERTY_SORT]: partial.sort ?? this.settings.sort,
            [PROPERTY_FILTER]: partial.filter ?? this.settings.filter,
            [PROPERTY_COLOR_FILTER]: partial.colorFilter ?? this.settings.colorFilter,
            [PROPERTY_CONFIG_OPEN]: partial.configOpen ?? this.settings.configOpen,
            [PROPERTY_VERSION]: SETTINGS_VERSION,
            [PROPERTY_SELECTION]: partial.selection ?? this.settings.selection,
        });
        applySettingsToProperties(this.node, this.settings);
        this.suppressGraphRefresh = true;
        try {
            this.node.graph?.change?.();
        } finally {
            this.suppressGraphRefresh = false;
        }
        this.node.setDirtyCanvas?.(true, true);
        if (refresh) {
            if (this.live && this.graph) this.refresh();
            else this.scheduleRefresh(0);
        }
    }

    applySettingsToPanel() {
        this.sortSelect.value = this.settings.sort;
        if (globalThis.document?.activeElement !== this.filterInput) {
            this.filterInput.value = this.settings.filter;
        }
        this.colorSelect.value = this.settings.colorFilter;
        this.root.dataset.configOpen = String(this.settings.configOpen);
        if (this.panel && !this.panel.disposed && this.details?.open !== this.settings.configOpen) {
            this.panel = refreshV3PanelLifecycle(this.panel, {
                reason: "group-configure-restore",
            }) ?? this.panel;
            this.domWidget = this.panel.domWidget;
            this.details = this.panel.details;
        } else {
            this.panel?.sync();
        }
    }

    scheduleRefresh(delay = EVENT_DEBOUNCE_MS) {
        if (this.destroyed || !this.live) return;
        if (this.refreshFrame !== null) {
            globalThis.cancelAnimationFrame?.(this.refreshFrame);
            this.refreshFrame = null;
        }
        if (this.refreshTimer !== null) {
            globalThis.clearTimeout?.(this.refreshTimer);
            this.refreshTimer = null;
        }
        const request = () => {
            if (typeof globalThis.requestAnimationFrame === "function") {
                this.refreshFrame = globalThis.requestAnimationFrame(() => {
                    this.refreshFrame = null;
                    this.refresh();
                });
            } else {
                this.refresh();
            }
        };
        if (delay > 0 && typeof globalThis.setTimeout === "function") {
            this.refreshTimer = globalThis.setTimeout(() => {
                this.refreshTimer = null;
                request();
            }, delay);
            this.refreshTimer?.unref?.();
        } else {
            request();
        }
    }

    clearFallback() {
        if (this.fallbackTimer !== null) {
            globalThis.clearTimeout?.(this.fallbackTimer);
            this.fallbackTimer = null;
        }
    }

    armFallback() {
        this.clearFallback();
        if (!this.live || this.destroyed || !this.isVisible()) return;
        this.fallbackTimer = globalThis.setTimeout?.(() => {
            this.fallbackTimer = null;
            if (!this.live || this.destroyed || !this.isVisible()) return;
            if (!this.checkStructure()) this.refreshModesOnly();
            this.armFallback();
        }, FALLBACK_REFRESH_MS) ?? null;
        this.fallbackTimer?.unref?.();
    }

    checkStructure() {
        if (!this.live || this.destroyed || !this.graph) return false;
        const nextSignature = groupStructureSignature(this.graph);
        if (nextSignature === this.structureSignature) return false;
        this.scheduleRefresh(0);
        return true;
    }

    noteVisible() {
        this.visibleHint = true;
        if (!this.live || this.destroyed) return;
        // ComfyUI's inline group-title editor only dirties the canvas. It does
        // not emit graph.change()/afterChange(), so the draw lifecycle is the
        // authoritative low-cost signal for title/bounds-only mutations.
        this.checkStructure();
        const now = globalThis.performance?.now?.() ?? Date.now();
        if (now - this.lastRefreshAt > FALLBACK_REFRESH_MS) this.refreshModesOnly();
        this.armFallback();
    }

    syncGroupListeners(groups) {
        const liveGroups = new Set(groups);
        for (const [group, cleanup] of this.groupCleanups) {
            if (liveGroups.has(group)) continue;
            cleanup();
            this.groupCleanups.delete(group);
        }
        for (const group of groups) {
            if (this.groupCleanups.has(group)) continue;
            const target = group.events ?? group;
            this.groupCleanups.set(
                group,
                subscribe(target, GROUP_EVENTS, () => this.scheduleRefresh(EVENT_DEBOUNCE_MS)),
            );
        }
    }

    refresh() {
        if (this.destroyed || !this.live || !this.graph) return;
        const groups = collectGroups(this.graph);
        this.syncGroupListeners(groups);
        if (this.pendingLegacySelectAll) {
            this.settings.selection = {
                graphId: graphIdentity(this.graph),
                items: groups.map(selectionRecord),
            };
            this.settings.version = SETTINGS_VERSION;
            this.pendingLegacySelectAll = false;
            applySettingsToProperties(this.node, this.settings);
        }

        const selectedGroups = this.resolveSelectedGroups(groups);
        const currentGraphId = graphIdentity(this.graph);
        if (this.settings.selection.graphId === currentGraphId) {
            const localById = new Map(
                selectedGroups.map((group) => [canonicalGroupId(group), group]),
            );
            const nextItems = this.settings.selection.items.map((item) => {
                const group = localById.get(item.id);
                return group ? selectionRecord(group) : item;
            });
            const fingerprintsChanged = nextItems.some((item, index) => {
                const previous = this.settings.selection.items[index];
                return item.title !== previous.title || item.color !== previous.color;
            });
            if (fingerprintsChanged) {
                // Keep the fallback fingerprint current after a group rename or
                // recolor, while preserving unresolved records for undo/load.
                this.settings.selection = { graphId: currentGraphId, items: nextItems };
                applySettingsToProperties(this.node, this.settings);
            }
        } else if (
            this.settings.selection.graphId
            && selectedGroups.length === this.settings.selection.items.length
        ) {
            // A pasted controller may land in another graph whose groups have
            // new IDs. Once the saved title+color fingerprint resolves
            // unambiguously, atomically rebind to the local IDs. This keeps
            // ADD/REMOVE and later serialization consistent with the rows the
            // user is actually controlling.
            this.settings.selection = {
                graphId: currentGraphId,
                items: selectedGroups.map(selectionRecord),
            };
            applySettingsToProperties(this.node, this.settings);
        }
        const rows = selectedGroups.map((group) => {
            const members = collectGroupMembers(this.graph, group, this.node);
            return {
                locator: createGroupLocator(this.graph, group),
                title: groupTitle(group),
                color: groupColor(group),
                members,
                state: classifyMembers(members),
            };
        });
        rows.sort((left, right) => compareRows(left, right, this.settings.sort));
        this.allRowsData = rows;
        this.rowsData = rows.filter((row) => this.rowMatchesFilters(row));
        this.structureSignature = groupStructureSignature(this.graph);
        this.lastRefreshAt = globalThis.performance?.now?.() ?? Date.now();
        this.syncFilterOptions(groups);
        this.renderRows();
        this.renderCandidates(groups);
        this.panel?.sync?.();
        this.panel?.layout?.invalidate?.("group-refresh");
        this.armFallback();
    }

    resolveSelectedGroups(groups) {
        const groupById = new Map(groups.map((group) => [canonicalGroupId(group), group]));
        const sameGraph = this.settings.selection.graphId === graphIdentity(this.graph);
        const resolved = [];
        const used = new Set();
        for (const item of this.settings.selection.items) {
            let group = sameGraph ? groupById.get(item.id) : null;
            if (!group && !sameGraph) {
                const matches = groups.filter((candidate) => (
                    groupTitle(candidate) === item.title
                    && groupColor(candidate) === item.color
                ));
                if (matches.length === 1) group = matches[0];
            }
            if (!group || used.has(group)) continue;
            used.add(group);
            resolved.push(group);
        }
        return resolved;
    }

    rowMatchesFilters(row) {
        const titleFilter = this.settings.filter.trim().toLocaleLowerCase();
        if (titleFilter && !row.title.toLocaleLowerCase().includes(titleFilter)) return false;
        return !this.settings.colorFilter || row.color === this.settings.colorFilter;
    }

    syncSelectOptions(select, colors, value, allLabel = "All colors") {
        const unique = [...new Set(colors.filter(Boolean))].sort();
        const options = [];
        const all = element("option", "", allLabel);
        all.value = "";
        options.push(all);
        for (const color of unique) {
            const option = element("option", "", color.toLocaleUpperCase());
            option.value = color;
            options.push(option);
        }
        if (value && !unique.includes(value)) {
            const missing = element("option", "", `${value.toLocaleUpperCase()} · missing`);
            missing.value = value;
            options.push(missing);
        }
        select.replaceChildren(...options);
        select.value = value;
    }

    syncFilterOptions(groups) {
        this.syncSelectOptions(
            this.colorSelect,
            this.allRowsData.map((row) => row.color),
            this.settings.colorFilter,
        );
        const selectedIds = new Set(
            this.allRowsData.map((row) => canonicalGroupId(row.locator.group)),
        );
        this.syncSelectOptions(
            this.managerColorSelect,
            groups.filter((group) => !selectedIds.has(canonicalGroupId(group))).map(groupColor),
            this.managerColor,
        );
    }

    renderRows() {
        const liveRowKeys = new Set(this.allRowsData.map((row) => row.locator.key));
        for (const key of this.rowElements.keys()) {
            if (!liveRowKeys.has(key)) this.rowElements.delete(key);
        }
        const rowElements = [];
        for (const rowData of this.rowsData) {
            let row = this.rowElements.get(rowData.locator.key);
            if (!row) {
                row = this.createRowElement(rowData.locator.key);
                this.rowElements.set(rowData.locator.key, row);
            }
            row._awiwRowData = rowData;
            this.updateRowElement(row, rowData);
            rowElements.push(row);
            rowData.element = row;
            rowData.selectButton = row._awiwMain;
            rowData.toggleButton = row._awiwStatus;
            rowData.navButton = row._awiwNav;
        }
        if (!rowElements.length) {
            const hasSelection = this.settings.selection.items.length > 0;
            const message = hasSelection
                ? "No selected groups match the filters."
                : "No groups selected · choose ADD.";
            rowElements.push(element("div", "awiw-gbm__empty", message));
        }
        this.list.replaceChildren(...rowElements);
        this.countBadge.textContent = `${this.rowsData.length} / ${this.allRowsData.length}`;
        const hasMembers = this.rowsData.some((row) => row.members.length > 0);
        this.enableAllButton.disabled = !hasMembers;
        this.bypassAllButton.disabled = !hasMembers;
        if (!this.rowsData.some((row) => row.locator.key === this.selectedRowId)) {
            this.selectedRowId = "";
        }
        this.removeButton.disabled = !this.selectedRowId;
        this.node.setDirtyCanvas?.(true, false);
    }

    createRowElement(key) {
        const row = element("div", "awiw-gbm__row");
        row.dataset.groupKey = key;
        row.setAttribute("role", "listitem");
        const main = element("button", "awiw-gbm__row-main");
        main.type = "button";
        const swatch = element("span", "awiw-gbm__swatch");
        const copy = element("div", "awiw-gbm__row-copy");
        const title = element("div", "awiw-gbm__row-title");
        const meta = element("div", "awiw-gbm__row-meta");
        copy.append(title, meta);
        main.append(swatch, copy);
        bindImmediateActivation(main, () => this.selectRow(row._awiwRowData?.locator));
        const status = element("button", "awiw-gbm__status");
        status.type = "button";
        bindImmediateActivation(status, () => this.toggleGroup(row._awiwRowData?.locator));
        const nav = element("button", "awiw-gbm__nav", "→");
        nav.type = "button";
        bindImmediateActivation(nav, () => this.navigate(row._awiwRowData?.locator));
        row.append(main, status, nav);
        row._awiwMain = main;
        row._awiwSwatch = swatch;
        row._awiwTitle = title;
        row._awiwMeta = meta;
        row._awiwStatus = status;
        row._awiwNav = nav;
        return row;
    }

    updateRowElement(row, rowData) {
        row.dataset.state = rowData.state.toLocaleLowerCase();
        row.dataset.selected = String(rowData.locator.key === this.selectedRowId);
        row._awiwSwatch.style.background = rowData.color;
        row._awiwTitle.textContent = rowData.title;
        row._awiwTitle.title = rowData.title;
        row._awiwMeta.textContent = `${rowData.members.length} ${rowData.members.length === 1 ? "NODE" : "NODES"}`;
        row._awiwStatus.textContent = rowData.state;
        row._awiwStatus.disabled = rowData.members.length === 0;
        row._awiwStatus.setAttribute("aria-label", `${rowData.title}: toggle bypass`);
        row._awiwMain.setAttribute("aria-label", `Select ${rowData.title} for removal`);
        row._awiwNav.setAttribute("aria-label", `Navigate to ${rowData.title}`);
    }

    refreshModesOnly() {
        if (this.destroyed || !this.live) return;
        for (const row of this.allRowsData) row.state = classifyMembers(row.members);
        for (const row of this.rowsData) {
            const elementForRow = this.rowElements.get(row.locator.key);
            if (elementForRow) this.updateRowElement(elementForRow, row);
        }
        this.lastRefreshAt = globalThis.performance?.now?.() ?? Date.now();
        this.node.setDirtyCanvas?.(true, false);
    }

    selectRow(locator) {
        if (!locator || locator.graph !== this.graph) return false;
        this.selectedRowId = this.selectedRowId === locator.key ? "" : locator.key;
        for (const row of this.rowsData) {
            const elementForRow = this.rowElements.get(row.locator.key);
            if (elementForRow) this.updateRowElement(elementForRow, row);
        }
        this.removeButton.disabled = !this.selectedRowId;
        return true;
    }

    toggleGroup(locator) {
        if (!locator || locator.graph !== this.graph) return false;
        const row = this.allRowsData.find((candidate) => candidate.locator.group === locator.group);
        if (!row) return false;
        // Group membership is renderer-owned and may settle one frame after an
        // ADD/drag operation.  Never make the first click operate on the stale
        // snapshot that happened to render the row.
        row.members = collectGroupMembers(this.graph, locator.group, this.node);
        row.state = classifyMembers(row.members);
        if (!row.members.length) {
            this.refreshModesOnly();
            return false;
        }
        const targetMode = row.state === "BYPASSED" ? activeMode() : bypassMode();
        this.localModeMutation = true;
        let changed = false;
        try {
            changed = setNodesMode(this.graph, row.members, targetMode);
        } finally {
            this.localModeMutation = false;
        }
        this.refreshModesOnly();
        return changed;
    }

    setAll(mode) {
        const members = this.rowsData.flatMap((row) => {
            row.members = collectGroupMembers(this.graph, row.locator.group, this.node);
            row.state = classifyMembers(row.members);
            return row.members;
        });
        this.localModeMutation = true;
        let changed = false;
        try {
            changed = setNodesMode(this.graph, members, mode);
        } finally {
            this.localModeMutation = false;
        }
        this.refreshModesOnly();
        return changed;
    }

    setManagerOpen(open) {
        this.managerOpen = Boolean(open);
        this.list.hidden = this.managerOpen;
        this.manager.hidden = !this.managerOpen;
        this.addButton.textContent = this.managerOpen ? "CLOSE" : "ADD";
        if (this.managerOpen) this.renderCandidates();
        this.applySettingsToPanel();
        this.panel?.layout?.invalidate?.("group-layout");
    }

    renderCandidates(groups = collectGroups(this.graph)) {
        if (!this.candidateList || !this.managerOpen) return;
        const selectedIds = new Set(
            this.allRowsData.map((row) => canonicalGroupId(row.locator.group)),
        );
        const query = this.managerQuery.trim().toLocaleLowerCase();
        const candidates = groups.filter((group) => {
            if (selectedIds.has(canonicalGroupId(group))) return false;
            if (query && !groupTitle(group).toLocaleLowerCase().includes(query)) return false;
            return !this.managerColor || groupColor(group) === this.managerColor;
        }).sort((left, right) => compareRows(
            { locator: createGroupLocator(this.graph, left), title: groupTitle(left) },
            { locator: createGroupLocator(this.graph, right), title: groupTitle(right) },
            this.settings.sort,
        ));
        const elements = candidates.map((group) => {
            const button = element("button", "awiw-gbm__candidate");
            button.type = "button";
            const swatch = element("span", "awiw-gbm__swatch");
            swatch.style.background = groupColor(group);
            const candidateTitle = element("span", "awiw-gbm__candidate-title", groupTitle(group));
            candidateTitle.title = groupTitle(group);
            button.append(swatch, candidateTitle, element("span", "awiw-gbm__candidate-add", "+"));
            bindImmediateActivation(button, () => this.addGroup(group));
            button._awiwGroup = group;
            return button;
        });
        if (!elements.length) {
            elements.push(element("div", "awiw-gbm__empty", "No addable groups match."));
        }
        this.candidateList.replaceChildren(...elements);
    }

    hasPartialForeignSelection(groups = collectGroups(this.graph)) {
        const selection = this.settings.selection;
        if (!selection.graphId || selection.graphId === graphIdentity(this.graph)) return false;
        const resolvedCount = this.resolveSelectedGroups(groups).length;
        return resolvedCount > 0 && resolvedCount < selection.items.length;
    }

    addGroup(group) {
        const groups = collectGroups(this.graph);
        if (!group || !groups.includes(group)) return false;
        // A partial fingerprint match cannot be converted to local IDs without
        // silently discarding the unresolved foreign records. Keep the saved
        // selection atomic until every record resolves (or none resolve, where
        // ADD intentionally starts a new local selection).
        if (this.hasPartialForeignSelection(groups)) return false;
        const id = canonicalGroupId(group);
        const currentGraphId = graphIdentity(this.graph);
        const baseItems = this.settings.selection.graphId === currentGraphId
            ? this.settings.selection.items
            : this.allRowsData.map((row) => selectionRecord(row.locator.group));
        if (!id || baseItems.some((item) => item.id === id)) return false;
        this.settings.selection = {
            graphId: currentGraphId,
            items: [...baseItems, selectionRecord(group)],
        };
        applySettingsToProperties(this.node, this.settings);
        this.suppressGraphRefresh = true;
        try {
            this.node.graph?.change?.();
        } finally {
            this.suppressGraphRefresh = false;
        }
        this.refresh();
        return true;
    }

    removeSelectedGroup() {
        if (!this.selectedRowId) return false;
        if (this.hasPartialForeignSelection()) return false;
        const row = this.allRowsData.find((candidate) => candidate.locator.key === this.selectedRowId);
        if (!row) return false;
        const id = canonicalGroupId(row.locator.group);
        this.settings.selection = {
            graphId: graphIdentity(this.graph),
            items: this.settings.selection.items.filter((item) => item.id !== id),
        };
        this.selectedRowId = "";
        applySettingsToProperties(this.node, this.settings);
        this.suppressGraphRefresh = true;
        try {
            this.node.graph?.change?.();
        } finally {
            this.suppressGraphRefresh = false;
        }
        this.refresh();
        return true;
    }

    navigate(locator) {
        if (locator.graph !== this.graph) return false;
        const group = collectGroups(this.graph).find((candidate) => candidate === locator.group);
        if (!group) return false;
        const canvas = app.canvas;
        const currentGraph = canvas?.getCurrentGraph?.() ?? canvas?.graph ?? this.graph;
        if (currentGraph && currentGraph !== this.graph) return false;
        if (typeof canvas?.centerOnNode === "function") canvas.centerOnNode(group);
        else if (typeof canvas?.centerOnItem === "function") canvas.centerOnItem(group);
        else return false;
        canvas.setDirty?.(true, true);
        return true;
    }

    serialize(serializedNode) {
        const settings = normalizeSettings(this.node.properties);
        applySettingsToProperties(this.node, settings);
        serializedNode.properties = {
            ...(serializedNode.properties ?? {}),
            [PROPERTY_SORT]: settings.sort,
            [PROPERTY_FILTER]: settings.filter,
            [PROPERTY_COLOR_FILTER]: settings.colorFilter,
            [PROPERTY_CONFIG_OPEN]: settings.configOpen,
            [PROPERTY_VERSION]: SETTINGS_VERSION,
            [PROPERTY_SELECTION]: {
                graphId: settings.selection.graphId,
                items: settings.selection.items.map((item) => ({ ...item })),
            },
        };
    }

    configure(serializedNode) {
        const incoming = serializedNode?.properties;
        const isLegacy = !incoming || !Object.prototype.hasOwnProperty.call(
            incoming,
            PROPERTY_VERSION,
        );
        this.node.properties = {
            ...(this.node.properties ?? {}),
            ...(incoming ?? {}),
        };
        if (isLegacy) {
            delete this.node.properties[PROPERTY_SELECTION];
            this.node.properties[PROPERTY_VERSION] = 1;
        }
        this.settings = normalizeSettings(this.node.properties);
        this.pendingLegacySelectAll = isLegacy;
        applySettingsToProperties(this.node, this.settings);
        this.applySettingsToPanel();
        this.panel?.layout?.invalidate?.("group-layout");
        if (this.live) this.scheduleRefresh(0);
    }

    detachRuntime() {
        this.graphCleanup();
        this.graphCleanup = () => {};
        for (const cleanup of this.groupCleanups.values()) cleanup();
        this.groupCleanups.clear();
        if (this.refreshFrame !== null) {
            globalThis.cancelAnimationFrame?.(this.refreshFrame);
            this.refreshFrame = null;
        }
        if (this.refreshTimer !== null) {
            globalThis.clearTimeout?.(this.refreshTimer);
            this.refreshTimer = null;
        }
        this.clearFallback();
        this.live = false;
    }

    destroy() {
        this.detachRuntime();
        this.destroyed = true;
        this.intersectionObserver?.disconnect?.();
        this.intersectionObserver = null;
        this.visibilityCleanup?.();
        this.visibilityCleanup = () => {};
        const panel = this.panel;
        this.panel = null;
        this.domWidget = null;
        this.details = null;
        panel?.dispose?.();
    }
}


function ensureController(node) {
    if (!node || (node.type !== NODE_TYPE && node.comfyClass !== NODE_TYPE)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    const existing = node._groupBypassControlController;
    if (existing) {
        const panel = existing.panel;
        const widget = panel?.domWidget ?? existing.domWidget;
        const widgetMounted = !Array.isArray(node.widgets) || node.widgets.includes(widget);
        if (!existing.destroyed && panel && !panel.disposed && widget && widgetMounted) {
            return existing;
        }
        existing.destroy();
        node._groupBypassControlController = null;
    }
    const controller = new GroupBypassControlController(node);
    node._groupBypassControlController = controller;
    if (node.graph) controller.attach(node.graph);
    return controller;
}


function registerGroupBypassControlNode() {
    const LiteGraph = liteGraph();
    const existing = LiteGraph.registered_node_types?.[NODE_TYPE];
    if (existing) {
        registeredNodeClass = existing;
        return existing;
    }
    if (registeredNodeClass) return registeredNodeClass;
    const BaseNode = globalThis.LGraphNode ?? LiteGraph.LGraphNode;
    if (typeof BaseNode !== "function") {
        throw new Error("Group Bypass Control requires LiteGraph's LGraphNode class");
    }

    class GroupBypassControlNode extends BaseNode {
        static title = NODE_TITLE;
        static type = NODE_TYPE;
        static category = NODE_CATEGORY;

        constructor(title = NODE_TITLE) {
            super(title);
            this.title = title;
            this.type = NODE_TYPE;
            this.comfyClass = NODE_TYPE;
            this.category = NODE_CATEGORY;
            this.isVirtualNode = true;
            this.serialize_widgets = false;
            this.properties ??= {};
            if (!Object.prototype.hasOwnProperty.call(this.properties, PROPERTY_VERSION)) {
                this.properties[PROPERTY_VERSION] = SETTINGS_VERSION;
                this.properties[PROPERTY_SELECTION] = { graphId: "", items: [] };
            }
            ensureController(this);
        }

        onAdded(graph) {
            const controller = ensureController(this);
            controller?.attach(graph ?? this.graph);
            controller?.activate();
            ensureComfyNodeBadge(this, app);
        }

        onRemoved() {
            this._groupBypassControlController?.destroy();
        }

        onDrawForeground() {
            this._groupBypassControlController?.noteVisible();
        }

        onSerialize(serializedNode) {
            ensureController(this)?.serialize(serializedNode);
        }

        onConfigure(serializedNode) {
            ensureController(this)?.configure(serializedNode);
        }
    }

    LiteGraph.registerNodeType(NODE_TYPE, GroupBypassControlNode);
    GroupBypassControlNode.category = NODE_CATEGORY;
    registeredNodeClass = GroupBypassControlNode;
    return GroupBypassControlNode;
}


app.registerExtension({
    name: EXTENSION_NAME,

    init() {
        installStyles();
    },

    registerCustomNodes() {
        registerGroupBypassControlNode();
    },

    beforeRegisterVueAppNodeDefs(nodeDefs) {
        for (const nodeDef of nodeDefs ?? []) {
            if (nodeDef?.name !== NODE_TYPE) continue;
            // ComfyUI synthesizes frontend-only definitions with the internal
            // LiteGraph registration key as display_name. Keep the namespaced
            // type for serialization while exposing the polished public name.
            nodeDef.display_name = NODE_TITLE;
            nodeDef.category = NODE_CATEGORY;
            nodeDef.description = NODE_DESCRIPTION;
            // Keep this virtual node attributed to the pack in ComfyUI's node
            // definition store.  This only controls UI provenance/badges; the
            // node remains frontend-only and never enters the execution graph.
            nodeDef.python_module = NODE_PYTHON_MODULE;
        }
    },

    nodeCreated(node) {
        ensureController(node);
    },

    loadedGraphNode(node) {
        const controller = ensureController(node);
        if (!controller) return;
        ensureComfyNodeBadge(node, app);
        controller.activate();
    },

    afterConfigureGraph() {
        const graph = app.canvas?.getCurrentGraph?.() ?? app.canvas?.graph ?? app.graph;
        for (const node of graphNodes(graph)) {
            const controller = ensureController(node);
            if (!controller) continue;
            ensureComfyNodeBadge(node, app);
            controller.activate();
        }
    },
});


export {
    DEFAULT_SETTINGS,
    GroupBypassControlController,
    NODE_CATEGORY,
    NODE_DESCRIPTION,
    NODE_TITLE,
    NODE_TYPE,
    PROPERTY_COLOR_FILTER,
    PROPERTY_CONFIG_OPEN,
    PROPERTY_FILTER,
    PROPERTY_SELECTION,
    PROPERTY_SORT,
    PROPERTY_VERSION,
    SETTINGS_VERSION,
    activeMode,
    bypassMode,
    classifyMembers,
    collectGroupMembers,
    collectGroups,
    createGroupLocator,
    groupStructureSignature,
    normalizeSettings,
    registerGroupBypassControlNode,
    setNodesMode,
    subscribeGraphChanges,
};
