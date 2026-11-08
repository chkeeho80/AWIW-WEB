import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { newComposerEnvironment } from '../src/composer-execution-environment.js';
import { characterIsDeleted, CHARACTER_REFERENCE_ROLES, characterVersionView } from '../src/character-studio-state.js';
import { INFLUENCER_RECIPE_ID, INFLUENCER_AUDIO_MODES, INFLUENCER_OUTPUT_FORMATS, INFLUENCER_PRESETS, INFLUENCER_ACTION_EXAMPLES, INFLUENCER_PORTRAIT_PRESETS, createInfluencerDraft, normalizeInfluencerDraft, selectInfluencerReferences, influencerAudioMode, applyInfluencerAudioMode, influencerDurationOptions, buildInfluencerSettings } from '../src/ai-influencer-settings.js';
import { parseInfluencerMcp, prepareInfluencerProductionDraft, influencerDraftPatchSchema } from './ai-influencer-mcp-contracts.mjs';
import { influencerIntentDigest } from './ai-influencer-intent.mjs';

const collectionPath='/api/composer/works/ai-influencer';
const copy=value=>structuredClone(value);
const fail=(statusCode,code,message)=>Object.assign(new Error(message),{statusCode,code:'INFLUENCER_'+code});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const summary=character=>({id:character.id,name:character.name||'',canonicalId:character.canonicalId||'',referenceCount:selectInfluencerReferences(character).length,bodyReferenceCount:selectInfluencerReferences(character,{includeBodyReferences:true}).length});
const referenceRows=(character,draft)=>{
  const rows=selectInfluencerReferences(character,draft).map((row,index)=>({picture:index+1,role:row.role,assetId:row.assetId,canonicalId:row.canonicalId||character.canonicalId,approved:true}));
  if(draft?.locationAssetId)rows.push({picture:rows.length+1,role:'location',assetId:draft.locationAssetId,canonicalId:'',approved:false});
  return rows;
};
const environmentSummary=row=>row?Object.fromEntries(['id','name','runtimeState','connection','defaultForNewWork','currentForNewWork'].filter(key=>row[key]!==undefined).map(key=>[key,row[key]])):null;
const recipeSummary=recipe=>recipe?Object.fromEntries(['id','name','family','available','modes','limits','supportsCfg','audioSupport','models','samplingProfiles','decodingProfiles','defaults','missing','reason','blockers'].filter(key=>recipe[key]!==undefined).map(key=>[key,copy(recipe[key])])):null;
const errorSummary=error=>({code:String(error?.code||'INFLUENCER_PREPARATION_UNAVAILABLE').slice(0,100),message:String(error?.message||'The current preparation state is unavailable.').slice(0,1000)});

