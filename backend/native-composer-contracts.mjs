import { SPOKEN_PLACE_NAMES } from '../shared/spoken-edit.js';
import * as z from 'zod/v4';
import { IMAGE_EDIT_REGION_LIMITS } from './comfy-image-edit-region-options.mjs';
import { normalizeStructureGuide } from './comfy-image-edit-engine.mjs';
import { normalizeVoiceRequest } from './voice-request.mjs';
import { characterOutputContextSchema } from './generation-output-folders.mjs';

export const nativeId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
export const nativeRequestId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const text = max => z.string().max(max).regex(/^[^\0]*$/);
export const nativeName = text(160).trim().min(1).regex(/^[^\r\n]*$/);
export const nativeChoice = text(1024).refine(value => !/[:\x00-\x1f\x7f]|^[\\/]/.test(value)
  && !value.split(/[\\/]/).some(part => ['.', '..'].includes(part)), 'Choose a catalog filename, not an absolute path or URL.');
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const nativeImageLorasSchema = z.array(z.strictObject({ name: nativeChoice.min(1), strengthModel: z.number().min(-20).max(20).optional(), strengthClip: z.number().min(-20).max(20).optional() })).max(64);
export const nativeImageBlendSchema = z.array(z.strictObject({ name: nativeChoice.min(1), share: z.number().int().min(0).max(10) })).min(2).max(3)
  .describe('Two or three models of one recipe mixed for this picture only, no file is made: whole shares that make 10, the first row being modelName. LoRAs are added to the mix.');
export const nativeEditOutputSizeSchema = z.strictObject({ width: z.number().int().min(512).max(2048).multipleOf(64), height: z.number().int().min(512).max(2048).multipleOf(64) });
const regionFields = Object.fromEntries(Object.entries(IMAGE_EDIT_REGION_LIMITS).map(([key,range])=>{const schema=z.number().int().min(range.min).max(range.max);return [key,(key==='contextPadding'?schema.nullable():schema).optional()];}));
export const nativeImageSettingsSchema = z.strictObject({
  recipeId:text(100).min(1),prompt:text(262144).trim().min(1),negativePrompt:text(262144).optional(),
  width:z.number().int().min(8).max(32768).multipleOf(8).optional(),height:z.number().int().min(8).max(32768).multipleOf(8).optional(),
  ...Object.fromEntries(['modelName','clipName1','clipName2','vaeName'].map(key=>[key,nativeChoice.optional()])),
  generation:z.strictObject({seed:integer.max(1_125_899_906_842_624).optional(),steps:integer.min(1).max(1000).optional(),cfg:z.number().min(0).max(100).optional(),sampler:text(100).min(1).optional(),scheduler:text(100).min(1).optional()}).optional(),
  loras:nativeImageLorasSchema.optional(),blend:nativeImageBlendSchema.optional(),
  fromCell:z.boolean().describe('With blend: the small picture of this ratio (image_blend_start, the same seed) is drawn first and the picture grows from it, keeping its composition and feel. Without it the picture is drawn afresh and looks different from the cell.').optional(),
  includeRefiner:z.boolean().optional(),refiner:z.strictObject({mode:z.literal('polish').optional(),strength:z.number().min(0).max(2).optional()}).optional(),
  includeUpscale:z.boolean().optional(),upscale:z.strictObject({target:z.enum(['2k','4k']).optional(),tileSize:integer.max(4096).multipleOf(64).optional(),tileOverlap:integer.max(1024).multipleOf(8).optional()}).optional(),
  output:z.strictObject({format:z.enum(['png','jpeg','webp']).optional(),quality:integer.min(1).max(100).optional(),pngCompression:integer.max(9).optional(),embedWorkflow:z.boolean().optional()}).optional(),
});
export const nativeImageCatalogQuerySchema=z.strictObject({recipeId:text(100).optional(),choiceField:z.enum(['modelChoices','vaeChoices','modelName','clipName1','clipName2','vaeName','loras']).default('modelChoices'),choiceOffset:z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),choiceLimit:z.coerce.number().int().min(1).max(100).default(30)});
export const nativeRemixReferenceSchema=z.strictObject({runId:nativeId,candidateId:nativeId});
export const nativeImageRequestSchema=z.strictObject({requestId:nativeRequestId,settings:nativeImageSettingsSchema,name:nativeName.optional(),remix:nativeRemixReferenceSchema.optional(),characterContext:characterOutputContextSchema.optional()});
export const nativeEditSourceSchema=z.union([
  z.strictObject({assetId:nativeId}),
  z.strictObject({sourceId:nativeId,sourceEnvironmentId:nativeId.optional()}),
  z.strictObject({promptId:nativeId,fileIndex:integer,sourceEnvironmentId:nativeId.optional()}),
]);
export const nativeStructureGuideSchema=z.strictObject({mode:z.enum(['canny','pose','depth','grayscale','hed','lineart','mlsd','scribble']),guideId:nativeId,
  lowThreshold:z.number().min(0).max(1).optional(),highThreshold:z.number().min(0).max(1).optional()}).superRefine((value,ctx)=>{try{normalizeStructureGuide(value);}catch{ctx.addIssue({code:'custom',message:'Use the existing guide thresholds; Canny low must be below high.'});}});
