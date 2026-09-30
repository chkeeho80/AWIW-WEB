const PROMPT_HANDOFF_VERSION = 1;
const PROMPT_HANDOFF_CHANNEL = "anythingwhatiwant-prompt-handoff";
const PROMPT_HANDOFF_REQUEST_KEY = "anythingwhatiwant:prompt-handoff:request";
const PROMPT_HANDOFF_RESPONSE_KEY = "anythingwhatiwant:prompt-handoff:response";
const PROMPT_HANDOFF_DISCOVER = "awiw:prompt-handoff:discover";
const PROMPT_HANDOFF_TARGET = "awiw:prompt-handoff:target";
const PROMPT_HANDOFF_REPLACE = "awiw:prompt-handoff:replace";
const PROMPT_HANDOFF_ACK = "awiw:prompt-handoff:ack";
const MAX_PROMPT_HANDOFF_LENGTH = 1_048_576;
const RECEIPT_LIMIT = 160;


function handoffId(prefix = "prompt") {
    const cleanPrefix = String(prefix || "prompt").replace(/[^a-z0-9_-]+/gi, "-");
    try {
        if (typeof globalThis.crypto?.randomUUID === "function") {
            return `${cleanPrefix}-${globalThis.crypto.randomUUID()}`;
        }
    } catch {
        // A timestamp and nonce remain sufficient for an ephemeral browser target.
    }
    return `${cleanPrefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}


function cleanTargetId(value) {
    return String(value ?? "").trim();
}


function normalizePromptTarget(value) {
    const source = value && typeof value === "object" ? value : {};
    const id = cleanTargetId(
        source.id
        ?? source.target_id
        ?? source.targetId,
    );
    if (!id) return null;
    const label = String(source.label || source.title || "").trim();
    return {
        id,
        label: label || `Prompt Encoder ${id}`,
        ready: source.ready !== false,
        reason: String(source.reason || "").trim(),
    };
}


function postTransportPayload({
    channel = null,
    scope = globalThis,
    storageKey,
    payload,
}) {
    let published = false;
    let lastError = null;
    if (channel) {
        try {
            channel.postMessage(payload);
            published = true;
        } catch (error) {
            lastError = error;
        }
    }
    if (scope?.localStorage && storageKey) {
        try {
            scope.localStorage.setItem(storageKey, JSON.stringify(payload));
            // The storage event is dispatched to sibling documents from the
            // setItem call even when the key is removed immediately.  Keep
            // the transport transient so the last composed prompt is not
            // left readable at rest by unrelated same-origin code.
            scope.localStorage.removeItem(storageKey);
            published = true;
        } catch (error) {
            lastError = error;
        }
    }
    if (!published && lastError) throw lastError;
    return published;
}


class PromptHandoffBridge {
    constructor({ scope = globalThis, timeoutMs = 5_000 } = {}) {
        this.scope = scope;
        this.timeoutMs = timeoutMs;
        this.setTimer = typeof scope?.setTimeout === "function"
            ? scope.setTimeout.bind(scope)
            : typeof globalThis.setTimeout === "function"
                ? globalThis.setTimeout.bind(globalThis)
                : null;
        this.clearTimer = typeof scope?.clearTimeout === "function"
            ? scope.clearTimeout.bind(scope)
            : typeof globalThis.clearTimeout === "function"
                ? globalThis.clearTimeout.bind(globalThis)
                : null;
        this.channel = null;
        this.storageAvailable = false;
        this.pending = new Map();
        this.targets = new Map();
        this.discoveryRequestId = "";
        this.onChannelMessage = (event) => this.acceptMessage(event?.data);
        this.onStorage = (event) => {
            if (event?.key !== PROMPT_HANDOFF_RESPONSE_KEY || !event.newValue) return;
            try {
                this.acceptMessage(JSON.parse(event.newValue));
            } catch {
                // Ignore unrelated or malformed localStorage traffic.
            }
        };

        if (typeof scope?.BroadcastChannel === "function") {
            try {
                this.channel = new scope.BroadcastChannel(PROMPT_HANDOFF_CHANNEL);
                if (typeof this.channel.addEventListener === "function") {
                    this.channel.addEventListener("message", this.onChannelMessage);
                } else {
                    this.channel.onmessage = this.onChannelMessage;
                }
            } catch {
                this.channel = null;
            }
        }
        if (scope?.localStorage && typeof scope?.addEventListener === "function") {
            scope.addEventListener("storage", this.onStorage);
            this.storageAvailable = true;
        }
        this.transport = this.channel && this.storageAvailable
            ? "broadcast+storage"
            : this.channel
                ? "broadcast"
                : this.storageAvailable
                    ? "storage"
                    : "unavailable";
    }

    publish(payload) {
        const published = postTransportPayload({
            channel: this.channel,
            scope: this.scope,
            storageKey: PROMPT_HANDOFF_REQUEST_KEY,
            payload,
        });
        if (!published) throw new Error("This browser cannot reach Prompt Encoder.");
    }

    targetList() {
        const sorted = [...this.targets.values()].sort((left, right) => (
            Number(right.ready) - Number(left.ready)
            || left.label.localeCompare(right.label, undefined, { sensitivity: "base" })
            || left.id.localeCompare(right.id, undefined, { sensitivity: "base" })
        ));
        const labelCounts = new Map();
        for (const target of sorted) {
            const key = target.label.toLocaleLowerCase();
            labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
        }
        return sorted.map((target) => {
            if ((labelCounts.get(target.label.toLocaleLowerCase()) ?? 0) < 2) return target;
            const suffix = target.id.replace(/[^a-z0-9]+/gi, "").slice(-8) || target.id.slice(-8);
            return {
                ...target,
                label: `${target.label} · duplicate ${suffix}`,
                ready: false,
                reason: "Duplicate target label. Close the matching ComfyUI tab or rename its workflow/node, then refresh.",
            };
        });
    }

    async discover({ waitMs = 520 } = {}) {
        this.targets.clear();
        this.discoveryRequestId = handoffId("prompt-discover");
        if (this.transport === "unavailable") return [];
        try {
            this.publish({
                type: PROMPT_HANDOFF_DISCOVER,
                version: PROMPT_HANDOFF_VERSION,
                requestId: this.discoveryRequestId,
            });
        } catch {
            return [];
        }
        if (this.setTimer) {
            await new Promise((resolve) => this.setTimer(resolve, Math.max(0, waitMs)));
        }
        return this.targetList();
    }

    send(positivePrompt, { targetId } = {}) {
        const text = String(positivePrompt ?? "");
        const exactTargetId = cleanTargetId(targetId);
        if (!text.trim()) {
            return Promise.resolve({
                accepted: false,
                message: "The composed prompt is empty.",
            });
        }
        if (text.length > MAX_PROMPT_HANDOFF_LENGTH) {
            return Promise.resolve({
                accepted: false,
                message: "The composed prompt is too large to send.",
            });
        }
        if (!exactTargetId) {
            return Promise.resolve({
                accepted: false,
                message: "Choose one exact Prompt Encoder target.",
            });
        }
        const selectedTarget = this.targetList().find((target) => target.id === exactTargetId);
        if (!selectedTarget) {
            return Promise.resolve({
                accepted: false,
                message: "Refresh Prompt Encoder targets and choose one exact target.",
            });
        }
        if (!selectedTarget.ready) {
            return Promise.resolve({
                accepted: false,
                message: selectedTarget.reason || "The selected Prompt Encoder is not writable.",
            });
        }
        if (this.transport === "unavailable") {
            return Promise.resolve({
                accepted: false,
                message: "This browser cannot reach Prompt Encoder.",
            });
        }
        if (!this.setTimer) {
            return Promise.resolve({
                accepted: false,
                message: "This browser cannot safely wait for Prompt Encoder.",
            });
        }

        const request = {
            type: PROMPT_HANDOFF_REPLACE,
            version: PROMPT_HANDOFF_VERSION,
            requestId: handoffId("prompt-send"),
            targetId: exactTargetId,
            positive_prompt: text,
        };
        return new Promise((resolve) => {
            const timer = this.setTimer(() => {
                this.finish(request.requestId, {
                    ...request,
                    accepted: false,
                    message: "The selected Prompt Encoder did not acknowledge the prompt.",
                });
            }, this.timeoutMs);
            this.pending.set(request.requestId, {
                resolve,
                timer,
                targetId: exactTargetId,
            });
            try {
                this.publish(request);
            } catch (error) {
                this.finish(request.requestId, {
                    ...request,
                    accepted: false,
                    message: error?.message || "Could not send the prompt.",
                });
            }
        });
    }

    acceptMessage(payload) {
        if (!payload || payload.version !== PROMPT_HANDOFF_VERSION) return;
        if (payload.type === PROMPT_HANDOFF_TARGET) {
            if (cleanTargetId(payload.requestId) !== this.discoveryRequestId) return;
            const candidates = Array.isArray(payload.targets) ? payload.targets : [payload];
            for (const candidate of candidates) {
                const target = normalizePromptTarget(candidate);
                if (target) this.targets.set(target.id, target);
            }
            return;
        }
        if (payload.type !== PROMPT_HANDOFF_ACK || !payload.requestId) return;
        const requestId = String(payload.requestId);
        const pending = this.pending.get(requestId);
        const targetId = cleanTargetId(payload.targetId ?? payload.target_id);
        if (!pending || !targetId || targetId !== pending.targetId) return;
        this.finish(requestId, {
            targetId,
            accepted: payload.accepted === true,
            message: String(payload.message || (payload.accepted ? "Prompt sent." : "Prompt was not accepted.")),
        });
    }

    finish(requestId, result) {
        const pending = this.pending.get(requestId);
        if (!pending) return;
        this.pending.delete(requestId);
        this.clearTimer?.(pending.timer);
        pending.resolve(result);
    }

    destroy() {
        this.discoveryRequestId = "";
        this.channel?.close?.();
        this.scope?.removeEventListener?.("storage", this.onStorage);
        for (const requestId of [...this.pending.keys()]) {
            this.finish(requestId, {
                accepted: false,
                message: "Prompt Studio closed.",
            });
        }
        this.targets.clear();
    }
}


class PromptHandoffReceiver {
    constructor({
        scope = globalThis,
        describeTargets = () => [],
        ownsTarget = null,
        applyPrompt = () => ({ accepted: false, message: "Prompt handoff is unavailable." }),
    } = {}) {
        this.scope = scope;
        this.describeTargets = describeTargets;
        this.ownsTarget = ownsTarget;
        this.applyPrompt = applyPrompt;
        this.channel = null;
        this.storageAvailable = false;
        this.receipts = new Map();
        this.onChannelMessage = (event) => this.acceptMessage(event?.data);
        this.onStorage = (event) => {
            if (event?.key !== PROMPT_HANDOFF_REQUEST_KEY || !event.newValue) return;
            try {
                this.acceptMessage(JSON.parse(event.newValue));
            } catch {
                // Ignore unrelated or malformed localStorage traffic.
            }
        };
    }

    start() {
        if (typeof this.scope?.BroadcastChannel === "function") {
            try {
                this.channel = new this.scope.BroadcastChannel(PROMPT_HANDOFF_CHANNEL);
                if (typeof this.channel.addEventListener === "function") {
                    this.channel.addEventListener("message", this.onChannelMessage);
                } else {
                    this.channel.onmessage = this.onChannelMessage;
                }
            } catch {
                this.channel = null;
            }
        }
        if (this.scope?.localStorage && typeof this.scope?.addEventListener === "function") {
            this.scope.addEventListener("storage", this.onStorage);
            this.storageAvailable = true;
        }
        return Boolean(this.channel || this.storageAvailable);
    }

    publish(payload) {
        return postTransportPayload({
            channel: this.channel,
            scope: this.scope,
            storageKey: PROMPT_HANDOFF_RESPONSE_KEY,
            payload,
        });
    }

    remember(requestId, response) {
        this.receipts.set(requestId, response);
        while (this.receipts.size > RECEIPT_LIMIT) {
            this.receipts.delete(this.receipts.keys().next().value);
        }
    }

    ownsExactTarget(targetId) {
        try {
            if (typeof this.ownsTarget === "function") {
                return this.ownsTarget(targetId) === true;
            }
            const described = this.describeTargets?.();
            return (Array.isArray(described) ? described : [])
                .map(normalizePromptTarget)
                .filter(Boolean)
                .some((target) => target.id === targetId);
        } catch {
            return false;
        }
    }

    acceptMessage(payload) {
        if (!payload || payload.version !== PROMPT_HANDOFF_VERSION || !payload.requestId) return false;
        const requestId = cleanTargetId(payload.requestId);
        if (payload.type === PROMPT_HANDOFF_DISCOVER) {
            const described = this.describeTargets?.();
            const targets = (Array.isArray(described) ? described : [])
                .map(normalizePromptTarget)
                .filter(Boolean);
            this.publish({
                type: PROMPT_HANDOFF_TARGET,
                version: PROMPT_HANDOFF_VERSION,
                requestId,
                targets,
            });
            return true;
        }
        if (payload.type !== PROMPT_HANDOFF_REPLACE) return false;

        const cached = this.receipts.get(requestId);
        if (cached) {
            this.publish(cached);
            return true;
        }
        const targetId = cleanTargetId(payload.targetId);
        // A browser can have several ComfyUI tabs listening on the shared
        // channel. Non-owning receivers stay silent so their "not found" ACK
        // cannot race the exact owner's successful ACK.
        if (targetId && !this.ownsExactTarget(targetId)) return false;
        let result;
        if (!targetId) {
            result = { accepted: false, message: "An exact Prompt Encoder target is required." };
        } else if (typeof payload.positive_prompt !== "string" || !payload.positive_prompt.trim()) {
            result = { accepted: false, message: "The incoming positive prompt is empty." };
        } else if (payload.positive_prompt.length > MAX_PROMPT_HANDOFF_LENGTH) {
            result = { accepted: false, message: "The incoming positive prompt is too large." };
        } else {
            try {
                result = this.applyPrompt({
                    targetId,
                    positivePrompt: payload.positive_prompt,
                    requestId,
                }) || {};
            } catch (error) {
                result = {
                    accepted: false,
                    message: error?.message || "Prompt Encoder could not apply the prompt.",
                };
            }
        }
        const response = {
            type: PROMPT_HANDOFF_ACK,
            version: PROMPT_HANDOFF_VERSION,
            requestId,
            targetId,
            accepted: result.accepted === true,
            message: String(result.message || (result.accepted ? "Prompt sent." : "Prompt was not accepted.")),
        };
        this.remember(requestId, response);
        this.publish(response);
        return true;
    }

    destroy() {
        this.channel?.close?.();
        this.scope?.removeEventListener?.("storage", this.onStorage);
        this.receipts.clear();
    }
}


export {
    MAX_PROMPT_HANDOFF_LENGTH,
    PROMPT_HANDOFF_ACK,
    PROMPT_HANDOFF_CHANNEL,
    PROMPT_HANDOFF_DISCOVER,
    PROMPT_HANDOFF_REPLACE,
    PROMPT_HANDOFF_REQUEST_KEY,
    PROMPT_HANDOFF_RESPONSE_KEY,
    PROMPT_HANDOFF_TARGET,
    PROMPT_HANDOFF_VERSION,
    PromptHandoffBridge,
    PromptHandoffReceiver,
    handoffId,
    normalizePromptTarget,
};
