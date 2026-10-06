import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const lastSeedProperty = 'awiw_v3_last_seed';
const settings = {
    mode: 'custom', preset: '', preset_name: '', steps: 20, cfg: 4,
    sampler_name: 'euler', scheduler: 'simple', denoise: 1, preview_enabled: true,
    seed_value: 37, control_after_generate: 'fixed',
};
let harnessId = 0;

async function harness(t, { values = {}, properties = {} } = {}) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost:8188' });
    const saved = new Map();
    const copied = [];
    for (const name of ['document', 'window', 'CustomEvent', 'HTMLElement', 'getComputedStyle', 'navigator']) {
        saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        const value = name === 'navigator' ? { clipboard: { async writeText(text) { copied.push(text); } } }
            : name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name];
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    const graph = { _nodes: [], _nodes_by_id: {}, links: {},
        getNodeById(id) { return this._nodes_by_id[id]; }, change() {}, incrementVersion() {}, setDirtyCanvas() {} };
    const extensions = [], events = new Map(), panels = [];
    const app = { graph, canvas: { graph }, registerExtension(extension) { extensions.push(extension); } };
    const api = {
        addEventListener(name, callback) { const list = events.get(name) || []; list.push(callback); events.set(name, list); },
        async fetchApi() { return { ok: true, json: async () => ({ presets: [], bindings: {}, revision: 'test' }) }; },
    };
    globalThis.__samplerSeedUI = { app, api };
    const moduleUrl = new URL('../resources/awiw-comfy-nodes/web/SamplerStudio/sampler_studio.js', import.meta.url);
    const source = fs.readFileSync(moduleUrl, 'utf8')
        .replace('import { app } from "/scripts/app.js";', 'const { app } = globalThis.__samplerSeedUI;')
        .replace('import { api } from "/scripts/api.js";', 'const { api } = globalThis.__samplerSeedUI;')
        .replace('const { api } = await import("/scripts/api.js");', 'const { api } = globalThis.__samplerSeedUI;')
        .replace(/from "(\.\.?\/[^"\n]+)"/g, (_match, specifier) => `from ${JSON.stringify(new URL(specifier, moduleUrl).href)}`);
    const frontend = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}#${++harnessId}`);
    const choices = { mode: ['auto', 'preset', 'custom'], preset: [''],
        sampler_name: ['euler', 'heun'], scheduler: ['simple', 'normal'],
        control_after_generate: ['fixed', 'increment', 'decrement', 'randomize'] };
    function createNode(initial, savedProperties) {
        const node = { id: 3, type: frontend.NODE_ID, comfyClass: frontend.NODE_ID, graph,
            pos: [0, 0], size: [430, 360], properties: structuredClone(savedProperties), mode: 0,
            inputs: [{ name: 'seed', type: 'INT', link: null }], outputs: [],
            widgets: Object.entries(initial).map(([name, value]) => ({ name, value,
                type: choices[name] ? 'combo' : typeof value === 'string' ? 'text' : typeof value === 'boolean' ? 'toggle' : 'number',
                options: choices[name] ? { values: [...choices[name]] } : { min: 0,
                    max: name === 'seed_value' ? Number.MAX_SAFE_INTEGER : 10000, step: 1 } })),
            setDirtyCanvas() {}, setSize(size) { this.size = [...size]; },
            addDOMWidget(name, type, element, options) {
                const widget = { name, type, element, options, node: this,
                    computeLayoutSize() { return { minHeight: 0, maxHeight: Infinity, minWidth: 0 }; } };
                this.widgets.push(widget); return widget;
            } };
        graph._nodes = [node]; graph._nodes_by_id = { 3: node };
        frontend.installPreviewPresetBridge(node);
        const panel = frontend.installPreviewPanel(node);
        document.body.append(panel.root); panels.push(panel);
        return { node, panel, state: frontend.stateForNode(node),
            widget: name => node.widgets.find(widget => widget.name === name) };
    }
    const initial = { ...settings, ...values };
    const ui = createNode(initial, properties);
    t.after(() => {
        for (const panel of panels) panel.dispose();
        dom.window.close(); delete globalThis.__samplerSeedUI;
        for (const [name, descriptor] of saved) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name];
        }
    });
    await setImmediate();
    return { ...ui, frontend, copied, extensions,
        reload() {
            const serialized = JSON.parse(JSON.stringify({
                widgets_values: ui.node.widgets.filter(widget => Object.hasOwn(initial, widget.name)).map(widget => widget.value),
                properties: ui.node.properties,
            }));
            const restoredValues = Object.fromEntries(Object.keys(initial).map((name, index) => [name, serialized.widgets_values[index]]));
            ui.panel.dispose();
            return createNode(restoredValues, serialized.properties);
        },
        emit(name, output) {
            for (const callback of events.get(name) || []) callback({ detail: { node: ui.node.id, prompt_id: 'sampler-1', output } });
        } };
}

