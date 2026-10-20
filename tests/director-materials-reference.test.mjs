import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import sharp from 'sharp';
import { createComfyImageEditService } from '../backend/comfy-image-edit-service.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';
import { imageEditInstruction, isDirectorOpeningCompositionRequest } from '../backend/comfy-image-edit-prompts.mjs';
import { createDirectorMaterialReferenceAdapter, directorMaterialReferencePlan, DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION } from '../backend/director-materials-reference.mjs';

test('automatic first-frame edits bind physical-set and identity-only native roles for empty, single and grouped cast', async t => {
  const pixels = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#607080' } }).png().toBuffer();
  for (const count of [0, 1, 3]) await t.test(`${count} identities`, async () => {
    const submissions = [], owned = [], imports = [], references = [{ id: 'set', kind: 'location', sourceId: 'set-pixels', environmentId: 'owner', label: 'Place' },
      ...Array.from({ length: count }, (_, i) => ({ id: 'identity-' + i, kind: 'character', sourceId: 'identity-pixels-' + i, environmentId: 'owner', label: 'Identity ' + i }))];
    const adapter = createDirectorMaterialReferenceAdapter({ readSourceImage: async () => ({ buffer: pixels }), imageEdits: {
      catalog: async () => ({ editing: { referenceEdit: { available: true } } }), resources: async () => ({ canGenerate: true }),
      source: async (_, body) => { const buffer = Buffer.from(body.imageDataUrl.split(',')[1], 'base64'), info = await sharp(buffer).metadata();
        const imported = { id: 'input-' + imports.length, width: info.width, height: info.height }; imports.push(imported); return imported; },
      generate: async (_, body) => { owned.push(isDirectorOpeningCompositionRequest(body)); submissions.push(structuredClone(body)); return { promptId: 'native' }; },
    } });
    const task = { kind: 'opening', fingerprint: 'current', firstPromptAuthority: { source: 'camera-bound-source-opening', taskFingerprint: 'current',
      nativePromptContract: { referenceRoleVersion: DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION } } };
    const settings = { width: 128, height: 96, prompt: count ? 'A side view depicts the requested identities beside the window, gazing through its glass in dusk light.'
      : 'An empty stone courtyard in dusk light fills one wide low-angle frame.' }, before = structuredClone({ task, settings, references });
    const prepared = await adapter.prepare('gpu', { task, settings, references }); await adapter.generate('gpu', { task, settings, references });
    assert.equal(submissions[0].replacementPrompt.startsWith(settings.prompt + '\n'), true);
    assert.match(prepared.referenceRolePolicy.instructions, /whole frame/);
    assert.match(prepared.referenceRolePolicy.instructions, /physical pose, gaze, contact and framing own the depicted instant/);
    assert.match(prepared.referenceRolePolicy.instructions, /<image1> supplies canonical place identity, architecture, materials and appearance context/);
    assert.match(prepared.referenceRolePolicy.instructions, /reference view is not the finished frame/);
    assert.equal(owned[0], true); assert.equal(isDirectorOpeningCompositionRequest(submissions[0]), false, 'Copied metadata cannot grant a full-scene rendering capability.');
    assert.equal(submissions[0].sourceId, prepared.sourceId); assert.equal(submissions[0].referenceSourceId || null, prepared.referenceSourceId);
    assert.deepEqual(prepared.referenceRolePolicy.inputs.map(row => row.role), count ? ['location', count === 1 ? 'character' : 'cast-plate'] : ['location']);
    assert.deepEqual(prepared.referenceRolePolicy.inputs.map(row => row.image), count ? [1, 2] : [1]);
    if (count) assert.match(prepared.referenceRolePolicy.instructions, /<image2> supplies the cast's identity, face and wardrobe appearance/);
    else assert.equal(prepared.referenceRolePolicy.instructions.includes('<image2>'), false);
    assert.ok(submissions[0].replacementPrompt.includes(prepared.referenceRolePolicy.instructions));
    assert.deepEqual({ task, settings, references }, before, 'Native role projection preserves exact target and source metadata.');
  });
});

test('manual and unverified role markers retain the exact authored native replacement text', async () => {
  const pixels = await sharp({ create: { width: 24, height: 32, channels: 3, background: '#607080' } }).png().toBuffer(), submissions = [];
  const adapter = createDirectorMaterialReferenceAdapter({ readSourceImage: async () => ({ buffer: pixels }), imageEdits: {
    catalog: async () => ({ editing: { referenceEdit: { available: true } } }), resources: async () => ({ canGenerate: true }),
    source: async () => ({ id: 'native-pixels', width: 32, height: 32 }), generate: async (_, body) => { submissions.push(body); return { promptId: 'native' }; },
  } });
  const references = [{ id: 'place', kind: 'location', sourceId: 'set-pixels', environmentId: 'owner', label: 'Place' },
    { id: 'cast', kind: 'character', sourceId: 'cast-pixels', environmentId: 'owner', label: 'Identity' }];
  const prompt = 'Exact authored composition: use the reference pose, at an intentional angle, with <Picture 1> kept literal.';
  for (const firstPromptAuthority of [undefined, { source: 'authored', taskFingerprint: 'current' },
    { source: 'camera-bound-source-opening', taskFingerprint: 'current', nativePromptContract: { referenceRoleVersion: 1 } },
    { source: 'camera-bound-source-opening', taskFingerprint: 'other', nativePromptContract: { referenceRoleVersion: DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION } }]) {
    const request = { task: { kind: 'opening', fingerprint: 'current', firstPromptAuthority }, settings: { width: 32, height: 32, prompt }, references };
    const prepared = await adapter.prepare('gpu', request); await adapter.generate('gpu', request);
    assert.equal(prepared.referenceRolePolicy, undefined); assert.equal(submissions.at(-1).replacementPrompt, prompt);
    assert.equal(isDirectorOpeningCompositionRequest(submissions.at(-1)), false);
  }
});

test('authored scene openings use original reference roles and group all nine sources through two native inputs without claiming visual approval', async t => {
  const colors=['#a11111','#11a111','#1111a1','#a1a111','#a111a1','#11a1a1','#777777','#222222','#dddddd'];
  const originalPixels=await Promise.all(colors.map(background=>sharp({create:{width:24,height:32,channels:3,background}}).png().toBuffer()));
  for(const kinds of [['inspiration'],['style','prop'],['auto','inspiration','appearance-context','style','prop','character','location','auto','prop']])await t.test(kinds.length+' references',async()=>{
    const reads=[],imports=[],submissions=[],owned=[];
    const references=kinds.map((kind,index)=>({id:'reference-'+index,kind,sourceId:'pixels-'+index,environmentId:'owner',label:'Source '+index}));
    const adapter=createDirectorMaterialReferenceAdapter({readSourceImage:async(environmentId,id)=>{assert.equal(environmentId,'owner');reads.push(id);return {buffer:originalPixels[Number(id.slice(7))]};},imageEdits:{
      catalog:async()=>({editing:{referenceEdit:{available:true}}}),resources:async()=>({canGenerate:true}),
      source:async(_,body)=>{const buffer=Buffer.from(body.imageDataUrl.split(',')[1],'base64'),metadata=await sharp(buffer).metadata();assert.ok(buffer.length<=10*1024*1024);const row={id:'native-'+imports.length,width:metadata.width,height:metadata.height,buffer};imports.push(row);return row;},
      generate:async(_,body)=>{owned.push(isDirectorOpeningCompositionRequest(body));submissions.push(structuredClone(body));return {promptId:'one-opening'};},
    }});
    const task={kind:'opening',fingerprint:'authored-current',firstPromptAuthority:{source:'authored-scene-opening',taskFingerprint:'authored-current',nativePromptContract:{referenceRoleVersion:DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION}}};
    const settings={width:128,height:96,prompt:'One coherent current opening shows the requested subjects and objects from a side view in afternoon light.'};
    const before=structuredClone({task,settings,references}),capability=await adapter.catalog('gpu');
    assert.deepEqual(capability.authoredOpeningReferences,{available:true,maxSourceReferences:9,maxNativeInputs:2,mode:'appearance-context-sheet'});assert.equal(capability.maxReferenceImages,2);
    const prepared=await adapter.prepare('gpu',{task,settings,references});await adapter.generate('gpu',{task,settings,references});
    assert.equal(submissions.length,1);assert.equal(owned[0],true);assert.equal(prepared.nativeInputCount,Math.min(2,kinds.length));
    assert.equal(imports.length,Math.min(2,kinds.length));assert.equal(reads.length,kinds.length);assert.equal(new Set(reads).size,kinds.length);
    assert.match(prepared.referenceRolePolicy.instructions,/current scene description/);assert.match(prepared.referenceRolePolicy.instructions,/physical pose, gaze, contact and framing own the depicted instant/);
    assert.doesNotMatch(prepared.referenceRolePolicy.instructions,/verified|approved|passed/i);
    assert.deepEqual(prepared.referenceRolePolicy.inputs.flatMap(input=>input.members).map(member=>member.id).sort(),references.map(ref=>ref.id).sort());
    assert.deepEqual(prepared.referenceRolePolicy.inputs.flatMap(input=>input.members).map(member=>[member.id,member.kind]).sort(),references.map(ref=>[ref.id,ref.kind]).sort());
    if(kinds.length>2){
      assert.equal(prepared.referenceInputs[0].role,'location');assert.equal(prepared.referenceInputs[1].role,'appearance-context-sheet');
      assert.equal(prepared.appearanceSheet.members.length,8);assert.match(submissions[0].replacementPrompt,/reference sheet.*reading order.*one coherent scene across the whole output frame/);
      const sheet=imports[1],members=prepared.appearanceSheet.members;
      for(const member of members){const originalIndex=Number(member.id.slice(10)),tile=member.tile-1,pixel=await sharp(sheet.buffer).extract({left:tile%prepared.appearanceSheet.columns*384+192,top:Math.floor(tile/prepared.appearanceSheet.columns)*576+288,width:1,height:1}).removeAlpha().raw().toBuffer();
        const expected=await sharp(originalPixels[originalIndex]).extract({left:12,top:16,width:1,height:1}).removeAlpha().raw().toBuffer();assert.deepEqual(pixel,expected,'each original source appears in its recorded tile');}
    }else assert.equal(prepared.appearanceSheet,undefined);
    assert.deepEqual({task,settings,references},before);
  });
});

test('authored reference context retains complete additional images within the native upload bound',async()=>{
  const original=await sharp({create:{width:2400,height:3600,channels:3,background:'#5a6b7c'}}).png().toBuffer(),imports=[];
  const adapter=createDirectorMaterialReferenceAdapter({readSourceImage:async()=>({buffer:original}),imageEdits:{
    catalog:async()=>({editing:{referenceEdit:{available:true}}}),resources:async()=>({canGenerate:true}),source:async(_,body)=>{const buffer=Buffer.from(body.imageDataUrl.split(',')[1],'base64'),m=await sharp(buffer).metadata();imports.push({buffer,...m});return{id:'image-'+imports.length,width:m.width,height:m.height};},
  }});
  const task={kind:'opening',fingerprint:'current',firstPromptAuthority:{source:'authored-scene-opening',taskFingerprint:'current',nativePromptContract:{referenceRoleVersion:2}}};
  await adapter.prepare('gpu',{task,settings:{width:512,height:768,prompt:'A complete new scene in the requested opening pose.'},references:[{id:'one',kind:'auto',sourceId:'one',environmentId:'owner',label:'One'},{id:'two',kind:'style',sourceId:'two',environmentId:'owner',label:'Two'}]});
  assert.equal(imports[0].width,512);assert.equal(imports[0].height,768);assert.equal(imports[1].height,1024);assert.ok(Math.abs(imports[1].width/imports[1].height-2/3)<.002);
  assert.ok(imports.every(item=>item.buffer.length<=10*1024*1024));assert.equal((await sharp(original).metadata()).width,2400,'original pixels are not resized in storage');
});

test('a prepared full-scene request cannot be reused after its source authority or bound task fingerprint changes',async()=>{
  const pixels=await sharp({create:{width:24,height:32,channels:3,background:'#607080'}}).png().toBuffer(),owned=[];
  const adapter=createDirectorMaterialReferenceAdapter({readSourceImage:async()=>({buffer:pixels}),imageEdits:{
    catalog:async()=>({editing:{referenceEdit:{available:true}}}),resources:async()=>({canGenerate:true}),source:async()=>({id:'native-pixels',width:32,height:32}),
    generate:async(_,body)=>{owned.push(isDirectorOpeningCompositionRequest(body));return{promptId:'current'};},
  }});
  const request={task:{kind:'opening',fingerprint:'current',firstPromptAuthority:{source:'authored-scene-opening',taskFingerprint:'current',nativePromptContract:{referenceRoleVersion:2}}},
    settings:{width:32,height:32,prompt:'The exact current authored opening.'},references:[{id:'place',kind:'location',sourceId:'place',environmentId:'owner',label:'Place'}]};
  for(const patch of [{source:'unbound'},{taskFingerprint:'different'}]){
    await adapter.prepare('gpu',request);
    const changed=structuredClone(request);Object.assign(changed.task.firstPromptAuthority,patch);
    await adapter.generate('gpu',changed);
    assert.equal(owned.at(-1),false,'changed authority receives ordinary edit semantics rather than a cached whole-scene capability');
  }
});

test('owned Director openings forward the complete scene to the real compiler while JSON and partial edits retain ordinary selection semantics', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-director-full-scene-')), uploads = [], submissions = [];
  const { schemas, snapshot } = imageEditFixture();
  const pixels = await sharp({ create: { width: 128, height: 96, channels: 3, background: '#607080' } }).png().toBuffer();
  const service = await createComfyImageEditService({ directory, getEnvironment: id => ({ id, url: 'http://127.0.0.1:8188' }),
    check: async () => ({ connection: 'connected' }), request: async (_, route, options) => {
      if (route === 'object_info') return schemas;
      if (route === 'anythingwhatiwant/model-studio') return snapshot;
      if (route === 'upload/image') { const image = options.formData.get('image'), buffer = Buffer.from(await image.arrayBuffer()); uploads.push(buffer); return { name: image.name, subfolder: 'awiw_edits', type: 'input' }; }
      throw Error('Unexpected request ' + route);
    }, submit: async (_, body) => { submissions.push(body); return { prompt_id: 'composition-' + submissions.length }; },
    getJob: async () => ({ status: 'running' }), readJobFile: async () => ({ buffer: pixels }),
    readResourceAssessment: async () => ({ canGenerate: true, status: 'ready', issues: [] }) });
  t.after(async () => { await service.close(); assert.equal(dirname(directory), tmpdir()); await rm(directory, { recursive: true, force: true }); });
  let ownedBody;
  const adapter = createDirectorMaterialReferenceAdapter({ imageEdits: { ...service, generate: async (id, body) => { ownedBody = body; return service.generate(id, body); } },
    readSourceImage: async () => ({ buffer: pixels }) });
  const task = { kind: 'opening', fingerprint: 'current-start', firstPromptAuthority: { source: 'camera-bound-source-opening', taskFingerprint: 'current-start',
    nativePromptContract: { referenceRoleVersion: DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION } } };
  const settings = { width: 128, height: 96, prompt: 'A high side view depicts the complete requested room, with a person facing its window in evening light.', generation: { seed: 91 } };
  const references = [{ id: 'place', kind: 'location', sourceId: 'place-original', environmentId: 'owner', label: 'Place' },
    { id: 'identity', kind: 'character', sourceId: 'cast-original', environmentId: 'owner', label: 'Identity' }];
  const input = { task, settings, references }, before = structuredClone(input);
  await adapter.generate('gpu', input);
  const nodes = Object.values(submissions[0].prompt), encoded = nodes.find(n => n.class_type === 'TextEncodeQwenImage21').inputs;
  assert.ok(encoded.prompt.startsWith('Compose one complete new scene across the entire frame'));
  assert.ok(encoded.prompt.includes(ownedBody.replacementPrompt), 'Complete approved scene and declared reference roles arrive unchanged at native TextEncode.');
  assert.doesNotMatch(encoded.prompt, /middle central area|Preserve the original scene elsewhere|Adapt its scale, perspective and lighting to <image1>/);
  assert.deepEqual(submissions[0].image.settings.sceneComposition, { version: 1, mode: 'director-opening-full-scene' });
  const sampler = nodes.find(n => n.class_type === 'KSampler').inputs;
  assert.equal(sampler.denoise, 1); assert.equal(sampler.steps, 20); assert.equal(sampler.cfg, 1); assert.equal(sampler.seed, 91);
  assert.equal(sampler.sampler_name, 'euler'); assert.equal(sampler.scheduler, 'simple');
  assert.ok(encoded['images.image_1']); assert.ok(encoded['images.image_2']); assert.equal(encoded['images.image_3'], undefined);
  assert.deepEqual(sampler.latent_image, [Object.keys(submissions[0].prompt).find(id => submissions[0].prompt[id].class_type === 'TextEncodeQwenImage21'), 2]);
  const mask = await sharp(uploads[2]).extractChannel(0).raw().toBuffer(); assert.ok(mask.every(v => v === 255));
  assert.deepEqual(input, before);
  const copied = JSON.parse(JSON.stringify({ ...ownedBody, directorOpeningComposition: true, sceneComposition: { mode: 'director-opening-full-scene' } }));
  assert.equal(isDirectorOpeningCompositionRequest(copied), false);
  await service.generate('gpu', copied);
  const ordinary = Object.values(submissions[1].prompt).find(n => n.class_type === 'TextEncodeQwenImage21').inputs.prompt;
  assert.ok(ordinary.startsWith('Make the requested change in the middle central area of <image1>:'));
  assert.match(ordinary, /Preserve the original scene elsewhere/); assert.equal(submissions[1].image.settings.sceneComposition, undefined);
  const partial = await sharp({ create: { width: 128, height: 96, channels: 3, background: '#000000' } }).composite([
    { input: await sharp({ create: { width: 32, height: 24, channels: 3, background: '#ffffff' } }).png().toBuffer(), left: 16, top: 16 },
  ]).png().toBuffer();
  ownedBody.maskDataUrl = 'data:image/png;base64,' + partial.toString('base64');
  const uploadCount = uploads.length;
  await assert.rejects(service.generate('gpu', ownedBody), { code: 'director_opening_composition_region_invalid' });
  assert.equal(uploads.length, uploadCount); assert.equal(submissions.length, 2, 'A partial owned region never reaches native submission.');
  assert.equal(imageEditInstruction({ engine: 'reference-edit', operation: 'modify', replacementPrompt: settings.prompt, referenceFile: 'identity.png', crop: { width: 128, height: 96 } },
    { directorOpeningCompositionRequest: copied }).includes('Preserve the original scene elsewhere'), true);
});

