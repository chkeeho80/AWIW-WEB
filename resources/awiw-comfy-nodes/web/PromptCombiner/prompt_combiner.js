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


const NODE_ID = "Anythingwhatiwant_PromptCombiner";
const EXTENSION_NAME = "Anythingwhatiwant.PromptCombiner";
const STYLE_ID = "anythingwhatiwant-prompt-combiner-style";
const NODE_STATES = new WeakMap();
const TEXT_INPUT_PATTERN = /^text_(\d+)$/u;
const SETTING_NAMES = new Set([
    "separator_mode",
    "custom_separator",
    "skip_empty",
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
    return value === true || value === 1 || value === "true";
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


function separatorLabel(value) {
    return ({
        comma: "Comma + space",
        space: "Single space",
        newline: "New line",
        custom: "Custom",
    })[String(value)] ?? String(value ?? "");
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


function textInputState(node) {
    const inputs = (Array.isArray(node?.inputs) ? node.inputs : [])
        .filter((input) => TEXT_INPUT_PATTERN.test(String(input?.name ?? "")));
    const connected = inputs.filter(
        (input) => input?.link !== null && input?.link !== undefined,
    ).length;
    return { inputs, slots: inputs.length, connected };
}


function parseExecution(output) {
    const received = Number(firstOutputValue(output, "prompt_combiner_received", NaN));
    if (!Number.isFinite(received)) return null;
    return {
        received: integerValue(received),
        used: integerValue(firstOutputValue(output, "prompt_combiner_used", 0)),
        skipped: integerValue(firstOutputValue(output, "prompt_combiner_skipped", 0)),
        before: integerValue(firstOutputValue(output, "prompt_combiner_before", 0)),
        after: integerValue(firstOutputValue(output, "prompt_combiner_after", 0)),
        replacements: integerValue(firstOutputValue(output, "prompt_combiner_replacements", 0)),
        invisibleRemoved: integerValue(firstOutputValue(
            output,
            "prompt_combiner_invisible_removed",
            0,
        )),
        rules: integerValue(firstOutputValue(output, "prompt_combiner_rules", 0)),
        changed: booleanValue(firstOutputValue(output, "prompt_combiner_changed", false)),
        separatorMode: String(firstOutputValue(output, "prompt_combiner_separator_mode", "comma")),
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
        unregisterFlexible: null,
        widgetInstalled: false,
    };
    NODE_STATES.set(node, state);
    return state;
}


function ruleCount(values) {
    return countReplacementRules(
        values.replacement_rules,
        Boolean(values.match_case),
        String(values.unicode_form ?? "NFC"),
    );
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-prompt-combiner-v3 .awiw-v3-panel__configure[open] {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-prompt-combiner-v3 .awiw-v3-panel__configure[open] > summary { flex:0 0 auto; }
        .awiw-prompt-combiner-v3 .awiw-v3-panel__configure[open] > .awiw-v3-panel__configure-body {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-prompt-combiner-v3 .awiw-pj-v3-cleanup-section {
            display:flex; flex:1 1 auto; flex-direction:column;
            min-height:calc(
                var(--awiw-v3-control-height-configure)
                + var(--awiw-v3-control-height-configure)
                + var(--awiw-v3-control-height-configure)
                + var(--awiw-v3-control-height-configure)
            );
        }
        .awiw-prompt-combiner-v3.awiw-v3-panel--integrated-configure
            .awiw-pj-v3-cleanup-section > .awiw-v3-panel__fields {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-prompt-combiner-v3.awiw-v3-panel--integrated-configure
            .awiw-pj-v3-cleanup-section .awiw-pj-v3-rules-field {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-prompt-combiner-v3.awiw-v3-panel--integrated-configure
            .awiw-pj-v3-cleanup-section .awiw-pj-v3-rules-field textarea {
            flex:1 1 auto;
            min-height:calc(
                var(--awiw-v3-control-height-configure)
                + var(--awiw-v3-control-height-configure)
            );
            resize:none; overflow:auto;
            font-family:"SFMono-Regular",Consolas,"Liberation Mono",monospace;
            font-size:var(--awiw-v3-font-control); line-height:1.42; user-select:text;
        }
        .awiw-prompt-combiner-v3 .awiw-pj-v3-rule-meta {
            display:flex; flex:0 0 auto; align-items:flex-start; justify-content:space-between;
            gap:var(--awiw-v3-field-gap); padding-top:calc(var(--awiw-v3-field-gap) / 2);
            color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-meta); line-height:1.4;
        }
        .awiw-prompt-combiner-v3 .awiw-pj-v3-rule-help { min-width:0; }
        .awiw-prompt-combiner-v3 .awiw-pj-v3-rule-count {
            flex:0 0 auto; color:var(--awiw-v3-accent);
            font-variant-numeric:tabular-nums; white-space:nowrap;
        }
        .awiw-prompt-combiner-v3 .awiw-pj-v3-rule-count[data-tone="error"] {
            color:var(--awiw-v3-warning);
        }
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
        title: "Prompt Combiner",
        subtitle: "Join first. Refine second.",
        configurePresentation: V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED,
        status: (values) => {
            if (state.lastExecution) return state.lastExecution.changed ? "REFINED" : "JOINED";
            return ruleCount(values).invalid ? "CHECK" : "READY";
        },
        identity: "combiner",
        overview: (values) => {
            const slots = textInputState(node);
            const rules = ruleCount(values);
            const result = state.lastExecution;
            if (result) {
                return {
                    eyebrow: "COMBINED PROMPT",
                    badge: result.changed ? "REFINED" : "JOINED",
                    title: `${result.used} of ${result.received} inputs used`,
                    meta: [
                        `${result.before} → ${result.after} characters`,
                        `${result.skipped} empty skipped`,
                        `${result.replacements} replacements · ${result.invisibleRemoved} hidden removed`,
                    ],
                };
            }
            return {
                eyebrow: "PROMPT ASSEMBLY",
                badge: separatorLabel(values.separator_mode).toUpperCase(),
                title: slots.connected
                    ? `${slots.connected} connected text ${slots.connected === 1 ? "source" : "sources"}`
                    : "Waiting for text inputs",
                meta: [
                    `${slots.connected} connected · ${slots.slots} visible slots`,
                    `${rules.valid} replacement ${rules.valid === 1 ? "rule" : "rules"}`,
                    rules.invalid ? `${rules.invalid} invalid rules` : "Cleanup ready",
                ],
            };
        },
        configureLabel: (values) => {
            const rules = ruleCount(values);
            const invalid = rules.invalid ? ` · ${rules.invalid} invalid` : "";
            const summary = rules.valid
                ? `${rules.valid} ${rules.valid === 1 ? "rule" : "rules"}`
                : "no replacements";
            return `Configure · ${separatorLabel(values.separator_mode)} · ${summary}${invalid}`;
        },
        sections: [
            {
                title: "Join",
                note: "Separator runs before cleanup",
                columns: 1,
                noteLayout: "stacked",
                fields: [
                    {
                        name: "separator_mode",
                        label: "Join with",
                        kind: "segmented",
                        optionLabel: separatorLabel,
                    },
                    {
                        name: "custom_separator",
                        label: "Custom separator",
                        commitOnInput: true,
                        visible: (values) => String(values.separator_mode) === "custom",
                    },
                    {
                        name: "skip_empty",
                        label: "Skip empty inputs",
                        toggleLabel: "Skip empty inputs",
                        kind: "compact-toggle",
                        hideLabel: true,
                    },
                ],
            },
            {
                title: "Replacement rules",
                note: "Use => or ::; leave the right side blank to remove matching text",
                className: "awiw-pj-v3-cleanup-section",
                columns: 1,
                noteLayout: "stacked",
                fields: [
                    {
                        name: "replacement_rules",
                        label: "Replacement rules",
                        kind: "textarea",
                        multiline: true,
                        commitOnInput: true,
                        className: "awiw-pj-v3-rules-field",
                    },
                ],
            },
            {
                title: "Cleanup options",
                note: "Applied after replacement rules",
                columns: 6,
                noteLayout: "stacked",
                fields: [
                    {
                        name: "newline_mode",
                        label: "Line breaks",
                        kind: "select",
                        optionLabel: newlineLabel,
                        wide: false,
                        span: 3,
                    },
                    {
                        name: "unicode_form",
                        label: "Unicode",
                        kind: "select",
                        optionLabel: unicodeLabel,
                        wide: false,
                        span: 3,
                    },
                    ...[
                        ["match_case", "Match case"],
                        ["whole_words", "Whole tokens"],
                        ["sort_longest", "Longest first"],
                        ["normalize_spaces", "Normalize spaces"],
                        ["clean_commas", "Clean commas"],
                        ["remove_invisible", "Remove hidden"],
                        ["trim_edges", "Trim edges"],
                    ].map(([name, label]) => ({
                        name,
                        label,
                        toggleLabel: label,
                        kind: "compact-toggle",
                        hideLabel: true,
                        wide: false,
                        span: 2,
                    })),
                ],
            },
        ],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    panel.root.classList.add("awiw-prompt-combiner-v3");
    const rulesEntry = panel.controls.get("replacement_rules");
    const rulesControl = rulesEntry?.control;
    if (rulesControl) {
        rulesControl.spellcheck = false;
        rulesControl.placeholder = "minor => adult";
        rulesControl.setAttribute?.("aria-label", "Replacement rules");
        for (const eventName of ["wheel", "pointerdown", "mousedown", "dblclick", "keydown"]) {
            rulesControl.addEventListener(eventName, (event) => event.stopPropagation());
        }
        const ruleMeta = element("div", "awiw-pj-v3-rule-meta");
        const ruleHelp = element(
            "span",
            "awiw-pj-v3-rule-help",
            "old => new · blank right side removes · :: also accepted",
        );
        const ruleCountLabel = element("span", "awiw-pj-v3-rule-count", "0 valid");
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


function getPromptCombinerV3State(node) {
    return NODE_STATES.get(node) ?? null;
}


export {
    NODE_ID,
    countReplacementRules,
    getPromptCombinerV3State,
    installPreviewPanel,
    parseExecution,
    textInputState,
};
