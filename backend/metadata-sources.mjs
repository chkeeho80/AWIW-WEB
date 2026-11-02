import { promises as fs, constants } from 'node:fs';
import path from 'node:path';

const MAX_SIDECAR_BYTES = 2 * 1024 * 1024;
const signature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');
const keyPath = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const inside = (root, file) => { const relative = path.relative(keyPath(root), keyPath(file)); return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, limit = 512) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit) : '';
const first = (...values) => values.map(value => text(value)).find(Boolean) || '';
const description = value => text(value, 16000).replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '').replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, entity => ({'&nbsp;':' ', '&amp;':'&', '&lt;':'<', '&gt;':'>', '&quot;':'"', '&#39;':"'"}[entity])).replace(/\s+/g, ' ').trim().slice(0, 2048);
const list = value => [...new Set((Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;\n]+/) : []).filter(item => typeof item === 'string').map(item => text(item, 256)).filter(Boolean))].slice(0, 64);

const BASE_ALIASES = { XL: 'SDXL', IL: 'Illustrious', PONY: 'Pony', NAI: 'NoobAI', ANI: 'Anima', CHR: 'Chroma', ERN: 'Ernie', F1D: 'FLUX.1', F1K: 'FLUX.1', F1S: 'FLUX.1', F2D: 'FLUX.2', F2K: 'FLUX.2', F3K: 'FLUX.3', H3: 'MiniMax H3', ID4: 'Ideogram 4', KR2: 'Krea 2', LTX: 'LTX Video', QWEN: 'Qwen Image', QWEN21: 'Qwen Image 2.1', WAN: 'Wan Video', ZIB: 'Z-Image', ZIT: 'Z-Image Turbo' };
const SDXL_FAMILIES = new Set(['Pony', 'Illustrious', 'NoobAI']);
export function normalizeBase(raw, { folderAlias = false } = {}) {
  const clean = text(raw, 512), value = clean.toLowerCase();
  if (!value) return 'Unknown';
  if (folderAlias && BASE_ALIASES[clean.toUpperCase()]) return BASE_ALIASES[clean.toUpperCase()];
  const rules = [
    [/illustrious/, 'Illustrious'], [/noob[._ -]?ai/, 'NoobAI'], [/(?:^|[^a-z])pony(?:[^a-z]|$)/, 'Pony'],
    [/flux[._ -]?3/, 'FLUX.3'], [/flux[._ -]?2/, 'FLUX.2'], [/flux[._ -]?1|flux[._ -](?:dev|schnell|krea)/, 'FLUX.1'],
    [/sd[._ -]?3[._ -]?5|stable[._ -]diffusion[._ -](?:v)?3[._ -]5/, 'SD 3.5'],
    [/sd[._ -]?3(?:\b|_)|stable[._ -]diffusion[._ -](?:v)?3(?:\b|_)/, 'SD 3'],
    [/sdxl|stable[._ -]diffusion[._ -]xl/, 'SDXL'],
    [/sd[._ -]?v?1[._ -]5|stable[._ -]diffusion[._ -]v?1[._ -]5/, 'SD 1.5'],
    [/sd[._ -]?v?2(?:\b|_)|stable[._ -]diffusion[._ -]v?2(?:\b|_)/, 'SD 2.x'],
    [/sd[._ -]?v?1(?:\b|_)|stable[._ -]diffusion[._ -]v?1(?:\b|_)/, 'SD 1.x'],
    [/(?:^|[^a-z])wan(?:[._ -]|\d|$)/, 'Wan Video'], [/hunyuan[._ -]?video/, 'HunyuanVideo'],
    [/(?:^|[^a-z])minimax[._ -]?h3(?:[^a-z0-9]|$)|^h3$/, 'MiniMax H3'],
    [/qwen[._ -]?image[._ -]?2[._ -]?1(?:[^0-9]|$)/, 'Qwen Image 2.1'],
    [/qwen[._ -]?(?:image|edit)|(?:^|[^a-z])qwen(?:[^a-z]|$)/, 'Qwen Image'],
    [/z[._ -]?image[._ -]?turbo/, 'Z-Image Turbo'], [/z[._ -]?image/, 'Z-Image'],
    [/(?:^|[^a-z])ltx(?:v|[._ -]|\d|$)/, 'LTX Video'], [/(?:^|[^a-z])anima(?:[^a-z]|$)/, 'Anima'],
    [/(?:^|[^a-z])chroma(?:[^a-z]|$)/, 'Chroma'], [/(?:^|[^a-z])ernie(?:[^a-z]|$)/, 'Ernie'],
    [/ideogram[._ -]?4/, 'Ideogram 4'], [/krea[._ -]?2/, 'Krea 2'],
  ];
  return rules.find(([pattern]) => pattern.test(value))?.[1] || 'Unknown';
}

