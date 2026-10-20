import { compileRadioWorkflow, compileRadioVoicePreview, inspectRadioCatalog, normalizeRadioSettings, radioOutputPrefix } from './comfy-radio-workflow.mjs';
import { imageOutputLocation } from './comfy-image-service.mjs';
import { preflightVideoOutput } from './comfy-video-output.mjs';
import { captureComfyExecutionBinding, withComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';

const fail = (statusCode,message) => Object.assign(new Error(message),{statusCode});
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function createComfyRadioService({getEnvironment,request,check,submit,listJobs,getJob,listPreviewJobs=async()=>({items:[]}),getPreviewJob,findPreviewJob,audioAssets,validateExecutionBinding}) {
  const pending=new Set(),preparing=new Map(),previewRequests=new Map();let closed=false,closing;
  function run(work,id=null) {
    if(closed)return Promise.reject(fail(503,'Radio generation is shutting down.'));
    if(id!==null)preparing.set(id,(preparing.get(id)||0)+1);
    const promise=Promise.resolve().then(work);pending.add(promise);
    const finish=()=>{pending.delete(promise);if(id!==null){const count=preparing.get(id)-1;if(count)preparing.set(id,count);else preparing.delete(id);}};
    promise.then(finish,finish);return promise;
  }
  async function inspect(id) {
    const environment=getEnvironment(id),connection=await check(environment);
    if(connection.connection!=='connected')throw withComposerHint(fail(409,'Start the selected ComfyUI environment in Launcher.'),{reasonCode:'startEnvironment'});
    const schemas=await request(environment,'object_info');
    if(!plain(schemas))throw withComposerHint(fail(409,'Refresh the connected ComfyUI node catalog.'),{reasonCode:'refreshCatalog'});
    return {environment,connection,schemas};
  }
  async function catalog(id) {
    const {environment,connection,schemas}=await inspect(id),outputLocation=imageOutputLocation(environment,connection);
    return {...inspectRadioCatalog({schemas,connection}),environment:connection,outputLocation,options:{output:outputLocation}};
  }
  async function prepare(id,body={}) {
    if(!plain(body) || !plain(body.settings ?? body))throw fail(400,'Provide Radio generation settings.');
    const binding=await captureComfyExecutionBinding(validateExecutionBinding,id,body.executionBinding);
    const settings=body.settings ?? body,{environment,connection,schemas}=await inspect(id);
    const normalized=normalizeRadioSettings(settings,inspectRadioCatalog({schemas,connection}));
    const beforeMutation=()=>captureComfyExecutionBinding(validateExecutionBinding,id,binding);
    await beforeMutation();
    try {await preflightVideoOutput({prefix:radioOutputPrefix(normalized.folder),location:imageOutputLocation(environment,connection),beforeMutation});} catch(error){error.message=error.message.replace(/video/gi,'radio');throw error;}
    let background;
    if(settings.background) {
      if(!audioAssets)throw fail(409,'The registered audio asset service is unavailable.');
      await captureComfyExecutionBinding(validateExecutionBinding,id,binding);
      background=await audioAssets.stage(settings.background.assetId,environment,connection,{beforeMutation});
    }
    const result=compileRadioWorkflow({settings,schemas,connection,backgroundFile:background?.file,backgroundRevision:background?.revision,backgroundName:background?.filename});
    return withComfyExecutionBinding(result,binding);
  }
  async function generate(id,body={}) {
    const result=await prepare(id,body),name=typeof body.name==='string' && body.name.trim()?body.name.trim().slice(0,160):result.name;
    result.graph.extra.awiw_composer.title=name;
    const submitted=await submit(getEnvironment(id),withComfyExecutionBinding({prompt:result.prompt,graph:result.graph,name,radio:{settings:result.settings,recipeId:result.recipeId}},result.executionBinding));
    return {...submitted,settings:result.settings,graph:result.graph,recipeId:result.recipeId};
  }
  async function preview(id,body) {
    if(!plain(body) || typeof body.requestId!=='string' || !/^[A-Za-z0-9_-]{1,80}$/.test(body.requestId))throw fail(400,'Choose a voice preview request identifier.');
    const key=JSON.stringify([id,body.requestId]);
    if(previewRequests.has(key))return previewRequests.get(key);
    let dispatched=false,confirmed=false;
    const operation=(async()=>{
      const previous=findPreviewJob?await findPreviewJob(id,body.requestId):(await listPreviewJobs(id)).items?.find(job=>job.previewRequestId===body.requestId);
      if(previous)return {job:previous,prompt_id:previous.promptId};
      const binding=await captureComfyExecutionBinding(validateExecutionBinding,id,body.executionBinding);
      const {environment,connection,schemas}=await inspect(id);
      const result=compileRadioVoicePreview({body,schemas,connection});
      await captureComfyExecutionBinding(validateExecutionBinding,id,binding);
      return submit(environment,withComfyExecutionBinding({prompt:result.prompt,graph:result.graph,name:result.name,
        onNativeDispatch:()=>{dispatched=true;},
        radioPreview:{settings:result.settings,recipeId:result.recipeId,requestId:result.requestId}},binding));
    })();
    previewRequests.set(key,operation);
    // An accepted native prompt with a lost acknowledgement must not be sent
    // again by an explicit status retry. Across restarts the common durable
    // execution reservation already requires reconciliation of that owner.
    try{const result=await operation;confirmed=true;return result;}finally{if((confirmed||!dispatched)&&previewRequests.get(key)===operation)previewRequests.delete(key);}
  }
  async function handle({method,path,body={}}) {
    const audition=path.match(/^\/api\/comfy\/environments\/([^/]+)\/radio\/voice-previews(?:\/([^/]+))?$/);
    if(audition){const [,id,promptId]=audition;getEnvironment(id);
      if(method==='POST'&&!promptId){const snapshot=structuredClone(body);return {status:202,data:await run(()=>preview(id,snapshot),id)};}
      if(method==='GET')return {data:await run(()=>promptId?getPreviewJob(id,decodeURIComponent(promptId)):listPreviewJobs(id))};
      throw fail(405,'Use POST to create a voice preview, or GET to read it.');
    }
    const match=path.match(/^\/api\/comfy\/environments\/([^/]+)\/radio\/(catalog|prepare|generate|jobs)(?:\/([^/]+))?$/);
    if(!match)return null;const [,id,action,promptId]=match;getEnvironment(id);
    if(action==='catalog' && method==='GET' && !promptId)return {data:await run(()=>catalog(id))};
    if(action==='prepare' && method==='POST' && !promptId){const snapshot=structuredClone(body);return {data:await run(()=>prepare(id,snapshot),id)};}
    if(action==='generate' && method==='POST' && !promptId){const snapshot=structuredClone(body);return {status:202,data:await run(()=>generate(id,snapshot),id)};}
    if(action==='jobs' && method==='GET')return {data:await run(()=>promptId?getJob(id,decodeURIComponent(promptId)):listJobs(id))};
    throw fail(405,'This Radio action does not support that method.');
  }
  return {catalog:id=>run(()=>catalog(id)),prepare:(id,body)=>{const snapshot=structuredClone(body);return run(()=>prepare(id,snapshot),id);},generate:(id,body)=>{const snapshot=structuredClone(body);return run(()=>generate(id,snapshot),id);},listJobs,getJob,handle,
    isPreparing:id=>id==null?preparing.size>0:preparing.has(id),close(){if(closing)return closing;closed=true;return closing=Promise.allSettled([...pending]).then(()=>{});}};
}
