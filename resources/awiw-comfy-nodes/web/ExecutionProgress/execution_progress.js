import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { installExecutionMonitor } from './execution_monitor.js';


const EXTENSION_NAME = "Anythingwhatiwant.ExecutionProgress";
const ROOT_ID = "anythingwhatiwant-execution-progress";
const STYLE_ID = "anythingwhatiwant-execution-progress-style";
const SINGLETON_KEY = Symbol.for("anythingwhatiwant.execution-progress.controller");

const SETTING_IDS = Object.freeze({
    enabled: "Anythingwhatiwant.ExecutionProgress.Enabled",
    height: "Anythingwhatiwant.ExecutionProgress.Height",
});

const DEFAULT_SETTINGS = Object.freeze({ enabled: true, height: 3 });
const SUCCESS_HOLD_MS = 520;
const FAILURE_HOLD_MS = 1800;

const pendingSettings = { ...DEFAULT_SETTINGS };
let settingsRegistered = false;
let activeController = null;
let workspaceMonitor = null;


function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}


function normaliseHeight(value) {
    const numeric = Math.round(Number(value));
    return [2, 3, 4, 5].includes(numeric) ? numeric : DEFAULT_SETTINGS.height;
}


function promptIdFrom(detail) {
    if (!detail || typeof detail !== "object") return null;
    return detail.prompt_id ?? detail.promptId ?? null;
}


function progressFrom(detail) {
    const source = detail?.progress && typeof detail.progress === "object"
        ? detail.progress
        : detail;
    const value = Number(source?.value);
    const maximum = Number(source?.max ?? source?.maximum ?? source?.total);
    if (!Number.isFinite(value) || !Number.isFinite(maximum) || maximum <= 0) return null;
    return {
        value,
        maximum,
        percent: clamp((value / maximum) * 100, 0, 100),
    };
}


function queueRemainingFrom(detail) {
    const raw = detail?.exec_info?.queue_remaining
        ?? detail?.queue_remaining
        ?? detail?.status?.exec_info?.queue_remaining;
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric >= 0 ? Math.floor(numeric) : null;
}


