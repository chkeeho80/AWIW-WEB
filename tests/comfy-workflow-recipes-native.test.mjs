import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildRecipe, listRecipes, resolveUpscaleTarget } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_recipes.js';
import { patchWirelessInputs } from '../resources/awiw-comfy-nodes/web/_awiw_core/wireless_autolink.js';
import { createWorkflowTemplates } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_open.js';
import { workflowUpscaleDimensions } from '../src/comfy-workflow-resolution.js';
import { imageFixtureSnapshot } from './helpers/comfy-image-fixture.mjs';

const contract = JSON.parse(fs.readFileSync(new URL('../resources/awiw-comfy-nodes/contracts/awiw_contracts.json', import.meta.url)));
const schemas = new Map(contract.features.flatMap(feature => feature.nodes ?? []).map(node => [node.id, node]));
schemas.set('ModelSamplingAuraFlow', {
    display_name: 'ModelSamplingAuraFlow', inputs: { required: { model: 'MODEL', shift: 'FLOAT' }, optional: {}, socketless: ['shift'] },
    outputs: { names: ['MODEL'], types: ['MODEL'] },
});
const processingSchemas = {};
// Optional processor controls stand in for installed native defaults. The
// independent contract supplies the control names; the builder must preserve
// every default it does not intentionally select.
const snapshot = () => ({
    profiles: [{
        id: 'builtin:krea2', name: 'Krea2', status: 'ready',
        components: {
            model: { status: 'ready', resolved: 'models/krea2_turbo_bf16.safetensors', candidates: ['models/krea2_turbo_bf16.safetensors'] },
            encoders: [{ status: 'ready', resolved: 'encoders/qwen3vl_4b_bf16.safetensors', candidates: ['encoders/qwen3vl_4b_bf16.safetensors'] }],
            vae: { status: 'ready', resolved: 'vae/qwen_image_vae.safetensors', candidates: ['vae/qwen_image_vae.safetensors'] },
        },
        suggested_settings: { source_kind: 'diffusion', diffusion_name: 'models/krea2_turbo_bf16.safetensors', secondary_diffusion_name: '', clip_mode: 'single', clip_type: 'krea2', encoder_names: ['encoders/qwen3vl_4b_bf16.safetensors'], vae_mode: 'external', vae_name: 'vae/qwen_image_vae.safetensors' },
    }],
});

// Test factory is driven by the pack's independently maintained native schema
// contract rather than duplicating the recipe's widget names and socket types.
function nodeFactory(type) {
    const schema = schemas.get(type);
    if (!schema) return null;
    const controls = schema.inputs.socketless ?? [];
    const types = { ...schema.inputs.required, ...schema.inputs.optional };
    return {
        type, comfyClass: type, title: schema.display_name, id: -1, mode: 0,
        properties: { 'Node name for S&R': type },
        size: [300, 200], pos: [0, 0],
        widgets: controls.map(name => {
            const definition = processingSchemas[type]?.input?.required?.[name] ?? processingSchemas[type]?.input?.optional?.[name];
            return { name, value: definition ? (definition[1]?.default ?? definition[1]?.options?.[0] ?? 'UNSET') : /_(ImageRefiner|UpscaleStudio)$/.test(type) ? (name === 'scale_mode' ? '4x' : 'NATIVE_DEFAULT') : 'UNSET',
                options: definition?.[1]?.options ? { values: definition[1].options } : {} };
        }),
        inputs: Object.entries(types).filter(([name]) => !controls.includes(name)).map(([name, kind]) => ({ name, type: typeof kind === 'string' ? kind : 'COMBO', link: null })),
        outputs: (schema.outputs.names ?? []).map((name, index) => ({ name, type: schema.outputs.types[index], links: [] })),
        setSize(size) { this.size = size; },
        serialize() { return JSON.parse(JSON.stringify({ id: this.id, type, pos: this.pos, size: this.size, order: this.order, mode: this.mode, properties: this.properties, inputs: this.inputs, outputs: this.outputs, widgets_values: this.widgets.map(widget => widget.value) })); },
        onRemoved() { this.removed = (this.removed ?? 0) + 1; },
    };
}
function build(options = {}) { return buildRecipe({ recipeId: 'krea2-turbo', snapshot: snapshot(), createNode: nodeFactory, ...options }); }
function value(node, name) { return node.widgets.find(widget => widget.name === name)?.value; }
function nodeOf(recipe, name) { return recipe.nodes.find(node => node.type === `Anythingwhatiwant_${name}`); }
function queueFor(recipe) {
    const queue = {
        workflow: structuredClone(recipe.workflow),
        output: Object.fromEntries(recipe.nodes.map(node => [String(node.id), {
            class_type: node.type,
            inputs: Object.fromEntries(node.widgets.filter(widget => widget.name !== 'control_after_generate').map(widget => [widget.name, widget.value])),
        }])),
    };
    for (const [, source, slot, target, inputIndex] of recipe.workflow.links) {
        const node = recipe.workflow.nodes.find(node => node.id === target);
        queue.output[String(target)].inputs[node.inputs[inputIndex].name] = [String(source), slot];
    }
    return queue;
}

test('native shared builder keeps default presets and serializes explicit manual component overrides', () => {
    const source = snapshot();
    source.assets = { diffusion_models: ['models/krea2_turbo_bf16.safetensors', 'custom/user-model.safetensors'],
        text_encoders: ['encoders/qwen3vl_4b_bf16.safetensors', 'custom/user-encoder.safetensors'],
        vae: ['vae/qwen_image_vae.safetensors', 'custom/user-vae.safetensors'] };
    assert.equal(value(nodeOf(build({ snapshot: source }), 'ModelStudio'), 'preset_id'), 'builtin:krea2');
    const recipe = build({ snapshot: source, modelName: 'custom/user-model.safetensors',
        clipName1: 'custom/user-encoder.safetensors', vaeName: 'custom/user-vae.safetensors' });
    const model = nodeOf(recipe, 'ModelStudio');
    assert.equal(value(model, 'preset_id'), 'manual');
    assert.equal(value(model, 'diffusion_name'), 'custom/user-model.safetensors');
    assert.equal(value(model, 'clip_name1'), 'custom/user-encoder.safetensors');
    assert.equal(value(model, 'vae_name'), 'custom/user-vae.safetensors');
    assert.equal(value(model, 'clip_mode'), 'single'); assert.equal(value(model, 'clip_type'), 'krea2');
    const queue = queueFor(recipe); assert.equal(patchWirelessInputs(queue).ambiguities.length, 0);
    assert.deepEqual(queue.output[String(model.id)].inputs.diffusion_name, recipe.workflow.extra.awiw_template.modelName);
    assert.deepEqual(recipe.workflow.extra.awiw_template.components.map(component => component.name),
        ['custom/user-model.safetensors', 'custom/user-encoder.safetensors', 'custom/user-vae.safetensors']);
});

