import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const reselectProperty = 'awiw_upscale_studio_reselect_required';
const removedModel = 'External SeedVR2 removed - select a native model and VAE';
const model = 'seedvr2/model.safetensors', vae = 'seedvr2/vae.safetensors';
const settings = { core_model: model, core_vae: vae, scale_mode: '4x', custom_scale: 4,
    max_edge: 4096, steps: 1, cfg: 1, sampler_name: 'euler', scheduler: 'simple',
    color_correction: 'lab', tile_size: 1024, tile_overlap: 128, seed_value: 37 };
const removedControls = ['backend', 'external_model', 'external_vae', 'external_device',
    'external_offload_device', 'cache_model', 'blocks_to_swap', 'attention_mode'];
let harnessId = 0;

async function harness(t, { values = {}, properties = {}, nodeHooks = {}, serializeValue } = {}) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost:8188' });
    const saved = new Map();
    for (const name of ['document', 'window', 'CustomEvent', 'HTMLElement', 'getComputedStyle']) {
        saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, { configurable: true, writable: true,
            value: name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name] });
    }
    const graph = { _nodes: [], _nodes_by_id: {}, links: {},
        getNodeById(id) { return this._nodes_by_id[id]; }, change() {}, incrementVersion() {}, setDirtyCanvas() {} };
    const extensions = [], events = new Map();
    const app = { graph, canvas: { graph }, registerExtension(extension) { extensions.push(extension); } };
    const api = { addEventListener(name, callback) { const list = events.get(name) || []; list.push(callback); events.set(name, list); } };
    globalThis.__upscaleStudioUI = { app, api };
    const moduleUrl = new URL('../resources/awiw-comfy-nodes/web/UpscaleStudio/upscale_studio.js', import.meta.url);
    const source = fs.readFileSync(moduleUrl, 'utf8')
        .replace('import { app } from "/scripts/app.js";', 'const { app } = globalThis.__upscaleStudioUI;')
        .replace('import { api } from "/scripts/api.js";', 'const { api } = globalThis.__upscaleStudioUI;')
        .replace(/from "(\.\.?\/[^"\n]+)"/g, (_match, specifier) => `from ${JSON.stringify(new URL(specifier, moduleUrl).href)}`);
    const frontend = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}#${++harnessId}`);
    const initial = { ...settings, ...values };
    const choices = { core_model: [model, 'seedvr2/other-model.safetensors'], core_vae: [vae, 'seedvr2/other-vae.safetensors'],
        scale_mode: ['2x', '4x', 'custom'], sampler_name: ['euler', 'heun'], scheduler: ['simple', 'normal'],
        color_correction: ['lab', 'none'] };
    const node = { id: 3, type: frontend.NODE_ID, comfyClass: frontend.NODE_ID, graph,
        pos: [0, 0], size: [430, 360], properties: structuredClone(properties), mode: 0,
        inputs: [{ name: 'image', type: 'IMAGE', link: 21 }, { name: 'seed', type: 'INT', link: null }], outputs: [],
        widgets: Object.entries(initial).map(([name, value]) => ({ name, value, type: choices[name] ? 'combo' : 'number',
            options: choices[name] ? { values: choices[name] } : { min: name === 'custom_scale' ? 1 : 0,
                max: name === 'custom_scale' ? 8 : name === 'seed_value' ? 1125899906842624 : 32768, step: 1 } })),
        setDirtyCanvas() {}, setSize(size) { this.size = [...size]; },
        addDOMWidget(name, type, element, options) {
            const widget = { name, type, element, options, node: this,
                computeLayoutSize() { return { minHeight: 0, maxHeight: Infinity, minWidth: 0 }; } };
            this.widgets.push(widget); return widget;
        }, ...nodeHooks };
    if (serializeValue) for (const widget of node.widgets) {
        if (widget.name === 'core_model' || widget.name === 'core_vae') widget.serializeValue = serializeValue;
    }
    const image = { id: 1, type: 'Anythingwhatiwant_VAEDecodeStudio', comfyClass: 'Anythingwhatiwant_VAEDecodeStudio',
        graph, mode: 0, inputs: [], widgets: [], outputs: [{ name: 'image', type: 'IMAGE', links: [21] }] };
    graph._nodes = [image, node]; graph._nodes_by_id = { 1: image, 3: node };
    graph.links[21] = { id: 21, origin_id: 1, origin_slot: 0, target_id: 3, target_slot: 0, type: 'IMAGE' };
    const panel = frontend.installPreviewPanel(node);
    document.body.append(panel.root);
    t.after(() => {
        panel.dispose(); dom.window.close(); delete globalThis.__upscaleStudioUI;
        for (const [name, descriptor] of saved) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name];
        }
    });
    await setImmediate();
    return { frontend, node, panel, state: frontend.getUpscaleStudioV3State(node), extensions,
        widget: name => node.widgets.find(widget => widget.name === name),
        emit(name, output, detail = {}) {
            for (const callback of events.get(name) || []) callback({ detail: { node: node.id, prompt_id: 'upscale-1', output, ...detail } });
        } };
}