test('a sequential scene is the native working canvas while canonical identity and location inspection provenance remain explicit', async () => {
  const imports = [], reads = [], submissions = [];
  const pixels = color => sharp({ create: { width: 64, height: 64, channels: 3, background: color } }).png().toBuffer();
  const originals = new Map([['previous-frame', await pixels('#ff0000')], ['empty-room', await pixels('#0000ff')], ['neutral-person', await pixels('#00ff00')]]);
  const adapter = createDirectorMaterialReferenceAdapter({ imageEdits: {
    catalog: async () => ({ editing: { referenceEdit: { available: true } } }), resources: async () => ({ canGenerate: true }),
    source: async (_, body) => { const buffer = Buffer.from(body.imageDataUrl.split(',')[1], 'base64'), info = await sharp(buffer).metadata(); const source = { id: 'native-' + imports.length, width: info.width, height: info.height, buffer }; imports.push(source); return source; },
    generate: async (_, body) => { submissions.push(body); return { promptId: 'new-scene' }; },
  }, readSourceImage: async (_, sourceId) => { reads.push(sourceId); return { buffer: originals.get(sourceId) }; } });
  const references = [{ id: 'character', kind: 'character', sourceId: 'neutral-person', environmentId: 'owner', label: 'Man' },
    { id: 'location', kind: 'location', sourceId: 'empty-room', environmentId: 'owner', label: 'Room' },
    { id: 'previous', kind: 'opening', sourceId: 'previous-frame', environmentId: 'owner', label: 'Earlier opening' }];
  const request = { task: { kind: 'opening', fingerprint: 'advance' }, references, settings: { width: 512, height: 768, prompt: 'Man now holds the cup at the doorway.' } };
  const prepared = await adapter.prepare('gpu', request); await adapter.generate('gpu', request);
  assert.deepEqual(reads, ['previous-frame', 'neutral-person']);
  assert.deepEqual([...await sharp(imports[0].buffer).extract({ left: 256, top: 384, width: 1, height: 1 }).removeAlpha().raw().toBuffer()], [255, 0, 0]);
  assert.equal(prepared.nativeInputCount, 2); assert.equal(prepared.sceneCanvas.sourceId, 'previous-frame');
  assert.deepEqual(prepared.sceneCanvas.retainedCanonicalLocations, [{ id: 'location', sourceId: 'empty-room' }]);
  assert.equal(prepared.sceneCanvas.targetAuthority, 'current-shot-start-state');
  assert.match(submissions[0].replacementPrompt, /now holds the cup/);
  assert.deepEqual(references.map(item => item.sourceId), ['neutral-person', 'empty-room', 'previous-frame']);
});

