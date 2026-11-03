import * as z from 'zod/v4';
import {createHttpTool} from './tool-support.mjs';
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const requestId=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const base=input=>'/api/ai-influencer/works/'+encodeURIComponent(input.workId)+'/production';
const annotations={readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false};
export function createAppInfluencerTools(http){
  return [
    ['get','Inspect and synchronize an Influencer production','Inspect this exact saved Influencer work’s retained native Video project, run, takes and playable result. Synchronizes verified completed asset receipts and selection into this work only. This may save metadata, never generates or switches browser pages. A technical receipt is not visual/audio verification. Recover the same requestId after a lost reply; do not create another request.',z.strictObject({workId:id}),input=>({path:base(input)})],
    ['generate','Generate this saved Influencer scene','Generate the authoritative saved ai-influencer draft and approved current Character references through the same native Video owner used by the app. First save the work with composer_work_save and read its current revision. Supply a stable lowercase UUID requestId; repeating returns or recovers that retained intent. Preserves original assets and other works. Native approvals and STOP remain authoritative. No model download or browser navigation.',z.strictObject({workId:id,revision:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),requestId}),input=>({method:'POST',path:base(input)+'/generate',body:{revision:input.revision,requestId:input.requestId}})],
    ['stop','Stop one retained Influencer request','Stop only this work’s current matching requestId through its existing native Video project. A stale request cannot stop a newer run. Keeps completed takes, source references and saved assets.',z.strictObject({workId:id,requestId}),input=>({method:'POST',path:base(input)+'/stop',body:{requestId:input.requestId}})],
    ['select','Select an existing Influencer take','Select one verified completed video asset already owned by this Influencer production. Updates the work result and thumbnail without generating or deleting media. Inspect the actual take before selecting it as the creative result.',z.strictObject({workId:id,assetId:id}),input=>({method:'POST',path:base(input)+'/select',body:{assetId:input.assetId}})],
  ].map(([name,title,description,inputSchema,request])=>createHttpTool(http,{name:'influencer_production_'+name,title,description,inputSchema,request,annotations,appEffect:{domain:'video',action:name==='get'?'synchronize':name,confirmation:'none',summary:title}}));
}