const HASH_LENGTHS = { SHA256:64, AutoV1:8, AutoV2:10, SHA256_12:12, AutoV3:12, AutoV3Full:64, BLAKE3:64, CRC32:8 };
function declaredHashes(raw, source, file) {
  if (!object(raw)) return [];
  const result = [];
  for (const [key, value] of Object.entries(raw).slice(0, 64)) {
    const algorithm = Object.keys(HASH_LENGTHS).find(name => name.toLowerCase().replaceAll('_', '') === key.toLowerCase().replaceAll('_', ''));
    const digest = text(value, 128).toUpperCase();
    if (algorithm && digest.length === HASH_LENGTHS[algorithm] && /^[0-9A-F]+$/.test(digest)) result.push({ algorithm, digest, source, file });
  }
  return result;
}

async function readSidecar(file, root) {
  if (!inside(root, file)) throw new Error('The metadata file is outside its registered folder.');
  const before = await fs.lstat(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink()) throw new Error('Metadata symbolic links and non-regular files are excluded.');
  if (before.size > BigInt(MAX_SIDECAR_BYTES)) throw new Error('Metadata sidecars are limited to 2 MiB.');
  const resolved = await fs.realpath(file);
  if (!inside(root, resolved) || keyPath(resolved) !== keyPath(file)) throw new Error('Metadata paths through symbolic links are excluded.');
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const opened = await handle.stat({ bigint: true });
    if (signature(before) !== signature(opened)) throw new Error('The metadata file changed before reading.');
    const bytes = Buffer.alloc(Number(opened.size));
    let offset = 0;
    while (offset < bytes.length) { const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset); if (!bytesRead) throw new Error('The metadata file was truncated.'); offset += bytesRead; }
    const after = await handle.stat({ bigint: true });
    const current = await fs.lstat(file, { bigint: true });
    if (signature(opened) !== signature(after) || signature(current) !== signature(opened) || keyPath(await fs.realpath(file)) !== keyPath(file)) throw new Error('The metadata file changed while reading.');
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
    const parsed = JSON.parse(decoded);
    if (!object(parsed)) throw new Error('The metadata sidecar must contain a JSON object.');
    return parsed;
  } finally { await handle.close(); }
}

function sidecarSummary(raw, filename, kind, file) {
  const version = object(raw.modelVersion) ? raw.modelVersion : object(raw.version) ? raw.version : raw;
  const model = object(raw.model) ? raw.model : object(version.model) ? version.model : {};
  const files = Array.isArray(version.files) ? version.files.filter(object).slice(0, 128) : [];
  const explicitFile = object(raw.file) && text(raw.file.name).toLowerCase() === filename.toLowerCase() ? raw.file : null;
  const localFile = explicitFile || files.find(item => text(item.name).toLowerCase() === filename.toLowerCase()) || {};
  const details = object(localFile.metadata) ? localFile.metadata : {};
  const creator = object(model.creator) ? model.creator.username : object(raw.creator) ? raw.creator.username : first(model.creator, raw.creator, raw.author);
  const base = first(version.baseModel, version.base_model, raw.baseModel, raw.base_model);
  const words = list(version.trainedWords || version.trained_words || raw.triggerWords || raw.trigger_words);
  return {
    title: first(model.name, raw.modelName, raw.model_name, raw.title, kind === 'local-sidecar' ? raw.name : ''),
    version: first(raw.modelVersionName, raw.model_version_name, version === raw && kind === 'local-sidecar' ? raw.versionName : version.name),
    creator: text(creator), description: description(version.description || model.description || raw.description),
    architecture: first(raw.architecture, version.architecture), precision: first(details.fp, details.precision, raw.precision, raw.fp),
    modelType: first(model.type, raw.modelType, raw.model_type), baseModel: base,
    tags: list(model.tags || raw.tags), source: kind, triggerWords: words,
    hashes: [...declaredHashes(localFile.hashes, kind, file), ...declaredHashes(raw.hashes, kind, file)],
  };
}

