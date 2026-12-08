import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { characterOutfits, CHARACTER_OUTFIT_TRIES } from '../src/character-studio-state.js';
import { normalizeCharacterGeneration } from '../src/character-studio-state.js';
import { randomUUID } from 'node:crypto';
import { APPEARANCE_GROUPS, CHARACTER_COVER_THEMES, CHARACTER_COVER_LIMIT, CHARACTER_RECIPE_IDS, CHARACTER_REFERENCE_ROLES, CHARACTER_BASE_REFERENCE_ROLES, createCharacterDraft, createCharacterVariant, characterIsDeleted, characterIsPurged, characterReferencePrompt, characterReferenceUsesSourceAppearance, characterVersionView, characterVersionNeedsRepresentative } from '../src/character-studio-state.js';
import { createCharacterStudioApi } from '../src/character-studio-api.js';
import { characterCandidateSettings,characterGenerationOutputContext, characterReferencePlan, characterReferenceSettings, assertCharacterReferenceRoom, replaceCharacterReference, applyCharacterEditedReceipt } from '../src/character-generation-requests.js';
import { parseCharacterMcp } from './character-mcp-contracts.mjs';
import { redactSensitiveText } from './sensitive-text.mjs';

const prefix='/api/mcp-characters',terminal=row=>['complete','failed','canceled'].includes(row.status),clone=value=>structuredClone(value);
const fail=(statusCode,code,message)=>Object.assign(new Error(message),{statusCode,code});
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const select=(row,fields)=>Object.fromEntries(fields.filter(key=>row?.[key]!==undefined).map(key=>[key,row[key]]));
const safeId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const receipt=row=>row?{...Object.fromEntries(['assetId','canonicalId','sourceAssetId','sourceCanonicalId','previousCanonicalId'].filter(key=>safeId(row[key])).map(key=>[key,row[key]])),...Object.fromEntries(['approved','width','height'].filter(key=>typeof row[key]===(key==='approved'?'boolean':'number')).map(key=>[key,row[key]])),...(['assets','character-edit'].includes(row.origin)?{origin:row.origin}:{})}:null;
const publicJob=row=>({...Object.fromEntries(['requestId','environmentId','canonicalId','sourceAssetId','assetId','promptId','nativeId'].filter(key=>safeId(row[key])).map(key=>[key,row[key]])),...Object.fromEntries(['kind','role','status','createdAt'].filter(key=>typeof row[key]==='string').map(key=>[key,row[key].slice(0,80)])),
  ...(typeof (row.settings?.replacementPrompt||row.replacementPrompt||row.settings?.prompt)==='string'?{preparedPrompt:redactSensitiveText(row.settings?.replacementPrompt||row.replacementPrompt||row.settings?.prompt),...(row.nativeId||row.promptId?{executedPrompt:redactSensitiveText(row.settings?.replacementPrompt||row.replacementPrompt||row.settings?.prompt)}:{})}:{}),
  ...(row.preSubmitCanceled===true?{preSubmitCanceled:true}:{}),...(['failed','uncertain','unknown'].includes(row.status)?{errorCode:typeof row.errorCode==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(row.errorCode)?row.errorCode:'CHARACTER_OWNER_REVIEW_REQUIRED',recovery:'Read the exact original owner request and current environment catalog before another generation. Missing owner history is not proof nothing ran.'}:{})});
// What the Character room needs before its person can be seen from every distance (the screen's "Make the pictures still missing").
const ROOM_ROLES=['front','portrait','back','fullbody'];
function publicCharacter(row,characters){
  if(characterIsPurged(row))return select(row,['id','lifecycleVersion','deletedAt','purgedAt']);
  row=characterVersionView(row,characters);
  return {...select(row,['id','parentId','lifecycleVersion','environmentId','appearance','candidateRecipeId','generation','updatedAt','deletedAt','saveKind','covers','coverId']),name:redactSensitiveText(row.name),
    candidatePrompt:redactSensitiveText(row.candidatePrompt),canonicalId:row.canonicalId,candidates:row.candidates.map(value=>({...receipt(value),...(value.versionSource?{purpose:'representative-source',sourceCharacterId:row.parentId}:{})})),representativeRequired:characterVersionNeedsRepresentative(row),
    appearanceSettingsMeaning:characterReferenceUsesSourceAppearance(row)?'original-design; current reference appearance comes from the representative image':'current-authoring',
    referencePrompts:Object.fromEntries(CHARACTER_REFERENCE_ROLES.map(role=>[role,redactSensitiveText(row.referencePrompts[role])])),referenceGeneration:clone(row.referenceGeneration),
    effectiveReferencePrompts:row.canonicalId?Object.fromEntries(CHARACTER_REFERENCE_ROLES.map(role=>[role,redactSensitiveText(characterReferencePrompt(row,role))])):{},
    ...(row.referencePromptHistory?{referencePromptHistory:Object.fromEntries(Object.entries(row.referencePromptHistory).filter(([role])=>CHARACTER_REFERENCE_ROLES.includes(role)).map(([role,rows])=>[role,rows.map(value=>({...value,prompt:redactSensitiveText(value.prompt)}))]))}:{}),
    references:Object.fromEntries(Object.entries(row.references).map(([role,value])=>[role,receipt(value)])),referenceHistory:Object.fromEntries(Object.entries(row.referenceHistory).map(([role,rows])=>[role,rows.map(receipt)])),
    roomRolesMissing:row.canonicalId?ROOM_ROLES.filter(role=>!row.references[role]?.approved):[],
    jobs:row.jobs.map(publicJob),...(row.versionEdit?{versionEdit:{role:row.versionEdit.role,prompt:redactSensitiveText(row.versionEdit.prompt)}}:{})};
}
const summary=row=>({...select(row,['id','parentId','canonicalId','updatedAt','deletedAt','lifecycleVersion']),name:redactSensitiveText(row.name),candidates:row.candidates.length,references:Object.values(row.references).filter(Boolean).length,approvedReferences:Object.values(row.references).filter(value=>value?.approved).length,pendingJobs:row.jobs.filter(row=>!terminal(row)).length});
function response(saved,id,extra={}){
  const row=saved.state.items.find(item=>item.id===id);
  return {revision:saved.revision,character:row?publicCharacter(row,saved.state.items):null,...extra,reviewPath:'#composer/character-studio',mediaTools:{inspect:'awiw_media_results_get',preview:'awiw_show_media'}};
}

