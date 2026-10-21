import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const text = maximum => z.string().max(maximum).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const directorMcpRequirementSchema = z.strictObject({ id: identity, text: text(4000).min(1),
  kind: z.enum(['required', 'reference', 'creative', 'uncertain']), sourceIds: z.array(identity).max(9).optional(),
  evidence: z.strictObject({ modalities: z.array(z.enum(['pixels', 'temporal', 'audio', 'audiovisual', 'execution-history'])).min(1).max(5),
    executionChecks: z.array(z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('audio-stream-absence') }),
      z.strictObject({ kind: z.literal('max-native-submissions'), maximum: integer }),
      z.strictObject({ kind: z.literal('preserve-candidate'), operationId: uuid, sourceRevision: z.string().regex(/^[a-f0-9]{64}$/) }),
      z.strictObject({ kind: z.literal('preserve-reference'), referenceId: identity, sourceRevision: z.string().regex(/^[a-f0-9]{64}$/) }),
      z.strictObject({ kind: z.literal('budget'), maximum: z.number().finite().min(0), unit: text(120).min(1) }),
    ])).min(1).max(32).optional(),
  }).refine(value => new Set(value.modalities).size === value.modalities.length
    && (!value.executionChecks || value.modalities.includes('execution-history'))).optional(),
});
export const directorMcpRequestInterpretationSchema = z.strictObject({ mappings: z.array(z.strictObject({
  sourceRequestId: uuid,
  quote: text(12000).min(1).optional().describe('Exact retained request passage, including punctuation and line endings. Prefer this to calculating character offsets. The server resolves and saves its UTF-16 span without normalizing the text.'),
  occurrence: integer.min(1).optional().describe('One-based occurrence of the exact quote, counted from left to right including overlapping matches. Required when the quote occurs more than once; do not guess an ambiguous match.'),
  start: integer.optional().describe('Legacy inclusive UTF-16 string offset into the exact supplied request text. Supply start and end together. If quote is also supplied, its resolved span must match.'),
  end: integer.optional().describe('Legacy exclusive UTF-16 string offset; preserve the exact supplied text including line endings.'), kind: z.enum(['required', 'reference', 'creative', 'uncertain']),
  requirementIds: z.array(identity).max(64),
}).refine(mapping => (mapping.start === undefined) === (mapping.end === undefined)
  && (mapping.quote !== undefined || mapping.start !== undefined)
  && (mapping.occurrence === undefined || mapping.quote !== undefined),
'Supply an exact quote with an occurrence when repeated, or a complete start/end span. Occurrence requires a quote.')).max(256) });

const fail = message => Object.assign(Error(message), { statusCode: 400, code: 'director_mcp_request_mapping_invalid' });
export function directorRequestSources(project) {
  if (Array.isArray(project.authoring?.requestSources)) return structuredClone(project.authoring.requestSources);
  return [{ requestId: null, kind: 'legacy-original-request', text: project.authoring?.originalRequest || '' }];
}
export function validateDirectorRequestInterpretation(project, interpretation) {
  const sources = directorRequestSources(project), requirements = project.authoring?.requirements || [];
  const parsed = directorMcpRequestInterpretationSchema.safeParse(interpretation);
  if (!parsed.success) throw fail('Supply an exact quoted request passage, or both exact UTF-16 start/end offsets. An occurrence requires its quote.');
  const mappings = parsed.data.mappings.map((mapping, mappingIndex) => {
    const source = sources.find(item => item.requestId === mapping.sourceRequestId);
    if (!source) throw fail('Map passages only from this work’s exact retained request sources.');
    let { start, end } = mapping;
    if (mapping.quote !== undefined) {
      const matches = [];
      for (let at = source.text.indexOf(mapping.quote); at !== -1; at = source.text.indexOf(mapping.quote, at + 1)) matches.push(at);
      if (!matches.length || matches.length > 1 && mapping.occurrence === undefined || (mapping.occurrence ?? 1) > matches.length) {
        const error = fail(!matches.length ? 'The exact quote is absent from the retained request; preserve its punctuation, whitespace and line endings.'
          : matches.length > 1 && mapping.occurrence === undefined ? 'This quote is ambiguous. Specify its one-based occurrence in the retained request.'
            : 'The requested quote occurrence does not exist in the retained request.');
        error.details = { mappingIndex, sourceRequestId: mapping.sourceRequestId, matchCount: matches.length, occurrenceBasis: 'one-based-exact-including-overlaps' };
        throw error;
      }
      const resolvedStart = matches[(mapping.occurrence ?? 1) - 1], resolvedEnd = resolvedStart + mapping.quote.length;
      if (start !== undefined && (start !== resolvedStart || end !== resolvedEnd))
        throw fail('The supplied quote and UTF-16 start/end span disagree; no interpretation was saved.');
      start = resolvedStart; end = resolvedEnd;
    }
    if (end <= start || end > source.text.length
      || new Set(mapping.requirementIds).size !== mapping.requirementIds.length
      || mapping.requirementIds.some(id => !requirements.some(item => item.id === id))
      || mapping.kind === 'required' && (!mapping.requirementIds.length || mapping.requirementIds.some(id => requirements.find(item => item.id === id)?.kind !== 'required')))
      throw fail('Map exact retained request text spans to existing requirements; required spans must retain required requirement identities.');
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
    || mapping.kind === 'required' && (!mapping.requirementIds.length || mapping.requirementIds.some(id => requirements.find(item => item.id === id)?.kind !== 'required')));
  const content = { sources, mappings, requirements };
  return { schemaVersion: 1, fingerprint: digest(content), sources, mappings, uncovered, unmappedRequiredIds, uncertainRequirementIds, invalidMappingCount: invalidMappings.length,
    complete: uncovered.length === 0 && unmappedRequiredIds.length === 0 && uncertainMappings.length === 0 && uncertainRequirementIds.length === 0 && invalidMappings.length === 0,
    authority: 'client-declared-interpretation-of-supplied-request', originalChatAuthenticityVerifiedByServer: false,
    semanticCompletenessVerifiedByServer: false,
    limitation: 'The server verifies supplied text preservation and explicit span mappings, not the original chat transcript authenticity or whether the client interpreted every semantic condition correctly. Empty requirements alone never requires user confirmation.' };
}
