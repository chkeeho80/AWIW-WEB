import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const nodes=['LoadBackgroundRemovalModel','RemoveBackground','InvertMask','JoinImageWithAlpha'];
export function imageCutoutWorkflow({image,model='birefnet.safetensors'}) {
  return {
    '1':{class_type:'LoadImage',inputs:{image}},
    '2':{class_type:'LoadBackgroundRemovalModel',inputs:{bg_removal_name:model}},
    '3':{class_type:'RemoveBackground',inputs:{image:['1',0],bg_removal_model:['2',0]}},
    '4':{class_type:'InvertMask',inputs:{mask:['3',0]}},
    '5':{class_type:'JoinImageWithAlpha',inputs:{image:['1',0],alpha:['4',0]}},
    '6':{class_type:'PreviewImage',inputs:{images:['5',0]}}
  };
}

export function videoCutoutWorkflow({video,model='birefnet.safetensors'}) {
  return {
    '1':{class_type:'LoadVideo',inputs:{file:video}},
    '2':{class_type:'GetVideoComponents',inputs:{video:['1',0]}},
    '3':{class_type:'LoadBackgroundRemovalModel',inputs:{bg_removal_name:model}},
    '4':{class_type:'RemoveBackground',inputs:{image:['2',0],bg_removal_model:['3',0]}},
    '5':{class_type:'InvertMask',inputs:{mask:['4',0]}},
    '6':{class_type:'JoinImageWithAlpha',inputs:{image:['2',0],alpha:['5',0]}},
    '7':{class_type:'PreviewImage',inputs:{images:['6',0]}}
  };
}