test('native default template remains unavailable without its files while complete explicit manual selection can build', () => {
    const source = { profiles: [], assets: { diffusion_models: ['custom/user-model.safetensors'],
        text_encoders: ['custom/user-encoder.safetensors'], vae: ['custom/user-vae.safetensors'] } };
    const recipe = listRecipes(source)[0];
    assert.equal(recipe.available, false); assert.equal(recipe.manualReady, true); assert.equal(recipe.setupRequired, true);
    assert.throws(() => build({ snapshot: source }), { code: 'recipe_unavailable' });
    const result = build({ snapshot: source, modelName: source.assets.diffusion_models[0],
        clipName1: source.assets.text_encoders[0], vaeName: source.assets.vae[0] });
    assert.equal(value(nodeOf(result, 'ModelStudio'), 'preset_id'), 'manual');
});

test('native canvas recipes keep shift modifiers connected between LoRA, sampling and refinement', () => {
    for (const [recipeId, shift] of [['qwen-image', 3.1], ['z-image-base', 3], ['z-image-turbo', 3]]) {
        const recipe = build({ recipeId, snapshot: imageFixtureSnapshot(), useRefiner: true });
        const modifier = recipe.nodes.find(node => node.type === 'ModelSamplingAuraFlow');
        assert.equal(value(modifier, 'shift'), shift);
        assert.equal(recipe.workflow.links.length, 3);
        assert.equal(recipe.workflow.last_link_id, 3);
        const queue = queueFor(recipe);
        assert.equal(patchWirelessInputs(queue).ambiguities.length, 0);
        const input = (name, field) => queue.output[String(nodeOf(recipe, name).id)].inputs[field];
        assert.deepEqual(queue.output[String(modifier.id)].inputs.model, [String(nodeOf(recipe, 'LoRAStudio').id), 0]);
        assert.deepEqual(input('SamplerStudio', 'model'), [String(modifier.id), 0]);
        assert.deepEqual(input('ImageRefiner', 'model'), [String(modifier.id), 0]);
        assert.deepEqual(input('GenerationArchive', 'images'), [String(nodeOf(recipe, 'ImageRefiner').id), 0]);
        for (const node of recipe.nodes.filter(node => node.id !== modifier.id)) {
            const separateX = node.pos[0] + node.size[0] <= modifier.pos[0] || modifier.pos[0] + modifier.size[0] <= node.pos[0];
            const separateY = node.pos[1] + node.size[1] <= modifier.pos[1] || modifier.pos[1] + modifier.size[1] <= node.pos[1];
            assert.ok(separateX || separateY, `model modifier overlaps ${node.type}`);
        }
    }
});

test('ready catalog describes resolved dependencies and saved output without mutating source', () => {
    const source = snapshot();
    const before = JSON.stringify(source);
    const [item] = listRecipes(source);
    assert.equal(item.available, true);
    assert.equal(item.nodeCount, 9);
    assert.ok(item.nodeTypes.includes('Anythingwhatiwant_LoRAStudio'));
    assert.ok(item.nodeTypes.includes('Anythingwhatiwant_SeedMemory'));
    assert.equal(item.optionalMultilineText, true);
    assert.equal(item.optionalRefiner, true);
    assert.equal(item.optionalUpscale, true);
    assert.equal(item.settingsVersion, 1);
    assert.equal(item.output, 'saved');
    assert.equal(item.components[0].name, 'models/krea2_turbo_bf16.safetensors');
    item.components[0].candidates.push('extra');
    assert.equal(JSON.stringify(source), before);
    assert.deepEqual(item.dimensions, { min: 512, max: 2048, step: 64 });
});

test('missing, duplicate, stale and incompatible loader settings never choose a filename', () => {
    assert.equal(listRecipes({})[0].available, false);
    for (const status of ['missing', 'ambiguous']) {
        const source = snapshot();
        source.profiles[0].status = status;
        source.profiles[0].components.model.status = status;
        source.profiles[0].components.model.resolved = null;
        const [item] = listRecipes(source);
        assert.equal(item.available, false);
        assert.match(item.reason, status === 'missing' ? /Missing diffusion model/ : /Multiple matches/);
        assert.throws(() => build({ snapshot: source }), { code: 'recipe_unavailable' });
    }
    for (const patch of [{ diffusion_name: 'another.safetensors' }, { clip_type: 'flux' }, { secondary_diffusion_name: 'secondary.safetensors' }]) {
        const source = snapshot();
        Object.assign(source.profiles[0].suggested_settings, patch);
        assert.equal(listRecipes(source)[0].available, false);
    }
});

