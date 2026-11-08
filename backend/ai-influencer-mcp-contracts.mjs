import * as z from 'zod/v4';
import { INFLUENCER_RECIPE_ID, INFLUENCER_AUDIO_MODES, INFLUENCER_OUTPUT_FORMATS, INFLUENCER_PRESETS, INFLUENCER_ACTION_EXAMPLES, normalizeInfluencerDraft, influencerAudioMode, applyInfluencerAudioMode } from '../src/ai-influencer-settings.js';

const text=max=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/);
const revision=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const title=text(160).min(1).refine(value=>Boolean(value.trim())&&!/[\u0000-\u001f]/.test(value));
const optionalNumber=(min,max,integer=false)=>{const schema=integer?z.number().int():z.number();return schema.min(min).max(max).nullable().optional();};
export const influencerDraftPatchSchema=z.strictObject({
  name:text(160).optional(), characterId:id.optional(), includeBodyReferences:z.boolean().optional(), refImageSize:z.enum(['match','max']).optional(),
  preset:z.enum(INFLUENCER_PRESETS.map(row=>row.id)).optional(), actionExampleId:z.enum(INFLUENCER_ACTION_EXAMPLES.map(row=>row.id)).optional(),
  location:text(2000).optional(), action:text(2000).optional(), dialogue:text(2000).optional(), audioMode:z.enum(INFLUENCER_AUDIO_MODES).optional(),
  wardrobe:text(1000).optional(),locationAssetId:z.union([z.literal(''),z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/)]).optional(),
  timeOfDay:z.enum(['','morning','day','sunset','night']).optional(),lighting:z.enum(['','window','studio','soft','natural']).optional(),
  shotSize:z.enum(['closeup','bust','medium','full']).optional(),endShotSize:z.enum(['','closeup','bust','medium','full']).optional(),cameraAngle:z.enum(['eye-level','high-angle','low-angle','profile45']).optional(),cameraMotion:z.enum(['static','push-in','pull-back','sideways','handheld']).optional(),showSafeArea:z.boolean().optional(),
  timeline:z.array(z.strictObject({id:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/),track:z.enum(['action','dialogue','camera','sound']),start:z.number().finite().min(0).max(600),end:z.number().finite().min(0).max(600),text:text(2000)}).refine(value=>value.end>value.start)).max(64).refine(value=>new Set(value.map(row=>row.id)).size===value.length).optional(),
  duration:text(40).regex(/^\d+(?:\.\d+)?$/).optional(), environmentId:id.optional(), recipeId:z.literal(INFLUENCER_RECIPE_ID).optional(),
  width:z.number().int().min(32).max(8192).optional(), height:z.number().int().min(32).max(8192).optional(),
  samplingProfileId:id.optional(), seed:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(), random:z.boolean().optional(),
  steps:optionalNumber(1,1000,true), cfg:optionalNumber(0,100), fps:optionalNumber(1,240,true), decodingProfileId:id.optional(), memoryMode:z.enum(['balanced','conservative']).optional(),
  output:z.strictObject({format:z.enum(INFLUENCER_OUTPUT_FORMATS).optional(),folder:text(180).optional(),embedWorkflow:z.boolean().optional()}).refine(value=>Object.keys(value).length>0).optional(),
  promptOverride:text(16000).optional(),
}).refine(value=>!(value.actionExampleId!==undefined&&value.action!==undefined),'Choose an action example or authored action, not both.');
export const influencerMcpSchemas=Object.freeze({
  catalog:z.strictObject({environmentId:id.optional(),workId:id.optional()}),
  workGet:z.strictObject({workId:id}),
  workCreate:z.strictObject({workId:id,revision,title:title.optional(),patch:influencerDraftPatchSchema.optional()}),
  workUpdate:z.strictObject({workId:id,revision,title:title.optional(),patch:influencerDraftPatchSchema.optional()}).refine(value=>value.title!==undefined||value.patch&&Object.keys(value.patch).length>0,'Choose an authoring field to update.'),
  preflight:z.strictObject({workId:id}),
});
export function parseInfluencerMcp(name,value){
  try{return influencerMcpSchemas[name].parse(value);}catch{throw Object.assign(new Error('Read the exact Influencer schema and supply bounded authoring fields and current work revision.'),{statusCode:400,code:'INFLUENCER_INPUT_INVALID'});}
}
// Mirrors the manual short-video submission policy without rewriting a retained
// legacy draft merely because it was read. Both preflight and admission use it.
export function prepareInfluencerProductionDraft(value){
  const normalized=normalizeInfluencerDraft(value),draft=applyInfluencerAudioMode(normalized,influencerAudioMode(normalized));
  if(draft.width*16!==draft.height*9)throw Object.assign(new Error('Choose a portrait 9:16 output for this short video.'),{statusCode:409,code:'INFLUENCER_PORTRAIT_REQUIRED'});
  if(!draft.action.trim()&&!draft.promptOverride.trim())throw Object.assign(new Error('Describe the visible action or explicitly apply an action example before generating.'),{statusCode:409,code:'INFLUENCER_ACTION_REQUIRED'});
  return draft;
}
