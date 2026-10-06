import test from 'node:test';
import assert from 'node:assert/strict';
import { compileRadioWorkflow, inspectRadioCatalog, normalizeRadioScript, normalizeRadioSettings, radioOutputPrefix } from '../backend/comfy-radio-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { musicFixtureSchemas } from './helpers/comfy-music-fixture.mjs';

const MODEL = 'Qwen3-TTS-12Hz-1.7B-CustomVoice';
const STAGED = 'awiw_radio/' + 'a'.repeat(64) + '.flac';
const now = new Date(2026, 8, 30, 9);
function schemasFixture() {
  const schemas = musicFixtureSchemas();
  schemas.AWIWRadioSpeech = {
    input: { required: { model: [[MODEL], {}], language: [['Korean', 'English'], {}],
      script_json: ['STRING', { multiline: true, dynamic_prompts: false }], seed: ['INT', { min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 }] } },
    output: ['AUDIO'], output_name: ['audio'], output_node: false, python_module: 'custom_nodes.awiw_radio_nodes',
  };
  schemas.AWIWRadioMix = {
    input: { required: { audio: ['AUDIO'], background: ['AUDIO'], volume_db: ['FLOAT', { min: -60, max: 0, default: -18 }], loop: ['BOOLEAN', { default: true }] } },
    output: ['AUDIO'], output_name: ['audio'], output_node: false, python_module: 'custom_nodes.awiw_radio_nodes',
  };
  schemas.LoadAudio = { input: { required: { audio: [['example.wav'], { audio_upload: true }] } },
    output: ['AUDIO'], output_name: ['audio'], output_node: false, python_module: 'comfy_extras.nodes_audio' };
  return schemas;
}
const settingsFixture = () => ({ model: MODEL, language: 'Korean', seed: 42, format: 'flac', folder: '', background: null,
  cast: [{ id: 'narrator', name: '해설', speaker: 'sohee', instruct: '차분하게 이야기한다.' },
    { id: 'guest', name: '손님', speaker: 'aiden', instruct: '' }],
  lines: [{ id: 'line1', castId: 'narrator', text: '아침에 문이 열렸다.', pause: .4 },
    { id: 'line2', castId: 'guest', text: '안녕하세요.', pause: 0 }] });
const compile = (settings = settingsFixture(), schemas = schemasFixture(), extra = {}) => compileRadioWorkflow({ settings, schemas, now, ...extra });
const entry = (result, type) => Object.entries(result.prompt).find(([, value]) => value.class_type === type);
const bad = callback => assert.throws(callback, error => error.statusCode === 400);

test('Radio catalog requires the optional speech runtime/model and compatible native save nodes', () => {
  const schemas = schemasFixture(), catalog = inspectRadioCatalog({ schemas });
  assert.equal(catalog.ready, true); assert.deepEqual(catalog.models, [MODEL]);
  assert.deepEqual(catalog.languages, ['Korean', 'English']); assert.deepEqual(catalog.formats, ['flac', 'mp3']);
  assert.equal(catalog.backgroundSupported, true); assert.equal(catalog.recipeId, 'qwen3-tts-custom-voice');
  assert.deepEqual(catalog.speakers.map(item => item.id), ['vivian', 'serena', 'uncle_fu', 'dylan', 'eric', 'ryan', 'aiden', 'ono_anna', 'sohee']);
  assert.deepEqual(catalog.limits, { cast: 8, lines: 60, text: 1000, totalText: 12000, instruct: 500, seconds: 600 });
  assert.match(inspectRadioCatalog({ schemas, connection: { connection: 'offline' } }).reason, /Launcher/);
  schemas.AWIWRadioSpeech.input.required.model[0] = ['[Setup required: install Radio speech runtime and model]'];
  const missing = inspectRadioCatalog({ schemas });
  assert.equal(missing.ready, false); assert.deepEqual(missing.models, []); assert.match(missing.reason, /isolated.*1\.7B/);
  bad(() => compile(undefined, schemas));
});

test('Radio catalog accepts installed nested aliases but hides placeholders and unsafe model paths', () => {
  const schemas = schemasFixture(), alias = 'voices/' + MODEL;
  schemas.AWIWRadioSpeech.input.required.model = ['COMBO', { options: [MODEL, alias, '[Setup needed]', '../escape', '/absolute',
    'C:\\models\\speech', 'voices//bad', 'voices/./bad', 'voices/../bad', 'bad\0model', 'bad?model', ''] }];
  assert.deepEqual(inspectRadioCatalog({ schemas }).models, [MODEL, alias]);
  assert.equal(entry(compile({ ...settingsFixture(), model: alias }, schemas), 'AWIWRadioSpeech')[1].inputs.model, alias);
  for (const model of ['../escape', 'other-uninstalled-model', 'C:\\models\\speech']) bad(() => compile({ ...settingsFixture(), model }, schemas));
});

