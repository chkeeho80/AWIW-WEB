// The HTTP owner supplies bounded summaries. Select fields again at the MCP
// boundary so UI responses or future provider fields cannot leak into tools.
const text = (value, max = 200) => typeof value === 'string' ? value.slice(0, max) : undefined;
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const select = (value, strings = [], numbers = [], booleans = []) => Object.fromEntries([
  ...strings.map(key => [key, text(value?.[key])]),
  ...numbers.map(key => [key, number(value?.[key])]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, value]) => value !== undefined));
const list = (value, max, project) => (Array.isArray(value) ? value : []).slice(0, max).map(project);
const identifiers = value => list(value, 16, item => text(item)).filter(item => item !== undefined);
const availability = value => ({
  ...select(value, [], ['requiredCount', 'verifiedCount', 'foundCount']),
  missingComponentIds: identifiers(value?.missingComponentIds), uncheckedComponentIds: identifiers(value?.uncheckedComponentIds),
});
const purposes = value => list(value, 32, item => item)
  .filter(item => typeof item === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(item) && item !== 'all');
const runtimeAvailability = value => ({
  scope: 'application',
  ...select(value, [], [], ['ready', 'modelReady', 'runtimeReady', 'inSelectedEnvironment']),
  ...(typeof value.modelId === 'string' ? { modelId: text(value.modelId, 160) } : {}),
  ...(typeof value.status === 'string' ? { status: text(value.status, 40) } : {}),
  ...(typeof value.verification === 'string' ? { verification: text(value.verification, 40) } : {}),
});
const bundle = value => ({
  ...select(value, ['id', 'name', 'family', 'role', 'availabilityStatus']),
  purposes: purposes(value?.purposes),
  ...(value?.runtimeAvailability?.scope === 'application' ? { runtimeAvailability: runtimeAvailability(value.runtimeAvailability) } : {}),
  ...(typeof value?.summary === 'string' ? { summary: text(value.summary, 600) } : {}),
  availability: availability(value?.availability),
});
const destination = value => select(value, ['id', 'label', 'role', 'routingRule'], [], ['configured']);
const file = value => ({
  ...select(value, ['componentId', 'variantId', 'role', 'sha256', 'status'], ['sizeBytes', 'completedBytes']),
  ...(typeof value?.filename === 'string' ? { filename: text(value.filename, 255) } : {}),
});
const job = value => ({
  ...select(value, ['id', 'reviewId', 'status', 'environmentId', 'environmentName', 'bundleId', 'title', 'createdAt', 'updatedAt', 'finishedAt', 'currentFile'],
    ['completedBytes', 'totalBytes'], ['hasError', 'hasWarning']),
  files: list(value?.files, 16, file),
  ...(value?.loaderConnection && ['connected','restart-required','needs-connection','unchanged'].includes(value.loaderConnection.status)
    ? { loaderConnection: select(value.loaderConnection, ['status'], [], ['restartRequired']) } : {}),
});
const page = (value, project) => ({
  ...select(value, [], ['total', 'offset', 'limit'], ['hasMore']), items: list(value?.items, 100, project),
});

export const modelHubCatalog = value => ({
  ...page(value, bundle), environment: select(value?.environment, ['id', 'name']),
  inventory: select(value?.inventory, ['configSource', 'presetName'], [], ['hasWarnings']),
});
export const modelHubBundle = value => ({ bundle: {
  ...bundle(value?.bundle), components: list(value?.bundle?.components, 16, component => ({
    ...select(component, ['id', 'label', 'role', 'defaultVariantId', 'preferredVariantId', 'availabilityStatus'], [], ['required']),
    availableVariantIds: identifiers(component?.availableVariantIds),
    variants: list(component?.variants, 32, variant => ({
      ...select(variant, ['id', 'label', 'sha256', 'status', 'remoteStatus', 'destinationId'], ['sizeBytes'], ['presetCompatible', 'gated', 'connectionAvailable']),
      ...(typeof variant?.filename === 'string' ? { filename: text(variant.filename, 255) } : {}),
      evidence: select(variant?.evidence, [], ['candidateCount'], ['verifiedConfigured', 'verifiedOutsideConfigured', 'filenamePresent', 'hasLocalIssues']),
      destinations: list(variant?.destinations, 32, destination),
    })),
  })),
} });
export const modelHubJobs = value => page(value, job);
export const modelHubJob = value => ({ job: job(value?.job) });

function sourceUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'huggingface.co' && !url.username && !url.password
      && !url.port && !url.search && !url.hash ? url.href : undefined;
  } catch { return undefined; }
}
export const modelHubReview = value => ({
  ...select(value, ['reviewId', 'expiresAt', 'environmentId', 'environmentName', 'bundleId'], ['downloadSize'], ['hasWarnings']),
  requiresReview: true, privatePaths: true,
  files: list(value?.files, 16, value => ({
    ...file(value), ...select(value, ['destinationId', 'revision', 'repo', 'remoteStatus', 'checkedAt', 'routingRule'], [], ['configured','needsLoaderConnection']),
    ...(typeof value?.destination === 'string' ? { destination: text(value.destination, 4608) } : {}),
    ...(sourceUrl(value?.sourceUrl) ? { sourceUrl: sourceUrl(value.sourceUrl) } : {}),
  })),
});
