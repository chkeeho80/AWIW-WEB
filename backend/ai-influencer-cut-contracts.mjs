import * as z from 'zod/v4';
import {influencerDraftPatchSchema} from './ai-influencer-mcp-contracts.mjs';
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/),cutId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/),revision=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),requestId=z.string().uuid().regex(/^[a-f0-9-]+$/);
const title=z.string().max(160).refine(value=>!/[\x00-\x1f]/.test(value));
export const influencerCutTrimSchema=z.strictObject({start:z.number().finite().min(0).max(600),end:z.number().finite().min(0).max(600).nullable()}).refine(value=>value.end===null||value.end>value.start,'The trim end must follow its start.');
function cutActions(withWorkId){const base={...(withWorkId?{workId:id}:{}),revision};return z.discriminatedUnion('action',[
  z.strictObject({...base,action:z.literal('initialize')}),
  z.strictObject({...base,action:z.literal('add'),cutId,title:title.optional(),draft:influencerDraftPatchSchema.optional()}),
  z.strictObject({...base,action:z.literal('update'),cutId,title:title.optional(),patch:influencerDraftPatchSchema.optional(),trim:influencerCutTrimSchema.optional()}).refine(value=>value.title!==undefined||value.patch!==undefined||value.trim!==undefined,'Choose a cut field to update.'),
  z.strictObject({...base,action:z.literal('reorder'),order:z.array(cutId).min(1).max(32).refine(value=>new Set(value).size===value.length)}),
  z.strictObject({...base,action:z.literal('retire'),cutId}),
  z.strictObject({...base,action:z.literal('activate'),cutId}),
]);}
export const influencerCutActionBodySchema=cutActions(false);
export const influencerCutMcpSchemas=Object.freeze({get:z.strictObject({workId:id}),update:cutActions(true),productionGet:z.strictObject({workId:id,cutId:cutId.optional()}),generate:z.strictObject({workId:id,revision,requestId,cutId:cutId.optional()}),stop:z.strictObject({workId:id,requestId,cutId:cutId.optional()}),select:z.strictObject({workId:id,assetId:id,cutId:cutId.optional()}),generateRemaining:z.strictObject({workId:id,revision,requestId}),stopRemaining:z.strictObject({workId:id,requestId})});
export const influencerAssemblyOutputSchema=z.strictObject({format:z.enum(['mp4','webm']).optional(),folder:z.string().max(180).optional()});
export const influencerAssemblyStartBodySchema=z.strictObject({revision,requestId,mode:z.enum(['preview','final']),snapshotDigest:z.string().regex(/^[a-f0-9]{64}$/),output:influencerAssemblyOutputSchema.optional()});
export const influencerAssemblyMcpSchemas=Object.freeze({get:z.strictObject({workId:id}),start:influencerAssemblyStartBodySchema.extend({workId:id}),stop:z.strictObject({workId:id,requestId})});
