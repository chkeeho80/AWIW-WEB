import { lstat, readFile } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';

const terminal=new Set(['complete','completed','failed','canceled','cancelled','interrupted']);
const status=value=>value==='completed'?'complete':value==='cancelled'?'canceled':value;
// A request whose answer was lost may still be on its way into the queue for a moment.
const ACCEPTING_MS=30000;
const cancelUnavailable=()=>Object.assign(new Error('Cancellation requires a confirmed execution owner supported by this adapter.'),{statusCode:409,code:'execution_cancel_unavailable'});

export function createComfyExecutionAdapter({comfy,migration=()=>null,now=Date.now}) {
  const nativeJobs=()=>comfy.activityJobs().filter(row=>row.promptId);
  return {
    listEnvironments:()=>Promise.all(comfy.listEnvironments().map(async row=>{
      const proof=await lstat(row.root||'').then(info=>[info.dev,info.ino,info.birthtimeMs]).catch(()=>null);
      let revision='';
      if(row.root){
        const head=await readFile(join(row.root,'.git','HEAD'),'utf8').catch(()=>'');
        const ref=head.trim().match(/^ref: (refs\/[\w./-]+)$/)?.[1];
        if(ref&&!ref.includes('..')&&!isAbsolute(ref))revision=(await readFile(join(row.root,'.git',ref),'utf8').catch(()=>'')).trim();
        else if(/^[a-f0-9]{40,64}$/.test(head.trim()))revision=head.trim();
      }
      return{id:row.id,name:row.name,root:row.root,python:row.python,url:row.url,
        identity:createHash('sha256').update(JSON.stringify([row.id,row.root,row.python,row.url,proof,row.setup?.installationId||''])).digest('hex'),
        ownership:row.setup?.managed && row.setup?.origin==='awiw'?'internal':'external',profile:{...(row.setup?{software:row.setup.software||{},release:row.setup.release||{},compatibility:row.setup.compatibility||{}}:{}),...(revision?{installedRevision:revision}:{})},
        resourceKeys:['gpu:local'],runtimeState:row.connection==='connected'?'ready':'offline'};
    })),
    isEnvironmentBusy:(environment,{kind})=>comfy.executionAdmissionBusy?.(environment.environmentId,kind)||false,
    async inspectEnvironment(environment){
      try{
        const schema=await comfy.execution.schema(environment.environmentId);
        const groups={image:['KSampler','VAEDecode'],video_wan:['WanImageToVideo','KSamplerAdvanced'],video_ltx:['LTXVImgToVideo','LTXVConditioning'],awiw_nodes:['Anythingwhatiwant_ModelStudio']};
        return{runtimeState:'ready',capabilities:Object.fromEntries(Object.entries(groups).map(([name,nodes])=>{
          const missing=nodes.filter(node=>!schema[node]);return[name,{state:missing.length?'unsupported':'supported',reason:missing.length?'Missing nodes: '+missing.join(', '):'Node schema available. Model files and GPU execution are checked by each generation recipe.'}];
        }))};
      }catch(error){return{runtimeState:'offline',capabilities:{connection:{state:'unknown',reason:error.message}}};}
    },
    async listOperations(environment){
      const id=environment.environmentId,rows=nativeJobs().filter(row=>row.environmentId===id).map(row=>({id:row.promptId,kind:'generation',status:status(row.status),owner:{kind:'prompt',id:row.promptId}}));
      if(comfy.listEnvironments().find(row=>row.id===id)?.connection==='connected'){
        const queue=await comfy.execution.queue(id);
        for(const row of queue.items||[])if(!rows.some(item=>item.id===row.promptId))rows.push({id:row.promptId,kind:'generation',status:row.status==='running'?'running':'queued',owner:{kind:'prompt',id:row.promptId}});
      }
      return rows;
    },
    async readOperation(receipt){
      if(receipt.owner?.kind!=='prompt')return await migration()?.reconcileExecutionOperation?.(receipt)??null;
      const row=nativeJobs().find(job=>job.environmentId===receipt.environmentId&&job.promptId===receipt.owner?.id);
      if(row&&terminal.has(row.status))return{status:status(row.status)};
      const queue=await comfy.execution.queue(receipt.environmentId);
      const queued=queue.items?.find(item=>item.promptId===receipt.owner?.id);
      if(queued)return{status:queued.status==='running'?'running':'queued'};
      const history=await comfy.execution.history(receipt.environmentId,receipt.owner?.id),record=history.find(item=>item.promptId===receipt.owner?.id);
      if(record){
        const latest=nativeJobs().find(job=>job.environmentId===receipt.environmentId&&job.promptId===receipt.owner?.id);
        // ComfyUI writes its history when a prompt is over, however it ended.
        return latest&&terminal.has(latest.status)?{status:status(latest.status)}:{status:record.status?.status_str==='error'?'failed':'complete'};
      }
      // The engine answered and holds the prompt it once accepted neither in its queue nor in its history: it came back without it.
      return{exists:false,confirmed:true};
    },
    async reconcileOperation(receipt){
      const migrated=migration()?.reconcileExecutionOperation?.(receipt);
      if(migrated!=null)return migrated;
      // No answer ever named the prompt of this admission, so only an empty queue shows that nothing of it runs.
      if(receipt.kind!=='generation'||!(now()-Date.parse(receipt.unconfirmedAt)>=ACCEPTING_MS))return null;
      const queue=await comfy.execution.queue(receipt.environmentId);
      return queue.items?.length===0?{exists:false,confirmed:true}:null;
    },
    async cancelOperation(receipt){
      if(receipt.owner?.kind==='prompt'&&receipt.owner.id)return comfy.execution.cancel(receipt.environmentId,{promptId:receipt.owner.id});
      const result=await migration()?.cancelExecutionOperation?.(receipt);
      if(result!=null)return result;
      throw cancelUnavailable();
    },
  };
}
