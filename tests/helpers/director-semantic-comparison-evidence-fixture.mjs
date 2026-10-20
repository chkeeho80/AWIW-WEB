// Lifecycle transport fixture only. This does not prove a native semantic
// judgment, camera relationship, rendered pixel, or actual source requirement.
// Tests asserting evidence meaning construct their own exact bound selectors.
export function directorSemanticComparisonEvidenceFixture(request, judgment) {
  const outputSchema = request?.resultSchema || request?.schema;
  const requirement = outputSchema?.$defs?.issue?.properties?.comparisonEvidence;
  const schema = requirement?.$ref?.startsWith('#/$defs/')
    ? outputSchema.$defs?.[requirement.$ref.slice('#/$defs/'.length)] : requirement;
  if (!schema || !Array.isArray(judgment?.issues) || !judgment.issues.length) return judgment;
  const sourceRefs = schema.properties?.sourceRefs?.items?.enum;
  const timedFactRefs = schema.properties?.timedFactRefs?.items?.enum;
  if (!sourceRefs?.length || !timedFactRefs?.length) throw new TypeError('Bind mock findings to the complete current requested evidence schema.');
  return { ...judgment, issues: judgment.issues.map(issue => ({ ...issue,
    comparisonEvidence: { sourceRefs: [sourceRefs[0]], timedFactRefs: [timedFactRefs[0]],
      requirementMeaning: 'Transport fixture retains the test-authored source finding.',
      comparison: 'Transport fixture compares its requested current fact without certifying semantic truth.' } })) };
}

// Keep test-authored runtime overrides observable while adapting their mock
// response transport at the service boundary, including bounded retries.
export function directorSemanticComparisonRuntimeFixture(runtime) {
  return new Proxy(runtime, { get(target, key, receiver) {
    if (key === 'generate') return async request => directorSemanticComparisonEvidenceFixture(request, await target.generate(request));
    return Reflect.get(target, key, receiver);
  } });
}