const execution = (seed, extra = {}) => ({ ui: {
    sampler_studio_effective: [{ steps: 20, cfg: 4, sampler_name: 'euler', scheduler: 'simple', denoise: 1, ...extra }],
    sampler_studio_seed: [seed], sampler_studio_seed_source: ['local'],
} });

test('Sampler accepts exact local seeds above the old 2^50 ceiling through the full safe integer range', async t => {
    const { state, widget, panel } = await harness(t, { values: { seed_value: 2 ** 50 + 123 } });
    const input = state.seedView.input;
    assert.equal(input.max, String(Number.MAX_SAFE_INTEGER));
    assert.equal(input.value, String(2 ** 50 + 123), 'loading a safe native seed must not clamp it');
    for (const seed of [2 ** 50 + 321, Number.MAX_SAFE_INTEGER, 0]) {
        input.value = String(seed); input.dispatchEvent(new window.Event('change'));
        assert.equal(widget('seed_value').value, seed);
        assert.equal(input.validationMessage, '');
        panel.sync(); assert.equal(input.value, String(seed));
    }
});

test('invalid local seed edits keep the existing execution widget and expose validation', async t => {
    const { state, widget } = await harness(t, { values: { seed_value: 2 ** 50 + 123 } });
    const input = state.seedView.input;
    for (const invalid of ['', '-1', '1.5', '1e6', '9007199254740992', '18446744073709551615']) {
        input.value = invalid; input.dispatchEvent(new window.Event('input'));
        input.dispatchEvent(new window.Event('change'));
        input.dispatchEvent(new window.Event('blur'));
        assert.equal(widget('seed_value').value, 2 ** 50 + 123, invalid);
        assert.notEqual(input.validationMessage, '', invalid);
    }
    input.value = '42'; input.dispatchEvent(new window.Event('input'));
    assert.equal(input.validationMessage, '');
    input.dispatchEvent(new window.Event('change')); assert.equal(widget('seed_value').value, 42);
});

test('reported execution seeds above 2^50 stay exact when copied and after workflow JSON reload', async t => {
    const ui = await harness(t, { values: { seed_value: 2 ** 50 + 123, control_after_generate: 'randomize' } });
    const actualSeed = 2 ** 52 + 17;
    ui.emit('execution_start'); ui.emit('executed', execution(actualSeed)); ui.emit('execution_success');
    assert.equal(ui.state.lastExecution.seed, actualSeed);
    assert.equal(ui.state.seedView.value.textContent, String(actualSeed));
    assert.equal(ui.node.properties[lastSeedProperty].value, actualSeed);
    assert.equal(ui.widget('seed_value').value, 2 ** 50 + 123, 'actual random seed does not overwrite the local recipe');
    ui.state.seedView.copy.click(); await setImmediate();
    assert.deepEqual(ui.copied, [String(actualSeed)]);
    const restored = ui.reload(); await setImmediate();
    assert.equal(restored.widget('seed_value').value, 2 ** 50 + 123);
    assert.equal(restored.state.seedView.value.textContent, String(actualSeed));
    assert.equal(restored.state.seedView.copy.disabled, false);
    restored.state.seedView.copy.click(); await setImmediate();
    assert.deepEqual(ui.copied, [String(actualSeed), String(actualSeed)]);
});

test('unsafe latest execution seeds cannot be copied or persist a misleading previous seed', async t => {
    const ui = await harness(t);
    for (const unsafe of [Number.MAX_SAFE_INTEGER + 1, '9007199254740993', '18446744073709551615', null]) {
        ui.node.onExecuted(execution(2 ** 50 + 123));
        assert.equal(ui.state.seedView.copy.disabled, false);
        ui.node.onExecuted(execution(unsafe));
        assert.equal(ui.state.lastExecution.seed, null);
        assert.equal(ui.state.seedView.value.textContent, '—');
        assert.equal(ui.state.seedView.copy.disabled, true);
        assert.equal(Object.hasOwn(ui.node.properties, lastSeedProperty), false);
        ui.state.seedView.copy.click(); await setImmediate(); assert.deepEqual(ui.copied, []);
        assert.equal(ui.widget('seed_value').value, 37);
    }
    const restored = ui.reload(); await setImmediate();
    assert.equal(restored.state.seedView.value.textContent, '—');
    assert.equal(restored.state.seedView.copy.disabled, true);
});
