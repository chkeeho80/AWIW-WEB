import { CHARACTER_REFERENCE_ROLES, CHARACTER_REFERENCE_HISTORY_LIMIT, CHARACTER_REFERENCE_PROMPT_HISTORY_LIMIT, normalizeCharacterGeneration, characterCandidatePrompt, characterReferencePrompt, characterReferenceUsesSourceAppearance, characterVersionNeedsRepresentative } from './character-studio-state.js';

const fail=(code,message)=>Object.assign(new Error(message),{code});
const randomSeed=()=>Math.floor(Math.random()*2147483647);

/** The Character UI and common MCP adapter compile the same native image settings. */
export function characterCandidateSettings(draft,recipe,{seed=randomSeed()}={}){
  if(!recipe?.available||recipe.id!==draft.candidateRecipeId)throw fail('CHARACTER_RECIPE_UNAVAILABLE','The selected character image recipe is unavailable.');
  const defaults=recipe.defaults||{},generation=normalizeCharacterGeneration(draft.generation,{dimensions:recipe.dimensions});
  const settings={recipeId:recipe.id,prompt:characterCandidatePrompt(draft),width:generation.width,height:generation.height,loras:generation.loras,
    generation:{seed,steps:defaults.steps,cfg:defaults.cfg,sampler:defaults.sampler,scheduler:defaults.scheduler}};
  for(const key of ['modelName','clipName1','clipName2','vaeName'])if(recipe.modelFields?.[key]?.selected)settings[key]=recipe.modelFields[key].selected;
  return settings;
}

export function characterReferencePlan(draft,role,{canonical,capability,added}={}){
  if(!draft?.canonicalId||!canonical?.assetId||!CHARACTER_REFERENCE_ROLES.includes(role))throw fail('CHARACTER_IDENTITY_REQUIRED','Choose a saved character face and a known reference view.');
  if(characterVersionNeedsRepresentative(draft))throw fail('CHARACTER_REPRESENTATIVE_REQUIRED','Create or choose this version’s new representative before creating its reference views. The inherited image is a source only.');
  if(!capability?.available||capability.outputSize?.available!==true)throw fail('CHARACTER_REFERENCE_UNAVAILABLE','FLUX.3 reference creation is unavailable in this environment.');
  const generationSettings=normalizeCharacterGeneration(draft.referenceGeneration[role],{dimensions:capability.outputSize});
  if(generationSettings.loras.length&&capability.loraSupport?.available!==true)throw fail('CHARACTER_REFERENCE_LORA_UNAVAILABLE','This reference owner cannot use the selected LoRAs.');
  // The body is set once, in the upper-body front view (made from the chosen face); every other view is turned or widened from
  // it, so the build is one build: the upper-body back and the profiles from the upper-body front, the full body from the upper-body
  // front, and the full-body back from the upper-body back (its back, spine and shoulders) with the full body front given for the
  // legs; the nude views from the full-body ones. (A view whose source is not approved yet is made from the chosen face.)
  const ok=key=>draft.references[key]?.approved?draft.references[key]:null;
  const pair=role==='fullbodyBack'&&ok('back')&&ok('fullbody')?{anchor:ok('back'),reference:ok('fullbody')}:null;
  const anchor=pair?.anchor||({back:ok('front'),profileLeft:ok('front'),profileRight:ok('front'),smile:ok('portrait'),talking:ok('portrait'),seated:ok('fullbody')||ok('front'),hands:ok('front'),fullbody:ok('front'),fullbodyBack:ok('fullbody')||ok('back'),bodyFront:ok('fullbody'),bodyBack:ok('fullbodyBack')||ok('bodyFront')})[role]||canonical;
  return {generationSettings,replacementPrompt:characterReferencePrompt(draft,role,{sourceOnly:characterReferenceUsesSourceAppearance(draft),added,withReference:Boolean(pair)}),sourceAssetId:anchor.assetId,...(pair?{referenceAssetId:pair.reference.assetId}:{})};
}

