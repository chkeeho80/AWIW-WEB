import * as z from 'zod/v4';
import { identifier, readonlyHints } from './tool-support.mjs';
import { YOUTUBE_APPROVAL_CARD_HTML, YOUTUBE_APPROVAL_CARD_URI } from './youtube-approval-card-ui.mjs';

export const YOUTUBE_APPROVAL_CARD_TOOL_NAMES = Object.freeze([
  'awiw_youtube_approval_probe_prepare','awiw_youtube_approval_probe_get','awiw_youtube_approval_probe_decide',
]);
const states=['pending','approved','denied','expired','stale'];
const capability=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const publicOutput=z.object({data:z.record(z.string(),z.unknown())});
const cleanText=(limit,min=0)=>z.string().min(min).max(limit).refine(value=>value.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value));
const tagsSchema=z.array(cleanText(100,1).refine(value=>Boolean(value.trim()))).max(50).refine(values=>values.join(',').length<=500);
const prepareSchema=z.strictObject({requestId:z.uuid(),assetId:identifier,channelId:z.string().regex(/^UC[A-Za-z0-9_-]{22}$/),title:cleanText(100,1).refine(value=>Boolean(value.trim())&&!/[<>\x00-\x1f\x7f]/.test(value)),description:cleanText(5000).refine(value=>Buffer.byteLength(value)<=5000&&!/[<>]/.test(value)).optional(),tags:tagsSchema.optional()});
const reviewedInputSchema=prepareSchema.omit({requestId:true}).extend({privacyStatus:z.literal('private'),categoryId:z.string().regex(/^\d{1,6}$/).optional(),madeForKids:z.boolean().optional(),syntheticMedia:z.boolean().optional()});
const channelSchema=z.strictObject({id:cleanText(128).optional(),title:cleanText(200).optional()});
const assetSchema=z.strictObject({assetId:identifier.optional(),filename:cleanText(240).optional(),bytes:z.number().int().min(0).max(32*1024*1024*1024).optional(),mimeType:cleanText(100).optional(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/).optional()});
const getSchema=z.strictObject({probeId:z.uuid()});
const decideSchema=z.strictObject({probeId:z.uuid(),capability,decision:z.enum(['approve','deny'])});
const signalOf=ctx=>ctx?.mcpReq?.signal??ctx?.signal;
const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>value?.[key]!==undefined).map(key=>[key,value[key]]));

// Deliberately rebuild public data: no capability, private binding, path or
// unexpected bridge field can enter content/structuredContent/error output.
function publicProbe(value) {
  if(!value||!z.uuid().safeParse(value.probeId).success||!z.uuid().safeParse(value.requestId).success
    ||!states.includes(value.status)||value.uploadExecuted!==false||typeof value.reviewDigest!=='string'||!/^[a-f0-9]{64}$/.test(value.reviewDigest)
    ||typeof value.expiresAt!=='string'||!Number.isFinite(Date.parse(value.expiresAt))
    ||value.createdAt!==undefined&&(typeof value.createdAt!=='string'||!Number.isFinite(Date.parse(value.createdAt)))
    ||value.review?.input?.privacyStatus!=='private')throw new Error('Invalid approval probe');
  const input=value.review.input,channel=value.review.target?.channel,asset=value.review.asset;
  const cleanInput=reviewedInputSchema.parse({...pick(input,['assetId','channelId','title','description','tags','categoryId','madeForKids','syntheticMedia']),privacyStatus:'private'});
  return {...pick(value,['probeId','requestId','status','createdAt','expiresAt','reviewDigest']),uploadExecuted:false,
    review:{input:cleanInput,target:{channel:channelSchema.parse(pick(channel,['id','title']))},asset:assetSchema.parse(pick(asset,['assetId','filename','bytes','mimeType','fingerprint']))}};
}
const envelope=(data,hidden)=>({content:[{type:'text',text:JSON.stringify({data})}],structuredContent:{data},...(hidden?{_meta:{awiwYouTubeApproval:hidden}}:{})});
const safeError=()=>{const error={code:'youtube_approval_probe_unavailable',message:'The approval-flow test could not be completed. No upload was executed. Refresh the same test card or prepare a new test if it expired.'};return {isError:true,content:[{type:'text',text:JSON.stringify({error})}],structuredContent:{error}};};