test('catalog contract changes block speech, while optional background support can be absent', () => {
  for (const change of [
    s => { delete s.AWIWRadioSpeech; },
    s => { s.AWIWRadioSpeech.output[0] = 'STRING'; },
    s => { s.AWIWRadioSpeech.input.required.script_json[0] = 'AUDIO'; },
    s => { s.AWIWRadioSpeech.input.required.new_required = ['STRING']; },
    s => { s.AWIWRadioSpeech.input.required.language[0] = ['unsupported']; },
    s => { delete s.SaveAudioAdvanced; delete s.SaveAudio; delete s.SaveAudioMP3; },
  ]) {
    const schemas = schemasFixture(); change(schemas);
    const catalog = inspectRadioCatalog({ schemas }); assert.equal(catalog.ready, false); assert.ok(catalog.reason);
    bad(() => compile(undefined, schemas));
  }
  for (const change of [s => { delete s.AWIWRadioMix; }, s => { s.AWIWRadioMix.input.required.loop[0] = 'INT'; }, s => { delete s.LoadAudio; }]) {
    const schemas = schemasFixture(); change(schemas);
    assert.equal(inspectRadioCatalog({ schemas }).ready, true); assert.equal(inspectRadioCatalog({ schemas }).backgroundSupported, false);
    assert.ok(entry(compile(undefined, schemas), 'AWIWRadioSpeech'));
    bad(() => compile({ ...settingsFixture(), background: { assetId: 'bg1', volumeDb: -18, loop: true } }, schemas, { backgroundFile: STAGED }));
  }
});

test('script normalization preserves all character directions, trims text, and rejects ambiguous cast/line relationships', () => {
  const settings = settingsFixture(); settings.cast[0].name = '  해설  '; settings.cast[0].instruct = '  차분하게  ';
  settings.lines[0].text = '  첫 번째 대사.  '; delete settings.lines[0].pause;
  const before = structuredClone(settings), script = normalizeRadioScript(settings);
  assert.equal(script.cast[0].name, '해설'); assert.equal(script.cast[0].instruct, '차분하게');
  assert.deepEqual(script.lines[0], { id: 'line1', castId: 'narrator', text: '첫 번째 대사.', pause: .4 });
  assert.deepEqual(settings, before);
  for (const change of [
    s => { s.cast = []; }, s => { s.lines = []; },
    s => { s.cast[1].id = s.cast[0].id; }, s => { s.cast[1].name = ' 해설 '; },
    s => { s.cast[0].speaker = 'unknown'; }, s => { s.cast[0].id = '../cast'; },
    s => { s.cast[0].name = 'x'.repeat(61); }, s => { s.cast[0].instruct = 'x'.repeat(501); },
    s => { s.cast[0].instruct = '\0'; }, s => { s.cast[0].instruct = '\x01'; }, s => { s.cast[0].extra = true; },
    s => { s.lines[1].id = s.lines[0].id; }, s => { s.lines[0].castId = 'absent'; },
    s => { s.lines[0].text = '  '; }, s => { s.lines[0].text = 'x'.repeat(1001); }, s => { s.lines[0].text = '\x01'; },
    s => { s.lines[0].id = 'x'.repeat(81); }, s => { s.lines[0].path = '/tmp/unsafe'; },
    ...[-.1, 5.1, NaN, Infinity, '1', false].map(pause => s => { s.lines[0].pause = pause; }),
  ]) { const s = settingsFixture(); change(s); bad(() => normalizeRadioScript(s)); }
  const english = settingsFixture(); english.cast[0].name = 'Host'; english.cast[1].name = ' host ';
  bad(() => normalizeRadioScript(english));
});

test('script limits allow 8 characters, 60 short lines, and 12000 spoken characters without permitting larger jobs', () => {
  const base = settingsFixture();
  base.cast = Array.from({ length: 8 }, (_, i) => ({ id: 'cast' + i, name: 'Name ' + i, speaker: 'sohee', instruct: 'x'.repeat(500) }));
  base.lines = Array.from({ length: 60 }, (_, i) => ({ id: 'line' + i, castId: base.cast[i % 8].id, text: 'x'.repeat(200), pause: i % 2 ? 5 : 0 }));
  assert.equal(normalizeRadioScript(base).lines.length, 60);
  const ninth = structuredClone(base); ninth.cast.push({ id: 'cast8', name: 'Name 8', speaker: 'sohee', instruct: '' }); bad(() => normalizeRadioScript(ninth));
  const extraLine = structuredClone(base); extraLine.lines.push({ id: 'line60', castId: 'cast0', text: 'x', pause: 0 }); bad(() => normalizeRadioScript(extraLine));
  const extraText = structuredClone(base); extraText.lines[0].text += 'x'; bad(() => normalizeRadioScript(extraText));
});