export async function summarizeMetadata({ filePath, relativePath = '', sourceRoot, metadata = {}, metadataError = null, kind = 'Other', tensorArchitecture = '' }) {
  const embeddedBases = [metadata['modelspec.architecture'], metadata.ss_base_model_version, metadata.ss_sd_model_name, metadata.base_model, metadata.baseModel].map(value => text(value));
  const embeddedBase = embeddedBases.find(value => normalizeBase(value) !== 'Unknown') || first(...embeddedBases);
  const summary = { title: first(metadata['modelspec.title'], metadata.ss_output_name), version: first(metadata['modelspec.version']), creator: first(metadata['modelspec.author']), description: description(metadata['modelspec.description']), architecture: first(metadata['modelspec.architecture'], metadata.ss_network_module), precision: first(metadata['modelspec.precision'], metadata.ss_mixed_precision), modelType: kind, baseModel: embeddedBase, tags: list(metadata['modelspec.tags']), source: Object.keys(metadata).length ? 'embedded' : 'none' };
  const sources = path.extname(filePath).toLowerCase() === '.safetensors' ? [{kind:'embedded', file:path.basename(filePath), status:metadataError ? 'error' : 'ready', error:metadataError || ''}] : [];
  // Training metadata can name hashes of the base model rather than this file.
  // Keep those in raw metadata; only explicitly attached file hashes go here.
  const hashes = [];
  let base = normalizeBase(embeddedBase), baseSource = base === 'Unknown' ? 'unknown' : 'embedded', baseEvidence = base === 'Unknown' ? '' : embeddedBase;
  let words = [], sidecarType = '';
  const stem = filePath.slice(0, -path.extname(filePath).length);
  const candidates = [...new Set([`${stem}.civitai.info`, `${filePath}.civitai.info`, `${stem}.civitai.info.json`, `${stem}.metadata.json`, `${filePath}.metadata.json`])];
  for (const candidate of candidates) {
    const source = candidate.includes('.civitai.info') ? 'civitai-sidecar' : 'local-sidecar';
    const file = path.basename(candidate);
    try {
      const raw = await readSidecar(candidate, sourceRoot || path.dirname(filePath));
      const normalized = sidecarSummary(raw, path.basename(filePath), source, file);
      sources.push({kind:source, file, status:'ready', error:''}); hashes.push(...normalized.hashes);
      if (!sidecarType && normalized.modelType) sidecarType = normalized.modelType;
      for (const key of ['title', 'version', 'creator', 'description', 'architecture', 'precision']) if (!summary[key] && normalized[key]) summary[key] = normalized[key];
      if (!summary.tags.length) summary.tags = normalized.tags;
      if (summary.source === 'none') summary.source = source; else if (summary.source !== source) summary.source = 'mixed';
      const declaredBase = normalizeBase(normalized.baseModel);
      if ((base === 'Unknown' && declaredBase !== 'Unknown') || (base === 'SDXL' && SDXL_FAMILIES.has(declaredBase))) { base = declaredBase; baseSource = source; baseEvidence = normalized.baseModel; summary.baseModel = normalized.baseModel; }
      words = [...new Set([...words, ...normalized.triggerWords])].slice(0, 64);
    } catch (cause) {
      if (!['ENOENT', 'ENOTDIR'].includes(cause.code)) sources.push({kind:source, file, status:'error', error:text(cause.message, 240)});
    }
  }
  if (base === 'Unknown' && tensorArchitecture === 'MiniMax H3') {
    base = tensorArchitecture; baseSource = 'tensor'; baseEvidence = 'video_patch_proj.weight + audio_patch_proj.weight';
    if (!summary.architecture) { summary.architecture = tensorArchitecture; summary.architectureSource = 'tensor'; summary.architectureEvidence = baseEvidence; }
  }
  if (base === 'Unknown' || base === 'SDXL') {
    const parts = String(relativePath || filePath).replaceAll('\\', '/').split('/');
    for (const part of parts.slice(0, -1).reverse()) {
      const hint = normalizeBase(part, {folderAlias:true});
      if ((base === 'Unknown' && hint !== 'Unknown') || (base === 'SDXL' && SDXL_FAMILIES.has(hint))) { base = hint; baseSource = 'path'; baseEvidence = part; break; }
    }
    if (base === 'Unknown' || base === 'SDXL') {
      const hint = normalizeBase(path.basename(filePath));
      if ((base === 'Unknown' && hint !== 'Unknown') || (base === 'SDXL' && SDXL_FAMILIES.has(hint))) { base = hint; baseSource = 'filename'; baseEvidence = path.basename(filePath); }
    }
  }
  const uniqueHashes = [...new Map(hashes.map(item => [`${item.algorithm}:${item.digest}:${item.source}:${item.file}`, item])).values()].slice(0, 32);
  return { base, baseSource, baseConfidence: baseSource === 'unknown' ? 'unknown' : ['path', 'filename', 'tensor'].includes(baseSource) ? 'inferred' : 'declared', baseEvidence,
    metadataSummary: summary, metadataSources: sources, declaredHashes: uniqueHashes, sidecarTriggerWords: words, sidecarType };
}
