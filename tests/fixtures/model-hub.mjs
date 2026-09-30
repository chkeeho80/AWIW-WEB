import {mkdtemp,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createComfyModelHub} from '../../backend/comfy-model-hub.mjs';

export const hubFixtureRevision='1'.repeat(40);
export function tinyHubCatalog(){
  const payloads=new Map([['diffusion_models/fixture.safetensors',Buffer.from('tiny verified diffusion weights')],['text_encoders/fixture-encoder.safetensors',Buffer.from('tiny verified encoder weights')]]);
  const components=[...payloads].map(([file,data],index)=>({id:index?'encoder':'model',label:index?'Encoder':'Model',role:index?'text_encoders':'diffusion_models',required:true,defaultVariantId:'default',variants:[{id:'default',label:'Fixture',filename:path.basename(file),repo:'Comfy-Org/fixture',path:file,revision:hubFixtureRevision,sizeBytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),sourceUrl:'https://huggingface.co/Comfy-Org/fixture/blob/'+hubFixtureRevision+'/'+file}]}));
  return{catalog:{version:1,bundles:[{id:'fixture',name:'Fixture bundle',family:'Fixture',role:'generation',sources:[],dependencies:[],components}]},payloads};
}
export async function createHubFixture(t,{serviceOptions={},fetchOptions={}}={}){
  const base=await realpath(await mkdtemp(path.join(tmpdir(),'awiw-model-hub-'))),root=path.join(base,'ComfyUI'),dataDir=path.join(base,'data');
  await mkdir(path.join(root,'models'),{recursive:true});await writeFile(path.join(root,'main.py'),'# fixture only\n');
  await writeFile(path.join(root,'folder_paths.py'),'folder_names_and_paths["diffusion_models"] = ([os.path.join(models_dir, "unet"), os.path.join(models_dir, "diffusion_models")], supported_pt_extensions)\nfolder_names_and_paths["text_encoders"] = ([os.path.join(models_dir, "text_encoders"), os.path.join(models_dir, "clip")], supported_pt_extensions)\nfolder_names_and_paths["vae"] = ([os.path.join(models_dir, "vae")], supported_pt_extensions)\n');
  const {catalog,payloads}=tinyHubCatalog(),calls=[],events=[],published=[],context={environment:{id:'fixture',name:'Fixture Comfy',root,url:'http://127.0.0.1:8188/'},launchConfig:{}};
  const fetchImpl=async(url,options={})=>{calls.push({url:String(url),options});if(String(url).includes('/api/models/'))return new Response(JSON.stringify({id:'Comfy-Org/fixture',sha:hubFixtureRevision,gated:fetchOptions.gated||false,siblings:[...payloads].map(([rfilename,data])=>({rfilename,lfs:{size:data.length,sha256:createHash('sha256').update(data).digest('hex')}}))}),{headers:{'Content-Type':'application/json'}});if(fetchOptions.download)return fetchOptions.download(url,options,payloads);const file=String(url).split('/resolve/'+hubFixtureRevision+'/')[1],data=payloads.get(decodeURI(file));if(!data)throw new Error('Unexpected URL '+url);return new Response(data,{headers:{'Content-Length':String(data.length)}});};
  let service=await createComfyModelHub({dataDir,getEnvironment:async()=>context,catalog,fetchImpl,onActivity:event=>events.push(event),onFilesPublished:async value=>{published.push(value);},...serviceOptions});
  t.after(async()=>{await service.close();const temporary=await realpath(tmpdir());if(!base.startsWith(temporary+path.sep))throw new Error('Unexpected fixture path');await rm(base,{recursive:true,force:true});});
  const call=async(suffix='',body,query={environmentId:'fixture'})=>(await service.handle({method:body?'POST':'GET',path:'/api/comfy/model-hub'+suffix,body,query})).data;
  const request={environmentId:'fixture',bundleId:'fixture',files:[{componentId:'model',variantId:'default'},{componentId:'encoder',variantId:'default'}]};
  const until=async(predicate)=>{for(let n=0;n<300;n++){const jobs=(await call('/jobs')).jobs;if(predicate(jobs))return jobs;await new Promise(resolve=>setTimeout(resolve,10));}throw new Error('Fixture job did not reach expected state: '+JSON.stringify((await call('/jobs')).jobs));};
  return{base,root,dataDir,catalog,payloads,calls,events,published,context,call,request,until,fetchOptions,service:()=>service,reopen:async()=>{await service.close();service=await createComfyModelHub({dataDir,getEnvironment:async()=>context,catalog,fetchImpl,onActivity:event=>events.push(event),...serviceOptions});}};
}
