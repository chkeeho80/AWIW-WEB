function freeze(value) {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
  return value;
}

// Validate against the shared installation owner before preparation and retain
// that exact identity for admission; a later replacement must not be rebound.
export async function captureComfyExecutionBinding(validate, environmentId, provided) {
  if (typeof validate !== 'function') return undefined;
  const binding = await validate(environmentId, provided === undefined ? undefined : structuredClone(provided));
  // Standalone service fixtures have no execution manager attached.
  if (binding === undefined) return undefined;
  if (!binding || typeof binding !== 'object' || Array.isArray(binding))
    throw Object.assign(new Error('The execution environment binding could not be confirmed.'), { statusCode: 409 });
  return freeze(structuredClone(binding));
}

export const withComfyExecutionBinding = (value, binding) => binding === undefined ? value : { ...value, executionBinding: binding };
