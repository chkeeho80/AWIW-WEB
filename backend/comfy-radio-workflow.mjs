// What is left of the removed Radio drama: reading the recorded settings of radio recordings that are still in the Library.
import { withComposerHint } from './comfy-composer-hints.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(400, message);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const speakers = ['vivian','serena','uncle_fu','dylan','eric','ryan','aiden','ono_anna','sohee'];
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const RADIO_LIMITS = { cast:8, lines:60, text:1000, totalText:12000, instruct:500, seconds:600 };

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
