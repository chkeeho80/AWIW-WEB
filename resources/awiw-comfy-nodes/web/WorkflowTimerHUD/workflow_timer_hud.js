import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce, setElementText } from "../_awiw_core/dom.js";
import { createDOMPanelHeaderIcon } from "../_awiw_core/header_icons.js";
import {
    registerV3PanelThemeExtension,
    V3_PANEL_FALLBACK_PALETTES,
    V3_PANEL_IDENTITY_COLORS,
} from "../_awiw_core/v3_theme.js";
import {
    WORKFLOW_TIMER_ENGINE,
    clockText,
    installWorkflowTimerEvents,
} from "../_awiw_core/workflow_timer.js";


const EXTENSION_NAME = "Anythingwhatiwant.WorkflowTimerHUD";
const ROOT_ID = "anythingwhatiwant-workflow-timer-hud";
const POPOVER_ID = "anythingwhatiwant-workflow-timer-hud-popover";
const STYLE_ID = "anythingwhatiwant-workflow-timer-hud-style";
const SINGLETON_KEY = Symbol.for("anythingwhatiwant.workflow-timer-hud.controller");

const SETTING_IDS = {
    enabled: "Anythingwhatiwant.WorkflowTimerHUD.Enabled",
};

const DEFAULT_SETTINGS = Object.freeze({ enabled: true });
const pendingSettings = { ...DEFAULT_SETTINGS };
let settingsRegistered = false;
let activeController = null;


registerV3PanelThemeExtension(app);


const PRESENTATION = Object.freeze({
    ready: { label: "READY", detail: "Waiting for a workflow" },
    running: { label: "RUNNING", detail: "Workflow is running" },
    success: { label: "COMPLETE", detail: "Workflow completed" },
    error: { label: "ERROR", detail: "Workflow ended with an error" },
    interrupted: { label: "STOPPED", detail: "Workflow was interrupted" },
});


function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
}


function normaliseSize(value) {
    const size = String(value || "").trim().toLowerCase();
    return size === "compact" || size === "large" ? size : "comfortable";
}


function normaliseState(value) {
    const state = String(value || "").trim().toLowerCase();
    return PRESENTATION[state] ? state : "ready";
}


function finiteQueueCount(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) && numeric >= 0 ? Math.floor(numeric) : null;
}


function queueCountFromStatus(detail) {
    return finiteQueueCount(
        detail?.exec_info?.queue_remaining
        ?? detail?.queue_remaining
        ?? detail?.status?.exec_info?.queue_remaining,
    );
}


