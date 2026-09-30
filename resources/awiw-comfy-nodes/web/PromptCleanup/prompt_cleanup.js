import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import {
    element,
    installStyleOnce,
    setElementText,
} from "../_awiw_core/dom.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
    V3_PANEL_CONFIGURE_PRESENTATIONS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";


const NODE_ID = "Anythingwhatiwant_PromptCleanup";
const EXTENSION_NAME = "Anythingwhatiwant.PromptCleanup";
const STYLE_ID = "anythingwhatiwant-prompt-cleanup-style";
const NODE_STATES = new WeakMap();
const SETTING_NAMES = new Set([
    "replacement_rules",
    "match_case",
    "whole_words",
    "sort_longest",
    "newline_mode",
    "normalize_spaces",
    "clean_commas",
    "remove_invisible",
    "unicode_form",
    "trim_edges",
]);
const MAX_RULES = 256;
const MAX_SEARCH_LENGTH = 1024;


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function firstOutputValue(output, name, fallback = null) {
    const candidate = output?.[name];
    if (Array.isArray(candidate) && candidate.length) return candidate[0];
    return candidate === undefined || candidate === null ? fallback : candidate;
}


function integerValue(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : 0;
}


function booleanValue(value) {
    if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (["false", "0", "off", "no", ""].includes(normalized)) return false;
        if (["true", "1", "on", "yes"].includes(normalized)) return true;
    }
    return Boolean(value);
}


function normalizedRuleText(search, unicodeForm) {
    let normalized = search;
    if (unicodeForm !== "off" && typeof normalized.normalize === "function") {
        try { normalized = normalized.normalize(unicodeForm); } catch { /* backend validates */ }
    }
    return normalized;
}


function countReplacementRules(source, matchCase = false, unicodeForm = "NFC") {
    let valid = 0;
    let invalid = 0;
    const seen = new Set();
    for (const rawLine of String(source ?? "").split(/(?:\r\n|[\n\r\u2028\u2029])/u)) {
        const line = rawLine.trim();
        if (!line) continue;
        const arrow = line.indexOf("=>");
        const doubleColon = line.indexOf("::");
        const separator = arrow >= 0 && (doubleColon < 0 || arrow < doubleColon)
            ? arrow
            : doubleColon;
        const search = separator < 0 ? "" : line.slice(0, separator).trim();
        if (!search) {
            invalid += 1;
            continue;
        }
        const normalized = normalizedRuleText(search, unicodeForm);
        const key = matchCase ? normalized : normalized.toLowerCase();
        if (
            [...normalized].length > MAX_SEARCH_LENGTH
            || valid >= MAX_RULES
            || seen.has(key)
        ) {
            invalid += 1;
            continue;
        }
        seen.add(key);
        valid += 1;
    }
    return { valid, invalid };
}


function newlineLabel(value) {
    return ({
        comma: "Turn into commas",
        space: "Turn into spaces",
        keep: "Keep line breaks",
    })[String(value)] ?? String(value ?? "");
}


function unicodeLabel(value) {
    return ({
        NFC: "NFC · canonical",
        NFKC: "NFKC · compatible",
        off: "Off",
    })[String(value)] ?? String(value ?? "");
}


function parseExecution(output) {
    const before = Number(firstOutputValue(output, "prompt_cleanup_before", NaN));
    const after = Number(firstOutputValue(output, "prompt_cleanup_after", NaN));
    if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
    return {
        before: integerValue(before),
        after: integerValue(after),
        replacements: integerValue(firstOutputValue(output, "prompt_cleanup_replacements", 0)),
        invisibleRemoved: integerValue(firstOutputValue(
            output,
            "prompt_cleanup_invisible_removed",
            0,
        )),
        rules: integerValue(firstOutputValue(output, "prompt_cleanup_rules", 0)),
        changed: booleanValue(firstOutputValue(output, "prompt_cleanup_changed", false)),
    };
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        connectionInstalled: false,
        executionInstalled: false,
        lastExecution: null,
        panel: null,
        widgetInstalled: false,
        unregisterFlexible: null,
    };
    NODE_STATES.set(node, state);
    return state;
}


