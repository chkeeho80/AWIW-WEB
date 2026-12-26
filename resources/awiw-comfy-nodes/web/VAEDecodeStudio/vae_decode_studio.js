import { app } from "/scripts/app.js";
import { labelInputs } from "../_awiw_core/input_sources.js";
import { fitHeight, setAdvanced, showWidget } from "../_awiw_core/native_look.js";
import { reportChanges, typeOf, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";


const STATES = new WeakSet();


function draw(node) {
    const tiled = widgetOf(node, "decode_mode")?.value === "tiled";
    showWidget(widgetOf(node, "decode_mode"), true, "decode");
    for (const name of ["tile_size", "overlap", "temporal_size", "temporal_overlap"]) {
        const widget = widgetOf(node, name);
        showWidget(widget, tiled, name.replace("_", " "));
        // The temporal ones are for video only.
        setAdvanced(widget, name.startsWith("temporal"));
    }
    labelInputs(node, app);
    fitHeight(node);
}


export function install(node) {
    if (typeOf(node) !== NODE_IDS.vaeDecodeStudio || STATES.has(node)) return;
    STATES.add(node);
    reportChanges(node, node.widgets);
    watchFlow(node, () => draw(node));
    draw(node);
}


app.registerExtension({ name: "Anythingwhatiwant.VAEDecodeStudio", nodeCreated: install });