function localTimeText(timestamp) {
    const numeric = Number(timestamp);
    if (!Number.isFinite(numeric) || numeric <= 0) return "—";
    try {
        return new Intl.DateTimeFormat(undefined, {
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
        }).format(new Date(numeric));
    } catch {
        return "—";
    }
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        #${ROOT_ID}, #${POPOVER_ID} {
            --wth-fallback-surface: ${V3_PANEL_FALLBACK_PALETTES.light.surface};
            --wth-fallback-raised: ${V3_PANEL_FALLBACK_PALETTES.light.raised};
            --wth-fallback-recessed: ${V3_PANEL_FALLBACK_PALETTES.light.recessed};
            --wth-fallback-text: ${V3_PANEL_FALLBACK_PALETTES.light.text};
            --wth-fallback-muted: ${V3_PANEL_FALLBACK_PALETTES.light.muted};
            --wth-fallback-faint: ${V3_PANEL_FALLBACK_PALETTES.light.faint};
            --wth-fallback-border: ${V3_PANEL_FALLBACK_PALETTES.light.border};
            --wth-fallback-border-strong: ${V3_PANEL_FALLBACK_PALETTES.light.borderStrong};
            --wth-fallback-border-subtle: ${V3_PANEL_FALLBACK_PALETTES.light.borderSubtle};
            --wth-fallback-shadow: ${V3_PANEL_FALLBACK_PALETTES.light.shadow};
            --wth-fallback-card-shadow: ${V3_PANEL_FALLBACK_PALETTES.light.cardShadow};
            --wth-fallback-timer: ${V3_PANEL_IDENTITY_COLORS.light.timer};
            --wth-fallback-success: ${V3_PANEL_FALLBACK_PALETTES.light.success};
            --wth-fallback-warning: ${V3_PANEL_FALLBACK_PALETTES.light.warning};
            --wth-fallback-error: ${V3_PANEL_FALLBACK_PALETTES.light.error};
            --wth-theme-surface: var(
                --awiw-v3-surface,
                var(--component-node-background, var(--base-background, var(--comfy-menu-bg, var(--bg-color, var(--wth-fallback-surface)))))
            );
            --wth-theme-raised: var(
                --awiw-v3-surface-raised,
                var(--secondary-background, var(--comfy-menu-secondary-bg, var(--wth-fallback-raised)))
            );
            --wth-theme-recessed: var(--awiw-v3-surface-recessed, var(--wth-fallback-recessed));
            --wth-theme-text: var(
                --awiw-v3-text,
                var(--component-node-foreground, var(--text-primary, var(--base-foreground, var(--fg-color, var(--wth-fallback-text)))))
            );
            --wth-theme-muted: var(
                --awiw-v3-muted,
                var(--component-node-foreground-secondary, var(--text-secondary, var(--descrip-text, var(--wth-fallback-muted))))
            );
            --wth-theme-faint: var(--awiw-v3-faint, var(--wth-fallback-faint));
            --wth-theme-border-base: var(
                --awiw-v3-border-base,
                var(--component-node-border, var(--border-default, var(--border-color, var(--wth-fallback-border))))
            );
            --wth-theme-border-strong: var(--awiw-v3-border-strong, var(--wth-fallback-border-strong));
            --wth-theme-border-subtle: var(
                --awiw-v3-border-subtle,
                var(--border-subtle, var(--wth-fallback-border-subtle))
            );
            --wth-theme-shadow: var(--awiw-v3-shadow, var(--wth-fallback-shadow));
            --wth-theme-card-shadow: var(--awiw-v3-card-shadow, var(--wth-fallback-card-shadow));
            --wth-theme-timer: var(--awiw-v3-identity-timer, var(--wth-fallback-timer));
            --wth-theme-success: var(--awiw-v3-success, var(--success-text, var(--wth-fallback-success)));
            --wth-theme-warning: var(--awiw-v3-warning, var(--warning-text, var(--wth-fallback-warning)));
            --wth-theme-error: var(--awiw-v3-error, var(--error-text, var(--wth-fallback-error)));
        }

        .dark-theme #${ROOT_ID}, .dark-theme #${POPOVER_ID} {
            --wth-fallback-surface: ${V3_PANEL_FALLBACK_PALETTES.dark.surface};
            --wth-fallback-raised: ${V3_PANEL_FALLBACK_PALETTES.dark.raised};
            --wth-fallback-recessed: ${V3_PANEL_FALLBACK_PALETTES.dark.recessed};
            --wth-fallback-text: ${V3_PANEL_FALLBACK_PALETTES.dark.text};
            --wth-fallback-muted: ${V3_PANEL_FALLBACK_PALETTES.dark.muted};
            --wth-fallback-faint: ${V3_PANEL_FALLBACK_PALETTES.dark.faint};
            --wth-fallback-border: ${V3_PANEL_FALLBACK_PALETTES.dark.border};
            --wth-fallback-border-strong: ${V3_PANEL_FALLBACK_PALETTES.dark.borderStrong};
            --wth-fallback-border-subtle: ${V3_PANEL_FALLBACK_PALETTES.dark.borderSubtle};
            --wth-fallback-shadow: ${V3_PANEL_FALLBACK_PALETTES.dark.shadow};
            --wth-fallback-card-shadow: ${V3_PANEL_FALLBACK_PALETTES.dark.cardShadow};
            --wth-fallback-timer: ${V3_PANEL_IDENTITY_COLORS.dark.timer};
            --wth-fallback-success: ${V3_PANEL_FALLBACK_PALETTES.dark.success};
            --wth-fallback-warning: ${V3_PANEL_FALLBACK_PALETTES.dark.warning};
            --wth-fallback-error: ${V3_PANEL_FALLBACK_PALETTES.dark.error};
        }

        #${ROOT_ID}, #${POPOVER_ID}, #${ROOT_ID} *, #${POPOVER_ID} * {
            box-sizing: border-box;
        }

        #${ROOT_ID} {
            --wth-accent: var(--wth-theme-muted);
            --wth-edge-angle: 0deg;
            position: relative;
            isolation: isolate;
            display: inline-flex;
            flex: 0 0 auto;
            align-items: center;
            gap: 8px;
            min-width: 148px;
            height: 38px;
            padding: 3px 9px;
            overflow: hidden;
            color: var(--wth-theme-text);
            border: 1px solid color-mix(in srgb, var(--wth-accent) 25%, var(--wth-theme-border-base));
            border-radius: 9px;
            background:
                radial-gradient(circle at 10% 32%, color-mix(in srgb, var(--wth-accent) 10%, transparent), transparent 40%),
                linear-gradient(
                    180deg,
                    color-mix(in srgb, var(--wth-theme-raised) 76%, var(--wth-theme-surface)),
                    var(--wth-theme-surface)
                );
            box-shadow:
                inset 0 1px 0 color-mix(in srgb, var(--wth-theme-text) 6%, transparent),
                inset 0 -1px 0 color-mix(in srgb, var(--wth-theme-border-strong) 20%, transparent),
                var(--wth-theme-card-shadow);
            cursor: pointer;
            user-select: none;
            vertical-align: middle;
            transition: border-color .18s ease, box-shadow .18s ease, opacity .18s ease;
        }

        #${ROOT_ID}:hover {
            border-color: color-mix(in srgb, var(--wth-accent) 50%, var(--wth-theme-border-strong));
            box-shadow:
                inset 0 1px 0 color-mix(in srgb, var(--wth-theme-text) 7%, transparent),
                var(--wth-theme-card-shadow);
        }

        #${ROOT_ID}:focus-visible {
            outline: 2px solid color-mix(in srgb, var(--wth-accent) 72%, var(--wth-theme-text));
            outline-offset: 2px;
        }

        #${ROOT_ID}[hidden] { display: none; }
        #${ROOT_ID}[data-state="running"] { --wth-accent: var(--wth-theme-timer); }
        #${ROOT_ID}[data-state="success"] { --wth-accent: var(--wth-theme-success); }
        #${ROOT_ID}[data-state="error"] { --wth-accent: var(--wth-theme-error); }
        #${ROOT_ID}[data-state="interrupted"] { --wth-accent: var(--wth-theme-warning); }
        #${ROOT_ID}[data-state="ready"] { --wth-accent: var(--wth-theme-muted); }

        #${ROOT_ID} .awiw-wth__icon {
            position: relative;
            z-index: 1;
            display: grid;
            place-items: center;
            width: 19px;
            height: 19px;
            flex: 0 0 auto;
            color: var(--wth-accent);
            line-height: 1;
            filter: drop-shadow(0 0 7px color-mix(in srgb, var(--wth-accent) 38%, transparent));
        }

        #${ROOT_ID} .awiw-wth__icon.awiw-dom-panel-header__glyph {
            width: 19px;
            height: 19px;
            color: inherit;
            font-size: 19px;
        }

        #${ROOT_ID} .awiw-wth__time {
            position: relative;
            z-index: 1;
            min-width: 76px;
            padding-left: 8px;
            color: var(--wth-theme-text);
            border-left: 1px solid var(--wth-theme-border-subtle);
            font: 760 12.5px/1 ui-monospace, "Cascadia Mono", "SFMono-Regular", Consolas, monospace;
            font-variant-numeric: tabular-nums;
            letter-spacing: .02em;
            white-space: nowrap;
            text-shadow: 0 1px 9px color-mix(in srgb, var(--wth-theme-border-strong) 30%, transparent);
        }

        #${ROOT_ID} .awiw-wth__status {
            position: relative;
            z-index: 1;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            margin-left: auto;
            color: color-mix(in srgb, var(--wth-accent) 82%, var(--wth-theme-text));
            font: 760 8.5px/1 Inter, ui-sans-serif, system-ui, sans-serif;
            letter-spacing: .08em;
            white-space: nowrap;
        }

        #${ROOT_ID} .awiw-wth__dot {
            width: 5px;
            height: 5px;
            flex: 0 0 auto;
            border-radius: 50%;
            background: var(--wth-accent);
            box-shadow: 0 0 7px color-mix(in srgb, var(--wth-accent) 64%, transparent);
        }

        #${ROOT_ID}[data-state="running"] .awiw-wth__dot {
            animation: awiw-wth-pulse 1.25s ease-in-out infinite;
        }

        #${ROOT_ID} .awiw-wth__track {
            position: absolute;
            z-index: 2;
            inset: 0;
            overflow: visible;
            border-radius: inherit;
            opacity: 0;
            pointer-events: none;
            transition: opacity .2s ease;
        }

        #${ROOT_ID} .awiw-wth__sweep {
            position: absolute;
            inset: 0;
            display: block;
            padding: 1px;
            border-radius: inherit;
            background: conic-gradient(
                from var(--wth-edge-angle),
                transparent 0deg,
                transparent 238deg,
                color-mix(in srgb, var(--wth-accent) 18%, transparent) 270deg,
                color-mix(in srgb, var(--wth-accent) 95%, white) 314deg,
                transparent 350deg
            );
            filter: drop-shadow(0 0 3px color-mix(in srgb, var(--wth-accent) 54%, transparent));
            -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
            -webkit-mask-composite: xor;
            mask-composite: exclude;
        }

        #${ROOT_ID}[data-state="running"] .awiw-wth__track { opacity: .92; }
        #${ROOT_ID}[data-state="running"] .awiw-wth__sweep {
            animation: awiw-wth-edge 2.15s linear infinite;
        }

        #${ROOT_ID}[data-size="compact"] {
            min-width: 118px;
            height: 34px;
            gap: 5px;
            padding-inline: 7px;
            border-radius: 8px;
        }
        #${ROOT_ID}[data-size="compact"] .awiw-wth__icon { width: 15px; height: 15px; }
        #${ROOT_ID}[data-size="compact"] .awiw-wth__icon.awiw-dom-panel-header__glyph { width: 15px; height: 15px; font-size: 15px; }
        #${ROOT_ID}[data-size="compact"] .awiw-wth__time { min-width: 68px; padding-left: 6px; font-size: 10.5px; }
        #${ROOT_ID}[data-size="compact"] .awiw-wth__status-label { display: none; }

        #${ROOT_ID}[data-size="large"] {
            min-width: 166px;
            height: 42px;
            gap: 9px;
            padding-inline: 11px;
            border-radius: 10px;
        }
        #${ROOT_ID}[data-size="large"] .awiw-wth__icon { width: 22px; height: 22px; }
        #${ROOT_ID}[data-size="large"] .awiw-wth__icon.awiw-dom-panel-header__glyph { width: 22px; height: 22px; font-size: 22px; }
        #${ROOT_ID}[data-size="large"] .awiw-wth__time { min-width: 84px; padding-left: 9px; font-size: 14px; }
        #${ROOT_ID}[data-size="large"] .awiw-wth__status { font-size: 9px; }
        #${ROOT_ID}[data-size="large"] .awiw-wth__dot { width: 6px; height: 6px; }

        #${POPOVER_ID} {
            --wth-pop-accent: var(--wth-theme-timer);
            position: fixed;
            z-index: 100000;
            width: min(340px, calc(100vw - 20px));
            max-height: min(520px, calc(100vh - 20px));
            padding: 14px;
            overflow: auto;
            color: var(--wth-theme-text);
            border: 1px solid color-mix(in srgb, var(--wth-pop-accent) 24%, var(--wth-theme-border-base));
            border-radius: 12px;
            background:
                radial-gradient(circle at 100% 0, color-mix(in srgb, var(--wth-pop-accent) 10%, transparent), transparent 40%),
                linear-gradient(
                    155deg,
                    color-mix(in srgb, var(--wth-theme-raised) 72%, var(--wth-theme-surface)),
                    var(--wth-theme-surface)
                );
            box-shadow: var(--wth-theme-shadow);
            font-family: Inter, ui-sans-serif, system-ui, sans-serif;
            scrollbar-color: color-mix(in srgb, var(--wth-pop-accent) 42%, transparent) transparent;
            scrollbar-width: thin;
        }
        #${POPOVER_ID}[hidden] { display: none; }
        #${POPOVER_ID}:focus { outline: none; }
        #${POPOVER_ID}[data-state="ready"] { --wth-pop-accent: var(--wth-theme-muted); }
        #${POPOVER_ID}[data-state="running"] { --wth-pop-accent: var(--wth-theme-timer); }
        #${POPOVER_ID}[data-state="success"] { --wth-pop-accent: var(--wth-theme-success); }
        #${POPOVER_ID}[data-state="error"] { --wth-pop-accent: var(--wth-theme-error); }
        #${POPOVER_ID}[data-state="interrupted"] { --wth-pop-accent: var(--wth-theme-warning); }

        #${POPOVER_ID} .awiw-wth-pop__header,
        #${POPOVER_ID} .awiw-wth-pop__hero-head,
        #${POPOVER_ID} .awiw-wth-pop__row,
        #${POPOVER_ID} .awiw-wth-pop__history-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
        }

        #${POPOVER_ID} .awiw-wth-pop__header { margin-bottom: 10px; }
        #${POPOVER_ID} .awiw-wth-pop__title {
            display: flex;
            align-items: center;
            gap: 7px;
            color: var(--wth-theme-text);
            font-size: 13px;
            font-weight: 750;
        }
        #${POPOVER_ID} .awiw-wth-pop__mark { width: 19px; height: 19px; color: var(--wth-pop-accent); }
        #${POPOVER_ID} .awiw-wth-pop__mark.awiw-dom-panel-header__glyph { width: 19px; height: 19px; font-size: 19px; }
        #${POPOVER_ID} .awiw-wth-pop__badge {
            padding: 4px 7px;
            color: var(--wth-pop-accent);
            border: 1px solid color-mix(in srgb, var(--wth-pop-accent) 30%, transparent);
            border-radius: 999px;
            background: color-mix(in srgb, var(--wth-pop-accent) 10%, transparent);
            font-size: 8px;
            font-weight: 800;
            letter-spacing: .08em;
        }
        #${POPOVER_ID} .awiw-wth-pop__hero {
            padding: 12px;
            border: 1px solid var(--wth-theme-border-subtle);
            border-radius: 11px;
            background: var(--wth-theme-recessed);
        }
        #${POPOVER_ID} .awiw-wth-pop__eyebrow,
        #${POPOVER_ID} .awiw-wth-pop__section-title {
            color: var(--wth-theme-faint);
            font-size: 8px;
            font-weight: 800;
            letter-spacing: .09em;
            text-transform: uppercase;
        }
        #${POPOVER_ID} .awiw-wth-pop__clock {
            margin-top: 5px;
            color: var(--wth-theme-text);
            font: 750 25px/1.05 ui-monospace, "Cascadia Mono", Consolas, monospace;
            font-variant-numeric: tabular-nums;
        }
        #${POPOVER_ID} .awiw-wth-pop__detail {
            margin-top: 5px;
            color: var(--wth-theme-muted);
            font-size: 10px;
        }
        #${POPOVER_ID} .awiw-wth-pop__section {
            margin-top: 10px;
            padding: 10px 11px;
            border: 1px solid var(--wth-theme-border-subtle);
            border-radius: 10px;
            background: var(--wth-theme-recessed);
        }
        #${POPOVER_ID} .awiw-wth-pop__section-title { margin-bottom: 6px; }
        #${POPOVER_ID} .awiw-wth-pop__row,
        #${POPOVER_ID} .awiw-wth-pop__history-row {
            min-height: 22px;
            color: var(--wth-theme-muted);
            font-size: 10px;
        }
        #${POPOVER_ID} .awiw-wth-pop__value,
        #${POPOVER_ID} .awiw-wth-pop__history-time {
            color: var(--wth-theme-text);
            font-variant-numeric: tabular-nums;
            text-align: right;
        }
        #${POPOVER_ID} .awiw-wth-pop__history-state {
            min-width: 66px;
            color: var(--wth-pop-accent);
            font-size: 8px;
            font-weight: 800;
            letter-spacing: .06em;
        }
        #${POPOVER_ID} .awiw-wth-pop__empty {
            padding: 4px 0 1px;
            color: var(--wth-theme-faint);
            font-size: 10px;
        }

        @keyframes awiw-wth-pulse {
            0%, 100% { opacity: .42; transform: scale(.78); }
            50% { opacity: 1; transform: scale(1.16); }
        }
        @property --wth-edge-angle {
            syntax: "<angle>";
            inherits: false;
            initial-value: 0deg;
        }
        @keyframes awiw-wth-edge {
            to { --wth-edge-angle: 360deg; }
        }

        @media (prefers-reduced-motion: reduce) {
            #${ROOT_ID} .awiw-wth__dot,
            #${ROOT_ID} .awiw-wth__sweep { animation: none !important; }
            #${ROOT_ID}[data-state="running"] .awiw-wth__dot { opacity: 1; }
            #${ROOT_ID}[data-state="running"] .awiw-wth__track { opacity: .42; }
            #${ROOT_ID}[data-state="running"] .awiw-wth__sweep { --wth-edge-angle: 300deg; }
        }
    `);
}


export class WorkflowTimerHUDController {
    constructor(settings = DEFAULT_SETTINGS) {
        this.settings = { ...DEFAULT_SETTINGS, ...settings };
        this.destroyed = false;
        this.popoverOpen = false;
        this.previousFocus = null;
        this.queueRemaining = null;
        this.snapshot = WORKFLOW_TIMER_ENGINE.snapshot();
        this.boundDocumentPointer = (event) => this.onDocumentPointer(event);
        this.boundKeydown = (event) => this.onDocumentKeydown(event);
        this.boundReposition = () => this.positionPopover();
        this.boundStatus = ({ detail }) => this.onStatus(detail);

        this.build();
        this.installObserver();
        this.installListeners();
        this.ensureMounted();
        this.syncSize();
        this.applySettings(this.settings);
        this.detachTimer = WORKFLOW_TIMER_ENGINE.subscribe(
            (snapshot, eventName) => this.onTimerSnapshot(snapshot, eventName),
        );
    }

    build() {
        this.removeStaleElements();

        this.root = element("section", "awiw-wth");
        this.root.id = ROOT_ID;
        this.root.tabIndex = 0;
        this.root.dataset.state = "ready";
        this.root.dataset.size = "comfortable";
        this.root.setAttribute("role", "button");
        this.root.setAttribute("aria-haspopup", "dialog");
        this.root.setAttribute("aria-expanded", "false");

        const icon = createDOMPanelHeaderIcon("timer");
        icon.className += " awiw-wth__icon";
        icon.setAttribute("aria-hidden", "true");
        this.time = element("span", "awiw-wth__time", "00:00:000");
        this.status = element("span", "awiw-wth__status");
        this.dot = element("span", "awiw-wth__dot");
        this.dot.setAttribute("aria-hidden", "true");
        this.statusLabel = element("span", "awiw-wth__status-label", "READY");
        this.status.append(this.dot, this.statusLabel);
        const track = element("span", "awiw-wth__track");
        track.setAttribute("aria-hidden", "true");
        track.append(element("span", "awiw-wth__sweep"));
        this.root.append(icon, this.time, this.status, track);

        this.popover = element("aside", "awiw-wth-pop");
        this.popover.id = POPOVER_ID;
        this.popover.hidden = true;
        this.popover.tabIndex = -1;
        this.popover.setAttribute("role", "dialog");
        this.popover.setAttribute("aria-label", "Workflow Timer HUD details");

        this.root.addEventListener("click", () => this.togglePopover());
        this.root.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                this.togglePopover();
            }
        });
    }

    removeStaleElements() {
        for (const id of [ROOT_ID, POPOVER_ID]) {
            for (const stale of Array.from(document.querySelectorAll?.(`#${id}`) || [])) {
                stale.remove?.();
            }
        }
    }

    installObserver() {
        if (typeof MutationObserver !== "function" || !document.body) return;
        this.observer = new MutationObserver((records = []) => {
            if (this.destroyed) return;
            const mutations = Array.from(records || []);
            const internalOnly = mutations.length > 0 && mutations.every((record) => {
                const target = record?.target;
                if (!target) return false;
                return this.root.contains?.(target) || this.popover.contains?.(target);
            });
            if (internalOnly) return;
            this.ensureMounted();
            this.syncSize();
        });
        this.observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["data-size"],
        });
    }

    installListeners() {
        document.addEventListener?.("pointerdown", this.boundDocumentPointer, true);
        document.addEventListener?.("keydown", this.boundKeydown);
        globalThis.addEventListener?.("resize", this.boundReposition);
        globalThis.addEventListener?.("scroll", this.boundReposition, true);
        api.addEventListener?.("status", this.boundStatus);
    }

    findMount() {
        const settingsElement = app.menu?.settingsGroup?.element;
        if (settingsElement?.parentNode) {
            const parent = settingsElement.parentNode;
            const anchor = settingsElement;
            return { parent, anchor, placement: "before" };
        }

        const queueButton = document.querySelector?.("#queue-button");
        if (queueButton?.parentNode) {
            const parent = queueButton.parentNode;
            const anchor = queueButton;
            return { parent, anchor, placement: "after" };
        }
        return null;
    }

    isMountedAt(mount) {
        if (!mount || this.root.parentNode !== mount.parent) return false;
        return mount.placement === "before"
            ? this.root.nextSibling === mount.anchor
            : mount.anchor.nextSibling === this.root;
    }

    ensureMounted() {
        if (this.destroyed) return false;
        const mount = this.findMount();
        if (!mount) return false;

        let moved = false;
        if (!this.isMountedAt(mount)) {
            const before = mount.placement === "before" ? mount.anchor : mount.anchor.nextSibling;
            if (before !== this.root) {
                mount.parent.insertBefore(this.root, before || null);
                moved = true;
            }
        }
        if (document.body && this.popover.parentNode !== document.body) {
            document.body.appendChild(this.popover);
        }

        for (const stale of Array.from(document.querySelectorAll?.(`#${ROOT_ID}`) || [])) {
            if (stale !== this.root) stale.remove?.();
        }
        for (const stale of Array.from(document.querySelectorAll?.(`#${POPOVER_ID}`) || [])) {
            if (stale !== this.popover) stale.remove?.();
        }
        if (moved && this.popoverOpen) this.positionPopover();
        return true;
    }

    syncSize() {
        if (this.root) this.root.dataset.size = "comfortable";
    }

    applySettings(next = {}) {
        this.settings = {
            ...this.settings,
            ...next,
            enabled: next.enabled === undefined ? this.settings.enabled : Boolean(next.enabled),
        };
        this.root.hidden = !this.settings.enabled;
        if (!this.settings.enabled && this.popoverOpen) this.togglePopover(false, false);
    }

    onTimerSnapshot(snapshot, eventName = "snapshot") {
        if (this.destroyed || !snapshot) return;
        this.snapshot = snapshot;
        this.render(eventName);
    }

    onStatus(detail) {
        this.queueRemaining = queueCountFromStatus(detail);
        if (this.popoverOpen) {
            if (this.queueValue) {
                this.queueValue.textContent = this.queueRemaining === null
                    ? "—"
                    : String(this.queueRemaining);
            } else {
                this.renderPopover();
                this.positionPopover();
            }
        }
    }

    render(eventName = "snapshot") {
        const state = normaliseState(this.snapshot?.state);
        const presentation = PRESENTATION[state];
        const durationMs = this.snapshot?.durationMs ?? 0;
        const formatted = clockText(durationMs);
        if (this.root.dataset.state !== state) this.root.dataset.state = state;
        setElementText(this.time, formatted);
        setElementText(this.statusLabel, presentation.label);
        this.root.setAttribute(
            "aria-label",
            `Workflow Timer HUD: ${presentation.label.toLowerCase()}, ${formatted}`,
        );

        if (!this.popoverOpen) return;
        if (eventName === "tick" && this.popoverClock) {
            setElementText(this.popoverClock, formatted);
            return;
        }
        this.renderPopover();
        this.positionPopover();
    }

    row(label, value) {
        const row = element("div", "awiw-wth-pop__row");
        row.append(
            element("span", "awiw-wth-pop__label", label),
            element("span", "awiw-wth-pop__value", value),
        );
        return row;
    }

    section(title) {
        const section = element("section", "awiw-wth-pop__section");
        section.append(element("div", "awiw-wth-pop__section-title", title));
        return section;
    }

    renderPopover() {
        const state = normaliseState(this.snapshot?.state);
        const presentation = PRESENTATION[state];
        const history = Array.isArray(this.snapshot?.history) ? this.snapshot.history.slice(0, 5) : [];
        const latest = history[0] || null;
        const running = Boolean(this.snapshot?.running);
        this.popover.dataset.state = state;

        const header = element("div", "awiw-wth-pop__header");
        const title = element("div", "awiw-wth-pop__title");
        const mark = createDOMPanelHeaderIcon("timer");
        mark.className += " awiw-wth-pop__mark";
        mark.setAttribute("aria-hidden", "true");
        title.append(
            mark,
            document.createTextNode("Workflow Timer HUD"),
        );
        header.append(title, element("div", "awiw-wth-pop__badge", presentation.label));

        const hero = element("section", "awiw-wth-pop__hero");
        const heroHead = element("div", "awiw-wth-pop__hero-head");
        heroHead.append(
            element(
                "span",
                "awiw-wth-pop__eyebrow",
                running ? "Current run" : (latest ? "Last run" : "Timer"),
            ),
            element(
                "span",
                "awiw-wth-pop__eyebrow",
                this.queueRemaining === null ? "QUEUE —" : `QUEUE ${this.queueRemaining}`,
            ),
        );
        this.popoverClock = element(
            "div",
            "awiw-wth-pop__clock",
            clockText(this.snapshot?.durationMs ?? 0),
        );
        hero.append(
            heroHead,
            this.popoverClock,
            element("div", "awiw-wth-pop__detail", presentation.detail),
        );

        const timing = this.section("Timing");
        timing.append(
            this.row("Started", localTimeText(this.snapshot?.startedWallAt ?? latest?.startedWallAt)),
            this.row(
                "Finished",
                localTimeText(
                    running
                        ? null
                        : (this.snapshot?.finishedWallAt ?? latest?.finishedWallAt),
                ),
            ),
        );
        const queueRow = this.row(
            "Queue remaining",
            this.queueRemaining === null ? "—" : String(this.queueRemaining),
        );
        this.queueValue = queueRow.children?.[1] || null;
        timing.append(queueRow);

        const recent = this.section("Recent runs · this session");
        if (!history.length) {
            recent.append(element("div", "awiw-wth-pop__empty", "Completed runs will appear here."));
        } else {
            history.forEach((entry, index) => {
                const entryState = normaliseState(entry.outcome);
                const row = element("div", "awiw-wth-pop__history-row");
                row.append(
                    element(
                        "span",
                        "awiw-wth-pop__history-state",
                        `${index + 1} · ${PRESENTATION[entryState].label}`,
                    ),
                    element(
                        "span",
                        "awiw-wth-pop__history-time",
                        `${clockText(entry.durationMs)} · ${localTimeText(entry.finishedWallAt)}`,
                    ),
                );
                recent.append(row);
            });
        }

        this.popover.replaceChildren(header, hero, timing, recent);
    }

    togglePopover(force, restoreFocus = true) {
        if (this.destroyed) return;
        const open = force === undefined ? !this.popoverOpen : Boolean(force);
        if (open === this.popoverOpen) return;

        this.popoverOpen = open;
        this.popover.hidden = !open;
        this.root.setAttribute("aria-expanded", String(open));
        if (open) {
            this.previousFocus = document.activeElement || this.root;
            this.renderPopover();
            this.positionPopover();
            this.popover.focus?.({ preventScroll: true });
        } else {
            if (restoreFocus) {
                const target = this.previousFocus?.focus ? this.previousFocus : this.root;
                target.focus?.({ preventScroll: true });
            }
            this.previousFocus = null;
        }
    }

    positionPopover() {
        if (!this.popoverOpen || this.popover.hidden || !this.root.getBoundingClientRect) return;
        const rect = this.root.getBoundingClientRect();
        const viewportWidth = globalThis.innerWidth || document.documentElement?.clientWidth || 1000;
        const viewportHeight = globalThis.innerHeight || document.documentElement?.clientHeight || 800;
        const popoverWidth = Math.min(340, viewportWidth - 20);
        const estimatedHeight = this.popover.offsetHeight || 330;
        const left = clamp(rect.left, 10, Math.max(10, viewportWidth - popoverWidth - 10));
        this.popover.style.left = `${left}px`;
        this.popover.style.right = "auto";
        if (rect.bottom + 8 + estimatedHeight <= viewportHeight || rect.top < estimatedHeight + 18) {
            this.popover.style.top = `${Math.min(viewportHeight - 10, rect.bottom + 8)}px`;
            this.popover.style.bottom = "auto";
        } else {
            this.popover.style.top = "auto";
            this.popover.style.bottom = `${Math.max(10, viewportHeight - rect.top + 8)}px`;
        }
    }

    onDocumentPointer(event) {
        if (!this.popoverOpen) return;
        if (this.root.contains?.(event.target) || this.popover.contains?.(event.target)) return;
        this.togglePopover(false, false);
    }

    onDocumentKeydown(event) {
        if (event.key === "Escape" && this.popoverOpen) {
            event.preventDefault?.();
            this.togglePopover(false, true);
        }
    }

    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        this.detachTimer?.();
        this.observer?.disconnect();
        document.removeEventListener?.("pointerdown", this.boundDocumentPointer, true);
        document.removeEventListener?.("keydown", this.boundKeydown);
        globalThis.removeEventListener?.("resize", this.boundReposition);
        globalThis.removeEventListener?.("scroll", this.boundReposition, true);
        api.removeEventListener?.("status", this.boundStatus);
        this.root?.remove?.();
        this.popover?.remove?.();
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
    pendingSettings[key] = Boolean(value);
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
        category: ["Anythingwhatiwant", "Workflow Timer HUD", "Enabled"],
        tooltip: "Keep the shared workflow timer visible in the ComfyUI menu bar.",
        type: "boolean",
        defaultValue: DEFAULT_SETTINGS.enabled,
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
    installWorkflowTimerEvents(api);

    const existing = globalThis[SINGLETON_KEY];
    if (existing && !existing.destroyed) {
        existing.ensureMounted?.();
        existing.syncSize?.();
        activeController = existing;
        return existing;
    }

    activeController = new WorkflowTimerHUDController({ enabled: readSetting("enabled") });
    globalThis[SINGLETON_KEY] = activeController;
    return activeController;
}


app.registerExtension({
    name: EXTENSION_NAME,
    settings: SETTINGS,
    init() {
        registerSettings();
        installStyles();
    },
    setup() {
        setupController();
    },
});


export {
    POPOVER_ID,
    ROOT_ID,
    SINGLETON_KEY,
    STYLE_ID,
    localTimeText,
    normaliseSize,
    queueCountFromStatus,
};
