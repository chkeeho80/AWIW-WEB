import { app } from "/scripts/app.js";
import { element, setNativeWidgetValue } from "../_awiw_core/dom.js";
import { addRow, addSegments, button, fitHeight, icon, openMenu, option, showWidget } from "../_awiw_core/native_look.js";
import { changeGraph, reportChanges, typeOf, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { firstExecutionValue } from "../_awiw_core/v3_execution.js";
import { notifyV3SeedSourceChange } from "../_awiw_core/v3_seed.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";


const FIXED = "FIXED", RANDOM = "RANDOM EACH RUN";
const MAX_SEED = 1_125_899_906_842_624;
const HISTORY = "awiw_seed_memory_v3_history", SAVED = "awiw_seed_memory_state", KEPT = 5;
const STATES = new WeakMap();
const usable = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_SEED;
const history = (node) => (Array.isArray(node.properties?.[HISTORY]) ? node.properties[HISTORY] : []).map(Number).filter(usable).slice(0, KEPT);


function randomSeed() {
    const words = crypto.getRandomValues(new Uint32Array(2));
    // 2^50 values out of 53 random bits, so each comes up equally often.
    return ((words[0] & 0x1fffff) * 2 ** 32 + words[1]) % MAX_SEED;
}


function write(node, mode, seed) {
    changeGraph(app, node.graph, () => {
        setNativeWidgetValue(widgetOf(node, "mode"), mode, { node, canvas: app.canvas });
        if (seed !== undefined) setNativeWidgetValue(widgetOf(node, "seed"), seed, { node, canvas: app.canvas });
    });
}


function draw(state) {
    const { node } = state, random = widgetOf(node, "mode").value === RANDOM, seeds = history(node);
    state.mode.draw();
    showWidget(widgetOf(node, "seed"), !random, "seed");
    state.recent.disabled = !seeds.length;
    state.recent.querySelector(".v").replaceChildren(seeds.length ? String(seeds[0]) : element("em", "", "none yet"));
    fitHeight(node);
}


export function install(node) {
    if (typeOf(node) !== NODE_IDS.seedMemory || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node };
    STATES.set(node, state);
    const native = [...node.widgets];
    state.mode = addSegments(node, widgetOf(node, "mode"), { [FIXED]: "Fixed", [RANDOM]: "Random each run" }, (value) => {
        // Going back to fixed keeps the seed that ran last: that is the picture on the screen.
        write(node, value, value === FIXED ? history(node)[0] ?? Math.max(0, widgetOf(node, "seed").value) : undefined);
    });
    const foot = addRow(node, "awiw_seed_recent"), line = element("div", "awiw-line");
    state.recent = button("awiw-field", element("span", "l", "recent"), "Seeds that ran last", () => openMenu(state.recent, (menu, close) => {
        const now = widgetOf(node, "mode").value === FIXED ? widgetOf(node, "seed").value : null;
        menu.append(...history(node).map((seed, index) => option(String(seed), index ? "" : "last", seed === now, () => { close(); write(node, FIXED, seed); })));
    }));
    state.recent.append(element("span", "v"), icon("down"));
    line.append(state.recent, button("awiw-tool", icon("shuffle"), "New seed", () => write(node, FIXED, randomSeed())));
    foot.root.append(line);
    reportChanges(node, native);

    const { onExecuted, onSerialize, onConfigure } = node;
    node.onExecuted = function (output, ...args) {
        const result = onExecuted?.call(this, output, ...args);
        const seed = Number(firstExecutionValue(output?.ui ?? output, "seed_memory_value"));
        if (usable(seed)) {
            const before = history(node);
            if (before[0] !== seed) {
                (node.properties ??= {})[HISTORY] = [seed, ...before].slice(0, KEPT);
                node.graph?.change?.();
            }
            draw(state);
        }
        return result;
    };
    node.onSerialize = function (saved, ...args) {
        const result = onSerialize?.call(this, saved, ...args);
        // The node reads this copy when it runs inside a saved picture.
        if (saved) saved[SAVED] = { version: 1, mode: widgetOf(node, "mode").value, seed: Number(widgetOf(node, "seed").value) || 0, history: history(node) };
        return result;
    };
    node.onConfigure = function (saved, ...args) {
        const result = onConfigure?.call(this, saved, ...args);
        if (saved?.[SAVED]?.version === 1) (node.properties ??= {})[HISTORY] = [...saved[SAVED].history ?? []];
        return result;
    };
    watchFlow(node, () => { draw(state); notifyV3SeedSourceChange(node); });
    draw(state);
    return state;
}


app.registerExtension({ name: "Anythingwhatiwant.SeedMemory", nodeCreated: install });
