import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const uuid=z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/),code=z.string().regex(/^[a-z][a-z0-9-]{0,119}$/);
const range=z.strictObject({start:z.number().finite().min(0).max(14400),end:z.number().finite().positive().max(14400)})
  .refine(value=>value.end>value.start&&value.end-value.start<=30);
const text=z.string().min(20).max(4000).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/).refine(value=>value.trim().length>=20);
export const DIRECTOR_AUDIO_INVESTIGATION_LIMIT_CODES=Object.freeze(['asr-not-proof-of-speech','no-utterance-timing','audio-perception-unverified']);
const support=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('audio-evidence'),evidenceId:uuid}),
  z.strictObject({kind:z.literal('analysis-crosscheck'),analysisRequestId:uuid}),
  z.strictObject({kind:z.literal('capability-limit'),code:z.enum(DIRECTOR_AUDIO_INVESTIGATION_LIMIT_CODES)}),
]);
export const directorAudioInvestigationSchema=z.strictObject({
  analysisRequestId:uuid,bindingDigest:hash,sourceRevision:hash,intentDigest:hash,findingsDigest:hash,range,
  classification:z.enum(['actual-defect','transcription-error','unverifiable']),reason:text,
  findingCodes:z.array(code).min(1).max(32),defectReviewId:uuid.optional(),support:z.array(support).max(16).default([]),
}).superRefine((value,context)=>{
  const invalid=(path,message)=>context.addIssue({code:'custom',path:[path],message});
  if(new Set(value.findingCodes).size!==value.findingCodes.length)invalid('findingCodes','Classify each exact suspected finding once.');
  if(new Set(value.support.map(item=>digest(item))).size!==value.support.length)invalid('support','Use distinct support references.');
  if(value.classification==='actual-defect'&&!value.defectReviewId)invalid('defectReviewId','Bind an exact applicable negative Film judgment.');
  if(value.classification!=='actual-defect'&&value.defectReviewId)invalid('defectReviewId','A non-defect disposition cannot replace a retained defect judgment.');
  if(value.classification==='transcription-error'&&!value.support.some(item=>['audio-evidence','analysis-crosscheck'].includes(item.kind)))
    invalid('support','An ASR-error declaration needs owner-verified exact evidence or independent transcript comparison.');
  if(value.classification==='unverifiable'&&!value.support.some(item=>item.kind==='capability-limit'))
    invalid('support','Name a server-supported ASR observation limit with a concrete explanation.');
});
const copy=value=>structuredClone(value),same=(left,right)=>digest(left)===digest(right);
const failure=(field,reason,statusCode=409)=>Object.assign(Error('Read the exact current Film audio analysis and preserve its original findings before investigating.'),
  {statusCode,code:'director_film_audio_investigation_invalid',audioInvestigationIssue:{field,reason,nextAction:'read-current-audio-findings-investigation-context'}});
const suspected=analysis=>(analysis?.findings||[]).filter(item=>item.severity==='suspected-not-confirmed');
const promptRisk=analysis=>suspected(analysis).some(item=>item.code==='possible-prompt-spoken-direction'
  &&item.comparison?.policyVersion===2&&['possible-direction-recitation','unplanned-transcript-with-legacy-planning-block'].includes(item.comparison.status));
const specificSupport=value=>value.support.some(item=>['audio-evidence','analysis-crosscheck'].includes(item.kind));
const noPass={perceptionVerifiedByServer:false,reasonTruthVerifiedByServer:false,creativePass:false,audioVerified:false,audiovisualVerified:false,approvalGranted:false};
const recordInput=value=>Object.fromEntries(['analysisRequestId','bindingDigest','sourceRevision','intentDigest','findingsDigest','range','classification','reason','findingCodes','defectReviewId','support']
  .filter(key=>value&&Object.hasOwn(value,key)).map(key=>[key,value[key]]));

