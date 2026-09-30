import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

test('native Prompt Encoder exposes a reversible LoRA text control and reports excluded sources', async t => {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost:8188' });
    const saved = new Map();
    for (const name of ['document', 'window', 'CustomEvent', 'HTMLElement', 'getComputedStyle']) {
        saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true,
            value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] });
    }
    t.after(() => {
        dom.window.close(); delete globalThis.__promptPreservationUI;
        for (const [name, value] of saved) { if (value) Object.defineProperty(globalThis, name, value); else delete globalThis[name]; }
    });
    const graph = { _nodes: [], _nodes_by_id: {}, links: {}, getNodeById(id) { return this._nodes_by_id[id]; }, change() {}, setDirtyCanvas() {} };
    const app = { graph, canvas: { graph }, registerExtension() {} };
    const api = { addEventListener() {}, removeEventListener() {} };
    globalThis.__promptPreservationUI = { app, api };
    const moduleUrl = new URL('../resources/awiw-comfy-nodes/web/PromptEncoder/prompt_encoder.js', import.meta.url);
    const source = fs.readFileSync(moduleUrl, 'utf8')
        .replace('import { app } from "/scripts/app.js";', 'const { app } = globalThis.__promptPreservationUI;')
        .replace('import { api } from "/scripts/api.js";', 'const { api } = globalThis.__promptPreservationUI;')
        .replace(/from "(\.\.?\/[^"\n]+)"/g, (_match, specifier) => `from ${JSON.stringify(new URL(specifier, moduleUrl).href)}`);
    const frontend = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const controls = [ ['positive_prompt', 'restored prompt'], ['negative_prompt', 'negative'], ['negative_mode', 'normal'],
        ['generator_enabled', false], ['lora_prompt_enabled', false] ];
    const node = { id: 3, type: 'Anythingwhatiwant_PromptEncoder', comfyClass: 'Anythingwhatiwant_PromptEncoder', graph,
        pos: [0, 0], size: [430, 360], properties: {}, mode: 0,
        widgets: controls.map(([name, value]) => ({ name, value, type: typeof value === 'boolean' ? 'toggle' : 'text', options: name === 'negative_mode' ? { values: ['normal', 'zero_out'] } : {} })),
        inputs: ['clip', 'positive_in', 'negative_in', 'lora_prompt'].map(name => ({ name, type: name === 'clip' ? 'CLIP' : 'STRING', link: null })), outputs: [],
        setDirtyCanvas() {}, setSize(size) { this.size = [...size]; },
        addDOMWidget(name, type, element, options) { const widget = { name, type, element, options, node: this, computeLayoutSize() { return { minHeight: 0, maxHeight: Infinity, minWidth: 0 }; } }; this.widgets.push(widget); return widget; },
    };
    const lora = { id: 2, type: 'Anythingwhatiwant_LoRAStudio', comfyClass: 'Anythingwhatiwant_LoRAStudio', graph, mode: 0,
        inputs: [], widgets: [], outputs: [{ name: 'model', type: 'MODEL' }, { name: 'clip', type: 'CLIP' }, { name: 'lora_prompt', type: 'STRING' }] };
    graph._nodes = [lora, node]; graph._nodes_by_id = { 2: lora, 3: node };
    assert.equal(frontend.inputSourceState(node, 'lora_prompt').kind, 'excluded');
    const panel = frontend.installPreviewPanel(node);
    t.after(() => panel?.dispose?.());
    assert.ok(panel.controls.has('lora_prompt_enabled'));
    assert.match(panel.root.textContent, /KEEP PROMPT TEXT/);
    assert.match(panel.root.textContent, /LoRA words and tags excluded/);
    assert.equal(frontend.getPromptEncoderV3State(node).sourceUI.fields.get('lora_prompt').select.disabled, true);
    panel.writeWidget('lora_prompt_enabled', true);
    panel.sync();
    assert.equal(frontend.inputSourceState(node, 'lora_prompt').kind, 'auto');
    assert.equal(frontend.getPromptEncoderV3State(node).sourceUI.fields.get('lora_prompt').select.disabled, false);
    assert.equal(node.widgets.find(widget => widget.name === 'positive_prompt').value, 'restored prompt');
});