test('opening adapter uses real Reference edit conditioning for canonical location and cast with its own sampling defaults and portrait output', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-director-material-edit-')), uploads = [], submissions = [], reads = [];
  const { schemas, snapshot } = imageEditFixture(); let finalized = false;
  const pixels = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#888888' } }).png().toBuffer();
  const secondPixels = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#2244cc' } }).png().toBuffer();
  const output = await sharp({ create: { width: 512, height: 768, channels: 3, background: '#663322' } }).png().toBuffer();
  const imageEdits = await createComfyImageEditService({ directory, getEnvironment: id => ({ id, url: 'http://127.0.0.1:8188' }),
    check: async () => ({ connection: 'connected' }), request: async (_, route, options) => {
      if (route === 'object_info') return schemas;
      if (route === 'anythingwhatiwant/model-studio') return snapshot;
      if (route === 'upload/image') { const image = options.formData.get('image'); uploads.push({ name: image.name, metadata: await sharp(Buffer.from(await image.arrayBuffer())).metadata() }); return { name: image.name, subfolder: 'awiw_edits', type: 'input' }; }
      throw Error('Unexpected edit request ' + route);
    }, submit: async (_, body) => { submissions.push(body); return { prompt_id: 'native-opening' }; },
    getJob: async (_, promptId) => ({ promptId, purpose: 'edit', edit: submissions[0].image.edit, settings: submissions[0].image.settings,
      status: 'complete', outputsFinalized: finalized, files: [{ filename: 'opening.png', type: 'output' }] }),
    readJobFile: async () => ({ buffer: output, name: 'opening.png' }), readResourceAssessment: async () => ({ canGenerate: true, status: 'ready', issues: [] }) });
  t.after(async () => { await imageEdits.close(); assert.equal(dirname(directory), tmpdir()); await rm(directory, { recursive: true, force: true }); });
  const adapter = createDirectorMaterialReferenceAdapter({ imageEdits, readSourceImage: async (environmentId, sourceId) => { reads.push([environmentId, sourceId]); return { buffer: sourceId === 'canonical-second-cast' ? secondPixels : pixels, name: sourceId + '.png' }; } });
  const references = [{ id: 'film-location', kind: 'location', sourceId: 'canonical-place', environmentId: 'owner', label: 'Room' },
    { id: 'film-man', kind: 'character', sourceId: 'canonical-cast', environmentId: 'owner', label: 'Man' }];
  const task = { kind: 'opening', fingerprint: 'opening-fingerprint' }, settings = { recipeId: 'krea2-turbo', width: 512, height: 768,
    prompt: 'Create the opening still in the common film style. The man stands with empty hands beside the cup. Canonical images define identity only; do not copy the neutral reference pose.', generation: { steps: 8, cfg: 1, seed: 24 } };
  const capability = await adapter.catalog('gpu'); assert.equal(capability.available, true); assert.equal(capability.maxReferenceImages, 2); assert.equal(capability.steps, 20);
  const prepared = await adapter.prepare('gpu', { task, settings, references }); assert.equal(prepared.steps, 20); assert.equal(prepared.width, 512); assert.equal(prepared.height, 768); assert.equal(prepared.workingCanvasFit, 'cover'); assert.equal(uploads.length, 0);
  const receipt = await adapter.generate('gpu', { task, settings, references }); assert.equal(receipt.promptId, 'native-opening');
  const nodes = Object.values(submissions[0].prompt), sampler = nodes.find(node => node.class_type === 'KSampler'), encoder = nodes.find(node => node.class_type === 'TextEncodeQwenImage21');
  assert.equal(sampler.inputs.steps, 20); assert.equal(sampler.inputs.cfg, 1); assert.equal(sampler.inputs.sampler_name, 'euler'); assert.equal(sampler.inputs.scheduler, 'simple');
  assert.ok(encoder.inputs['images.image_1']); assert.ok(encoder.inputs['images.image_2']); assert.notDeepEqual(encoder.inputs['images.image_1'], encoder.inputs['images.image_2']);
  assert.match(encoder.inputs.prompt, /empty hands beside the cup/); assert.match(encoder.inputs.prompt, /do not copy the neutral reference pose/);
  assert.deepEqual(reads, [['owner', 'canonical-place'], ['owner', 'canonical-cast']]); assert.equal(uploads.length, 4);
  assert.equal(uploads[0].metadata.width, 512); assert.equal(uploads[0].metadata.height, 768); assert.equal(uploads[3].metadata.width, 1024);
  assert.equal((await adapter.getJob('gpu', 'native-opening')).status, 'running', 'Native completion without final files is not a usable film still.');
  finalized = true; const done = await adapter.getJob('gpu', 'native-opening'); assert.equal(done.status, 'complete'); assert.equal(done.result.width, 512); assert.equal(done.result.height, 768);
  const registered = await adapter.resultSource('gpu', done), metadata = await sharp(Buffer.from(registered.dataUrl.split(',')[1], 'base64')).metadata();
  assert.equal(metadata.width, 512); assert.equal(metadata.height, 768); assert.equal(receipt.settings.steps, 20); assert.ok(receipt.settings.referenceFile);

  const cast = [...references, { id: 'film-woman', kind: 'character', sourceId: 'canonical-second-cast', environmentId: 'owner', label: 'Woman' }];
  const groupedTask = { ...task, fingerprint: 'two-cast-opening' }, groupedSettings = { ...settings, prompt: 'Two people, the man and woman, stand at natural scale in the same room. One coherent medium shot.' };
  const grouped = await adapter.prepare('gpu', { task: groupedTask, settings: groupedSettings, references: cast });
  assert.equal(grouped.nativeInputCount, 2); assert.equal(grouped.referenceInputs.length, 2);
  assert.equal(grouped.workingCanvasFit, 'cover');
  assert.deepEqual(grouped.castPlate.members.map(item => [item.id, item.sourceId, item.tile]), [['film-man', 'canonical-cast', 1], ['film-woman', 'canonical-second-cast', 2]]);
  assert.equal(grouped.castPlate.width, 1024); assert.equal(grouped.castPlate.height, 768);
  assert.deepEqual(grouped.referenceInputs.map(item => item.role), ['location', 'cast-plate']);
  const platePixels = await imageEdits.readSourceImage('gpu', grouped.referenceSourceId);
  assert.equal((await sharp(platePixels.buffer).metadata()).width, 1024);
  assert.deepEqual([...await sharp(platePixels.buffer).extract({ left: 256, top: 384, width: 1, height: 1 }).removeAlpha().raw().toBuffer()], [136, 136, 136]);
  assert.deepEqual([...await sharp(platePixels.buffer).extract({ left: 768, top: 384, width: 1, height: 1 }).removeAlpha().raw().toBuffer()], [34, 68, 204]);
  await adapter.generate('gpu', { task: groupedTask, settings: groupedSettings, references: cast });
  const groupedEncoder = Object.values(submissions[1].prompt).find(node => node.class_type === 'TextEncodeQwenImage21');
  assert.ok(groupedEncoder.inputs['images.image_1']); assert.ok(groupedEncoder.inputs['images.image_2']);
  assert.equal(groupedEncoder.inputs['images.image_3'], undefined, 'Three original canonical artifacts are delivered through exactly two native inputs.');
  assert.match(groupedEncoder.inputs.prompt, /reading order: 1: Man; 2: Woman/);
  assert.match(groupedEncoder.inputs.prompt, /never a contact sheet, collage/);
  assert.equal(cast[0].sourceId, 'canonical-place'); assert.equal(cast[1].sourceId, 'canonical-cast'); assert.equal(cast[2].sourceId, 'canonical-second-cast');
});