const execution = (overrides = {}) => ({ ui: { upscale_studio_status: [{ status: 'prepared', backend: 'core',
    model, vae, attention: 'ComfyUI global setting', scale_mode: '4x', requested_scale: 4, effective_scale: 3,
    max_edge: 4096, input_size: '512 x 512', target_size: '1536 x 1536', actual_seed: 1125899906842601,
    backend_seed: 17, seed_source: 'local', ...overrides }] } });

test('Upscale Studio offers only native models and keeps scale, sampler, tile and seed controls usable', async t => {
    const { node, panel, state, widget } = await harness(t);
    assert.deepEqual(node.widgets.filter(widget => Object.hasOwn(settings, widget.name)).map(widget => widget.name), Object.keys(settings));
    for (const name of removedControls) assert.equal(panel.controls.has(name), false, name);
    for (const name of ['core_model', 'core_vae']) assert.ok(panel.primary.contains(panel.controls.get(name).wrapper));
    for (const name of ['steps', 'cfg', 'sampler_name', 'scheduler', 'color_correction', 'tile_size', 'tile_overlap', 'seed_value']) {
        assert.ok(panel.controls.has(name), name);
        assert.equal(panel.controls.get(name).wrapper.closest('section').hidden, false, name);
    }
    assert.equal(panel.details.hidden, false);
    assert.doesNotMatch(panel.root.textContent, /External engine|External tuning|compatible External fallback|ATTENTION REQUEST/);
    state.scaleRail.buttons.get('custom').click();
    state.scaleRail.customInput.value = '9'; state.scaleRail.customInput.dispatchEvent(new window.Event('change'));
    state.scaleRail.maxEdgeInput.value = '-1'; state.scaleRail.maxEdgeInput.dispatchEvent(new window.Event('change'));
    assert.equal(widget('scale_mode').value, 'custom'); assert.equal(widget('custom_scale').value, 8); assert.equal(widget('max_edge').value, 0);
    for (const [name, value] of [['steps', 2], ['cfg', 1.2], ['sampler_name', 'heun'], ['scheduler', 'normal'], ['tile_size', 512], ['tile_overlap', 64], ['seed_value', 91]]) {
        assert.equal(panel.writeControl(name, value), true); assert.equal(widget(name).value, value);
    }
});

test('Auto VAE disables only overlap and retains manual settings in the same widget order', async t => {
    const { node, panel, widget } = await harness(t, { values: { tile_size: 0, tile_overlap: 96 } });
    const tile = panel.controls.get('tile_size'), overlap = panel.controls.get('tile_overlap');
    assert.equal(tile.label.textContent, 'VAE tile size');
    assert.equal(tile.hint.textContent, '0 = Auto');
    assert.equal(overlap.control.disabled, true);
    assert.equal(overlap.hint.textContent, 'Ignored in Auto');
    assert.match(panel.overviewRoot.textContent, /VAE Auto · ComfyUI memory handling/);
    assert.equal(widget('tile_overlap').value, 96);
    panel.writeControl('tile_size', 512);
    assert.equal(overlap.control.disabled, false);
    assert.equal(overlap.hint.textContent, 'Manual tiles only');
    assert.match(panel.overviewRoot.textContent, /VAE manual tiles/);
    assert.equal(widget('tile_overlap').value, 96, 'Auto does not overwrite the saved manual overlap');
    panel.writeControl('tile_size', 1);
    assert.equal(widget('tile_size').value, 64, 'a positive manual tile is at least 64px');
    panel.writeControl('tile_size', 0);
    assert.equal(overlap.control.disabled, true);
    assert.deepEqual(node.widgets.filter(item => Object.hasOwn(settings, item.name)).map(item => item.name), Object.keys(settings));
});

