import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
const text=z.string().min(1).max(2400).refine(value=>value.trim().length>0);
export const directorConnectionDimensions=['story','time','place','mood','action'];
const environment=z.strictObject({
  before:text.describe('Actual visible ground/surface, water extent, layout/scale and fixed landmarks at the preceding scene end; name what is hidden instead of inventing it.'),
  after:text.describe('The corresponding actual visible environment at the current scene start, not its prompt or reference inputs.'),
  result:z.enum(['consistent','intended-change','mismatch','uncertain','not-applicable']),reason:text,
  intendedChange:text.optional(),
});
export const directorMcpConnectionObservationsSchema=z.strictObject({
  transition:z.strictObject({kind:z.enum(['cut','continue']),reason:text}),
  checks:z.array(z.strictObject({dimension:z.enum(directorConnectionDimensions),
    result:z.enum(['consistent','intended-change','mismatch','uncertain']),before:text,after:text,reason:text,
    intendedChange:text.optional(),environment:environment.optional().describe('For the place dimension only. A new pair pass needs this short actual before/after environment comparison. Explain intentional place/time/camera changes or why no common environment is visible; a cut or reference delivery alone is not that evidence.')})).min(1).max(5),
});
const fail=(field,reason)=>Object.assign(Error('Inspect both current scene sides and explain their actual story/state connection before continuing.'),
  {statusCode:409,code:'director_scene_connection_invalid',connectionIssue:{field,reason,nextAction:reason==='wrong-review-target'
    ?'read-current-target-review-contract-and-omit-scene-connection-fields':reason==='actual-environment-comparison-required'
      ?'inspect-both-exact-windows-and-record-place-environment':'read-current-scene-connection-context-and-inspect-both-exact-windows'}});

/** Read the already admitted production basis, without changing the connection
 * basis or treating its authored direction as an observation of the new clip. */
export function directorSceneConnectionGenerationIntent(operation,selected){
  const production=operation.snapshot?.productionBasis,rows=production?.continuityContext?.selections;
  const previous=Array.isArray(rows)?rows.at(-1):null;
  if(!previous)return {available:false,operationId:operation.id,
    reason:'no-retained-generation-continuity',perceptionVerifiedByServer:false,
    instruction:'This retained operation has no pre-generation continuity snapshot. Use the exact current plan and original generation records; do not invent a prior transition intention.'};
  const previousSelection=Object.fromEntries(['choiceId','shotId','presentationId','operationId','source','sourceRevision','range',
    'observed','nextDirection','transition'].filter(key=>previous[key]!==undefined).map(key=>[key,structuredClone(previous[key])]));
  return {available:true,source:'admitted-operation-production-basis',operationId:operation.id,
    continuityFingerprint:production.fingerprint||null,previousSelection,
    matchesCurrentPredecessor:Boolean(selected&&previous.choiceId===selected.id&&previous.operationId===selected.operationId
      &&previous.sourceRevision===selected.sourceRevision&&digest(previous.source)===digest(selected.source)&&digest(previous.range)===digest(selected.range)),
    scope:'retained-direction-before-this-generation-not-current-output-observation',perceptionVerifiedByServer:false};
}

/** A stale creative choice can still identify exact media for observation.
 * This does not make that choice current or authorize generation/keeping. */
export function directorSceneConnectionRetainedPredecessor(project,operation){
  const issue=reason=>Object.assign(Error('Read the exact current Film and inspect its saved-render boundary, or reestablish the intended predecessor before continuing production.'),
    {statusCode:409,code:'director_scene_connection_invalid',connectionIssue:{field:'target',reason,projectId:project.id,
      nextAction:'read-current-film-boundary-or-reestablish-predecessor'}});
  const context=operation.snapshot?.productionBasis?.continuityContext,rows=context?.selections,previous=Array.isArray(rows)?rows.at(-1):null;
  if(!previous)throw issue('retained-predecessor-unavailable');
  const index=project.plan?.shots?.findIndex(shot=>shot.id===operation.shotId),leftShot=index>0?project.plan.shots[index-1]:null;
  const selected=project.authoring?.production?.selections?.find(row=>row.id===previous.choiceId);
  if(context.projectId!==project.id||context.targetShotId!==operation.shotId||operation.projectId!==project.id
    ||operation.snapshot.productionBasis.fingerprint!==digest(context)||!leftShot||previous.shotId!==leftShot.id
    ||!selected||selected.action!=='keep'||selected.shotId!==leftShot.id||selected.operationId!==previous.operationId
    ||selected.sourceRevision!==previous.sourceRevision||digest(selected.source)!==digest(previous.source)||digest(selected.range)!==digest(previous.range))
    throw issue('retained-predecessor-changed');
  const matches=entry=>entry.operationId===selected.operationId&&entry.sourceRevision===selected.sourceRevision
    &&digest(entry.source)===digest(selected.source)&&digest(entry.range||{start:entry.sourceIn,end:entry.sourceOut})===digest(selected.range);
  const presentation=project.authoring.production.presentations.find(row=>row.shotId===leftShot.id);
  const placements=(project.authoring.film?.placements||[]).filter(row=>row.shotId===leftShot.id);
  if(presentation&&!matches(presentation)||placements.some(row=>!matches(row)))throw issue('retained-predecessor-changed');
  return {selection:structuredClone(selected),binding:{mode:'retained-generation-observation-only',currentProductionEligibility:false,
    generationOperationId:operation.id,retainedSelectionId:selected.id,
    instruction:'These unchanged media pins identify the predecessor actually used by this admitted generation. Creative/planning staleness is not repaired. This evidence or a judgment cannot itself refresh a choice, authorize the next generation or keep this candidate.',
    perceptionVerifiedByServer:false}};
}

