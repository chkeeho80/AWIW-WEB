import { indexLiveGraph } from "./live_graph.js";
import { typeOf } from "./preset_flow.js";


/** ComfyUI gives back what each node showed when a workflow tab comes to the front again. Calls `accept(node, output)` for the nodes of one kind. */
export function giveBack(app, type, nodeOutputs, accept) {
    const root = app.rootGraph ?? app.graph;
    const outputs = nodeOutputs instanceof Map ? nodeOutputs : new Map(Object.entries(nodeOutputs ?? {}));
    if (!root || !outputs.size) return;
    for (const { node, graph, locator } of indexLiveGraph(root)) {
        if (typeOf(node) !== type) continue;
        // By the path a run uses, or by the id of the subgraph the node is in.
        const output = outputs.get(String(locator)) ?? outputs.get(graph === root ? String(node.id) : `${graph?.id}:${node.id}`);
        if (output) accept(node, output);
    }
}


/** Where ComfyUI serves a file it wrote. */
export function fileAddress(api, file, extra = {}) {
    if (!file?.filename) return "";
    const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder ?? "", type: file.type ?? "output", ...extra });
    return api.apiURL(`/view?${query}`);
}


export function download(address, name) {
    const link = document.createElement("a");
    Object.assign(link, { href: address, download: name });
    document.body.append(link);
    link.click();
    link.remove();
}