test('removed External workflows stay visibly blocked until both installed native choices are explicitly selected', async t => {
    const legacy = { external_model: 'old.gguf', external_vae: 'old-vae.safetensors', cache_model: true };
    const { node, panel, state, widget } = await harness(t, { values: { core_model: removedModel, core_vae: removedModel },
        properties: { [reselectProperty]: true, awiw_upscale_studio_legacy_external_settings: legacy } });
    const notice = panel.primary.querySelector('[role="alert"]');
    assert.equal(notice.hidden, false); assert.match(notice.textContent, /External SeedVR2 support was removed/);
    assert.match(panel.overviewRoot.textContent, /RESELECT MODELS/);
    node.onExecuted(execution()); assert.equal(state.lastExecution, null, 'a late result cannot clear the migration warning');
    panel.writeControl('core_model', model);
    assert.equal(node.properties[reselectProperty], true); assert.equal(notice.hidden, false);
    panel.writeControl('core_vae', 'uninstalled.safetensors');
    assert.equal(node.properties[reselectProperty], true, 'an arbitrary filename does not confirm an installed choice');
    panel.writeControl('core_vae', vae);
    assert.equal(node.properties[reselectProperty], undefined); assert.equal(notice.hidden, true);
    assert.deepEqual(node.properties.awiw_upscale_studio_legacy_external_settings, legacy);
    assert.equal(widget('core_model').value, model); assert.equal(widget('core_vae').value, vae);
    assert.doesNotMatch(panel.overviewRoot.textContent, /RESELECT MODELS/);
});

for (const name of ['core_model', 'core_vae']) test(`the removed ${name} sentinel remains visible even if workflow properties were dropped`, async t => {
    const { panel, node, state } = await harness(t, { values: { [name]: removedModel } });
    assert.equal(panel.primary.querySelector('[role="alert"]').hidden, false);
    assert.match(panel.overviewRoot.textContent, /RESELECT MODELS/);
    node.onExecuted(execution()); assert.equal(state.lastExecution, null);
    panel.writeControl(name, settings[name]);
    assert.equal(panel.primary.querySelector('[role="alert"]').hidden, true);
});

test('combo normalization cannot confirm removed workflows or serialize a runnable default-only prompt', async t => {
    const { node, panel, widget } = await harness(t, { properties: { [reselectProperty]: true } });
    assert.equal(panel.primary.querySelector('[role="alert"]').hidden, false);
    node.onWidgetChanged('core_model', model, removedModel);
    node.onWidgetChanged('core_vae', vae, removedModel);
    assert.equal(node.properties[reselectProperty], true, 'programmatic widget changes are not explicit model selection');
    for (const name of ['core_model', 'core_vae']) assert.equal(panel.controls.get(name).control.selectedOptions[0].textContent, removedModel);
    assert.equal(await widget('core_model').serializeValue(), removedModel);
    assert.equal(await widget('core_vae').serializeValue(), removedModel, 'API prompts remain blocked without extra workflow');
    const serialized = { widgets_values: Object.values(settings), properties: {} };
    node.onSerialize(serialized);
    assert.deepEqual(serialized.widgets_values.slice(0, 2), [removedModel, removedModel]);
    assert.equal(serialized.properties[reselectProperty], true);
    assert.deepEqual(serialized.widgets_values.slice(2), Object.values(settings).slice(2));
    node.onConfigure({ properties: { [reselectProperty]: true } });
    assert.equal(widget('core_model').value, removedModel); assert.equal(widget('core_vae').value, removedModel);
    panel.writeControl('core_model', model); panel.writeControl('core_vae', vae);
    assert.equal(node.properties[reselectProperty], undefined);
    assert.equal(await widget('core_model').serializeValue(), model); assert.equal(await widget('core_vae').serializeValue(), vae);
});