/** Server-derived immutable pins. A finding is an auxiliary suspicion, not a
 * proved defect or a listening result. The finding digest includes the complete
 * returned list, rather than a client-selected favorable subset. */
export function directorAudioInvestigationPins(binding,analysis){
  const pins={analysisRequestId:binding?.requestId,bindingDigest:binding?.bindingDigest,sourceRevision:binding?.sourceRevision,
    range:copy(binding?.range),intentDigest:digest(binding?.intent??null),findingsDigest:digest(analysis?.findings||[])};
  if(!uuid.safeParse(pins.analysisRequestId).success||![pins.bindingDigest,pins.sourceRevision].every(value=>hash.safeParse(value).success)
    ||!range.safeParse(pins.range).success)throw failure('analysis','invalid-retained-pins');
  return {...pins,findingCodes:suspected(analysis).map(item=>item.code)};
}
function assertCurrentAnalysis(binding,analysis){
  if(analysis?.status!=='complete'||analysis.requestId!==binding?.requestId||analysis.bindingDigest!==binding.bindingDigest
    ||analysis.sourceRevision!==binding.sourceRevision||!same(analysis.range,binding.range)||!same(analysis.source,binding.source)
    ||!same(analysis.intent,binding.intent)||analysis.currentBasis===false||analysis.historical===true)
    throw failure('analysis','current-complete-exact-analysis-required');
}

/** Reference ownership/issuance/current source and negative-review validity are
 * checked by existing Film owner callbacks. This validator never reads media,
 * executes ASR, chooses repairs or claims that an explanation is true. */
export async function validateDirectorAudioInvestigation({binding,analysis,input,actorKey,validateSupport,validateDefectReview,hasUnresolvedDefect}={}){
  const parsed=directorAudioInvestigationSchema.safeParse(input);if(!parsed.success)throw failure('input','invalid-investigation-shape',400);
  const value=parsed.data,pins=directorAudioInvestigationPins(binding,analysis);assertCurrentAnalysis(binding,analysis);
  if(!hash.safeParse(actorKey).success||binding.actorKey!==actorKey)throw failure('actor','original-analysis-actor-required',403);
  if(!pins.findingCodes.length)throw failure('findingCodes','no-suspected-findings');
  for(const field of ['analysisRequestId','bindingDigest','sourceRevision','intentDigest','findingsDigest','range'])
    if(!same(value[field],pins[field]))throw failure(field,'current-analysis-pins-mismatch');
  if(!same([...value.findingCodes].sort(),[...pins.findingCodes].sort()))throw failure('findingCodes','all-current-suspicions-required');
  if(promptRisk(analysis)&&value.classification==='unverifiable'&&!specificSupport(value))
    throw failure('support','prompt-spoken-direction-needs-specific-support');
  const existingDefect=typeof hasUnresolvedDefect==='function'?await hasUnresolvedDefect({binding,analysis}):hasUnresolvedDefect;
  if(value.classification!=='actual-defect'&&existingDefect!==false)throw failure('classification',existingDefect===true?'existing-defect-cannot-be-dismissed':'existing-defect-state-required');
  const context={binding,analysis,pins:copy(pins),classification:value.classification,actorKey};
  if(value.classification==='actual-defect'&&(typeof validateDefectReview!=='function'||await validateDefectReview(value.defectReviewId,context)!==true))
    throw failure('defectReviewId','exact-applicable-negative-review-required');
  for(const ref of value.support){
    if(ref.kind==='capability-limit')continue;
    if(ref.kind==='analysis-crosscheck'&&ref.analysisRequestId===binding.requestId)throw failure('support','independent-analysis-required');
    if(typeof validateSupport!=='function'||await validateSupport(copy(ref),context)!==true)throw failure('support','exact-owner-verified-reference-required');
  }
  return {schemaVersion:1,kind:'asr-finding-investigation',...copy(value),...copy(pins),actorKey,
    target:copy(binding.target),source:copy(binding.source),modelId:binding.modelId,inputHash:binding.input?.sha256||null,
    referencesVerified:true,scope:'Classification of pinned ASR suspicions, not direct perception, creative pass, repair execution or acceptance.',...noPass};
}

