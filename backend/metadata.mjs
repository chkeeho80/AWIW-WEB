import { open } from 'node:fs/promises';
import { extname } from 'node:path';
import { summarizeMetadata } from './metadata-sources.mjs';
import { inspectModelStructure } from './model-structure.mjs';
import { fileSignature } from './file-paths.mjs';
import { isObject as object } from './plain-values.mjs';

// One answer to "is this a model file?" for scanning, name matching, relations and evidence.
// A workflow loader's own accepted list is a different question and stays with that workflow.
export const MODEL_EXTENSIONS = new Set(['.safetensors', '.sft', '.ckpt', '.pt', '.pth', '.bin', '.gguf']);
// .sft is the same safetensors format under a short name; every header read, hash fast path and
// embedded-metadata source asks this one question.
export const SAFETENSORS_EXTENSIONS = new Set(['.safetensors', '.sft']);
export const isSafetensorsFile = value => SAFETENSORS_EXTENSIONS.has(extname(String(value || '')).toLowerCase());
export const MODEL_EXTENSION_PATTERN = new RegExp(`(?:${[...MODEL_EXTENSIONS].map(extension => '\\' + extension).join('|')})$`, 'i');
const MAX_HEADER_BYTES = 8 * 1024 * 1024;
const MAX_METADATA_FIELDS = 128;
const MAX_METADATA_TEXT = 4096;
const MAX_METADATA_TOTAL = 64 * 1024;
const BASE_KEYS = ['modelspec.architecture', 'ss_base_model_version', 'ss_sd_model_name', 'base_model', 'baseModel'];
const TRIGGER_KEYS = ['modelspec.trigger_phrase', 'trigger_words', 'triggerWords', 'trainedWords', 'activation_text', 'ss_trigger_words'];
// Format and bit sizes: https://github.com/huggingface/safetensors#format
const DTYPE_BITS = Object.freeze({ BOOL: 8, F4: 4, F6_E2M3: 6, F6_E3M2: 6, U8: 8, I8: 8, F8_E5M2: 8, F8_E4M3: 8, F8_E8M0: 8, F8_E4M3FNUZ: 8, F8_E5M2FNUZ: 8, I16: 16, U16: 16, F16: 16, BF16: 16, I32: 32, U32: 32, F32: 32, I64: 64, U64: 64, F64: 64, C64: 64 });

function fail(message) { throw new Error(message); }
function safeText(value, maximum = MAX_METADATA_TEXT) { return typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, maximum) : ''; }

// JSON.parse alone silently accepts duplicate keys. Scan string tokens and object
// scopes first, then let JSON.parse enforce the full JSON grammar.
function rejectDuplicateKeys(source) {
  const stack = [];
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      const start = i++;
      while (i < source.length && source[i] !== '"') { if (source[i] === '\\') i++; i++; }
      if (i >= source.length) fail('The safetensors header contains an unterminated string.');
      const frame = stack.at(-1);
      if (frame?.keys && frame.expectsKey) {
        const key = JSON.parse(source.slice(start, i + 1));
        if (frame.keys.has(key)) fail('The safetensors header contains duplicate JSON keys.');
        frame.keys.add(key); frame.expectsKey = false;
      }
    } else if (char === '{' || char === '[') {
      stack.push(char === '{' ? { keys: new Set(), expectsKey: true } : {});
      if (stack.length > 64) fail('The safetensors header is nested too deeply.');
    } else if (char === '}' || char === ']') stack.pop();
    else if (char === ',' && stack.at(-1)?.keys) stack.at(-1).expectsKey = true;
  }
}

async function readExactly(handle, length, position) {
  const buffer = Buffer.alloc(length);
  let total = 0;
  while (total < length) {
    const { bytesRead } = await handle.read(buffer, total, length - total, position + total);
    if (!bytesRead) fail('The safetensors header is truncated.');
    total += bytesRead;
  }
  return buffer;
}

