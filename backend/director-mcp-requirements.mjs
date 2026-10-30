import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const text = maximum => z.string().max(maximum).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const directorMcpRequirementSchema = z.strictObject({ id: identity, text: text(4000).min(1),
  kind: z.enum(['required', 'reference', 'creative', 'uncertain']), sourceIds: z.array(identity).max(9).optional(),
  verification: z.strictObject({ category: z.enum(['creative', 'execution', 'test-operation']) })
    .optional().describe('Classify the retained condition. Evidence determines its fixed checking owner; this field cannot assign an execution constraint to user acceptance. Required execution/test conditions need supported server executionChecks before work starts.'),
  evidence: z.strictObject({ modalities: z.array(z.enum(['pixels', 'temporal', 'audio', 'audiovisual', 'execution-history'])).min(1).max(5)
    .describe('Required at registration for every new required condition. Name the actual evidence modality; execution-history cannot be established by media frames or final user acceptance.'),
    executionChecks: z.array(z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('audio-stream-absence') }),
      z.strictObject({ kind: z.literal('max-native-submissions'), maximum: integer }),
      z.strictObject({ kind: z.literal('preserve-candidate'), operationId: uuid, sourceRevision: z.string().regex(/^[a-f0-9]{64}$/) }),
      z.strictObject({ kind: z.literal('preserve-reference'), referenceId: identity, sourceRevision: z.string().regex(/^[a-f0-9]{64}$/) }),
      z.strictObject({ kind: z.literal('budget'), maximum: z.number().finite().min(0), unit: text(120).min(1) })
        .describe('Retained historical input only: no authoritative budget meter is connected, so new registrations using this check are rejected before work starts.'),
    ])).min(1).max(32).optional()
      .describe('Required for mandatory execution-history conditions. Supported owner checks: audio-stream-absence, max-native-submissions, preserve-candidate and preserve-reference. A check is not yet a passing measurement.'),
  }).refine(value => new Set(value.modalities).size === value.modalities.length
    && (!value.executionChecks || value.modalities.includes('execution-history'))).optional(),
});

const executionCheckKinds = new Set(['audio-stream-absence', 'max-native-submissions', 'preserve-candidate', 'preserve-reference']);
/** Fixed local capability description, never a client assertion that a check passed. */
export function directorRequirementVerification(requirement) {
  const modalities = requirement.evidence?.modalities || [], checks = requirement.evidence?.executionChecks || [];
  const technical = modalities.includes('execution-history') || checks.length > 0;
  const declaredCategory = requirement.verification?.category;
  const category = technical ? declaredCategory === 'test-operation' ? 'test-operation' : 'execution'
    : declaredCategory || (modalities.length ? 'creative' : 'unclassified');
  const mandatory = requirement.kind === 'required', reasonCodes = [];
  if (technical && declaredCategory === 'creative') reasonCodes.push('execution-cannot-be-creative');
  if (mandatory && !modalities.length) reasonCodes.push('missing-evidence-modalities');
  if (mandatory && ['execution', 'test-operation'].includes(category) && !technical) reasonCodes.push('missing-server-execution-check');
  if (mandatory && technical && !checks.length) reasonCodes.push('missing-server-execution-check');
  if (checks.some(check => !executionCheckKinds.has(check.kind))) reasonCodes.push('unsupported-execution-check');
  const workflowOnly = category === 'test-operation' && !mandatory && !technical;
  return { category, checkOwner: technical ? 'server-execution-history' : workflowOnly ? 'client-workflow'
    : modalities.length ? 'client-media-review-and-user-result' : 'unassigned',
    method: technical ? 'server-execution-checks' : workflowOnly ? 'retained-workflow-instruction' : modalities.length ? 'current-media-review' : 'unassigned',
    registrationSupported: reasonCodes.length === 0, reasonCodes,
    userAcceptanceEligible: category === 'creative' && modalities.length > 0 && !technical,
    ...(workflowOnly ? { limitation: 'Retained client workflow instruction, not an independently verified execution condition or a user-acceptance override.' } : {}) };
}