test('optional cast roles, scene notes and line delivery stay separate from spoken text', () => {
  const settings=settingsFixture();
  settings.cast[0].role='narrator';settings.cast[1].role='character';
  Object.assign(settings.lines[0],{note:'  민지가 봉투를 집어 든다.  ',instruct:'  A brief, curious question.  '});
  Object.assign(settings.lines[1],{note:'',instruct:''});
  const before=structuredClone(settings),script=normalizeRadioScript(settings);
  assert.equal(script.cast[0].role,'narrator');assert.equal(script.cast[1].role,'character');
  assert.deepEqual(script.lines[0],{...settings.lines[0],note:'민지가 봉투를 집어 든다.',instruct:'A brief, curious question.'});
  assert.equal(script.lines[0].text,settings.lines[0].text);assert.deepEqual(settings,before);
  assert.deepEqual(script.lines[1],settings.lines[1],'explicit empty optional fields stay explicit');
  const legacy=normalizeRadioScript(settingsFixture());
  assert.equal(Object.hasOwn(legacy.cast[0],'role'),false);
  assert.equal(Object.hasOwn(legacy.lines[0],'note'),false);assert.equal(Object.hasOwn(legacy.lines[0],'instruct'),false);
  for(const value of [null,false,0,{},[],undefined,'', 'voiceover']){
    const badRole=settingsFixture();badRole.cast[0].role=value;bad(()=>normalizeRadioScript(badRole));
  }
  for(const [key,max]of [['note',500],['instruct',250]]){
    const atLimit=settingsFixture();atLimit.lines[0][key]='x'.repeat(max);assert.equal(normalizeRadioScript(atLimit).lines[0][key].length,max);
    for(const value of [null,false,0,{},[],undefined,'\0','\x01','x'.repeat(max+1)]){
      const invalid=settingsFixture();invalid.lines[0][key]=value;bad(()=>normalizeRadioScript(invalid));
    }
  }
});

test('speech compilation excludes scene notes and role labels while its recipe retains them', () => {
  const settings=settingsFixture();settings.cast[0].role='narrator';settings.cast[1].role='character';
  Object.assign(settings.lines[0],{note:'Do not say this scene description.',instruct:'Speak this line gently.'});
  const result=compile(settings),speech=entry(result,'AWIWRadioSpeech')[1],payload=JSON.parse(speech.inputs.script_json);
  assert.deepEqual(payload.cast,settings.cast.map(({role,...member})=>member));
  assert.deepEqual(payload.lines,settings.lines.map(({note,...line})=>line));
  assert.equal(Object.hasOwn(payload.lines[0],'note'),false);assert.equal(Object.hasOwn(payload.cast[0],'role'),false);
  assert.equal(payload.lines[0].text,settings.lines[0].text);assert.equal(payload.lines[0].instruct,settings.lines[0].instruct);
  assert.deepEqual(result.settings,settings);assert.deepEqual(result.graph.extra.awiw_composer.settings,settings);
  const memoOnly=structuredClone(settings);memoOnly.lines[0].note='A revised scene description.';memoOnly.cast[0].role='character';
  assert.equal(entry(compile(memoOnly),'AWIWRadioSpeech')[1].inputs.script_json,speech.inputs.script_json,'nonspoken metadata does not change the speech node input/cache');
  const largest=settingsFixture();
  largest.cast=Array.from({length:8},(_,i)=>({id:'cast'+i,name:'Name '+i,speaker:'sohee',instruct:'c'.repeat(500),role:'character'}));
  largest.lines=Array.from({length:60},(_,i)=>({id:'line'+i,castId:'cast'+i%8,text:'x'.repeat(200),pause:0,note:'n'.repeat(500),instruct:'i'.repeat(250)}));
  assert.ok(entry(compile(largest),'AWIWRadioSpeech')[1].inputs.script_json.length<64000);
});

