import * as z from 'zod/v4';

const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
// An optional creation-time purpose, not an API for relabeling existing assets.
// The production owner validates the current work before native admission.
export const productionMaterialContextSchema=z.strictObject({workId:id,
  expectedRevision:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),role:z.literal('reference'),
  shotId:id.optional(),materialId:id.optional()});

export const productionMaterialCreationGuidance=' For a new Director reference, supply productionContext using the current owned workId, expectedRevision and role:reference, plus applicable shotId/materialId. The owner records its purpose at creation so the saved result belongs in Production materials. Omit it for ordinary images and existing references; it cannot relabel an old asset or declare a final result.';