test('build serializes exact portable model snapshot and official sampler settings', () => {
    const source = snapshot();
    const recipe = build({ snapshot: source, width: 832, height: 1216, prompt: '한글\nA quiet forest 🍃' });
    assert.match(recipe.workflow.id, /^[0-9a-f-]{36}$/);
    assert.equal(recipe.id, recipe.workflow.id);
    assert.notEqual(recipe.id, build().id);
    assert.equal(recipe.nodes.length, 9);
    assert.deepEqual(recipe.workflow.links, []);
    assert.equal(value(recipe.nodes[0], 'diffusion_name'), source.profiles[0].suggested_settings.diffusion_name);
    assert.equal(value(recipe.nodes[0], 'clip_name1'), source.profiles[0].suggested_settings.encoder_names[0]);
    assert.equal(nodeOf(recipe, 'MultilineText'), undefined);
    const lora = nodeOf(recipe, 'LoRAStudio');
    assert.equal(lora.id, 2);
    assert.deepEqual(['lora_name', 'strength_model', 'strength_clip', 'lora_stack_json', 'trigger_mode'].map(name => value(lora, name)), [
        '__awiw_no_lora_selected__', 0, 0, '{"version":1,"rows":[]}', 'all',
    ]);
    assert.deepEqual(recipe.workflow.nodes[1].widgets_values, lora.widgets.map(widget => widget.value));
    assert.equal(value(nodeOf(recipe, 'PromptEncoder'), 'positive_prompt'), '한글\nA quiet forest 🍃');
    assert.equal(value(nodeOf(recipe, 'PromptEncoder'), 'generator_enabled'), false);
    assert.equal(value(nodeOf(recipe, 'PromptEncoder'), 'negative_mode'), 'zero_out');
    assert.equal(value(nodeOf(recipe, 'EmptyLatentStudio'), 'mode'), 'sampler_auto');
    assert.equal(value(nodeOf(recipe, 'EmptyLatentStudio'), 'manual_width'), 832);
    assert.equal(value(nodeOf(recipe, 'EmptyLatentStudio'), 'manual_height'), 1216);
    assert.equal(value(nodeOf(recipe, 'SamplerStudio'), 'mode'), 'preset');
    assert.deepEqual(['steps','cfg','sampler_name','scheduler','denoise'].map(name => value(nodeOf(recipe, 'SamplerStudio'), name)), [8, 1, 'euler', 'simple', 1]);
    const seed = nodeOf(recipe, 'SeedMemory');
    assert.equal(seed.id, 9, 'appending Seed Memory preserves the existing recipe node IDs');
    assert.deepEqual(seed.widgets.map(widget => [widget.name, widget.value]), [['mode', 'FIXED'], ['seed', 0]]);
    assert.deepEqual(recipe.workflow.nodes.find(node => node.id === seed.id).widgets_values, ['FIXED', 0]);
    assert.equal(value(nodeOf(recipe, 'GenerationArchive'), 'save_workflow'), true);
    assert.equal(value(nodeOf(recipe, 'GenerationArchive'), 'image_format'), 'png');
    assert.match(value(nodeOf(recipe, 'GenerationArchive'), 'filename_prefix'), /^AWIW\/Krea2\//);
    source.profiles[0].suggested_settings.diffusion_name = 'changed';
    assert.equal(recipe.workflow.nodes[0].widgets_values[3], 'models/krea2_turbo_bf16.safetensors');
    for (const node of recipe.nodes) {
        assert.ok(node.widgets.every(widget => widget.value !== 'UNSET'), `${node.type} has a missing execution value`);
        assert.equal(node.properties.awiw_wireless_sources, undefined);
    }
});

test('real wireless queue compiler connects the empty default LoRA, fixed seed, generated pipeline and archive metadata', () => {
    const recipe = build();
    const queue = queueFor(recipe);
    const result = patchWirelessInputs(queue);
    assert.equal(result.ambiguities.length, 0);
    const expected = {
        '2': { model: ['1',0], clip: ['1',1] },
        '3': { clip: ['2',1], lora_prompt: ['2',2] },
        '5': { model: ['2',0], positive: ['3',0], negative: ['3',1], latent_image: ['4',0], seed: ['9',0] },
        '6': { samples: ['5',0], vae: ['1',2] },
        '7': { images: ['6',0] },
        '8': { images: ['6',0], positive_prompt: ['3',2], negative_prompt: ['3',3] },
    };
    for (const [id, links] of Object.entries(expected)) {
        for (const [input, link] of Object.entries(links)) assert.deepEqual(queue.output[id].inputs[input], link, `${id}.${input}`);
    }
    assert.equal(result.patched, 15);
    assert.deepEqual(queue.output['9'].inputs, { mode: 'FIXED', seed: 0 });
    assert.equal(queue.output['3'].inputs.positive_in, undefined);
    assert.deepEqual(JSON.parse(queue.output['2'].inputs.lora_stack_json), { version: 1, rows: [] });
    assert.deepEqual(queue.workflow, recipe.workflow, 'queue-time real links never change saved wireless canvas');
});

test('selecting a LoRA in the included Studio preserves automatic model, clip and trigger routing', () => {
    const recipe = build();
    const queue = queueFor(recipe);
    const selectedStack = { version: 1, rows: [{
        id: 'selected-lora', name: 'example.safetensors', enabled: true,
        strength_model: 0.7, strength_clip: 0.6,
        trigger_text: 'watercolor', selected_triggers: ['watercolor'],
    }] };
    Object.assign(queue.output['2'].inputs, {
        lora_name: 'example.safetensors', strength_model: 0.7, strength_clip: 0.6,
        lora_stack_json: JSON.stringify(selectedStack), trigger_mode: 'all',
    });
    const before = structuredClone(queue.workflow);
    const result = patchWirelessInputs(queue);
    assert.equal(result.ambiguities.length, 0);
    assert.equal(result.patched, 15);
    assert.deepEqual(queue.output['2'].inputs.model, ['1',0]);
    assert.deepEqual(queue.output['2'].inputs.clip, ['1',1]);
    assert.deepEqual(queue.output['5'].inputs.model, ['2',0]);
    assert.deepEqual(queue.output['3'].inputs.clip, ['2',1]);
    assert.deepEqual(queue.output['3'].inputs.lora_prompt, ['2',2]);
    assert.deepEqual(JSON.parse(queue.output['2'].inputs.lora_stack_json), selectedStack);
    assert.deepEqual(queue.workflow, before, 'queue routing must not rewrite the editable workflow');
});

test('optional Multiline Text supplies the prompt through the real wireless compiler', () => {
    const prompt = '선택한 텍스트 🌿';
    const recipe = build({ useMultilineText: true, prompt });
    assert.equal(recipe.nodes.length, 10);
    assert.equal(nodeOf(recipe, 'SeedMemory').id, 10);
    assert.equal(value(nodeOf(recipe, 'MultilineText'), 'text'), prompt);
    assert.equal(value(nodeOf(recipe, 'PromptEncoder'), 'positive_prompt'), '');
    assert.equal(value(nodeOf(recipe, 'PromptEncoder'), 'generator_enabled'), true);
    const queue = queueFor(recipe);
    const result = patchWirelessInputs(queue);
    assert.equal(result.ambiguities.length, 0);
    assert.equal(result.patched, 16);
    assert.deepEqual(queue.output['2'].inputs.model, ['1', 0]);
    assert.deepEqual(queue.output['4'].inputs.clip, ['2', 1]);
    assert.deepEqual(queue.output['4'].inputs.lora_prompt, ['2', 2]);
    assert.deepEqual(queue.output['4'].inputs.positive_in, ['3', 0]);
    assert.deepEqual(queue.output['6'].inputs.seed, ['10', 0]);
    assert.deepEqual(queue.output['10'].inputs, { mode: 'FIXED', seed: 0 });
    assert.deepEqual(queue.output['9'].inputs.positive_prompt, ['4', 2]);
});

test('adding a text node later cannot override a default local encoder prompt', () => {
    const recipe = build({ prompt: 'intended local prompt' });
    const queue = queueFor(recipe);
    const text = nodeFactory('Anythingwhatiwant_MultilineText'); text.id = 10;
    queue.workflow.nodes.push(text.serialize());
    queue.output['10'] = { class_type: text.type, inputs: { text: 'unrelated text' } };
    patchWirelessInputs(queue);
    assert.equal(queue.output['3'].inputs.positive_in, undefined);
    assert.equal(queue.output['3'].inputs.positive_prompt, 'intended local prompt');
    assert.deepEqual(queue.output['5'].inputs.seed, ['9', 0]);
});

test('template nodes have no overlapping bounds even with larger native node sizes', () => {
    const recipe = build({ createNode(type) { const node = nodeFactory(type); node.size = [580, 660]; return node; } });
    for (let i = 0; i < recipe.nodes.length; i++) {
        for (let j = i + 1; j < recipe.nodes.length; j++) {
            const a = recipe.nodes[i], b = recipe.nodes[j];
            const intersects = a.pos[0] < b.pos[0] + b.size[0] && a.pos[0] + a.size[0] > b.pos[0]
                && a.pos[1] < b.pos[1] + b.size[1] && a.pos[1] + a.size[1] > b.pos[1];
            assert.equal(intersects, false, `${a.type} overlaps ${b.type}`);
        }
    }
});

test('invalid inputs stop before creating nodes', () => {
    const createNode = () => { throw new Error('must not create nodes'); };
    for (const width of [0, 511, 513, 4096, NaN, '1024']) assert.throws(() => build({ width, createNode }), { code: 'invalid_dimensions' });
    for (const prompt of [null, {}, 'x'.repeat(262145)]) assert.throws(() => build({ prompt, createNode }), { code: 'invalid_prompt' });
    for (const useMultilineText of [null, 'false', 1]) assert.throws(() => build({ useMultilineText, createNode }), { code: 'invalid_option' });
    for (const option of ['useRefiner', 'useUpscale']) for (const value of [null, 'false', 1]) assert.throws(() => build({ [option]: value, createNode }), { code: 'invalid_option' });
    assert.throws(() => build({ recipeId: 'ideogram4', createNode }), { code: 'unknown_recipe' });
});

for (const useMultilineText of [false, true]) for (const useRefiner of [false, true]) for (const useUpscale of [false, true]) {
    if (!useRefiner && !useUpscale) continue;
    test(`advanced queue dependencies: text=${useMultilineText}, refiner=${useRefiner}, upscale=${useUpscale}`, () => {
        const recipe = build({ useMultilineText, useRefiner, useUpscale });
        assert.equal(recipe.nodes.length, 9 + Number(useMultilineText) + Number(useRefiner) + Number(useUpscale));
        assert.equal(recipe.nodes.filter(node => node.type.endsWith('_ImagePreview')).length, 1);
        assert.deepEqual(recipe.workflow.links, []);
        const queue = queueFor(recipe);
        const result = patchWirelessInputs(queue);
        assert.deepEqual(result.ambiguities, []);
        const input = (name, slot) => queue.output[nodeOf(recipe, name).id].inputs[slot];
        const output = (name) => [String(nodeOf(recipe, name).id), 0];
        assert.deepEqual(input('ImagePreview', 'images'), output('VAEDecodeStudio'));
        let source = 'ImagePreview';
        for (const name of ['ImageRefiner', 'UpscaleStudio']) {
            const node = nodeOf(recipe, name);
            if (!node) continue;
            assert.deepEqual(input(name, 'image'), output(source), 'processing waits for original Preview before starting');
            assert.deepEqual(input(name, 'seed'), output('SeedMemory'));
            assert.ok(node.widgets.every(widget => widget.value !== 'UNSET'), `${name} retains native defaults`);
            assert.ok(node.pos[0] > nodeOf(recipe, source).pos[0] + nodeOf(recipe, source).size[0]);
            source = name;
        }
        assert.deepEqual(input('GenerationArchive', 'images'), output(source));
        assert.equal(value(nodeOf(recipe, 'GenerationArchive'), 'primary_sampler_id'), 'auto');
        assert.ok(nodeOf(recipe, 'GenerationArchive').pos[0] > nodeOf(recipe, source).pos[0]);
        if (useRefiner) {
            assert.equal(value(nodeOf(recipe, 'ImageRefiner'), 'detail_mode'), 'polish');
            assert.equal(value(nodeOf(recipe, 'ImageRefiner'), 'refine_model_source'), 'source');
            assert.deepEqual(input('ImageRefiner', 'model'), output('LoRAStudio'));
            assert.deepEqual(input('ImageRefiner', 'positive'), output('PromptEncoder'));
        }
        if (useUpscale) {
            assert.equal(value(nodeOf(recipe, 'UpscaleStudio'), 'backend'), undefined);
            assert.equal(Object.hasOwn(queue.output[String(nodeOf(recipe, 'UpscaleStudio').id)].inputs, 'backend'), false);
            assert.equal(value(nodeOf(recipe, 'UpscaleStudio'), 'scale_mode'), 'custom');
            assert.equal(value(nodeOf(recipe, 'UpscaleStudio'), 'custom_scale'), 4);
            assert.equal(value(nodeOf(recipe, 'UpscaleStudio'), 'max_edge'), 4096);
        }
        assert.deepEqual(queue.workflow, recipe.workflow, 'queue compiler preserves editable image selections');
        // Detect cycles independently, including the preview/processor/save chain.
        const done = new Set(), visiting = new Set();
        const visit = id => {
            if (done.has(id)) return;
            assert.ok(!visiting.has(id), `dependency cycle at ${id}`);
            visiting.add(id);
            for (const link of Object.values(queue.output[id].inputs)) {
                if (Array.isArray(link) && link.length === 2 && queue.output[String(link[0])]) visit(String(link[0]));
            }
            visiting.delete(id); done.add(id);
        };
        for (const id of Object.keys(queue.output)) visit(id);
    });
}

test('missing node or schema controls clean up every detached panel; successful cleanup is idempotent', () => {
    for (const mode of ['missing', 'incompatible', 'serialization']) {
        const created = [];
        assert.throws(() => build({ createNode(type) {
            if (mode === 'missing' && type.endsWith('PromptEncoder')) return null;
            const node = nodeFactory(type); created.push(node);
            if (mode === 'incompatible' && type.endsWith('SamplerStudio')) node.widgets = [];
            if (mode === 'serialization' && type.endsWith('ImagePreview')) node.serialize = () => { throw new Error('serialization failed'); };
            return node;
        } }));
        for (const node of created) assert.equal(node.removed, 1);
    }
    const recipe = build();
    recipe.dispose(); recipe.dispose();
    assert.ok(recipe.nodes.every(node => node.removed === 1));
});

test('unsupported Comfy runtime combo values fail before an unusable workflow can open', () => {
    assert.throws(() => build({ createNode(type) {
        const node = nodeFactory(type);
        if (type.endsWith('ModelStudio')) node.widgets.find(widget => widget.name === 'clip_type').options = { values: ['stable_diffusion','flux'] };
        return node;
    } }), { code: 'incompatible_node' });
});

function checkpointSnapshot() {
    return { ...snapshot(), assets: { checkpoints: ['XL/model.safetensors', 'SD15/base.ckpt'], vae: ['vae/custom.safetensors'] },
        workflowOptions: { loras: ['styles/ink.safetensors'], samplers: ['euler', 'dpmpp_2m'], schedulers: ['normal', 'simple', 'karras'] } };
}
function checkpoint(options = {}) {
    return build({ recipeId: 'sdxl-checkpoint', snapshot: checkpointSnapshot(), modelName: 'XL/model.safetensors', ...options });
}

test('checkpoint families require an explicit choice and expose native inventory without guessing architecture', () => {
    const source = checkpointSnapshot();
    const recipes = listRecipes(source);
    assert.deepEqual(recipes.map(recipe => recipe.id), ['krea2-turbo', 'qwen-image-2.1', 'sd15-checkpoint', 'sdxl-checkpoint',
        'flux1-dev', 'flux3-image-klein', 'qwen-image', 'anima-base-v1', 'z-image-base', 'z-image-turbo']);
    for (const recipe of recipes.filter(recipe => recipe.modelSelection)) {
        assert.equal(recipe.available, true); assert.equal(recipe.modelSelection, true);
        assert.deepEqual(recipe.modelChoices, source.assets.checkpoints);
        assert.deepEqual(recipe.vaeChoices, source.assets.vae);
        assert.equal(recipe.supportsNegativePrompt, true);
        assert.equal(recipe.components.length, 0);
    }
    recipes.find(recipe => recipe.id === 'sd15-checkpoint').modelChoices.push('mutation');
    assert.equal(source.assets.checkpoints.length, 2);
    assert.throws(() => checkpoint({ modelName: '' }), { code: 'invalid_model' });
    assert.throws(() => checkpoint({ modelName: 'model.safetensors' }), { code: 'invalid_model' });
    assert.throws(() => checkpoint({ vaeName: 'not-installed.safetensors' }), { code: 'invalid_model' });
    assert.equal(listRecipes({ profiles: [] })[1].available, false);
});

for (const [recipeId, size, cfg] of [['sd15-checkpoint', 512, 8], ['sdxl-checkpoint', 1024, 7.5]]) {
    test(`${recipeId} builds embedded MODEL/CLIP/VAE with encoded negative conditioning and fixed family defaults`, () => {
        const recipe = checkpoint({ recipeId, prompt: 'positive 한글', negativePrompt: 'negative 🌙' });
        const model = nodeOf(recipe, 'ModelStudio');
        assert.deepEqual(['preset_id', 'source_kind', 'checkpoint_name', 'clip_mode', 'vae_mode', 'clip_type'].map(name => value(model, name)),
            ['manual', 'checkpoint', 'XL/model.safetensors', 'embedded', 'embedded', 'stable_diffusion']);
        assert.deepEqual(['positive_prompt', 'negative_prompt', 'negative_mode'].map(name => value(nodeOf(recipe, 'PromptEncoder'), name)),
            ['positive 한글', 'negative 🌙', 'normal']);
        assert.equal(value(nodeOf(recipe, 'EmptyLatentStudio'), 'manual_width'), size);
        assert.deepEqual(['steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'].map(name => value(nodeOf(recipe, 'SamplerStudio'), name)), [20, cfg, 'euler', 'normal', 1]);
        const queue = queueFor(recipe); const result = patchWirelessInputs(queue);
        assert.equal(result.ambiguities.length, 0); assert.equal(result.patched, 15);
        assert.deepEqual(queue.output['5'].inputs.model, ['2', 0]);
        assert.deepEqual(queue.output['5'].inputs.negative, ['3', 1]);
        assert.deepEqual(queue.output['6'].inputs.vae, ['1', 2]);
        assert.deepEqual(queue.output['8'].inputs.negative_prompt, ['3', 3]);
    });
}

test('metadata selections become concrete model, VAE, sampler, exact seed and LoRA stack values', () => {
    const input = { vaeName: 'vae/custom.safetensors', generation: { seed: 2 ** 50, steps: 32, cfg: 5.5, sampler: 'dpmpp_2m', scheduler: 'karras' },
        loras: [{ name: 'styles/ink.safetensors', strengthModel: 0.75, strengthClip: 0.5 }] };
    const before = structuredClone(input), recipe = checkpoint(input);
    assert.deepEqual(input, before);
    assert.equal(value(nodeOf(recipe, 'ModelStudio'), 'vae_mode'), 'external');
    assert.equal(value(nodeOf(recipe, 'ModelStudio'), 'vae_name'), input.vaeName);
    assert.equal(value(nodeOf(recipe, 'SeedMemory'), 'seed'), 2 ** 50);
    assert.equal(value(nodeOf(recipe, 'SamplerStudio'), 'seed_value'), 2 ** 50);
    assert.deepEqual(['mode', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'].map(name => value(nodeOf(recipe, 'SamplerStudio'), name)), ['custom', 32, 5.5, 'dpmpp_2m', 'karras', 1]);
    const stack = JSON.parse(value(nodeOf(recipe, 'LoRAStudio'), 'lora_stack_json'));
    assert.deepEqual(stack.rows.map(row => [row.name, row.strength_model, row.strength_clip]), [['styles/ink.safetensors', 0.75, 0.5]]);
    assert.equal(value(nodeOf(recipe, 'PromptEncoder'), 'lora_prompt_enabled'), false);
    const queue = queueFor(recipe); assert.equal(patchWirelessInputs(queue).ambiguities.length, 0);
    assert.equal(queue.output['3'].inputs.lora_prompt, undefined, 'restored prompt receives no additional tags or trigger words');
    assert.deepEqual(queue.output['3'].inputs.clip, ['2', 1], 'LoRA CLIP weights still apply');
    assert.deepEqual(queue.output['5'].inputs.model, ['2', 0], 'LoRA model weights still apply');
    assert.deepEqual(queue.output['5'].inputs.seed, ['9', 0]);
    assert.equal(queue.output['9'].inputs.seed, 2 ** 50);
    assert.deepEqual(queue.workflow, recipe.workflow);
});

test('LoRA prompt inclusion is an explicit editable flag with legacy inclusion as its default', () => {
    const ordinary = build();
    assert.equal(value(nodeOf(ordinary, 'PromptEncoder'), 'lora_prompt_enabled'), true);
    const restored = checkpoint({ loras: [{ name: 'styles/ink.safetensors' }] });
    const encoder = nodeOf(restored, 'PromptEncoder');
    const schema = schemas.get(encoder.type);
    assert.equal(schema.inputs.optional.lora_prompt_enabled, 'BOOLEAN');
    assert.equal(schema.inputs.socketless.at(-1), 'lora_prompt_enabled', 'existing widget positions remain unchanged');
    const queue = queueFor(restored); delete queue.output['3'].inputs.lora_prompt_enabled;
    patchWirelessInputs(queue);
    assert.deepEqual(queue.output['3'].inputs.lora_prompt, ['2', 2], 'old API prompts preserve automatic LoRA text');
    const enabled = queueFor(restored); enabled.output['3'].inputs.lora_prompt_enabled = true;
    patchWirelessInputs(enabled);
    assert.deepEqual(enabled.output['3'].inputs.lora_prompt, ['2', 2], 'user can explicitly include LoRA words and tags again');
});

for (const fields of [
    { generation: null }, { generation: [] }, { generation: { steps: undefined } }, { generation: { seed: Number.MAX_SAFE_INTEGER + 1 } },
    { generation: { seed: 2 ** 50 + 1 } }, { generation: { seed: -1 } }, { generation: { steps: 0 } }, { generation: { steps: 1001 } }, { generation: { cfg: Infinity } },
    { generation: { cfg: -1 } }, { generation: { sampler: 'unsupported' } }, { generation: { scheduler: 'unsupported' } },
    { generation: { denoise: 0.5 } }, { negativePrompt: null }, { negativePrompt: 'x'.repeat(262145) },
    { loras: null }, { loras: Array.from({ length: 65 }, () => ({ name: 'styles/ink.safetensors' })) },
    { loras: [{ name: 'missing' }] }, { loras: [{ name: 'styles/ink.safetensors', strengthModel: 21 }] },
    { loras: [{ name: 'styles/ink.safetensors', strengthClip: null }] }, { loras: [{ name: 'styles/ink.safetensors', strengthClip: NaN }] },
]) test(`invalid metadata selection stops before node creation: ${JSON.stringify(fields).slice(0, 100)}`, () => {
    let calls = 0;
    assert.throws(() => checkpoint({ ...fields, createNode(type) { calls++; return nodeFactory(type); } }));
    assert.equal(calls, 0);
});

test('Krea retains zeroed negatives and rejects incompatible imported negative/model overrides', () => {
    assert.throws(() => build({ negativePrompt: 'cannot be applied' }), { code: 'unsupported_negative' });
    assert.throws(() => build({ modelName: 'XL/model.safetensors' }), { code: 'invalid_model' });
    assert.equal(value(nodeOf(build(), 'PromptEncoder'), 'negative_mode'), 'zero_out');
});

for (const format of ['png', 'jpeg', 'webp']) for (const embedWorkflow of [false, true]) {
    test(`output ${format}, workflow=${embedWorkflow} survives serialization and native queue construction`, () => {
        const output = { format, quality: 87, pngCompression: 7, embedWorkflow };
        const recipe = build({ output });
        const archive = nodeOf(recipe, 'GenerationArchive');
        assert.deepEqual(['image_format', 'jpeg_quality', 'webp_quality', 'png_compress_level', 'save_workflow', 'save_parameters', 'webp_lossless'].map(name => value(archive, name)),
            [format, 87, 87, 7, embedWorkflow, true, false]);
        assert.deepEqual(recipe.settings.output, { ...output, subfolder: '' });
        assert.deepEqual(recipe.workflow.extra.awiw_template.output, { ...output, subfolder: '' });
        assert.deepEqual(recipe.workflow.nodes.find(node => node.id === archive.id).widgets_values, archive.widgets.map(widget => widget.value));
        const queue = queueFor(recipe); patchWirelessInputs(queue);
        assert.equal(queue.output[archive.id].inputs.image_format, format);
        assert.equal(queue.output[archive.id].inputs.save_workflow, embedWorkflow);
        output.quality = 12;
        assert.equal(recipe.settings.output.quality, 87, 'request mutation cannot change committed settings');
    });
}

test('polish strength changes its actual control without changing unrelated native refinement defaults', () => {
    const recipe = build({ useRefiner: true, refiner: { mode: 'polish', strength: 0.9 } });
    const refiner = nodeOf(recipe, 'ImageRefiner');
    assert.equal(value(refiner, 'detail_mode'), 'polish');
    assert.equal(value(refiner, 'polish_strength'), 0.9);
    assert.equal(value(refiner, 'denoise'), value(nodeFactory(refiner.type), 'denoise'));
    assert.deepEqual(recipe.settings.refiner, { mode: 'polish', strength: 0.9 });
    assert.equal(build({ refiner: { strength: 0.9 } }).settings.refiner, null, 'unselected refiners remain absent');
});

for (const [width, height, target, expected] of [
    [1024, 1536, '2k', [1365, 2048]], [1536, 1024, '4k', [4096, 2731]],
    [832, 1216, '4k', [2803, 4096]], [512, 512, '4k', [4096, 4096]],
    [2048, 512, '4k', [4096, 1024]],
]) test(`upscale ${width}x${height} to ${target} uses aspect-preserving dimensions`, () => {
    const plan = resolveUpscaleTarget(width, height, target);
    assert.deepEqual([plan.width, plan.height], expected);
    const recipe = build({ width, height, useRefiner: true, useUpscale: true, upscale: { target } });
    const upscaler = nodeOf(recipe, 'UpscaleStudio');
    assert.equal(value(upscaler, 'scale_mode'), 'custom');
    assert.equal(value(upscaler, 'custom_scale'), plan.scale);
    assert.equal(value(upscaler, 'max_edge'), plan.longEdge);
    assert.deepEqual(recipe.settings.upscale, { target, width: expected[0], height: expected[1] });
    const queue = queueFor(recipe); assert.deepEqual(patchWirelessInputs(queue).ambiguities, []);
    assert.deepEqual(queue.output[upscaler.id].inputs.image, [String(nodeOf(recipe, 'ImageRefiner').id), 0]);
    assert.deepEqual(queue.output[nodeOf(recipe, 'GenerationArchive').id].inputs.images, [String(upscaler.id), 0]);
    assert.equal(recipe.nodes.filter(node => node.type.endsWith('_ImagePreview')).length, 1);
});

test('workspace output-size preview agrees with native builder for every allowed base-size pair and target', () => {
    for (let width = 512; width <= 2048; width += 64) for (let height = 512; height <= 2048; height += 64) {
        for (const target of ['2k', '4k']) {
            const preview = workflowUpscaleDimensions(width, height, target);
            if (preview) assert.deepEqual(resolveUpscaleTarget(width, height, target), preview, `${width}x${height}/${target}`);
            else assert.throws(() => resolveUpscaleTarget(width, height, target), { code: 'invalid_upscale' });
        }
    }
});

for (const [fields, code] of [
    [{ output: null }, 'invalid_output'], [{ output: [] }, 'invalid_output'],
    [{ output: { format: 'jpg' } }, 'invalid_output'], [{ output: { format: 'gif' } }, 'invalid_output'],
    [{ output: { quality: 0 } }, 'invalid_output'], [{ output: { quality: 101 } }, 'invalid_output'],
    [{ output: { quality: 95.5 } }, 'invalid_output'], [{ output: { quality: '95' } }, 'invalid_output'],
    [{ output: { pngCompression: -1 } }, 'invalid_output'], [{ output: { pngCompression: 10 } }, 'invalid_output'],
    [{ output: { embedWorkflow: 'false' } }, 'invalid_output'], [{ output: { unsupported: 1 } }, 'invalid_output'],
    [{ refiner: null }, 'invalid_refiner'], [{ refiner: { mode: 'guided_refine' } }, 'invalid_refiner'],
    [{ refiner: { strength: -0.1 } }, 'invalid_refiner'], [{ refiner: { strength: 2.1 } }, 'invalid_refiner'],
    [{ refiner: { strength: NaN } }, 'invalid_refiner'], [{ refiner: { denoise: 0.2 } }, 'invalid_refiner'],
    [{ upscale: null }, 'invalid_upscale'], [{ upscale: { target: '8k' } }, 'invalid_upscale'],
    [{ useUpscale: true, width: 2048, height: 1024, upscale: { target: '2k' } }, 'invalid_upscale'],
]) test(`invalid workflow settings fail before node creation: ${JSON.stringify(fields)}`, () => {
    let created = 0;
    assert.throws(() => build({ ...fields, createNode(type) { created++; return nodeFactory(type); } }), { code });
    assert.equal(created, 0);
});

function transferFixture() {
    let source = checkpointSnapshot();
    const original = { id: 'original', nodes: [], links: [] };
    const previous = { path: 'original.json', name: 'Original' };
    const root = { state: structuredClone(original), serialize() { return structuredClone(this.state); } };
    const calls = [];
    const store = { activeWorkflow: previous, createNewTemporary(name, workflow) { calls.push('create'); return { path: name, name, workflow }; },
        async openWorkflow(target) { this.activeWorkflow = target; }, async closeWorkflow() { calls.push('close'); } };
    const app = { rootGraph: root, extensionManager: { workflow: store }, async loadGraphData(graph, _clean, _restore, target) {
        transfer.beforeConfigureGraph(graph); root.state = structuredClone(graph); transfer.afterConfigureGraph(); store.activeWorkflow = target;
    } };
    const transfer = createWorkflowTemplates({ app, listRecipes, buildRecipe, createNode: nodeFactory, fetchCatalog: async () => structuredClone(source) });
    return { transfer, root, calls, setSource(value) { source = value; } };
}

test('native transfer returns installed options and forwards metadata selections into the verified separate workflow', async () => {
    const f = transferFixture(), catalog = await f.transfer.discover();
    assert.deepEqual(catalog.options, { loras: ['styles/ink.safetensors'], samplers: ['euler', 'dpmpp_2m'], schedulers: ['normal', 'simple', 'karras'], vaes: ['vae/custom.safetensors'] });
    const receipt = await f.transfer.apply({ catalogToken: catalog.catalogToken, recipeId: 'sdxl-checkpoint', width: 1024, height: 1024, prompt: 'positive', negativePrompt: 'negative',
        modelName: 'XL/model.safetensors', vaeName: 'vae/custom.safetensors', generation: { seed: 1234, steps: 28 }, loras: [{ name: 'styles/ink.safetensors' }] });
    assert.equal(receipt.status, 'created'); assert.equal(receipt.nodeCount, 9);
    const serialized = (type, name) => { const schema = schemas.get(`Anythingwhatiwant_${type}`); const node = f.root.state.nodes.find(node => node.type === schema.id); return node.widgets_values[schema.inputs.socketless.indexOf(name)]; };
    assert.equal(serialized('SeedMemory', 'seed'), 1234);
    assert.equal(serialized('SamplerStudio', 'steps'), 28);
    assert.equal(serialized('PromptEncoder', 'negative_prompt'), 'negative');
    assert.equal(serialized('ModelStudio', 'vae_name'), 'vae/custom.safetensors');
});

test('native transfer commits output and processing controls and returns the verified settings', async () => {
    const f = transferFixture(), catalog = await f.transfer.discover();
    const output = { format: 'webp', quality: 91, pngCompression: 4, embedWorkflow: false, subfolder: 'Portraits/Study' };
    const refiner = { mode: 'polish', strength: 0.8 };
    const receipt = await f.transfer.apply({ catalogToken: catalog.catalogToken, recipeId: 'sdxl-checkpoint', width: 1024, height: 1536, prompt: 'positive',
        modelName: 'XL/model.safetensors', useRefiner: true, useUpscale: true, output, refiner, upscale: { target: '4k' } });
    assert.equal(receipt.settingsVersion, 1);
    assert.equal(receipt.nodeCount, 11);
    assert.deepEqual(receipt.output, output);
    assert.deepEqual(receipt.refiner, refiner);
    assert.deepEqual(receipt.upscale, { target: '4k', width: 2731, height: 4096 });
    const serialized = (type, name) => { const schema = schemas.get(`Anythingwhatiwant_${type}`); const node = f.root.state.nodes.find(node => node.type === schema.id); return node.widgets_values[schema.inputs.socketless.indexOf(name)]; };
    assert.equal(serialized('GenerationArchive', 'image_format'), 'webp');
    assert.equal(serialized('GenerationArchive', 'webp_quality'), 91);
    assert.equal(serialized('GenerationArchive', 'save_workflow'), false);
    assert.equal(serialized('GenerationArchive', 'filename_prefix'), 'Portraits/Study/%time:HHmmss%_Generation');
    assert.equal(serialized('ImageRefiner', 'polish_strength'), 0.8);
    assert.equal(serialized('UpscaleStudio', 'custom_scale'), 4096 / 1536);
    assert.equal(serialized('UpscaleStudio', 'max_edge'), 4096);
});

test('invalid output settings never create or switch a native workflow tab', async () => {
    const f = transferFixture(), catalog = await f.transfer.discover();
    await assert.rejects(f.transfer.apply({ catalogToken: catalog.catalogToken, recipeId: 'sdxl-checkpoint', width: 1024, height: 1024, prompt: '',
        modelName: 'XL/model.safetensors', output: { embedWorkflow: 1 } }), { code: 'invalid_output' });
    assert.deepEqual(f.calls, []);
    assert.equal(f.root.state.id, 'original');
});

for (const legacy of [false, true]) test(`native catalog reads ${legacy ? 'legacy' : 'V3'} object_info combos and excludes sentinels`, async () => {
    const key = `__workflowSchemaTest_${legacy}`;
    const calls = [];
    const definition = (options) => legacy ? [options] : ['COMBO', { options }];
    const responses = {
        '/anythingwhatiwant/model-studio': checkpointSnapshot(),
        '/object_info/Anythingwhatiwant_LoRAStudio': { Anythingwhatiwant_LoRAStudio: { input: { required: { lora_name: definition(['__awiw_no_lora_selected__', 'styles/ink.safetensors']) } } } },
        '/object_info/Anythingwhatiwant_SamplerStudio': { Anythingwhatiwant_SamplerStudio: { input: { required: { sampler_name: definition(['euler']), scheduler: definition(['normal', 'simple']) } } } },
    };
    const harness = { app: { registerExtension() {} }, api: { async fetchApi(url, options) {
        calls.push([url, options]); return { ok: true, json: async () => responses[url] };
    } }, capture(options) { harness.options = options; return {}; } };
    globalThis[key] = harness;
    const moduleUrl = new URL('../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_templates.js', import.meta.url);
    const source = fs.readFileSync(moduleUrl, 'utf8')
        .replace('import { app } from "/scripts/app.js";', `const { app } = globalThis.${key};`)
        .replace('import { api } from "/scripts/api.js";', `const { api } = globalThis.${key};`)
        .replace('import { createWorkflowTemplates } from "./workflow_open.js";', `const createWorkflowTemplates = globalThis.${key}.capture;`)
        .replace(/from "(\.\/[^"\n]+)"/g, (_match, specifier) => `from ${JSON.stringify(new URL(specifier, moduleUrl).href)}`);
    try {
        await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
        const result = await harness.options.fetchCatalog();
        assert.deepEqual(result.workflowOptions, { loras: ['styles/ink.safetensors'], samplers: ['euler'], schedulers: ['normal', 'simple'], vaes: ['vae/custom.safetensors'] });
        assert.equal(calls.length, 3); assert.ok(calls.every(([, options]) => options.cache === 'no-store'));
        responses['/object_info/Anythingwhatiwant_SamplerStudio'] = {};
        await assert.rejects(harness.options.fetchCatalog(), { code: 'catalog-unavailable' });
    } finally { delete globalThis[key]; }
});

for (const changed of ['loras', 'samplers', 'schedulers', 'vae', 'checkpoints']) test(`catalog detects changed ${changed} before creating a workflow tab`, async () => {
    const f = transferFixture(), catalog = await f.transfer.discover(), source = checkpointSnapshot();
    (source.workflowOptions[changed] ?? source.assets[changed]).push('new-choice'); f.setSource(source);
    await assert.rejects(f.transfer.apply({ catalogToken: catalog.catalogToken, recipeId: 'sdxl-checkpoint', width: 1024, height: 1024, prompt: '', modelName: 'XL/model.safetensors' }), { code: 'stale-catalog' });
    assert.deepEqual(f.calls, []); assert.equal(f.root.state.id, 'original');
});


test('Qwen Image 2.1 has its own exact bundle, encoder mode, latent selection and sampler baseline', () => {
    const source = snapshot();
    const profile = structuredClone(source.profiles[0]);
    profile.id = 'builtin:qwen-image-2.1'; profile.name = 'Qwen Image 2.1'; profile.runtime_supported = true;
    const files = ['qwen_image_2.1_int8_convrot.safetensors', 'qwen3vl_8b_int8_convrot.safetensors', 'qwen_image_2.1_vae_bf16.safetensors'];
    for (const [part, name] of [[profile.components.model, files[0]], [profile.components.encoders[0], files[1]], [profile.components.vae, files[2]]]) { part.resolved = name; part.candidates = [name]; }
    Object.assign(profile.suggested_settings, { diffusion_name: files[0], encoder_names: [files[1]], vae_name: files[2], clip_type: 'qwen_image' });
    source.profiles.push(profile);
    const recipe = build({ recipeId: 'qwen-image-2.1', snapshot: source, prompt: '한국어 prompt', negativePrompt: 'blur' });
    assert.equal(value(nodeOf(recipe, 'ModelStudio'), 'diffusion_name'), files[0]);
    assert.equal(value(nodeOf(recipe, 'ModelStudio'), 'clip_name1'), files[1]);
    assert.equal(value(nodeOf(recipe, 'ModelStudio'), 'vae_name'), files[2]);
    assert.equal(value(nodeOf(recipe, 'PromptEncoder'), 'negative_mode'), 'normal');
    assert.equal(value(nodeOf(recipe, 'EmptyLatentStudio'), 'family'), 'qwen_image_21');
    assert.equal(value(nodeOf(recipe, 'SamplerStudio'), 'preset'), 'builtin:comfyui-official-qwen-image-2.1');
    assert.equal(value(nodeOf(recipe, 'SamplerStudio'), 'steps'), 25);
    assert.equal(value(nodeOf(recipe, 'SamplerStudio'), 'cfg'), 1);
    assert.equal(value(nodeOf(recipe, 'SamplerStudio'), 'scheduler'), 'simple');
    const queue = queueFor(recipe); patchWirelessInputs(queue);
    assert.equal(queue.output['5'].inputs.model[0], '2');
    assert.match(value(nodeOf(recipe, 'GenerationArchive'), 'filename_prefix'), /QwenImage21/);
    profile.runtime_supported = false; profile.status = 'unsupported_runtime'; profile.suggested_settings = null;
    const unavailable = listRecipes(source).find(recipe => recipe.id === 'qwen-image-2.1');
    assert.equal(unavailable.available, false); assert.match(unavailable.reason, /Update ComfyUI/);
    assert.throws(() => build({ recipeId: 'qwen-image-2.1', snapshot: source }), { code: 'recipe_unavailable' });
    assert.equal(listRecipes(source)[0].available, true);
});
