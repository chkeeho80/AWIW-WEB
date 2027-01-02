// Navigation families are distinct from a model's original base-model metadata.
// The order and short codes follow the Desktop model browser's public vocabulary.
export const FAMILY_ORDER = Object.freeze({
  checkpoints: Object.freeze(['SD15', 'IL', 'PONY', 'NAI', 'XL', 'F1D', 'ACE', 'YUE2', 'SAM3', 'OTHER']),
  diffusion: Object.freeze(['ANI', 'CHR', 'ERN', 'F1D', 'F2K', 'F3K', 'H3', 'ID4', 'KR2', 'LTX', 'MOSS', 'QWEN', 'QWEN21', 'SEEDVR2', 'WAN', 'ZIB', 'ZIT', 'OTHER']),
  loras: Object.freeze(['SD15', 'IL', 'PONY', 'NAI', 'XL', 'ACE', 'ANI', 'CHR', 'ERN', 'F1D', 'F1K', 'F1S', 'F2D', 'F2K', 'F3K', 'H3', 'ID4', 'KR2', 'LTX', 'MOSS', 'QWEN', 'QWEN21', 'WAN', 'ZIB', 'ZIT', 'OTHER']),
  other: Object.freeze([]),
});

export const FAMILY_DESCRIPTIONS = Object.freeze({
  SD15: 'Stable Diffusion 1.5', IL: 'Illustrious', PONY: 'Pony', NAI: 'NoobAI', XL: 'SDXL', ANI: 'Anima',
  CHR: 'Chroma', ERN: 'Ernie', F1D: 'FLUX.1 Dev', F1K: 'FLUX.1 Krea', F1S: 'FLUX.1 Schnell',
  F2D: 'FLUX.2 Dev', F2K: 'FLUX.2 Klein', F3K: 'FLUX.3 Klein', H3: 'MiniMax H3 Video', ID4: 'Ideogram 4', KR2: 'Krea 2',
  LTX: 'LTX Video', MOSS: 'MOSS Image', ACE: 'ACE Music', YUE2: 'YuE2', SAM3: 'SAM3', SEEDVR2: 'SeedVR2', QWEN: 'Qwen Image', QWEN21: 'Qwen Image 2.1', WAN: 'Wan Video', ZIB: 'Z-Image Base',
  ZIT: 'Z-Image Turbo', OTHER: 'Other',
});

const normalized = value => typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s._/-]+/g, '') : '';
const metadataFamilies = new Map();
function aliases(family, values) {
  for (const value of [family, ...values]) metadataFamilies.set(normalized(value), family);
}
aliases('XL', ['SDXL', 'SDXL 0.9', 'SDXL 1.0', 'SDXL 1.0 LCM', 'SDXL Distilled', 'SDXL Turbo', 'SDXL Lightning', 'SDXL Hyper', 'stable-diffusion-xl-v1-base']);
aliases('SD15', ['SD 1.5', 'SD1.5', 'Stable Diffusion 1.5', 'stable-diffusion-v1-5']);
aliases('IL', ['Illustrious']); aliases('PONY', ['Pony', 'Pony V7']); aliases('NAI', ['NoobAI']);
aliases('ANI', ['Anima']); aliases('CHR', ['Chroma']); aliases('ERN', ['Ernie']);
aliases('F1D', ['Flux.1 D', 'Flux.1 Dev']); aliases('F1K', ['Flux.1 Krea']); aliases('F1S', ['Flux.1 S', 'Flux.1 Schnell']);
aliases('F2D', ['Flux.2 D', 'Flux.2 Dev']);
aliases('F2K', ['Flux.2 Klein', 'Flux.2 Klein 9B', 'Flux.2 Klein 9B-base', 'Flux.2 Klein 4B', 'Flux.2 Klein 4B-base']);
aliases('F3K', ['Flux.3 Klein', 'Flux.3 Klein-base', 'FLUX.3 Image Klein', 'FLUX.3 Image Klein Base']);
aliases('H3', ['MiniMax H3', 'MiniMax H3 Video', 'MiniMaxAI/MiniMax-H3']);
aliases('ID4', ['Ideogram 4', 'Ideogram 4.0']); aliases('KR2', ['Krea 2', 'Krea 2 Turbo']);
aliases('LTX', ['LTX Video', 'LTXV', 'LTXV2', 'LTXV 2.3', 'LTXV 2.5']);
aliases('MOSS', ['MOSS Image', 'MOSS-Image', 'MOSS Image SFT', 'Kromoss']);
aliases('ACE', ['ACE Music', 'ACE Music V1 Flash', 'ACE-Step', 'ACE-Step 1.5', 'ACE-Step1.5', 'ACE Step 1.5']);
aliases('YUE2', ['YuE2', 'YuE 2']); aliases('SAM3', ['SAM 3']); aliases('SEEDVR2', ['SeedVR 2']);
aliases('QWEN', ['Qwen', 'Qwen Image']);
aliases('QWEN21', ['Qwen Image 2.1', 'Qwen Image21']);
aliases('WAN', ['Wan Video', 'Wan Video 1.3B t2v', 'Wan Video 14B t2v', 'Wan Video 14B i2v 480p', 'Wan Video 14B i2v 720p', 'Wan Video 2.2 I2V-A14B', 'Wan Video 2.2 T2V-A14B', 'Wan Video 2.2 TI2V-5B', 'Wan Video 2.5 T2V', 'Wan Video 2.5 I2V']);
aliases('ZIB', ['ZImage', 'ZImageBase', 'Z-Image Base']); aliases('ZIT', ['ZImageTurbo', 'Z-Image Turbo']);

