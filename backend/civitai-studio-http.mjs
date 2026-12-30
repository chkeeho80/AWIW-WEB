import { fail } from './civitai-studio-validation.mjs';
import {createStudioMcpHttpHandler} from './civitai-studio-mcp-http.mjs';

const ROOT='/api/civitai/studio';
export function createStudioHttpHandler(operations){
 const summary=createStudioMcpHttpHandler(operations);
 return async function handle({method,path,query=new URLSearchParams(),body={},signal}){
  if(!new RegExp('^'+ROOT+'(?:/|$)').test(path))return null;
  query=query instanceof URLSearchParams?query:new URLSearchParams(query);
  // Bounded and without words of the person: the screen and an AI are answered alike.
  if(path===ROOT+'/published'&&method==='POST')return {status:200,data:await operations.checkPublished({},{signal})};
  if(query.has('view'))return summary({method,path,query,body,signal});
  const get=method==='GET'||method==='HEAD',options={signal};
  const call=async(name,input=body,status=200)=>({status,data:await operations[name](input,options)});
  if(path===ROOT+'/drafts'){
   if(get)return call('listDrafts',{});
   if(method==='POST')return call('createDraft',body,201);
  }
  const draft=path.match(/^\/api\/civitai\/studio\/drafts\/([^/]+)(?:\/(images|cover|attachments|review|submit|duplicate|recover|not-there|export))?$/);
  if(draft){
   const input={...body,draftId:draft[1]},action=draft[2];
   if(get&&!action)return call('getDraft',input);
   if(get&&action==='export')return call('exportDraft',input);
   if(method==='POST'&&!action)return call('saveDraft',input);
   if(method==='DELETE'&&!action)return call('removeDraft',input);
   const actions={images:'addDraftImages',cover:'setArticleCover',attachments:'addDraftAttachment',review:'reviewDraft',submit:'submitDraft',duplicate:'duplicateDraft',recover:'recoverDraft','not-there':'notThereDraft'};
   if(method==='POST'&&actions[action])return call(actions[action],input,['attachments','duplicate'].includes(action)?201:200);
  }
  const asset=path.match(/^\/api\/civitai\/studio\/assets\/([^/]+)$/);
  if(asset){
   const input={assetId:asset[1]};
   if(get)return {file:await operations.openAttachment(input,options)};
   if(method==='DELETE')return call('removeAttachment',input);
  }
  if(path===ROOT+'/categories'){
   if(get)return call('listCategories',{});
   if(method==='POST')return call('refreshCategories',{});
  }
  if(path===ROOT+'/templates'){
   if(get)return call('listTemplates',{});
   if(method==='POST')return call('saveTemplate',body,201);
  }
  if(path===ROOT+'/import'&&method==='POST')return call('importDraft',body,201);
  const params=query instanceof URLSearchParams?query:new URLSearchParams(query);
  if(path===ROOT+'/resources'&&get)return call('listResources',Object.fromEntries(params));
  if(path===ROOT+'/resource-profile'&&get)return call('getResourceProfile',{});
  if(path===ROOT+'/resource-profile'&&method==='POST')return call('saveResourceProfile');
  if(path===ROOT+'/resource-previews'&&get)return call('readResourcePreviews',{ids:params.get('ids')||''});
  const resource=path.match(/^\/api\/civitai\/studio\/resources\/([1-9]\d*)\/(selected|favorite)$/);
  if(resource&&method==='POST')return call(resource[2]==='selected'?'selectResource':'setResourceFavorite',{...body,versionId:resource[1]});
  throw fail(405,'This Studio action is not supported.');
 };
}