export function directorSceneConnectionContext(project,resolved){
  if(resolved.target?.kind!=='scene-connection')return null;
  const value=resolved.connection;
  const shot=entry=>({id:entry.id,locationId:entry.locationId||null,purpose:entry.purpose||entry.description||'',startState:entry.startState||'',endState:entry.endState||'',
    action:entry.action||entry.description||'',connection:entry.connection||null,
    event:project.story?.beats?.find(beat=>beat.id===entry.beatId)||null});
  const leftPlacement=project.authoring?.film?.placements?.find(item=>item.operationId===resolved.leftSelection?.operationId
    &&item.sourceRevision===resolved.source.left.sourceRevision&&item.sourceIn===resolved.leftSelection?.range?.start&&item.sourceOut===resolved.leftSelection?.range?.end);
  const leftTarget=leftPlacement?{kind:'placement',placementId:leftPlacement.id}
    :resolved.leftSelection?.operationId?{kind:'candidate',operationId:resolved.leftSelection.operationId}:null;
  const detail=(target,range)=>target?{toolName:'awiw_app_director_evidence_prepare',arguments:{projectId:project.id,expectedRevision:project.revision,
    target,kind:'frames',purpose:'detail',range:structuredClone(range)},requiresNewRequestId:true}:null;
  return {schemaVersion:1,projectId:project.id,target:structuredClone(resolved.target),source:structuredClone(resolved.source),
    sourceRevision:resolved.sourceRevision,range:structuredClone(resolved.range),
    leftSelectionId:value.leftSelectionId,left:shot(value.leftShot),right:shot(value.rightShot),
    transitionPlanContext:structuredClone(value.transitionPlanContext||null),
    preGenerationIntent:structuredClone(resolved.preGenerationIntent||{available:false,reason:'no-retained-generation-continuity',perceptionVerifiedByServer:false}),
    ...(resolved.predecessorBinding?{predecessorBinding:structuredClone(resolved.predecessorBinding)}:{}),
    comparisonChecklist:{
      cameraAndComposition:'Describe actual changes of camera height, angle, crop and scale separately from the subject state. A cut permits a new composition; it does not by itself explain a subject position, orientation or action reset.',
      subjectStateAndAction:'Compare the subject at the exact preceding end and current start: location relative to fixed landmarks, orientation/visible side, travel direction, motion phase and action consequences. Follow the early current frames as well as the cut instants. State which differences are explained by viewpoint and which remain a mismatch or uncertain.',
      priorIntent:'Use left/right authored action, start/end states and connection, transitionPlanContext and any available preGenerationIntent. In existing observation reason/intendedChange prose, name the exact prior plan or retained nextDirection/transition supporting a claimed intentional change; do not invent an intention after seeing a defect.',
      replanOrRepair:'If the output departs from that intent, retain mismatch/uncertain and choose a targeted correction or explicitly revise the affected plan/direction before a fresh current-basis reassessment. A useful new cut remains allowed when its story/state change is justified; a post-hoc cut label alone is not continuity evidence.',
    },
    requiredDimensions:[...directorConnectionDimensions],windowsCoverOnly:'preceding-end-and-current-start-not-either-whole-scene',
    comparisonInputs:{left:structuredClone(resolved.source.left),right:structuredClone(resolved.source.right),
      ordering:'Inspect the labelled left end and right start pixels together; a native generation reference is not the result comparison.'},
    detailReads:{left:detail(leftTarget,resolved.source.left.range),right:detail({kind:'candidate',operationId:resolved.target.operationId},resolved.source.right.range),
      instruction:'Use these existing exact source-detail targets if the pair sheets cannot establish environmental layout or scale. Read every returned native part; detail preparation neither changes the pair judgment scope nor proves viewing.'},
    environmentComparison:{requiredForNewPass:true,sameAuthoredLocation:value.leftShot.locationId&&value.rightShot.locationId?value.leftShot.locationId===value.rightShot.locationId:null,
      field:'connectionObservations.checks[dimension:place].environment',
      instruction:'Compare visible ground/support, wetness and water footprint, spatial layout/scale and fixed landmarks. A wet path is not automatically a broad or deep water surface. Separate actual physical change from camera height, crop, reflection and perspective. A planned new place/time or a genuinely non-comparable environment is allowed with an observed explanation; do not force identical water area or geometry across intentional changes. If ambiguous, expand the exact windows/detail or retain uncertain.'},
    instruction:'Compare actual before/after story, time, place, mood and action against both the current plan and the retained pre-generation intent. Separate camera/composition changes from subject position/orientation/action progression. A deliberate cut can change composition or location, but does not itself establish environmental plausibility or excuse an unexplained subject change or missing event. Explain intended changes with exact existing plan/direction anchors in the observation prose; otherwise retain mismatch/uncertain or explicitly replan and reassess. Expand detail when these windows cannot answer the question. Save mismatch/uncertain before deciding the targeted correction; never turn reference delivery into a connection pass.',
    perceptionVerifiedByServer:false};
}
export function validateDirectorConnectionObservations(input,resolved){
  if(resolved.target.kind!=='scene-connection'){
    if(input.connectionObservations)throw fail('connectionObservations','wrong-review-target');
    return null;
  }
  const passing=input.items.some(item=>item.id==='edit-continuity'&&item.result==='pass');
  if(!input.connectionObservations){if(passing)throw fail('connectionObservations','current-pair-observations-required');return null;}
  const parsed=directorMcpConnectionObservationsSchema.safeParse(input.connectionObservations);
  if(!parsed.success)throw fail('connectionObservations','invalid-fields');
  const value=parsed.data,ids=value.checks.map(item=>item.dimension);
  if(new Set(ids).size!==ids.length)throw fail('checks','duplicate-dimension');
  if(value.checks.some(item=>item.environment&&item.dimension!=='place'))throw fail('checks','invalid-fields');
  const place=value.checks.find(item=>item.dimension==='place'),observedEnvironment=place?.environment;
  if(passing&&place&&!observedEnvironment)throw fail('connectionObservations.checks.place.environment','actual-environment-comparison-required');
  if(passing&&(directorConnectionDimensions.some(id=>!ids.includes(id))||value.checks.some(item=>['mismatch','uncertain'].includes(item.result)
    ||item.result==='intended-change'&&!item.intendedChange)||!observedEnvironment
    ||['mismatch','uncertain'].includes(observedEnvironment.result)
    ||observedEnvironment.result==='intended-change'&&!observedEnvironment.intendedChange))
    throw fail('items.edit-continuity','pass-contradicts-comparison-or-missing-dimension');
  return {...structuredClone(value),basisFingerprint:digest({source:resolved.source,connection:resolved.connection}),
    sourceRevision:resolved.sourceRevision,range:structuredClone(resolved.range),claimAuthority:'client-pair-observation-not-server-perception',perceptionVerifiedByServer:false};
}

