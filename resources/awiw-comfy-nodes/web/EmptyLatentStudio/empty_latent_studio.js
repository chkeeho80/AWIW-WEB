import { app } from "/scripts/app.js";
import { labelInputs, originOf } from "../_awiw_core/input_sources.js";
import { fitHeight, setAdvanced, showWidget } from "../_awiw_core/native_look.js";
import { reportChanges, typeOf, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";


const STATES = new WeakSet();


function draw(node) {
    const w = (name) => widgetOf(node, name), manual = w("mode")?.value === "manual";
    showWidget(w("mode"), true, "mode");
    showWidget(w("batch_size"), true, "batch size");
    // Which latent the model needs is known from the sampler; naming the family by hand is the exception.
    setAdvanced(w("mode"), !manual);
    showWidget(w("family"), manual, "family");
    for (const name of ["width", "height"]) showWidget(w(`manual_${name}`), !originOf(node, name, app), name);
    labelInputs(node, app);
    fitHeight(node);
}


export function install(node) {
    if (typeOf(node) !== NODE_IDS.emptyLatentStudio || STATES.has(node)) return;
    STATES.add(node);
    reportChanges(node, node.widgets);
    watchFlow(node, () => draw(node));
    draw(node);
}


app.registerExtension({ name: "Anythingwhatiwant.EmptyLatentStudio", nodeCreated: install });