test('single-choice installed models can be explicitly reselected after native combo normalization', async t => {
    const { node, panel, widget } = await harness(t, { properties: { [reselectProperty]: true } });
    for (const name of ['core_model', 'core_vae']) {
        widget(name).options.values = [settings[name]];
    }
    panel.sync();
    for (const name of ['core_model', 'core_vae']) {
        const select = panel.controls.get(name).control;
        assert.equal(select.selectedOptions[0].textContent, removedModel);
        select.value = '0'; select.dispatchEvent(new window.Event('change'));
        if (name === 'core_model') assert.equal(node.properties[reselectProperty], true);
    }
    assert.equal(node.properties[reselectProperty], undefined);
    assert.equal(panel.primary.querySelector('[role="alert"]').hidden, true);
});

test('the reselection guards retain existing node hooks and asynchronous model serializers', async t => {
    const calls = [];
    const { node, panel, widget } = await harness(t, { properties: { [reselectProperty]: true },
        nodeHooks: {
            onSerialize(info) { calls.push('serialize'); info.previousHook = true; return 'serialize-result'; },
            onConfigure() { calls.push('configure'); return 'configure-result'; },
        },
        serializeValue: async function (argument) { calls.push([this.name, argument]); return this.value; } });
    const info = { widgets_values: Object.values(settings), properties: {} };
    assert.equal(node.onSerialize(info), 'serialize-result'); assert.equal(info.previousHook, true);
    assert.equal(node.onConfigure({ properties: { [reselectProperty]: true } }), 'configure-result');
    assert.equal(await widget('core_model').serializeValue('blocked'), removedModel);
    panel.writeControl('core_model', model); panel.writeControl('core_vae', vae);
    assert.equal(await widget('core_model').serializeValue('active'), model);
    assert.deepEqual(calls, ['serialize', 'configure', ['core_model', 'active']]);
});

test('native completion retains edge limiting and full seed while old External results are ignored', async t => {
    const { node, panel, state, frontend, emit } = await harness(t);
    const native = execution();
    assert.equal(frontend.parseExecution(execution({ backend: 'external' })), null);
    node.onExecuted(execution({ backend: 'external' })); assert.equal(state.lastExecution, null);
    emit('executed', native);
    assert.equal(state.lastExecution, null, 'expanded graph is not complete when its UI payload is published');
    emit('execution_success'); assert.equal(state.lastExecution.actualSeed, 1125899906842601);
    assert.match(panel.overviewRoot.textContent, /UPSCALED · COMFY CORE/);
    assert.match(panel.overviewRoot.textContent, /EDGE LIMITED/); assert.match(panel.overviewRoot.textContent, /1536 x 1536/);
    assert.match(panel.overviewRoot.textContent, /1125899906842601/);
    assert.doesNotMatch(panel.overviewRoot.textContent, /External backend seed|ATTENTION REQUEST|UPSCALED · EXTERNAL/);
    panel.writeWidget('tile_size', 512); assert.equal(state.lastExecution, null);
});

test('native large safe seeds retain exact telemetry while unsafe or absent seeds remain unknown', async t => {
    const { frontend, node, panel, state, emit } = await harness(t);
    const seed = 2 ** 50 + 17;
    emit('executed', execution({ actual_seed: seed }));
    emit('execution_success');
    assert.equal(state.lastExecution.actualSeed, seed);
    assert.match(panel.overviewRoot.textContent, new RegExp(String(seed)));
    assert.equal(node.properties.awiw_v3_last_seed.value, seed);
    for (const value of [null, undefined, Number.MAX_SAFE_INTEGER + 1, '9007199254740993']) {
        assert.equal(frontend.parseExecution(execution({ actual_seed: value })).actualSeed, null);
    }
    emit('executed', execution({ actual_seed: Number.MAX_SAFE_INTEGER + 1 }));
    emit('execution_success');
    assert.equal(node.properties.awiw_v3_last_seed, undefined);
    assert.doesNotMatch(panel.overviewRoot.textContent, new RegExp(String(seed)));
});

