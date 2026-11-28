import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rename, rm, stat, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const sources=new Set(['polyhaven','ambientcg']);
const slots=['floor','joinery','cladding','walls','stone','fabric','ground','environment'];
const ref=(provider,id,meters)=>({provider,id,meters});
export const materialPreset={
  floor:ref('polyhaven','wood_floor',3),joinery:ref('polyhaven','oak_veneer_01',1.4),
  cladding:ref('ambientcg','WoodSiding008',2.4),walls:ref('ambientcg','Plaster001',2),
  stone:ref('ambientcg','Tiles143',2),fabric:ref('ambientcg','Fabric086',.65),
  ground:ref('polyhaven','aerial_grass_rock',4),environment:ref('polyhaven','lakeside_sunrise',1)
};
export function readMaterials(input=materialPreset){
  if(!input||typeof input!=='object'||Array.isArray(input)||!Object.keys(input).length||Object.keys(input).some(k=>!slots.includes(k)))throw fail(400,'Choose at least one valid surface.');
  const result={};
  for(const slot of slots){
    const r=input[slot];if(r===undefined)continue;
    if(!r||!sources.has(r.provider)||typeof r.id!=='string'||!(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,74}$/).test(r.id)||slot==='environment'&&r.provider!=='polyhaven')throw fail(400,'Choose a catalog asset for '+slot+'.');
    const meters=r.meters??materialPreset[slot].meters;
    if(!Number.isFinite(meters)||meters<.1||meters>20)throw fail(400,'Texture repeat must be between 0.1 and 20 metres.');
    result[slot]=ref(r.provider,r.id,meters);
  }
  return result;
}
const hosts=new Set(['api.polyhaven.com','dl.polyhaven.org','dl.polyhaven.com','ambientcg.com','acg-download.struffelproductions.com','cdn1.ambientcg.com','cdn2.ambientcg.com']);
async function bytes(url,max,signal){
  const timeout=AbortSignal.timeout(90000), combined=signal?AbortSignal.any([signal,timeout]):timeout;
  for(let hop=0;hop<5;hop++){
    const u=new URL(url);if(u.protocol!=='https:'||u.port||u.username||u.password||!hosts.has(u.hostname))throw fail(502,'Unsupported material download host.');
    const res=await fetch(u,{signal:combined,redirect:'manual',headers:{'User-Agent':'AWIW/0.2 (Blender materials)'}});
    if(res.status>=300&&res.status<400&&res.headers.has('location')){url=new URL(res.headers.get('location'),u);await res.body?.cancel();continue;}
    if(!res.ok){await res.body?.cancel();throw fail(502,'Material provider returned HTTP '+res.status+' for '+u.pathname+'.');}
    if(Number(res.headers.get('content-length'))>max){await res.body.cancel();throw fail(502,'Material download exceeds its size limit.');}
    const chunks=[];let length=0;for await(const chunk of res.body){length+=chunk.length;if(length>max)throw fail(502,'Material download exceeds its size limit.');chunks.push(chunk);}
    return Buffer.concat(chunks);
  }
  throw fail(502,'Too many material download redirects.');
}
const json=async(url,signal)=>JSON.parse((await bytes(url,24*1024**2,signal)).toString('utf8'));
const poly='https://api.polyhaven.com',ambient='https://ambientcg.com/api/v3/assets';
const catalogs=new Map();
export async function searchMaterials({provider='polyhaven',q='',kind='texture',offset=0}={},signal){
  if(!sources.has(provider)||typeof q!=='string'||q.length>90||!['texture','environment','model'].includes(kind)||!Number.isInteger(offset)||offset<0||offset>10000)throw fail(400,'Invalid catalog search.');
  if(provider==='ambientcg'){
    if(kind!=='texture')return {items:[],total:0};
    const data=await json(ambient+'?'+new URLSearchParams({type:'material',q,offset:String(offset),limit:'24',include:'title,url'}),signal);
    return {total:data.totalResults,items:data.assets.map(a=>({id:a.id,name:a.title||a.id,provider,url:'https://ambientcg.com/view?id='+encodeURIComponent(a.id)}))};
  }
  let catalog=catalogs.get(kind);
  if(!catalog||Date.now()-catalog.at>900000){catalog={data:await json(poly+'/assets?t='+({environment:'hdris',model:'models'}[kind]??'textures'),signal),at:Date.now()};catalogs.set(kind,catalog);}
  const words=q.toLowerCase().trim().split(/\s+/),matches=Object.entries(catalog.data).filter(([id,a])=>words.every(w=>[id,a.name,...(a.tags||[])].join(' ').toLowerCase().includes(w)));
  return {total:matches.length,items:matches.slice(offset,offset+24).map(([id,a])=>({id,name:a.name,provider,url:'https://polyhaven.com/a/'+id}))};
}
async function download(dir,filename,asset,signal){
  if(!asset?.url||!Number.isSafeInteger(asset.size)||asset.size<1||asset.size>75*1024**2)throw fail(422,'This asset has no supported 1K download.');
  const data=await bytes(asset.url,asset.size,signal);
  if(data.length!==asset.size||asset.md5&&createHash('md5').update(data).digest('hex')!==asset.md5)throw fail(502,'Material download was incomplete. Retry the same project.');
  await writeFile(join(dir,filename),data);return filename;
}
async function cached(root,r,environment,signal){
  const dir=join(root,r.provider+'-'+r.id+(environment?'-sky4k':'-pbr'));
  const read=async()=>{const files=JSON.parse(await readFile(join(dir,'files.json'),'utf8'));const out={};for(const [k,n] of Object.entries(files)){if(!['color.jpg','rough.jpg','normal.jpg','sky.hdr','asset.zip'].includes(n)||!(await stat(join(dir,n))).isFile())throw Error('Invalid cached texture');out[k]=join(dir,n);}return out;};
  try{return await read();}catch(e){if(e.code!=='ENOENT')throw e;}
  const temp=await mkdtemp(join(root,'fetch-'));
  try{
    const files={};
    if(r.provider==='ambientcg'){
      const data=await json(ambient+'?'+new URLSearchParams({id:r.id,type:'material',include:'downloads'}),signal);
      const asset=data.assets.find(a=>a.id===r.id)?.downloads?.find(d=>d.attributes==='1K-JPG'&&d.extension==='zip');
      files.archive=await download(temp,'asset.zip',asset,signal);
    }else{
      const data=await json(poly+'/files/'+r.id,signal);
      if(environment)files.sky=await download(temp,'sky.hdr',data.hdri?.['4k']?.hdr??data.hdri?.['2k']?.hdr??data.hdri?.['1k']?.hdr,signal);
      else for(const [role,key] of [['color','Diffuse'],['rough','Rough'],['normal','nor_gl']])files[role]=await download(temp,role+'.jpg',data[key]?.['1k']?.jpg,signal);
    }
    await writeFile(join(temp,'files.json'),JSON.stringify(files));await rename(temp,dir);return await read();
  }finally{await rm(temp,{recursive:true,force:true});}
}
export async function prepareMaterials(root,selection,signal,progress){
  await mkdir(root,{recursive:true});const result={};
  for(const [slot,r] of Object.entries(selection)){
    signal.throwIfAborted();progress(r.provider+' / '+r.id);
    const files=await cached(root,r,slot==='environment',signal);result[slot]={...r,files};
  }
  return result;
}

