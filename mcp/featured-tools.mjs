import * as z from 'zod/v4';
import { createHttpTool, selectedFields, readonlyHints } from './tool-support.mjs';
import { featuredQuery, featuredCache, featuredImage, featuredSync } from './featured-projections.mjs';

const base = '/api/civitai/curate/featured';
const limit = z.number().int().min(1).max(50).default(24);
const includePrompts = z.boolean().default(false);
const cursor = z.string().regex(/^featured_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const summary = (input, keys = []) => ({ view: 'summary', ...selectedFields(input, keys) });
const liveRead = { ...readonlyHints, openWorldHint: true };

export function createFeaturedTools(http) {
  const tool = (name, title, description, schema, request, project, annotations = readonlyHints) => createHttpTool(http, {
    name: `civitai_curate_featured_${name}`, title, description, inputSchema: schema, request, project, annotations,
  });
  return [
    tool('sync_get', 'Read Featured page information progress',
      'Read the same pinned Featured page and its automatic metadata enrichment progress using syncId returned by featured_query. Does not start a query, retry provider requests or advance pagination. When enrichment.status is running, wait briefly before another sync_get; an idle cache receipt has not scheduled missing information, so start a bounded featured_query once instead; never repeatedly refresh the whole homepage or fetch all pages. Current content ratings and credential context remain authoritative. Completed image information is shared with the web app and persisted for reuse; cacheError means it could not be saved. Metadata and progress are not pixel inspection; read selected imageIds with awiw_civitai_image_results_get. Expired sync IDs require a new first-page query.',
      z.strictObject({syncId: z.string().regex(/^featured_sync_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/), includePrompts}),
      input => ({path: `${base}/sync/${input.syncId}`, query: summary(input, ['includePrompts'])}), featuredSync),
    tool('query', 'Browse Civitai Featured Images',
      'Read a bounded page of the actual Civitai homepage Featured Images using current content ratings. Keeps homepage order, source identity and cached/stale status; never substitutes a popular feed or registers a collection. Automatically enriches only this requested page with bounded concurrency and reuses shared persistent image information. Does not automatically fetch other pages. If enrichment.pending is positive, use awiw_civitai_curate_featured_sync_get with the returned syncId to read the same page until it settles. Homepage cards may omit generation metadata: unknown is not absent. Prompts are omitted unless includePrompts=true and available. Use awiw_civitai_curate_featured_image_get for selected public prompt/settings, awiw_civitai_curate_image_resources_resolve for linked models, then awiw_civitai_image_results_get with returned image IDs to inspect actual pixels (up to six per call). Use awiw_show_media with civitaiImageIds to present inspected results. This metadata listing alone is not pixel inspection. Cursors are transient and bound to limit/content ratings; refresh from the first page after expiry or conflict. No feed/settings/UI selection change, model download or generation.',
      z.strictObject({ limit, cursor: cursor.optional(), refresh: z.boolean().default(false), includePrompts }).refine(input => !input.cursor || !input.refresh, { message: 'Refresh Featured Images from the first page.' }),
      input => ({ method: 'POST', path: `${base}/query`, query: summary(input), body: selectedFields(input, ['limit', 'cursor', 'refresh', 'includePrompts']) }), featuredQuery, liveRead),
    tool('cache_get', 'Read cached Featured Images',
      'Read the bounded first page of the current in-memory Featured Images snapshot without a provider request. result=null means no current cache; use awiw_civitai_curate_featured_query to load it. Keeps source identity, homepage order and current content ratings. The homepage snapshot expires after restart, policy changes or its retained lifetime; verified image information persists separately and is merged into newly fetched snapshots. Prompts are opt-in when already available; no per-image enrichment, automatic pagination, feed/settings/UI selection change or image pixel read.',
      z.strictObject({ limit, includePrompts }),
      input => ({ path: `${base}/cache`, query: summary(input, ['limit', 'includePrompts']) }), featuredCache),
    tool('image_get', 'Read selected Featured image metadata',
      'Read one exact image ID returned by the current Featured Images snapshot. Loads that selected image public prompt/settings/resource identities through the existing owner under current content ratings. Defaults to bounded metadata without prompt text; includePrompts=true opts into bounded prompt text with truncation flags. An unknown metadata status is not proof of absence. Refresh the Featured list if its snapshot expired. Use awiw_civitai_curate_image_resources_resolve for linked model details and awiw_civitai_image_results_get for actual pixels; this metadata read is not visual inspection. No asset registration, model download, feed/settings/UI selection change or generation.',
      z.strictObject({ imageId: z.number().int().min(1).max(2147483647), includePrompts }),
      input => ({ path: `${base}/images/${input.imageId}`, query: summary(input, ['includePrompts']) }), featuredImage, liveRead),
  ];
}