test('prepared graph information becomes DONE only after its own successful prompt', async t => {
    const { node, state, panel, emit, frontend } = await harness(t);
    emit('execution_start');
    emit('executing');
    node.onExecuted(execution({ vae_mode: 'auto' }));
    emit('executed', execution({ vae_mode: 'auto' }));
    emit('executing', undefined, { node: '3.0.0.vae_decode', display_node: node.id });
    assert.equal(state.running, true);
    assert.equal(state.lastExecution, null);
    assert.equal(state.pendingExecution.vaeMode, 'auto');
    assert.doesNotMatch(panel.overviewRoot.textContent, /UPSCALED|DONE|1125899906842601/);
    emit('execution_success', undefined, { prompt_id: 'another-prompt' });
    emit('execution_success', undefined, { prompt_id: undefined });
    assert.equal(state.running, true, 'unrelated or unscoped termination cannot complete this prompt');
    emit('execution_success');
    assert.equal(state.running, false);
    assert.equal(state.pendingExecution, null);
    assert.equal(state.lastExecution.status, 'complete');
    assert.match(panel.overviewRoot.textContent, /UPSCALED · COMFY CORE/);
    assert.match(panel.overviewRoot.textContent, /VAE Auto · ComfyUI memory handling/);
    assert.equal(frontend.parseExecution(execution()).vaeMode, '', 'legacy results need no invented VAE mode');
});

for (const [eventName, badge] of [['execution_error', 'FAILED'], ['execution_interrupted', 'CANCELLED']]) {
    test(`expanded graph ${eventName} cannot leave a misleading completed result`, async t => {
        const { node, state, panel, emit } = await harness(t);
        emit('execution_start');
        emit('executed', execution({ status: 'complete' }));
        emit('executing', undefined, { node: '3.0.0.sampler', display_node: node.id });
        emit(eventName, undefined, { node_id: '3.0.0.sampler' });
        assert.equal(state.running, false);
        assert.equal(state.pendingExecution, null);
        assert.equal(state.lastExecution, null);
        assert.match(panel.overviewRoot.textContent, new RegExp(badge));
        assert.doesNotMatch(panel.overviewRoot.textContent, /UPSCALED|DONE|1125899906842601/);
        emit('execution_success');
        assert.match(panel.overviewRoot.textContent, new RegExp(badge), 'late success cannot revive a failed or interrupted run');
        panel.writeWidget('tile_size', 512);
        assert.equal(state.executionFailure, '');
    });
}

test('cached prepared results still need success and an unfinished previous prompt cannot finish a new run', async t => {
    const { state, panel, emit } = await harness(t);
    emit('execution_start');
    emit('executed', execution({ vae_mode: 'tiled' }));
    emit('execution_start', undefined, { prompt_id: 'upscale-2' });
    emit('execution_success');
    emit('executed', execution(), { prompt_id: 'upscale-1' });
    assert.equal(state.lastExecution, null);
    assert.equal(state.pendingExecution, null);
    emit('executed', execution({ vae_mode: 'tiled' }), { prompt_id: 'upscale-2' });
    assert.equal(state.running, true);
    assert.equal(state.lastExecution, null);
    emit('execution_success', undefined, { prompt_id: 'upscale-2' });
    assert.match(panel.overviewRoot.textContent, /VAE manual tiles/);
    assert.equal(state.lastExecution.status, 'complete');
    emit('execution_start', undefined, { prompt_id: 'unrelated-workflow' });
    emit('execution_success', undefined, { prompt_id: 'unrelated-workflow' });
    assert.equal(state.lastExecution.status, 'complete', 'a workflow without this node preserves its previous completed result');
});
