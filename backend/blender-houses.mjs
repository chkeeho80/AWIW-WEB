import {mkdir, readFile, open, readdir, rename, rm, mkdtemp, writeFile, stat, copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {blenderBinary, canInstall, installBlender, runBlenderProcess as runBlenderAlone} from './blender-runtime.mjs';

import {designer,designRoom,checkDesign,roomContext,checkCirculation} from './blender-room-design.mjs';
import {materialPreset,readMaterials,searchMaterials,prepareMaterials,prepareModels,prepareTextures} from './blender-materials.mjs';
import {nativeRequest,buildNativeEdit} from './blender-native-edit.mjs';

import {actorProfile,stageProfile,validateActorInput,actorJob} from './blender-actors.mjs';
import {createRealizer} from './blender-realize.mjs';
import {createActing} from './blender-acting.mjs';
import {createPlacePictures} from './blender-place.mjs';
import {createStage} from './blender-stage.mjs';

const base='/api/blender-houses';
const ffmpegPath=process.env.AWIW_FFMPEG_PATH||createRequire(import.meta.url)('ffmpeg-static');
const run=promisify(execFile);
// The two cameras every performance take films, and the plate size used for video-model references.
const TAKE_CAMERAS={wide:'Performance | wide',close:'Performance | close'},PLATE=[832,544];
// The cut's own cameras (performance shots, blender-actor-take.py place_shots) are shot-0, shot-1, … after their order.
const takeCamera=(row,camera)=>TAKE_CAMERAS[camera]||(/^shot-[0-3]$/.test(camera)&&row.author?.shots?.[Number(camera.slice(5))]?'Performance | '+row.author.shots[Number(camera.slice(5))].name:null);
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
function roomStudy(raw){
  const lighting=raw.lighting??'sun';
  if(!['sun','overcast'].includes(lighting))throw fail(400,'Choose sun or overcast daylight.');
  const plan={kind:'room-study',name:name(raw.name),lighting,width:6.8,depth:6.8,floors:[[{name:'거실',kind:'living',weight:1}]]};
  if(raw.camera!==undefined){
    const camera=raw.camera;
    function point(value){
      if(!Array.isArray(value)||value.length!==3)throw fail(400,'A camera point needs three coordinates in metres.');
      return [number(value[0],-3.25,3.25),number(value[1],-3.75,2.72),number(value[2],.12,3.15)];
    }
    const eye=point(camera?.eye),target=point(camera?.target);
    if(Math.hypot(...eye.map((n,i)=>n-target[i]))<.2)throw fail(400,'Choose a target away from the camera.');
    plan.camera={eye,target,lens:number(camera.lens??35,18,100)};
  }
  return plan;
}
export function readHouse(raw){
  if(raw?.kind==='native')return {kind:'native',name:name(raw.name),floors:[]};
  if(raw?.kind==='room-study')return roomStudy(raw);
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
function authorRequest(body,room,model){
  if(body.design){
    if(!room||body.brief)throw fail(400,'A direct room design needs one room and no provider brief.');
    return {roomId:room.id,objectId:body.objectId??null,design:checkDesign(body.design,roomContext(room,model),body.objectId)};
  }
  if(!designer.safeParse(body.provider).success||typeof body.brief!=='string'||!body.brief.trim()||body.brief.length>3000)throw fail(400,'Enter an interior brief and choose your connected AI.');
  return {roomId:room?.id??null,objectId:body.objectId??null,provider:body.provider,brief:body.brief.trim()};
}
const readJson=async p=>JSON.parse(await readFile(p,'utf8'));
async function atomicJson(path,data){
  const tmp=path+'.'+randomUUID()+'.tmp';
  try{await writeFile(tmp,JSON.stringify(data));await rename(tmp,path);}finally{await rm(tmp,{force:true});}
}
export async function createBlenderHouses({directory,think,realize}){
  await mkdir(directory,{recursive:true});
  // One graphics card, two heavy users: Blender renders and video generation take turns. A shoot rendered while FastH3 was
  // generating pushed the video model out into shared memory and the same 3-minute realization took 53 minutes (2026-11-30).
  // Blender waits while ComfyUI has work queued or running; a realization waits while Blender renders (gpu.turn below).
  const gpu={blender:0,video:0};
  const comfyIdle=async()=>{
    if(typeof realize?.video?.busy!=='function')return true;
    for(const e of realize.video.environments?.()||[])if(await realize.video.busy(e.id).catch(()=>false))return false;
    return true;
  };
  const pause=(ms,signal)=>new Promise((res,rej)=>{const t=setTimeout(res,ms);signal?.addEventListener('abort',()=>{clearTimeout(t);rej(signal.reason||Error('Canceled.'));},{once:true});});
  // Up to 40 minutes for the card; then Blender runs anyway (a stuck queue must not stop every shoot).
  async function cardFree(signal,job){
    for(let i=0;i<1200;i+=1){signal?.throwIfAborted();if(gpu.video===0&&await comfyIdle()&&gpu.video===0)break;if(job)job.stage='waiting for the video generation to finish';await pause(2000,signal);}
    if(job&&job.stage==='waiting for the video generation to finish')job.stage='';
  }
  // Every Blender job (begin below) and every direct Blender run (the stage) waits for the card. A shoot builds through the
  // script engine, not this function, so the job itself is held too (the first gate missed it, 2026-11-30).
  async function withCard(signal,job,work){await cardFree(signal,job);gpu.blender+=1;try{return await work();}finally{gpu.blender-=1;}}
  const runBlenderProcess=(bin,args,signal,onOutput)=>withCard(signal,null,()=>runBlenderAlone(bin,args,signal,onOutput));
  // For a realization: wait until Blender has stopped rendering, then hold the card while the generation is handed to ComfyUI.
  gpu.turn=async(signal,submit)=>{
    for(let i=0;i<1200&&gpu.blender>0;i+=1){signal?.throwIfAborted();await pause(2000,signal);}
    gpu.video+=1;
    try{return await submit();}finally{gpu.video-=1;}
  };
  const houses=new Map();
  for(const ent of await readdir(directory,{withFileTypes:true})){
    if(ent.isDirectory()&&uuid.test(ent.name)){
      try{const path=join(directory,ent.name),r=await readJson(join(path,'project.json'));
        houses.set(ent.name,{id:ent.name,plan:readHouse(r.plan),created:r.created,sourceId:r.sourceId||null,interior:r.interior||'original',author:r.author??null,compareId:r.compareId||null,materials:r.materials?readMaterials(r.materials):null,model:await readJson(join(path,'model','model.json')).catch(()=>null),movies:[],error:await readJson(join(path,'error.json')).catch(()=>'')});
        for(const m of ['day','night','crossing'])if(await exists(join(path,m+'.mp4')))houses.get(ent.name).movies.push(m);
      }catch{/* Preserve unreadable projects on disk. */}
    }
  }
  let active,closing=false;
  function view(row){
    const current=active?.id===row.id?active:null;
    // A finished project stays ready while a side job (plan, empty set, blocking guide) runs for it;
    // the side job is reported as working, so pages keep showing the results instead of a spinner.
    const side=current&&row.model&&['plan','plate','guide'].includes(current.kind);
    return {...row,url:'#director/blender?house='+row.id,state:current&&!side?current.kind:(row.model?'ready':row.error?'failed':'paused'),working:side?current.kind:'',stage:current?.stage??'',frame:current?.frame??0};
  }
  // Set studio groups every Blender project as a place, a stand-in actor or a filmed take,
  // and names one still (a model file or an export) to show for it.
  function libraryKind(row,depth=0){
    const model=row.model,exports=model?.native?model.exports||[]:[];
    if(row.interior==='actor')return 'actor';
    if(row.interior==='actor-take'||model?.motion||exports.some(name=>/\.mp4$/i.test(name)))return 'take';
    // An unfinished revision belongs with what it was revising.
    const source=!model&&row.sourceId&&depth<20?houses.get(row.sourceId):null;
    return source?libraryKind(source,depth+1):'place';
  }
  // Versions of one place: a place made from another place (a revision, a kept stage) belongs to the same group, whatever
  // its name. The group is known by its first place (versionOf); newest marks the newest finished version, the one to use.
  // (The Set studio shows one card per group; the Canvas AI and MCP read the same fields.)
  function placeRoot(row){let node=row,guard=0;while(node.sourceId&&guard++<40){const parent=houses.get(node.sourceId);if(!parent||libraryKind(parent)!=='place')break;node=parent;}return node;}
  function versionInfo(row){
    if(libraryKind(row)!=='place')return {};
    const root=placeRoot(row),members=[...houses.values()].filter(r=>libraryKind(r)==='place'&&placeRoot(r)===root);
    if(members.length<2)return {};
    const sorted=members.sort((a,b)=>b.created.localeCompare(a.created)),best=sorted.find(r=>view(r).state==='ready')||sorted[0];
    return {versionOf:root.id,versions:members.length,newest:best===row};
  }
  function stageCover(row){
    try{const cams=Object.values(JSON.parse(readFileSync(join(directory,row.id,'model','stage.json'),'utf8')).cameras||{});
      const wide=cams.find(c=>c.fromSet&&c.zoom===1&&!c.tall&&/^stage-[0-9a-f]{8}\.png$/.test(c.file||''));return wide?wide.file:null;}
    catch{return null;}
  }
  function libraryItem(row){
    const model=row.model,exports=model?.native?model.exports||[]:[];
    const jpg=name=>/\.jpe?g$/i.test(name);
    const kind=libraryKind(row);
    let cover=null;
    if(model?.native){
      const preferred=['stage.jpg','full-body.jpg'].map(name=>exports.indexOf(name)).find(i=>i>=0);
      const first=exports.findIndex(name=>jpg(name)&&!/4k/i.test(name));
      const index=preferred??(first>=0?first:-1);
      cover=kind==='place'&&model.preview?'preview.jpg':index>=0?'export-'+index+'.bin':model.preview?'preview.jpg':null;
      // A place with stage pictures of its own shows its widest one: the room as it is filmed, not the gray clay.
      if(kind==='place'){const own=stageCover(row);if(own)cover=own;}
    }else if(model?.rooms?.length){
      const room=model.rooms.find(r=>r.kind==='living')||model.rooms[0];
      cover=room.id+'-day.jpg';
    }
    return {id:row.id,name:row.plan.name,interior:row.interior,kind,state:view(row).state,created:row.created,sourceId:row.sourceId||null,...versionInfo(row),cover,
      actorId:row.interior==='actor-take'?row.author?.actorId||null:null,
      floors:row.plan.floors?.length||0,rooms:model?.rooms?.length||0,shots:model?.shots?.length||0,panoramas:model?.panoramas?.length||0,
      viewable:Boolean(model&&!model.native&&!model.study),movies:row.movies,exports,error:row.error?String(row.error).slice(-300):''};
  }
  function begin(id,kind,work){
    if(closing||active)throw fail(409,'A Blender job is running. Wait for it to finish.');
    const controller=new AbortController(),job={id,kind,stage:'',frame:0,controller};
    active=job;
    job.done=Promise.resolve().then(()=>kind==='installing'?work(job,controller.signal):withCard(controller.signal,job,()=>work(job,controller.signal))).catch(async e=>{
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
      if(isNew)await atomicJson(join(dir,'project.json'),{plan:row.plan,created:row.created,sourceId:row.sourceId,interior:row.interior,compareId:row.compareId,materials:row.materials,author:row.author});
      row.error='';await atomicJson(join(dir,'error.json'),'');
      const temp=await mkdtemp(join(dir,'build-'));
      try{
        if(row.plan.kind==='native'){
          const performance=['actor','actor-take'].includes(row.interior)?await actorJob(row,directory):null;
          const models=row.author?.models?await prepareModels(join(directory,'material-cache'),row.author.models,signal,value=>{job.stage=value;}):{};
          const textures=row.author?.textures?await prepareTextures(join(directory,'material-cache'),row.author.textures,signal,value=>{job.stage=value;}):{};
          const model=await buildNativeEdit({models,textures,performer:performance?.performer,bin:await engine(),temp,cache:join(directory,'script-engine'),
            source:row.sourceId?join(directory,row.sourceId,'model'):null,request:performance?.request??row.author,think,signal,stage:value=>{job.stage=value;}});
          signal.throwIfAborted();await rename(temp,join(dir,'model'));row.model=model;return;
        }
        await writeFile(join(temp,'plan.json'),JSON.stringify(row.plan));
        const bin=await engine();
        let args=['--factory-startup'], program='./blender-house.py', spec=join(temp,'plan.json');
        if(row.plan.kind==='room-study'){
          args=[script('../resources/blender-sets/west-atelier.blend')];program='./blender-room-study.py';
        }else if(row.author){
          let source;
          if(row.sourceId)source=join(directory,row.sourceId,'model');
          else {
            source=join(temp,'shell');await mkdir(source);
            const shell=join(source,'plan.json');
            await writeFile(shell,JSON.stringify({...row.plan,shellOnly:true}));
            job.stage='Blender · shell';
            await runBlenderProcess(bin,['-b','--factory-startup','--disable-autoexec','--python-exit-code','7','-P',script('./blender-house.py'),'--',shell],signal);
          }
          const model=await readJson(join(source,'model.json')),rooms={};
          for(const room of model.rooms.filter(r=>!row.author.roomId||row.author.roomId===r.id)){
            job.stage='AI · '+room.name;
            const cache=join(dir,'design-'+room.id+'.json'),context=roomContext(room,model);
            const cached=await readJson(cache).catch(()=>null);
            if(row.author.design||cached){
              const design=checkDesign(row.author.design??cached,context,row.author.objectId);
              checkCirculation(row.author.objectId?{items:model.designs[room.id].items.map(i=>i.id===row.author.objectId?design.items[0]:i)}:design,context);
              rooms[room.id]=design;
            }
            else {
              rooms[room.id]=await designRoom({think,provider:row.author.provider,brief:row.author.brief,
                room,model,openRooms:row.author.openRooms,objectId:row.author.objectId,prior:model.designs?.[room.id],signal,continuity:Object.values(rooms).map(r=>({intent:r.intent,palette:r.items.slice(0,4).map(i=>i.color)})),
                reference:row.sourceId?join(source,room.id+'-day.jpg'):null});
              await atomicJson(cache,rooms[room.id]);
            }
          }
          args=[join(source,'house.blend')];program='./blender-house-author.py';spec=join(temp,'author.json');
          await writeFile(spec,JSON.stringify({name:row.plan.name,rooms,objectId:row.author.objectId,openRooms:row.author.openRooms}));
        }else if(row.sourceId){
          const assets=await prepareMaterials(join(directory,'material-cache'),row.materials,signal,stage=>{job.stage=stage;});
          args=[join(directory,row.sourceId,'model','house.blend')];program='./blender-house-finish.py';spec=join(temp,'finish.json');
          await writeFile(spec,JSON.stringify({assets,name:row.plan.name,interior:row.interior}));
        }
        await runBlenderProcess(bin,['-b','--disable-autoexec',...args,'--python-exit-code','7','-P',script(program),'--',spec],signal,line=>{
          if(line.startsWith('HOUSE '))job.stage=line.slice(6);
        });
        if(row.sourceId||row.author)await rm(spec);
        if(row.author&&!row.sourceId)await rm(join(temp,'shell'),{recursive:true,force:true});
        const model=await readJson(join(temp,'model.json'));
        await rename(temp,join(dir,'model'));row.model=model;
      }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
    });
    return view(row);
  }
  function startMovie(row,mode){
    if(!['day','night','crossing'].includes(mode)||mode==='crossing'&&!row.model?.crossing)throw fail(400,'Choose a camera route available in this set.');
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
  async function admit(key,plan,sourceId=null,materials=null,interior='original',compareId=null,author=null){
    if(typeof key!=='string'||!uuid.test(key))throw fail(400,'Missing project request ID.');
    function retained(){
      const row=houses.get(key);
      if(!row)return null;
      if(JSON.stringify(row.author??null)!==JSON.stringify(author)||row.interior!==interior||row.compareId!==compareId||(row.sourceId||null)!==sourceId||JSON.stringify(row.plan)!==JSON.stringify(plan)||JSON.stringify(row.materials||null)!==JSON.stringify(materials))throw fail(409,'That request belongs to a different build.');
      return {data:view(row)};
    }
    const existing=retained();if(existing)return existing;
    await engine();
    const raced=retained();if(raced)return raced;
    if(closing||active)throw fail(409,'Wait until Blender is ready.');
    const row={id:key,created:new Date().toISOString(),plan,sourceId,materials,interior,compareId,author,model:null,movies:[],error:''};
    houses.set(key,row);return {status:202,data:startBuild(row,true)};
  }
  async function handle({path,method,body={},signal,query=new URLSearchParams()}){
    if(path!==base&&!path.startsWith(base+'/'))return null;
    const [id,action,extra]=path.slice(base.length+1).split('/');
    if(extra!==undefined)throw fail(404,'Unknown Blender resource.');
    if(!id&&method==='GET'&&query.get('view')==='canvas'){
      const rows=[...houses.values()].sort((a,b)=>b.created.localeCompare(a.created)).slice(0,16);
      return {data:{items:rows.map(r=>({id:r.id,name:r.plan.name,category:r.interior,state:view(r).state,materials:r.materials||undefined,interior:r.interior,
        rooms:r.model?.rooms.map(({id,name,floor})=>({id,name,floor:floor+1})),movies:r.movies}))}};
    }
    if(!id&&method==='GET'&&query.get('view')==='library')return {data:{ready:Boolean(await blenderBinary()),busy:active?.kind||null,
      items:[...houses.values()].sort((a,b)=>b.created.localeCompare(a.created)).map(libraryItem)}};
    if(!id&&method==='GET')return {data:{ready:Boolean(await blenderBinary()),nativeAvailable:process.platform==='win32',canInstall,busy:active?.kind||null,items:[...houses.values()].sort((a,b)=>b.created.localeCompare(a.created)).map(r=>({id:r.id,name:r.plan.name,category:r.interior,state:view(r).state,created:r.created,...versionInfo(r)}))}};
    // The acting bible: one path for the Set studio, Canvas AI and MCP clients.
    if(id==='acting'&&!action){if(!acting)throw fail(503,'Video generation is not connected.');return acting.handle({method,body});}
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
    if(id==='materials'&&method==='GET'){
      if(!action)return {data:{preset:materialPreset,resolution:'1K'}};
      if(action==='search')return {data:await searchMaterials({...Object.fromEntries(query),offset:Number(query.get('offset')||0)},signal)};
    }
    if(id==='study'&&!action&&method==='POST')return admit(body.requestId,roomStudy(body),null,null,'room-study');
    if(id==='actors'&&!action&&method==='POST'){
      const profile=validateActorInput(actorProfile,body.profile??{});
      return admit(body.requestId,readHouse({kind:'native',name:body.name}),null,null,'actor',null,profile);
    }
    if(id==='performances'&&!action&&method==='POST'){
      const spec=validateActorInput(stageProfile,body.performance);
      const actor=houses.get(spec.actorId),set=houses.get(spec.setId);
      if(actor?.interior!=='actor'||!actor.model)throw fail(400,'Choose a saved 3D actor.');
      if(!set?.model||['actor','actor-take'].includes(set.interior))throw fail(400,'Choose a finished set.');
      return admit(body.requestId,readHouse({kind:'native',name:body.name}),set.id,null,'actor-take',null,spec);
    }
    if(id==='native'&&!action&&method==='POST'){
      if(process.platform!=='win32')throw fail(409,'The isolated Blender Python worker currently requires Windows.');
      const source=body.sourceId==null?null:houses.get(body.sourceId);
      if(body.sourceId!=null&&!source?.model)throw fail(400,'Choose a completed source scene.');
      return admit(body.requestId,readHouse({kind:'native',name:body.name}),source?.id??null,null,'native',null,nativeRequest(body));
    }
    if(!id&&method==='POST'){
      const plan=readHouse(body.plan);
      if(plan.kind==='native')throw fail(400,'Use the native Blender workspace action.');
      if(plan.kind==='room-study')throw fail(400,'Use the independent room study action.');
      if(!body.brief)return admit(body.requestId,plan);
      return admit(body.requestId,plan,null,null,'authored',null,authorRequest(body));
    }
    const row=houses.get(id);if(!row)throw fail(404,'House not found.');
    if(!action&&method==='GET')return {data:view(row)};
    // Trash keeps the whole project folder in .trash (recoverable by moving it back) instead of deleting it.
    if(action==='trash'&&method==='POST'){
      if(active?.id===row.id)throw fail(409,'Stop this Blender job before moving it to the trash.');
      const bin=join(directory,'.trash');await mkdir(bin,{recursive:true});
      await rename(join(directory,row.id),join(bin,row.id+'-'+Date.now()));
      houses.delete(row.id);
      return {data:{id:row.id,trashed:true}};
    }
    // A new name for a place, stand-in or shoot (Set studio, Canvas AI and MCP alike).
    if(action==='name'&&method==='POST'){
      const name=String(body?.name||'').replace(/\s+/g,' ').trim().slice(0,80);
      if(!name)throw fail(400,'Give the new name.');
      const file=join(directory,row.id,'project.json'),saved=await readJson(file);
      if(!saved?.plan)throw fail(409,'This project could not be read.');
      await atomicJson(file,{...saved,plan:{...saved.plan,name}});
      row.plan={...row.plan,name};
      return {data:view(row)};
    }
    if(row.plan.kind==='native'&&method==='POST'&&action==='cancel'){
      if(active?.id===row.id){const job=active;job.controller.abort();await job.done;}
      return {data:view(row)};
    }
    // Make it real: the one realization path shared by the Set studio, Canvas AI and MCP clients.
    if(action==='realize'){if(!realizer)throw fail(503,'Video generation is not connected.');return realizer.handle(row,{method,body});}
    // Stage pictures: a chosen picture becomes a set camera (points, grid, solve, keep), for the Set studio, Canvas AI and MCP.
    if(action==='stage')return stage.handle(row,{method,body,query,signal});
    if(row.plan.kind==='native'&&method==='POST'&&!['resume','plan','plate','guide','room','frame'].includes(action))throw fail(400,'Continue this Blender scene with the native action.');
    if(row.plan.kind==='room-study'&&method==='POST'&&['interior','materials','movie'].includes(action))throw fail(400,'Use study with the lighting or camera you want for this room.');
    if(action==='interior'&&method==='POST'){
      if(!row.model)throw fail(409,'Finish the source project first.');
      const room=row.model.rooms.find(r=>r.id===body.roomId);
      if(body.roomId&&!room)throw fail(400,'Choose a room in this house.');
      if(body.objectId&&!row.model.designs?.[room?.id]?.items.some(item=>item.id===body.objectId))throw fail(400,'Choose an authored object in this room.');
      const author=authorRequest(body,room,row.model);
      if(body.openKitchen===true){
        const peer=room?.kind==='living'&&row.model.rooms.find(k=>k.floor===room.floor&&k.kind==='kitchen'&&k.door[0]*room.door[0]<0&&k.bounds[2]===room.bounds[2]&&k.bounds[3]===room.bounds[3]);
        if(!peer||body.objectId)throw fail(422,'Choose a complete living room facing a kitchen with matching hall frontage.');
        author.openRooms=[room.id,peer.id];
      }
      return admit(body.requestId,{...row.plan,name:name(body.name??(row.plan.name.slice(0,63)+' · '+(room?.name||'Interior')).slice(0,80))},row.id,row.materials,'authored',row.id,author);
    }
    if(action==='materials'&&method==='POST'){
      const authored=row.interior==='authored';
      if(!row.model)throw fail(409,'Finish the source project first.');
      const source=authored?row:houses.get(row.sourceId||row.id);
      if(!source?.model)throw fail(409,'The original Blender master is unavailable.');
      const interior=body.interior??row.interior;
      if(authored?interior!=='authored':!['original','studio'].includes(interior))throw fail(400,'Choose original or studio furnishings.');
      const plan={...source.plan,name:name(body.name??(source.plan.name.slice(0,62)+(interior==='studio'?' · Studio':' · PBR')))};
      const inherited=authored||interior==='studio'?row.materials:null;
      const palette=readMaterials(body.materials??inherited??undefined);
      const compareId=authored||interior==='studio'||row.interior==='studio'?row.id:null;
      return admit(body.requestId,plan,source.id,palette,interior,compareId);
    }
    if(action==='plan'){
      // A top-down plan and surface heights of a finished set, for clicking out the blocking of a shoot.
      if(!row.model||['actor','actor-take'].includes(row.interior))throw fail(400,'Choose a finished set.');
      const planJson=join(directory,row.id,'model','plan.json');
      if(method==='GET'){const plan=await readJson(planJson).catch(()=>null);return {data:{ready:Boolean(plan),running:active?.id===row.id&&active.kind==='plan',plan}};}
      if(method==='POST'){
        if(await exists(planJson))return {data:{ready:true,plan:await readJson(planJson)}};
        if(active?.id===row.id&&active.kind==='plan')return {status:202,data:{ready:false,running:true}};
        begin(row.id,'plan',async(job,signal)=>{
          row.error='';
          const dir=join(directory,row.id,'model'),temp=await mkdtemp(join(directory,row.id,'plan-'));
          try{
            await runBlenderProcess(await engine(),['-b',join(dir,'house.blend'),'--disable-autoexec','--python-exit-code','7','-P',script('./blender-set-plan.py'),'--',join(temp,'plan.png'),join(temp,'plan.json')],signal);
            await rename(join(temp,'plan.png'),join(dir,'plan.png'));await rename(join(temp,'plan.json'),planJson);
          }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
        });
        return {status:202,data:{ready:false,running:true}};
      }
    }
    // The empty set of a take: same camera and eight seconds, stand-in hidden.
    async function makePlate(camera,signal){
      const done=join(directory,row.id,'model','plate-'+camera+'.mp4');
      const temp=await mkdtemp(join(directory,row.id,'plate-'));
      try{
        await runBlenderProcess(await engine(),['-b',join(directory,row.id,'model','house.blend'),'--disable-autoexec','--python-exit-code','7','-P',script('./blender-take-plate.py'),'--',takeCamera(row,camera),temp,String(PLATE[0]),String(PLATE[1])],signal);
        const info=await readJson(join(temp,'plate.json')),out=join(temp,'plate.mp4');
        const input=info.moving?['-framerate',String(info.fps),'-i',join(temp,'frame_%04d.png')]:['-loop','1','-i',join(temp,'still.png'),'-t',String(info.frames/info.fps)];
        await run(ffmpegPath,['-v','error','-y',...input,'-r',String(info.fps),'-c:v','libx264','-pix_fmt','yuv420p','-crf','16',out],{signal,windowsHide:true});
        await atomicJson(join(directory,row.id,'model','plate-'+camera+'.json'),{moving:info.moving,fps:info.fps,frames:info.frames,size:PLATE});
        await rename(out,done);
      }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
    }
    if(action==='guide'){
      // The blocking guide: the empty set with a limbless gray pillar where the stand-in is. It
      // gives a video model the path, timing and sitting height without any stiff body motion to
      // copy, in one 832x544 reference video (two reference videos overflow a 32 GB card).
      if(row.interior!=='actor-take'||!row.model)throw fail(400,'Choose a finished take.');
      const camera=query.get('camera')||body.camera||'wide';
      // Follow to two-shot (two-person takes with a seated partner): the follow camera walks in with
      // the walker and settles on a chest-up two-shot of both; the room and gray head ovals in one render.
      // A directed camera that comes near (waist, chest or face) with two people: a gray pillar filling the frame read as a
      // thing in the room and the moving camera was ignored (C4a, 2026-11-30), so it is guided like the two-shot: the room
      // from that camera and a gray oval where each face is.
      const shotDef=/^shot-[0-3]$/.test(camera)?row.author?.shots?.[Number(camera.slice(5))]:null;
      const heads=Boolean(shotDef&&row.author?.partner&&(shotDef.keys||[]).some(k=>['waist','chest','face'].includes(k.size)));
      if(camera==='two'||heads){
        const pair=row.author?.partner;
        if(!pair)throw fail(400,'The follow to two-shot camera needs a second person in the shoot.');
        const done=join(directory,row.id,'model',camera==='two'?'guide-two.mp4':'guide-'+camera+'.mp4');
        const file=camera==='two'?'guide-two.mp4':'guide-'+camera+'.mp4';
        if(method==='GET')return {data:{ready:await exists(done),running:active?.id===row.id&&active.kind==='guide',file,moving:true,heads:true}};
        if(method==='POST'){
          if(await exists(done))return {data:{ready:true,file,moving:true,heads:true}};
          begin(row.id,'guide',async(job,signal)=>{
            row.error='';
            const temp=await mkdtemp(join(directory,row.id,'guide-'));
            try{
              const spec={partner:pair,sitAt:row.author.sitAt,heading:row.author.heading,end:row.author.end||'sit',...(heads?{camera:takeCamera(row,camera)}:{})};
              await runBlenderProcess(await engine(),['-b',join(directory,row.id,'model','house.blend'),'--disable-autoexec','--python-exit-code','7','-P',script('./blender-take-twoshot.py'),'--',temp,String(PLATE[0]),String(PLATE[1]),JSON.stringify(spec)],signal);
              const info=await readJson(join(temp,'twoshot.json')),out=join(temp,'guide.mp4');
              await run(ffmpegPath,['-v','error','-y','-framerate',String(info.fps),'-i',join(temp,'frame_%04d.png'),'-r',String(info.fps),'-c:v','libx264','-pix_fmt','yuv420p','-crf','16',out],{signal,windowsHide:true});
              await atomicJson(join(directory,row.id,'model',camera==='two'?'twoshot.json':'heads-'+camera+'.json'),{screens:info.screens,fps:info.fps,frames:info.frames});
              await rename(out,done);
            }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
          });
          return {status:202,data:{ready:false,running:true}};
        }
      }
      if(!takeCamera(row,camera))throw fail(400,'Choose one of the cameras of this shoot.');
      // The clay look: the whole set as plain gray clay with a lighter pillar, plus the empty clay still a
      // place picture is styled from (blender-place.mjs). The room's look then comes from that picture.
      if((query.get('look')||body.look)==='clay'){
        const done=join(directory,row.id,'model','guide-clay-'+camera+'.mp4'),still='clay-'+camera+'.png';
        const ready=async()=>await exists(done)&&await exists(join(directory,row.id,'model',still));
        if(method==='GET')return {data:{ready:await ready(),running:active?.id===row.id&&active.kind==='guide',file:'guide-clay-'+camera+'.mp4',still,moving:false}};
        if(method==='POST'){
          if(await ready())return {data:{ready:true,file:'guide-clay-'+camera+'.mp4',still}};
          begin(row.id,'guide',async(job,signal)=>{
            row.error='';
            const temp=await mkdtemp(join(directory,row.id,'guide-'));
            try{
              await runBlenderProcess(await engine(),['-b',join(directory,row.id,'model','house.blend'),'--disable-autoexec','--python-exit-code','7','-P',script('./blender-take-guide.py'),'--',takeCamera(row,camera),temp,String(PLATE[0]),String(PLATE[1]),JSON.stringify(row.author?.partner||null),'clay'],signal);
              const info=await readJson(join(temp,'guide.json')),out=join(temp,'guide.mp4');
              if(info.screens)await atomicJson(join(directory,row.id,'model','screens.json'),{partner:Boolean(info.partner),cameras:info.screens});
              if(info.walk)await atomicJson(join(directory,row.id,'model','walk-'+camera+'.json'),info.walk);
              await run(ffmpegPath,['-v','error','-y','-framerate',String(info.fps),'-i',join(temp,'frame_%04d.png'),'-r',String(info.fps),'-c:v','libx264','-pix_fmt','yuv420p','-crf','16','-an',out],{signal,windowsHide:true});
              await rename(join(temp,'still.png'),join(directory,row.id,'model',still));
              await rename(out,done);
            }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
          });
          return {status:202,data:{ready:false,running:true}};
        }
      }
      const done=join(directory,row.id,'model','guide-'+camera+'.mp4');
      const about=await readJson(join(directory,row.id,'model','plate-'+camera+'.json')).catch(()=>({}));
      if(method==='GET')return {data:{ready:await exists(done),running:active?.id===row.id&&active.kind==='guide',file:'guide-'+camera+'.mp4',moving:Boolean(about.moving)}};
      if(method==='POST'){
        if(await exists(done))return {data:{ready:true,file:'guide-'+camera+'.mp4',moving:Boolean(about.moving)}};
        begin(row.id,'guide',async(job,signal)=>{
          row.error='';
          const plate=join(directory,row.id,'model','plate-'+camera+'.mp4');
          if(!await exists(plate))await makePlate(camera,signal);
          const temp=await mkdtemp(join(directory,row.id,'guide-'));
          try{
            await runBlenderProcess(await engine(),['-b',join(directory,row.id,'model','house.blend'),'--disable-autoexec','--python-exit-code','7','-P',script('./blender-take-guide.py'),'--',takeCamera(row,camera),temp,String(PLATE[0]),String(PLATE[1]),JSON.stringify(row.author?.partner||null)],signal);
            const info=await readJson(join(temp,'guide.json')),out=join(temp,'guide.mp4');
            // Where each person is on each camera's frame, for naming them by side in the realization.
            if(info.screens)await atomicJson(join(directory,row.id,'model','screens.json'),{partner:Boolean(info.partner),cameras:info.screens});
              if(info.walk)await atomicJson(join(directory,row.id,'model','walk-'+camera+'.json'),info.walk);
            await run(ffmpegPath,['-v','error','-y','-i',plate,'-i',join(temp,'pillar.mov'),'-filter_complex','[0]scale='+PLATE[0]+':'+PLATE[1]+'[bg];[bg][1]overlay=format=auto,format=yuv420p','-frames:v',String(info.frames),'-r',String(info.fps),'-c:v','libx264','-crf','16','-an',out],{signal,windowsHide:true});
            await rename(out,done);
          }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
        });
        return {status:202,data:{ready:false,running:true}};
      }
    }
    // The first frame of a camera of a finished take (the empty set as that camera starts), kept in Assets: a start
    // picture is drawn on it (an insert of his feet where he stands), so the cut begins exactly there.
    if(action==='frame'&&method==='POST'){
      if(row.interior!=='actor-take'||!row.model)throw fail(400,'Choose a finished take.');
      const camera=String(body.camera||'wide');if(!takeCamera(row,camera))throw fail(400,'Choose one of the cameras of this shoot.');
      if(typeof realize?.keepImage!=='function')throw fail(503,'Assets cannot take pictures here.');
      const plate=join(directory,row.id,'model','plate-'+camera+'.mp4');
      if(!await exists(plate)){if(active)throw fail(409,'Blender is busy; ask again in a moment.');await new Promise((resolve,reject)=>{begin(row.id,'plate',async(job,signal)=>{try{row.error='';await makePlate(camera,signal);resolve();}catch(error){reject(error);throw error;}});});}
      const temp=await mkdtemp(join(directory,row.id,'frame-'));
      try{
        const out=join(temp,'frame.png');
        await run(ffmpegPath,['-v','error','-y','-ss','0.05','-i',plate,'-frames:v','1',out],{windowsHide:true});
        const name=(takeCamera(row,camera)||camera).replace(/^Performance \| /,'');
        await copyFile(out,join(directory,row.id,'model','frame-'+camera+'.png'));
        // (keep: false — only the file, for a card on a canvas: a shooting plan's first frame need not fill Assets.)
        // Where this camera stands at its first frame (from the guide's screens), so a picture drawn on the frame can take the
        // room's look from the set's stage picture that sees the room from the most similar side.
        const shot=/^shot-\d$/.test(camera)?row.author?.shots?.[Number(camera.slice(5))]?.name:'';
        const heads=await readJson(join(directory,row.id,'model','heads-'+camera+'.json')).catch(()=>null),screens=heads?.screens||(await readJson(join(directory,row.id,'model','screens.json')).catch(()=>null))?.cameras?.[shot||camera]||{};
        const view=screens.camera_start?{at:screens.camera_start.at,heading:screens.camera_start.heading}:null;
        const on=p=>Boolean(p)&&p.visible!==false,seen={walker:on(screens.walker_start)||on(screens.walker_end),partner:on(screens.partner_start)||on(screens.partner_end)};
        if(body.keep===false)return {data:{camera,file:'frame-'+camera+'.png',width:PLATE[0],height:PLATE[1],...(view?{view}:{}),seen}};
        const kept=await realize.keepImage(out,row.plan.name+' · '+name+' 첫 장면');
        return {data:{pictureAssetId:kept.assetId,camera,file:'frame-'+camera+'.png',width:PLATE[0],height:PLATE[1]}};
      }finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}
    }
    if(action==='plate'){
      // The empty set as the "where" reference for a full video-model generation.
      if(row.interior!=='actor-take'||!row.model)throw fail(400,'Choose a finished take.');
      const camera=query.get('camera')||body.camera||'wide';
      if(!takeCamera(row,camera))throw fail(400,'Choose one of the cameras of this shoot.');
      const done=join(directory,row.id,'model','plate-'+camera+'.mp4');
      const about=await readJson(join(directory,row.id,'model','plate-'+camera+'.json')).catch(()=>({}));
      if(method==='GET')return {data:{ready:await exists(done),running:active?.id===row.id&&active.kind==='plate',file:'plate-'+camera+'.mp4',moving:Boolean(about.moving)}};
      if(method==='POST'){
        if(await exists(done))return {data:{ready:true,file:'plate-'+camera+'.mp4',moving:Boolean(about.moving)}};
        begin(row.id,'plate',async(job,signal)=>{row.error='';await makePlate(camera,signal);});
        return {status:202,data:{ready:false,running:true}};
      }
    }
    if(action==='room'){if(!places)throw fail(503,'Picture editing is not connected.');return places.handle(row,{method,query,body});}
    if(/^(frame-(wide|close|shot-[0-3])|clay-(wide|close|shot-[0-3])|room-(wide|close|shot-[0-3])-[0-9a-f]{8}|sheet-[0-9a-f]{8}|stage-(?:(?:grid|overlay|clay)-)?[0-9a-f]{8})\.png$/.test(action)&&['GET','HEAD'].includes(method)&&await exists(join(directory,row.id,'model',action)))
      return {file:{handle:await open(join(directory,row.id,'model',action),'r'),mime:'image/png',cacheKey:id+action}};
    // A spin of the place and its frames to pick from (blender-spin.mjs).
    if(/^spin-[0-9a-f]{8}-t\d{3}\.jpg$/.test(action)&&['GET','HEAD'].includes(method)&&await exists(join(directory,row.id,'model',action)))
      return {file:{handle:await open(join(directory,row.id,'model',action),'r'),mime:'image/jpeg',cacheKey:id+action}};
    if(/^spin-[0-9a-f]{8}(-guide)?\.mp4$/.test(action)&&['GET','HEAD'].includes(method)&&await exists(join(directory,row.id,'model',action)))
      return {file:{handle:await open(join(directory,row.id,'model',action),'r'),mime:'video/mp4',cacheKey:id+action}};
    if(/^(plate-(wide|close|shot-[0-3])|guide-(wide|close|two|shot-[0-3])|guide-clay-(wide|close|shot-[0-3]))\.mp4$/.test(action)&&['GET','HEAD'].includes(method)&&await exists(join(directory,row.id,'model',action)))
      return {file:{handle:await open(join(directory,row.id,'model',action),'r'),mime:'video/mp4',cacheKey:id+action}};
    if(action==='plan.png'&&['GET','HEAD'].includes(method)&&row.model&&await exists(join(directory,row.id,'model','plan.png')))
      return {file:{handle:await open(join(directory,row.id,'model','plan.png'),'r'),mime:'image/png',cacheKey:id+action}};
    if(action==='resume'&&method==='POST')return {status:202,data:startBuild(row,false)};
    if(action==='movie'&&method==='POST')return {status:202,data:startMovie(row,body.mode)};
    if(!row.model||!['HEAD','GET'].includes(method))throw fail(404,'File unavailable.');
    const dir=join(directory,id);
    const m=/^tour-(day|night|crossing)\.mp4$/.exec(action);
    if(m&&row.movies.includes(m[1]))return {file:{handle:await open(join(dir,m[1]+'.mp4'),'r'),mime:'video/mp4',cacheKey:id+action}};
    let files=new Set(['house.blend','house.glb','exterior-day.jpg','exterior-night.jpg',...row.plan.floors.map((f,i)=>'floor-'+String(i+1).padStart(2,'0')+'.jpg')]);
    for(const room of [...row.model.rooms,...(row.model.shots||[])])for(const mode of ['day','night'])files.add(room.id+'-'+mode+'.jpg');
    if(row.model.environmentPreview)files.add('environment.jpg');
    for(const id of Object.keys(row.model.designs??{}))files.add(id+'-clay.jpg');
    if(row.model.study)files=new Set(['house.blend',...row.model.panoramas,...[...row.model.rooms,...row.model.shots].map(item=>item.id+'-day.jpg')]);
    if(row.model.native){
      files=new Set(['house.blend',...(row.model.preview?['preview.jpg']:[])]);
      const index=/^export-(0|[1-9]\d{0,4})\.bin$/.exec(action);
      const exported=index&&row.model.exports[Number(index[1])];
      if(exported){
        // Stills and films play in the page; every other export (scripts, HTML, data) stays a download.
        let mime='application/octet-stream';
        if(/\.mp4$/i.test(exported))mime='video/mp4';
        else if(/\.jpe?g$/i.test(exported))mime='image/jpeg';
        else if(/\.png$/i.test(exported))mime='image/png';
        return {file:{handle:await open(join(dir,'model','exports',exported),'r'),mime,cacheKey:id+action}};
      }
    }
    if(action==='preview'){
      const shot=query.get('shot');
      const exportIndex=row.model.native&&/^export-(0|[1-9]\d{0,4})\.bin$/.exec(shot||'');
      const exportName=exportIndex&&row.model.exports[Number(exportIndex[1])];
      if(exportIndex&&!/\.jpe?g$/i.test(exportName||''))throw fail(400,'Choose a rendered still.');
      const stagePicture=!exportIndex&&shot===stageCover(row);
      if(!exportIndex&&!stagePicture&&(!files.has(shot)||!shot.endsWith('.jpg')))throw fail(400,'Choose a rendered house still.');
      const {default:sharp}=await import('sharp');
      const {data,info}=await sharp(exportIndex?join(dir,'model','exports',exportName):join(dir,'model',shot)).resize({width:720,height:480,fit:'inside',withoutEnlargement:true}).webp({quality:75}).toBuffer({resolveWithObject:true});
      return {data:{id,shot,preview:{mimeType:'image/webp',width:info.width,height:info.height,data:data.toString('base64')}}};
    }
    if(!files.has(action))throw fail(404,'Unknown model file.');
    return {file:{handle:await open(join(dir,'model',action),'r'),mime:action.endsWith('.jpg')?'image/jpeg':action.endsWith('.glb')?'model/gltf-binary':'application/octet-stream',cacheKey:id+action}};
  }
  const stage=createStage({directory,self:request=>handle(request),engine,runBlender:runBlenderProcess,script,readAsset:realize?.readAsset||null,rowOf:id=>houses.get(id),
    spin:{video:realize?.video||null,gpuTurn:gpu.turn,ffmpegPath,run,keepImage:realize?.keepImage||null}});
  const places=realize?.imageEdit?createPlacePictures({directory,self:request=>handle(request),imageEdit:realize.imageEdit,environments:()=>realize.video.environments(),readAsset:realize.readAsset,stagePicture:stage.pictureFor,nearestStage:stage.nearestPicture}):null;
  const realizer=realize?createRealizer({directory,self:request=>handle(request),ffmpegPath,run,gpu,video:realize.video,characters:realize.characters,gallery:realize.gallery,places}):null;
  const acting=realize?.gallery?createActing({directory,video:realize.video,characters:realize.characters,gallery:realize.gallery}):null;
  return {handle,busy:()=>Boolean(active),async close(){closing=true;realizer?.close();acting?.close();places?.close();active?.controller.abort();await active?.done?.catch(()=>{});}};
}