test('voice-only compile submits ordered dialogue and archives an independent generation recipe', () => {
  const schemas = schemasFixture(), settings = settingsFixture(), before = structuredClone({ schemas, settings });
  const result = compile(settings, schemas), [speechId, speech] = entry(result, 'AWIWRadioSpeech'), [, saver] = entry(result, 'SaveAudioAdvanced');
  assert.equal(Object.keys(result.prompt).length, 2); assert.equal(speech.inputs.model, MODEL); assert.equal(speech.inputs.seed, 42);
  assert.deepEqual(JSON.parse(speech.inputs.script_json), { cast: settings.cast, lines: settings.lines });
  assert.deepEqual(saver.inputs.audio, [speechId, 0]); assert.equal(saver.inputs.format, 'flac');
  assert.equal(saver.inputs.filename_prefix, 'AWIW/Radio/2026-09-30/Radio');
  assert.deepEqual(result.graph.extra.awiw_composer, { version: 1, kind: 'radio', recipeId: 'qwen3-tts-custom-voice', settings });
  assert.deepEqual({ schemas, settings }, before); assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  settings.cast[0].name = 'Changed caller'; settings.lines[0].text = 'Changed caller';
  assert.equal(result.settings.cast[0].name, '해설'); assert.equal(result.graph.extra.awiw_composer.settings.lines[0].text, '아침에 문이 열렸다.');
  result.settings.lines[0].text = 'Changed result';
  assert.equal(result.graph.extra.awiw_composer.settings.lines[0].text, '아침에 문이 열렸다.');
});

test('background compile accepts only server-staged private paths and extends a cloned native menu', () => {
  for (const menu of [['example.wav'], []]) {
    const schemas = schemasFixture(); schemas.LoadAudio.input.required.audio[0] = menu;
    const settings = { ...settingsFixture(), background: { assetId: 'bg1', volumeDb: -24, loop: false, revision: 'client-lie', filename: '../client-lie' } };
    const before = structuredClone(schemas), result = compile(settings, schemas, { backgroundFile: STAGED, backgroundRevision: 'verified-revision', backgroundName: 'Background.flac' });
    const [speechId] = entry(result, 'AWIWRadioSpeech'), [loadId, load] = entry(result, 'LoadAudio'), [mixId, mix] = entry(result, 'AWIWRadioMix');
    assert.equal(load.inputs.audio, STAGED); assert.deepEqual(mix.inputs, { audio: [speechId, 0], background: [loadId, 0], volume_db: -24, loop: false });
    assert.deepEqual(entry(result, 'SaveAudioAdvanced')[1].inputs.audio, [mixId, 0]);
    assert.deepEqual(result.settings.background, { assetId: 'bg1', volumeDb: -24, loop: false, revision: 'verified-revision', filename: 'Background.flac' });
    assert.deepEqual(schemas, before, 'staged path must never mutate the global live object_info menu');
    const parserSchemas = structuredClone(schemas); parserSchemas.LoadAudio.input.required.audio[0].push(STAGED);
    assert.deepEqual(normalizeWorkflow(result.graph, parserSchemas).prompt, result.prompt);
    const byId = new Map(result.graph.nodes.map(node => [node.id, node]));
    for (const [id, source, slot, target, inputSlot, type] of result.graph.links) {
      assert.equal(type, 'AUDIO'); assert.equal(byId.get(target).inputs[inputSlot].link, id); assert.ok(byId.get(source).outputs[slot].links.includes(id));
    }
  }
  for (const backgroundFile of ['', 'example.wav', '../outside.wav', '/input/awiw_radio/' + 'a'.repeat(64) + '.flac',
    STAGED + ' [input]', 'awiw_radio/' + 'a'.repeat(63) + '.flac', 'awiw_radio/' + 'a'.repeat(64) + '.exe', STAGED + '/other']) {
    bad(() => compile({ ...settingsFixture(), background: { assetId: 'bg1', volumeDb: -18, loop: true } }, undefined, { backgroundFile }));
  }
});

test('current native LoadAudio COMBO options support staged subpaths without relaxing other schema checks', () => {
  const settings = { ...settingsFixture(), background: { assetId: 'bg1', volumeDb: -18, loop: true } };
  for (const options of [['example.wav'], []]) {
    const schemas = schemasFixture(); schemas.LoadAudio.input.required.audio = ['COMBO', { options, audio_upload: true }];
    const before = structuredClone(schemas), result = compile(settings, schemas, { backgroundFile: STAGED });
    assert.equal(entry(result, 'LoadAudio')[1].inputs.audio, STAGED);
    assert.equal(result.graph.nodes.find(node => node.type === 'LoadAudio').widgets_values_named.audio, STAGED);
    assert.deepEqual(schemas, before, 'native COMBO options must remain unchanged in the live schema');
    const parserSchemas = structuredClone(schemas); parserSchemas.LoadAudio.input.required.audio[1].options.push(STAGED);
    assert.deepEqual(normalizeWorkflow(result.graph, parserSchemas).prompt, result.prompt);
    bad(() => compile(settings, schemas, { backgroundFile: 'example.wav' }));
    const changed = structuredClone(schemas); changed.LoadAudio.input.required.new_native_required = ['STRING'];
    bad(() => compile(settings, changed, { backgroundFile: STAGED }));
    const bounded = structuredClone(schemas); bounded.AWIWRadioMix.input.required.volume_db[1].max = -20;
    bad(() => compile(settings, bounded, { backgroundFile: STAGED }));
  }
});