export function assertDirectorRequirementRegistration(requirements) {
  const issues = requirements.flatMap(requirement => {
    const verification = directorRequirementVerification(requirement);
    return verification.registrationSupported ? [] : [{ requirementId: requirement.id, category: verification.category,
      checkOwner: verification.checkOwner, reasonCodes: verification.reasonCodes,
      nextAction: verification.reasonCodes.includes('unsupported-execution-check') ? 'explain_missing_authoritative_meter_and_adjust_scope_before_execution'
        : 'connect_supported_evidence_or_explain_limit_and_adjust_scope_before_execution' }];
  });
  if (issues.length) throw Object.assign(Error('Some retained requirements have no supported verification path. Connect their exact evidence/check owner, or explain the limit and agree the scope before starting; user acceptance cannot replace an execution constraint.'),
    { statusCode: 400, code: 'director_requirement_verification_unavailable', details: { issues } });
}
export const directorMcpRequestInterpretationSchema = z.strictObject({ mappings: z.array(z.strictObject({
  sourceRequestId: uuid,
  quote: text(12000).min(1).optional().describe('Exact retained request passage, including punctuation and line endings. Prefer this to calculating character offsets. The server resolves and saves its UTF-16 span without normalizing the text.'),
  occurrence: integer.min(1).optional().describe('One-based occurrence of the exact quote, counted from left to right including overlapping matches. Required when the quote occurs more than once; do not guess an ambiguous match.'),
  start: integer.optional().describe('Legacy inclusive UTF-16 string offset into the exact supplied request text. Supply start and end together. If quote is also supplied, its resolved span must match.'),
  end: integer.optional().describe('Legacy exclusive UTF-16 string offset; preserve the exact supplied text including line endings.'), kind: z.enum(['required', 'reference', 'creative', 'uncertain', 'test-operation']),
  requirementIds: z.array(identity).max(64),
}).refine(mapping => (mapping.start === undefined) === (mapping.end === undefined)
  && (mapping.quote !== undefined || mapping.start !== undefined)
  && (mapping.occurrence === undefined || mapping.quote !== undefined),
'Supply an exact quote with an occurrence when repeated, or a complete start/end span. Occurrence requires a quote.')).max(256) });

