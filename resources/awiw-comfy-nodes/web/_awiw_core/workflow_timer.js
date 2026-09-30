const ENGINE_SYMBOL = Symbol.for("Anythingwhatiwant.WorkflowTimerEngine.v2");
const EVENT_INSTALLS_SYMBOL = Symbol.for("Anythingwhatiwant.WorkflowTimerEvents.v2");

const PAINT_INTERVAL_MS = 33;
const HISTORY_LIMIT = 5;
const MAX_DURATION_MS = 359_999_999;


export function workflowTimerNow() {
    return globalThis.performance?.now?.() ?? Date.now();
}


function wallNow() {
    return Date.now();
}


function requestFrame(callback) {
    if (typeof globalThis.requestAnimationFrame === "function") {
        return globalThis.requestAnimationFrame(callback);
    }
    return globalThis.setTimeout(() => callback(workflowTimerNow()), 16);
}


function cancelFrame(handle) {
    if (typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(handle);
    } else {
        globalThis.clearTimeout(handle);
    }
}


export function clampDuration(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) return null;
    return Math.min(numeric, MAX_DURATION_MS);
}


export function clockText(durationMs) {
    const total = Math.max(0, Math.floor(clampDuration(durationMs) ?? 0));
    const minutes = Math.floor(total / 60_000);
    const seconds = Math.floor(total / 1_000) % 60;
    const milliseconds = total % 1_000;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}:${String(milliseconds).padStart(3, "0")}`;
}


export function parseClockString(value) {
    const text = String(value ?? "").trim();
    if (!text) return null;

    const persisted = /^(\d+):(\d{1,2}):(\d{1,3})$/.exec(text);
    if (persisted) {
        const minutes = Number(persisted[1]);
        const seconds = Number(persisted[2]);
        const milliseconds = Number(persisted[3]);
        if (seconds < 60 && milliseconds < 1_000) {
            return clampDuration(minutes * 60_000 + seconds * 1_000 + milliseconds);
        }
    }

    const clock = /^(?:(\d+):)?(\d{1,2})(?:\.(\d{1,3}))?$/.exec(text);
    if (clock) {
        const minutes = Number(clock[1] ?? 0);
        const seconds = Number(clock[2]);
        const milliseconds = Number((clock[3] ?? "0").padEnd(3, "0"));
        if (seconds < 60) {
            return clampDuration(minutes * 60_000 + seconds * 1_000 + milliseconds);
        }
    }

    const seconds = Number(text.replace(/\s*s\s*$/i, ""));
    return Number.isFinite(seconds) && seconds >= 0
        ? clampDuration(seconds * 1_000)
        : null;
}


function safeCall(callback, ...args) {
    try {
        callback(...args);
    } catch (error) {
        console.error("[Anythingwhatiwant] Workflow timer listener failed", error);
    }
}


function createEngine() {
    const subscribers = new Set();
    let running = false;
    let state = "ready";
    let promptId = null;
    let startedAt = 0;
    let startedWallAt = null;
    let finishedWallAt = null;
    let durationMs = 0;
    let frame = null;
    let lastPaintAt = 0;
    const history = [];
    let immutableHistory = Object.freeze([]);

    function snapshot() {
        const currentDurationMs = running
            ? Math.max(0, workflowTimerNow() - startedAt)
            : (clampDuration(durationMs) ?? 0);
        return Object.freeze({
            running,
            state,
            promptId,
            startedAt,
            startedWallAt,
            finishedWallAt,
            durationMs: currentDurationMs,
            history: immutableHistory,
        });
    }

    function notify(eventName) {
        const current = snapshot();
        for (const listener of [...subscribers]) {
            safeCall(listener, current, eventName);
        }
    }

    function schedule() {
        if (!running || frame !== null) return;
        frame = requestFrame((timestamp) => {
            frame = null;
            if (!running) return;
            const paintedAt = Number.isFinite(Number(timestamp))
                ? Number(timestamp)
                : workflowTimerNow();
            if (paintedAt - lastPaintAt >= PAINT_INTERVAL_MS) {
                lastPaintAt = paintedAt;
                durationMs = Math.max(0, paintedAt - startedAt);
                notify("tick");
            }
            schedule();
        });
    }

    function subscribe(listener, replay = true) {
        if (typeof listener !== "function") return () => {};
        subscribers.add(listener);
        if (replay) safeCall(listener, snapshot(), "attach");
        return () => subscribers.delete(listener);
    }

    function start(detail = {}) {
        if (frame !== null) cancelFrame(frame);
        startedAt = workflowTimerNow();
        running = true;
        state = "running";
        promptId = detail?.prompt_id ?? null;
        startedWallAt = wallNow();
        finishedWallAt = null;
        durationMs = 0;
        lastPaintAt = startedAt;
        frame = null;
        notify("start");
        schedule();
        return true;
    }

    function finish(outcome, detail = {}) {
        if (!running) return false;
        const incomingPromptId = detail?.prompt_id ?? null;
        if (promptId !== null && incomingPromptId !== promptId) return false;

        const activePromptId = promptId;
        durationMs = clampDuration(Math.max(0, workflowTimerNow() - startedAt)) ?? 0;
        running = false;
        state = outcome;
        promptId = null;
        finishedWallAt = wallNow();
        if (frame !== null) cancelFrame(frame);
        frame = null;

        history.unshift({
            outcome,
            durationMs,
            startedAt,
            startedWallAt,
            finishedWallAt,
            promptId: activePromptId,
        });
        if (history.length > HISTORY_LIMIT) history.length = HISTORY_LIMIT;
        immutableHistory = Object.freeze(
            history.map((entry) => Object.freeze({ ...entry })),
        );
        notify("finish");
        return true;
    }

    return Object.freeze({ snapshot, subscribe, start, finish });
}


export const WORKFLOW_TIMER_ENGINE = globalThis[ENGINE_SYMBOL]
    ?? (globalThis[ENGINE_SYMBOL] = createEngine());


function installedApiRegistry() {
    return globalThis[EVENT_INSTALLS_SYMBOL]
        ?? (globalThis[EVENT_INSTALLS_SYMBOL] = new WeakSet());
}


export function installWorkflowTimerEvents(api) {
    if (!api || typeof api.addEventListener !== "function") return false;
    const registry = installedApiRegistry();
    if (registry.has(api)) return false;
    registry.add(api);

    api.addEventListener("execution_start", ({ detail }) => {
        WORKFLOW_TIMER_ENGINE.start(detail);
    });
    api.addEventListener("execution_success", ({ detail }) => {
        WORKFLOW_TIMER_ENGINE.finish("success", detail);
    });
    api.addEventListener("execution_error", ({ detail }) => {
        WORKFLOW_TIMER_ENGINE.finish("error", detail);
    });
    api.addEventListener("execution_interrupted", ({ detail }) => {
        WORKFLOW_TIMER_ENGINE.finish("interrupted", detail);
    });
    return true;
}