/** Existing unfinished results get exact pair-review references, not another
 * candidate selection or a claim their source/criteria have been revalidated. */
export function directorSceneConnectionNext(project,production,candidates=[]){
  if(!production.connectionReview?.required||production.complete||production.phase==='stopped')return null;
  const rows=candidates.filter(item=>item.projectId===project.id&&item.shotId===production.nextShotId&&item.status==='succeeded');
  const unique=[...new Map(rows.map(item=>[item.id,item])).values()],items=unique.slice(0,8).map(item=>({
    operationId:item.id,shotId:item.shotId,origin:item.origin||'native-generation',
    candidateRead:{toolName:item.origin==='registered-asset-adoption'?'awiw_app_director_candidate_get':'awiw_app_director_operation_get',
      arguments:item.origin==='registered-asset-adoption'?{projectId:project.id,candidateOperationId:item.id}:{operationId:item.id}},
    prepare:{toolName:'awiw_app_director_evidence_prepare',arguments:{projectId:project.id,expectedRevision:project.revision,
      target:{kind:'scene-connection',operationId:item.id,windowSeconds:1},kind:'temporal',purpose:'connection'},requiresNewRequestId:true},
    sourceVerification:'pending-current-owner-recheck',selectionMade:false,
  }));
  return {...production.connectionReview,candidateReads:{items,total:unique.length,returned:items.length,truncated:unique.length>items.length,
    complete:unique.length<=items.length,fullRead:{native:{toolName:'awiw_app_director_operations_list',arguments:{projectId:project.id,offset:0,limit:30}},
      adopted:{toolName:'awiw_app_director_film_history_list',arguments:{projectId:project.id,kind:'candidates',offset:0,limit:30}}}},
    instruction:'Inspect an existing intended current candidate and its actual preceding-end/current-start evidence before choosing it or requesting another candidate. Read the returned manifest/parts, compare the place environment explicitly, and record a separate scene-connection judgment. Select no result merely because generation references were delivered. Multiple retained candidates are alternatives, not an automatic selection; stale or unavailable sources remain owner-rejected.'};
}