test('opening location working canvases fill landscape and portrait aspects without letterboxing while retaining complete canonical identity references', async t => {
  const place = await sharp({ create: { width: 96, height: 96, channels: 3, background: '#385c79' } }).composite([
    { input: await sharp({ create: { width: 96, height: 8, channels: 3, background: '#991d31' } }).png().toBuffer(), left: 0, top: 0 },
    { input: await sharp({ create: { width: 96, height: 8, channels: 3, background: '#d2a441' } }).png().toBuffer(), left: 0, top: 88 },
  ]).png().toBuffer();
  const cast = await sharp({ create: { width: 72, height: 100, channels: 3, background: '#284d33' } }).composite([
    { input: await sharp({ create: { width: 72, height: 8, channels: 3, background: '#8b2e91' } }).png().toBuffer(), left: 0, top: 0 },
    { input: await sharp({ create: { width: 72, height: 8, channels: 3, background: '#173aa5' } }).png().toBuffer(), left: 0, top: 92 },
  ]).png().toBuffer();
  for (const [width, height] of [[1344, 768], [512, 768]]) await t.test(`${width}×${height}`, async () => {
    const originals = new Map([['canonical-place', place], ['canonical-cast', cast]]), imports = [], submissions = [], reads = [];
    const originalCopies = [Buffer.from(place), Buffer.from(cast)];
    const adapter = createDirectorMaterialReferenceAdapter({ imageEdits: {
      catalog: async () => ({ editing: { referenceEdit: { available: true } } }), resources: async () => ({ canGenerate: true }),
      source: async (environmentId, body) => {
        assert.equal(environmentId, 'gpu'); const buffer = Buffer.from(body.imageDataUrl.split(',')[1], 'base64'), metadata = await sharp(buffer).metadata();
        const imported = { id: 'prepared-' + imports.length, buffer, width: metadata.width, height: metadata.height }; imports.push(imported); return imported;
      },
      generate: async (_, body) => { submissions.push(body); return { promptId: 'opening' }; },
    }, readSourceImage: async (environmentId, sourceId) => { assert.equal(environmentId, 'owner'); reads.push(sourceId); return { buffer: originals.get(sourceId) }; } });
    const references = [{ id: 'place', kind: 'location', sourceId: 'canonical-place', environmentId: 'owner', label: 'Room' },
      { id: 'cast', kind: 'character', sourceId: 'canonical-cast', environmentId: 'owner', label: 'Man' }];
    const request = { task: { kind: 'opening', fingerprint: `opening-${width}-${height}` }, references,
      settings: { width, height, prompt: 'One coherent medium shot of the man standing in the room.', generation: { seed: 19 } } };
    const prepared = await adapter.prepare('gpu', request); await adapter.generate('gpu', request);
    assert.equal(prepared.width, width); assert.equal(prepared.height, height); assert.equal(prepared.nativeInputCount, 2); assert.equal(prepared.workingCanvasFit, 'cover');
    const canvas = await sharp(imports[0].buffer).removeAlpha().raw().toBuffer();
    for (let pixel = 0; pixel < canvas.length; pixel += 3) assert.ok(canvas[pixel] !== 255 || canvas[pixel + 1] !== 255 || canvas[pixel + 2] !== 255,
      'The requested opening canvas must not introduce white letterbox or pillarbox pixels.');
    assert.equal(imports[1].width, 72); assert.equal(imports[1].height, 100);
    assert.deepEqual(await sharp(imports[1].buffer).removeAlpha().raw().toBuffer(), await sharp(cast).removeAlpha().raw().toBuffer(),
      'The second canonical identity input must preserve every pixel, including the head and feet edge markers.');
    assert.deepEqual(reads, ['canonical-place', 'canonical-cast']);
    assert.deepEqual(prepared.referenceInputs.map(item => item.members[0].sourceId), ['canonical-place', 'canonical-cast']);
    assert.deepEqual(place, originalCopies[0]); assert.deepEqual(cast, originalCopies[1]);
    assert.deepEqual(references.map(item => item.sourceId), ['canonical-place', 'canonical-cast'], 'Authoritative canonical source IDs are never replaced by working-canvas IDs.');
    const mask = await sharp(Buffer.from(submissions[0].maskDataUrl.split(',')[1], 'base64')).raw().toBuffer({ resolveWithObject: true });
    assert.equal(mask.info.width, width); assert.equal(mask.info.height, height); assert.ok(mask.data.every(value => value === 255));
    assert.equal(submissions[0].sourceId, prepared.sourceId); assert.equal(submissions[0].referenceSourceId, prepared.referenceSourceId);
  });
});

