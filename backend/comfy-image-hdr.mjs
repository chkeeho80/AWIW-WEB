import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { contactLost, readFinished, waitForComfyPrompt, comfyHistoryError } from './job-wait.mjs';
import { uploadEditInput } from './comfy-edit-input.mjs';
import { fail } from './app-error.mjs';

const nodes=['ImageSDRToHDR','ImageColorSpace','SaveImageAdvanced'];
export function imageHdrWorkflow({image,prefix,targetNits=650}) {
  if(typeof targetNits!=='number'||!Number.isFinite(targetNits)||targetNits<100||targetNits>2000)throw fail(400,'HDR peak brightness must be from 100 to 2000 nits.');
  return {
    '1':{class_type:'LoadImage',inputs:{image}},
    '2':{class_type:'ImageSDRToHDR',inputs:{image:['1',0],algorithm:'lottes','algorithm.target_luminance':targetNits}},
    '3':{class_type:'SaveImageAdvanced',inputs:{images:['2',0],filename_prefix:prefix+'/HDR',format:'avif','format.bit_depth':'10-bit YUV420','format.input_color_space':'HDR','format.crf':18,'format.save_mode':'still images'}},
    '4':{class_type:'ImageColorSpace',inputs:{image:['2',0],source:'HDR',destination:'sRGB'}},
    '5':{class_type:'PreviewImage',inputs:{images:['4',0]}}
  };
}

// Use Comfy's shipped conversion and color management, with the same registered
// environment, authenticated transport and tracked job admission as generation.
export function createComfyImageHdr({getEnvironment,request,submit,refreshHistory,cancel,discardOutput,isBusy=()=>false,wait=delay,timeoutMs=180000}={}){
  const active=new Set();
  async function capabilities(environmentId){
    if(!environmentId)return {available:false,reason:'Choose a ComfyUI execution environment for HDR export.'};
    try{
      const item=getEnvironment(environmentId);
      const schemas=await Promise.all(nodes.map(name=>request(item,'object_info/'+name)));
      if(schemas.some((value,index)=>!value?.[nodes[index]]))return {available:false,reason:'This ComfyUI environment does not provide the HDR conversion nodes. Update ComfyUI to 0.41.0 or newer.'};
      const avif=schemas[2].SaveImageAdvanced.input?.required?.format?.[1]?.options?.find(row=>row.key==='avif');
      if(!avif)return {available:false,reason:'This ComfyUI environment does not support HDR AVIF saving.'};
      return {available:true,format:'avif',bitDepth:10,colorSpace:'Rec.2020 HLG',defaultTargetNits:650};
    }catch{return {available:false,reason:'Start the selected ComfyUI environment to use HDR export. Basic editing and PNG saving remain available.'};}
  }
  async function convert(environmentId,{buffer,targetNits=650,executionBinding,signal}={}){
    if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>64*1024*1024)throw fail(413,'The HDR input must be a PNG image smaller than 64 MiB.');
    const graph=imageHdrWorkflow({image:'pending.png',prefix:'pending',targetNits});
    if(active.has(environmentId)||await isBusy(environmentId)||active.has(environmentId))throw fail(409,'Wait for the current ComfyUI operation to finish before HDR export.');
    active.add(environmentId);let promptId,item;const prefix='.awiw-image-previews/hdr-process-'+randomUUID();
    try{
      signal?.throwIfAborted();const capability=await capabilities(environmentId);if(!capability.available)throw fail(503,capability.reason);
      item=getEnvironment(environmentId);graph['1'].inputs.image=await uploadEditInput(request,item,buffer,signal);graph['3'].inputs.filename_prefix=prefix+'/HDR';
      const submitted=await submit(item,{name:'HDR image export',workflow:graph,...(executionBinding?{executionBinding}:{})});promptId=submitted.prompt_id||submitted.promptId;
      if(typeof promptId!=='string'||!promptId)throw fail(502,'ComfyUI did not confirm HDR export. Check its queue before trying again.');
      const record=await waitForComfyPrompt({request,item,promptId,signal,intervalMs:500,timeoutMs,cancel,readErrorsMs:60000,lostContact:contactLost,
        timedOut:()=>fail(504,'HDR export is still in the ComfyUI queue. Check its status before starting another export.'),sleep:(ms,s)=>wait(ms,undefined,s?{signal:s}:undefined)});
      if(comfyHistoryError(record)!==null)throw fail(422,'ComfyUI could not export HDR. '+(comfyHistoryError(record)||'Check the ComfyUI output log.').slice(0,500));
      async function output(node,extension,type,subfolder){
        const file=record.outputs?.[node]?.images?.[0];
        if(!file||typeof file.filename!=='string'||!file.filename.endsWith(extension)||/[\\/\x00-\x1f]/.test(file.filename)||file.type!==type||String(file.subfolder||'').replaceAll('\\','/')!==subfolder)throw fail(502,'ComfyUI did not return the expected HDR image and SDR preview.');
        return (await readFinished(()=>request(item,'view?'+new URLSearchParams({filename:file.filename,subfolder,type}),{binary:true,maxBytes:64*1024*1024,signal}),{signal})).buffer;
      }
      const [hdr,preview]=await Promise.all([output('3','.avif','output',prefix),output('5','.png','temp','')]);
      return {buffer:hdr,preview,promptId,environmentId,targetNits,workflow:graph};
    }finally{if(promptId&&item){await refreshHistory?.(item,promptId).catch(()=>{});await discardOutput?.(item,prefix).catch(()=>{});}active.delete(environmentId);}
  }
  return {capabilities,convert,busy:id=>active.has(id)};
}
