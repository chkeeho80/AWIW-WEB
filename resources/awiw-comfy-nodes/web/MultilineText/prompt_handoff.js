const CHANNEL = "awiw-comfy-prompt";
const VERSION = 1;
const MAX_RECEIPTS = 128;
const MAX_RECEIPT_CHARACTERS = 4 * 1024 * 1024;
const RECEIPT_TTL_MS = 120_000;

export function transferError(code, message) {
    return Object.assign(new Error(message), { code });
}

function loopbackOrigin(value) {
    try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol)
            || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
            || url.username || url.password) return "";
        return url.origin;
    } catch { return ""; }
}

export function trustedParentOrigin(scope) {
    if (!scope?.parent || scope.parent === scope) return "";
    const ancestors = scope.location?.ancestorOrigins;
    // Never allow a referrer or caller field to override the actual ancestor.
    if (ancestors?.length) return loopbackOrigin(ancestors[0] ?? ancestors.item?.(0));
    return loopbackOrigin(scope.document?.referrer || "");
}

export function installPromptHandoffBridge({ scope, discover, apply }) {
    const origin = trustedParentOrigin(scope);
    if (!origin || typeof scope?.addEventListener !== "function") return null;
    const parent = scope.parent;
    const sessionId = globalThis.crypto?.randomUUID?.()
        ?? `prompt-session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const receipts = new Map();
    let disposed = false;
    let applying = false;
    let receiptCharacters = 0;
    const removeReceipt = (key) => {
        const receipt = receipts.get(key);
        if (!receipt) return;
        receiptCharacters -= receipt.fingerprint.length;
        receipts.delete(key);
    };
    const result = (requestId, fields) => ({ channel: CHANNEL, version: VERSION, type: "result", requestId, ...fields });
    const failure = (requestId, error) => result(requestId, {
        ok: false,
        error: { code: error?.code || "transfer-failed", message: error?.message || "Prompt transfer failed." },
    });
    const execute = async (request) => {
        try {
            if (request.type === "discover") {
                return result(request.requestId, { ok: true, data: { ...await discover(), sessionId } });
            }
            if (request.sessionId !== sessionId) throw transferError("stale-session", "The ComfyUI frame changed. Choose a target again.");
            if (applying) throw transferError("transfer-busy", "Another prompt transfer is being applied.");
            applying = true;
            try {
                const data = await apply(request, { isCurrent: () => !disposed });
                return result(request.requestId, { ok: true, data: { ...data, sessionId } });
            } finally { applying = false; }
        } catch (error) { return failure(request.requestId, error); }
    };
    const onMessage = async (event) => {
        if (disposed || event.source !== parent || event.origin !== origin) return;
        const request = event.data;
        if (!request || request.channel !== CHANNEL || request.version !== VERSION
            || !["discover", "apply"].includes(request.type)
            || typeof request.requestId !== "string" || !request.requestId || request.requestId.length > 128) return;
        let fingerprint;
        try { fingerprint = JSON.stringify(request); } catch { return; }
        // JSON may escape every character in a valid 262144-character prompt.
        if (fingerprint.length > 262_144 * 6 + 4096) return;
        const now = Date.now();
        for (const [key, receipt] of receipts) {
            if (receipt.done && now - receipt.at > RECEIPT_TTL_MS) removeReceipt(key);
        }
        let receipt = receipts.get(request.requestId);
        if (receipt && receipt.fingerprint !== fingerprint) {
            parent.postMessage(failure(request.requestId, transferError("request-conflict", "This request ID was already used.")), origin);
            return;
        }
        if (!receipt) {
            receipt = { fingerprint, at: now, done: false, promise: execute(request) };
            receipts.set(request.requestId, receipt);
            receiptCharacters += fingerprint.length;
        }
        const response = await receipt.promise;
        receipt.done = true;
        // Long prompts must not leave an unbounded replay cache in the canvas.
        for (const [key, entry] of receipts) {
            if (receipts.size <= MAX_RECEIPTS && receiptCharacters <= MAX_RECEIPT_CHARACTERS) break;
            if (entry.done) removeReceipt(key);
        }
        if (!disposed) parent.postMessage(response, origin);
    };
    scope.addEventListener("message", onMessage);
    parent.postMessage({ channel: CHANNEL, version: VERSION, type: "ready", sessionId }, origin);
    return {
        scope, sessionId,
        dispose() {
            disposed = true;
            receipts.clear();
            receiptCharacters = 0;
            scope.removeEventListener?.("message", onMessage);
        },
    };
}
