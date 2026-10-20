const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const text = (value, maximum, label, fallback = '') => {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value)) throw fail(400, `Provide valid ${label} up to ${maximum} characters.`);
  return value;
};
export const TTS_DEFAULT = 'qwen3-tts-custom-voice';
export const TTS_SMALL = 'qwen3-tts-0.6b-custom-voice';
export const TTS_REFERENCE = 'cosyvoice3-0.5b';
const ttsAliases = { [TTS_DEFAULT]: TTS_DEFAULT, 'Qwen3-TTS-12Hz-1.7B-CustomVoice': TTS_DEFAULT,
  [TTS_SMALL]: TTS_SMALL, 'Qwen3-TTS-12Hz-0.6B-CustomVoice': TTS_SMALL,
  [TTS_REFERENCE]: TTS_REFERENCE, 'Fun-CosyVoice3-0.5B-2512': TTS_REFERENCE };
export function ttsModelId(source) {
  const explicit = source.modelId === undefined ? null : Object.hasOwn(ttsAliases, source.modelId) && ttsAliases[source.modelId];
  const alias = source.model === undefined ? null : Object.hasOwn(ttsAliases, source.model) && ttsAliases[source.model];
  if (explicit === false || alias === false || explicit && alias && explicit !== alias) throw fail(400, 'Choose a supported Qwen3-TTS or CosyVoice3 model.');
  return explicit || alias || TTS_DEFAULT;
}
export function normalizeVoiceRequest(body = {}) {
  if (!plain(body) || !['tts', 'stt'].includes(body.kind) || !plain(body.settings)) throw fail(400, 'Choose Voice speech generation or transcription settings.');
  if (body.purpose !== undefined && (body.purpose !== 'reference' || body.kind !== 'stt')) throw fail(400, 'Reference transcript assistance must use the speech-to-text action.');
  const source = body.settings;
  if (Object.keys(source).some(key => !['model', 'modelId', 'text', 'language', 'voice', 'speaker', 'instruction', 'instruct', 'seed', 'format', 'referenceSourceId', 'referenceText'].includes(key))) throw fail(400, 'Unsupported Voice settings.');
  const language = text(source.language, 40, 'speech language', 'Auto');
  if (!/^[A-Za-z][A-Za-z -]{0,39}$/.test(language)) throw fail(400, 'Choose a supported speech language.');
  if (body.kind === 'stt') {
    if (!uuid(body.sourceId)) throw fail(400, 'Choose uploaded or registered audio for transcription.');
    const models = { 'Qwen3-ASR-0.6B': 'qwen3-asr-0.6b', 'qwen3-asr-0.6b': 'qwen3-asr-0.6b', 'whisper-large-v3-turbo': 'whisper-large-v3-turbo', 'openai/whisper-large-v3-turbo': 'whisper-large-v3-turbo' };
    const explicit = source.modelId === undefined ? null : Object.hasOwn(models, source.modelId) && models[source.modelId];
    const alias = source.model === undefined ? null : Object.hasOwn(models, source.model) && models[source.model];
    if (explicit === false || alias === false || explicit && alias && explicit !== alias) throw fail(400, 'Choose Qwen3-ASR 0.6B or Whisper large-v3-turbo for transcription.');
    return { kind: 'stt', settings: { modelId: explicit || alias || 'qwen3-asr-0.6b', language }, sourceId: body.sourceId, ...(body.purpose === 'reference' ? { purpose: 'reference' } : {}) };
  }
  const speech = text(source.text, 3000, 'speech text').trim();
  if (!speech) throw fail(400, 'Enter text to turn into speech.');
  const modelId = ttsModelId(source);
  if (source.format !== undefined && source.format !== 'wav') throw fail(400, 'Voice speech currently saves as WAV.');
  const voice = text(source.voice ?? source.speaker, 40, 'speaker', 'sohee').toLowerCase();
  const seed = source.seed ?? 0;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647) throw fail(400, 'Choose a speech seed between 0 and 2147483647.');
  const instruction = text(source.instruction ?? source.instruct, 500, 'voice direction');
  if (modelId !== TTS_DEFAULT && instruction.trim()) throw fail(400, 'This speech model does not support voice direction. Clear the direction or choose Qwen3-TTS 1.7B.');
  const referenceSourceId = body.referenceSourceId ?? source.referenceSourceId;
  const referenceTranscript = text(source.referenceText, 3000, 'reference transcript').trim();
  if (body.referenceSourceId !== undefined && source.referenceSourceId !== undefined && body.referenceSourceId !== source.referenceSourceId) throw fail(400, 'Choose one matching reference recording.');
  if (modelId === TTS_REFERENCE) {
    if ((source.voice ?? source.speaker ?? '').trim()) throw fail(400, 'CosyVoice3 uses the reference recording instead of a preset speaker.');
    if (!uuid(referenceSourceId)) throw fail(400, 'Choose a reference voice recording for CosyVoice3.');
    const referenceText = referenceTranscript;
    if (!referenceText) throw fail(400, 'Enter the exact words spoken in the reference recording.');
    return { kind: 'tts', settings: { modelId, text: speech, language, instruction: '', seed, format: 'wav', referenceSourceId, referenceText }, referenceSourceId };
  }
  if (referenceSourceId !== undefined || referenceTranscript) throw fail(400, 'Reference recordings are used by CosyVoice3. Choose that model or remove the reference from this request.');
  if (!/^[A-Za-z][A-Za-z_ -]{0,39}$/.test(voice)) throw fail(400, 'Choose a supported speech voice.');
  return { kind: 'tts', settings: { modelId, text: speech, language, voice, instruction: modelId === TTS_DEFAULT ? instruction : '', seed, format: 'wav' } };
}
