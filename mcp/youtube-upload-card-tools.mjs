import { youtubeCardToolError } from './youtube-card-errors.mjs';
import * as z from 'zod/v4';
import { uploadPublishAt, reviewedPublishAt } from './youtube-scheduling.mjs';
import { identifier, readonlyHints } from './tool-support.mjs';
import { YOUTUBE_UPLOAD_CARD_HTML,YOUTUBE_UPLOAD_CARD_URI } from './youtube-upload-card-ui.mjs';
import { publicYouTubeCardProcessing } from './youtube-processing-card.mjs';

export const YOUTUBE_UPLOAD_CARD_TOOL_NAMES=Object.freeze(['awiw_youtube_private_upload_prepare','awiw_youtube_private_upload_get','awiw_youtube_private_upload_decide']);
const states=['pending','denied','expired','stale','dispatching','queued','running','complete','failed','uncertain'];
const jobStates=['queued','running','complete','failed','uncertain'];
const capability=z.string().regex(/^[A-Za-z0-9_-]{43}$/),uuid=z.uuid(),digest=z.string().regex(/^[a-f0-9]{64}$/);
const cleanText=(limit,min=0)=>z.string().min(min).max(limit).refine(value=>value.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value));
const tags=z.array(cleanText(100,1).refine(value=>Boolean(value.trim()))).max(50).refine(value=>value.join(',').length<=500);
const prepareSchema=z.strictObject({requestId:uuid,assetId:identifier,channelId:z.string().regex(/^UC[A-Za-z0-9_-]{22}$/),title:cleanText(100,1).refine(value=>Boolean(value.trim())&&!/[<>\x00-\x1f\x7f]/.test(value)),description:cleanText(5000).refine(value=>Buffer.byteLength(value)<=5000&&!/[<>]/.test(value)).optional(),tags:tags.optional(),publishAt:uploadPublishAt,madeForKids:z.boolean().optional(),syntheticMedia:z.boolean().optional().describe('AI use (AI 사용 / altered or synthetic content). syntheticMedia true = Yes, false = No; omission sends no declaration for uploads and preserves the current value on edits. Maps to YouTube status.containsSyntheticMedia. Carry the person\'s choice without inventing or coercing a value.')});
const reviewSchema=prepareSchema.omit({requestId:true}).extend({privacyStatus:z.literal('private'),categoryId:z.string().regex(/^\d{1,6}$/).optional(),madeForKids:z.boolean().optional(),syntheticMedia:z.boolean().optional()});
const getSchema=z.strictObject({cardId:uuid}),decideSchema=z.strictObject({cardId:uuid,capability,decision:z.enum(['approve','deny']),reviewedPublishAt});
const channelSchema=z.strictObject({id:cleanText(128).optional(),title:cleanText(200).optional()});
const bytes=z.number().int().min(0).max(32*1024*1024*1024);
const assetSchema=z.strictObject({assetId:identifier.optional(),filename:cleanText(240).optional(),bytes:bytes.optional(),mimeType:cleanText(100).optional(),fingerprint:digest.optional()});
const date=z.string().max(40).refine(value=>Number.isFinite(Date.parse(value)));
const videoId=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const publicOutput=z.object({data:z.record(z.string(),z.unknown())});
const signalOf=ctx=>ctx?.mcpReq?.signal??ctx?.signal;
const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>value?.[key]!==undefined).map(key=>[key,value[key]]));
const watchUrl=id=>'https://www.youtube.com/watch?v='+encodeURIComponent(id);
function publicCard(value) {
  if(!value||!uuid.safeParse(value.cardId).success||!uuid.safeParse(value.requestId).success||value.operationId!==value.cardId
    ||!states.includes(value.status)||!digest.safeParse(value.reviewDigest).success||!date.safeParse(value.createdAt).success||!date.safeParse(value.expiresAt).success
    ||typeof value.uploadExecuted!=='boolean'||value.uploadExecuted!==(value.status==='complete')||value.review?.input?.privacyStatus!=='private')throw new Error('Invalid private-upload card');
  const review=value.review,input=reviewSchema.parse(pick(review.input,['assetId','channelId','title','description','tags','privacyStatus','categoryId','madeForKids','syntheticMedia','publishAt']));
  const output={...pick(value,['cardId','requestId','operationId','status','createdAt','expiresAt','reviewDigest','uploadExecuted']),review:{input,target:{channel:channelSchema.parse(pick(review.target?.channel,['id','title']))},asset:assetSchema.parse(pick(review.asset,['assetId','filename','bytes','mimeType','fingerprint']))}};
  if(value.decision!==undefined)output.decision=z.enum(['approve','deny']).parse(value.decision);
  if(value.decidedAt!==undefined)output.decidedAt=date.parse(value.decidedAt);
  if(value.jobId!==undefined)output.jobId=uuid.parse(value.jobId);
  if(value.uploadStatus!==undefined)output.uploadStatus=z.enum(jobStates).parse(value.uploadStatus);
  if(value.job!==undefined){const job=z.strictObject({jobId:uuid,status:z.enum(jobStates),phase:cleanText(80).optional(),bytesSent:bytes.optional(),totalBytes:bytes.optional(),videoId:videoId.optional(),publishAt:date.optional(),errorCode:z.string().regex(/^[a-z][a-z0-9_]{0,99}$/).optional()}).parse(pick(value.job,['jobId','status','phase','bytesSent','totalBytes','videoId','publishAt','errorCode']));
    if(output.jobId&&job.jobId!==output.jobId||job.bytesSent!==undefined&&job.totalBytes!==undefined&&job.bytesSent>job.totalBytes)throw new Error('Invalid upload job');
    output.job={...job,...(value.status==='complete'&&job.videoId?{url:watchUrl(job.videoId)}:{})};
  }
  if(value.videoId!==undefined){if(value.status!=='complete')throw new Error('Unconfirmed video identity');output.videoId=videoId.parse(value.videoId);}
  if(value.status==='complete'){
    const completedVideo=videoId.parse(output.videoId??output.job?.videoId);
    if(!output.jobId||!output.job||output.job.publishAt!==input.publishAt||output.job.status!=='complete'||output.job.videoId&&output.job.videoId!==completedVideo)throw new Error('Unconfirmed upload completion');
    output.videoId=completedVideo;output.url=watchUrl(completedVideo);
    const processing=publicYouTubeCardProcessing(value.processing,completedVideo);if(processing)output.processing=processing;
  }
  return output;
}
const envelope=(data,hidden)=>({content:[{type:'text',text:JSON.stringify({data})}],structuredContent:{data},...(hidden?{_meta:{awiwYouTubePrivateUpload:hidden}}:{})});