// Lift the subject of a picture off its background with ComfyUI's own background-removal nodes, through the same
// registered environment, transport and tracked job admission as generation. One picture at a time; the result is a
// preview in ComfyUI's temp folder, read back at once (nothing is added to the output folder).
export function createComfyImageCutout({getEnvironment,request,submit,refreshHistory,wait=delay,timeoutMs=150000}={}){
  let line=Promise.resolve();
  async function capabilities(environmentId){
    if(!environmentId)return {available:false,reason:'Choose a ComfyUI execution environment to cut a picture out.'};
    try{
      const item=getEnvironment(environmentId);
      const schemas=await Promise.all(nodes.map(name=>request(item,'object_info/'+name)));
      if(schemas.some((value,index)=>!value?.[nodes[index]]))return {available:false,reason:'This ComfyUI environment does not provide the background removal nodes.'};
      // (The list of models: an array in the first slot on older ComfyUI, `options` beside "COMBO" on newer.)
      const slot=schemas[0].LoadBackgroundRemovalModel.input?.required?.bg_removal_name,models=Array.isArray(slot?.[0])?slot[0]:Array.isArray(slot?.[1]?.options)?slot[1].options:[];
      const model=models.find(name=>/birefnet/i.test(String(name)))||models[0]||'';
      if(!model)return {available:false,reason:'This ComfyUI environment has no background removal model.'};
      return {available:true,model};
    }catch{return {available:false,reason:'Start the selected ComfyUI environment to cut a picture out.'};}
  }
  async function run(environmentId,{buffer,key='',signal}={}){
    if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>64*1024*1024)throw fail(413,'The picture to cut out must be a PNG image smaller than 64 MiB.');
    let promptId,item;
    try{
      signal?.throwIfAborted();const capability=await capabilities(environmentId);if(!capability.available)throw fail(503,capability.reason);
      item=getEnvironment(environmentId);const formData=new FormData();
      formData.set('image',new Blob([buffer],{type:'image/png'}),'AWIW-cut-'+createHash('sha256').update(String(key)||buffer).digest('hex').slice(0,20)+'.png');formData.set('subfolder','awiw_cutout');formData.set('overwrite','true');
      const uploaded=await request(item,'upload/image',{method:'POST',formData,signal});
      if(typeof uploaded?.name!=='string'||!uploaded.name||/[\\/\x00-\x1f]/.test(uploaded.name)||uploaded.name.includes('..')||typeof uploaded.subfolder!=='string'||uploaded.subfolder.split(/[\\/]/).some(part=>part==='..'))throw fail(502,'ComfyUI returned an invalid uploaded image.');
      const graph=imageCutoutWorkflow({image:(uploaded.subfolder?uploaded.subfolder+'/':'')+uploaded.name,model:capability.model});
      const submitted=await submit(item,{name:'Picture cut-out',workflow:graph});promptId=submitted.prompt_id||submitted.promptId;
      if(typeof promptId!=='string'||!promptId)throw fail(502,'ComfyUI did not confirm the cut-out. Check its queue before trying again.');
      const started=Date.now();let record;
      while(Date.now()-started<timeoutMs){
        signal?.throwIfAborted();const history=await request(item,'history/'+encodeURIComponent(promptId),{signal});record=history?.[promptId];
        if(record?.status?.status_str==='error')throw fail(422,'ComfyUI could not cut the picture out. '+String(record.status.messages?.find(row=>row[0]==='execution_error')?.[1]?.exception_message||'Check the ComfyUI output log.').slice(0,500));
        if(record?.status?.completed)break;
        await wait(500,undefined,{signal});
      }
      if(!record?.status?.completed)throw fail(504,'The cut-out is still in the ComfyUI queue.');
      const file=record.outputs?.['6']?.images?.[0];
      if(!file||typeof file.filename!=='string'||/[\\/\x00-\x1f]/.test(file.filename)||file.type!=='temp'||String(file.subfolder||'').split(/[\\/]/).some(part=>part==='..'))throw fail(502,'ComfyUI did not return the cut-out picture.');
      const output=await request(item,'view?'+new URLSearchParams({filename:file.filename,subfolder:file.subfolder||'',type:'temp'}),{binary:true,maxBytes:64*1024*1024,signal});
      return {buffer:output.buffer,promptId,environmentId,model:capability.model};
    }finally{if(promptId&&item)await refreshHistory?.(item,promptId).catch(()=>{});}
  }
  // The same for every frame of a short video in one run: the frames come back as PNGs with transparency, in order.
  async function runVideo(environmentId,{buffer,key='',signal}={}){
    if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>256*1024*1024)throw fail(413,'The video to cut out must be smaller than 256 MiB.');
    let promptId,item;
    try{
      const capability=await capabilities(environmentId);if(!capability.available)throw fail(503,capability.reason);
      item=getEnvironment(environmentId);const formData=new FormData();
      formData.set('image',new Blob([buffer],{type:'video/mp4'}),'AWIW-cut-'+createHash('sha256').update(String(key)||buffer).digest('hex').slice(0,20)+'.mp4');formData.set('subfolder','awiw_cutout');formData.set('overwrite','true');
      const uploaded=await request(item,'upload/image',{method:'POST',formData,signal});
      if(typeof uploaded?.name!=='string'||!uploaded.name||/[\\/\x00-\x1f]/.test(uploaded.name)||uploaded.name.includes('..')||typeof uploaded.subfolder!=='string'||uploaded.subfolder.split(/[\\/]/).some(part=>part==='..'))throw fail(502,'ComfyUI returned an invalid uploaded video.');
      const graph=videoCutoutWorkflow({video:(uploaded.subfolder?uploaded.subfolder+'/':'')+uploaded.name,model:capability.model});
      const submitted=await submit(item,{name:'Video cut-out',workflow:graph});promptId=submitted.prompt_id||submitted.promptId;
      if(typeof promptId!=='string'||!promptId)throw fail(502,'ComfyUI did not confirm the cut-out. Check its queue before trying again.');
      const started=Date.now();let record;
      while(Date.now()-started<Math.max(timeoutMs,600000)){
        signal?.throwIfAborted();const history=await request(item,'history/'+encodeURIComponent(promptId),{signal});record=history?.[promptId];
        if(record?.status?.status_str==='error')throw fail(422,'ComfyUI could not cut the video out. '+String(record.status.messages?.find(row=>row[0]==='execution_error')?.[1]?.exception_message||'Check the ComfyUI output log.').slice(0,500));
        if(record?.status?.completed)break;
        await wait(1000,undefined,{signal});
      }
      if(!record?.status?.completed)throw fail(504,'The cut-out is still in the ComfyUI queue.');
      const files=record.outputs?.['7']?.images;if(!Array.isArray(files)||!files.length||files.length>2000)throw fail(502,'ComfyUI did not return the cut frames.');
      const frames=[];
      for(const file of files){
        if(!file||typeof file.filename!=='string'||/[\\/\x00-\x1f]/.test(file.filename)||file.type!=='temp'||String(file.subfolder||'').split(/[\\/]/).some(part=>part==='..'))throw fail(502,'ComfyUI did not return the cut frames.');
        frames.push((await request(item,'view?'+new URLSearchParams({filename:file.filename,subfolder:file.subfolder||'',type:'temp'}),{binary:true,maxBytes:64*1024*1024,signal})).buffer);
      }
      return {frames,promptId,environmentId,model:capability.model};
    }finally{if(promptId&&item)await refreshHistory?.(item,promptId).catch(()=>{});}
  }
  const cutVideo=(environmentId,options)=>{const next=line.then(()=>runVideo(environmentId,options));line=next.catch(()=>{});return next;};
  const cut=(environmentId,options)=>{const next=line.then(()=>run(environmentId,options));line=next.catch(()=>{});return next;};
  return {capabilities,cut,cutVideo};
}
