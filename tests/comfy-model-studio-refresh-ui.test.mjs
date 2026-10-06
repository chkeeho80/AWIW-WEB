import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const presetId = 'builtin:qwen_image21';
const downloadedModel = 'qwen_image_2.1_bf16.safetensors';
const downloadedEncoder = 'qwen_3_8b.safetensors';
const downloadedVae = 'qwen_image_vae.safetensors';
const manualSettings = {
    source_kind: 'diffusion', checkpoint_name: 'my-checkpoint.safetensors',
    diffusion_name: 'my-model.safetensors', secondary_diffusion_name: '',
    clip_mode: 'single', clip_name1: 'my-encoder.safetensors', clip_name2: '',
    vae_mode: 'external', vae_name: 'my-vae.safetensors', weight_dtype: 'default',
    clip_type: 'qwen_image21', clip_device: 'cpu', context_channel: 'main', custom_channel: '',
};
const readySettings = { ...manualSettings, checkpoint_name: '', diffusion_name: downloadedModel,
    clip_name1: downloadedEncoder, vae_name: downloadedVae, clip_device: 'default' };
const snapshot = (ready) => ({
    revision: ready ? 'downloaded' : 'before-download',
    assets: { checkpoints: [], diffusion_models: ready ? [downloadedModel] : [],
        text_encoders: ready ? [downloadedEncoder] : [], vae: ready ? [downloadedVae] : [] },
    profiles: [{ id: presetId, name: 'Qwen Image 2.1', builtin: true,
        status: ready ? 'ready' : 'missing', suggested_settings: ready ? readySettings : null }],
    presets: [],
});
const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
};

let harnessId = 0;
async function harness(t, request, { settings = {}, choices = {} } = {}) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost:8188' });
    const saved = new Map();
    for (const name of ['document', 'window', 'CustomEvent', 'HTMLElement', 'getComputedStyle']) {
        saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true,
            value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] });
    }
    const graph = { _nodes: [], _nodes_by_id: {}, links: {}, change() {}, incrementVersion() {}, setDirtyCanvas() {} };
    const app = { graph, canvas: { graph }, registerExtension() {} };
    globalThis.__modelRefreshUI = { app };
    const moduleUrl = new URL('../resources/awiw-comfy-nodes/web/ModelStudio/model_studio.js', import.meta.url);
    const source = fs.readFileSync(moduleUrl, 'utf8')
        .replace('import { app } from "/scripts/app.js";', 'const { app } = globalThis.__modelRefreshUI;')
        .replace(/from "(\.\.?\/[^"\n]+)"/g, (_match, specifier) => `from ${JSON.stringify(new URL(specifier, moduleUrl).href)}`);
    const frontend = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}#${++harnessId}`);
    const initialValues = { preset_id: presetId, preset_name: 'My saved settings', ...manualSettings, ...settings };
    const node = { id: 3, type: frontend.NODE_ID, comfyClass: frontend.NODE_ID, graph,
        constructor: { nodeData: { inputs: { preset_id: { awiw_preset_options: snapshot(false).profiles } } } },
        pos: [0, 0], size: [430, 360], properties: {}, mode: 0, inputs: [], outputs: [],
        widgets: Object.entries(initialValues).map(([name, value]) => ({ name, value, type: 'combo', options: { values: choices[name] ?? [value] } })),
        setDirtyCanvas() {}, setSize(size) { this.size = [...size]; },
        addDOMWidget(name, type, element, options) {
            const widget = { name, type, element, options, node: this,
                computeLayoutSize() { return { minHeight: 0, maxHeight: Infinity, minWidth: 0 }; } };
            this.widgets.push(widget);
            return widget;
        },
    };
    graph._nodes = [node]; graph._nodes_by_id = { 3: node };
    frontend.installPreviewPresetBridge(node, { canvas: app.canvas });
    const panel = frontend.installPreviewPanel(node, { request });
    document.body.append(panel.root);
    t.after(() => {
        panel.dispose(); dom.window.close(); delete globalThis.__modelRefreshUI;
        for (const [name, descriptor] of saved) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name];
        }
    });
    await setImmediate();
    return { frontend, node, panel, state: frontend.getModelStudioV3State(node),
        widget: name => node.widgets.find(widget => widget.name === name),
        values: () => Object.fromEntries(node.widgets.filter(widget => Object.hasOwn(initialValues, widget.name)).map(widget => [widget.name, widget.value])),
        refreshButton: panel.root.querySelector('[data-action="refresh-models"]') };
}