test('native format availability, dynamic save controls and schema numeric bounds remain enforced', () => {
  const schemas = schemasFixture(); schemas.SaveAudioAdvanced.input.required.format[1].options.push({ key: 'wav', inputs: { required: {} } });
  assert.deepEqual(inspectRadioCatalog({ schemas }).formats, ['flac', 'wav', 'mp3']);
  for (const format of ['flac', 'wav', 'mp3']) {
    const result = compile({ ...settingsFixture(), format, language: 'English' }, schemas);
    assert.equal(entry(result, 'SaveAudioAdvanced')[1].inputs.format, format);
    if (format === 'mp3') assert.equal(entry(result, 'SaveAudioAdvanced')[1].inputs['format.quality'], 'V0');
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  }
  const legacy = schemasFixture(); delete legacy.SaveAudioAdvanced;
  assert.ok(entry(compile(undefined, legacy), 'SaveAudio')); assert.ok(entry(compile({ ...settingsFixture(), format: 'mp3' }, legacy), 'SaveAudioMP3'));
  legacy.SaveAudioMP3.python_module = 'custom_nodes.unverified'; assert.deepEqual(inspectRadioCatalog({ schemas: legacy }).formats, ['flac']);
  const bounded = schemasFixture(); bounded.AWIWRadioSpeech.input.required.seed[1].max = 10;
  bad(() => compile(undefined, bounded));
});

test('settings reject client paths, unsafe seeds, extra graph fields and invalid background controls', () => {
  for (const values of [{ seed: -1 }, { seed: 1.2 }, { seed: Number.MAX_SAFE_INTEGER + 1 }, { seed: '42' }, { seed: NaN },
    { language: 'Japanese' }, { format: 'ogg' }, { model: 'uninstalled' }, { prompt: {} }, { graph: {} },
    { background: { assetId: 'bg1', volumeDb: 1, loop: true } }, { background: { assetId: 'bg1', volumeDb: -61, loop: true } },
    { background: { assetId: 'bg1', volumeDb: NaN, loop: true } }, { background: { assetId: '../bg1', volumeDb: -18, loop: true } },
    { background: { assetId: 'bg1', volumeDb: -18, loop: 'yes' } }, { background: { assetId: 'bg1', volumeDb: -18, loop: true, path: 'C:\\private.wav' } },
  ]) bad(() => compile({ ...settingsFixture(), ...values }));
  const schemas = schemasFixture(), catalog = inspectRadioCatalog({ schemas });
  const normalized = normalizeRadioSettings({ ...settingsFixture(), background: { assetId: 'bg1', volumeDb: -60, loop: false, revision: 'untrusted', filename: 'untrusted' } }, catalog);
  assert.deepEqual(normalized.background, { assetId: 'bg1', volumeDb: -60, loop: false });
});

test('output prefixes resolve dates before generation and accept only safe relative subfolders', () => {
  assert.equal(radioOutputPrefix('', now), 'AWIW/Radio/2026-09-30/Radio');
  assert.equal(compile({ ...settingsFixture(), folder: '작품\\Radio drama' }).outputPrefix, '작품/Radio drama/AWIW_Radio');
  assert.equal(compile({ ...settingsFixture(), folder: 'Radio.Draft-1' }).outputPrefix, 'Radio.Draft-1/AWIW_Radio');
  for (const folder of ['../escape', '.', '/absolute', 'C:\\outside', 'Radio//Draft', 'Radio/', 'Radio/..', 'Radio/%date:yyyy-MM-dd%',
    'CON', 'con.txt', 'Radio/NUL', 'COM1', 'LPT9.txt', 'Radio.', 'Radio ', 'Radio\0name', 'Radio:name', 'x'.repeat(181)]) {
    bad(() => compile({ ...settingsFixture(), folder }));
  }
  bad(() => compile(undefined, undefined, { now: new Date('invalid') }));
});
