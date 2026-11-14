import * as z from 'zod/v4';
import { identifier } from './tool-support.mjs';
import { mediaAssetIds } from './media-results.mjs';
import { civitaiImageIds, civitaiResultId, mediaItemId } from './media-identities.mjs';

// Hex escapes preserve the same controls rule in both JS and Go/RE2 clients.
const text = max => z.string().max(max).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/);
export const presentationSchema = z.strictObject({
  title: text(160).optional(), description: text(3000).optional(),
  groups: z.array(z.strictObject({ title: text(160).optional(), description: text(2000).optional(),
    layout: z.enum(['auto', 'grid', 'list']).default('auto'),
    items: z.array(z.strictObject({ assetId: identifier.optional(), resultId: identifier.optional(), caption: text(2000).optional(), revision: z.string().regex(/^[a-f0-9]{64}$/).optional() })
      .refine(item => Boolean(item.assetId) !== Boolean(item.resultId), 'Use exactly one resultId or assetId.')).min(1).max(6),
  })).min(1).max(6),
});
export const showMediaSchema = z.strictObject({ assetIds: mediaAssetIds.optional(), civitaiImageIds: civitaiImageIds.optional(), presentation: presentationSchema.optional() })
  .refine(input => (new Set(input.assetIds).size + new Set(input.civitaiImageIds).size) >= 1
    && (new Set(input.assetIds).size + new Set(input.civitaiImageIds).size) <= 6
    && !input.assetIds?.some(id => new Set((input.civitaiImageIds ?? []).map(civitaiResultId)).has(id)), 'Select between one and six distinct results without cross-source identity collisions.');

// Validate before any file read. Captions cannot replace authoring records or
// refer to an arbitrary path, URL, another selection or an executable action.
export function validateMediaPresentation(assetIds, presentation) {
  if (!presentation) return;
  const selected = new Set(assetIds), seen = new Set();
  for (const item of presentation.groups.flatMap(group => group.items)) {
    const id = mediaItemId(item);
    if (!selected.has(id) || seen.has(id)) throw Object.assign(new Error('Each selected result must appear exactly once.'), { statusCode: 400 });
    seen.add(id);
  }
  if (seen.size !== selected.size) throw Object.assign(new Error('Each selected result must appear exactly once.'), { statusCode: 400 });
}

export function verifyPresentedRevisions(items, presentation) {
  if (!presentation) return;
  const byId = new Map(items.map(item => [mediaItemId(item), item]));
  for (const item of presentation.groups.flatMap(group => group.items)) {
    if (item.revision && byId.get(mediaItemId(item))?.revision !== item.revision) throw Object.assign(new Error('The selected result changed. Read it again before composing a view.'), { statusCode: 409 });
  }
}