function pathParts(value) {
  if (typeof value !== 'string' || !value || value.includes('\0')) return null;
  const result = [];
  for (const part of value.replaceAll('\\', '/').split('/')) {
    if (!part || part === '.') continue;
    // Traversal is not classification evidence, even if it would normalize back inside.
    if (part === '..') return null;
    result.push(part);
  }
  return result;
}

/** Classify without reading files. path names the model file; sourceRoot bounds directory evidence. */
export function classifyModelFamily({group, path, sourceRoot = '', base = '', baseSource = '', baseEvidence = '', metadata = {}, metadataSummary = {}} = {}) {
  const unknown = {family: 'OTHER', familySource: 'unknown', familyEvidence: ''};
  const allowed = new Set(FAMILY_ORDER[group] || []);
  if (!allowed.size) return unknown;
  const parts = pathParts(path);
  const root = sourceRoot ? pathParts(sourceRoot) : null;
  if (!parts || sourceRoot && (!root?.length || parts.length <= root.length || root.some((part, index) => part.toLowerCase() !== parts[index]?.toLowerCase()))) return unknown;
  const directories = parts.slice(root ? root.length - 1 : 0, -1);
  let folderClassification;
  for (const part of directories.reverse()) {
    const family = part.trim().toUpperCase();
    if (family !== 'OTHER' && allowed.has(family)) {
      folderClassification = {family, familySource: 'folder', familyEvidence: part};
      break;
    }
  }
  const values = [metadataSummary?.baseModel, metadata?.base_model, metadata?.baseModel,
    metadata?.ss_base_model_version, metadata?.['modelspec.architecture'], metadataSummary?.architecture,
    ...(!['path', 'filename'].includes(baseSource) ? [base] : [])];
  let broadSdxl, specificMetadata;
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const clean = value.replace(/\/lora$/i, '');
    const family = metadataFamilies.get(normalized(clean));
    if (family && allowed.has(family)) {
      const tensor = metadataSummary?.architectureSource === 'tensor' && value === metadataSummary?.architecture || baseSource === 'tensor' && value === base;
      const classification = {family, familySource: tensor ? 'tensor' : 'metadata', familyEvidence: (tensor ? metadataSummary.architectureEvidence || baseEvidence || value : value).slice(0, 256)};
      if (family === 'XL') { broadSdxl ||= classification; continue; }
      specificMetadata = classification;
      break;
    }
  }
  const metadataClassification = specificMetadata || broadSdxl || unknown;
  // F2K formerly included FLUX.3 Klein. Exact model metadata can refine that
  // legacy folder without moving files; all other folder precedence remains.
  return !folderClassification || folderClassification.family === 'F2K' && metadataClassification.family === 'F3K'
    ? metadataClassification : folderClassification;
}

// Provider metadata can complete an unknown family or refine the formerly
// shared F2K label to F3K. Callers must first establish that the cached match is
// current for this local file; this function deliberately performs no I/O.
export function effectiveModelFamily({group, family = 'OTHER', familySource = 'unknown', familyEvidence = ''} = {}, civitaiBase = '') {
  const local = {family, familySource, familyEvidence};
  if (!['OTHER','F2K'].includes(family) || family === 'F2K' && ['manual','user'].includes(familySource) || typeof civitaiBase !== 'string') return local;
  const resolved = metadataFamilies.get(normalized(civitaiBase));
  if (!resolved || !FAMILY_ORDER[group]?.includes(resolved)) return local;
  if (family === 'F2K' && resolved !== 'F3K') return local;
  return {family: resolved, familySource: 'civitai', familyEvidence: civitaiBase.slice(0, 256)};
}
