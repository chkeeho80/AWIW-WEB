const COMFY_NODE_BADGE_EXTENSION = "Comfy.NodeBadge";
const BADGE_ATTACHED = Symbol.for("anythingwhatiwant.comfy-node-badge-attached");


/**
 * Frontend-only LiteGraph classes bypass ComfyUI's generated ComfyNode
 * constructor, so the core nodeCreated hooks are not invoked for them.
 * Attach ComfyUI's own badge hook once instead of drawing a look-alike badge.
 */
export function ensureComfyNodeBadge(node, app) {
    if (!node) return false;
    if (node[BADGE_ATTACHED]) return true;

    let badgeExtension;
    try {
        badgeExtension = app?.extensions?.find(
            (extension) => extension?.name === COMFY_NODE_BADGE_EXTENSION,
        );
    } catch {
        return false;
    }
    if (typeof badgeExtension?.nodeCreated !== "function") return false;

    node[BADGE_ATTACHED] = true;
    try {
        const pending = badgeExtension.nodeCreated.call(badgeExtension, node);
        pending?.catch?.((error) => {
            delete node[BADGE_ATTACHED];
            console.warn("[Anythingwhatiwant] Could not attach ComfyUI's node badge", error);
        });
        node.setDirtyCanvas?.(true, true);
        return true;
    } catch (error) {
        delete node[BADGE_ATTACHED];
        console.warn("[Anythingwhatiwant] Could not attach ComfyUI's node badge", error);
        return false;
    }
}


export {
    BADGE_ATTACHED,
    COMFY_NODE_BADGE_EXTENSION,
};
