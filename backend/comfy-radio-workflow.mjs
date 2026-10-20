import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { audioGraphFor, audioOutputChoices } from './comfy-music-workflow.mjs';

const fail = message => Object.assign(new Error(message), { statusCode: 400 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = schema => ({...schema?.input?.required,...schema?.input?.optional});
const kind = spec => Array.isArray(spec?.[0]) ? 'COMBO' : spec?.[0];
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const speakers = ['vivian','serena','uncle_fu','dylan','eric','ryan','aiden','ono_anna','sohee'];
const labels = ['Vivian','Serena','Uncle Fu','Dylan','Eric','Ryan','Aiden','Ono Anna','Sohee'];
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
export const RADIO_LIMITS = { cast:8, lines:60, text:1000, totalText:12000, instruct:500, seconds:600 };

function compatible(schema, contract) {
  const input = fields(schema);
  return !!schema?.input && schema.output?.[0] === 'AUDIO'
    && Object.entries(contract).every(([name,type]) => kind(input[name]) === type)
    && Object.keys(schema.input.required ?? {}).every(name => Object.hasOwn(contract,name));
}

export function inspectRadioCatalog({schemas = {}, connection = {}} = {}) {
  const speech = compatible(schemas.AWIWRadioSpeech,{model:'COMBO',language:'COMBO',script_json:'STRING',seed:'INT'});
  const mix = compatible(schemas.AWIWRadioMix,{audio:'AUDIO',background:'AUDIO',volume_db:'FLOAT',loop:'BOOLEAN'});
  const formats = Object.keys(audioOutputChoices(schemas));
  const models = speech ? (choices(fields(schemas.AWIWRadioSpeech).model) ?? []).filter(name => typeof name === 'string' && name.length <= 500 && !/[<>:"|?*\x00-\x1f]/.test(name) && !name.startsWith('[') && !name.replaceAll('\\','/').split('/').some(part=>!part || part==='.' || part==='..')) : [];
  const languages = speech ? (choices(fields(schemas.AWIWRadioSpeech).language) ?? []).filter(value => ['Korean','English'].includes(value)) : ['Korean','English'];
  const connected = connection.connection === undefined || connection.connection === 'connected';
  const preview = schemas.PreviewAudio, previewFields = fields(preview);
  const voicePreviewSupported = !!preview?.output_node && previewFields.audio?.[0] === 'AUDIO'
    && (!preview.python_module || preview.python_module === 'comfy_extras.nodes_audio')
    && Object.keys(preview.input?.required ?? {}).every(name => name === 'audio');
  const missingNodes = [...(!speech ? ['AWIWRadioSpeech'] : []),...(!formats.length ? ['SaveAudio'] : [])];
  return {recipeId:'qwen3-tts-custom-voice',ready:connected && !missingNodes.length && models.length > 0 && languages.length > 0,
    missingNodes,models,languages,formats,speakers:speakers.map((id,index)=>({id,label:labels[index]})),limits:RADIO_LIMITS,
    voicePreviewSupported,
    backgroundSupported:mix && fields(schemas.LoadAudio).audio?.[0] !== undefined && schemas.LoadAudio?.output?.[0] === 'AUDIO',
    defaults:{model:models[0] ?? '',language:'Korean',cast:[],lines:[],seed:0,format:formats.includes('flac')?'flac':formats[0]??'flac',folder:'',background:null},
    reasonCode:!connected?'startEnvironment':!speech?'radioSpeech':!models.length?'radioModel':!formats.length?'radioSave':!languages.length?'radioLanguages':'',
    reasonValues:{},
    reason:!connected?'Start the selected ComfyUI environment in Launcher.'
      :!speech?'Install the optional AWIW Radio speech nodes and restart ComfyUI.'
        :!models.length?'Set up the isolated Qwen3-TTS speech environment and complete 1.7B CustomVoice model, then refresh.'
          :!formats.length?'Update ComfyUI for compatible native audio save nodes.':!languages.length?'Refresh the Radio speech language options.':''};
}

// A voice audition uses the same speech engine, but only a native temporary
// preview output. It never compiles an episode saver or background mixer.
export function compileRadioVoicePreview({body, schemas = {}, connection = {}} = {}) {
  if (!plain(body) || Object.keys(body).some(key => !['requestId','model','language','character','text','seed','executionBinding'].includes(key))
    || !identity(body.requestId) || !plain(body.character) || typeof body.text !== 'string' || !body.text.trim() || body.text.length > 240) throw fail('Provide one character and a voice preview sentence within 240 characters.');
  const catalog = inspectRadioCatalog({schemas,connection});
  if (!catalog.voicePreviewSupported) throw fail('Update ComfyUI for native temporary audio previews.');
  const settings = normalizeRadioSettings({model:body.model,language:body.language,cast:[body.character],
    lines:[{id:'voice-preview',castId:body.character.id,text:body.text,pause:0}],seed:body.seed,
    format:catalog.defaults.format,folder:'',background:null},catalog);
  const {role,...character}=settings.cast[0];
  const prompt = {
    '1':{class_type:'AWIWRadioSpeech',inputs:{model:settings.model,language:settings.language,script_json:JSON.stringify({cast:[character],lines:settings.lines}),seed:settings.seed},_meta:{title:'Preview character voice'}},
    '2':{class_type:'PreviewAudio',inputs:{audio:['1',0]},_meta:{title:'Temporary voice preview'}},
  };
  validatePrompt(prompt);
  const graph = audioGraphFor(prompt,schemas);
  graph.extra.awiw_composer = {version:1,kind:'radio-voice-preview',recipeId:catalog.recipeId,settings:structuredClone(settings)};
  return {prompt,graph,settings,recipeId:catalog.recipeId,requestId:body.requestId,name:`Voice preview · ${character.name}`};
}

export function normalizeRadioScript({cast,lines} = {}) {
  const limits = RADIO_LIMITS;
  if (!Array.isArray(cast) || !cast.length || cast.length > limits.cast || !Array.isArray(lines) || !lines.length || lines.length > limits.lines) throw fail('Provide 1–8 characters and 1–60 dialogue lines.');
  const names = new Set(), ids = new Set(), lineIds = new Set();
  const text = (value,max,label) => {
    if (typeof value !== 'string' || !value.trim() || value.length > max || /[\0\x01-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw fail(`${label} is empty or exceeds ${max} characters.`);
    return value.trim();
  };
  const optionalText = (source,key,max,label) => {
    if (!Object.hasOwn(source,key)) return {};
    const value=source[key];
    if (typeof value !== 'string' || value.length > max || /[\0\x01-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw fail(`Keep ${label} within ${max} characters without control characters.`);
    return {[key]:value.trim()};
  };
  const normalizedCast = cast.map(character => {
    if (!plain(character) || Object.keys(character).some(key=>!['id','name','speaker','instruct','role'].includes(key)) || !identity(character.id) || ids.has(character.id)) throw fail('Each character needs a unique identifier.');
    ids.add(character.id);
    const name = text(character.name,60,'Character name');
    if (names.has(name.toLowerCase())) throw fail('Character names must be distinct.'); names.add(name.toLowerCase());
    if (!speakers.includes(character.speaker)) throw fail('Choose a supported preset voice for each character.');
    const instruct = character.instruct ?? '';
    if (typeof instruct !== 'string' || instruct.length > limits.instruct || /[\0\x01-\x08\x0b\x0c\x0e-\x1f]/.test(instruct)) throw fail('Keep character direction within 500 characters without control characters.');
    if (Object.hasOwn(character,'role') && !['character','narrator'].includes(character.role)) throw fail('Choose character or narrator for each cast role.');
    return {id:character.id,name,speaker:character.speaker,instruct:instruct.trim(),...(Object.hasOwn(character,'role')?{role:character.role}:{})};
  });
  let total = 0;
  const normalizedLines = lines.map(line => {
    if (!plain(line) || Object.keys(line).some(key=>!['id','castId','text','pause','note','instruct'].includes(key)) || !identity(line.id) || lineIds.has(line.id) || !ids.has(line.castId)) throw fail('Each dialogue line must belong to a current character and have a unique identifier.');
    lineIds.add(line.id); const spoken = text(line.text,limits.text,'Dialogue'); total += spoken.length;
    const pause = line.pause ?? .4;
    if (typeof pause !== 'number' || !Number.isFinite(pause) || pause < 0 || pause > 5) throw fail('The pause after a line must be between 0 and 5 seconds.');
    return {id:line.id,castId:line.castId,text:spoken,pause,
      ...optionalText(line,'note',500,'scene notes'),...optionalText(line,'instruct',250,'line delivery instructions')};
  });
  if (total > limits.totalText) throw fail('Keep one radio drama within 12,000 spoken characters.');
  return {cast:normalizedCast,lines:normalizedLines};
}

export function normalizeRadioSettings(settings,catalog) {
  if (!catalog.ready) throw withComposerHint(fail(catalog.reason), catalog);
  if (!plain(settings) || Object.keys(settings).some(key=>!['model','language','cast','lines','seed','format','folder','background'].includes(key))) throw fail('Provide supported Radio generation settings.');
  const s = {...catalog.defaults,...structuredClone(settings),...normalizeRadioScript(settings)};
  if (!catalog.models.includes(s.model) || !catalog.languages.includes(s.language)) throw withComposerHint(fail('Select an installed speech model and supported language.'), { reasonCode: 'radioChooseModel' });
  if (!Number.isSafeInteger(s.seed) || s.seed < 0) throw fail('The seed must be a nonnegative safe integer.');
  if (!catalog.formats.includes(s.format)) throw fail('Select an audio format supported by the connected ComfyUI.');
  if (typeof s.folder !== 'string' || s.folder.length > 180) throw fail('Choose a valid save subfolder.');
  s.folder = s.folder.replaceAll('\\','/');
  if (s.folder && s.folder.split('/').some(part=>!part || part==='.' || part==='..' || /[<>:"|?*%\x00-\x1f]/.test(part) || /[ .]$/.test(part) || reserved.test(part))) throw fail('Use a relative save subfolder without reserved names or date-format tokens.');
  if (s.background != null) {
    const b = s.background;
    if (!plain(b) || Object.keys(b).some(key=>!['assetId','volumeDb','loop','revision','filename'].includes(key)) || !identity(b.assetId) || typeof b.volumeDb !== 'number' || !Number.isFinite(b.volumeDb) || b.volumeDb < -60 || b.volumeDb > 0 || typeof b.loop !== 'boolean') throw fail('Choose a registered audio asset and a background level between -60 and 0 dB.');
    if (!catalog.backgroundSupported) throw fail('Update the Radio audio mixing nodes before adding background audio.');
    s.background = {assetId:b.assetId,volumeDb:b.volumeDb,loop:b.loop};
  }
  return s;
}

export function radioOutputPrefix(folder,now=new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw fail('The output date is unavailable.');
  const date = [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
  return folder ? `${folder}/AWIW_Radio` : `AWIW/Radio/${date}/Radio`;
}

export function compileRadioWorkflow({settings,schemas = {},connection = {},backgroundFile = '',backgroundRevision = '',backgroundName = '',now = new Date()} = {}) {
  const catalog = inspectRadioCatalog({schemas,connection}),s=normalizeRadioSettings(settings,catalog);
  if (s.background) {
    if (!/^awiw_radio\/[a-f0-9]{64}\.(flac|mp3|wav|ogg|oga|opus|m4a|aac)$/i.test(backgroundFile)) throw fail('Prepare the selected background audio in the local ComfyUI input folder first.');
    Object.assign(s.background,{revision:backgroundRevision,filename:backgroundName});
  }
  const outputPrefix = radioOutputPrefix(s.folder,now);
  const prompt = {}, add = (class_type,inputs,title) => {const id=String(Object.keys(prompt).length+1);prompt[id]={class_type,inputs,_meta:{title}};return [id,0];};
  // Scene notes and cast-role labels remain in the archived recipe. They are
  // not speech inputs, and changing only a note should not invalidate audio.
  const speechScript={cast:s.cast.map(({role,...character})=>character),lines:s.lines.map(({note,...line})=>line)};
  let audio = add('AWIWRadioSpeech',{model:s.model,language:s.language,script_json:JSON.stringify(speechScript),seed:s.seed},'Read character dialogue');
  if (s.background) {
    const background = add('LoadAudio',{audio:backgroundFile},'Background audio from Assets');
    audio = add('AWIWRadioMix',{audio,background,volume_db:s.background.volumeDb,loop:s.background.loop},'Mix dialogue and background');
  }
  const saver = audioOutputChoices(schemas)[s.format];
  add(saver.type,{audio,filename_prefix:outputPrefix,...saver.inputs},`Save ${s.format.toUpperCase()} radio drama`);
  let graph;
  // Native LoadAudio accepts existing input subpaths but lists only top-level
  // files in its combo. Extend only this compile's menu with the server-staged,
  // validated private path; keep all other live schema checks intact.
  let graphSchemas=schemas;
  if(s.background) {
    graphSchemas=structuredClone(schemas);
    const input=fields(graphSchemas.LoadAudio).audio;
    const menu=choices(input);
    if(!Array.isArray(menu)) throw fail('Refresh compatible native background audio loading nodes.');
    if(!menu.includes(backgroundFile)) menu.push(backgroundFile);
  }
  try { graph = audioGraphFor(prompt,graphSchemas); } catch(error) { error.message=error.message.replace(/Music|music/g,'Radio'); throw error; }
  validatePrompt(prompt);
  graph.extra.awiw_composer={version:1,kind:'radio',recipeId:catalog.recipeId,settings:structuredClone(s)};
  return {prompt,graph,settings:s,recipeId:catalog.recipeId,name:'AWIW · Radio Drama',outputPrefix};
}
