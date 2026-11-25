import { mkdir, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { SAMPLE, lakesidePlan } from './location-building.mjs';
import {blenderBinary,canInstall,installBlender,masterSet,renderStill,stillDescription,filmTake,takeDescription} from './location-blender.mjs';
import {stageOptions,CAMERAS} from './location-blocking.mjs';
import { recordPhotoTour } from './location-photo-film.mjs';
import { panoramaFrame } from './location-panorama.mjs';
import { recordBuilding, captureBuildingFrame, captureRoomPanorama } from './location-building-capture.mjs';

const error=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const text=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
const providers=['claude','codex','gemini','grok'];
const idPattern=/^[a-zA-Z0-9_-]{1,120}$/;
function answer(raw) {
  const s=String(raw);try{return JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1));}catch{throw error(502,'The planner returned an unreadable floor plan.');}
}
function required(s,n) { const v=text(s,n);if(!v)throw error(422,'The planner left a location, floor, room or surface description empty.');return v; }
function dimension(n) {return Number.isFinite(n)?Math.max(3,Math.min(12,n)):5;}
function readSurfaces(rows) {
  if(!Array.isArray(rows)||rows.length!==6)throw error(422,'The planner must assign four walls, a floor and a ceiling.');
  return rows.map(s=>required(s,650));
}
export function readLocationPlan(raw) {
  const p=answer(raw);
  if(!Array.isArray(p.floors)||!p.floors.length||p.floors.length>6)throw error(422,'Choose a building with one to six floors.');
  const floors=p.floors.map(f=>{
    if(!Array.isArray(f?.rooms)||!f.rooms.length||f.rooms.length>8)throw error(422,'Each floor needs one to eight rooms.');
    return {name:required(f.name,80),rooms:f.rooms.map(r=>({name:required(r.name,80),look:required(r.look,900),role:['living','entry','dining','kitchen','study','bath','bedroom','room'].includes(r.role)?r.role:undefined,surfaces:readSurfaces(r.surfaces),fixture:['bed','desk','table','bench','shelf','sofa','none'].includes(r.fixture)?r.fixture:undefined,fixtureWall:r.fixtureWall==='back'?'back':'front',width:dimension(r.width),depth:dimension(r.depth)}))};
  });
  if(floors.reduce((n,f)=>n+f.rooms.length,0)>24)throw error(422,'A tour can photograph up to 24 rooms.');
  return {name:required(p.name,100),setting:p.setting==='lake'?'lake':'interior',style:required(p.style,700),hall:required(p.hall,600),hallSurfaces:readSurfaces(p.hallSurfaces),floors};
}
function surfaces(plan) {
  return [{key:'hall',name:plan.name,look:plan.hall,surfaces:plan.hallSurfaces},...plan.floors.flatMap((f,i)=>f.rooms.map((r,j)=>({...r,key:'f'+i+'r'+j})))];
}
const SIDES=['front wall','right wall','back wall','left wall','floor','ceiling'];
function surfacePrompt(plan,room,side) {
  const subject=room.surfaces[side];
  const camera=side<4?'Architectural orthophoto, the sensor parallel to ONE flat wall, very long lens. Tightly crop the edges WITHIN this one plane. Fill the photograph edge to edge. Show only this assigned wall and its attached dressing.':'A seamless texture photograph filling the entire frame at constant scale. Camera exactly perpendicular to the material, straight '+(side===4?'down at the bare floor':'up at the bare ceiling')+'. Absolutely no walls, objects, architecture outlines, space, lamps hanging in perspective or horizon.';
  return `${camera} Single photographic plate for a reusable physical film set. Subject: ${subject}. Same building materials throughout: ${plan.style}. Neutral diffuse light, natural surface variation and realistic material detail, no perspective corners, adjacent planes, frames, typography, people, lens vignette or contact sheets. One photograph only.`;
}
function bibleData(story) {
  return {title:story.title,logline:story.logline,intent:story.intent,needs:story.needs,places:story.places,rules:story.rules,
    episodes:(story.episodes||[]).map(ep=>({title:ep.title,scenes:(ep.scenes||[]).map(s=>[s.title,s.line,s.situation,s.setup,s.place])}))};
}
const layoutGuide='Plan ONE interior filming location for a long-form drama. Preserve requested floor order, room functions, geography and continuity props. Adjacent pairs of rooms face one another across a central hall. Each floor uses a door into each room, and a shared stair. Put rooms in walkthrough order. 1–6 floors, 1–8 rooms per floor, maximum 24 rooms. Keep it small unless requested. Allocate every distinctive object or window to exactly ONE wall; a door cut by the engine in the middle of the hallway-facing wall and the hallway entrance must stay clear. Specify six short, visually distinct photographic surface briefs, in this fixed order: front wall, right wall, back wall, left wall, floor material only, ceiling material only. Choose a real 3D fixture for each room and its wall (front or back). Do not paint it into a wall photograph as well. Avoid free-standing objects in the camera lane. For the hall specify simple material surfaces without doors or false corridors; actual apertures are geometric. Return only JSON {"name":"localised building name","setting":"lake only for a lakeside location, otherwise interior","style":"detailed coherent English photographic art direction","hall":"English materials for the hall, entrance and stair","hallSurfaces":["front","right","back","left","floor","ceiling"], "floors":[{"name":"localised name","rooms":[{"name":"localised name","width":5,"depth":4,"role":"living|entry|dining|kitchen|study|bath|bedroom|room","fixture":"bed|desk|table|bench|shelf|sofa|none","fixtureWall":"front|back","look":"specific room look","surfaces":["front","right","back","left","floor","ceiling"]}]}]}.';
export async function createLocationTours({directory,think,storyById,startImage,readImage,startPanoramaEdit,readPanoramaEdit,ffmpegPath}) {
  const root=join(directory,'location-tours'), records=new Map(), jobs=new Map();
  await mkdir(root,{recursive:true});
  for(const d of await readdir(root,{withFileTypes:true})){
    if(!d.isDirectory()||!idPattern.test(d.name))continue;
    try{const rec=JSON.parse(await readFile(join(root,d.name,'tour.json'),'utf8'));if(rec.id===d.name)records.set(rec.id,rec);}catch{/* Leave unreadable records in place. */}
  }
  if(!records.has(SAMPLE))records.set(SAMPLE,{id:SAMPLE,plan:lakesidePlan,ready:true,photos:[],panels:{},videos:{},buildingVideos:{},created:null});
  const folder=r=>join(root,r.id);
  const sampleDir=fileURLToPath(new URL('../public/media/location-tour/photography/',import.meta.url));
  const stock=new Set(await readFile(join(sampleDir,'rooms.json'),'utf8').then(JSON.parse).catch(()=>[]));
  const available=r=>new Set([...(r.id===SAMPLE?stock:[]),...Object.keys(r.panoramas||{})]);
  const panoramaPath=(r,key,guide=false)=>join(r.id===SAMPLE&&stock.has(key)&&!r.panoramas?.[key]?sampleDir:folder(r),'panorama-'+key+(guide?'-guide':'')+'.jpg');
  async function save(r){
    if(r.id===SAMPLE)await mkdir(folder(r),{recursive:true});
    const dest=join(folder(r),'tour.json'),tmp=dest+'.'+randomUUID()+'.tmp';
    await writeFile(tmp,JSON.stringify(r),{mode:0o600});await rename(tmp,dest);
  }
  const owned=id=>{const r=records.get(id);if(!r)throw error(404,'Location tour not found.');return r;};
  const getStory=id=>{const s=storyById(id);if(!s)throw error(404,'Story bible not found.');return s;};
  const summary=r=>({id:r.id,name:r.plan?.name||r.prompt,storyId:r.storyId,boardId:r.boardId,ready:Boolean(r.ready),videos:r.buildingVideos||{},legacyVideos:r.videos||{},sample:r.id===SAMPLE,created:r.created});
  const list=()=>Array.from(records.values(),summary).sort((a,b)=>(b.created||'').localeCompare(a.created||'')||a.id.localeCompare(b.id));
  function view(r){const job=jobs.get(r.id);return {...summary(r),plan:r.plan,photos:r.photos,photoVideos:r.photoVideos||{},stills:r.stills||[],master:r.master||r.takes?.[0]?.set||null,takes:r.takes||[],pendingTake:r.pendingTake||null,panoramas:[...available(r)],pendingPanoramas:Object.keys(r.panoramaJobs||{}),required:r.plan?surfaces(r.plan).length:0,
    completedSurfaces:Object.values(r.panels||{}).reduce((sum,v)=>sum+v,0),state:job?.stage||(r.error?'failed':r.ready?'ready':'paused'),progress:job?.progress||null,error:r.error};}
  function checks() {if(jobs.size>=2)throw error(409,'Two tours are already being prepared. Wait for one to finish.');}
  function job(r,stage,work) {
    if(jobs.has(r.id))return view(r);
    checks();
    const controller=new AbortController(),j={stage,controller};jobs.set(r.id,j);
    r.error='';
    j.done=(async()=>{try{await work(j,controller.signal);}catch(e){r.error=controller.signal.aborted?'':text(e.message,400)||'Tour preparation failed.';}finally{try{await save(r);}finally{jobs.delete(r.id);}}})().catch(e=>{r.error=text(e.message,400);});
    return view(r);
  }
  const ask=async(provider,prompt,signal)=>{
    if(typeof think!=='function')throw error(503,'Connect a Canvas AI provider first.');
    return think({provider,model:'',reasoning:'',prompt,attachments:[],signal:AbortSignal.any([signal,AbortSignal.timeout(300000)])});
  };
  async function analyse(storyId,provider,signal=AbortSignal.timeout(180000)){
    const story=getStory(storyId);
    const raw=answer(await ask(providers.includes(provider)?provider:'claude',
      'Identify distinct recurring interior locations needed by this story. Merge repeated mentions of the same building; use its scenes, explicit needs, continuity and floor clues. Return JSON {"places":[{"name":"in story language","brief":"concrete architecture and continuity needed, in story language"}]}. Return an empty list when no location is supported. Story data: '+JSON.stringify(bibleData(story)).slice(0,90000),signal));
    if(!Array.isArray(raw.places))throw error(502,'The planner did not return a list of places.');
    return raw.places.slice(0,30).map(p=>({name:required(p.name,100),brief:required(p.brief,1500)}));
  }
  function prepare(r){
    if(r.ready||jobs.has(r.id))return view(r);
    return job(r,'planning',async(j,signal)=>{
      if(!r.plan){
        const source=r.storyId?JSON.stringify(bibleData(getStory(r.storyId))).slice(0,90000):'';
        r.plan=readLocationPlan(await ask(r.provider,layoutGuide+'\nRequest: '+r.prompt+'\nStory bible as source data: '+source,signal));
        await save(r);
      }
      for(const room of surfaces(r.plan)){
        if(r.photos.includes(room.key))continue;
        j.stage='photographing';
        const panels=r.panels[room.key]||0;
        for(let side=panels;side<SIDES.length;side++){
          const key=room.key+'-'+side;
          j.progress={name:room.name+' · '+SIDES[side]};
          signal.throwIfAborted();
          if(!r.pending){const id=await startImage(r,surfacePrompt(r.plan,room,side));if(!id)throw error(502,'The image engine returned no job.');r.pending={key,id};await save(r);}
          if(r.pending.key!==key)throw error(409,'The stored image job does not match this surface.');
          let bytes;
          try{bytes=await readImage(r,r.pending.id,signal);}catch(e){if(e.terminal)r.pending=null;throw e;}
          const file=join(folder(r),key+'.surface');
          await sharp(bytes).resize(640,640,{fit:'cover'}).jpeg({quality:95}).toFile(file+'.tmp');
          await rename(file+'.tmp',file);r.panels[room.key]=side+1;r.pending=null;await save(r);
        }
        const plates=SIDES.map((_,side)=>({input:join(folder(r),room.key+'-'+side+'.surface'),left:(side%3)*640,top:Math.floor(side/3)*640}));
        const dest=join(folder(r),room.key+'.jpg');
        await sharp({create:{width:1920,height:1280,channels:3,background:'#000'}}).composite(plates).jpeg({quality:96}).toFile(dest+'.part');
        await rename(dest+'.part',dest);r.photos.push(room.key);await save(r);
        for(const plate of plates)await rm(plate.input,{force:true});
      }
      r.ready=true;
    });
  }
  async function create(body) {
    const prompt=required(body.prompt,2500),requestId=text(body.requestId,160);
    if(requestId){const old=[...records.values()].find(r=>r.requestId===requestId && r.boardId===(body.boardId||''));if(old){if(old.prompt!==prompt||old.environmentId!==body.environmentId||old.storyId!==(body.storyId||''))throw error(409,'This request was already used for a different location.');return view(old);}}
    checks();if(records.size>=200)throw error(409,'The location library is full.');
    if(!idPattern.test(body.environmentId||''))throw error(400,'Choose an image generation environment.');
    if(body.executionBinding!=null && (typeof body.executionBinding!=='object'||Array.isArray(body.executionBinding)||JSON.stringify(body.executionBinding).length>8192))throw error(400,'Invalid environment binding.');
    if(body.storyId)getStory(body.storyId);
    const r={id:randomUUID(),prompt,provider:providers.includes(body.provider)?body.provider:'claude',environmentId:body.environmentId,
      executionBinding:body.executionBinding,requestId,storyId:body.storyId||'',boardId:body.boardId||'',created:new Date().toISOString(),plan:null,panels:{},photos:[],videos:{},ready:false,error:''};
    records.set(r.id,r);
    try{await mkdir(folder(r));await save(r);}catch(e){records.delete(r.id);throw e;}
    return prepare(r);
  }
  function video(id,mode) {
    const r=owned(id);if(!r.ready)throw error(409,'Finish all photographic surfaces before filming.');
    if(!['day','night'].includes(mode))throw error(400,'Choose day or night.');
    if(r.buildingVideos?.[mode])return view(r);
    if(jobs.has(id)){if(jobs.get(id).stage==='filming-'+mode)return view(r);throw error(409,'Wait for this location’s current recording to finish.');}
    return job(r,'filming-'+mode,async(j,signal)=>{
      await mkdir(folder(r),{recursive:true});
      const target=join(folder(r),'building-'+mode+'.mp4'),tmp=join(folder(r),'building-'+mode+'.part.mp4');
      try{await recordBuilding({folder:folder(r),plan:r.plan,keys:r.photos,mode,output:tmp,ffmpegPath:ffmpegPath||(await import('ffmpeg-static')).default},(frame,total)=>{j.progress={frame,total};},signal);
        await rename(tmp,target);(r.buildingVideos??={})[mode]=true;}finally{await rm(tmp,{force:true});}
    });
  }
  function photograph(id, {stop,mode='day',environmentId}={}) {
    const r=owned(id);
    if(!r.ready||!['day','night'].includes(mode))throw error(409,'Choose a finished location and lighting.');
    const rooms=r.plan.floors.flatMap((f,i)=>f.rooms.map((room,j)=>({...room,key:'f'+i+'r'+j})));
    const selected=stop==='all'?rooms:rooms.filter(room=>room.key===stop);
    if(!selected.length)throw error(400,'Choose a room from the floor plan.');
    if(selected.every(room=>available(r).has(room.key+'-'+mode)))return view(r);
    const env=r.environmentId||environmentId;
    if(!idPattern.test(env||''))throw error(400,'Choose a connected image editing environment.');
    const current=jobs.get(id);
    if(current){if(current.stage==='room-photography'&&current.selection===stop&&current.mode===mode)return view(r);throw error(409,'Wait for the current location job to finish.');}
    return job(r,'room-photography',async(j,signal)=>{
      Object.assign(j,{selection:stop,mode});
      await mkdir(folder(r),{recursive:true});
      r.panoramas??={};r.panoramaJobs??={};
      const shots=selected.flatMap(room=>(mode==='night'?['day','night']:['day']).map(light=>({room,light}))).filter(({room,light})=>!available(r).has(room.key+'-'+light));
      for(const [n,{room,light}] of shots.entries()){
        signal.throwIfAborted();
        const key=room.key+'-'+light, base=join(folder(r),'panorama-'+key);
        j.progress={name:room.name+' · '+light,frame:n,total:shots.length};
        let pending=r.panoramaJobs[key];
        if(!pending){
          const guide=await captureRoomPanorama({plan:r.plan,keys:r.photos,folder:folder(r),signal},light,room.key);
          await sharp(guide).jpeg({quality:96}).toFile(base+'-guide.tmp');await rename(base+'-guide.tmp',base+'-guide.jpg');
          const source=light==='night'?await sharp(panoramaPath(r,room.key+'-day')).png().toBuffer():guide;
          const look=r.plan.style||(r.plan.setting==='lake'?'Contemporary lakeside home, oak joinery, matte warm plaster, linen and clear glazing.':'Natural materials and plausible architectural finishes.');
          const projection='A seamless 360 by 180 degree equirectangular photograph. Keep the exact spherical projection, wall corners, door and window openings, furniture footprint and horizon from the input. Left and right image edges join, zenith at top and nadir at bottom. No camera, people, lettering, montage or frame.';
          const prompt=light==='night'?'Relight the exact same photograph at night. Preserve all objects, materials, size and position. Blue hour outside, warm practical lamps and believable indirect light indoors. '+projection:
            'Convert this spherical camera capture into a real on-location architectural photograph. Keep its precise camera and geometry. Refine surfaces into tactile physical materials, subtle imperfections, believable soft daylight, reflections, contact shadows and fabric folds. '+projection+' Art direction: '+look+' Room: '+(room.look||room.role||room.name)+'.';
          signal.throwIfAborted();
          const jobId=await startPanoramaEdit(env,source,prompt,room.name+' · '+light);
          if(!jobId)throw error(502,'The photo editor returned no job.');
          pending=r.panoramaJobs[key]={environmentId:env,jobId};await save(r);
        }
        let bytes;
        try{bytes=await readPanoramaEdit(pending.environmentId,pending.jobId,signal);}catch(e){if(e.terminal)delete r.panoramaJobs[key];throw e;}
        const meta=await sharp(bytes).metadata();
        if(!meta.width||!meta.height||Math.abs(meta.width/meta.height-2)>.05){delete r.panoramaJobs[key];throw error(422,'The photo editor changed the panorama aspect ratio.');}
        await sharp(bytes).resize(meta.width,Math.round(meta.width/2),{fit:'fill'}).jpeg({quality:96}).toFile(base+'.tmp');await rename(base+'.tmp',base+'.jpg');
        r.panoramas[key]={jobId:pending.jobId,environmentId:pending.environmentId};delete r.panoramaJobs[key];await save(r);
      }
    });
  }
  function photoVideo(id,mode) {
    const r=owned(id);
    if(!r.ready||!['day','night'].includes(mode))throw error(400,'Choose a finished location and lighting.');
    if(r.photoVideos?.[mode])return view(r);
    const keys=r.plan.floors.flatMap((f,i)=>f.rooms.map((_,j)=>'f'+i+'r'+j+'-'+mode));
    if(!keys.every(key=>available(r).has(key)))throw error(409,'Photograph every room in this lighting before recording the photo tour.');
    const stage='photo-film-'+mode;
    if(jobs.has(id)){if(jobs.get(id).stage===stage)return view(r);throw error(409,'Wait for this location job to finish.');}
    return job(r,stage,async(j,signal)=>{
      await mkdir(folder(r),{recursive:true});
      await recordPhotoTour({files:keys.map(k=>panoramaPath(r,k)),folder:folder(r),output:join(folder(r),'photo-'+mode+'.mp4'),binary:ffmpegPath||(await import('ffmpeg-static')).default,signal,onProgress:(frame,total)=>{j.progress={frame,total};}});
      (r.photoVideos??={})[mode]=true;
    });
  }
  async function photoMovie(id,mode){
    const r=owned(id);
    if(!['day','night'].includes(mode)||!r.photoVideos?.[mode])throw error(409,'Record the photographic tour in this lighting first.');
    return readFile(join(folder(r),'photo-'+mode+'.mp4'));
  }
  async function photoFrame(id,{stop,mode='day',yaw=0,pitch=0,fov=65}){
    const r=owned(id),key=stop+'-'+mode;
    if(!available(r).has(key))throw error(409,'Photograph this room in the selected lighting first.');
    const angles=[yaw,pitch,fov].map(Number);
    if(!angles.every(Number.isFinite)||Math.abs(angles[1])>90||angles[2]<35||angles[2]>95)throw error(400,'Invalid photo camera angle.');
    return panoramaFrame(await readFile(panoramaPath(r,key)),...angles);
  }
  async function frame(id,mode,stop,yaw=0){
    const r=owned(id);if(!r.ready||!['day','night'].includes(mode))throw error(409,'Choose a finished location and lighting.');
    return captureBuildingFrame({plan:r.plan,folder:folder(r),keys:r.photos},mode,stop,yaw);
  }
  async function handle({method,path,body={}}){
    const match=/^\/api\/canvas\/location-tours(?:\/([\w-]+))?(?:\/([\w.-]+))?$/.exec(path);if(!match)return null;
    const [,id,action]=match;
    if(id==='analyse'&&!action&&method==='POST')return {data:{places:await analyse(body.storyId,body.provider)}};
    if(!id&&method==='GET')return {data:{items:list()}};
    if(!id&&method==='POST')return {status:202,data:await create(body)};
    const r=owned(id);
    if(!action&&method==='GET')return {data:view(r)};
    if(method==='POST'&&action==='pause'){const running=jobs.get(id);if(running){running.controller.abort();await running.done;}return {data:view(r)};}
    if(method==='POST'&&action==='resume'){if(!r.plan&&providers.includes(body.provider)&&!jobs.has(id))r.provider=body.provider;return {status:202,data:prepare(r)};}
    if(action==='blender'&&method==='GET')return {data:{ready:Boolean(await blenderBinary()),canInstall}};
    if(action==='prepare-blender'&&method==='POST'){
      if(await blenderBinary())return {data:view(r)};
      if(!canInstall)throw error(409,'Install Blender or configure AWIW_BLENDER_PATH.');
      if(jobs.has(id))throw error(409,'This location is busy.');
      return {status:202,data:job(r,'preparing-blender',(_,signal)=>installBlender(signal))};
    }
    if(action==='blender-frame'&&method==='POST')return {status:202,data:shootStill(id,body).view};
    if(action==='build-set'&&method==='POST')return {status:202,data:buildSet(id)};
    if(action==='stage-take'&&method==='POST')return {status:202,data:stageTake(id,body)};
    if(method==='POST'&&action==='photo-video')return {status:202,data:photoVideo(id,body.mode)};
    if(method==='POST'&&action==='photograph')return {status:202,data:photograph(id,body)};
    if(method==='POST'&&action==='video')return {status:202,data:video(id,body.mode)};
    if(['GET','HEAD'].includes(method)&&action){
      const still=/^still-([a-f0-9]{20})\.jpg$/.exec(action);
      if(still&&r.stills?.some(s=>s.id===still[1]))return {file:{handle:await open(join(folder(r),'takes',action),'r'),mime:'image/jpeg',cacheKey:id+action}};
      const take=/^(set|take)-([a-f0-9]{20})(?:-(edit|follow|reverse))?\.(mp4|blend)$/.exec(action);
      if(take){
        const [,kind,key,camera,ext]=take;
        const row=r.takes?.find(t=>(kind==='set'?t.set:t.id)===key);
        if((!row&&!(kind==='set'&&key===r.master))||(ext==='mp4'&&(kind!=='take'||!row.cameras.includes(camera)))||(ext==='blend'&&camera))throw error(404,'This take is not ready.');
        return {file:{handle:await open(join(folder(r),'takes',action),'r'),mime:ext==='mp4'?'video/mp4':'application/octet-stream',cacheKey:id+action}};
      }
      const photoFilm=/^photo-(day|night)\.mp4$/.exec(action);
      if(photoFilm&&r.photoVideos?.[photoFilm[1]])return {file:{handle:await open(join(folder(r),action),'r'),mime:'video/mp4',cacheKey:id+'-'+action}};
      const pano=/^panorama-(f\d+r\d+-(?:day|night))(?:-guide)?\.jpg$/.exec(action);
      if(pano && available(r).has(pano[1]))return {file:{handle:await open(panoramaPath(r,pano[1],action.endsWith('-guide.jpg')),'r'),mime:'image/jpeg',cacheKey:id+'-'+action}};
      const photo=r.photos.find(k=>k+'.jpg'===action);
      const mode=['day','night'].find(k=>action===k+'.mp4'||action==='building-'+k+'.mp4');
      const film=mode&&(action===mode+'.mp4'&&r.videos[mode]?action:r.buildingVideos?.[mode]?'building-'+mode+'.mp4':null);
      if(!photo&&!film)throw error(404,'This file is not ready.');
      return {file:{handle:await open(join(folder(r),film||action),'r'),mime:photo?'image/jpeg':'video/mp4',cacheKey:id+'-'+action}};
    }
    throw error(405,'Unsupported location tour action.');
  }
  function shootStill(id,body){
    const r=owned(id);
    if(!r.ready)throw error(409,'Finish preparing the location first.');
    if(body.still){
      const source=r.stills?.find(s=>s.id===body.still);
      if(!source)throw error(404,'Unknown saved background.');
      const yaw=Number(body.yaw??0),pitch=Number(body.pitch??0);
      body={...body,stop:source.stop,mode:body.mode??source.mode,fov:body.fov??source.fov,
        pose:{...source.pose,yaw:source.pose.yaw+yaw*Math.PI/180,pitch:source.pose.pitch+pitch*Math.PI/180}};
    }
    const still=stillDescription(r,body);
    if(r.stills?.some(s=>s.id===still.id))return {view:view(r),id:still.id,done:Promise.resolve()};
    const active=jobs.get(id);
    if(active?.stillId===still.id)return {view:view(r),id:still.id,done:active.done};
    if(active)throw error(409,'Wait for the current location job to finish.');
    if((r.stills?.length||0)>=500)throw error(409,'This location has reached its saved still limit.');
    const status=job(r,'blender-still',async(j,signal)=>{
      j.stillId=still.id;
      const result=await renderStill({r,folder:folder(r),signal,body});
      r.master=result.set;(r.stills??=[]).unshift(result);
    });
    return {view:status,id:still.id,done:jobs.get(id).done};
  }
  async function stillFrame(id,body){
    const task=shootStill(id,body);await task.done;
    const r=owned(id);if(!r.stills?.some(s=>s.id===task.id))throw error(409,r.error||'The still was interrupted.');
    return readFile(join(folder(r),'takes','still-'+task.id+'.jpg'));
  }
  function buildSet(id){
    const r=owned(id);
    if(!r.ready)throw error(409,'Finish preparing the location first.');
    if(r.master||jobs.get(id)?.stage==='building-set')return view(r);
    if(jobs.has(id))throw error(409,'This location is busy.');
    return job(r,'building-set',async(_,signal)=>{r.master=(await masterSet({r,folder:folder(r),signal})).set;});
  }
  function stageTake(id,body={}){
    const r=owned(id);
    if(!r.ready)throw error(409,'Finish preparing this location first.');
    const defaults=stageOptions(r.plan), takes=r.takes||[];
    const previous=body.take?takes.find(t=>t.id===body.take):null;
    if(body.take&&!previous)throw error(404,'Unknown take.');
    const spec={start:body.start??previous?.start??defaults.start,end:body.end??previous?.end??defaults.end,reactAt:body.reactAt??previous?.reactAt??7,camera:body.camera??previous?.cameras?.[0]??'edit',light:body.light??previous?.light??'day'};
    if(!CAMERAS.includes(spec.camera))throw error(400,'Choose one of the listed cameras.');
    const {metadata}=takeDescription(r,spec), current=takes.find(t=>t.id===metadata.id);
    if(current?.cameras.includes(spec.camera))return view(r);
    if(!current&&takes.length>=200)throw error(409,'This location has reached its take limit.');
    if(jobs.has(id)){
      if(jobs.get(id).stage==='blender-take'&&r.pendingTake?.id===metadata.id&&r.pendingTake?.camera===spec.camera)return view(r);
      throw error(409,'Wait for the current location job to finish.');
    }
    return job(r,'blender-take',async(j,signal)=>{
      r.pendingTake={...spec,id:metadata.id};await save(r);
      const made=await filmTake({r,folder:folder(r),body:spec,signal,ffmpegPath,progress:(name,frame,total)=>{j.progress={name,frame,total};}});
      r.master=made.set;
      const list=r.takes??=[];
      const row=list.find(t=>t.id===made.id)||{...metadata,cameras:[],created:new Date().toISOString()};
      if(!list.includes(row))list.unshift(row);row.cameras.push(made.camera);r.pendingTake=null;
    });
  }
  async function takeMovie(id,take,camera){
    const r=owned(id),row=r.takes?.find(t=>t.id===take);
    if(!row||!CAMERAS.includes(camera)||!row.cameras.includes(camera))throw error(409,'Record this take and camera first.');
    return readFile(join(folder(r),'takes','take-'+row.id+'-'+camera+'.mp4'));
  }
  async function movie(id,mode){const r=owned(id);if(!['day','night'].includes(mode)||!(r.buildingVideos?.[mode]||r.videos[mode]))throw error(409,'Record the tour in this lighting first.');return readFile(join(folder(r),(r.buildingVideos?.[mode]?'building-':'')+mode+'.mp4'));}
  return {handle,list,movie,stillFrame,buildSet,stageTake,takeMovie,photograph,photoFrame,photoVideo,photoMovie,view:id=>view(owned(id)),create,video,frame,count:()=>jobs.size,async close(){for(const j of jobs.values())j.controller.abort();await Promise.allSettled([...jobs.values()].map(j=>j.done));}};
}