test('Model Studio refresh detects downloaded files and only applies the ready preset on explicit action', async t => {
    const pending = deferred();
    const requests = [];
    const ui = await harness(t, (path, options) => {
        requests.push({ path, options });
        return requests.length === 1 ? Promise.resolve(snapshot(false)) : pending.promise;
    });
    const { state, panel, widget, refreshButton, values } = ui;
    assert.equal(state.records.get(presetId).status, 'missing');
    assert.equal(state.editor.applyButton.disabled, true);
    state.editor.nameInput.value = 'My edited preset name';
    state.editor.nameInput.dispatchEvent(new window.Event('input'));
    state.editor.descriptionInput.value = 'Keep this unsaved description';
    state.editor.descriptionInput.dispatchEvent(new window.Event('input'));
    const before = values();

    assert.equal(refreshButton.textContent, 'Refresh models');
    assert.ok(panel.primary.contains(refreshButton));
    refreshButton.click();
    assert.equal(refreshButton.disabled, true);
    assert.match(panel.primary.textContent, /Refreshing installed models/);
    refreshButton.click();
    assert.equal(requests.length, 2, 'repeated clicks must not start another request');
    assert.deepEqual(requests[1], { path: '/anythingwhatiwant/model-studio', options: { cache: 'no-store' } });
    pending.resolve(snapshot(true));
    await setImmediate();

    assert.equal(state.records.get(presetId).status, 'ready');
    assert.equal(refreshButton.disabled, false);
    assert.deepEqual(values(), before, 'refresh must not modify serialized execution values');
    assert.equal(state.editor.nameInput.value, 'My edited preset name');
    assert.equal(state.editor.descriptionInput.value, 'Keep this unsaved description');
    for (const [name, file] of [['diffusion_name', downloadedModel], ['clip_name1', downloadedEncoder], ['vae_name', downloadedVae]]) {
        assert.ok(widget(name).options.values.includes(file), `${name} offers downloaded file`);
        assert.ok(widget(name).options.values.includes(before[name]), `${name} retains current manual value`);
    }
    assert.ok(widget('secondary_diffusion_name').options.values.includes(''));
    assert.equal(widget('preset_id').options.getOptionLabel(presetId), 'Qwen Image 2.1');
    assert.match(panel.primary.textContent, /Current settings were kept/);
    assert.equal(state.editor.applyButton.disabled, false);

    state.editor.applyButton.click();
    assert.equal(widget('diffusion_name').value, downloadedModel);
    assert.equal(widget('clip_name1').value, downloadedEncoder);
    assert.equal(widget('vae_name').value, downloadedVae);
    assert.equal(state.editor.applyButton.disabled, true);
});

test('Model Studio keeps the previous catalog and settings after a failed refresh and allows retry', async t => {
    let requests = 0;
    const ui = await harness(t, async () => {
        requests += 1;
        if (requests === 2) throw new Error('ComfyUI connection lost');
        return snapshot(requests > 2);
    });
    const before = ui.values();
    const previousRecords = ui.state.records;
    const previousChoices = [...ui.widget('diffusion_name').options.values];
    ui.refreshButton.click();
    await setImmediate();
    assert.equal(ui.state.records, previousRecords);
    assert.deepEqual(ui.widget('diffusion_name').options.values, previousChoices);
    assert.deepEqual(ui.values(), before);
    assert.match(ui.panel.primary.textContent, /Could not refresh models\. ComfyUI connection lost/);
    assert.equal(ui.refreshButton.disabled, false);

    ui.refreshButton.click();
    await setImmediate();
    assert.equal(ui.state.records.get(presetId).status, 'ready');
    assert.equal(ui.state.catalogNotice.tone, 'success');
    assert.deepEqual(ui.values(), before);
});

test('a refresh response cannot update a removed Model Studio panel', async t => {
    const pending = deferred();
    let requests = 0;
    const ui = await harness(t, () => ++requests === 1 ? Promise.resolve(snapshot(false)) : pending.promise);
    const previousRecords = ui.state.records;
    ui.refreshButton.click();
    ui.panel.dispose();
    pending.resolve(snapshot(true));
    await setImmediate();
    assert.equal(ui.state.records, previousRecords);
    assert.equal(ui.state.busy, false);
    assert.equal(ui.state.catalogNotice, null);
});