// Poly Haven CC0 3D models (glTF with 1K textures) for native Blender scenes: cached once per model,
// copied into each Blender pass at models/<id>/<id>.gltf so a script can import them.
const modelId=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,74}$/;
export function readModels(input){
  if(input===undefined)return undefined;
  if(!Array.isArray(input)||input.length>60||input.some(id=>typeof id!=='string'||!modelId.test(id))||new Set(input).size!==input.length)throw fail(400,'Choose up to 60 distinct Poly Haven model IDs.');
  return input.length?input:undefined;
}
async function cachedModel(root,id,signal){
  const dir=join(root,'polyhaven-'+id+'-model');
  if(await stat(join(dir,id+'.gltf')).then(i=>i.isFile(),()=>false))return dir;
  const data=await json(poly+'/files/'+id,signal),entry=data.gltf?.['1k']?.gltf;
  if(!entry)throw fail(422,'Poly Haven has no glTF download for '+id+'.');
  const temp=await mkdtemp(join(root,'fetch-'));
  try{
    let total=0;
    for(const [path,file] of Object.entries(entry.include||{})){
      if(!/^[a-zA-Z0-9_./-]+$/.test(path)||path.split('/').some(p=>!p||p==='.'||p==='..'))throw fail(502,'Unexpected model file path.');
      total+=file.size||0;if(total>200*1024**2)throw fail(422,id+' is too large to import.');
      await mkdir(join(temp,...path.split('/').slice(0,-1)),{recursive:true});await download(temp,path,file,signal);
    }
    await download(temp,id+'.gltf',entry,signal);await rename(temp,dir);return dir;
  }finally{await rm(temp,{recursive:true,force:true});}
}
export async function prepareModels(root,ids,signal,progress=()=>{}){
  await mkdir(root,{recursive:true});const result={};
  for(const id of ids){signal?.throwIfAborted();progress('Poly Haven / '+id);result[id]=await cachedModel(root,id,signal);}
  return result;
}

// Poly Haven PBR textures for native scenes: textures/<id>/color.jpg, rough.jpg, normal.jpg in each pass.
export async function prepareTextures(root,ids,signal,progress=()=>{}){
  await mkdir(root,{recursive:true});const result={};
  for(const id of ids){signal?.throwIfAborted();progress('Poly Haven / '+id);const files=await cached(root,{provider:'polyhaven',id},false,signal);result[id]=files;}
  return result;
}