// The caller installs these direct tools only on an authenticated managed
// ChatGPT full-app connection. The private bridge chooses authentication;
// no tool argument, client name or UI message can supply a principal.
export function registerYouTubeApprovalCardTools(server,bridge) {
  if(typeof bridge?.request!=='function')throw new TypeError('Use the private YouTube approval probe bridge.');
  const registrations=[];
  const register=(name,definition,callback)=>{server.registerTool(name,definition,callback);registrations.push({name,definition});};
  server.registerResource('awiw-youtube-approval-probe',YOUTUBE_APPROVAL_CARD_URI,{mimeType:'text/html;profile=mcp-app',description:'YouTube approval-flow test only. It never uploads a video.'},async()=>({contents:[{uri:YOUTUBE_APPROVAL_CARD_URI,mimeType:'text/html;profile=mcp-app',text:YOUTUBE_APPROVAL_CARD_HTML,
    _meta:{ui:{prefersBorder:true,csp:{connectDomains:[],resourceDomains:[]}},'openai/ui':{availableDisplayModes:['inline']},'openai/widgetCSP':{connect_domains:[],resource_domains:[]},'openai/widgetPrefersBorder':true,'openai/widgetDescription':'승인 흐름 시험 카드입니다. 시험 승인 또는 거절을 누를 수 있지만 실제 영상 업로드는 하지 않습니다.'}}]}));
  const ui={ui:{resourceUri:YOUTUBE_APPROVAL_CARD_URI},'openai/outputTemplate':YOUTUBE_APPROVAL_CARD_URI};
  register(YOUTUBE_APPROVAL_CARD_TOOL_NAMES[0],{title:'YouTube 승인 흐름 시험 · 업로드 안 함',description:'Prepare a mobile ChatGPT approval CARD TEST for one exact registered video and owned channel. NO VIDEO UPLOAD or external mutation occurs, even after approval. The card shows the immutable private-upload review and requires the person to press Test approve or Deny. Do not claim an upload occurred. Keep requestId unchanged after a lost response. This is direct card preparation, not a tool for approving from model arguments.',inputSchema:prepareSchema,outputSchema:publicOutput,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true},_meta:ui},async(input,ctx)=>{
    try{const value=await bridge.request('prepare',prepareSchema.parse(input),{signal:signalOf(ctx)}),data=publicProbe(value);
      const hidden=data.status==='pending'&&capability.safeParse(value.capability).success?{probeId:data.probeId,capability:value.capability}:undefined;
      return envelope(data,hidden);
    }catch{return safeError();}
  });
  register(YOUTUBE_APPROVAL_CARD_TOOL_NAMES[1],{title:'Read YouTube approval test status',description:'Read the same approval-flow test receipt. Approved means the test card was accepted, never that a video was uploaded. Does not create or approve anything and never returns the private card capability.',inputSchema:getSchema,outputSchema:publicOutput,annotations:readonlyHints,_meta:{...ui,'openai/widgetAccessible':true}},async(input,ctx)=>{
    try{return envelope(publicProbe(await bridge.request('status',getSchema.parse(input),{signal:signalOf(ctx)})));}catch{return safeError();}
  });
  register(YOUTUBE_APPROVAL_CARD_TOOL_NAMES[2],{title:'Decide the YouTube approval test card',description:'App UI only: consume one hidden card capability for a trusted user gesture on this exact approval-flow test. Records approve or deny locally; never uploads or modifies YouTube content. Not available to the model or the App gateway.',inputSchema:decideSchema,outputSchema:publicOutput,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']},'openai/widgetAccessible':true,'openai/visibility':'private'}},async(input,ctx)=>{
    try{return envelope(publicProbe(await bridge.request('decide',decideSchema.parse(input),{signal:signalOf(ctx)})));}catch{return safeError();}
  });
  return registrations;
}