const fail = (message, extra = {}) => Object.assign(Error(message), { statusCode: 400, code: 'director_mcp_request_mapping_invalid', ...extra });
export function directorRequestSources(project) {
  if (Array.isArray(project.authoring?.requestSources)) return structuredClone(project.authoring.requestSources);
  return [{ requestId: null, kind: 'legacy-original-request', text: project.authoring?.originalRequest || '' }];
}
export function validateDirectorRequestInterpretation(project, interpretation) {
  const sources = directorRequestSources(project), requirements = project.authoring?.requirements || [];
  const parsed = directorMcpRequestInterpretationSchema.safeParse(interpretation);
  const reject = (message, field, reason, nextAction, details) => {
    throw fail(message, { requestMappingIssue: { field, reason, nextAction }, ...(details ? { details } : {}) });
  };
  if (!parsed.success) reject('Supply an exact quoted request passage, or both exact UTF-16 start/end offsets. An occurrence requires its quote.',
    'requestInterpretation', 'invalid-shape', 'read-current-request-trace');
  const mappings = parsed.data.mappings.map((mapping, mappingIndex) => {
    const source = sources.find(item => item.requestId === mapping.sourceRequestId);
    if (!source) reject('Map passages only from this work’s exact retained request sources.',
      'mappings.sourceRequestId', 'source-not-owned', 'read-current-request-trace', { mappingIndex });
    const details = { mappingIndex, sourceRequestId: source.requestId };
    let { start, end } = mapping;
    if (mapping.quote !== undefined) {
      const matches = [];
      for (let at = source.text.indexOf(mapping.quote); at !== -1; at = source.text.indexOf(mapping.quote, at + 1)) matches.push(at);
      if (!matches.length || matches.length > 1 && mapping.occurrence === undefined || (mapping.occurrence ?? 1) > matches.length) {
        reject(!matches.length ? 'The exact quote is absent from the retained request; preserve its punctuation, whitespace and line endings.'
          : matches.length > 1 && mapping.occurrence === undefined ? 'This quote is ambiguous. Specify its one-based occurrence in the retained request.'
            : 'The requested quote occurrence does not exist in the retained request.',
        !matches.length ? 'mappings.quote' : 'mappings.occurrence',
        !matches.length ? 'quote-not-found' : matches.length > 1 && mapping.occurrence === undefined ? 'quote-occurrence-required' : 'quote-occurrence-out-of-range',
        !matches.length ? 'copy-exact-retained-quote' : 'specify-exact-quote-occurrence',
        { ...details, matchCount: matches.length, occurrenceBasis: 'one-based-exact-including-overlaps' });
      }
      const resolvedStart = matches[(mapping.occurrence ?? 1) - 1], resolvedEnd = resolvedStart + mapping.quote.length;
      if (start !== undefined && (start !== resolvedStart || end !== resolvedEnd))
        reject('The supplied quote and UTF-16 start/end span disagree; no interpretation was saved.',
          'mappings.quote', 'quote-span-mismatch', 'use-exact-consistent-quote-or-span', details);
      start = resolvedStart; end = resolvedEnd;
    }
    const invalid = (field, reason, nextAction) => reject('Map exact retained request text spans to existing requirements; required spans must retain required requirement identities.', field, reason, nextAction, details);
    if (end <= start) invalid('mappings.end', 'invalid-span-order', 'correct-exact-retained-span');
    if (end > source.text.length) invalid('mappings.end', 'span-out-of-range', 'correct-exact-retained-span');
    if (new Set(mapping.requirementIds).size !== mapping.requirementIds.length)
      invalid('mappings.requirementIds', 'duplicate-requirement-id', 'link-existing-requirements');
    if (mapping.requirementIds.some(id => !requirements.some(item => item.id === id)))
      invalid('mappings.requirementIds', 'unknown-requirement-id', 'link-existing-requirements');
    if (mapping.kind === 'required' && !mapping.requirementIds.length)
      invalid('mappings.requirementIds', 'required-link-missing', 'preserve-required-requirement-links');
    if (mapping.kind === 'required' && mapping.requirementIds.some(id => requirements.find(item => item.id === id)?.kind !== 'required'))
      invalid('mappings.kind', 'required-kind-mismatch', 'preserve-required-requirement-links');
    if (mapping.kind === 'test-operation' && mapping.requirementIds.some(id => requirements.find(item => item.id === id)?.kind === 'required'))
      reject('A required condition cannot be reclassified as a nonverified workflow instruction. Keep its required mapping and exact supported evidence.',
        'mappings.kind', 'required-condition-downgrade', 'preserve-required-requirement-links', details);
    return { sourceRequestId: mapping.sourceRequestId, start, end, kind: mapping.kind, requirementIds: [...mapping.requirementIds] };
  });
  return { mappings };
}
export function directorRequestTrace(project) {
  const sources = directorRequestSources(project), mappings = project.authoring?.requestInterpretation?.mappings || [];
  const requirements = project.authoring?.requirements || [], uncovered = [];
  for (const source of sources) {
    const relevant = mappings.filter(item => item.sourceRequestId === source.requestId && item.end > item.start && item.end <= source.text.length);
    let start = null;
    for (let at = 0; at <= source.text.length; at++) {
      const missing = at < source.text.length && /\S/u.test(source.text[at]) && !relevant.some(item => at >= item.start && at < item.end);
      if (missing && start === null) start = at;
      if (!missing && start !== null) { uncovered.push({ sourceRequestId: source.requestId, start, end: at, text: source.text.slice(start, at) }); start = null; }
    }
  }
  const unmappedRequiredIds = requirements.filter(item => item.kind === 'required' && !mappings.some(mapping => mapping.kind === 'required' && mapping.requirementIds.includes(item.id))).map(item => item.id);
  const uncertainMappings = mappings.filter(item => item.kind === 'uncertain');
  const uncertainRequirementIds = requirements.filter(item => item.kind === 'uncertain').map(item => item.id);
  const invalidMappings = mappings.filter(mapping => !sources.some(source => source.requestId === mapping.sourceRequestId && mapping.end > mapping.start && mapping.end <= source.text.length)
    || mapping.requirementIds.some(id => !requirements.some(item => item.id === id))
    || mapping.kind === 'required' && (!mapping.requirementIds.length || mapping.requirementIds.some(id => requirements.find(item => item.id === id)?.kind !== 'required'))
    || mapping.kind === 'test-operation' && mapping.requirementIds.some(id => requirements.find(item => item.id === id)?.kind === 'required'));
  const content = { sources, mappings, requirements };
  return { schemaVersion: 1, fingerprint: digest(content), sources, mappings, uncovered, unmappedRequiredIds, uncertainRequirementIds, invalidMappingCount: invalidMappings.length,
    requirementVerification: requirements.map(requirement => ({ requirementId: requirement.id, ...directorRequirementVerification(requirement) })),
    workflowInstructions: mappings.filter(mapping => mapping.kind === 'test-operation').map(mapping => ({ ...mapping,
      responsibility: 'client-workflow', independentlyVerifiedByServer: false,
      limitation: 'Retained operating direction; not an automatic result check or a substitute for a required condition.' })),
    complete: uncovered.length === 0 && unmappedRequiredIds.length === 0 && uncertainMappings.length === 0 && uncertainRequirementIds.length === 0 && invalidMappings.length === 0,
    authority: 'client-declared-interpretation-of-supplied-request', originalChatAuthenticityVerifiedByServer: false,
    semanticCompletenessVerifiedByServer: false,
    limitation: 'The server verifies supplied text preservation and explicit span mappings, not the original chat transcript authenticity or whether the client interpreted every semantic condition correctly. Empty requirements alone never requires user confirmation.' };
}
