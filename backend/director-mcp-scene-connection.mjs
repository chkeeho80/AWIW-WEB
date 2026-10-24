import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
const text=z.string().min(1).max(2400).refine(value=>value.trim().length>0);
export const directorConnectionDimensions=['story','time','place','mood','action'];
export const directorMcpConnectionObservationsSchema=z.strictObject({
  transition:z.strictObject({kind:z.enum(['cut','continue']),reason:text}),
  checks:z.array(z.strictObject({dimension:z.enum(directorConnectionDimensions),
    result:z.enum(['consistent','intended-change','mismatch','uncertain']),before:text,after:text,reason:text,
    intendedChange:text.optional()})).min(1).max(5),
});
const fail=(field,reason)=>Object.assign(Error('Inspect both current scene sides and explain their actual story/state connection before continuing.'),
  {statusCode:409,code:'director_scene_connection_invalid',connectionIssue:{field,reason,nextAction:'read-current-scene-connection-context-and-inspect-both-exact-windows'}});

export function directorSceneConnectionContext(project,resolved){
  if(resolved.target?.kind!=='scene-connection')return null;
  const value=resolved.connection;
  const shot=entry=>({id:entry.id,purpose:entry.purpose||entry.description||'',startState:entry.startState||'',endState:entry.endState||'',
    event:project.story?.beats?.find(beat=>beat.id===entry.beatId)||null});
  return {schemaVersion:1,projectId:project.id,target:structuredClone(resolved.target),source:structuredClone(resolved.source),
    sourceRevision:resolved.sourceRevision,range:structuredClone(resolved.range),
    leftSelectionId:value.leftSelectionId,left:shot(value.leftShot),right:shot(value.rightShot),
    requiredDimensions:[...directorConnectionDimensions],windowsCoverOnly:'preceding-end-and-current-start-not-either-whole-scene',
    instruction:'Compare actual before/after story, time, place, mood and action. A deliberate cut can change composition or location, but it does not excuse an unexplained subject change or missing event. Expand detail when these windows cannot answer the question.',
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
  if(passing&&(directorConnectionDimensions.some(id=>!ids.includes(id))||value.checks.some(item=>['mismatch','uncertain'].includes(item.result)
    ||item.result==='intended-change'&&!item.intendedChange)))throw fail('items.edit-continuity','pass-contradicts-comparison-or-missing-dimension');
  return {...structuredClone(value),basisFingerprint:digest({source:resolved.source,connection:resolved.connection}),
    sourceRevision:resolved.sourceRevision,range:structuredClone(resolved.range),claimAuthority:'client-pair-observation-not-server-perception',perceptionVerifiedByServer:false};
}
