import * as z from 'zod/v4';
import { APPEARANCE_GROUPS, CHARACTER_RECIPE_IDS, CHARACTER_REFERENCE_ROLES } from '../src/character-studio-state.js';
import { nativeId as id, nativeRequestId as requestId, nativeImageLorasSchema } from './native-composer-contracts.mjs';

const text=max=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const name=text(160).regex(/^[^\r\n]*$/);
const role=z.enum(CHARACTER_REFERENCE_ROLES);
const appearance=z.strictObject(Object.fromEntries(APPEARANCE_GROUPS.flatMap(group=>group.fields).map(field=>[field.key,z.enum(field.options.map(option=>option.value)).optional()])));
const generation=z.strictObject({width:z.number().int().min(512).max(2048).multipleOf(64).optional(),height:z.number().int().min(512).max(2048).multipleOf(64).optional(),loras:nativeImageLorasSchema.optional()});
const job={characterId:id,requestId};
const target={characterId:id,canonicalId:id,expectedLifecycleVersion:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)};
export const characterMcpSchemas=Object.freeze({
  catalog:z.strictObject({environmentId:id.optional()}),
  list:z.strictObject({query:text(200).optional(),view:z.enum(['live','trash']).default('live'),offset:z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),limit:z.coerce.number().int().min(1).max(50).default(20)}),
  get:z.strictObject({characterId:id}),
  assetsList:z.strictObject({query:text(200).optional(),view:z.enum(['active','trash']).default('active'),offset:z.coerce.number().int().min(0).max(1000000).default(0),limit:z.coerce.number().int().min(1).max(120).default(40)}),
  assetsGet:z.strictObject({characterId:id,view:z.enum(['active','trash']).default('active'),offset:z.coerce.number().int().min(0).max(1000000).default(0),limit:z.coerce.number().int().min(1).max(120).default(60)}),
  create:z.strictObject({requestId,name:name.optional(),sourceCharacterId:id.optional(),assetId:id.optional(),appearance:appearance.optional(),environmentId:id.optional(),recipeId:z.enum(CHARACTER_RECIPE_IDS).optional(),prompt:text(8000).optional(),generation:generation.optional()}).refine(value=>!value.sourceCharacterId||!value.assetId,'Choose either an existing character variant or a new starting image.'),
  cover:z.strictObject({characterId:id,add:z.strictObject({assetId:id,theme:z.enum(['normal','fun','sensual'])}).optional(),use:z.union([id,z.literal('')]).optional()}),
  update:z.strictObject({characterId:id,name:name.optional(),appearance:appearance.optional(),environmentId:id.optional(),recipeId:z.enum(CHARACTER_RECIPE_IDS).optional(),prompt:text(8000).optional(),generation:generation.optional(),versionEdit:z.strictObject({role:z.enum(['canonical',...CHARACTER_REFERENCE_ROLES]),prompt:text(4000)}).optional()}).refine(value=>Object.keys(value).length>1,'Choose at least one character field to update.'),
  candidate:z.strictObject({...job,environmentId:id}),
  reference:z.strictObject({...job,environmentId:id,role,prompt:text(8000).optional(),generation:generation.optional()}),
  job:z.strictObject(job),
  save:z.strictObject({...job,fileIndex:z.number().int().min(0).max(99).optional()}),
  identity:z.strictObject({characterId:id,assetId:id}),
  baseline:z.strictObject({...target,assetId:id,sourceAssetId:id,variantOf:id,requestId,appearance:appearance.optional()}),
  referenceSettings:z.strictObject({...target,role,prompt:text(8000).optional(),generation:generation.optional()}).refine(value=>value.prompt!==undefined||value.generation!==undefined,'Choose a reference prompt or generation setting to save.'),
  asset:z.strictObject({characterId:id,assetId:id,role:z.enum(['candidate',...CHARACTER_REFERENCE_ROLES]),canonicalId:id.optional()}).refine(value=>value.role==='candidate'||Boolean(value.canonicalId),'Pin the current canonical face when replacing a reference.'),
  approve:z.strictObject({characterId:id,role,assetId:id,approved:z.boolean()}),
  edited:z.strictObject({characterId:id,assetId:id,role:z.enum(['canonical',...CHARACTER_REFERENCE_ROLES]),canonicalId:id,sourceAssetId:id,expectedLifecycleVersion:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),requestId,variantOf:id.optional()}),
  // Scene outfits: make one (or a new take of one), read it back, and keep, rename, choose a take, or remove it.
  outfit:z.strictObject({characterId:id,requestId,environmentId:id,outfitId:id.optional(),name:text(60).refine(value=>value.trim().length>0,'Name the outfit.'),wear:text(300).refine(value=>value.trim().length>0,'Describe the outfit.')}),
  outfitGet:z.strictObject({characterId:id,outfitId:id}),
  outfitSet:z.strictObject({characterId:id,outfitId:id,name:text(60).optional(),wear:text(300).optional(),approved:z.boolean().optional(),use:id.optional(),remove:z.literal(true).optional()}),
  walks:z.strictObject({}),walkSetup:z.strictObject({}),walk:z.strictObject({characterId:id}),
  // Taking pictures that are no longer needed off a character.
  picturesRemove:z.strictObject({characterId:id,assetIds:z.array(id).min(1).max(200)}),
  lifecycle:z.strictObject({revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),characterId:id,action:z.enum(['trash','restore','purge'])}),
});
export const parseCharacterMcp=(name,value)=>{try{return characterMcpSchemas[name].parse(value);}catch{throw Object.assign(new Error('Read the exact Character tool schema and use bounded character, asset and request IDs.'),{statusCode:400,code:'CHARACTER_MCP_INPUT_INVALID'});}};