/** The same collection, API adapter and pure generation builders used by the Character UI. */
export function createCharacterMcpService({characterStudio,sharedRequest,readAsset,faceScore=null}={}){
  if(!characterStudio?.get||!characterStudio?.save||!characterStudio?.lifecycle||typeof sharedRequest!=='function'||typeof readAsset!=='function')throw new TypeError('Use the existing Character collection, shared Composer connection and Gallery owners.');
  let tail=Promise.resolve();
  function apiFor(context){
    return createCharacterStudioApi({fetcher:async(url,options={})=>{
      const parsed=new URL(url,'http://awiw.invalid'),request={method:options.method||'GET',path:parsed.pathname,query:Object.fromEntries(parsed.searchParams),body:options.body?JSON.parse(options.body):{}};
      try{const data=await sharedRequest(request,{...context,signal:options.signal||context.signal});return{ok:true,status:200,json:async()=>data};}
      catch(error){if(!error.statusCode&&!error.status)throw error;return{ok:false,status:error.statusCode||error.status,statusText:'The existing Composer owner refused this Character request.',json:async()=>({error:{code:error.code||'CHARACTER_OWNER_REFUSED',message:'The existing Composer owner refused the request. Read its current catalog or retained job before continuing.'}})};}
    }});
  }
  const rowOf=(saved,id,{live=true}={})=>{const row=saved.state.items.find(item=>item.id===id);if(!row)throw fail(404,'CHARACTER_NOT_FOUND','Choose an existing saved character.');if(characterIsPurged(row)||live&&characterIsDeleted(row))throw fail(409,'CHARACTER_NOT_LIVE','Restore this character before changing or generating it.');return row;};
  const idle=row=>{if(row.jobs.some(job=>!terminal(job)))throw fail(409,'CHARACTER_BUSY','Finish or recover the retained Character request before changing this character.');};
  const checkSignal=context=>{if(context.signal?.aborted)throw Object.assign(fail(409,'CHARACTER_REQUEST_STOPPED','This request stopped before generation admission.'),{preSubmitCanceled:true});};
  async function mutate(id,change){
    for(let attempt=0;;attempt++){
      const saved=await characterStudio.get(),state=clone(saved.state),row=rowOf({state},id);await change(row,state);row.updatedAt=new Date().toISOString();row.saveKind='auto';delete row.savedAt;
      try{return await characterStudio.save({revision:saved.revision,state});}catch(error){if(error.code!=='CHARACTER_CONFLICT'||attempt>=3)throw error;}
    }
  }
  async function image(assetId){
    let asset;try{asset=await readAsset(assetId);}catch{throw fail(409,'CHARACTER_IMAGE_UNAVAILABLE','Use an available registered still image.');}
    if(asset?.mediaType!=='image'||asset.availability&&asset.availability!=='available')throw fail(409,'CHARACTER_IMAGE_UNAVAILABLE','Use an available registered still image.');
    return {assetId,sourceId:asset.sourceId||'',width:asset.width||0,height:asset.height||0,origin:'assets'};
  }
  async function pinned(input,change){
    const saved=await characterStudio.get();
    if(saved.revision!==input.revision)throw fail(409,'CHARACTER_CONFLICT','Read the current Character revision before changing its generation baseline or settings.');
    const state=clone(saved.state),row=rowOf({state},input.characterId);idle(row);
    if(row.canonicalId!==input.canonicalId||row.lifecycleVersion!==input.expectedLifecycleVersion)throw fail(409,'CHARACTER_EDIT_TARGET_CHANGED','The representative or lifecycle changed. Read the current character before applying this choice.');
    await change(row);row.updatedAt=new Date().toISOString();row.saveKind='auto';delete row.savedAt;
    return characterStudio.save({revision:saved.revision,state});
  }
  async function setBaseline(input){
    const initial=await characterStudio.get(),current=rowOf(initial,input.characterId),intent=fingerprint(input),existing=current.candidates.find(row=>row.assetId===current.canonicalId);
    if(current.canonicalId===input.assetId&&existing?.baselineRequestId===input.requestId){
      if(existing.baselineIntent!==intent)throw fail(409,'CHARACTER_REQUEST_CONFLICT','This baseline request ID belongs to a different choice.');
      return response(initial,input.characterId,{reused:true});
    }
    const asset=await image(input.assetId);
    const saved=await pinned(input,row=>{
      if(!row.parentId||row.parentId!==input.variantOf||input.sourceAssetId!==row.canonicalId)throw fail(409,'CHARACTER_VARIANT_REQUIRED','Choose a saved image as the representative of a separate character version; keep the original character unchanged.');
      if(row.canonicalId===asset.assetId)return;
      // Adopting a saved image is not generation provenance. Keep any exact
      // Character receipt already associated with this asset; a newly selected
      // user asset remains an existing asset even if another MCP job made it.
      const retained=[...row.candidates,...Object.values(row.references).filter(Boolean),...Object.values(row.referenceHistory).flat()].find(value=>value.assetId===asset.assetId);
      applyCharacterEditedReceipt(row,{...input,role:'canonical',token:input.requestId},{...(retained?clone(retained):{}),...asset,origin:retained?.origin||'assets',characterEditToken:input.requestId,baselineRequestId:input.requestId,baselineIntent:intent,approved:false});
    });
    return response(saved,input.characterId,{identityReview:'unverified; selecting a representative is not a same-person verification'});
  }
  async function create(input){
    const id='character_'+input.requestId,asset=input.assetId?await image(input.assetId):null;
    for(let attempt=0;;attempt++){
      const saved=await characterStudio.get(),existing=saved.state.items.find(row=>row.id===id);
      if(existing){rowOf(saved,id);return response(saved,id,{created:false,reused:true});}
      const source=input.sourceCharacterId?rowOf(saved,input.sourceCharacterId):null;
      if(source)idle(source);
      const options={id,...(input.name!==undefined?{name:input.name}:{}),...(input.environmentId?{environmentId:input.environmentId}:{}),...(input.recipeId?{candidateRecipeId:input.recipeId}:{}),...(input.prompt!==undefined?{candidatePrompt:input.prompt}:{})};
      if(input.appearance)options.appearance={...(source?.appearance||{}),...input.appearance};
      if(input.generation)options.generation={...(source?.generation||{}),...input.generation};
      const draft=source?createCharacterVariant(source,options):createCharacterDraft({...options,...(asset?{candidates:[asset]}:{})});
      const state=clone(saved.state);state.items.push(draft);
      try{return response(await characterStudio.save({revision:saved.revision,state}),id,{created:true});}catch(error){if(error.code!=='CHARACTER_CONFLICT'||attempt>=3)throw error;}
    }
  }
  async function catalog(input,context){
    const result={supported:{list:true,read:true,create:true,update:true,variant:true,candidateGeneration:true,identitySelection:true,representativeSelection:true,referenceSettings:true,referenceGeneration:true,referenceApproval:true,editedAssetAttachment:true,jobRecovery:true,automaticResultSave:true,trash:true,restore:true,purge:'explicit-owner-confirmation',pack:'use-the-Character-UI'},
      appearance:APPEARANCE_GROUPS.map(group=>({group:group.key,fields:group.fields.map(field=>({field:field.key,choices:field.options.map(option=>({value:option.value,description:option.prompt}))}))})),recipeIds:CHARACTER_RECIPE_IDS,referenceRoles:CHARACTER_REFERENCE_ROLES,
      representativeSelection:{tool:'awiw_character_baseline_set',versionRequired:true,guardFields:['revision','canonicalId','sourceAssetId','expectedLifecycleVersion','variantOf'],retains:'original character, image files, prior references and archived per-view prompts',review:'A chosen representative is visually unverified; inspect it before generating the shared reference views.'},
      guidance:'Choose an environment with awiw_environments_list, then check this catalog for that environment. Character generations use the same Image/FLUX.3 reference owners, prompts, body anchors, dimensions and LoRAs as the UI. Inspect actual saved pixels before identity selection or reference approval. Missing visual evidence remains unreviewed. Retain every original requestId after an uncertain reply; job_get reconciles and saves completed output without generating again. Lifecycle changes follow the ordinary App owner-request policy; a Director resource callback cannot approve its own deletion. Use the Character UI for large portable packs; do not send image base64 through chat.',
      appearanceVariants:{
        purpose:'Keep an existing face while changing hair, build or clothing; use the existing image editor, not fresh face generation. For an unchanged face prefer masked editing outside that face. Whole-image redraw, including MOSS, does not protect original face pixels. This is guidance, not another execution tool or proof of identity preservation.',
        steps:[
          'Read awiw_character_get and inspect its actual canonical/reference images with awiw_media_results_get. Retain the original characterId, canonicalId and current lifecycleVersion.',
          'Create a separate version with awiw_character_create(sourceCharacterId). It retains one clearly marked representative source and settings only; prior reference images, approvals, candidates and generation history are not copied. Set the requested new appearance there. Do not call awiw_character_candidate_generate or identity_set to replace a locked identity.',
          'Read awiw_image_edit_native_catalog and awiw_image_edit_resources in the chosen environment. For an unchanged face, prefer awiw_image_edit_generate with the exact original assetId and a selection:{x,y,width,height} pixel rectangle covering only the intended change and excluding the face. Put a ready masked engine from that tool schema, operation, replacementPrompt, maskExpansion:0 and feather:0 inside settings; MOSS whole-image is not supported by this rectangle tool. This existing crop/mask/compositor path retains the original dimensions and unchanged pixels outside the selection. Choose coordinates from the actual source, not from a filename or guessed dimensions; separate hair/body edits when one rectangle cannot protect the face.',
          'Recover that rectangle edit with awiw_image_edit_job_get using its original environmentId/requestId and save with awiw_image_edit_save. For other edits the existing native route remains available: awiw_image_edit_source_prepare, awiw_image_edit_native_generate, awiw_image_edit_native_request_get, awiw_image_edit_native_job_get and awiw_image_edit_native_save, using their exact schemas. A distinct candidate needs a distinct stable requestId; an uncertain reply needs recovery, not a new ID. Inspect source and saved result pixels with awiw_media_results_get and show alternatives before selection. Do not claim face preservation from the prompt, model readiness or successful execution.',
          'Before generating reference views, set the selected saved candidate as this separate version’s representative with awiw_character_baseline_set using the current revision, canonicalId/sourceAssetId, expectedLifecycleVersion and variantOf. Existing exact editor returns can use edited_asset_attach(role:canonical). Reference-slot replacement alone does not update the representative. Read back canonicalId and effectiveReferencePrompts before continuing.',
          'For fresh seven-view references use awiw_character_reference_generate, the same operation as Create view/Try again in Character UI, for every required referenceRoles entry. It uses the chosen representative and saved per-view prompt. Edited representatives supply their actual visible appearance rather than inherited original-design clothing. Read/save the same referencePrompts with reference_settings when changes are intended. Use generic image edits only for explicit partial repairs and attach the saved correction; do not construct an alternate seven-view workflow. Never reuse old approved views as newly generated results.',
          'To do what the "Make the pictures still missing" button on the screen does: read character.roomRolesMissing from awiw_character_get and, for each role in that order, one at a time, run awiw_character_reference_generate, read awiw_character_job_get until it is saved, look at the picture, and approve it with awiw_character_reference_approve only if it is the same person; try a role again up to three times before leaving it for the person to decide. Stop when roomRolesMissing is empty.',
          'Read awiw_character_job_get with each original reference requestId to recover and save its output. Inspect the actual selected candidate and each new view before awiw_character_reference_approve; generation completion alone is not approval.',
        ],
        referenceRoles:[...CHARACTER_BASE_REFERENCE_ROLES],roomRoles:[...ROOM_ROLES],
      }};
    if(input.environmentId){const api=apiFor(context),values=await Promise.allSettled([api.catalog(input.environmentId),api.editCatalog(input.environmentId)]);result.environmentId=input.environmentId;result.recipes=values[0].status==='fulfilled'?(values[0].value.recipes||[]).filter(row=>CHARACTER_RECIPE_IDS.includes(row.id)).map(row=>select(row,['id','name','available','dimensions'])):[];result.references=values[1].status==='fulfilled'?select(values[1].value.editing?.flux3ReferenceEdit||{},['available','outputSize','loraSupport','defaultSteps']):{available:false};}
    return result;
  }
  async function generate(input,kind,context){
    const api=apiFor(context),initial=await characterStudio.get(),draft=clone(rowOf(initial,input.characterId)),previous=draft.jobs.find(row=>row.requestId===input.requestId),intent=fingerprint({...input,kind});
    const sourceFields=kind==='candidate'?['appearance','candidateRecipeId','candidatePrompt','generation']:['appearance','canonicalId','candidates','references','referenceGeneration','referencePrompts'],preparedFrom=fingerprint(select(draft,sourceFields));
    if(previous){if(previous.characterMcpFingerprint&&previous.characterMcpFingerprint!==intent)throw fail(409,'CHARACTER_REQUEST_CONFLICT','This retained request ID belongs to different Character inputs.');if(!previous.preSubmitCanceled||previous.nativeId||previous.promptId||previous.assetId||previous.characterMcpFingerprint!==intent)return response(initial,draft.id,{job:publicJob(previous),reused:true,nextTool:'awiw_character_job_get'});}
    if(!previous)idle(draft);
    if(initial.state.items.some(row=>row.id!==draft.id&&row.jobs.some(job=>job.requestId===input.requestId)))throw fail(409,'CHARACTER_REQUEST_CONFLICT','This request ID belongs to another character.');
    let job,capability;
    if(kind==='candidate'){
      if(draft.canonicalId)throw fail(409,'CHARACTER_IDENTITY_LOCKED','Create a character variant or edit the retained identity instead of generating a different face into this character.');
      const catalog=await api.catalog(input.environmentId),recipe=catalog.recipes?.find(row=>row.id===draft.candidateRecipeId);
      job=previous||{requestId:input.requestId,environmentId:input.environmentId,kind,owner:'advanced',status:'pending',settings:characterCandidateSettings(draft,recipe),appearance:{...draft.appearance},recipeName:recipe?.name||'',createdAt:new Date().toISOString()};
    }else{
      capability=(await api.editCatalog(input.environmentId)).editing?.flux3ReferenceEdit;
      if(input.prompt!==undefined)draft.referencePrompts[input.role]=input.prompt;
      if(input.generation)draft.referenceGeneration[input.role]={...draft.referenceGeneration[input.role],...input.generation};
      assertCharacterReferenceRoom(draft,input.role);
      const added=typeof characterStudio.referenceDefaults==='function'?await characterStudio.referenceDefaults().catch(()=>({})):{};
      const plan=characterReferencePlan(characterVersionView(draft,initial.state.items),input.role,{canonical:draft.candidates.find(row=>row.assetId===draft.canonicalId),capability,added});
      job=previous||{requestId:input.requestId,environmentId:input.environmentId,kind,role:input.role,canonicalId:draft.canonicalId,sourceAssetId:plan.sourceAssetId,...(plan.referenceAssetId?{referenceAssetId:plan.referenceAssetId}:{}),width:plan.generationSettings.width,height:plan.generationSettings.height,generationSettings:plan.generationSettings,replacementPrompt:plan.replacementPrompt,status:'pending',createdAt:new Date().toISOString()};
    }
    job=clone(job);job.status='pending';job.characterMcpFingerprint=intent;delete job.preSubmitCanceled;delete job.error;delete job.errorCode;
    checkSignal(context);
    await mutate(draft.id,row=>{if(row.lifecycleVersion!==draft.lifecycleVersion||row.canonicalId!==draft.canonicalId||fingerprint(select(row,sourceFields))!==preparedFrom)throw fail(409,'CHARACTER_CHANGED','The Character identity or generation inputs changed during preparation.');const at=row.jobs.findIndex(value=>value.requestId===job.requestId);if(previous&&(at<0||fingerprint(row.jobs[at])!==fingerprint(previous))||!previous&&at>=0)throw fail(409,'CHARACTER_REQUEST_CHANGED','Another window advanced this retained request. Read its current result instead of submitting it again.');if(!previous)idle(row);if(kind==='reference'){if(input.prompt!==undefined)row.referencePrompts[input.role]=input.prompt;if(input.generation)row.referenceGeneration[input.role]={...row.referenceGeneration[input.role],...input.generation};}if(at<0)row.jobs.push(clone(job));else row.jobs[at]=clone(job);});
    let dispatched=false;
    try{
      checkSignal(context);let result;
      if(kind==='candidate'){dispatched=true;result=await api.generateCandidate(job.environmentId,{requestId:job.requestId,settings:job.settings,characterContext:characterGenerationOutputContext(draft,job),name:'Character Studio · '+(draft.name||'Untitled')},{owner:'advanced'});}
      else{
        const source=await api.prepareReferenceSource(job.environmentId,{assetId:job.sourceAssetId});checkSignal(context);
        const reference=job.referenceAssetId?await api.prepareReferenceSource(job.environmentId,{assetId:job.referenceAssetId}):null;checkSignal(context);
        const settings=characterReferenceSettings(job,{source,reference,maskDataUrl:'',capability});
        const mask=await sharp({create:{width:source.width,height:source.height,channels:3,background:'#fff'}}).png().toBuffer();settings.maskDataUrl='data:image/png;base64,'+mask.toString('base64');
        job.sourceWidth=source.width;job.sourceHeight=source.height;job.settings={...settings};delete job.settings.maskDataUrl;
        await mutate(draft.id,row=>{const retained=row.jobs.find(value=>value.requestId===job.requestId);if(!retained)throw fail(409,'CHARACTER_REQUEST_MISSING','The retained reference request changed.');Object.assign(retained,clone(job));});
        checkSignal(context);dispatched=true;result=await api.generateReference(job.environmentId,{requestId:job.requestId,settings,characterContext:characterGenerationOutputContext(draft,job),name:'Character Studio · '+(draft.name||'Untitled')+' · '+job.role});
      }
      job.promptId=result.promptId||'';job.nativeId=result.nativeId||'';job.status=result.status==='failed'?'failed':'running';if(job.status==='failed')job.errorCode='CHARACTER_OWNER_FAILED';
    }catch(error){job.status=!dispatched&&error.preSubmitCanceled?'canceled':error.uncertain||dispatched&&!error.status?'uncertain':'failed';if(!dispatched&&error.preSubmitCanceled)job.preSubmitCanceled=true;job.errorCode=typeof error.code==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(error.code)?error.code:'CHARACTER_OWNER_UNCERTAIN';job.error='The existing generation owner did not confirm completion. Read the same retained request before continuing.';}
    const saved=await mutate(draft.id,row=>{const retained=row.jobs.find(value=>value.requestId===job.requestId);if(!retained)throw fail(409,'CHARACTER_REQUEST_MISSING','The retained Character request changed.');if(!terminal(retained))Object.assign(retained,clone(job));});
    return response(saved,draft.id,{job:publicJob(saved.state.items.find(row=>row.id===draft.id).jobs.find(row=>row.requestId===job.requestId)),nextTool:'awiw_character_job_get'});
  }
  async function reconcile(input,context){
    const initial=await characterStudio.get(),draft=rowOf(initial,input.characterId),job=clone(draft.jobs.find(row=>row.requestId===input.requestId));if(!job)throw fail(404,'CHARACTER_REQUEST_NOT_FOUND','Read a request retained by this exact saved character.');
    if(terminal(job))return response(initial,draft.id,{job:publicJob(job),reused:true});
    const api=apiFor(context),result=job.kind==='candidate'?await api.getCandidateJob(job.environmentId,job.requestId,{owner:job.owner||'legacy'}):await api.getReferenceJob(job.environmentId,job.requestId);
    job.promptId=result.promptId||job.promptId||'';job.nativeId=result.nativeId||job.nativeId||'';
    let asset;
    if(['failed','canceled'].includes(result.status))job.status=result.status;
    else if(result.status==='complete'){
      const fileIndex=input.fileIndex??result.outputs?.[0]?.index;
      if(job.kind==='candidate'&&!Number.isInteger(fileIndex)&&!result.asset?.assetId)throw fail(409,'CHARACTER_OUTPUT_PENDING','The exact completed image output is not materialized yet. Read this same request again.');
      const saved=result.asset?.assetId?result:job.kind==='candidate'?await api.saveCandidate(job.environmentId,{requestId:job.requestId,fileIndex},{owner:job.owner||'legacy'}):await api.saveReference(job.environmentId,{requestId:job.requestId,name:'Character Studio · '+(draft.name||'Untitled')+' · '+job.role});
      asset=saved.asset||saved;if(!asset.assetId)throw fail(409,'CHARACTER_OUTPUT_PENDING','The existing image owner has not returned its saved asset receipt.');
      job.assetId=asset.assetId;job.status='complete';delete job.error;delete job.errorCode;
    }else job.status='running';
    const saved=await mutate(draft.id,row=>{
      const retained=row.jobs.find(value=>value.requestId===job.requestId);if(!retained)throw fail(409,'CHARACTER_REQUEST_MISSING','The retained Character request changed.');
      if(terminal(retained)){if(retained.assetId&&job.assetId&&retained.assetId!==job.assetId)throw fail(409,'CHARACTER_OUTPUT_CONFLICT','This retained request already has a different saved image.');return;}
      if(asset){const receipt={assetId:asset.assetId,sourceId:asset.sourceId||'',environmentId:job.environmentId,requestId:job.requestId,promptId:job.promptId,nativeId:job.nativeId||'',settings:job.settings,recipeName:job.recipeName||'FLUX.3',width:result.result?.width||job.settings?.width||job.width||0,height:result.result?.height||job.settings?.height||job.height||0,approved:false,...(job.appearance?{appearance:{...job.appearance}}:{})};
        if(job.kind==='candidate'){if(!row.candidates.some(value=>value.assetId===receipt.assetId))row.candidates.push(receipt);}
        else{if(row.canonicalId!==job.canonicalId)throw fail(409,'CHARACTER_IDENTITY_CHANGED','The Character identity changed; the saved output remains available in Assets.');replaceCharacterReference(row,job.role,{...receipt,sourceAssetId:job.sourceAssetId||job.canonicalId});}
      }
      Object.assign(retained,clone(job));
    });
    return response(saved,draft.id,{job:publicJob(saved.state.items.find(row=>row.id===draft.id).jobs.find(row=>row.requestId===job.requestId)),savedAssetId:asset?.assetId});
  }
  // ---------- scene outfits ----------
  // The same person dressed for a scene: made from their approved full-body view (else the front view, else the face) with
  // FLUX.3 reference edit, which keeps the face, hair and build and changes the clothes. Nothing in the base views changes.
  const outfitPrompt=(row,face)=>'The same man as in the first picture'+(face?', with his face exactly as in the second picture (a close-up of the same man): the same eyes, nose, mouth, jaw and face shape':'')+'. Keep his face, hair, skin tone, body build and proportions exactly as they are. Change only what he wears: '+row.wear.replace(/[.\s]+$/,'')+'. '+
    'Full body from head to feet, standing straight and facing the camera, arms relaxed at his sides, a calm neutral expression. Plain light gray studio background, soft even light. Anything worn stays securely in place and covers what it covers; no nudity. Nothing else changes.';
  const outfitOf=(row,outfitId)=>{const found=(row.outfits||[]).find(value=>value.id===outfitId);if(!found)throw fail(404,'CHARACTER_OUTFIT_NOT_FOUND','Choose one of this character\u2019s outfits.');return found;};
  const publicOutfit=value=>value?{id:value.id,name:value.name,wear:value.wear,...(value.assetId?{assetId:value.assetId,width:value.width,height:value.height,...(Number.isFinite((value.tries||[]).find(row=>row.assetId===value.assetId)?.score)?{faceScore:(value.tries||[]).find(row=>row.assetId===value.assetId).score}:{})}:{}),approved:value.approved===true,tries:(value.tries||[]).map(row=>({assetId:row.assetId,...(Number.isFinite(row.score)?{faceScore:row.score}:{})})),...(value.pending?{pending:{status:value.pending.status,...(value.pending.error?{error:value.pending.error}:{})}}:{})}:null;
  // Up to three takes are drawn and the one whose face is closest to the character's is kept as the outfit's picture (the same
  // way as Character Studio's automatic views). A take is close enough to stop at 0.8: a 0.745 towel outfit was seen as clearly
  // less like Leo, so the bar is above the full-body views' 0.6.
  const OUTFIT_TAKES=3,OUTFIT_ENOUGH=.8;
  async function outfitTake(api,draft,outfit,{environmentId,requestId}){
    const ok=key=>draft.references?.[key]?.approved?draft.references[key]:null;
    const anchor=ok('fullbody')||ok('front')||draft.candidates.find(row=>row.assetId===draft.canonicalId);
    // The face close-up goes in as a second picture: a full-body source alone let the face drift.
    const faceRow=ok('portrait')||draft.candidates.find(row=>row.assetId===draft.canonicalId);
    const capability=(await api.editCatalog(environmentId)).editing?.flux3ReferenceEdit;
    if(!capability?.available||capability.outputSize?.available!==true)throw fail(409,'CHARACTER_REFERENCE_UNAVAILABLE','FLUX.3 reference creation is unavailable in this environment.');
    const generationSettings=normalizeCharacterGeneration(draft.referenceGeneration?.fullbody,{dimensions:capability.outputSize});
    const source=await api.prepareReferenceSource(environmentId,{assetId:anchor.assetId});
    const face=faceRow?.assetId&&faceRow.assetId!==anchor.assetId?await api.prepareReferenceSource(environmentId,{assetId:faceRow.assetId}):null;
    const mask=await sharp({create:{width:source.width,height:source.height,channels:3,background:'#fff'}}).png().toBuffer();
    const settings=characterReferenceSettings({generationSettings,replacementPrompt:outfitPrompt(outfit,Boolean(face)),...(face?{referenceAssetId:faceRow.assetId}:{})},{source,reference:face,maskDataUrl:'data:image/png;base64,'+mask.toString('base64'),capability});
    return api.generateReference(environmentId,{requestId,settings,name:'Character Studio · '+(draft.name||'Untitled')+' · 의상 · '+outfit.name});
  }
  async function outfitMake(input,context){
    const api=apiFor(context),initial=await characterStudio.get(),draft=clone(rowOf(initial,input.characterId));
    if(!draft.canonicalId)throw fail(409,'CHARACTER_IDENTITY_REQUIRED','Choose this character\u2019s face first.');
    const ok=key=>draft.references?.[key]?.approved?draft.references[key]:null;
    const anchor=ok('fullbody')||ok('front')||draft.candidates.find(row=>row.assetId===draft.canonicalId);
    if(!anchor?.assetId)throw fail(409,'CHARACTER_IDENTITY_REQUIRED','Choose this character\u2019s face first.');
    const outfitId=input.outfitId||'outfit_'+randomUUID().replace(/-/g,'').slice(0,16),now=new Date().toISOString();
    const existing=(draft.outfits||[]).find(row=>row.id===outfitId);
    if(input.outfitId&&!existing)throw fail(404,'CHARACTER_OUTFIT_NOT_FOUND','Choose one of this character\u2019s outfits.');
    if(existing?.pending&&!['complete','failed','canceled'].includes(existing.pending.status))throw fail(409,'CHARACTER_BUSY','This outfit is still being made.');
    if(!existing&&(draft.outfits||[]).length>=12)throw fail(409,'CHARACTER_OUTFIT_LIMIT','Keep at most 12 outfits; remove one first.');
    const outfit={...(existing||{id:outfitId,createdAt:now,tries:[]}),name:input.name.trim(),wear:input.wear.trim(),pending:{requestId:input.requestId,environmentId:input.environmentId,status:'running',attempt:1,since:(existing?.tries||[]).length,createdAt:now}};
    await mutate(draft.id,row=>{row.outfits=characterOutfits([...(row.outfits||[]).filter(value=>value.id!==outfitId),outfit]);});
    try{
      const result=await outfitTake(api,draft,outfit,{environmentId:input.environmentId,requestId:input.requestId});
      outfit.pending={...outfit.pending,...(result.nativeId?{nativeId:result.nativeId}:{}),...(result.promptId?{promptId:result.promptId}:{}),status:result.status==='failed'?'failed':'running'};
    }catch(error){outfit.pending={...outfit.pending,status:'failed',error:String(error?.message||error).slice(0,300)};}
    const saved=await mutate(draft.id,row=>{row.outfits=characterOutfits([...(row.outfits||[]).filter(value=>value.id!==outfitId),outfit]);});
    return response(saved,draft.id,{outfit:publicOutfit(characterOutfits(saved.state.items.find(row=>row.id===draft.id).outfits).find(row=>row.id===outfitId)),next:'Read the outfit again (about 15 seconds) until it has a picture, look at it, then keep it with approved true.'});
  }
  async function outfitRead(input,context){
    const initial=await characterStudio.get(),draft=rowOf(initial,input.characterId,{live:false}),outfit=clone(outfitOf(draft,input.outfitId));
    const pending=outfit.pending;
    if(!pending||['complete','failed','canceled'].includes(pending.status))return response(initial,draft.id,{outfit:publicOutfit(outfit)});
    const api=apiFor(context),result=await api.getReferenceJob(pending.environmentId,pending.requestId);
    if(['failed','canceled'].includes(result.status))outfit.pending={...pending,status:result.status};
    else if(result.status==='complete'){
      const saved=result.asset?.assetId?result:await api.saveReference(pending.environmentId,{requestId:pending.requestId,name:'Character Studio · '+(draft.name||'Untitled')+' · 의상 · '+outfit.name});
      const asset=saved.asset||saved;if(!asset.assetId)return response(initial,draft.id,{outfit:publicOutfit(outfit)});
      const score=typeof faceScore==='function'?Number((await faceScore(draft.id,[asset.assetId]).catch(()=>[]))?.[0]?.score):NaN;
      const picture={assetId:asset.assetId,width:result.result?.width||asset.width||0,height:result.result?.height||asset.height||0,...(Number.isFinite(score)?{score}:{})};
      outfit.tries=[...(outfit.tries||[]).filter(row=>row.assetId!==picture.assetId),picture].slice(-CHARACTER_OUTFIT_TRIES);
      const round=outfit.tries.slice(pending.since??0),attempt=pending.attempt||1;
      if(pending.auto!==false&&Number.isFinite(score)&&score<OUTFIT_ENOUGH&&attempt<OUTFIT_TAKES){
        // Not close enough yet: the next take of the same round.
        const requestId=randomUUID();
        try{const next=await outfitTake(apiFor(context),draft,outfit,{environmentId:pending.environmentId,requestId});outfit.pending={...pending,requestId,attempt:attempt+1,...(next.nativeId?{nativeId:next.nativeId}:{}),...(next.promptId?{promptId:next.promptId}:{}),status:'running'};}
        catch(error){outfit.pending={...pending,status:'complete',error:String(error?.message||error).slice(0,300)};}
      }else outfit.pending={...pending,status:'complete'};
      // The outfit's picture is the closest take of this round (the last one when there are no scores); not kept yet.
      const best=[...round].sort((a,b)=>(b.score??-1)-(a.score??-1))[0]||picture;
      Object.assign(outfit,{assetId:best.assetId,width:best.width,height:best.height});delete outfit.approved;
    }else return response(initial,draft.id,{outfit:publicOutfit(outfit)});
    const saved=await mutate(draft.id,row=>{row.outfits=characterOutfits((row.outfits||[]).map(value=>value.id===outfit.id?outfit:value));});
    return response(saved,draft.id,{outfit:publicOutfit(characterOutfits(saved.state.items.find(row=>row.id===draft.id).outfits).find(row=>row.id===outfit.id))});
  }
  async function outfitSet(input){
    let gone=false;
    const saved=await mutate(input.characterId,row=>{const outfit=outfitOf(row,input.outfitId);
      if(input.remove){row.outfits=(row.outfits||[]).filter(value=>value.id!==input.outfitId);gone=true;return;}
      if(input.name!==undefined&&input.name.trim())outfit.name=input.name.trim();
      if(input.wear!==undefined&&input.wear.trim())outfit.wear=input.wear.trim();
      if(input.use){const take=(outfit.tries||[]).find(value=>value.assetId===input.use);if(!take)throw fail(409,'CHARACTER_OUTFIT_TAKE','Choose one of this outfit\u2019s takes.');Object.assign(outfit,take);delete outfit.approved;}
      if(input.approved!==undefined){if(input.approved&&!outfit.assetId)throw fail(409,'CHARACTER_OUTFIT_EMPTY','Make the outfit\u2019s picture first.');if(input.approved)outfit.approved=true;else delete outfit.approved;}
      row.outfits=characterOutfits(row.outfits);});
    return response(saved,input.characterId,{outfit:gone?null:publicOutfit(characterOutfits(saved.state.items.find(row=>row.id===input.characterId).outfits).find(row=>row.id===input.outfitId))});
  }
  async function changeAsset(input){const asset=await image(input.assetId);return response(await mutate(input.characterId,row=>{idle(row);if(input.role==='candidate'){if(row.canonicalId)throw fail(409,'CHARACTER_IDENTITY_LOCKED','Create a variant before choosing a different face.');if(!row.candidates.some(value=>value.assetId===asset.assetId))row.candidates.push(asset);}else{if(row.canonicalId!==input.canonicalId)throw fail(409,'CHARACTER_IDENTITY_CHANGED','Pin the current Character identity before replacing its reference.');replaceCharacterReference(row,input.role,asset);}}),input.characterId);}
  async function edited(input){const asset=await image(input.assetId),context={...input,token:input.requestId};return response(await mutate(input.characterId,row=>{if(row.lifecycleVersion!==context.expectedLifecycleVersion)throw fail(409,'CHARACTER_EDIT_TARGET_CHANGED','The Character lifecycle changed while this image was being edited.');const current=input.role==='canonical'?row.candidates.find(value=>value.assetId===row.canonicalId):row.references[input.role];if(current?.assetId===asset.assetId&&current.characterEditToken===context.token)return;idle(row);applyCharacterEditedReceipt(row,context,{...asset,origin:'character-edit',characterEditToken:context.token,sourceAssetId:context.sourceAssetId,approved:false});}),input.characterId);}
  async function execute(name,input,context){
    if(name==='catalog')return catalog(input,context);
    if(name==='list'){const saved=await characterStudio.get(),rows=saved.state.items.filter(row=>!characterIsPurged(row)&&(input.view==='trash'?characterIsDeleted(row):!characterIsDeleted(row))).filter(row=>!input.query||row.name.toLocaleLowerCase().includes(input.query.toLocaleLowerCase()));return{revision:saved.revision,total:rows.length,offset:input.offset,items:rows.slice(input.offset,input.offset+input.limit).map(row=>summary(characterVersionView(row,saved.state.items)))};}
    if(name==='get'){const saved=await characterStudio.get();rowOf(saved,input.characterId,{live:false});return response(saved,input.characterId);}
    if(name==='create')return create(input);
    if(name==='baseline')return setBaseline(input);
    if(name==='referenceSettings')return response(await pinned(input,row=>{if(input.prompt!==undefined)row.referencePrompts[input.role]=input.prompt;if(input.generation)row.referenceGeneration[input.role]={...row.referenceGeneration[input.role],...input.generation};}),input.characterId);
    if(name==='update')return response(await mutate(input.characterId,row=>{idle(row);if(row.canonicalId&&['appearance','recipeId','prompt','generation'].some(key=>input[key]!==undefined))throw fail(409,'CHARACTER_IDENTITY_LOCKED','Create an identity-preserving variant before changing selected identity settings.');if(input.versionEdit&&(!row.parentId||!row.canonicalId))throw fail(409,'CHARACTER_VARIANT_REQUIRED','Create an identity-preserving variant before saving its correction request.');if(input.name!==undefined)row.name=input.name;if(input.environmentId!==undefined)row.environmentId=input.environmentId;if(input.appearance)row.appearance={...row.appearance,...input.appearance};if(input.recipeId)row.candidateRecipeId=input.recipeId;if(input.prompt!==undefined)row.candidatePrompt=input.prompt;if(input.generation)row.generation={...row.generation,...input.generation};if(input.versionEdit)row.versionEdit=clone(input.versionEdit);}),input.characterId);
    if(name==='candidate'||name==='reference')return generate(input,name,context);
    if(name==='job'||name==='save')return reconcile(input,context);
    if(name==='asset')return changeAsset(input);
    if(name==='edited')return edited(input);
    if(name==='identity')return response(await mutate(input.characterId,row=>{idle(row);if(row.canonicalId){if(row.canonicalId!==input.assetId)throw fail(409,'CHARACTER_IDENTITY_LOCKED','Create a variant before changing the selected identity.');return;}const candidate=row.candidates.find(value=>value.assetId===input.assetId);if(!candidate)throw fail(409,'CHARACTER_CANDIDATE_REQUIRED','Select one of this character’s saved candidates.');if(candidate.appearance)row.appearance={...candidate.appearance};row.canonicalId=candidate.assetId;row.references.front={...candidate,approved:true};}),input.characterId);
    if(name==='approve')return response(await mutate(input.characterId,(row,state)=>{idle(row);const reference=characterVersionView(row,state.items).references[input.role];if(reference?.assetId!==input.assetId)throw fail(409,'CHARACTER_REFERENCE_CHANGED','Inspect and approve this version’s current exact saved reference. Inherited source images are not this version’s output.');row.references[input.role].approved=input.approved;}),input.characterId);
    // A display picture: one made to show who the character is ({add:{assetId,theme}}), or the one shown ({use:assetId}, '' for the default).
    if(name==='cover'){const added=input.add&&typeof input.add==='object'?{...(await image(input.add.assetId)),theme:input.add.theme}:null;
      return response(await mutate(input.characterId,row=>{const covers=Array.isArray(row.covers)?row.covers:[];
        if(added){if(!CHARACTER_COVER_THEMES.includes(added.theme))throw fail(400,'CHARACTER_COVER_THEME','Choose normal, fun or sensual.');if(!covers.some(value=>value.assetId===added.assetId))row.covers=[...covers,{assetId:added.assetId,theme:added.theme,width:added.width,height:added.height,createdAt:new Date().toISOString()}].slice(-CHARACTER_COVER_LIMIT);}
        if(input.use!==undefined){if(input.use==='')delete row.coverId;else if((row.covers||[]).some(value=>value.assetId===input.use))row.coverId=input.use;else throw fail(409,'CHARACTER_COVER_UNKNOWN','Choose one of this character\u2019s display pictures.');}}),input.characterId);}
    if(name==='outfit')return outfitMake(input,context);
    if(name==='outfitGet')return outfitRead(input,context);
    if(name==='outfitSet')return outfitSet(input);
    if(name==='lifecycle'){const saved=await characterStudio.lifecycle({revision:input.revision,id:input.characterId,action:input.action});return response(saved,input.characterId);}
    throw fail(404,'CHARACTER_MCP_ROUTE_UNKNOWN','This Character operation is unavailable.');
  }
  return {async handle({method='GET',path:route,query=new URLSearchParams(),body={},...context}={}){
    if(!route?.startsWith(prefix+'/'))return null;
    const inputQuery=query instanceof URLSearchParams?Object.fromEntries(query):query;
    let name,input;const match=new RegExp('^'+prefix+'/characters/([A-Za-z0-9_-]{1,200})(?:/(candidate|reference|identity|asset|approve|edited|baseline|reference-settings|lifecycle|update|cover|jobs/([A-Za-z0-9-]{1,200})(/save)?))?$').exec(route);
    // Scene outfits: POST .../characters/:id/outfits (make or remake), GET .../outfits/:outfitId (read back), POST .../outfits/:outfitId (keep, rename, choose a take, remove).
    const dressed=new RegExp('^'+prefix+'/characters/([A-Za-z0-9_-]{1,200})/outfits(?:/([A-Za-z0-9_-]{1,200}))?$').exec(route);
    if(dressed){const characterId=dressed[1];if(!dressed[2]&&method==='POST'){name='outfit';input={...body,characterId};}else if(dressed[2]&&method==='GET'){name='outfitGet';input={characterId,outfitId:dressed[2]};}else if(dressed[2]&&method==='POST'){name='outfitSet';input={...body,characterId,outfitId:dressed[2]};}}
    else if(route===prefix+'/catalog'&&method==='GET'){name='catalog';input=inputQuery;}
    else if(route===prefix+'/characters'&&method==='GET'){name='list';input=inputQuery;}
    else if(route===prefix+'/characters'&&method==='POST'){name='create';input=body;}
    else if(match){const characterId=match[1];if(!match[2]&&method==='GET'){name='get';input={characterId};}else if(match[3]&&((!match[4]&&method==='GET')||(match[4]&&method==='POST'))){name=match[4]?'save':'job';input={...body,characterId,requestId:match[3]};}else if(method==='POST'&&!match[3]){name=match[2];input={...body,characterId};}}
    if(name==='reference-settings')name='referenceSettings';
    if(!name)throw fail(405,'CHARACTER_MCP_METHOD_INVALID','Use the named Character read or action tool.');
    const parsed=parseCharacterMcp(name,input),task=async()=>{try{return await execute(name,parsed,context);}catch(error){if(!error.statusCode){if(Number.isInteger(error.status)&&error.status>=400&&error.status<=599)error.statusCode=error.status;else if(error.code?.startsWith('CHARACTER_'))error.statusCode=409;else if(error.message?.startsWith('Character Studio:'))error.statusCode=400;}throw error;}};
    if(['catalog','list','get'].includes(name))return{data:await task()};
    const operation=tail.then(task);tail=operation.catch(()=>{});return{data:await operation};
  },async close(){await tail;}};
}
