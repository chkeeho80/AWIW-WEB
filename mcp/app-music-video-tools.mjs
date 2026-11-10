import * as z from 'zod/v4';
import { readonlyHints, selectedFields } from './tool-support.mjs';
import { generationSettings } from './app-video-tools.mjs';
import { MUSIC_VIDEO_SUBTITLE_EFFECT_IDS, MUSIC_VIDEO_SUBTITLE_MATERIAL_IDS } from '../src/music-video-subtitle-effects.js';
import { MUSIC_VIDEO_SUBTITLE_FONTS } from '../src/music-video-subtitles.js';
import { MUSIC_VIDEO_ALIGNMENT_MODELS } from '../backend/music-video-lyrics.mjs';

// The browser editor and MCP share one revisioned Music Video owner. Never
// expose its complete native candidate records or allow callers to post graphs.
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = maximum => z.string().max(maximum).refine(value => value.isWellFormed() && !value.includes('\0'));
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const uuid = z.uuid();
const seconds = z.number().finite().min(0).max(3600);
const offset = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0);
const limit = z.number().int().min(1).max(24).default(12);
const textLimit = z.number().int().min(1).max(16000).default(4000);
const unique = schema => z.array(schema).min(1).max(96).refine(rows => new Set(rows).size === rows.length, 'Choose each scene only once.');
const presentation = z.strictObject({ mode:z.enum(['auto','performance','mixed','imagery']).optional(), act:z.enum(['auto','solo','group']).optional(), gender:z.enum(['auto','male','female','mixed']).optional(), memberCount:z.number().int().min(2).max(20).optional() });
const subtitleEffects = z.strictObject({enter:z.enum(MUSIC_VIDEO_SUBTITLE_EFFECT_IDS).optional(),exit:z.enum(MUSIC_VIDEO_SUBTITLE_EFFECT_IDS).optional(),intensity:z.number().finite().min(0).max(1).optional(),color:z.string().regex(/^#[a-fA-F0-9]{6}$/).optional()});
const subtitleSettings = z.strictObject({ mode:z.enum(['off','burn']), fontId:z.enum(MUSIC_VIDEO_SUBTITLE_FONTS), preset:z.enum(['clean','cinema','stage']), fontSize:z.number().finite().min(24).max(80), position:z.enum(['bottom','center','top','custom']),
  material:z.enum(MUSIC_VIDEO_SUBTITLE_MATERIAL_IDS).optional(),placement:z.strictObject({x:z.number().finite().min(.05).max(.95),y:z.number().finite().min(.05).max(.95)}).optional(),fadeIn:z.number().finite().min(0).max(2).optional(),fadeOut:z.number().finite().min(0).max(2).optional(),effects:subtitleEffects.optional() });
const sceneEdit = z.strictObject({ id, title:text(160).optional(), prompt:text(16000).optional(), kind:z.enum(['auto','performance','imagery']).optional(), lipSync:z.boolean().optional() });
const binding = z.strictObject({ registryId:text(300), adapterId:id, environmentId:id, identity:text(512), profileRevision:z.string().regex(/^[a-f0-9]{64}$/), profile:z.record(z.string(),z.json()), ownership:z.enum(['internal','external']) })
  .refine(value => Buffer.byteLength(JSON.stringify(value)) <= 8192, 'Use a current bounded environment execution binding.');
const output = generationSettings.shape.output.unwrap().extend({ format:z.literal('mp4').optional() });
const modelFields = generationSettings.shape.models.unwrap().shape;
const optionalModelFiles = z.strictObject(Object.fromEntries(Object.entries(modelFields).map(([key,schema]) => [key,z.union([schema.unwrap(),z.literal('')]).optional()])));
// Catalog defaults use empty strings for unselected optional model/source slots.
// These are valid native values, not paths, and must round-trip unchanged.
const optionalSource = z.union([id,z.literal('')]).optional();
const musicSettings = generationSettings.extend({ generateAudio:z.literal(false).optional(), output:output.optional(), models:optionalModelFiles.optional(),
  sourceId:optionalSource,lastSourceId:optionalSource,guideSourceId:optionalSource,guideAudioSourceId:optionalSource });
const writeHints = { readOnlyHint:false, destructiveHint:false, idempotentHint:false, openWorldHint:false };
const root = '/api/music-video';
const workRoute = value => `${root}/works/${encodeURIComponent(value.workId)}`;
const ids = { workId:id, revision };
const recover = ' After an uncertain reply read the same work and its operation id/status before continuing. Never fetch a new revision and blindly resubmit generation, planning, writing or saving; a previous request may already have committed.';
const views = ['front','portrait','profileLeft','profileRight','threeQuarterLeft','threeQuarterRight','fullBody'];
const array = value => Array.isArray(value) ? value : [];
const fields = (value,names) => selectedFields(value || {},names);
function bounded(value) {
  if(Buffer.byteLength(JSON.stringify(value))>390000)throw fail(413,'The Music Video MCP response exceeds its bounded projection contract. Inspect the same saved work before retrying any operation.');
  return value;
}

export function createAppMusicVideoTools(http) {
  const tools=[];
  const request=async(spec,options)=>{
    options.signal?.throwIfAborted();
    if(spec.path.startsWith(root) && spec.path!==root+'/status'){
      const view=spec.query?.mcpView || (spec.path===root+'/works' && spec.method!=='POST'?'list':spec.path.startsWith(root+'/sources/')?'source':spec.path.endsWith('/plan')?'plan':spec.path.endsWith('/write')?'written':'work');
      spec={...spec,query:{mcpView:view,...(spec.query || {})}};
    }
    return http.request(spec,options);
  };
  const get=async(input,options)=>{
    const value=await request({path:workRoute(input),query:{mcpView:'work',...fields(input,['sceneOffset','sceneLimit','exportOffset','exportLimit'])}},options);
    if (value?.id !== input.workId) throw fail(502,'The Music Video owner returned a different work.');
    if (input.revision !== undefined && value.revision !== input.revision) throw fail(409,'This Music Video work changed. Read its current revision; existing edits remain saved.');
    return value;
  };
  const add=(name,title,description,shape,readOnly,execute)=>{
    const inputSchema=z.strictObject(shape);
    tools.push({name:`awiw_music_video_${name}`,title,description:description+(readOnly?'':recover),inputSchema,annotations:{...(readOnly?readonlyHints:writeHints)},appEffect:{domain:'video',action:readOnly?'read':name,confirmation:'none',summary:title},
      async execute(input,options={}) {const parsed=inputSchema.parse(input);options.signal?.throwIfAborted();return bounded(await execute(parsed,options));}});
  };
  const mutate=(name,title,description,shape,suffix,keys,extra={})=>add(name,title,description,{...ids,...shape},false,async(input,options)=>{
    await get(input,options);
    return request({method:'POST',path:workRoute(input)+suffix,body:{...fields(input,keys),...extra}},options);
  });

  add('capabilities','Music Video MCP capabilities','Discover the native Music Video authoring and production sequence. This uses the saved song as soundtrack, silent generated visual clips, and the existing revisioned owner. It does not enable deferred AI editing/chat or Film review workflows.',{},true,async()=>({
    owner:'music-video', tools:['status','works_list','source_get','work_create','work_get','work_update','settings_update','settings_get','cast_set','lyrics_find','lyrics_get','lyrics_timing','subtitle_fonts','subtitle_effects','subtitles_get','subtitles_update','scene_subtitles_set','layout','scene_get','scenes_write','plan','plan_apply','generate','take_select','save','produce','stop'].map(name=>`awiw_music_video_${name}`),
    limits:{scenes:96,songSeconds:3600,pageItems:24,textPageCharacters:16000,castImages:3},
    sequence:['Discover environments and current video catalog with existing app Video tools. Choose an installed recipe and current execution binding.','Find a registered music asset with app asset search, then source_get.','Create using a caller UUID requestId; recover that exact request via works_list creationRequestId if the reply is lost.','Set direction, model settings and an approved Character Studio cast. External AI can author layout and scene prompts directly without a local writer.','Optionally find lyric timing or use the installed local writer plan/scenes_write. Apply only the selected preview plan.','Generate scenes, inspect paged takes, select current takes, then save with the original song to the managed output folder.','Poll work_get. Operation completion is technical status, not perceptual video/audio verification.'],
    reuse:['awiw_environments_list','awiw_environment_get','awiw_video_catalog','awiw_app_video_source_prepare','awiw_assets_search'], deferred:['music-video AI editing/chat']
  }));
  add('status','Read Music Video writer and lyric alignment readiness','Read optional local-writer readiness and the independent known-lyrics forced aligner profile. Direct external-AI scene authoring does not require the writer. Automatic lyric timing needs the installed alignment model. Model preparation remains a separate Model Hub action.',{},true,async(input,options)=>{const value=await request({path:root+'/status'},options);return {...fields(value,['ready','textModelId','reason']),models:array(value.models).slice(0,100).map(row=>fields(row,['id','name','installed','context'])),lyrics:fields(value.lyrics,['modelId','ready','modelReady','runtimeReady','bundleId','reason','nextAction','maxDurationSeconds'])};});
  add('works_list','List saved Music Video works','List Music Video works newest first with bounded pagination. Filter creationRequestId to recover a lost work_create reply, using the same caller UUID.',{offset,limit,creationRequestId:uuid.optional()},true,async(input,options)=>{
    return request({path:root+'/works',query:{mcpView:'list',...input}},options);
  });
  add('source_get','Inspect a registered Music Video song','Inspect one registered audio asset without copying lyrics into every reply. Request field lyrics or style for a single bounded text page. These are recorded song metadata, not a new transcription.',{assetId:id,field:z.enum(['metadata','lyrics','style']).default('metadata'),offset,limit:textLimit},true,async(input,options)=>{
    return request({path:root+'/sources/'+encodeURIComponent(input.assetId),query:{mcpView:'source',...fields(input,['field','offset','limit'])}},options);
  });
  add('work_create','Create a Music Video work','Create from a registered audio asset and an explicitly chosen video environment/settings. Generates nothing. Supply a new UUID requestId once; identical replay recovers the same saved work even after restart, while changed intent with that UUID is rejected. Inspect works_list creationRequestId after a lost reply. The song remains immutable for this work.',{requestId:uuid,assetId:id,environmentId:id,settings:musicSettings,executionBinding:binding.optional(),name:text(160).optional(),concept:text(4000).optional(),presentation:presentation.optional()},false,async(input,options)=>{
    if(input.executionBinding && input.executionBinding.environmentId!==input.environmentId)throw fail(400,'Choose an execution binding for the selected environment.');
    return request({method:'POST',path:root+'/works',body:input},options);
  });
  add('work_get','Read a Music Video work','Read current revision, song metadata, settings, cast, operation id/status, paged scene summaries and saved exports. Scene prompts/takes use scene_get; song text uses source_get; measured lyric timing uses lyrics_get. Native graphs and private paths are excluded.',{workId:id,sceneOffset:offset,sceneLimit:limit,exportOffset:offset,exportLimit:limit},true,async(input,options)=>get(input,options));
  add('work_update','Edit Music Video direction and scenes','Change only supplied name, concept, presentation or scene rows by id. Timing supplies all scene ids in order and final song end; split cuts one scene; merge joins it with the next. Existing unrelated prompts and takes remain saved. Changing scene direction makes its old takes stale. Generates nothing.',{...ids,name:text(160).optional(),concept:text(4000).optional(),presentation:presentation.optional(),scenes:z.array(sceneEdit).min(1).max(96).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length,'Choose each scene only once.').optional(),timing:z.array(z.strictObject({id,end:seconds})).min(1).max(96).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length,'Choose each scene only once.').optional(),split:z.strictObject({id,at:seconds}).optional(),merge:z.strictObject({id}).optional()},false,async(input,options)=>{
    const changes=fields(input,['revision','name','concept','presentation','scenes','timing','split','merge']);if(Object.keys(changes).length===1)throw fail(400,'Choose something to change.');
    await get(input,options);return request({method:'POST',path:workRoute(input),body:changes},options);
  });
  add('settings_update','Update Music Video generation settings','Merge an explicit safe settings patch into the current work at its revision, preserving omitted model files, output options, reference ids and execution binding. Uses the same native settings owner/preflight as the editor; visual clips stay silent and MP4. Use the existing Video catalog to discover valid recipes/models first. Generates nothing.',{...ids,settings:musicSettings},false,async(input,options)=>{
    if(!Object.keys(input.settings).length)throw fail(400,'Choose generation settings to change.');
    await get(input,options);
    return request({method:'POST',path:workRoute(input),body:{revision:input.revision,settingsPatch:input.settings}},options);
  });
  add('settings_get','Read a Music Video settings text page','Read a bounded prompt or negativePrompt page from saved generation settings. Scene-specific prompts are authoritative for scene generation and are read with scene_get.',{workId:id,field:z.enum(['prompt','negativePrompt']),offset,limit:textLimit},true,async(input,options)=>request({path:workRoute(input),query:{mcpView:'settings',...fields(input,['field','offset','limit'])}},options));
  add('cast_set','Use an approved Character Studio cast','Use up to three currently approved Character Studio pictures in the editor order (front, portrait, then profiles). Imports registered assets through this work’s existing video environment and saves real referenceSourceIds with cast metadata. Requires the selected current recipe to support image references; never silently switches models or environment. Source preparation may persist if canceled; inspect the work before retrying. Generates nothing.',{...ids,characterId:id},false,async(input,options)=>{
    const current=await get(input,options),catalog=await request({path:`/api/comfy/environments/${encodeURIComponent(current.environmentId)}/video/catalog`},options);
    const recipe=array(catalog?.recipes).find(row=>row.id===current.settings?.recipeId);
    if(!recipe || recipe.available===false || !array(recipe.modes).includes('reference'))throw fail(409,'Select an available video recipe supporting image references before choosing a cast.');
    const characterRoute='/api/mcp-characters/characters/'+encodeURIComponent(input.characterId);
    const collection=await request({path:characterRoute},options);
    const select=data=>{
      // The existing exact-character owner resolves effective version views;
      // do not fetch unrelated characters or their retained generation history.
      const character=data?.character;
      if(!character || character.id!==input.characterId || character.deletedAt || character.purgedAt)throw fail(404,'Choose an active Character Studio character.');
      const references=views.map(view=>({view,...character.references?.[view]})).filter(row=>row.approved===true && id.safeParse(row.assetId).success).slice(0,3);
      if(!references.length)throw fail(409,'Approve at least one current Character Studio picture first.');
      return {characterId:character.id,name:String(character.name || 'Character').slice(0,160),canonicalId:character.canonicalId,lifecycleVersion:character.lifecycleVersion,references};
    };
    const chosen=select(collection),references=[];
    for(const row of chosen.references){const value=await request({method:'POST',path:`/api/comfy/environments/${encodeURIComponent(current.environmentId)}/video/sources`,body:{assetId:row.assetId}},options),source=value.source || value;if(!id.safeParse(source.id).success)throw fail(502,'The video source owner did not return a reference source id.');references.push({view:row.view,assetId:row.assetId,sourceId:source.id});}
    await get(input,options);
    const refreshed=select(await request({path:characterRoute},options));
    if(JSON.stringify(chosen)!==JSON.stringify(refreshed))throw fail(409,'The approved character pictures changed during reference preparation. Existing work was preserved; inspect the current approvals.');
    return request({method:'POST',path:workRoute(input),body:{revision:input.revision,settingsPatch:{mode:'reference',referenceSourceIds:references.map(row=>row.sourceId)},cast:{characterId:chosen.characterId,name:chosen.name,references}}},options);
  });
  mutate('lyrics_find','Automatically align original song lyrics','Run the local forced aligner on the original recording and its exact captured lyric text, excluding section tags. Word timestamps determine lyric line and section times; ASR text is never spread across fixed windows. Check status.lyrics first and prepare the Model Hub bundle separately if needed. Starts a cancelable asynchronous operation; poll work_get and read lyrics_get. Failed, incomplete or stopped alignment preserves earlier timing. Success replaces prior timing including manual corrections, while preserving scene cuts, prompts, takes, soundtrack and existing exports. This does not render or install a model.',{modelId:z.enum(MUSIC_VIDEO_ALIGNMENT_MODELS).optional()},'/lyrics',['revision','modelId']);
  add('lyrics_get','Read original lyric line timing','Read bounded original lyric lines or sections. timingBasis/alignmentVersion/quality distinguish automatic known-text alignment, manual corrections and older unversioned estimates. sourceRevision/current identify the immutable recording; wordCount reports retained model timestamps.',{workId:id,kind:z.enum(['lines','sections']).default('lines'),offset,limit},true,async(input,options)=>request({path:workRoute(input),query:{mcpView:'lyrics',...fields(input,['kind','offset','limit'])}},options));
  mutate('lyrics_timing','Adjust lyric line timing','Correct selected existing lyric line start/end seconds after inspecting the original song. Read lyrics_get for the zero-based line index and current sourceRevision, then include the current work revision. Only supplied line times change; original lyric text, window transcripts, scene cuts, takes, soundtrack and earlier exports stay preserved. Line times remain ordered inside the recording; small existing overlaps are allowed. This is a local project edit and does not transcribe, generate or render. A changed subtitle plan makes earlier captioned exports outdated without deleting them.',
    {sourceRevision:z.string().regex(/^[a-f0-9]{64}$/i),lines:z.array(z.strictObject({index:z.number().int().min(0).max(2999),start:seconds,end:seconds}).refine(row=>row.end>row.start,'Each lyric line needs an end after its start.')).min(1).max(3000).refine(rows=>new Set(rows.map(row=>row.index)).size===rows.length,'Choose each lyric line index once.')},
    '/lyrics/timing',['revision','sourceRevision','lines']);
  add('subtitle_fonts','List Music Video subtitle fonts','Read bundled Korean subtitle fonts including Kim Jung Chul Handwriting, fixed IDs and preview URLs. No installation or rendering.',{},true,async(input,options)=>http.request({path:root+'/subtitles/fonts'},options));
  add('subtitle_effects','List Music Video subtitle materials and experimental effects','Read registered material and entrance/exit effect IDs, defaults and local rendering limits. Plain, gold and ink-paper are independent of motion. Light trails form letters; the original light particles, sand, embers and ink remain available. No generation, rendering or modification occurs.',{},true,async(input,options)=>http.request({path:root+'/subtitles/effects'},options));
  add('subtitles_get','Download Music Video lyrics as SRT or WebVTT','Read UTF-8 subtitle content and filename using the same current source-bound lyric cues as the player and MP4 renderer. This does not render, save, transcribe or modify the completed video. SRT/WebVTT carry text and timing, not the selected MP4 font design.',{workId:id,format:z.enum(['srt','vtt']).default('srt')},true,async(input,options)=>http.request({path:root+'/mcp/works/'+encodeURIComponent(input.workId)+'/subtitles',query:{format:input.format}},options));
  mutate('subtitles_update','Set Music Video common subtitle appearance','Save common subtitle defaults: mode, bundled font, style, size at 1080p, fixed/custom normalized position and fadeIn/fadeOut seconds (0–2). Optional material chooses plain/gold/ink-paper independently of motion. Gold retains its metallic texture while held; ink-paper adds only a local soft paper wash. Optional effects enter/exit choose none/light-trails/light/sand/embers/ink, intensity is0–1 and color is optional #RRGGBB; fades set entrance/exit durations, and zero means an instant transition. Scene overrides inherit omitted fields including nested effect fields. Mode off can still be overridden by an enabled scene. Updating subtitles never regenerates scene clips; use save for a separate MP4 while preserving earlier exports. Current measured lyric timing is required for burning.',{subtitles:subtitleSettings},'',['revision','subtitles']);
  add('scene_subtitles_set','Set one scene subtitle override','Replace this scene’s partial subtitle override. Only supplied fields override common defaults, including material and individual effects.enter/exit/intensity/color fields; material and motion are independent. Use none to disable an inherited entrance/exit effect. Pass null or an empty object to restore all common defaults. mode off hides only this scene; mode burn enables it even if common mode is off. Position uses normalized video coordinates in the 5%–95% safe area. This only saves subtitle settings; no clip is regenerated or export overwritten.',{...ids,sceneId:id,subtitles:subtitleSettings.partial().nullable()},false,async(input,options)=>{
    await get(input,options);
    return request({method:'POST',path:workRoute(input),body:{revision:input.revision,sceneSubtitles:{[input.sceneId]:input.subtitles}}},options);
  });
  mutate('layout','Lay out Music Video scenes','Replace the current scene layout using ascending cut seconds excluding song end, with optional one title per resulting scene. Native owner enforces scene duration and the selected model’s frame limits. New scenes have empty prompts; earlier takes remain retained. Generates nothing.',{cuts:z.array(seconds).max(95).refine(rows=>rows.every((value,index)=>!index || value>rows[index-1]),'Cut times must be strictly ascending.'),titles:z.array(text(160)).max(96).optional()},'/layout',['revision','cuts','titles']);
  add('scene_get','Read one Music Video scene','Read one current or issued preview scene, its single paged prompt and paged native take summaries, including playable API output URLs for selected or alternative takes. fileOffset/fileLimit page playable outputs within each take. Preview plan scenes do not own generated takes until applied. Select a completed current take by promptId with take_select. No native graphs or disk paths are returned.',{workId:id,sceneId:id,planSource:z.enum(['current','preview']).default('current'),promptOffset:offset,promptLimit:textLimit,takeOffset:offset,takeLimit:z.number().int().min(1).max(24).default(8),fileOffset:offset,fileLimit:z.number().int().min(1).max(16).default(4)},true,async(input,options)=>{
    return request({path:workRoute(input),query:{mcpView:'scene',...fields(input,['sceneId','planSource','promptOffset','promptLimit','takeOffset','takeLimit','fileOffset','fileLimit'])}},options);
  });
  add('scenes_write','Write Music Video scene prompts locally','Optionally ask the installed local writer for prompts without moving cuts. External AI may instead author prompts directly with work_update. apply false returns unsaved suggestions for at most four target scenes per call; apply true saves selected prompts and returns summaries readable with scene_get. Local model traffic occurs only in this explicit operation.',{...ids,sceneIds:unique(id).optional(),onlyEmpty:z.boolean().optional(),modelId:id.optional(),note:text(600).optional(),apply:z.boolean().optional()},false,async(input,options)=>{
    if(input.apply===false && input.sceneIds?.length>4)throw fail(400,'Request at most four unsaved scene suggestions at once.');
    const current=await get(input,options);
    if(input.apply===false && !input.sceneIds){const count=input.onlyEmpty?current.plan?.emptyPromptSceneCount:current.plan?.sceneCount;if(count>4)throw fail(400,'Request at most four unsaved scene suggestions at once, or apply written prompts and read them with scene_get.');}
    return request({method:'POST',path:workRoute(input)+'/write',query:{mcpView:'written',suggestions:input.apply===false?'true':'false'},body:fields(input,['revision','sceneIds','onlyEmpty','modelId','note','apply'])},options);
  });
  add('plan','Preview a locally written Music Video plan','Optionally have the installed local writer draft a complete plan at the current revision. Returns a bounded issued preview without applying it; use scene_get planSource preview to inspect prompts and plan_apply with its exact planId. External AI can use layout/work_update instead.',{...ids,modelId:id.optional()},false,async(input,options)=>{await get(input,options);return request({method:'POST',path:workRoute(input)+'/plan',body:{...fields(input,['revision','modelId']),preview:true}},options);});
  add('plan_apply','Apply an issued Music Video preview plan','Apply only the exact server-issued preview plan at its current work revision. The native owner validates source/settings fingerprint, scene ids, timing and prompts. Does not accept a caller-created plan graph or generate clips.',{...ids,planId:id},false,async(input,options)=>{const current=await get(input,options);if(current.previewPlan?.id!==input.planId)throw fail(409,'That preview plan is no longer current. Read the current work and preview plan.');return request({method:'POST',path:workRoute(input)+'/apply',body:{revision:input.revision,planId:input.planId}},options);});
  mutate('generate','Generate authored Music Video scenes','Generate saved scene prompts with the saved recipe, environment, references and presentation. Explicit sceneIds request additional takes even if completed; omitted sceneIds generates only missing/stale scenes. Clips do not independently replace the song soundtrack. Starts native asynchronous generation; poll work_get. No assembly or save occurs.',{sceneIds:unique(id).optional()},'/generate',['revision','sceneIds'],{autoSave:false});
  mutate('take_select','Select a Music Video scene take','Choose one completed native take by promptId for the exact scene at the current work revision. The native owner rejects foreign, missing, incomplete or stale takes. Other takes stay saved.',{sceneId:id,promptId:id},'/take',['revision','sceneId','promptId']);
  mutate('save','Assemble and save a Music Video','Join every scene’s selected current finished take with the original song and the saved subtitle mode/design; save a separate MP4 to the managed Music Video output and video assets. Earlier exports are preserved. Poll work_get exports until saved; this does not generate missing takes. Arbitrary filesystem destinations are not accepted.',{},'/save',['revision']);
  mutate('produce','Produce and save a Music Video with the local writer','Run the existing optional native end-to-end pipeline: draft/apply a plan only if needed, generate missing/stale scenes, then assemble with the original song and save to the managed output. Preserves an already current authored plan. Requires installed local planning capability only when a plan needs writing. Poll work_get; it does not add the deferred AI editing/chat system or Film’s review pipeline.',{modelId:id.optional()},'/produce',['revision','modelId']);
  mutate('stop','Stop an exact Music Video operation','Stop only the operationId currently recorded on this exact work at its current revision. Read work_get first. A late stop cannot cancel a newer operation; completed takes and exports remain saved. Terminal matching operation is a no-op.',{operationId:uuid},'/stop',['revision','operationId']);
  return tools;
}
