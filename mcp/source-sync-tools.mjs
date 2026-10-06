import * as z from 'zod/v4';
import { createHttpTool, readonlyHints, identifier, pageLimit } from './tool-support.mjs';
import { sourceSyncPage, sourceSyncFailures, sourceSyncChange } from './source-sync-projections.mjs';

const base = '/api/civitai/source-sync';
const page = z.strictObject({ sourceId: identifier.optional(), offset: z.number().int().min(0).max(100000).default(0), limit: pageLimit });

export function createSourceSyncTools(http, { allowSourceSync = false } = {}) {
  const tool = (name, title, description, inputSchema, request, project, annotations = readonlyHints) => createHttpTool(http, {
    name: 'civitai_source_sync_' + name, title, description, inputSchema, request, project, annotations,
  });
  const tools = [
    tool('list', 'Model-folder Civitai synchronization status',
      'Read registered model-folder scan and Civitai-sync status and counters from local owners. No scan, hash, provider request, paths, current filenames or raw errors. Keep the filter unchanged while paging; restart after changes. Automatic-sync consent is independent of paused state. Use Activity and its latest availableActions for task pause/resume/retry.',
      page, input => ({ path: base, query: { view: 'summary', ...input } }), sourceSyncPage),
    tool('failures_list', 'Model-folder sync failure summaries',
      'Read paged local failure identities, phase and reason metadata. Models with no public hash match are distinct from operational failures. No filenames, folder paths or raw provider/filesystem error text; read explicit Activity details/logs when needed. Paging is a live view, so restart after changes.',
      page, input => ({ path: base + '/failures', query: { view: 'summary', ...input } }), sourceSyncFailures),
  ];
  if (allowSourceSync === true) tools.push(
    tool('set', 'Set model-folder automatic synchronization consent',
      'Set enabled explicitly for up to 100 distinct registered model-folder IDs. Enabling can start scanning/hashing and Civitai metadata/preview requests; disabling stops those folders. A 202 response reports current/admitted state, never completion. Accepted actions outlive cancelled waits; read these same source IDs before repeating an uncertain reply. Repeated enable can reset queued work. Pause/resume/retry remains under existing Task control, independently of this consent scope. No arbitrary paths or folder registration.',
      z.strictObject({ sourceIds: z.array(identifier).min(1).max(100).refine(ids => new Set(ids).size === ids.length, 'Use distinct source IDs.'), enabled: z.boolean() }),
      input => ({ method: 'POST', path: base, query: { view: 'summary' }, body: { sourceIds: input.sourceIds, action: input.enabled ? 'enable' : 'disable' } }),
      sourceSyncChange, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }),
  );
  return tools;
}