export const youtubePrivateUploadPrepareDefinition = {
  title: "Prepare a private or scheduled YouTube upload card",
  description: "Prepare an approval card for one registered AWIW video and owned channel. Uploads start PRIVATE. For scheduled publishing (유튜브 비공개 업로드 예약 공개, 예약공개), top-level publishAt sets YouTube status.publishAt. The card shows the exact public release time in KST before anyone approves. For an existing video use the channel-change card if available. AI use (AI 사용 / altered or synthetic content) uses optional boolean syntheticMedia mapped to YouTube status.containsSyntheticMedia: true = Yes, false = No, omit for no declaration. Audience is independent: madeForKids true declares child-directed content, false declares not made for kids; omit for no declaration. Carry the person’s explicit choices. Preparation does not upload. Only the person pressing the card’s approval button can enqueue the upload. Reuse requestId after a lost reply and read the same card/job. Never approve via model arguments or repeat an uncertain upload.",
  inputSchema: prepareSchema,
  outputSchema: publicOutput,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
};

// Registration is restricted by the caller to authenticated managed ChatGPT
// full-app traffic. The bridge binds its own principal and native execution
// proof; neither is supplied through a model argument or the card document.
export function registerYouTubeUploadCardTools(server,bridge) {
  if(typeof bridge?.request!=='function')throw new TypeError('Use the authenticated private-upload card bridge.');
  const registrations=[];
  const register=(name,definition,callback)=>{server.registerTool(name,definition,callback);registrations.push({name,definition});};
  server.registerResource('awiw-youtube-private-upload',YOUTUBE_UPLOAD_CARD_URI,{mimeType:'text/html;profile=mcp-app',description:'Review and explicitly approve one real private YouTube upload.'},async()=>({contents:[{uri:YOUTUBE_UPLOAD_CARD_URI,mimeType:'text/html;profile=mcp-app',text:YOUTUBE_UPLOAD_CARD_HTML,_meta:{ui:{prefersBorder:true,csp:{connectDomains:[],resourceDomains:[]}},'openai/ui':{availableDisplayModes:['inline']},'openai/widgetCSP':{connect_domains:[],resource_domains:[],redirect_domains:['https://www.youtube.com']},'openai/widgetPrefersBorder':true,'openai/widgetDescription':'실제 YouTube 비공개 업로드 승인 카드입니다. 파일·채널·제목을 확인한 뒤 사람이 업로드 승인 버튼을 눌러야 전송합니다.'}}]}));
  const ui={ui:{resourceUri:YOUTUBE_UPLOAD_CARD_URI},'openai/outputTemplate':YOUTUBE_UPLOAD_CARD_URI};
  register(YOUTUBE_UPLOAD_CARD_TOOL_NAMES[0], { ...youtubePrivateUploadPrepareDefinition, _meta: ui },async(input,ctx)=>{let stage='input-validation',parsed;
    try{parsed=prepareSchema.parse(input);stage='request';const value=await bridge.request('prepare',parsed,{signal:signalOf(ctx)});stage='response-validation';const data=publicCard(value),hidden=data.status==='pending'&&capability.safeParse(value.capability).success?{cardId:data.cardId,capability:value.capability}:undefined;return envelope(data,hidden);}catch(error){return youtubeCardToolError(error,{kind:'private',operation:'prepare',stage,input:parsed??input});}
  });
  register(YOUTUBE_UPLOAD_CARD_TOOL_NAMES[1],{title:'Read the same private-upload card and job',description:'Read one private-upload card’s retained decision, exact job and actual byte progress. Use the actual cardId returned by prepare, never its requestId. Does not approve, dispatch or retry upload. Only complete with uploadExecuted true confirms success. Failed/uncertain results require checking the same card and YouTube before another upload.',inputSchema:getSchema,outputSchema:publicOutput,annotations:{...readonlyHints,openWorldHint:true},_meta:{...ui,'openai/widgetAccessible':true}},async(input,ctx)=>{let stage='input-validation',parsed;
    try{parsed=getSchema.parse(input);stage='request';const value=await bridge.request('status',parsed,{signal:signalOf(ctx)});stage='response-validation';return envelope(publicCard(value));}catch(error){return youtubeCardToolError(error,{kind:'private',operation:'status',stage,input:parsed??input});}
  });
  register(YOUTUBE_UPLOAD_CARD_TOOL_NAMES[2],{title:'Approve or deny the exact private YouTube upload',description:'App UI only. A trusted user click consumes one hidden card capability. Approve may enqueue ONE REAL PRIVATE YouTube upload using the existing protected worker; deny does not upload. No model-visible approval flag or generic App gateway route can call this decision.',inputSchema:decideSchema,outputSchema:publicOutput,annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:true},_meta:{ui:{visibility:['app']},'openai/widgetAccessible':true,'openai/visibility':'private'}},async(input,ctx)=>{let stage='input-validation',parsed;
    try{parsed=decideSchema.parse(input);stage='request';const value=await bridge.request('decide',parsed,{signal:signalOf(ctx)});stage='response-validation';return envelope(publicCard(value));}catch(error){return youtubeCardToolError(error,{kind:'private',operation:'decide',stage,input:parsed??input});}
  });
  return registrations;
}
