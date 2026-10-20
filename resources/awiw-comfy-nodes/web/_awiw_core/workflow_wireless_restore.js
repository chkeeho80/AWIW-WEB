import {
    AWIW_WIRELESS_RULES,
    NODE_IDS,
    WIRELESS_PROVIDER_OUTPUTS,
    WIRELESS_SELECTION_PROPERTY,
    patchWirelessInputs,
    wirelessProviderOutput,
} from "./wireless_autolink.js";

const clone = (value) => structuredClone(value);
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const type = (node) => String(node?.type ?? node?.class_type ?? "");

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (!object(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}

// Node titles and canvas layout are not execution settings. Every class, input,
// literal, node identity and linked output slot must otherwise remain identical.
export function sameExecutionPrompt(left, right) {
    const execution = (prompt) => {
        if (!object(prompt)) return null;
        return Object.fromEntries(Object.entries(prompt).map(([id, node]) => [id, {
            class_type: node?.class_type,
            inputs: Object.fromEntries(Object.entries(node?.inputs ?? {}).map(([name, value]) => [name,
                Array.isArray(value) && value.length === 2 && Object.hasOwn(prompt, String(value[0]))
                    && Number.isInteger(value[1]) ? [String(value[0]), value[1]] : value,
            ])),
        }]));
    };
    return JSON.stringify(canonical(execution(left))) === JSON.stringify(canonical(execution(right)));
}

function edge(value) {
    if (Array.isArray(value)) return { id: value[0], source: value[1], output: value[2], target: value[3], input: value[4] };
    if (object(value)) return { id: value.id, source: value.origin_id, output: value.origin_slot, target: value.target_id, input: value.target_slot };
    return null;
}

function exactTypedInput(targetType, inputName, outputType) {
    return outputType === "MODEL" && inputName === "model" && [NODE_IDS.samplerStudio, NODE_IDS.loraStudio].includes(targetType)
        || outputType === "IMAGE" && (inputName === "image" && [NODE_IDS.imageRefiner, NODE_IDS.upscaleStudio].includes(targetType)
            || inputName === "images" && [NODE_IDS.imagePreview, NODE_IDS.generationArchive].includes(targetType));
}

function candidates(workflow, prompt) {
    const nodes = new Map(workflow.nodes.map((node) => [String(node.id), node]));
    return workflow.links.flatMap((link) => {
        const record = edge(link);
        if (!record || !Number.isInteger(record.output) || record.output < 0 || !Number.isInteger(record.input)) return [];
        const source = nodes.get(String(record.source)), target = nodes.get(String(record.target));
        // API imports are native flat graphs. Colon locators and shared subgraph
        // definitions need instance-scoped choices; keep those wires intact.
        if (!source || !target || String(source.id).includes(":") || String(target.id).includes(":")
            || source.mode === 2 || source.mode === 4 || target.mode === 2 || target.mode === 4) return [];
        const sourceType = type(source), targetType = type(target);
        const input = target.inputs?.[record.input], output = source.outputs?.[record.output];
        const rules = AWIW_WIRELESS_RULES[targetType]?.[input?.name];
        // Never rewrite a core/third-party wire or infer support from a prefix.
        if (!WIRELESS_PROVIDER_OUTPUTS[sourceType] || !rules || !output || input.link !== record.id
            || !Array.isArray(output.links) || !output.links.includes(record.id)) return [];
        if (targetType === NODE_IDS.promptEncoder && (input.name === "positive_in" && prompt[String(target.id)]?.inputs?.generator_enabled !== true
            || input.name === "lora_prompt" && prompt[String(target.id)]?.inputs?.lora_prompt_enabled === false)) return [];
        const original = prompt[String(target.id)]?.inputs?.[input.name];
        if (prompt[String(source.id)]?.class_type !== sourceType || prompt[String(target.id)]?.class_type !== targetType
            || !Array.isArray(original) || String(original[0]) !== String(source.id) || original[1] !== record.output) return [];
        if (!rules.some((rule) => rule.classType === sourceType && wirelessProviderOutput(rule.classType, rule.output)?.index === record.output)
            && !exactTypedInput(targetType, input.name, output.type)) return [];
        return [{ ...record, inputName: input.name, sourceType, outputName: String(output.name ?? "") }];
    });
}

function withoutWires(workflow, prompt, selected) {
    const graph = clone(workflow), output = clone(prompt), nodes = new Map(graph.nodes.map((node) => [String(node.id), node]));
    const removed = new Set(selected.map((record) => record.id));
    graph.links = graph.links.filter((link) => !removed.has(edge(link)?.id));
    for (const record of selected) {
        const source = nodes.get(String(record.source)), target = nodes.get(String(record.target));
        target.properties = object(target.properties) ? target.properties : {};
        const previous = target.properties[WIRELESS_SELECTION_PROPERTY];
        const selections = object(previous) ? previous : {};
        target.properties[WIRELESS_SELECTION_PROPERTY] = selections;
        selections[record.inputName] = {
            source_id: String(source.id), source_locator: String(source.id), source_type: record.sourceType,
            source_output_index: record.output, source_output_name: record.outputName,
        };
        target.inputs[record.input].link = null;
        source.outputs[record.output].links = source.outputs[record.output].links.filter((id) => id !== record.id);
        delete output[String(target.id)].inputs[record.inputName];
    }
    try {
        const queue = { workflow: graph, output };
        const report = patchWirelessInputs(queue);
        return !report.ambiguities.length && sameExecutionPrompt(queue.output, prompt) ? graph : null;
    } catch { return null; }
}

/** Restore only proven AWIW connections; the source graph/prompt stay immutable. */
export function restoreWorkflowWirelessSources(workflow, prompt) {
    const unchanged = () => ({ workflow: clone(workflow), converted: 0 });
    if (!object(workflow) || !Array.isArray(workflow.nodes) || !Array.isArray(workflow.links) || !object(prompt)
        || workflow.definitions?.subgraphs?.length) return unchanged();
    const records = candidates(workflow, prompt);
    if (!records.length) return unchanged();
    const all = withoutWires(workflow, prompt, records);
    if (all) return { workflow: all, converted: records.length };
    // An unusual unsupported connection must not block the other safe branches.
    // Bound the slower fallback; a large ambiguous graph remains partly wired.
    const selected = [];
    let graph = null;
    for (const record of records.slice(0, 128)) {
        const candidate = withoutWires(workflow, prompt, [...selected, record]);
        if (candidate) { selected.push(record); graph = candidate; }
    }
    return graph ? { workflow: graph, converted: selected.length } : unchanged();
}