// Authoring remains in ComposerWorks; this adapter never owns a second draft,
// imports a reference, starts a runtime or executes a generation.
export function createAiInfluencerAuthoring({composerWorks,characterStudio,videoCatalog,listEnvironments}={}){
  if(!composerWorks?.handle||!characterStudio?.get||typeof videoCatalog!=='function'||typeof listEnvironments!=='function')throw new TypeError('Use the shared work, Character, environment and Video owners.');
  const read=async()=> (await composerWorks.handle({method:'GET',path:collectionPath})).data;
  async function find(workId){
    const collection=await read(),item=collection.state.items.find(row=>row.id===workId&&!row.deletedAt);
    if(!item||collection.state.tombstones?.some(row=>row.id===workId))throw fail(404,'WORK_UNAVAILABLE','This Influencer work is deleted or unavailable. Existing media was preserved.');
    return {collection,item};
  }
  async function characters(){const value=await characterStudio.get(),items=(value.state||value).items;return items.filter(row=>!characterIsDeleted(row)).map(row=>characterVersionView(row,items));}
  function patchDraft(raw,patch={},isNew=false){
    const {audioMode,actionExampleId,...fields}=patch,next={...copy(raw),...fields,...(fields.output?{output:{...raw.output,...fields.output}}:{})};
    if(actionExampleId!==undefined){
      if(next.promptOverride?.trim())throw fail(409,'PROMPT_OVERRIDE','Clear the full prompt override explicitly before applying an action example.');
      const example=INFLUENCER_ACTION_EXAMPLES.find(row=>row.id===actionExampleId);next.action=example.prompt;next.preset=example.presetId;
    }
    const updated=audioMode===undefined?next:applyInfluencerAudioMode(next,audioMode),normalized=normalizeInfluencerDraft(updated);
    if((isNew||fields.width!==undefined||fields.height!==undefined)&&normalized.width*16!==normalized.height*9)throw fail(400,'PORTRAIT_REQUIRED','Choose portrait 9:16 dimensions for this short video.');
    if(updated.cutPlan){
      // The original whole-work tool edits its active scene. Keep its alias and
      // authoritative cut together; unrelated cuts and immutable takes remain.
      const plan=copy(updated.cutPlan),active=plan.items.find(row=>row.id===plan.activeCutId&&!row.retiredAt),{cutPlan:_plan,...scene}=normalized;
      if(!active)throw fail(404,'CUT_NOT_FOUND','The active cut is no longer available.');
      active.draft={...active.draft,...scene};
      // These are the manual editor's common cast/wardrobe controls. An exact
      // named-cut patch remains independently scoped in the cuts owner.
      for(const cut of plan.items)if(!cut.retiredAt)for(const key of ['characterId','wardrobe'])if(Object.hasOwn(fields,key))cut.draft[key]=normalized[key];
      updated.cutPlan=plan;normalizeInfluencerDraft(updated);
    }
    return updated;
  }
  async function authoring(workId){
    const {collection,item}=await find(workId),draft=copy(item.snapshot.draft),rows=await characters();
    let normalizedDraft=null,validationError=null;try{normalizedDraft=normalizeInfluencerDraft(draft);}catch(error){validationError=errorSummary(error);}
    const character=rows.find(row=>row.id===normalizedDraft?.characterId),references=normalizedDraft?referenceRows(character,normalizedDraft):[];
    return {workId,revision:collection.revision,title:item.title,draft,normalizedDraft,audioMode:normalizedDraft?influencerAudioMode(normalizedDraft):null,character:character?summary(character):null,references,
      resultAssetId:item.snapshot.resultAssetId||'',thumbnailAssetId:item.snapshot.thumbnailAssetId||'',route:'#director/ai-influencer?work='+encodeURIComponent(workId),...(validationError?{validationError}:{})};
  }
  async function context(draft={},requestedId){
    let environments=[],selection={},environment=null,recipe=null;const blockers=[];
    try{environments=await listEnvironments();selection=newComposerEnvironment(environments,draft.environmentId||'');}catch(error){blockers.push(errorSummary(error));}
    const environmentId=requestedId||selection.environmentId||'';environment=environments.find(row=>row.id===environmentId)||null;
    if(!environment)blockers.push({code:'INFLUENCER_ENVIRONMENT_REQUIRED',message:'Choose a registered execution environment in the common environment manager.'});
    else{
      try{
        const catalog=await videoCatalog(environmentId);recipe=catalog.recipes?.find(row=>row.id===INFLUENCER_RECIPE_ID)||null;
        // The existing catalog probe can update an initially unchecked remote
        // registration. Refresh that exact owner, retaining the selected ID.
        environment=(await listEnvironments()).find(row=>row.id===environmentId)||null;
      }catch(error){blockers.push(errorSummary(error));}
      if(!environment)blockers.push({code:'INFLUENCER_ENVIRONMENT_REQUIRED',message:'The inspected execution environment is no longer registered. No other environment was substituted.'});
      else if(!(environment.runtimeState==='ready'||environment.runtimeState===undefined&&environment.connection==='connected'))blockers.push({code:'INFLUENCER_ENVIRONMENT_NOT_READY',message:'The selected common execution environment is not ready. Inspect its existing runtime status; no runtime was started.'});
    }
    if(!recipe||recipe.available!==true)blockers.push({code:'INFLUENCER_RECIPE_UNAVAILABLE',message:'The H3 reference-video recipe is unavailable in this environment. Read its catalog before preparing models.'});
    return{environmentId,environment:environmentSummary(environment),effectiveEnvironmentId:selection.environmentId||'',recipe,blockers};
  }
  async function catalog(input={}){
    const parsed=parseInfluencerMcp('catalog',input),work=parsed.workId?await authoring(parsed.workId):null,revision=work?.revision??(await read()).revision,defaults=createInfluencerDraft(),ctx=await context(work?.normalizedDraft||defaults,parsed.environmentId),rows=await characters();
    let duration=null;try{if(ctx.recipe)duration=influencerDurationOptions(ctx.recipe,work?.normalizedDraft||defaults);}catch{}
    return {version:1,workKind:'ai-influencer',revision,defaults,patchFields:Object.keys(influencerDraftPatchSchema.shape),
      audioModes:INFLUENCER_AUDIO_MODES.map(id=>({id,generateAudio:id!=='silent',voiceMode:['speech','singing'].includes(id)?id:'none'})),
      actionExamples:copy(INFLUENCER_ACTION_EXAMPLES),presets:copy(INFLUENCER_PRESETS),referenceRoles:copy(CHARACTER_REFERENCE_ROLES),referenceLimit:9,
      referencePolicy:'Approved current-canonical Character images are included in displayed Picture order. includeBodyReferences adds approved body views. An optional location image follows the Character views as setting context, with at most nine images in total. Selecting a preview does not change this list.',
      cutPolicy:'work_update edits the active cut while keeping its top-level scene alias synchronized. Its characterId and wardrobe controls apply to all nonretired cuts, matching the common manual controls. Use cuts_update to change one explicitly named cut independently. Legacy drafts remain single-scene drafts until an explicit cut-plan operation.',
      referenceDetailModes:['match','max'],portraitPresets:copy(INFLUENCER_PORTRAIT_PRESETS),outputFormats:copy(INFLUENCER_OUTPUT_FORMATS),
      outputFolderPolicy:'Relative subfolder inside the selected native Video output root; no absolute path, traversal or folder creation until the native owner generates.',
      environmentSelection:'Production uses the common current/default execution environment; saved environmentId is a fallback, not a separate per-work runtime switch. An explicit catalog environmentId only inspects that environment.',
      environment:ctx.environment,effectiveEnvironmentId:ctx.effectiveEnvironmentId,inspectedEnvironmentId:ctx.environmentId,recipe:recipeSummary(ctx.recipe),duration,blockers:ctx.blockers,characters:rows.slice(0,128).map(summary),charactersTruncated:rows.length>128,
      lifecycle:{list:'awiw_app_composer_works_list',get:'awiw_influencer_work_get',create:'awiw_influencer_work_create',update:'awiw_influencer_work_update',open:'awiw_app_composer_work_open',rename:'awiw_app_composer_work_rename',duplicate:'awiw_app_composer_work_duplicate',close:'awiw_app_composer_work_close',delete:'awiw_app_composer_work_delete'},
      workflow:['Read the current catalog and exact saved work.','Update only requested authoring fields with the current revision.','Read preflight; resolve its blockers without substituting another work.','Generate with returned revision and one stable requestId; recover the same request after a lost reply.','Inspect actual media through common media_results_get/show_media before content claims; metadata is not creative verification.']};
  }
  async function create(input){
    const parsed=parseInfluencerMcp('workCreate',input),intent=hash({workId:parsed.workId,title:parsed.title||'New short video',patch:parsed.patch||{}}),collection=await read(),existing=collection.state.items.find(row=>row.id===parsed.workId);
    if(collection.state.tombstones?.some(row=>row.id===parsed.workId))throw fail(409,'WORK_DELETED','This work identity was deleted; it was not restored.');
    if(existing){if(existing.snapshot.influencerAuthoring?.createIntent!==intent)throw fail(409,'CREATE_CONFLICT','This work ID already belongs to a different authoring intent.');return {...await authoring(parsed.workId),recovered:true};}
    if(collection.revision!==parsed.revision)throw fail(409,'REVISION_CONFLICT','Influencer works changed. Read the current collection revision before creating.');
    const draft=patchDraft(createInfluencerDraft(),parsed.patch,true),stamp=new Date().toISOString(),title=parsed.title?.trim()||draft.name.trim()||'New short video';
    const item={id:parsed.workId,title,snapshot:{draft,influencerAuthoring:{version:1,createIntent:intent}},updatedAt:stamp,savedAt:stamp,saveKind:'manual'},state=copy(collection.state);state.items.push(item);
    await composerWorks.handle({method:'PUT',path:collectionPath,body:{revision:collection.revision,state}});
    return {...await authoring(parsed.workId),created:true};
  }
  async function update(input){
    const parsed=parseInfluencerMcp('workUpdate',input),{collection,item}=await find(parsed.workId);
    if(collection.revision!==parsed.revision)throw fail(409,'REVISION_CONFLICT','Influencer works changed. Read the current revision before updating.');
    const state=copy(collection.state),target=state.items.find(row=>row.id===parsed.workId);
    if(parsed.patch&&Object.keys(parsed.patch).length)target.snapshot.draft=patchDraft(target.snapshot.draft,parsed.patch);
    if(parsed.title!==undefined)target.title=parsed.title.trim();
    const beforeDigest=influencerIntentDigest(parsed.workId,item),afterDigest=influencerIntentDigest(parsed.workId,target);
    let writeReceipt={version:1,workId:parsed.workId,beforeRevision:collection.revision,revision:collection.revision,beforeDigest,afterDigest};
    if(!isDeepStrictEqual(item,target)){
      const stamp=new Date().toISOString();Object.assign(target,{updatedAt:stamp,savedAt:stamp,saveKind:'manual'});
      const saved=(await composerWorks.handle({method:'PUT',path:collectionPath,body:{revision:collection.revision,state}}))?.data;
      const committed=saved?.state?.items.find(row=>row.id===parsed.workId);
      // A later read may already contain another user's write. Stamp only the
      // immutable original commit receipt, never that later read's intent.
      writeReceipt=saved?.revision===collection.revision+1&&committed&&influencerIntentDigest(parsed.workId,committed)===afterDigest
        ?{...writeReceipt,revision:saved.revision}:null;
    }
    return {...await authoring(parsed.workId),updated:true,...(writeReceipt?{writeReceipt}:{})};
  }
  async function preflight(workId){
    const work=await authoring(workId),ctx=await context(work.normalizedDraft||{}),blockers=[...ctx.blockers];let draft=null,settings=null,duration=null;
    if(work.validationError)blockers.push(work.validationError);
    else{try{draft=prepareInfluencerProductionDraft(work.draft);}catch(error){blockers.push(errorSummary(error));}}
    if(!work.references.some(row=>row.role!=='location'&&row.approved))blockers.push({code:'INFLUENCER_REFERENCES_REQUIRED',message:'Choose a Character with approved current reference images; inspect and approve references through the existing Character tools.'});
    if(ctx.recipe&&draft&&work.references.length){try{settings=buildInfluencerSettings(ctx.recipe,draft,work.references.map((_,index)=>'pending-'+index),work.references);duration=influencerDurationOptions(ctx.recipe,draft);}catch(error){blockers.push(errorSummary(error));}}
    return {...work,ready:!blockers.length,blockers,environment:ctx.environment,effectiveEnvironmentId:ctx.effectiveEnvironmentId,recipe:recipeSummary(ctx.recipe),settings,duration,
      referenceSourcesPrepared:false,settingsPreviewOnly:true,next:!blockers.length?{tool:'awiw_influencer_production_generate',workId,revision:work.revision,requestId:'Supply one new stable lowercase UUID, then reuse it to recover.'}:null};
  }
  return{catalog,get:authoring,create,update,preflight,
    async handle({method,path,query={},body={}}={}){
      if(query instanceof URLSearchParams)query=Object.fromEntries(query);
      if(path==='/api/ai-influencer/catalog'){if(method!=='GET')throw fail(405,'METHOD_INVALID','Use GET for the Influencer catalog.');return{data:await catalog(query)};}
      if(path==='/api/ai-influencer/works'){if(method!=='POST')throw fail(405,'METHOD_INVALID','Use POST to create an Influencer work.');return{status:201,data:await create(body)};}
      const match=/^\/api\/ai-influencer\/works\/([A-Za-z0-9_-]{1,100})\/(authoring|preflight)$/.exec(path);if(!match)return null;const [,workId,action]=match;
      if(method==='GET'){if(Object.keys(query).length)throw fail(400,'INPUT_INVALID','This exact work read accepts no query fields.');parseInfluencerMcp(action==='authoring'?'workGet':'preflight',{workId});return{data:await(action==='authoring'?authoring(workId):preflight(workId))};}
      if(method==='POST'&&action==='authoring'){if(body&&Object.hasOwn(body,'workId'))throw fail(400,'INPUT_INVALID','The work identity belongs in this exact route, not the authoring body.');return{data:await update({...body,workId})};}
      throw fail(405,'METHOD_INVALID','Use the declared Influencer authoring operation.');
    },async close(){}};
}
