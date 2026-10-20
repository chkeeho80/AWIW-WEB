import * as z from 'zod/v4';

export const civitaiImageIds = z.array(z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)).min(1).max(6);
export const civitaiResultId = imageId => `civitai_image_${imageId}`;
export const mediaItemId = item => item.resultId ?? item.assetId;