test('linked inspiration character generation uses its actual pixels and the native edit sampling profile', async () => {
  const imports = [], submissions = [], pixels = await sharp({ create: { width: 360, height: 640, channels: 3, background: '#775533' } }).png().toBuffer();
  const adapter = createDirectorMaterialReferenceAdapter({ imageEdits: {
    catalog: async () => ({ editing: { recipeId: 'actual-qwen-edit', referenceEdit: { available: true } } }), resources: async () => ({ canGenerate: true }),
    source: async (environmentId, body) => { const metadata = await sharp(Buffer.from(body.imageDataUrl.split(',')[1], 'base64')).metadata(); imports.push(body); return { id: 'native-source-' + imports.length, width: metadata.width, height: metadata.height }; },
    generate: async (environmentId, body) => { submissions.push(body); return { promptId: 'native-canonical' }; },
  }, readSourceImage: async (environmentId, sourceId) => { assert.equal(environmentId, 'owner'); assert.equal(sourceId, 'observed-dog'); return { buffer: pixels }; } });
  const references = [{ id: 'dog-original', kind: 'inspiration', sourceId: 'observed-dog', environmentId: 'owner', label: 'Observed dog' }],
    task = { kind: 'character', fingerprint: 'identity-dog' }, settings = { width: 1024, height: 1024, prompt: 'Exactly one dog identity portrait, preserving the observed face, ears, muzzle and sweater.', generation: { steps: 8, seed: 71 } };
  const prepared = await adapter.prepare('gpu', { task, settings, references });
  await adapter.generate('gpu', { task, settings, references });
  assert.equal(prepared.profileId, 'actual-qwen-edit'); assert.equal(prepared.steps, 20); assert.equal(prepared.seed, 71);
  assert.equal(prepared.workingCanvasFit, 'contain');
  assert.equal(prepared.nativeInputCount, 1); assert.equal(prepared.referenceInputs[0].members[0].sourceId, 'observed-dog');
  const importedPixels = Buffer.from(imports[0].imageDataUrl.split(',')[1], 'base64');
  assert.deepEqual([...await sharp(importedPixels).extract({ left: 0, top: 512, width: 1, height: 1 }).removeAlpha().raw().toBuffer()], [255, 255, 255], 'The portrait is letterboxed, not cropped to square before reference conditioning.');
  assert.deepEqual([...await sharp(importedPixels).extract({ left: 512, top: 512, width: 1, height: 1 }).removeAlpha().raw().toBuffer()], [119, 85, 51]);
  assert.equal(submissions[0].steps, 20); assert.equal(submissions[0].referenceSourceId, undefined);
  assert.match(submissions[0].replacementPrompt, /observed face, ears, muzzle/); assert.equal(imports.length, 1);
});