export function characterReferenceSettings(plan,{source,reference,maskDataUrl,capability,seed=randomSeed()}={}){
  if(!source?.id||!Number.isSafeInteger(source.width)||!Number.isSafeInteger(source.height)||source.width<1||source.height<1||source.width*source.height>40_000_000)throw fail('CHARACTER_SOURCE_INVALID','Use the unchanged registered reference image.');
  const generation=plan.generationSettings;
  // With a second picture to take from (the legs of the full-body back), the edit keeps the source's own size: a set output size
  // and user LoRAs are for a single source only.
  if(plan.referenceAssetId&&!reference?.id)throw fail('CHARACTER_SOURCE_INVALID','Use the registered reference image as well.');
  return {sourceId:source.id,engine:'flux3-reference-edit',operation:'modify',maskDataUrl,replacementPrompt:plan.replacementPrompt,
    ...(reference?.id?{referenceSourceId:reference.id}:{outputSize:{width:generation.width,height:generation.height},...(generation.loras.length?{loras:generation.loras}:{})}),maskExpansion:0,feather:0,contextPadding:null,steps:capability.defaultSteps||16,seed};
}

export function assertCharacterReferenceRoom(draft,role){
  const previous=draft.references[role],history=draft.referenceHistory[role]||[];
  if(previous&&!history.some(row=>row.assetId===previous.assetId)&&history.length>=CHARACTER_REFERENCE_HISTORY_LIMIT)throw fail('CHARACTER_REFERENCE_HISTORY_LIMIT','Preserve or remove an older reference version before replacing this view.');
}
export function replaceCharacterReference(draft,role,row){
  const previous=draft.references[role];if(previous?.assetId===row.assetId)return;
  assertCharacterReferenceRoom(draft,role);
  if(previous&&!draft.referenceHistory[role].some(value=>value.assetId===previous.assetId))draft.referenceHistory[role].push({...previous});
  draft.references[role]={...row,canonicalId:draft.canonicalId,approved:false};
}
export function applyCharacterEditedReceipt(draft,context,row){
  if(draft.lifecycleVersion!==context.expectedLifecycleVersion||draft.canonicalId!==context.canonicalId)throw fail('CHARACTER_EDIT_TARGET_CHANGED','The character or reference changed while this image was being edited.');
  const before=context.role==='canonical'?draft.candidates.find(value=>value.assetId===draft.canonicalId):draft.references[context.role];
  if(before?.assetId!==context.sourceAssetId||context.role==='canonical'&&(!draft.parentId||draft.parentId!==context.variantOf)||context.role!=='canonical'&&!CHARACTER_REFERENCE_ROLES.includes(context.role))throw fail('CHARACTER_EDIT_TARGET_CHANGED','Use the same saved reference image and character version.');
  if(context.role==='canonical'){
    assertCharacterReferenceRoom(draft,'front');if(draft.candidates.length>=128&&!draft.candidates.some(value=>value.assetId===row.assetId))throw fail('CHARACTER_CANDIDATE_LIMIT','The character candidate limit is reached.');
    const previous=draft.canonicalId;
    for(const role of CHARACTER_REFERENCE_ROLES)if(draft.referencePrompts[role]?.trim()&&(draft.referencePromptHistory?.[role]?.length||0)>=CHARACTER_REFERENCE_PROMPT_HISTORY_LIMIT)throw fail('CHARACTER_PROMPT_HISTORY_LIMIT','Preserve or resolve older reference prompts before changing the representative.');
    const archivedAt=new Date().toISOString();
    for(const role of CHARACTER_REFERENCE_ROLES){const prompt=draft.referencePrompts[role];if(prompt?.trim()){draft.referencePromptHistory??={};draft.referencePromptHistory[role]??=[];draft.referencePromptHistory[role].push({canonicalId:previous,prompt,archivedAt});}draft.referencePrompts[role]='';}
    for(const value of [...Object.values(draft.references).filter(Boolean),...Object.values(draft.referenceHistory).flat()]){value.sourceCanonicalId??=value.canonicalId||previous;value.previousCanonicalId=previous;value.canonicalId=row.assetId;value.approved=false;}
    const at=draft.candidates.findIndex(value=>value.assetId===row.assetId),selected={...(at>=0?draft.candidates[at]:{}),...row};
    if(at>=0)draft.candidates[at]=selected;else draft.candidates.push(selected);
    draft.canonicalId=row.assetId;replaceCharacterReference(draft,'front',{...selected,sourceCanonicalId:row.assetId});delete draft.referenceBatch;
    if(context.appearance)draft.appearance={...draft.appearance,...context.appearance};
  }else replaceCharacterReference(draft,context.role,row);
}
/** Both browser buttons and Character MCP retain the same typed output owner. */
export function characterGenerationOutputContext(draft, job) {
  return { characterId: draft.id, purpose: job.kind, ...(job.kind === 'reference' ? { role: job.role, canonicalId: job.canonicalId } : {}) };
}
