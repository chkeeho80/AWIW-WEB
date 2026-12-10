import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const nodes=['LoadBackgroundRemovalModel','RemoveBackground','InvertMask','JoinImageWithAlpha'];
// (`fine`: the name of a BEN3 model file, to cut with BEN3 at its largest input size instead.)
export function imageCutoutWorkflow({image,model='birefnet.safetensors',fine=''}) {
  return {
    '1':{class_type:'LoadImage',inputs:{image}},
    '2':fine?{class_type:'BEN3ModelLoader',inputs:{model_name:fine,precision:'auto',resolution:'1536'}}:{class_type:'LoadBackgroundRemovalModel',inputs:{bg_removal_name:model}},
    '3':{class_type:'RemoveBackground',inputs:{image:['1',0],bg_removal_model:['2',0]}},
    '4':{class_type:'InvertMask',inputs:{mask:['3',0]}},
    '5':{class_type:'JoinImageWithAlpha',inputs:{image:['1',0],alpha:['4',0]}},
    '6':{class_type:'PreviewImage',inputs:{images:['5',0]}}
  };
}

// With `fine` (the name of a BEN3 model file) the frames are cut by BEN3 at its largest input size instead: it leaves
// nothing between fingers or around hair, where BiRefNet leaves some of the background. BEN3 cannot take a whole
// video as one batch, so the frames go through in groups, and the caller says how many frames there are.
export function videoCutoutWorkflow({video,model='birefnet.safetensors',fine='',frames=0}) {
  if(fine){
    const graph={
      '1':{class_type:'LoadVideo',inputs:{file:video}},
      '2':{class_type:'GetVideoComponents',inputs:{video:['1',0]}},
      '3':{class_type:'BEN3ModelLoader',inputs:{model_name:fine,precision:'auto',resolution:'1536'}}
    };
    for(let at=0,group=0;at<frames;at+=8,group++){
      const id=step=>String(100+group*10+step);
      graph[id(0)]={class_type:'ImageFromBatch',inputs:{image:['2',0],batch_index:at,length:Math.min(8,frames-at)}};
      graph[id(1)]={class_type:'RemoveBackground',inputs:{image:[id(0),0],bg_removal_model:['3',0]}};
      graph[id(2)]={class_type:'InvertMask',inputs:{mask:[id(1),0]}};
      graph[id(3)]={class_type:'JoinImageWithAlpha',inputs:{image:[id(0),0],alpha:[id(2),0]}};
      graph[id(4)]={class_type:'PreviewImage',inputs:{images:[id(3),0]}};
    }
    return graph;
  }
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
      // BEN3 is optional (a custom node and its model file): when both are there, a video can be cut with it.
      let fine='';
      try{
        const extra=(await request(item,'object_info/BEN3ModelLoader'))?.BEN3ModelLoader?.input?.required,names=Array.isArray(extra?.model_name?.[0])?extra.model_name[0]:Array.isArray(extra?.model_name?.[1]?.options)?extra.model_name[1].options:[];
        const batch=await request(item,'object_info/ImageFromBatch');
        if(batch?.ImageFromBatch)fine=String(names.find(name=>/ben3/i.test(String(name)))||'');
      }catch{}
      return {available:true,model,fine};
    }catch{return {available:false,reason:'Start the selected ComfyUI environment to cut a picture out.'};}
  }
  // With `fine` the picture is cut by BEN3 when this ComfyUI has it, and by the usual model when it has not.
  async function run(environmentId,{buffer,key='',signal,fine=false}={}){
    if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>64*1024*1024)throw fail(413,'The picture to cut out must be a PNG image smaller than 64 MiB.');
    let promptId,item;
    try{
      signal?.throwIfAborted();const capability=await capabilities(environmentId);if(!capability.available)throw fail(503,capability.reason);
      item=getEnvironment(environmentId);const formData=new FormData();
      formData.set('image',new Blob([buffer],{type:'image/png'}),'AWIW-cut-'+createHash('sha256').update(String(key)||buffer).digest('hex').slice(0,20)+'.png');formData.set('subfolder','awiw_cutout');formData.set('overwrite','true');
      const uploaded=await request(item,'upload/image',{method:'POST',formData,signal});
      if(typeof uploaded?.name!=='string'||!uploaded.name||/[\\/\x00-\x1f]/.test(uploaded.name)||uploaded.name.includes('..')||typeof uploaded.subfolder!=='string'||uploaded.subfolder.split(/[\\/]/).some(part=>part==='..'))throw fail(502,'ComfyUI returned an invalid uploaded image.');
      const better=fine?capability.fine:'';
      const graph=imageCutoutWorkflow({image:(uploaded.subfolder?uploaded.subfolder+'/':'')+uploaded.name,model:capability.model,fine:better});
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
      return {buffer:output.buffer,promptId,environmentId,model:better||capability.model};
    }finally{if(promptId&&item)await refreshHistory?.(item,promptId).catch(()=>{});}
  }
  // The same for every frame of a short video in one run: the frames come back as PNGs with transparency, in order.
  async function runVideo(environmentId,{buffer,key='',signal,fine=false,frames:count=0}={}){
    if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>256*1024*1024)throw fail(413,'The video to cut out must be smaller than 256 MiB.');
    let promptId,item;
    try{
      const capability=await capabilities(environmentId);if(!capability.available)throw fail(503,capability.reason);
      item=getEnvironment(environmentId);const formData=new FormData();
      formData.set('image',new Blob([buffer],{type:'video/mp4'}),'AWIW-cut-'+createHash('sha256').update(String(key)||buffer).digest('hex').slice(0,20)+'.mp4');formData.set('subfolder','awiw_cutout');formData.set('overwrite','true');
      const uploaded=await request(item,'upload/image',{method:'POST',formData,signal});
      if(typeof uploaded?.name!=='string'||!uploaded.name||/[\\/\x00-\x1f]/.test(uploaded.name)||uploaded.name.includes('..')||typeof uploaded.subfolder!=='string'||uploaded.subfolder.split(/[\\/]/).some(part=>part==='..'))throw fail(502,'ComfyUI returned an invalid uploaded video.');
      if(fine&&(!capability.fine||!(count>0&&count<=2000)))throw fail(503,'The BEN3 background removal model is not available in this ComfyUI environment.');
      const graph=videoCutoutWorkflow({video:(uploaded.subfolder?uploaded.subfolder+'/':'')+uploaded.name,model:capability.model,fine:fine?capability.fine:'',frames:count});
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
      const files=Object.keys(graph).filter(id=>graph[id].class_type==='PreviewImage').sort((a,b)=>Number(a)-Number(b)).flatMap(id=>record.outputs?.[id]?.images||[null]);
      if(!files.length||files.length>2000)throw fail(502,'ComfyUI did not return the cut frames.');
      const frames=[];
      for(const file of files){
        if(!file||typeof file.filename!=='string'||/[\\/\x00-\x1f]/.test(file.filename)||file.type!=='temp'||String(file.subfolder||'').split(/[\\/]/).some(part=>part==='..'))throw fail(502,'ComfyUI did not return the cut frames.');
        frames.push((await request(item,'view?'+new URLSearchParams({filename:file.filename,subfolder:file.subfolder||'',type:'temp'}),{binary:true,maxBytes:64*1024*1024,signal})).buffer);
      }
      return {frames,promptId,environmentId,model:fine?capability.fine:capability.model};
    }finally{if(promptId&&item)await refreshHistory?.(item,promptId).catch(()=>{});}
  }
  const cutVideo=(environmentId,options)=>{const next=line.then(()=>runVideo(environmentId,options));line=next.catch(()=>{});return next;};
  const cut=(environmentId,options)=>{const next=line.then(()=>run(environmentId,options));line=next.catch(()=>{});return next;};
  // (What ComfyUI is working on now, for a caller that must not interrupt it.)
  const queue=environmentId=>request(getEnvironment(environmentId),'queue');
  return {capabilities,cut,cutVideo,queue};
}