test('reference adapter explicitly refuses unsupported conditioning or oversized descriptions before any source import or generation', async () => {
  let imported = 0;
  const adapter = createDirectorMaterialReferenceAdapter({ imageEdits: { catalog: async () => ({ editing: { referenceEdit: { available: true } } }),
    resources: async () => ({ canGenerate: true }), source: async () => { imported++; } }, readSourceImage: async () => { imported++; } });
  const references = Array.from({ length: 3 }, (_, index) => ({ id: 'ref-' + index, sourceId: 'source-' + index, environmentId: 'owner' }));
  await assert.rejects(adapter.prepare('gpu', { task: { kind: 'opening' }, settings: { prompt: 'The opening moment.' }, references }), /at most one additional/);
  await assert.rejects(adapter.prepare('gpu', { task: { kind: 'opening' }, settings: { prompt: 'a'.repeat(8001) }, references: references.slice(0, 2) }), { code: 'director_material_reference_prompt_too_large' });
  assert.equal(imported, 0);
});

test('cast grouping retains every scoped identity and refuses excess cast, extra locations or unrecognized dependencies', () => {
  const capability = { maxReferenceImages: 2, referenceGrouping: { available: true, maxCharacters: 8, maxLocations: 1 } },
    cast = Array.from({ length: 9 }, (_, index) => ({ id: 'cast-' + index, kind: 'character' })), place = { id: 'room', kind: 'location' };
  assert.deepEqual(directorMaterialReferencePlan([...cast.slice(0, 2), place], capability), { supported: true, nativeInputCount: 2, castPlate: true });
  assert.equal(directorMaterialReferencePlan([...cast.slice(0, 8), place], capability).supported, true);
  assert.equal(directorMaterialReferencePlan([...cast, place], capability).supported, false, 'No identity is discarded merely to fit the adapter capacity.');
  assert.equal(directorMaterialReferencePlan([...cast.slice(0, 2), place, { id: 'outside', kind: 'location' }], capability).supported, false);
  assert.equal(directorMaterialReferencePlan([...cast.slice(0, 2), { id: 'unrecognized', kind: 'prop' }], capability).supported, false);
  const preceding = { id: 'previous-scene', kind: 'opening' };
  const sequential = directorMaterialReferencePlan([...cast.slice(0, 8), place, preceding], capability);
  assert.deepEqual(sequential, { supported: true, nativeInputCount: 2, castPlate: true, sceneCanvas: true });
  assert.equal(directorMaterialReferencePlan([...cast, place, preceding], capability).supported, false);
  assert.equal(directorMaterialReferencePlan([cast[0], place, preceding, { id: 'other-scene', kind: 'opening' }], capability).supported, false);
  assert.equal(directorMaterialReferencePlan([cast[0], place, preceding, { id: 'other-prop', kind: 'prop' }], capability).supported, false);
  assert.equal(directorMaterialReferencePlan([preceding, place], capability).nativeInputCount, 1);
  assert.equal(directorMaterialReferencePlan([preceding, cast[0]], { maxReferenceImages: 1 }).supported, false);
});