function ruleCount(values) {
    return countReplacementRules(
        values.replacement_rules,
        booleanValue(values.match_case),
        String(values.unicode_form ?? "NFC"),
    );
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-prompt-cleanup-v3 .awiw-v3-panel__configure[open] {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-prompt-cleanup-v3 .awiw-v3-panel__configure[open] > summary { flex:0 0 auto; }
        .awiw-prompt-cleanup-v3 .awiw-v3-panel__configure[open] > .awiw-v3-panel__configure-body {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-prompt-cleanup-v3 .awiw-pc-v3-rules-section {
            display:flex; flex:1 1 auto; flex-direction:column;
            min-height:calc(
                var(--awiw-v3-control-height-configure)
                + var(--awiw-v3-control-height-configure)
                + var(--awiw-v3-control-height-configure)
                + var(--awiw-v3-control-height-configure)
            );
        }
        .awiw-prompt-cleanup-v3 .awiw-pc-v3-rules-section > .awiw-v3-panel__fields,
        .awiw-prompt-cleanup-v3 .awiw-pc-v3-rule-field {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-prompt-cleanup-v3 .awiw-pc-v3-rules-section textarea {
            flex:1 1 auto;
            min-height:calc(
                var(--awiw-v3-control-height-configure)
                + var(--awiw-v3-control-height-configure)
            );
            resize:none; overflow:auto;
            font-family:"SFMono-Regular",Consolas,"Liberation Mono",monospace;
            font-size:var(--awiw-v3-font-control); line-height:1.42;
            user-select:text;
        }
        .awiw-prompt-cleanup-v3 .awiw-pc-v3-rule-meta {
            display:flex; flex:0 0 auto; align-items:flex-start; justify-content:space-between;
            gap:var(--awiw-v3-field-gap); padding-top:calc(var(--awiw-v3-field-gap) / 2);
            color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-meta); line-height:1.4;
        }
        .awiw-prompt-cleanup-v3 .awiw-pc-v3-rule-help { min-width:0; }
        .awiw-prompt-cleanup-v3 .awiw-pc-v3-rule-count {
            flex:0 0 auto; color:var(--awiw-v3-accent); font-variant-numeric:tabular-nums; white-space:nowrap;
        }
        .awiw-prompt-cleanup-v3 .awiw-pc-v3-rule-count[data-tone="error"] { color:var(--awiw-v3-warning); }
    `);
}


function installHooks(node, state) {
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            const execution = parseExecution(output ?? {});
            if (execution) state.lastExecution = execution;
            state.panel?.sync();
            return result;
        };
        node.onExecuted = state.executionWrapper;
        state.executionInstalled = true;
    }
    if (!state.connectionInstalled) {
        const previous = node.onConnectionsChange;
        state.connectionWrapper = function (...args) {
            const result = previous?.apply(this, args);
            state.lastExecution = null;
            state.panel?.sync();
            return result;
        };
        node.onConnectionsChange = state.connectionWrapper;
        state.connectionInstalled = true;
    }
    if (!state.widgetInstalled) {
        const previous = node.onWidgetChanged;
        state.widgetWrapper = function (name, value, previousValue, ...args) {
            const result = previous?.call(this, name, value, previousValue, ...args);
            if (SETTING_NAMES.has(String(name)) && !Object.is(value, previousValue)) {
                state.lastExecution = null;
            }
            return result;
        };
        node.onWidgetChanged = state.widgetWrapper;
        state.widgetInstalled = true;
    }
}


function updateFlexibleConfigure(panel, state) {
    state.unregisterFlexible?.();
    state.unregisterFlexible = panel.details.open
        ? panel.registerFlexibleRegion(panel.details)
        : null;
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateFor(node);
    installHooks(node, state);
    if (state.panel && !state.panel.disposed) {
        return refreshV3PanelLifecycle(state.panel);
    }
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Prompt Cleanup",
        subtitle: "Clean, replace, and hand off.",
        configurePresentation: V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED,
        status: (values) => {
            if (state.lastExecution) return state.lastExecution.changed ? "REFINED" : "CLEAN";
            return ruleCount(values).invalid ? "CHECK" : "READY";
        },
        identity: "cleanup",
        overview: (values) => {
            const rules = ruleCount(values);
            const result = state.lastExecution;
            if (result) {
                return {
                    eyebrow: "LAST RUN",
                    badge: result.changed ? "CHANGED" : "UNCHANGED",
                    title: result.changed ? "Prompt refined and ready" : "Prompt already clean",
                    meta: [
                        `${result.before} → ${result.after} characters`,
                        `${result.replacements} ${result.replacements === 1 ? "replacement" : "replacements"} · ${result.rules} ${result.rules === 1 ? "rule" : "rules"}`,
                        `${result.invisibleRemoved} hidden removed`,
                    ],
                };
            }
            return {
                eyebrow: rules.invalid ? "RULE VALIDATION" : "RULES",
                badge: rules.invalid
                    ? `${rules.invalid} INVALID`
                    : (rules.valid ? `${rules.valid} ACTIVE` : "NO RULES"),
                title: rules.invalid ? "Review replacement rules" : "Ready for the next prompt",
                meta: [
                    "length —",
                    "0 replacements",
                    "0 hidden removed",
                ],
            };
        },
        configureLabel: (values) => {
            const rules = ruleCount(values);
            const invalid = rules.invalid ? ` · ${rules.invalid} invalid` : "";
            const summary = rules.valid
                ? `${rules.valid} ${rules.valid === 1 ? "rule" : "rules"}`
                : "no replacements";
            return `Configure · ${summary}${invalid}`;
        },
        sections: [
            {
                title: "Replacement rules",
                note: "Use => or ::; leave the right side blank to remove matching text",
                className: "awiw-pc-v3-rules-section",
                columns: 1,
                noteLayout: "stacked",
                fields: [{
                    name: "replacement_rules",
                    label: "Replacement rules",
                    className: "awiw-pc-v3-rule-field",
                    commitOnInput: true,
                    kind: "textarea",
                    multiline: true,
                }],
            },
            {
                title: "Cleanup options",
                note: "Applied after replacement rules",
                className: "awiw-pc-v3-options-section",
                columns: 6,
                noteLayout: "stacked",
                fields: [
                    {
                        name: "newline_mode",
                        label: "Line breaks",
                        className: "awiw-pc-v3-mode-field",
                        kind: "select",
                        optionLabel: newlineLabel,
                        wide: false,
                        span: 3,
                    },
                    {
                        name: "unicode_form",
                        label: "Unicode",
                        className: "awiw-pc-v3-mode-field",
                        kind: "select",
                        optionLabel: unicodeLabel,
                        wide: false,
                        span: 3,
                    },
                    { name: "match_case", label: "Match case", toggleLabel: "Match case", kind: "compact-toggle", hideLabel: true, wide: false, span: 2, className: "awiw-pc-v3-toggle-field" },
                    { name: "whole_words", label: "Whole tokens", toggleLabel: "Whole tokens", kind: "compact-toggle", hideLabel: true, wide: false, span: 2, className: "awiw-pc-v3-toggle-field" },
                    { name: "sort_longest", label: "Longest first", toggleLabel: "Longest first", kind: "compact-toggle", hideLabel: true, wide: false, span: 2, className: "awiw-pc-v3-toggle-field" },
                    { name: "normalize_spaces", label: "Normalize spaces", toggleLabel: "Normalize spaces", kind: "compact-toggle", hideLabel: true, wide: false, span: 2, className: "awiw-pc-v3-toggle-field" },
                    { name: "clean_commas", label: "Clean commas", toggleLabel: "Clean commas", kind: "compact-toggle", hideLabel: true, wide: false, span: 2, className: "awiw-pc-v3-toggle-field" },
                    { name: "remove_invisible", label: "Remove hidden", toggleLabel: "Remove hidden", kind: "compact-toggle", hideLabel: true, wide: false, span: 2, className: "awiw-pc-v3-toggle-field" },
                    { name: "trim_edges", label: "Trim edges", toggleLabel: "Trim edges", kind: "compact-toggle", hideLabel: true, wide: false, span: 2, className: "awiw-pc-v3-toggle-field" },
                ],
            },
        ],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    panel.root.classList.add("awiw-prompt-cleanup-v3");
    const rulesEntry = panel.controls.get("replacement_rules");
    const rulesControl = rulesEntry?.control;
    if (rulesControl) {
        rulesControl.placeholder = "minor => adult";
        rulesControl.spellcheck = false;
        rulesControl.setAttribute?.("aria-label", "Replacement rules");
        for (const eventName of ["wheel", "pointerdown", "mousedown", "dblclick", "keydown"]) {
            rulesControl.addEventListener(eventName, (event) => event.stopPropagation());
        }
        const ruleMeta = element("div", "awiw-pc-v3-rule-meta");
        const ruleHelp = element(
            "span",
            "awiw-pc-v3-rule-help",
            "old => new · blank right side removes · :: also accepted",
        );
        const ruleCountLabel = element("span", "awiw-pc-v3-rule-count", "0 valid");
        ruleMeta.append(ruleHelp, ruleCountLabel);
        rulesEntry.wrapper.append(ruleMeta);
        panel.addSyncHook((values) => {
            const rules = ruleCount(values);
            const valid = `${rules.valid} valid`;
            const invalid = rules.invalid ? ` · ${rules.invalid} invalid` : "";
            setElementText(ruleCountLabel, `${valid}${invalid}`);
            ruleCountLabel.dataset.tone = rules.invalid ? "error" : "default";
        });
    }
    state.panel = panel;
    const handleToggle = () => updateFlexibleConfigure(panel, state);
    panel.details.addEventListener("toggle", handleToggle);
    panel.addDisposeHook(() => {
        state.unregisterFlexible?.();
        state.unregisterFlexible = null;
        panel.details.removeEventListener?.("toggle", handleToggle);
        if (state.panel === panel) state.panel = null;
    });
    updateFlexibleConfigure(panel, state);
    panel.sync();
    return panel;
}


function acceptApiExecution(event) {
    const id = event?.detail?.node;
    for (const node of app.graph?._nodes ?? []) {
        if (!isCanonicalNode(node) || String(node.id) !== String(id)) continue;
        const state = stateFor(node);
        const execution = parseExecution(event?.detail?.output ?? {});
        if (execution) state.lastExecution = execution;
        state.panel?.sync();
    }
}


api.addEventListener?.("executed", acceptApiExecution);


app.registerExtension({
    name: EXTENSION_NAME,
    nodeCreated(node) { installPreviewPanel(node); },
    loadedGraphNode(node) { installPreviewPanel(node); },
});


function getPromptCleanupV3State(node) {
    return NODE_STATES.get(node) ?? null;
}


export {
    NODE_ID,
    countReplacementRules,
    getPromptCleanupV3State,
    installPreviewPanel,
    parseExecution,
};
