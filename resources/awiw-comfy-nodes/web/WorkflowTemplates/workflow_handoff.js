const CHANNEL = "awiw-comfy-workflow";
const VERSION = 1;
const TTL = 120_000;
const MAX_RECEIPTS = 128;
const MAX_RECEIPT_CHARACTERS = 4 * 1024 * 1024;
const fail = (code, message) => Object.assign(new Error(message), { code });

function parentOrigin(scope) {
    if (!scope?.parent || scope.parent === scope) return "";
    const ancestors = scope.location?.ancestorOrigins;
    const raw = ancestors?.length ? ancestors[0] ?? ancestors.item?.(0) : scope.document?.referrer;
    try {
        const url = new URL(raw);
        return ["http:", "https:"].includes(url.protocol)
            && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
            && !url.username && !url.password ? url.origin : "";
    } catch { return ""; }
}

/** Only the actual loopback parent may create a workflow in this frame. */
export function installWorkflowHandoffBridge({ scope, discover, apply, channel = CHANNEL, maxRequestBytes = null }) {
    const origin = parentOrigin(scope);
    if (!origin || typeof scope?.addEventListener !== "function") return null;
    const parent = scope.parent;
    const sessionId = globalThis.crypto?.randomUUID?.()
        ?? `workflow-session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const receipts = new Map();
    let receiptCharacters = 0;
    let disposed = false;
    let applying = false;
    const result = (requestId, fields) => ({ channel, version: VERSION, type: "result", requestId, ...fields });
    const failure = (requestId, error) => result(requestId, { ok: false,
        error: { code: error?.code || "workflow-failed", message: error?.message || "Workflow creation failed." } });
    const remove = (key) => {
        const item = receipts.get(key);
        if (item) { receiptCharacters -= item.fingerprint.length; receipts.delete(key); }
    };
    async function execute(request) {
        try {
            if (request.type === "discover") return result(request.requestId, { ok: true, data: { ...await discover(), sessionId } });
            if (request.sessionId !== sessionId) throw fail("stale-session", "The ComfyUI frame changed. Refresh the workflow choices.");
            if (applying) throw fail("transfer-busy", "Another workflow is being created.");
            applying = true;
            try {
                const data = await apply(request, { isCurrent: () => !disposed });
                return result(request.requestId, { ok: true, data: { ...data, sessionId } });
            } finally { applying = false; }
        } catch (error) { return failure(request.requestId, error); }
    }
    async function onMessage(event) {
        if (disposed || event.source !== parent || event.origin !== origin) return;
        const request = event.data;
        if (!request || request.channel !== channel || request.version !== VERSION
            || !["discover", "apply"].includes(request.type)
            || typeof request.requestId !== "string" || !request.requestId || request.requestId.length > 128) return;
        let fingerprint;
        try { fingerprint = JSON.stringify(request); } catch { return; }
        if (maxRequestBytes === null ? fingerprint.length > 262_144 * 6 + 4096
            : new TextEncoder().encode(fingerprint).byteLength > maxRequestBytes) {
            parent.postMessage(failure(request.requestId, fail("workflow-too-large", "This workflow exceeds the import size limit.")), origin);
            return;
        }
        const now = Date.now();
        for (const [key, receipt] of receipts) if (receipt.done && now - receipt.at > TTL) remove(key);
        let receipt = receipts.get(request.requestId);
        if (receipt && receipt.fingerprint !== fingerprint) {
            parent.postMessage(failure(request.requestId, fail("request-conflict", "This request ID was already used.")), origin);
            return;
        }
        if (!receipt) {
            receipt = { fingerprint, at: now, done: false, promise: execute(request) };
            receipts.set(request.requestId, receipt);
            receiptCharacters += fingerprint.length;
        }
        const response = await receipt.promise;
        receipt.done = true;
        for (const [key, item] of receipts) {
            if (receipts.size <= MAX_RECEIPTS && receiptCharacters <= MAX_RECEIPT_CHARACTERS) break;
            if (item.done) remove(key);
        }
        if (!disposed) parent.postMessage(response, origin);
    }
    scope.addEventListener("message", onMessage);
    parent.postMessage({ channel, version: VERSION, type: "ready", sessionId }, origin);
    return { scope, sessionId, dispose() {
        disposed = true; receipts.clear(); receiptCharacters = 0;
        scope.removeEventListener?.("message", onMessage);
    } };
}
