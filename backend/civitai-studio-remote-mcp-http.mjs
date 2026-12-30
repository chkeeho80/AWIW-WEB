import {ownSentence} from './error-language.mjs';
import {fileTrouble} from './file-trouble.mjs';
import {fail} from './civitai-studio-validation.mjs';
import {studioSubmissionSummary,studioSubmissionReviewSummary} from './civitai-studio-remote-mcp-projections.mjs';

const route=/^\/api\/civitai\/studio\/drafts\/(studio_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/(submission|review|submit|recover)$/;
const positive=value=>Number.isSafeInteger(value)&&value>0;
function fields(value,allowed){if(!value||typeof value!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Reflect.ownKeys(value).some(key=>!allowed.includes(key))||Object.values(Object.getOwnPropertyDescriptors(value)).some(item=>!item.enumerable||!Object.hasOwn(item,'value')))throw fail(400,'Use supported Studio submission fields.');}
const messages={400:'The Studio submission request is invalid.',401:'Configure a Civitai API key before reviewing or submitting.',403:'The Civitai credential does not permit this operation.',404:'The selected local Studio draft was not found.',405:'Use a supported Studio submission method.',409:'The review, account or submission state changed. Read the current status before continuing.',429:'Civitai limited this request. Read the current submission status before trying again.',499:'The Studio request was cancelled.',502:'Civitai could not confirm the exact unpublished submission or the saved summary is invalid.',503:'The Studio service or Civitai is unavailable.',504:'The Civitai request timed out. Read the current submission status before continuing.'};
const summary=async draft=>{const reason=await ownSentence(draft.error);return{...studioSubmissionSummary(draft),...(reason?{reason}:{})};};
export function createStudioRemoteMcpHttpHandler(operations){
 return async function handle({method,path,body={},query,signal}){
  const matched=route.exec(path);if(!matched)return null;
  try{
   let view;for(const[key,value]of query){if(key!=='view'||view!==undefined)throw fail(400,messages[400]);view=value;}if(view!=='summary')throw fail(400,messages[400]);
   const draftId=matched[1],action=matched[2],options={signal},read=async()=>summary(await operations.getDraft({draftId,view:'submission'},options));
   if(action==='submission'&&method==='GET'){fields(body,[]);return{data:await read()};}
   if(method!=='POST'||action==='submission')throw fail(405,messages[405]);
   fields(body,action==='review'?['revision']:action==='submit'?['revision','nonce','payloadDigest']:['revision','remoteId']);if(!positive(body.revision))throw fail(400,messages[400]);
   if(action==='submit'&&(typeof body.nonce!=='string'||body.nonce.length!==48||!/^[a-f0-9]{48}$/.test(body.nonce)||typeof body.payloadDigest!=='string'||body.payloadDigest.length!==64||!/^[a-f0-9]{64}$/.test(body.payloadDigest))||action==='recover'&&!positive(body.remoteId))throw fail(400,messages[400]);
   const input={...body,draftId,view:'summary'};
   if(action==='review')return{data:studioSubmissionReviewSummary(await operations.reviewDraft(input,options),draftId)};
   await operations[action==='submit'?'submitDraft':'recoverDraft'](input,options);
   // An admitted submit owns its lifecycle even when its caller disconnects.
   return{data:await summary(await operations.getDraft({draftId,view:'submission'},action==='submit'?{}:options))};
  }catch(error){const file=error.statusCode?null:fileTrouble(error),code=error.statusCode||file?.status,status=Object.hasOwn(messages,code)?code:502;throw fail(status,file?.message||await ownSentence(error.message)||messages[status]);}
 };
}