export const nativeEditSettingsSchema=z.strictObject({
  outputSize:nativeEditOutputSizeSchema.optional(),loras:nativeImageLorasSchema.optional(),
  sourceId:nativeId,engine:z.enum(['reference-edit','native-inpaint','flux3-reference-edit','ideogram-reference-edit','moss-reference-edit']).optional(),place:z.enum(SPOKEN_PLACE_NAMES).optional(),keepRest:z.boolean().optional(),generationMode:z.enum(['masked','guided','whole-image']).optional(),operation:z.enum(['remove','add','modify']),
  mossSettings:z.strictObject({modelName:nativeChoice.min(1),clipName:nativeChoice.min(1),vaeName:nativeChoice.min(1),editLora:nativeChoice.min(1),loraStrength:z.literal(1),cfg:z.literal(4),shift:z.literal(5)}).optional(),
  sourceDigest:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  maskId:nativeId.optional(),maskDataUrl:text(2_700_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/).optional(),referenceSourceId:nativeId.optional(),
  replacementPrompt:text(8000).optional(),scenePrompt:text(4000).optional(),preparedId:nativeId.optional(),
  structureGuide:nativeStructureGuideSchema.optional(),controlStrength:z.number().finite().min(0).max(10).optional(),seed:integer.optional(),steps:integer.min(1).max(100).optional(),...regionFields,
}).superRefine((value,ctx)=>{
  const engine=value.engine??'reference-edit',strength=value.controlStrength??1;
  const issue=message=>ctx.addIssue({code:'custom',message});
  if ((value.outputSize !== undefined || value.loras !== undefined) && (engine !== 'flux3-reference-edit' || value.operation !== 'modify' || value.generationMode && value.generationMode !== 'masked' || value.referenceSourceId || value.structureGuide)) issue('Output size and user LoRAs require full-frame FLUX.3 Modify without another reference or structure guide.');
  if(engine==='moss-reference-edit'){
    if(value.generationMode!=='whole-image'||!value.replacementPrompt?.trim()||value.scenePrompt
      ||['maskId','maskDataUrl','referenceSourceId','preparedId','structureGuide','maskExpansion','feather','contextPadding','controlStrength'].some(key=>value[key]!==undefined))issue('MOSS editing requires one original and a literal instruction in whole-image mode without mask, reference, guide or prepared translation fields.');
    return;
  }
  if(value.mossSettings)issue('MOSS settings require the MOSS editing engine.');
  if(value.generationMode==='whole-image'){
    if(engine==='native-inpaint'||!(value.replacementPrompt?.trim()||(value.place&&value.referenceSourceId))||['maskId','maskDataUrl','maskExpansion','feather','contextPadding','structureGuide','preparedId','scenePrompt','mossSettings'].some(key=>value[key]!==undefined))issue('An edit of the whole picture takes the words as said (replacementPrompt) with Ideogram 4.6, Qwen or FLUX.3, and no selection, guide or prepared translation.');
    return;
  }
  if(value.place)issue('A named place belongs to an edit of the whole picture (generationMode whole-image).');
  if(value.operation!=='remove'&&!value.replacementPrompt?.trim())issue('Describe the completed target image or edit.');
  if(value.referenceSourceId&&(engine==='native-inpaint'||value.operation==='remove'))issue('Use Qwen or FLUX.3 reference editing for an add/modify reference image.');
  if(engine==='native-inpaint'&&strength<=0||engine!=='native-inpaint'&&(strength!==1||value.structureGuide))issue('Only Union supports a prepared structure guide and custom positive control strength.');
  if(value.operation==='remove'&&value.structureGuide)issue('Disable structure guidance for content removal.');
  if(value.generationMode==='guided'){
    if(value.engine!=='native-inpaint'||value.operation!=='modify'||!value.structureGuide||!value.replacementPrompt?.trim()
      ||['maskId','maskDataUrl','maskExpansion','feather','contextPadding','referenceSourceId'].some(key=>value[key]!==undefined)||value.scenePrompt)ctx.addIssue({code:'custom',message:'Guided generation requires Union, one prepared guide and a whole-image description without masked controls.'});
  }else if(Boolean(value.maskId)===Boolean(value.maskDataUrl))ctx.addIssue({code:'custom',message:'Choose one cached mask or PNG mask for masked editing.'});
});
export const nativeEditRequestSchema=z.strictObject({environmentId:nativeId,requestId:nativeRequestId,settings:nativeEditSettingsSchema,name:nativeName.optional(),characterContext:characterOutputContextSchema.optional()});
export const nativeVoiceSettingsSchema=z.strictObject({modelId:text(130).optional(),model:text(130).optional(),lora:text(160).optional(),text:text(3000).optional(),language:text(40).optional(),direction:text(1000).optional(),directionWords:text(1000).optional(),seed:integer.max(2147483647).optional(),format:z.literal('wav').optional(),referenceText:text(3000).optional(),referenceSourceId:z.uuid().optional()});
export const nativeVoiceRequestSchema=z.strictObject({requestId:nativeRequestId,kind:z.enum(['tts','stt']),purpose:z.literal('reference').optional(),settings:nativeVoiceSettingsSchema,sourceId:z.uuid().optional(),referenceSourceId:z.uuid().optional()}).superRefine((value,ctx)=>{try{normalizeVoiceRequest(value);}catch{ctx.addIssue({code:'custom',message:'Choose the existing Voice model, supported speech fields and matching cached source/reference settings.'});}});
export const nativeVoiceSaveSchema=z.strictObject({requestId:nativeRequestId,name:nativeName.optional(),text:text(64000).optional()});
export const nativeResultSaveSchema=z.strictObject({environmentId:nativeId,requestId:nativeRequestId,promptId:nativeId,name:nativeName.optional()});
export const nativeVoiceResultSaveSchema=z.strictObject({requestId:nativeRequestId,runId:z.uuid(),name:nativeName.optional(),text:text(64000).optional()});
