import { modelBundlePurposes } from './model-purpose-catalog.mjs';

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const sha256 = value => typeof value === 'string' && /^[a-f\d]{64}$/i.test(value) ? value.toLowerCase() : '';
const id = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._:-]{0,159}$/i.test(value) ? value : '';
const purpose = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value) && !['all', 'unknown'].includes(value);
const roles = {
  creative: new Set(['generation-core', 'creative-modifier', 'style-modifier', 'subject-modifier']),
  auxiliary: new Set(['sampling-acceleration', 'sampling-adapter', 'edit-adapter', 'image-processing', 'upscale', 'selection', 'vae', 'text-encoder', 'clip-vision', 'controlnet', 'model-patch', 'embedding', 'adapter', 'runtime-component']),
};
const fields = new Set(['source', 'role', 'usage', 'purposes', 'sha256', 'bundleId', 'componentId', 'variantId', 'ruleVersion']);

export function validModelRoleDeclaration(value) {
  return object(value) && Boolean(roles[value.role]?.has(value.usage));
}

// This validates the bounded owner-issued receipt format. It is not a claim
// reader for untrusted model metadata, filenames, sidecars or HTTP arguments.
// The library only admits these records after a current file-signature check.
export function validModelRoleEvidence(value, { sha256: expected } = {}) {
  const digest = sha256(expected);
  if (!digest || !Array.isArray(value) || value.length > 256) return [];
  const out = [], seen = new Set();
  for (const proof of value) {
    if (!object(proof) || Object.keys(proof).some(key => !fields.has(key)) || proof.source !== 'verified-download' || proof.ruleVersion !== 1
      || !validModelRoleDeclaration(proof) || sha256(proof.sha256) !== digest
      || !id(proof.bundleId) || !id(proof.componentId) || !id(proof.variantId)
      || !Array.isArray(proof.purposes) || proof.purposes.length > 8 || !proof.purposes.every(purpose)) continue;
    const key = JSON.stringify([proof.bundleId, proof.componentId, proof.variantId, proof.role, proof.usage]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: 'verified-download', role: proof.role, usage: proof.usage, purposes: [...new Set(proof.purposes)], sha256: digest,
      bundleId: proof.bundleId, componentId: proof.componentId, variantId: proof.variantId, ruleVersion: 1 });
  }
  // A display bound must not hide a conflicting functional declaration.
  const representatives = ['creative', 'auxiliary'].map(role => out.find(proof => proof.role === role)).filter(Boolean);
  return [...representatives, ...out.filter(proof => !representatives.includes(proof))].slice(0, 24);
}

// A hash match establishes file identity; the component's explicit functional
// declaration establishes its role. Loader location, family and generation
// purpose alone establish neither creative nor auxiliary use.
export function createVerifiedDownloadRoleEvidence({ catalog, bundleId, componentId, variantId, sha256: actual } = {}) {
  const bundles = Array.isArray(catalog) ? catalog : catalog?.bundles;
  const bundle = Array.isArray(bundles) ? bundles.find(value => value?.id === bundleId) : null;
  const component = bundle?.components?.find(value => value?.id === componentId);
  const variant = component?.variants?.find(value => value?.id === variantId);
  const digest = sha256(actual);
  if (!variant || !digest || sha256(variant.sha256) !== digest) return [];
  return validModelRoleEvidence([{ source: 'verified-download', role: component.modelRole, usage: component.modelUsage,
    purposes: modelBundlePurposes(bundle).slice(0, 8), sha256: digest, bundleId, componentId, variantId, ruleVersion: 1 }], { sha256: digest });
}

// Legacy hash receipts did not store functional use. Once their owner has
// checked the current file signature, today's exact catalog declarations can
// supply that use without reopening bytes or relying on the current filename.
export function createVerifiedDownloadRolesForHash({ catalog, sha256: actual } = {}) {
  const digest = sha256(actual), bundles = Array.isArray(catalog) ? catalog : catalog?.bundles;
  if (!digest || !Array.isArray(bundles)) return [];
  const proofs = [];
  for (const bundle of bundles) for (const component of Array.isArray(bundle?.components) ? bundle.components : []) {
    for (const variant of Array.isArray(component?.variants) ? component.variants : []) {
      if (sha256(variant.sha256) !== digest) continue;
      proofs.push(...createVerifiedDownloadRoleEvidence({ catalog, bundleId: bundle.id, componentId: component.id, variantId: variant.id, sha256: digest }));
    }
  }
  return validModelRoleEvidence(proofs, { sha256: digest });
}
