import { MODEL_HUB_CATALOG } from './comfy-model-hub-catalog.mjs';
import { COMPONENT_KINDS, COMPONENT_ROLES } from './component-kinds.mjs';
import { validModelStructure } from './model-structure.mjs';
import { FAMILY_ORDER } from '../src/model-families.js';

const MAX_EVIDENCE = 24;
const text = value => typeof value === 'string' ? value.slice(0, 160) : '';
const sha = value => typeof value === 'string' && /^[a-f\d]{64}$/i.test(value) ? value.toLowerCase() : '';
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const creativeBundles = new Set(['generation', 'videoGeneration', 'musicGeneration', 'speechGeneration', 'speechRecognition']);
const coreLoaders = new Set(['checkpoints', 'diffusion_models', 'unet', 'unets', 'tts', 'asr']);
const auxiliaryBundles = new Set(['upscale', 'selection', 'image-processing']);
const auxiliaryKinds = new Set(COMPONENT_KINDS.map(([id]) => id));
const familySources = new Set(['metadata', 'tensor', 'civitai', 'folder', 'manual', 'user']);
const processingFamilies = new Set(['SAM3', 'SEEDVR2']);
const creativeKinds = {
  checkpoints: new Set(['checkpoint', 'checkpoint trained', 'model']),
  diffusion: new Set(['diffusion', 'diffusion model', 'model']),
  loras: new Set(['lora', 'locon', 'lycoris', 'model']),
};
// These are explicit catalog component identities, never filename guesses.
// A LoRA in an arbitrary dependency bundle is not sufficient role evidence.
const auxiliaryUses = new Map([
  ['moss-image-edit\0editLora', 'edit-adapter'],
  ['kromoss-dmd\0accelerationLora', 'sampling-adapter'],
  ['kromoss-dmd2\0accelerationLora', 'sampling-adapter'],
  ['kromoss-acceleration\0accelerationLora', 'sampling-adapter'],
  ['minimax-h3-fl2va-turbo\0samplingLora', 'sampling-adapter'],
  ['minimax-h3-ref2va\0turbo', 'sampling-adapter'],
  ['sam3-selection\0checkpoint', 'selection'],
]);
const result = (role, source, reason, evidence = []) => ({ role, source, reason, evidence: evidence.slice(0, MAX_EVIDENCE).map(item => ({ ...item })) });

function catalogUse(bundle, component, variant, digest) {
  let role = 'unknown', usage = '';
  const declared = component.modelRole;
  if (['creative', 'auxiliary'].includes(declared)) { role = declared; usage = 'declared-role'; }
  else if (auxiliaryBundles.has(bundle.role)) { role = 'auxiliary'; usage = bundle.role; }
  else if (auxiliaryUses.has(bundle.id + '\0' + component.id)) { role = 'auxiliary'; usage = auxiliaryUses.get(bundle.id + '\0' + component.id); }
  else if (Object.hasOwn(COMPONENT_ROLES, component.role)) { role = 'auxiliary'; usage = COMPONENT_ROLES[component.role]; }
  else if (creativeBundles.has(bundle.role) && coreLoaders.has(component.role)) { role = 'creative'; usage = 'generation-model'; }
  return { bundleId: text(bundle.id), componentId: text(component.id), variantId: text(variant.id), bundleRole: text(bundle.role), componentRole: text(component.role), role, usage, sha256: digest };
}

function managedPackage(item) {
  if (item.entryType !== 'package' || !record(item.package) || !text(item.package.modelId) || !Array.isArray(item.purposeEvidence)) return null;
  const modelId = text(item.package.modelId);
  for (const [owner, source, purpose] of [['voice', 'package-layout', 'voice'], ['local-ai', 'runtime-receipt', 'local-ai']]) {
    if (item.id !== `package:${owner}:${modelId}` || !Array.isArray(item.purposes) || !item.purposes.includes(purpose)) continue;
    if (item.purposeEvidence.some(proof => record(proof) && proof.source === source && proof.modelId === item.package.modelId)) return { owner, modelId, source };
  }
  return null;
}

// This is a read projection over already inspected facts. It performs no file
// reads, hashing, downloads, metadata mutations or model execution.
export function createModelRoleClassifier({ catalog = MODEL_HUB_CATALOG } = {}) {
  const bundles = Array.isArray(catalog) ? catalog : Array.isArray(catalog?.bundles) ? catalog.bundles : [];
  const byHash = new Map();
  for (const bundle of bundles) for (const component of Array.isArray(bundle?.components) ? bundle.components : []) {
    for (const variant of Array.isArray(component?.variants) ? component.variants : []) {
      const digest = sha(variant?.sha256); if (!digest) continue;
      const uses = byHash.get(digest) || [];
      uses.push(catalogUse(bundle, component, variant, digest)); byHash.set(digest, uses);
    }
  }
  function classify(value = {}) {
    const item = record(value) ? value : {};
    const owner = managedPackage(item);
    if (owner) return result('creative', 'managed-package', 'managed-creative-package', [owner]);
    if (item.entryType === 'package') return result('unknown', 'none', 'insufficient-evidence');
    const digest = item.hashStatus === 'ready' ? sha(item.hash) : '';
    const uses = digest ? byHash.get(digest) : null;
    if (uses?.length) {
      // Evaluate every use before truncating display evidence: a generation
      // model reused by a helper bundle must not become auxiliary by accident.
      const creative = uses.filter(use => use.role === 'creative'), auxiliary = uses.filter(use => use.role === 'auxiliary');
      if (creative.length) return result('creative', 'catalog-sha256', auxiliary.length || uses.some(use => use.role === 'unknown') ? 'catalog-shared-generation' : 'catalog-generation', [...creative, ...auxiliary, ...uses.filter(use => use.role === 'unknown')]);
      if (auxiliary.length && auxiliary.length === uses.length) return result('auxiliary', 'catalog-sha256', 'catalog-support', auxiliary);
    }
    const structure = validModelStructure(item.modelStructure);
    if (structure) return result('auxiliary', 'model-structure', 'validated-processing-role', [{ architecture: text(structure.architecture), usage: structure.role, source: structure.source, tensorCount: structure.evidence.length }]);
    if (auxiliaryKinds.has(item.componentKind)) return result('auxiliary', 'component-kind', 'declared-support-component', [{ componentKind: item.componentKind }]);
    if (uses?.length) return result('unknown', 'catalog-sha256', 'catalog-role-unresolved', uses);
    const family = text(item.family).trim().toUpperCase(), kind = text(item.kind).trim();
    if (familySources.has(item.familySource) && Array.isArray(FAMILY_ORDER[item.group]) && FAMILY_ORDER[item.group].includes(family)
      && family !== 'OTHER' && !processingFamilies.has(family) && creativeKinds[item.group]?.has(kind.toLowerCase().replace(/[ _-]+/g, ' '))) {
      return result('creative', 'model-family', 'trusted-creative-family', [{ group: item.group, family, familySource: item.familySource, kind }]);
    }
    return result('unknown', 'none', 'insufficient-evidence');
  }
  return { classify };
}
