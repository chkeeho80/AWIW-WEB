import { MODEL_HUB_CATALOG } from './comfy-model-hub-catalog.mjs';
import { validModelStructure } from './model-structure.mjs';
import { validModelRoleEvidence } from './model-role-evidence.mjs';

// Purpose describes what a model is used for. It is independent of its storage
// format, loader role (VAE/LoRA/etc.) and family. New catalog purposes need data,
// not a new browser implementation.
export const MODEL_PURPOSES = Object.freeze([
  { id: 'image', label: 'Image', translations: { ko: '이미지' } },
  { id: 'video', label: 'Video', translations: { ko: '영상' } },
  { id: 'music', label: 'Music', translations: { ko: '음악' } },
  { id: 'voice', label: 'Voice', translations: { ko: '음성' } },
  { id: 'sound', label: 'Sound effects', translations: { ko: '효과음' } },
  { id: 'local-ai', label: 'Local AI', translations: { ko: '로컬 AI' } },
  { id: 'unknown', label: 'Unclassified', translations: { ko: '미분류' } },
].map(Object.freeze));

const rolePurposes = Object.freeze({ generation: ['image'], videoGeneration: ['video'], musicGeneration: ['music'], soundGeneration: ['sound'], speechGeneration: ['voice'], speechRecognition: ['voice'] });
// These bundles describe supporting operations rather than a generation
// domain. Their purpose is explicitly curated; filenames are not evidence.
const supportingPurposes = Object.freeze({
  'qwen-image-2.1-fun-union': ['image'], 'minimax-h3-fl2va-turbo': ['video'],
  'sam3-selection': ['image'], 'seedvr2-core': ['image', 'video'], 'relayvsr-x2': ['video'], 'relayvsr-x4': ['video'],
});
const imageFamilies = new Set(['IL','PONY','NAI','XL','ANI','CHR','ERN','F1D','F1K','F1S','F2D','F2K','F3K','ID4','KR2','QWEN','QWEN21','ZIB','ZIT']);
const videoFamilies = new Set(['H3','LTX','WAN']);
const validPurpose = id => typeof id === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(id) && id !== 'all';
const unique = values => [...new Set(values)];
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : '';

export function modelBundlePurposes(bundle) {
  const supplied = Array.isArray(bundle?.purposes) ? bundle.purposes : rolePurposes[bundle?.role] || supportingPurposes[bundle?.id] || [];
  return unique(supplied.filter(validPurpose));
}

export function createModelPurposeCatalog({ catalog = MODEL_HUB_CATALOG } = {}) {
  const bundles = Array.isArray(catalog) ? catalog : catalog.bundles || [];
  const descriptions = new Map(MODEL_PURPOSES.map(item => [item.id, { ...item }]));
  for (const item of Array.isArray(catalog.purposes) ? catalog.purposes : []) if (validPurpose(item?.id)) descriptions.set(item.id, { ...item, label: item.label || item.id });
  const hashes = new Map(), bundleIndex = new Map();
  for (const bundle of bundles) {
    const purposes = modelBundlePurposes(bundle); bundleIndex.set(bundle.id, { ...bundle, purposes });
    for (const id of purposes) if (!descriptions.has(id)) descriptions.set(id, { id, label: id });
    for (const component of bundle.components || []) for (const variant of component.variants || []) {
      const sha256 = digest(variant.sha256); if (!sha256 || !purposes.length) continue;
      const matches = hashes.get(sha256) || [];
      matches.push({ purposes, source: 'catalog-sha256', bundleId: bundle.id, componentId: component.id, variantId: variant.id, sha256 }); hashes.set(sha256, matches);
    }
  }
  const purposes = [...descriptions.values()];
  function classify(file = {}) {
    // The index invalidates hashes when bytes change. A familiar basename,
    // extension, quantization or size alone never establishes a model purpose.
    const sha256 = file.hashStatus === 'ready' ? digest(file.hash) : '';
    const evidence = sha256 ? (hashes.get(sha256) || []) : [];
    if (evidence.length) return { purposes: unique(evidence.flatMap(item => item.purposes)), purposeEvidence: evidence.map(({ purposes: _, ...item }) => item) };
    const retained = sha256 ? validModelRoleEvidence(file.roleEvidence, {sha256}).filter(proof=>proof.purposes.length) : [];
    if (retained.length) return { purposes:unique(retained.flatMap(proof=>proof.purposes)), purposeEvidence:retained };
    const structure = validModelStructure(file.modelStructure);
    if (structure) return { purposes: structure.purposes, modelUsage: structure.role,
      purposeEvidence: [{ source: 'model-structure', architecture: structure.architecture, role: structure.role, evidence: structure.evidence }] };
    const family = String(file.family || '').toUpperCase();
    if (['metadata','tensor','civitai','folder'].includes(file.familySource) && ['checkpoints','diffusion','loras'].includes(file.group)) {
      const purpose = videoFamilies.has(family) ? 'video' : imageFamilies.has(family) ? 'image' : '';
      if (purpose) return { purposes: [purpose], purposeEvidence: [{ source: 'model-family', family, familySource: file.familySource, evidence: file.familyEvidence || '' }] };
    }
    return { purposes: ['unknown'], purposeEvidence: [] };
  }
  return { purposes, classify, bundle: id => bundleIndex.get(id) || null };
}