function validateHeader(header, dataBytes) {
  if (!object(header)) fail('The safetensors header must be a JSON object.');
  if (Object.hasOwn(header, '__metadata__') && (!object(header.__metadata__) || Object.values(header.__metadata__).some((v) => typeof v !== 'string'))) fail('Safetensors metadata must contain only string values.');
  const ranges = [];
  const keys = [];
  for (const [key, tensor] of Object.entries(header)) {
    if (key === '__metadata__') continue;
    if (!object(tensor) || !Object.hasOwn(DTYPE_BITS, tensor.dtype)) fail('A tensor has an unsupported or invalid dtype.');
    if (!Array.isArray(tensor.shape) || tensor.shape.length > 64 || tensor.shape.some((d) => !Number.isSafeInteger(d) || d < 0)) fail('A tensor has an invalid shape.');
    if (!Array.isArray(tensor.data_offsets) || tensor.data_offsets.length !== 2 || tensor.data_offsets.some((n) => !Number.isSafeInteger(n) || n < 0)) fail('A tensor has invalid data offsets.');
    const [start, end] = tensor.data_offsets;
    if (start > end || end > dataBytes) fail('Tensor data offsets exceed the file size.');
    let elements = tensor.shape.includes(0) ? 0n : 1n;
    if (elements) for (const dimension of tensor.shape) {
      elements *= BigInt(dimension);
      if (elements > BigInt(Number.MAX_SAFE_INTEGER) * 8n) fail('A tensor shape exceeds supported size limits.');
    }
    const bits = elements * BigInt(DTYPE_BITS[tensor.dtype]);
    if (bits % 8n !== 0n || bits / 8n !== BigInt(end - start)) fail('Tensor shape and dtype do not match its data size.');
    ranges.push([start, end]); keys.push(key);
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let offset = 0;
  for (const [start, end] of ranges) {
    if (start !== offset) fail('Tensor data ranges overlap or contain gaps.');
    offset = end;
  }
  if (offset !== dataBytes) fail('The safetensors data buffer is not fully indexed.');
  return { rawMetadata: header.__metadata__ ?? {}, tensorKeys: keys };
}

async function readSafetensors(path, expectedSignature) {
  const handle = await open(path, 'r');
  try { return await readSafetensorsHandle(handle, expectedSignature); }
  finally { await handle.close(); }
}

export async function readSafetensorsHandle(handle, expectedSignature) {
    const info = await handle.stat({ bigint: true });
    if (!info.isFile()) fail('The model is not a regular file.');
    // Bind the caller's approved file identity to the opened descriptor before
    // reading even the length prefix. Path-only checks cannot close this race.
    const openedSignature = fileSignature(info);
    if (expectedSignature != null && openedSignature !== expectedSignature) fail('The model changed before reading its metadata.');
    if (info.size > BigInt(Number.MAX_SAFE_INTEGER) || info.size < 8n) fail('The safetensors file size is outside supported limits.');
    const prefix = await readExactly(handle, 8, 0);
    const length = prefix.readBigUInt64LE();
    if (length < 2n || length > BigInt(MAX_HEADER_BYTES)) fail('The safetensors header must be between 2 bytes and 8 MiB.');
    if (length > info.size - 8n) fail('The safetensors header exceeds the file size.');
    const bytes = await readExactly(handle, Number(length), 8);
    if (bytes[0] !== 0x7b) fail('The safetensors header must begin with a JSON object.');
    let source;
    try { source = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { fail('The safetensors header is not valid UTF-8.'); }
    rejectDuplicateKeys(source);
    let header;
    try { header = JSON.parse(source); } catch { fail('The safetensors header is not valid JSON.'); }
    const result = validateHeader(header, Number(info.size - 8n - length));
    const after = await handle.stat({ bigint: true });
    if (fileSignature(after) !== openedSignature) fail('The model changed while reading its metadata.');
    const modelStructure = inspectModelStructure(header);
    return { ...result, tensorDataOffset: Number(8n + length), ...(modelStructure ? { modelStructure } : {}) };
}

function boundedMetadata(raw) {
  const result = {}; let used = 0;
  const priority = [...BASE_KEYS, 'ss_network_module', 'modelspec.title', 'modelspec.author', 'modelspec.version', 'modelspec.description', 'modelspec.precision', 'modelspec.tags', 'ss_mixed_precision', 'ss_output_name', ...TRIGGER_KEYS];
  for (const key of new Set([...priority, ...Object.keys(raw)])) {
    if (!Object.hasOwn(raw, key) || key.length > 192 || ['__proto__', 'constructor', 'prototype'].includes(key)) continue;
    if (Object.keys(result).length >= MAX_METADATA_FIELDS) break;
    const cleanKey = safeText(key, 192); const value = safeText(raw[key]);
    if (!cleanKey || ['__proto__', 'constructor', 'prototype'].includes(cleanKey) || used + cleanKey.length + value.length > MAX_METADATA_TOTAL) continue;
    result[cleanKey] = value; used += cleanKey.length + value.length;
  }
  return result;
}

function folderKind(path) {
  const parts = String(path).replaceAll('\\', '/').split('/').slice(0, -1).reverse();
  for (const part of parts) {
    const name = part.toLowerCase();
    if (['lora', 'loras', 'lycoris'].includes(name)) return { group: 'loras', kind: 'LoRA' };
    if (['diffusion', 'diffusion-model', 'diffusion-models', 'diffusion_model', 'diffusion_models', 'unet', 'unets'].includes(name)) return { group: 'diffusion', kind: 'Diffusion' };
    if (['checkpoint', 'checkpoints', 'stable-diffusion', 'stable_diffusion'].includes(name)) return { group: 'checkpoints', kind: 'Checkpoint' };
    if (['vae', 'vaes'].includes(name)) return { group: 'other', kind: 'VAE' };
    if (['clip', 'text_encoder', 'text_encoders'].includes(name)) return { group: 'other', kind: 'Text encoder' };
    if (['controlnet', 'controlnets'].includes(name)) return { group: 'other', kind: 'ControlNet' };
    if (['upscale_models', 'upscalers'].includes(name)) return { group: 'other', kind: 'Upscaler' };
  }
  return null;
}

function tensorArchitecture(keys) {
  // Match the paired H3 projection keys used by native ComfyUI detection.
  // A filename, a lone projection, or an encoder/VAE name is insufficient.
  return ['', 'diffusion_model.', 'model.diffusion_model.'].some(prefix => keys.includes(prefix + 'video_patch_proj.weight') && keys.includes(prefix + 'audio_patch_proj.weight')) ? 'MiniMax H3' : '';
}

function classify(path, relativePath, metadata, keys) {
  const network = safeText(metadata.ss_network_module, 256).toLowerCase();
  const architecture = safeText(metadata['modelspec.architecture'], 256).toLowerCase();
  if (/lora|lycoris|locon|loha/.test(network) || /(?:^|[/. _-])lora(?:$|[/. _-])/.test(architecture) || keys.some((key) => /(?:^|[._])(?:lora_(?:up|down|a|b)|lora_(?:unet|te)|hada_w[12]_[ab]|lokr_w[12])(?:[._]|$)/i.test(key))) return { group: 'loras', kind: 'LoRA' };
  const diffusion = Boolean(tensorArchitecture(keys)) || keys.some((key) => /^(?:model\.diffusion_model\.|diffusion_model\.|double_blocks\.|single_blocks\.|transformer_blocks\.|joint_blocks\.)/.test(key));
  const encoder = keys.some((key) => /^(?:cond_stage_model\.|conditioner\.embedders\.|text_encoder\.)/.test(key));
  const vae = keys.some((key) => /^first_stage_model\./.test(key));
  if (diffusion && encoder && vae) return { group: 'checkpoints', kind: 'Checkpoint' };
  const folder = folderKind(relativePath) ?? folderKind(path);
  if (folder) return folder;
  if (diffusion) return { group: 'diffusion', kind: 'Diffusion' };
  if (keys.some((key) => /^encoder\.down_blocks\./.test(key)) && keys.some((key) => /^decoder\.up_blocks\./.test(key))) return { group: 'other', kind: 'VAE' };
  return { group: 'other', kind: 'Other' };
}

function triggerWords(metadata) {
  const words = []; const seen = new Set();
  for (const key of TRIGGER_KEYS) {
    const value = safeText(metadata[key]);
    if (!value) continue;
    let values;
    try { const parsed = JSON.parse(value); values = Array.isArray(parsed) ? parsed : [value]; } catch { values = value.split(/[,;\r\n]+/); }
    for (const item of values) {
      if (typeof item !== 'string') continue;
      const word = safeText(item, 256).trim();
      if (!word || seen.has(word.toLowerCase())) continue;
      seen.add(word.toLowerCase()); words.push(word);
      if (words.length === 64) return words;
    }
  }
  return words;
}

export async function inspectModel(path, { relativePath = '', expectedSignature = null, sourceRoot } = {}) {
  const extension = extname(String(path)).toLowerCase();
  let metadata = {}; let keys = []; let metadataError = null; let modelStructure;
  if (!MODEL_EXTENSIONS.has(extension)) metadataError = 'Unsupported model file extension.';
  else if (isSafetensorsFile(path)) {
    try { const header = await readSafetensors(path, expectedSignature); metadata = boundedMetadata(header.rawMetadata); keys = header.tensorKeys; modelStructure = header.modelStructure; }
    catch (error) { metadataError = error.code ? `Could not read model metadata (${error.code}).` : safeText(error.message, 240); }
  }
  const classification = classify(path, relativePath, metadata, keys);
  const {sidecarTriggerWords, sidecarType, ...summary} = await summarizeMetadata({filePath:path, relativePath, sourceRoot, metadata, metadataError, embeddedHeader:isSafetensorsFile(path), kind:classification.kind, tensorArchitecture:tensorArchitecture(keys)});
  if (classification.group === 'other' && sidecarType) {
    const kind = sidecarType.toLowerCase();
    if (['lora', 'locon', 'lycoris'].includes(kind)) { classification.group = 'loras'; classification.kind = 'LoRA'; }
    if (kind === 'checkpoint') { classification.group = 'checkpoints'; classification.kind = 'Checkpoint'; }
    if (['diffusion', 'diffusion model', 'diffusion_model'].includes(kind)) { classification.group = 'diffusion'; classification.kind = 'Diffusion'; }
    summary.metadataSummary.modelType = sidecarType;
  }
  return { ...classification, ...summary, ...(modelStructure ? { modelStructure } : {}), format: extension.slice(1), metadata, triggerWords: [...new Set([...triggerWords(metadata), ...sidecarTriggerWords])].slice(0,64), metadataError };
}
