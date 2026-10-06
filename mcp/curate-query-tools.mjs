import * as z from 'zod/v4';
import { createHttpTool, selectedFields, readonlyHints } from './tool-support.mjs';
import { curateConditionsPage, curateQueryJob, curateImageResources, assertCurateInput } from './curate-query-projections.mjs';

const base = '/api/civitai/curate';
const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const requestId = z.string().length(36).regex(new RegExp(`^${uuid}$`));
const jobId = z.string().length(42).regex(new RegExp(`^query_${uuid}$`));
const feedId = z.string().length(41).regex(new RegExp(`^feed_${uuid}$`));
const cursor = z.string().length(43).regex(new RegExp(`^curate_${uuid}$`));
const positive = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const text = max => z.string().max(max).refine(value => value.isWellFormed())
  .regex(/^[^\u0000-\u001f\u007f-\u009f\p{Cf}]*$/u);
const creator = z.strictObject({ username: text(96).min(1).refine(value => {
  const normalized = value.normalize('NFKC').replace(/^@/, '');
  return normalized.length > 0 && !/\s/.test(normalized);
}), userId: positive.optional() });
const selector = max => text(max).min(1).refine(value => value.normalize('NFKC').trim().length > 0);
const labels = { name: text(192).optional(), versionName: text(192).optional(), type: text(64).optional(), creator: text(96).optional() };
const resource = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('model'), modelId: positive, ...labels }),
  z.strictObject({ kind: z.literal('version'), modelVersionId: positive, modelId: positive.optional(), ...labels }),
]);
const rules = z.strictObject({
  creators: z.array(creator).max(8).default([]), resources: z.array(resource).max(8).default([]),
  baseModels: z.array(selector(256)).max(8).default([]),
  includeTerms: z.array(selector(96)).max(12).default([]), excludeTerms: z.array(selector(96)).max(12).default([]),
  sort: z.enum(['Most Reactions', 'Most Comments', 'Most Collected', 'Newest', 'Oldest', 'Random']).default('Most Reactions'),
  period: z.enum(['AllTime', 'Year', 'Month', 'Week', 'Day']).default('Week'),
});
const page = { cursor: cursor.optional(), limit: z.number().int().min(1).max(50).default(24), refresh: z.boolean().default(false) };
const readPage = { offset: z.number().int().min(0).max(50).default(0), limit: z.number().int().min(1).max(50).default(24), includePrompts: z.boolean().default(false) };
const liveRead = { ...readonlyHints, openWorldHint: true };

export function createCurateQueryTools(http, { allowCurateQueries = false } = {}) {
  const tool = (name, title, description, inputSchema, request, project, annotations = readonlyHints) => {
    const value = createHttpTool(http, { name: `civitai_curate_${name}`, title, description, inputSchema, request, project, annotations });
    const execute = value.execute;
    value.execute = (input, options) => { assertCurateInput(input); return execute(input, options); };
    return value;
  };
  const tools = [
    tool('rules_query', 'Query unsaved Curate conditions',
      'Query explicit unsaved rules with the same bounded provider merge/filter logic and current AWIW browsing levels as saved feeds. Does not save or select a feed. Empty selector groups use existing Curate semantics. Prompts are omitted unless includePrompts=true, then bounded with truncation flags. No raw metadata or media URLs; image page URLs are canonical. Caller cancellation stops this foreground request. Cursor is transient, rule/rating-bound and consumed; after an uncertain page reply or 409/404 restart from the first page instead of blindly repeating it. No automatic pagination or background job.',
      z.strictObject({ rules, ...page, includePrompts: z.boolean().default(false) }),
      input => ({ method: 'POST', path: `${base}/conditions/query`, query: { view: 'summary' }, body: selectedFields(input, ['rules', 'cursor', 'limit', 'refresh', 'includePrompts']) }),
      curateConditionsPage, { ...liveRead, idempotentHint: false }),
    tool('query_get', 'Read a retained Curate query',
      'Read one retained MCP-started query by query_<original requestId>. Returns bounded progress and one explicit result slice; prompts require includePrompts=true. This is a transient in-memory receipt, not a durable task: at most 32 jobs, eight running; completed jobs expire after ten minutes and running queries time out after fifteen minutes. Settings reset, restart or eviction may remove it. A 404 is not proof that an accepted query never ran. Does not query the provider, resume work or automatically paginate.',
      z.strictObject({ jobId, ...readPage }),
      input => ({ path: `${base}/queries/${input.jobId}`, query: { view: 'summary', ...selectedFields(input, ['offset', 'limit', 'includePrompts']) } }),
      curateQueryJob),
    tool('image_resources_resolve', 'Resolve one Curate image’s model links',
      'Check exactly one provider image ID under current AWIW browsing levels, then use the existing bounded local/provider model-link resolver. Returns typed resource references and bounded local asset/provider identities. May reuse current-rating provider cache; at most eight unknown model identities are remotely resolved. Does not download models or media, edit assets or accept caller metadata, hashes, URLs, paths or resource references. No raw generation metadata, local paths, signed media URLs or provider errors.',
      z.strictObject({ imageId: positive }),
      input => ({ method: 'POST', path: `${base}/resources`, query: { view: 'summary' }, body: { imageId: input.imageId } }),
      curateImageResources, liveRead),
  ];
  if (allowCurateQueries === true) tools.push(
    tool('query_start', 'Start a retained Curate query',
      'Start one detached provider query using either a saved feed at its explicit feedRevision or unsaved rules. Use a new canonical lowercase UUID requestId for a new intent. The receipt is query_<requestId>; a retained replay with identical normalized conditions, revision and browsing levels returns the same job, while changed intent fails 409. Acceptance outlives caller cancellation. Receipts are in memory only (32 retained/eight running, ten-minute completed TTL, fifteen-minute running timeout); reset/restart/expiry/eviction can remove them. After an uncertain reply read query_get with the original ID; never automatically generate a new UUID or replay after a missing receipt. Returned prompts are omitted; use query_get explicitly. Does not save a feed, download media or generate images.',
      z.union([
        z.strictObject({ requestId, feedId, feedRevision: positive, ...page }),
        z.strictObject({ requestId, rules, ...page }),
      ]),
      input => ({ method: 'POST', path: `${base}/queries`, query: { view: 'summary' }, body: selectedFields(input, ['requestId', 'feedId', 'feedRevision', 'rules', 'cursor', 'limit', 'refresh']) }),
      curateQueryJob, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }),
    tool('query_cancel', 'Cancel a retained Curate query',
      'Request cancellation of one retained MCP-started Curate query. Does not control generic tasks, UI-started queries, ComfyUI or other processes. cancelRequested records a request, not proof that the provider has finished; observe query_get afterward. Completed jobs are unchanged. After an uncertain reply read the original job; a missing receipt after reset/restart/expiry/eviction is not proof of cancellation or non-execution. Never automatically start replacement work.',
      z.strictObject({ jobId }),
      input => ({ method: 'DELETE', path: `${base}/queries/${input.jobId}`, query: { view: 'summary' }, body: {} }),
      curateQueryJob, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }),
  );
  return tools;
}
