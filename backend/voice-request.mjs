import { isObject as plain } from './plain-values.mjs';
import { fail } from './app-error.mjs';
import { VOICE_TTS_MODEL } from './voice-model-catalog.mjs';
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const text = (value, maximum, label, fallback = '') => {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value)) throw fail(400, `Provide valid ${label} up to ${maximum} characters.`);
  return value;
};
export const SPEECH_TEXT_LIMIT = 3000, DIRECTION_LIMIT = 1000, SPEECH_TAKES = 4;
// The app's own speech model, or a folder of the person's own trained on it: "voxcpm2:<folder>".
export function speechModelId(source = {}) {
  const id = source.modelId ?? source.model ?? VOICE_TTS_MODEL;
  if (typeof id !== 'string' || !/^voxcpm2(?::[^\\/:*?"<>|\x00-\x1f]{1,120})?$/u.test(id) || source.modelId !== undefined && source.model !== undefined && source.modelId !== source.model) throw fail(400, 'Choose VoxCPM2 or a model of your own made from it for speech.');
  return id;
}
export function normalizeVoiceRequest(body = {}) {
  if (!plain(body) || !['tts', 'stt'].includes(body.kind) || !plain(body.settings)) throw fail(400, 'Choose Voice speech generation or transcription settings.');
  if (body.purpose !== undefined && (body.purpose !== 'reference' || body.kind !== 'stt')) throw fail(400, 'Reference transcript assistance must use the speech-to-text action.');
  const source = body.settings;
  const known = body.kind === 'stt' ? ['model', 'modelId', 'language'] : ['model', 'modelId', 'lora', 'text', 'direction', 'directionWords', 'seed', 'format', 'referenceSourceId', 'referenceText'], strange = Object.keys(source).filter(key => !known.includes(key));
  if (strange.length) throw fail(400, `Unsupported Voice settings: ${strange.join(', ').slice(0, 200)}.${body.kind === 'tts' && strange.some(key => ['voice', 'speaker', 'instruction', 'instruct', 'language'].includes(key)) ? ' Say who speaks and how in direction, or give a reference recording.' : ''}`);
  if (body.kind === 'stt') {
    const language = text(source.language, 40, 'speech language', 'Auto');
    if (!/^[A-Za-z][A-Za-z -]{0,39}$/.test(language)) throw fail(400, 'Choose a supported speech language.');
    if (!uuid(body.sourceId)) throw fail(400, 'Choose uploaded or registered audio for transcription.');
    const models = { 'Qwen3-ASR-0.6B': 'qwen3-asr-0.6b', 'qwen3-asr-0.6b': 'qwen3-asr-0.6b', 'whisper-large-v3-turbo': 'whisper-large-v3-turbo', 'openai/whisper-large-v3-turbo': 'whisper-large-v3-turbo' };
    const explicit = source.modelId === undefined ? null : Object.hasOwn(models, source.modelId) && models[source.modelId];
    const alias = source.model === undefined ? null : Object.hasOwn(models, source.model) && models[source.model];
    if (explicit === false || alias === false || explicit && alias && explicit !== alias) throw fail(400, 'Choose Qwen3-ASR 0.6B or Whisper large-v3-turbo for transcription.');
    return { kind: 'stt', settings: { modelId: explicit || alias || 'qwen3-asr-0.6b', language }, sourceId: body.sourceId, ...(body.purpose === 'reference' ? { purpose: 'reference' } : {}) };
  }
  const speech = text(source.text, SPEECH_TEXT_LIMIT, 'speech text').trim();
  if (!speech) throw fail(400, 'Enter text to turn into speech.');
  const modelId = speechModelId(source), lora = text(source.lora, 160, 'voice LoRA').trim();
  if (/[\\/:*?"<>|]/.test(lora)) throw fail(400, 'Choose a voice LoRA by its name in the list.');
  if (source.format !== undefined && source.format !== 'wav') throw fail(400, 'Voice speech currently saves as WAV.');
  const seed = source.seed ?? 0;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647) throw fail(400, 'Choose a speech seed between 0 and 2147483647.');
  const direction = text(source.direction, DIRECTION_LIMIT, 'voice direction').trim(), directionWords = text(source.directionWords, DIRECTION_LIMIT, 'voice direction').trim();
  if (body.referenceSourceId !== undefined && source.referenceSourceId !== undefined && body.referenceSourceId !== source.referenceSourceId) throw fail(400, 'Choose one matching reference recording.');
  const referenceSourceId = body.referenceSourceId ?? source.referenceSourceId, referenceText = text(source.referenceText, 3000, 'reference transcript').trim();
  if (referenceSourceId !== undefined && !uuid(referenceSourceId)) throw fail(400, 'Choose a reference voice recording.');
  if (referenceSourceId === undefined && referenceText) throw fail(400, 'Choose the reference recording these words were spoken in, or leave its transcript out.');
  // Followed exactly, words and all, the recording needs its words; a direction takes only its voice and does not.
  if (referenceSourceId !== undefined && !direction && !referenceText) throw fail(400, 'Enter the exact words spoken in the reference recording.');
  return { kind: 'tts', settings: { modelId, ...(lora ? { lora } : {}), text: speech, direction, ...(direction && directionWords ? { directionWords } : {}), seed, format: 'wav', ...(referenceSourceId === undefined ? {} : { referenceSourceId, referenceText }) },
    ...(referenceSourceId === undefined ? {} : { referenceSourceId }) };
}