function installStyles() {
    if (!document?.head || document.getElementById?.(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        #${ROOT_ID} {
            --awiw-execution-progress-color: #6ee7a8;
            position: fixed;
            z-index: 2147483000;
            top: 0;
            right: 0;
            left: 0;
            height: 3px;
            overflow: hidden;
            pointer-events: none;
            opacity: 0;
            background: color-mix(in srgb, var(--awiw-execution-progress-color) 12%, transparent);
            box-shadow: 0 0 0 transparent;
            transform: translateZ(0);
            transition: opacity .28s ease, box-shadow .2s ease;
        }

        #${ROOT_ID}[hidden] { display: none; }
        #${ROOT_ID}[data-visible="true"] {
            opacity: 1;
            box-shadow: 0 1px 8px color-mix(in srgb, var(--awiw-execution-progress-color) 34%, transparent);
        }
        #${ROOT_ID}[data-state="error"] { --awiw-execution-progress-color: #ff6f7d; }
        #${ROOT_ID}[data-state="interrupted"] { --awiw-execution-progress-color: #f1b85b; }

        #${ROOT_ID} .awiw-execution-progress__fill {
            display: block;
            width: 38%;
            height: 100%;
            border-radius: 0 999px 999px 0;
            background: linear-gradient(
                90deg,
                color-mix(in srgb, var(--awiw-execution-progress-color) 28%, transparent),
                var(--awiw-execution-progress-color) 64%,
                #d8ffe9 86%,
                var(--awiw-execution-progress-color)
            );
            filter: drop-shadow(0 0 4px var(--awiw-execution-progress-color));
            will-change: transform, width;
        }

        #${ROOT_ID}[data-mode="indeterminate"] .awiw-execution-progress__fill {
            animation: awiw-execution-progress-sweep 1.15s ease-in-out infinite;
        }
        #${ROOT_ID}[data-mode="determinate"] .awiw-execution-progress__fill {
            transform: translateX(0);
            transition: width .16s ease-out;
        }

        @keyframes awiw-execution-progress-sweep {
            from { transform: translateX(-120%); }
            to { transform: translateX(365%); }
        }

    `;
    document.head.appendChild(style);
}


export class ExecutionProgressController {
    constructor(settings = DEFAULT_SETTINGS) {
        this.settings = { ...DEFAULT_SETTINGS, ...settings };
        this.destroyed = false;
        this.state = "idle";
        this.mode = "indeterminate";
        this.visible = false;
        this.promptId = null;
        this.queueRemaining = null;
        this.terminalTimer = null;

        this.boundExecutionStart = ({ detail }) => this.start(detail);
        this.boundProgress = ({ detail }) => this.progress(detail);
        this.boundExecuting = ({ detail }) => this.executing(detail);
        this.boundExecutionSuccess = ({ detail }) => this.finish("success", detail);
        this.boundExecutionError = ({ detail }) => this.finish("error", detail);
        this.boundExecutionInterrupted = ({ detail }) => this.finish("interrupted", detail);
        this.boundStatus = ({ detail }) => this.status(detail);
        this.boundReconnecting = () => this.lost();

        this.build();
        this.installListeners();
        this.installObserver();
        this.applySettings(this.settings);
        this.ensureMounted();
    }

    build() {
        this.removeStaleRoots();
        this.root = document.createElement("div");
        this.root.id = ROOT_ID;
        this.root.dataset.state = "idle";
        this.root.dataset.mode = "indeterminate";
        this.root.dataset.visible = "false";
        this.root.setAttribute("role", "progressbar");
        this.root.setAttribute("aria-label", "ComfyUI execution progress");
        this.root.setAttribute("aria-valuemin", "0");
        this.root.setAttribute("aria-valuemax", "100");

        this.fill = document.createElement("span");
        this.fill.className = "awiw-execution-progress__fill";
        this.root.appendChild(this.fill);
    }

    removeStaleRoots() {
        for (const stale of Array.from(document.querySelectorAll?.(`#${ROOT_ID}`) || [])) {
            stale.remove?.();
        }
    }

    installListeners() {
        const bindings = [
            ["execution_start", this.boundExecutionStart],
            ["progress", this.boundProgress],
            ["executing", this.boundExecuting],
            ["execution_success", this.boundExecutionSuccess],
            ["execution_error", this.boundExecutionError],
            ["execution_interrupted", this.boundExecutionInterrupted],
            ["status", this.boundStatus],
            ["reconnecting", this.boundReconnecting],
        ];
        this.bindings = bindings;
        for (const [name, listener] of bindings) api.addEventListener?.(name, listener);
    }

    installObserver() {
        if (typeof MutationObserver !== "function" || !document.documentElement) return;
        this.observer = new MutationObserver(() => this.ensureMounted());
        this.observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    ensureMounted() {
        if (this.destroyed || !document.body) return false;
        if (this.root.parentNode !== document.body) document.body.appendChild(this.root);
        for (const stale of Array.from(document.querySelectorAll?.(`#${ROOT_ID}`) || [])) {
            if (stale !== this.root) stale.remove?.();
        }
        return true;
    }

    clearTerminalTimer() {
        if (this.terminalTimer === null) return;
        clearTimeout(this.terminalTimer);
        this.terminalTimer = null;
    }

    matchesActivePrompt(detail) {
        const incoming = promptIdFrom(detail);
        return !(this.promptId !== null && incoming !== null && incoming !== this.promptId);
    }

    start(detail = {}) {
        if (this.destroyed) return;
        this.clearTerminalTimer();
        this.promptId = promptIdFrom(detail);
        this.state = "running";
        this.mode = "indeterminate";
        this.visible = true;
        this.fill.style.width = "38%";
        this.render();
    }

    progress(detail = {}) {
        if (this.destroyed || !this.matchesActivePrompt(detail)) return;
        if (this.state !== "running") this.start(detail);
        const progress = progressFrom(detail);
        if (!progress) return;
        this.mode = "determinate";
        this.visible = true;
        this.fill.style.width = `${progress.percent}%`;
        this.root.setAttribute("aria-valuenow", String(Math.round(progress.percent)));
        this.root.setAttribute("aria-valuetext", `${progress.value} of ${progress.maximum}`);
        this.render();
    }

    executing(detail) {
        if (this.destroyed) return;
        const node = detail && typeof detail === "object" && "node" in detail
            ? detail.node
            : detail;
        if (node === null) {
            if (this.state === "running") this.finish("success", detail);
            return;
        }
        if (node !== undefined && this.state !== "running") this.start(detail);
    }

    finish(state, detail = {}) {
        if (this.destroyed || this.state !== "running" || !this.matchesActivePrompt(detail)) return;
        this.clearTerminalTimer();
        this.state = state;
        this.mode = "determinate";
        this.visible = true;
        this.fill.style.width = "100%";
        this.root.setAttribute("aria-valuenow", "100");
        this.root.setAttribute("aria-valuetext", state);
        this.render();

        const delay = state === "success" ? SUCCESS_HOLD_MS : FAILURE_HOLD_MS;
        this.terminalTimer = setTimeout(() => {
            this.terminalTimer = null;
            if (this.destroyed || this.state !== state) return;
            this.visible = false;
            this.render();
        }, delay);
    }

    /** ComfyUI went away: nobody will say any more how this run ended. */
    lost() {
        if (this.destroyed || this.state !== "running") return;
        this.state = "idle";
        this.promptId = null;
        this.visible = false;
        this.render();
    }

    status(detail = {}) {
        this.queueRemaining = queueRemainingFrom(detail);
        this.renderLabel();
    }

    renderLabel() {
        if (!this.root) return;
        const queue = this.queueRemaining === null ? "" : `; ${this.queueRemaining} queued`;
        this.root.setAttribute(
            "aria-label",
            `ComfyUI execution progress: ${this.state}${queue}`,
        );
    }

    render() {
        if (!this.root) return;
        this.root.dataset.state = this.state;
        this.root.dataset.mode = this.mode;
        this.root.dataset.visible = this.visible && this.settings.enabled ? "true" : "false";
        if (this.mode !== "determinate") {
            this.root.removeAttribute?.("aria-valuenow");
            this.root.removeAttribute?.("aria-valuetext");
        }
        this.renderLabel();
    }

    applySettings(changes = {}) {
        if (Object.hasOwn(changes, "enabled")) this.settings.enabled = Boolean(changes.enabled);
        if (Object.hasOwn(changes, "height")) this.settings.height = normaliseHeight(changes.height);
        if (this.root) {
            this.root.hidden = !this.settings.enabled;
            this.root.style.height = `${this.settings.height}px`;
            this.render();
        }
    }

    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        this.clearTerminalTimer();
        for (const [name, listener] of this.bindings || []) {
            api.removeEventListener?.(name, listener);
        }
        this.observer?.disconnect?.();
        this.root?.remove?.();
        if (activeController === this) activeController = null;
        if (globalThis[SINGLETON_KEY] === this) delete globalThis[SINGLETON_KEY];
    }
}