/** Read-only current-work summary over the existing bounded Film history. Only
 * an owner-proved existing repair resolution can settle an actual defect. */
export function directorAudioInvestigationSummary({binding,analysis,records=[],actorKey,defectResolution}={}){
  const pins=directorAudioInvestigationPins(binding,analysis),actionablePromptRisk=promptRisk(analysis),base={schemaVersion:1,...copy(pins),...noPass,
    argumentTemplate:{...copy(pins)},classificationOptions:['actual-defect','transcription-error','unverifiable'],
    history:{total:records.length,matching:0,returned:0,truncated:false},supportedLimitCodes:[...DIRECTOR_AUDIO_INVESTIGATION_LIMIT_CODES],
    needsInvestigation:false,repairRequired:false,currentRecord:null,actionablePromptRisk,specificSupportRequired:actionablePromptRisk,
    instruction:actionablePromptRisk
      ? 'The retained ASR either overlaps non-vocal prompt directions or accompanies a known forwarded planning block with no planned voice. This is a source-specific input-risk clue, not confirmed speech. Compare exact counterevidence or preserve an uncertain observation and compare supported targeted corrections using existing repair-choice guidance. Generic hearing limitations alone do not settle it. A corrective preview or new candidate does not require first proving speech or passing the old source; preserve the old analysis and reassess only the changed source. Do not repeat ASR merely to obtain favorable text.'
      : 'Investigate the exact current suspicious findings. An ASR transcript and a disposition explanation are not proof of listening. Never repeat ASR merely to obtain a favorable result.'};
  if(records.length>128)return {...base,status:'history-capacity-exceeded',blockedReason:'preserve-bounded-investigation-history',needsInvestigation:true};
  try{assertCurrentAnalysis(binding,analysis);}catch{return {...base,status:analysis?.status==='complete'?'historical-analysis':'analysis-not-complete'};}
  if(!pins.findingCodes.length)return {...base,status:'no-suspected-findings'};
  const matching=records.filter(record=>record?.referencesVerified===true&&record.kind==='asr-finding-investigation'&&directorAudioInvestigationSchema.safeParse(recordInput(record)).success
    &&(!actorKey||record.actorKey===actorKey)&&same(record.findingCodes.slice().sort(),pins.findingCodes.slice().sort())
    &&['analysisRequestId','bindingDigest','sourceRevision','intentDigest','findingsDigest','range'].every(field=>same(record[field],pins[field]))
    &&(!actionablePromptRisk||record.classification!=='unverifiable'||specificSupport(record)));
  const history={total:records.length,matching:matching.length,returned:matching.length?1:0,truncated:matching.length>1};
  const resolved=record=>{try{return typeof defectResolution==='function'&&defectResolution(record.defectReviewId,record)===true;}catch{return false;}};
  const unresolved=matching.filter(record=>record.classification==='actual-defect'&&!resolved(record));
  if(unresolved.length)return {...base,history,status:'repair-required',repairRequired:true,currentRecord:copy(unresolved.at(-1)),
    instruction:'Preserve the exact negative judgment. Compare repair alternatives, execute the affected correction and confirm its current result through existing repair/Film review contracts before resolving it.'};
  const latest=matching.at(-1);
  if(!latest)return {...base,history,status:'investigation-required',needsInvestigation:true};
  return {...base,history,status:latest.classification==='actual-defect'?'defect-resolved-with-observation-limits':'investigated-with-observation-limits',currentRecord:copy(latest),
    instruction:'This suspicion has a current recorded disposition. Preserve its scope and all unverified listening/creative observations; neither a model limitation nor an ASR-error explanation supplies a pass.'};
}
