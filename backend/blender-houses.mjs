import {mkdir, readFile, open, readdir, rename, rm, mkdtemp, writeFile, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {blenderBinary, canInstall, installBlender, runBlenderProcess} from './blender-runtime.mjs';

const base='/api/blender-houses';
const script=name=>fileURLToPath(new URL(name,import.meta.url));
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const kinds=['living','kitchen','dining','bedroom','bath','study'];
const exists=p=>stat(p).then(v=>v.isFile(),()=>false);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
function name(value){
  if(typeof value!=='string'||!value.trim()||value.length>80)throw fail(400,'Give the house and each room a name (up to 80 characters).');
  return value.trim();
}
function number(value,min,max){
  if(!Number.isFinite(value)||value<min||value>max)throw fail(400,'Dimension or room proportion outside its supported range.');
  return Math.round(value*100)/100;
}
export function readHouse(raw){
  if(!raw||!Array.isArray(raw.floors)||raw.floors.length<1||raw.floors.length>3||!['cedar','limestone','charcoal'].includes(raw.style))throw fail(400,'Choose one to three floors and an exterior material.');
  const depth=number(raw.depth,9,18),width=number(raw.width,11,21);
  const floors=raw.floors.map(rooms=>{
    if(!Array.isArray(rooms)||rooms.length<2||rooms.length>6)throw fail(400,'Choose two to six rooms per floor.');
    const floor=rooms.map(r=>{
      if(!r||!kinds.includes(r.kind))throw fail(400,'Unknown room type.');
      return {name:name(r.name),kind:r.kind,weight:number(r.weight??1,.5,2)};
    });
    for(let side=0;side<2;side++){
      const bank=floor.filter((_,i)=>i%2===side),total=bank.reduce((n,r)=>n+r.weight,0);
      if(bank.some(r=>depth*r.weight/total<2.85))throw fail(400,'Increase house depth or balance the room sizes (minimum room depth 2.85 m).');
    }
    return floor;
  });
  const roof=raw.roof??'flat';if(!['flat','gable','shed'].includes(roof))throw fail(400,'Choose a supported roof.');
  return {name:name(raw.name),width,depth,style:raw.style,roof,floors};
}
const readJson=async p=>JSON.parse(await readFile(p,'utf8'));
async function atomicJson(path,data){
  const tmp=path+'.'+randomUUID()+'.tmp';
  try{await writeFile(tmp,JSON.stringify(data));await rename(tmp,path);}finally{await rm(tmp,{force:true});}
}
export async function createBlenderHouses({directory,think}){
  await mkdir(directory,{recursive:true});
  const houses=new Map();
  for(const ent of await readdir(directory,{withFileTypes:true})){
    if(ent.isDirectory()&&uuid.test(ent.name)){
      try{const path=join(directory,ent.name),r=await readJson(join(path,'project.json'));
        houses.set(ent.name,{id:ent.name,plan:readHouse(r.plan),created:r.created,model:await readJson(join(path,'model','model.json')).catch(()=>null),movies:[],error:await readJson(join(path,'error.json')).catch(()=>'')});
        for(const m of ['day','night'])if(await exists(join(path,m+'.mp4')))houses.get(ent.name).movies.push(m);
      }catch{/* Preserve unreadable projects on disk. */}
    }
  }
  let active,closing=false;
  function view(row){
    const current=active?.id===row.id?active:null;
    return {...row,state:current?.kind??(row.model?'ready':row.error?'failed':'paused'),stage:current?.stage??'',frame:current?.frame??0};
  }
  function begin(id,kind,work){
    if(closing||active)throw fail(409,'A Blender job is running. Wait for it to finish.');
    const controller=new AbortController(),job={id,kind,stage:'',frame:0,controller};
    active=job;
    job.done=Promise.resolve().then(()=>work(job,controller.signal)).catch(async e=>{
      const r=houses.get(id);
      const detail=controller.signal.aborted?'':String(e.message||'Blender failed.').slice(-1600);
      if(r){r.error=detail;await atomicJson(join(directory,id,'error.json'),detail);}
      else throw e;
    }).finally(()=>{active=null;});
    job.done.catch(()=>{});
    return job;
  }
  async function engine(){
    const executable=await blenderBinary();
    if(!executable)throw fail(409,'Prepare Blender first.');
    return executable;
  }
  function startBuild(row,isNew){
    if(row.model||active?.id===row.id&&active.kind==='building')return view(row);
    const dir=join(directory,row.id);
    begin(row.id,'building',async(job,signal)=>{
      await mkdir(dir,{recursive:true});
      if(isNew)await atomicJson(join(dir,'project.json'),{plan:row.plan,created:row.created});
      row.error='';await atomicJson(join(dir,'error.json'),'');
      const temp=await mkdtemp(join(dir,'build-'));
      try{
        await writeFile(join(temp,'plan.json'),JSON.stringify(row.plan));
        const bin=await engine();
        await runBlenderProcess(bin,['-b','--factory-startup','--disable-autoexec','--python-exit-code','7','-P',script('./blender-house.py'),'--',join(temp,'plan.json')],signal,line=>{
          if(line.startsWith('HOUSE '))job.stage=line.slice(6);
        });
        const model=await readJson(join(temp,'model.json'));
        await rename(temp,join(dir,'model'));row.model=model;
      }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
    });
    return view(row);
  }
  function startMovie(row,mode){
    if(!['day','night'].includes(mode))throw fail(400,'Choose day or night.');
    if(!row.model)throw fail(409,'Build the house first.');
    if(row.movies.includes(mode)||active?.id===row.id&&active.kind==='movie-'+mode)return view(row);
    const dir=join(directory,row.id);
    begin(row.id,'movie-'+mode,async(job,signal)=>{
      row.error='';await atomicJson(join(dir,'error.json'),'');
      const temp=await mkdtemp(join(dir,'film-'));
      try{
        const movie=join(temp,'tour.mp4');
        await runBlenderProcess(await engine(),['-b',join(dir,'model','house.blend'),'--disable-autoexec','--python-exit-code','7','-P',script('./blender-house-movie.py'),'--',mode,movie],signal,line=>{
          const frame=/^(?:Append frame |Fra:)(\d+)/.exec(line);if(frame)job.frame=Number(frame[1]);
        });
        await rename(movie,join(dir,mode+'.mp4'));row.movies.push(mode);
      }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
    });
    return view(row);
  }
  async function handle({path,method,body={},signal}){
    if(path!==base&&!path.startsWith(base+'/'))return null;
    const [id,action,extra]=path.slice(base.length+1).split('/');
    if(extra!==undefined)throw fail(404,'Unknown Blender resource.');
    if(!id&&method==='GET')return {data:{ready:Boolean(await blenderBinary()),canInstall,busy:active?.kind||null,items:[...houses.values()].sort((a,b)=>b.created.localeCompare(a.created)).map(r=>({id:r.id,name:r.plan.name,state:view(r).state,created:r.created}))}};
    if(id==='engine'&&!action&&method==='POST'){
      if(!await blenderBinary()){const job=begin('engine','installing',(_,s)=>installBlender(s));await job.done;}
      return {data:{ready:Boolean(await blenderBinary())}};
    }
    if(id==='design'&&!action&&method==='POST'){
      if(!think||!['claude','codex','gemini','grok'].includes(body.provider)||typeof body.brief!=='string'||!body.brief.trim()||body.brief.length>3000)throw fail(400,'Enter a house brief and choose a connected AI.');
      const prompt='Design a house from the brief using only this native parametric layout. Return JSON only. Each floor has 2 to 6 named rooms, alternating left/right banks along the entrance hall in front-to-back order. 1 to 3 floors. Width 11–21 m, depth 9–18 m. In each bank distribute depth proportionally by weight, maintaining at least 2.85m per room. Kinds: living, bedroom, dining, bath, study, kitchen. Style: cedar, limestone, charcoal. Roof: flat, shed or gable. Respond in the user language for names. Schema {"name":"house","width":14,"depth":11,"style":"cedar","roof":"gable","floors":[[{"name":"room name","kind":"living","weight":1},{"name":"kitchen name","kind":"kitchen","weight":1}]]}. Brief: '+body.brief;
      const result=await think({provider:body.provider,prompt,signal});
      try{return {data:readHouse(JSON.parse(result.slice(result.indexOf('{'),result.lastIndexOf('}')+1)))};}catch{throw fail(422,'The design did not fit the supported house layout. Revise the brief or edit the rooms.');}
    }
    if(!id&&method==='POST'){
      const plan=readHouse(body.plan),key=body.requestId;
      if(typeof key!=='string'||!uuid.test(key))throw fail(400,'Missing project request ID.');
      if(houses.has(key)){
        const r=houses.get(key);if(JSON.stringify(r.plan)!==JSON.stringify(plan))throw fail(409,'That request belongs to another house.');
        return {data:view(r)};
      }
      await engine();
      if(closing)throw fail(503,'Blender is stopping.');
      if(houses.has(key)){
        const saved=houses.get(key);
        if(JSON.stringify(saved.plan)!==JSON.stringify(plan))throw fail(409,'That request belongs to another house.');
        return {data:view(saved)};
      }
      if(active)throw fail(409,'A Blender job is running.');
      const row={id:key,created:new Date().toISOString(),plan,model:null,movies:[],error:''};houses.set(key,row);
      return {status:202,data:startBuild(row,true)};
    }
    const row=houses.get(id);if(!row)throw fail(404,'House not found.');
    if(!action&&method==='GET')return {data:view(row)};
    if(action==='resume'&&method==='POST')return {status:202,data:startBuild(row,false)};
    if(action==='movie'&&method==='POST')return {status:202,data:startMovie(row,body.mode)};
    if(!row.model||!['HEAD','GET'].includes(method))throw fail(404,'File unavailable.');
    const dir=join(directory,id);
    const m=/^tour-(day|night)\.mp4$/.exec(action);
    if(m&&row.movies.includes(m[1]))return {file:{handle:await open(join(dir,m[1]+'.mp4'),'r'),mime:'video/mp4',cacheKey:id+action}};
    const files=new Set(['house.blend','house.glb','exterior-day.jpg','exterior-night.jpg',...row.plan.floors.map((f,i)=>'floor-'+String(i+1).padStart(2,'0')+'.jpg')]);
    for(const room of row.model.rooms)for(const mode of ['day','night'])files.add(room.id+'-'+mode+'.jpg');
    if(!files.has(action))throw fail(404,'Unknown model file.');
    return {file:{handle:await open(join(dir,'model',action),'r'),mime:action.endsWith('.jpg')?'image/jpeg':action.endsWith('.glb')?'model/gltf-binary':'application/octet-stream',cacheKey:id+action}};
  }
  return {handle,busy:()=>Boolean(active),async close(){closing=true;active?.controller.abort();await active?.done?.catch(()=>{});}};
}