function readSetting(key) {
    const id = SETTING_IDS[key];
    const fallback = pendingSettings[key];
    try {
        const managed = app.extensionManager?.setting?.get?.(id);
        if (managed !== undefined && managed !== null) return managed;
        return app.ui?.settings?.getSettingValue?.(id, fallback) ?? fallback;
    } catch {
        return fallback;
    }
}


function updateSetting(key, value) {
    pendingSettings[key] = key === "height" ? normaliseHeight(value) : Boolean(value);
    activeController?.applySettings({ [key]: pendingSettings[key] });
}


function settingDefinition(key, definition) {
    return {
        id: SETTING_IDS[key],
        ...definition,
        onChange: (value) => updateSetting(key, value),
    };
}


export const SETTINGS = [
    settingDefinition("enabled", {
        name: "Enabled",
        category: ["Anythingwhatiwant", "Execution Progress", "Enabled"],
        tooltip: "Show a thin global progress bar while ComfyUI is executing.",
        type: "boolean",
        defaultValue: DEFAULT_SETTINGS.enabled,
    }),
    settingDefinition("height", {
        name: "Bar height",
        category: ["Anythingwhatiwant", "Execution Progress", "Bar height"],
        tooltip: "Choose the height of the fixed progress bar at the top of the window.",
        type: "combo",
        defaultValue: DEFAULT_SETTINGS.height,
        options: [
            { text: "Hairline · 2 px", value: 2 },
            { text: "Comfortable · 3 px", value: 3 },
            { text: "Visible · 4 px", value: 4 },
            { text: "Bold · 5 px", value: 5 },
        ],
    }),
];


function registerSettings() {
    if (app.extensionManager?.setting?.get) return;
    if (settingsRegistered || !app.ui?.settings?.addSetting) return;
    settingsRegistered = true;
    for (const definition of SETTINGS) app.ui.settings.addSetting(definition);
}


export function setupController() {
    registerSettings();
    installStyles();
    const existing = globalThis[SINGLETON_KEY];
    if (existing && !existing.destroyed) {
        activeController = existing;
        existing.applySettings?.({
            enabled: readSetting("enabled"),
            height: readSetting("height"),
        });
        existing.ensureMounted?.();
        return existing;
    }

    activeController = new ExecutionProgressController({
        enabled: readSetting("enabled"),
        height: readSetting("height"),
    });
    globalThis[SINGLETON_KEY] = activeController;
    return activeController;
}


app.registerExtension({
    name: EXTENSION_NAME,
    settings: SETTINGS,
    init() {
        registerSettings();
        installStyles();
        workspaceMonitor ??= installExecutionMonitor({ api });
    },
    setup() {
        setupController();
        workspaceMonitor ??= installExecutionMonitor({ api });
    },
});


export {
    DEFAULT_SETTINGS,
    EXTENSION_NAME,
    ROOT_ID,
    SETTING_IDS,
    SINGLETON_KEY,
    STYLE_ID,
    normaliseHeight,
    progressFrom,
    queueRemainingFrom,
};
