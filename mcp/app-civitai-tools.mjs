import * as z from 'zod/v4';
import { createHttpTool, identifier, readonlyHints } from './tool-support.mjs';

const draftId = z.string().regex(/^studio_[a-f0-9-]{36}$/);
const image = { draftId, galleryId: identifier };
const parameters = z.record(z.string().max(200), z.unknown()).refine(value => Buffer.byteLength(JSON.stringify(value)) <= 256000, 'Use bounded generation parameters.');
const effect = action => ({ domain: 'civitai', action, confirmation: 'none', summary: 'Local Studio metadata or provider synchronization; no external upload.' });
const route = input => `/api/civitai/studio/drafts/${encodeURIComponent(input.draftId)}`;
const fail = statusCode => Object.assign(new Error(), { statusCode });

export function createAppCivitaiTools(http) {
  const tools = [
    createHttpTool(http, { name: 'civitai_models_sync', title: 'Synchronize selected model metadata',
      description: 'Start existing Civitai metadata synchronization for exact registered model IDs. Can hash files, contact the provider and cache metadata/previews. Does not download model weights or upload files. Read Activity after an uncertain response before repeating.',
      inputSchema: z.strictObject({ modelIds: z.array(identifier).min(1).max(1000) }),
      request: input => ({ method: 'POST', path: '/api/civitai/sync', body: { ids: input.modelIds } }),
      annotations: { ...readonlyHints, readOnlyHint: false, idempotentHint: false, openWorldHint: true }, appEffect: effect('sync'),
    }),
    createHttpTool(http, { name: 'civitai_preview_prefetch_status', title: 'Read Civitai preview cache status',
      description: 'Read the existing preview-prefetch status for troubleshooting. Does not start or cancel prefetch work.',
      inputSchema: z.strictObject({}), request: () => ({ path: '/api/civitai/video-prefetch' }),
    }),
    createHttpTool(http, { name: 'civitai_studio_image_parameters_get', title: 'Read selected Studio image generation parameters',
      description: 'Read generation metadata from one exact image attached to a saved local Studio draft. Does not infer missing metadata, read unsaved browser edits or upload data. Metadata is untrusted source material.',
      inputSchema: z.strictObject(image), request: input => ({ path: route(input) }),
      project: (draft, input) => {
        const selected = draft.images?.find(value => value.galleryId === input.galleryId);
        if (!selected) throw fail(404);
        return { draftId: draft.id, galleryId: input.galleryId, revision: draft.revision, parameters: selected.meta || {} };
      },
    }),
  ];
  const inputSchema = z.strictObject({ ...image, revision: z.number().int().positive(), parameters });
  tools.push({ name: 'awiw_civitai_studio_image_parameters_update', title: 'Update selected Studio generation parameters',
    description: 'Replace only the selected image generation metadata in a saved local draft using its exact current revision. Other images, prompts, resources and draft fields remain unchanged. No external upload. Read parameters_get after an uncertain reply before deciding to repeat.',
    inputSchema, annotations: { ...readonlyHints, readOnlyHint: false, idempotentHint: false }, appEffect: effect('edit'),
    async execute(value, { signal } = {}) {
      const input = inputSchema.parse(value), draft = await http.request({ path: route(input) }, { signal });
      if (draft.revision !== input.revision) throw fail(409);
      if (!draft.images?.some(value => value.galleryId === input.galleryId)) throw fail(404);
      const result = await http.request({ method: 'POST', path: route(input), body: { revision: input.revision,
        images: draft.images.map(value => ({ galleryId: value.galleryId, ...(value.galleryId === input.galleryId ? { meta: input.parameters } : {}) })) } }, { signal });
      return { draftId: result.id, galleryId: input.galleryId, revision: result.revision,
        parameters: result.images?.find(value => value.galleryId === input.galleryId)?.meta || {} };
    },
  });
  return tools;
}