test('Model Studio source controls hide ignored loader options without changing saved values', async t => {
    const ui = await harness(t, async () => snapshot(false), {
        settings: { source_kind: 'checkpoint', clip_mode: 'embedded', weight_dtype: 'fp8_e4m3fn_fast' },
        choices: { source_kind: ['checkpoint', 'diffusion'], clip_mode: ['embedded', 'single', 'dual'] },
    });
    const before = ui.values();
    const widgetOrder = ui.node.widgets.map(widget => widget.name);
    const advanced = ui.panel.root.querySelector('.awiw-model-v3-advanced-section');
    const hidden = name => ui.panel.controls.get(name).wrapper.hidden;
    const chooseSource = (name, value) => {
        const control = ui.panel.controls.get(name).control;
        const index = ui.widget(name).options.values.indexOf(value);
        assert.ok(index >= 0);
        control.children[index].click();
    };

    assert.equal(advanced.hidden, true);
    assert.equal(hidden('weight_dtype'), true);
    assert.equal(hidden('clip_type'), true);
    assert.equal(hidden('clip_device'), true);
    chooseSource('source_kind', 'diffusion');
    assert.equal(advanced.hidden, false);
    assert.equal(hidden('weight_dtype'), false);
    assert.equal(hidden('clip_type'), true);
    chooseSource('clip_mode', 'single');
    assert.equal(hidden('clip_type'), false);
    assert.equal(hidden('clip_device'), false);
    chooseSource('clip_mode', 'dual');
    assert.equal(hidden('clip_type'), false);
    assert.equal(hidden('clip_device'), false);
    chooseSource('source_kind', 'checkpoint');
    assert.equal(hidden('weight_dtype'), true);
    assert.equal(hidden('clip_type'), false, 'external encoders still use CLIP loader settings with a checkpoint');
    chooseSource('clip_mode', 'embedded');
    assert.equal(advanced.hidden, true);
    assert.deepEqual(ui.values(), before, 'switching source modes must preserve every hidden loader setting');
    assert.deepEqual(ui.node.widgets.map(widget => widget.name), widgetOrder, 'visibility changes must not add or reorder serialized widgets');
});

test('Model Studio labels native automatic dtype and passes every native option through unchanged', async t => {
    const nativeChoices = ['default', 'fp8_e4m3fn', 'fp8_e4m3fn_fast', 'fp8_e5m2', 'future_native_dtype'];
    const ui = await harness(t, async () => snapshot(false), { choices: { weight_dtype: nativeChoices } });
    const control = ui.panel.controls.get('weight_dtype').control;
    assert.deepEqual(control._awiwValues, nativeChoices);
    assert.deepEqual([...control.options].map(option => option.textContent), ['Auto (ComfyUI)', ...nativeChoices.slice(1)]);
    assert.equal(ui.widget('weight_dtype').value, 'default', 'the display label must not change the serialized native default');
    for (const value of nativeChoices) {
        control.value = String(nativeChoices.indexOf(value));
        control.dispatchEvent(new window.Event('change'));
        assert.equal(ui.widget('weight_dtype').value, value);
        assert.equal(ui.values().weight_dtype, value);
    }
    assert.deepEqual(ui.widget('weight_dtype').options.values, nativeChoices, 'the UI must not replace or filter ComfyUI dtype options');
    const help = ui.panel.root.querySelector('.awiw-model-v3-advanced-section .awiw-v3-panel__section-note').textContent;
    assert.match(help, /ComfyUI's native loader policy/);
    assert.match(help, /ComfyUI detects file quantization/);
    assert.match(help, /FP8 fast is a manual runtime preference and is not always faster/);
});

test('Model Studio keeps a saved future dtype when current native choices do not yet list it', async t => {
    const nativeChoices = ['default', 'fp8_e4m3fn'];
    const ui = await harness(t, async () => snapshot(false), {
        settings: { weight_dtype: 'saved_future_dtype' }, choices: { weight_dtype: nativeChoices },
    });
    const control = ui.panel.controls.get('weight_dtype').control;
    assert.equal(control.options[control.selectedIndex].textContent, 'saved_future_dtype');
    ui.panel.sync();
    assert.equal(ui.values().weight_dtype, 'saved_future_dtype');
    assert.deepEqual(ui.widget('weight_dtype').options.values, nativeChoices);
});
