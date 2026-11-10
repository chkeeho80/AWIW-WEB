import path from 'node:path';

// This is the shared model layout, not an inference runtime. The Hub, indexed
// asset library and Voice runtime must agree on what constitutes one model.
export const VOICE_TTS_MODEL = 'qwen3-tts-custom-voice';
export const VOICE_TTS_SMALL_MODEL = 'qwen3-tts-0.6b-custom-voice';
export const VOICE_COSY_MODEL = 'cosyvoice3-0.5b';
export const VOICE_ASR_MODEL = 'qwen3-asr-0.6b';
export const VOICE_ALIGNER_MODEL = 'qwen3-forced-aligner-0.6b';
export const VOICE_WHISPER_MODEL = 'whisper-large-v3-turbo';
const definitions = [
  ['tts', VOICE_TTS_MODEL, VOICE_TTS_MODEL, 'tts', 'Qwen3-TTS-12Hz-1.7B-CustomVoice', 'Qwen3-TTS · 1.7B CustomVoice'],
  ['tts06', VOICE_TTS_SMALL_MODEL, VOICE_TTS_SMALL_MODEL, 'tts', 'Qwen3-TTS-12Hz-0.6B-CustomVoice', 'Qwen3-TTS · 0.6B CustomVoice'],
  ['cosy', VOICE_COSY_MODEL, VOICE_COSY_MODEL, 'tts', 'Fun-CosyVoice3-0.5B-2512', 'CosyVoice3 · 0.5B Reference Voice'],
  ['asr', VOICE_ASR_MODEL, 'qwen3-asr-06b', 'asr', 'Qwen3-ASR-0.6B', 'Qwen3-ASR · 0.6B'],
  ['aligner', VOICE_ALIGNER_MODEL, VOICE_ALIGNER_MODEL, 'asr', 'Qwen3-ForcedAligner-0.6B', 'Qwen3 ForcedAligner · 0.6B'],
  ['whisper', VOICE_WHISPER_MODEL, VOICE_WHISPER_MODEL, 'asr', 'whisper-large-v3-turbo', 'Whisper · large-v3-turbo'],
];
export const VOICE_MODEL_DEFINITIONS = Object.freeze(definitions.map(([kind, modelId, bundleId, role, directory, label]) => Object.freeze({ kind, modelId, bundleId, role, directory, label })));
const cosyFiles = ['CosyVoice-BlankEN/config.json','CosyVoice-BlankEN/generation_config.json','CosyVoice-BlankEN/merges.txt','CosyVoice-BlankEN/model.safetensors','CosyVoice-BlankEN/tokenizer_config.json','CosyVoice-BlankEN/vocab.json','campplus.onnx','config.json','configuration.json','cosyvoice3.yaml','flow.pt','hift.pt','llm.pt','speech_tokenizer_v3.onnx'];
export function voiceModelFiles(kind) {
  if (!VOICE_MODEL_DEFINITIONS.some(item => item.kind === kind)) return [];
  if (kind === 'cosy') return [...cosyFiles];
  return ['config.json','generation_config.json','preprocessor_config.json','tokenizer_config.json','vocab.json','merges.txt','model.safetensors',...(['tts','tts06'].includes(kind)?['speech_tokenizer/config.json','speech_tokenizer/configuration.json','speech_tokenizer/preprocessor_config.json','speech_tokenizer/model.safetensors']:kind==='whisper'?['tokenizer.json','special_tokens_map.json','normalizer.json','added_tokens.json']:['chat_template.json'])];
}
export function voiceModelFileRole(relativePath) {
  if (relativePath.startsWith('speech_tokenizer/') || relativePath === 'speech_tokenizer_v3.onnx') return 'tokenizer';
  if (relativePath === 'campplus.onnx') return 'encoder';
  if (relativePath === 'hift.pt') return 'vocoder';
  if (['model.safetensors','flow.pt','llm.pt','CosyVoice-BlankEN/model.safetensors'].includes(relativePath)) return 'model';
  return 'config';
}

// A .pt filename, a generic model.safetensors name, or a broad tts folder is
// insufficient evidence. Only known package directories and their exact
// manifest-relative files receive the Voice classification. No files are read.
export function classifyVoiceModelFile(filename, { packageRoots = [] } = {}) {
  if (typeof filename !== 'string' || !filename || filename.includes('\0')) return null;
  const resolved = path.resolve(filename), parts = resolved.split(path.sep);
  const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
  // Runtime-verified compatible snapshots may have a user-chosen directory
  // name. These trusted roots supplement, rather than guess from, filenames.
  for (const root of packageRoots) {
    const definition = VOICE_MODEL_DEFINITIONS.find(item => item.modelId === root.modelId);
    if (!definition || typeof root.packagePath !== 'string' || !path.isAbsolute(root.packagePath)) continue;
    const relative = path.relative(root.packagePath, resolved);
    if (!relative || path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) continue;
    const relativePath = relative.split(path.sep).join('/'), exact = voiceModelFiles(definition.kind).find(item => fold(item) === fold(relativePath));
    if (exact) return { domain: 'voice', modelId: definition.modelId, bundleId: definition.bundleId, packagePath: path.resolve(root.packagePath), relativePath: exact, role: voiceModelFileRole(exact) };
  }
  for (let index = parts.length - 2; index >= 0; index--) {
    const definition = VOICE_MODEL_DEFINITIONS.find(item => fold(item.directory) === fold(parts[index]));
    if (!definition) continue;
    const relativePath = parts.slice(index + 1).join('/');
    const exact = voiceModelFiles(definition.kind).find(item => fold(item) === fold(relativePath));
    if (!exact) continue;
    const packagePath = path.resolve(parts.slice(0, index + 1).join(path.sep) || path.sep);
    return { domain: 'voice', modelId: definition.modelId, bundleId: definition.bundleId, packagePath, relativePath: exact, role: voiceModelFileRole(exact) };
  }
  return null;
}
