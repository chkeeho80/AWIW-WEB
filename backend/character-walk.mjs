import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { waitForJob } from './job-wait.mjs';
import { fail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const FPS=24,FRAMES=124,WIDTH=768,HEIGHT=1344;

// What the video model is asked for: the person of the picture walking out of the back of an empty studio and standing
// still at the end, so the last frame can stay on the stage. The studio is an even mid-grey and the frames are cut
// out by BEN3, which leaves nothing of it between fingers or around hair. What was tried and dropped: against black
// the hair was cut differently in every frame; BiRefNet left grey between fingers that could not be told from skin in
// shadow by colour; a green screen could be keyed by colour but threw its green light on the skin.
export const characterWalkPrompt=({face=false}={})=>'The person from @image1, same hair, same body and the same clothes as in @image1'+(face?', with exactly the face of @image2 (the same person, shown close): keep that face, its features and its expression recognisable in every frame, most of all when the person is near the camera':', same face')+'. A fashion runway walk filmed by one fixed camera at waist height, full body in frame from head to feet the whole time, vertical framing. '
  +'The person starts far back as a small figure in an empty, plain mid-grey seamless studio with an even grey floor and no objects, and walks straight toward the camera with a slow, confident runway stride, arms relaxed, eyes on the camera. '
  +'In the last second the person stops, feet together, arms at the sides, standing upright and facing the camera, still, the whole body from head to feet filling the height of the frame. Soft, even warm light from above and the front; the face and the whole body are clearly lit. The camera never moves. No cuts.';

// Finishes a cut frame for the dark room: the person's skin is brought to the colour it has in the character's own
// picture (the studio's light is warmer, and differs from walk to walk), the edge is drawn in by one pixel, half
// see-through pixels are darkened by how see-through they are, and everything see-through is made black underneath,
// so what the video's compression smears across the edge is dark in the dark room.
// The colour of a picture's skin: for the upper, middle and lower third of the person, how the brightness of the
// skin-coloured pixels (red well above blue) is shared between red, green and blue.
export function characterWalkTone(data,W,H){
  let top=-1,bottom=-1;
  for(let y=0;y<H;y++){let solid=false;for(let x=0;x<W;x+=2)if(data[(y*W+x)*4+3]>200){solid=true;break;}if(solid){if(top<0)top=y;bottom=y;}}
  if(top<0||bottom-top<30)return null;
  const sums=[[0,0,0,0],[0,0,0,0],[0,0,0,0]];
  for(let y=top;y<=bottom;y++){const part=sums[Math.min(2,Math.floor((y-top)/(bottom-top+1)*3))];for(let x=0;x<W;x+=2){const i=(y*W+x)*4,r=data[i],b=data[i+2];if(data[i+3]>=250&&r>=50&&r-b>=15){part[0]+=r;part[1]+=data[i+1];part[2]+=b;part[3]++;}}}
  const bands=sums.map(part=>{const total=part[0]+part[1]+part[2];return part[3]<80||!total?null:[part[0]/total,part[1]/total,part[2]/total];});
  return bands.some(Boolean)?{top,bottom,bands:bands.map(band=>band||bands.find(Boolean))}:null;
}
export async function characterWalkToneOf(image){const {data,info}=await sharp(image).ensureAlpha().raw().toBuffer({resolveWithObject:true});return characterWalkTone(data,info.width,info.height);}

// How bright the person's skin is in a frame (0-255): the walk starts far back in the studio, where the video model
// lights the person less, so the first second came out about half as bright as the standing end (12-17: 40 against 69).
export function characterWalkLight(data,W,H){
  let sum=0,count=0;
  for(let p=0;p<W*H;p+=2){const i=p*4,r=data[i],b=data[i+2];if(data[i+3]>=250&&r>=40&&r-b>=12){sum+=r+data[i+1]+b;count++;}}
  return count<40?null:sum/count/3;
}
export async function characterWalkLightOf(png){const {data,info}=await sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true});return characterWalkLight(data,info.width,info.height);}
// Each frame is lifted to the brightness of the standing end, never darkened and at most 1.8 times.
export function characterWalkLifts(lights){
  const end=lights.slice(-12).filter(Number.isFinite).sort((a,b)=>a-b),target=end.length?end[Math.floor(end.length/2)]:null;
  return lights.map(light=>target&&Number.isFinite(light)&&light>0?Math.min(1.8,Math.max(1,target/light)):1);
}
export async function characterWalkClean(png,{tone=null,lift=1}={}){
  const {data,info}=await sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true}),W=info.width,H=info.height,alpha=new Uint8Array(W*H);
  for(let p=0;p<W*H;p++){const a=data[p*4+3];if(a>=8)alpha[p]=a;}
  // The colour this frame's skin has against the colour it should have: one gain for red, green and blue per third
  // of the person, eased from one third into the next, and held within limits so a wrong reading cannot repaint.
  const here=tone?characterWalkTone(data,W,H):null,hold=value=>Math.min(1.3,Math.max(.78,value));
  const gains=here?here.bands.map((band,index)=>[0,1,2].map(c=>hold(tone.bands[index][c]/band[c])*lift)):null,gain=[lift,lift,lift];
  const out=Buffer.alloc(W*H*4);
  for(let y=0;y<H;y++){
   if(gains){const at=Math.min(2,Math.max(0,(y-here.top)/(here.bottom-here.top+1)*3-.5)),low=Math.floor(at),high=Math.min(2,low+1),mix=at-low;for(let c=0;c<3;c++)gain[c]=gains[low][c]*(1-mix)+gains[high][c]*mix;}
   for(let x=0;x<W;x++){
    const p=y*W+x;let a=alpha[p];if(!a)continue;
    let edge=false;
    if(x>0&&alpha[p-1]<a){a=alpha[p-1];edge=true;}if(x<W-1&&alpha[p+1]<a){a=alpha[p+1];edge=true;}if(y>0&&alpha[p-W]<a){a=alpha[p-W];edge=true;}if(y<H-1&&alpha[p+W]<a){a=alpha[p+W];edge=true;}
    if(!a)continue;
    const i=p*4,k=a/255,r=Math.min(255,data[i]*gain[0]),g=Math.min(255,data[i+1]*gain[1]),b=Math.min(255,data[i+2]*gain[2]);
    out[i]=Math.round(r*k);out[i+1]=Math.round(g*k);out[i+2]=Math.round(b*k);out[i+3]=a;
   }
  }
  return sharp(out,{raw:{width:W,height:H,channels:4}}).png({compressionLevel:3}).toBuffer();
}

// Where the person stands in a cut frame: the box of everything that is not see-through, in the frame's own pixels.
export async function characterWalkStanding(png){
  const {data,info}=await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({resolveWithObject:true});
  let x0=info.width,x1=-1,y0=info.height,y1=-1;
  for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++)if(data[y*info.width+x]>60){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
  if(x1<0||y1-y0<info.height*.2)throw fail(422,'The walk did not end with the person standing in view.');
  return {width:info.width,height:info.height,top:y0,bottom:y1+1,centre:Math.round((x0+x1+1)/2)};
}

// A character's walk: a short video of them walking out of the dark, made by the app's video model from their
// full-body picture, cut out frame by frame and kept as one see-through WebM beside a note of where they stand in its
// last frame. One walk per character; making it again replaces it. The generated video itself stays in ComfyUI's output,
// where the Library lists it like any other video.
const walkFiles=(dataDir,id)=>{const directory=path.resolve(dataDir,'character-walk');return ['.webm','.json','.making.json','.failed.json'].map(end=>path.join(directory,id+end));};
// Removes everything the app keeps of one character's walk: the video, its note, and a record of a walk being made or
// of the last failure. Used when the walk is deleted and when its character is permanently removed.
export async function removeCharacterWalk(dataDir,id){
  if(!ID.test(String(id||'')))throw fail(400,'Choose one character.');
  for(const file of walkFiles(dataDir,id))await rm(file,{force:true});
}
export function createCharacterWalks({dataDir,app,cutout,environmentId,ffmpeg,still,pollMs=3000,timeoutMs=30*60*1000}={}){
  const directory=path.resolve(dataDir,'character-walk'),making=new Map(),failed=new Map();
  const video=id=>path.join(directory,id+'.webm'),note=id=>path.join(directory,id+'.json');
  // A walk being made, and the last failure, are kept on disk: a walk takes minutes, and an app restarted meanwhile
  // carries on waiting for the same video instead of losing it.
  const makingNote=id=>path.join(directory,id+'.making.json'),failedNote=id=>path.join(directory,id+'.failed.json');
  const keep=async(file,value)=>{await mkdir(directory,{recursive:true});await writeFile(file+'.tmp',JSON.stringify(value));await replaceAtomicFile(file+'.tmp',file);};
  const remember=(id,job)=>keep(makingNote(id),{stage:job.stage,startedAt:job.startedAt,...(job.requestId?{requestId:job.requestId,environment:job.environment}:{})});
  async function list(){
    const items=[];
    for(const name of await readdir(directory).catch(()=>[])){
      if(!name.endsWith('.json')||!ID.test(name.slice(0,-5)))continue;
      const id=name.slice(0,-5),info=await stat(video(id)).catch(()=>null);if(!info?.isFile())continue;
      try{const value=JSON.parse(await readFile(note(id),'utf8')),n=key=>Number.isFinite(value[key])&&value[key]>=0?value[key]:null;
        if([n('width'),n('height'),n('top'),n('bottom'),n('centre')].some(entry=>entry===null)||value.bottom<=value.top)continue;
        items.push({characterId:id,width:value.width,height:value.height,top:value.top,bottom:value.bottom,centre:value.centre,version:Math.round(info.mtimeMs)});}catch{}
    }
    return {items,making:[...making].map(([characterId,job])=>({characterId,stage:job.stage,startedAt:job.startedAt})),failed:[...failed].map(([characterId,message])=>({characterId,message}))};
  }
  const encode=async(folder,target)=>{const binary=typeof ffmpeg==='function'?await ffmpeg():ffmpeg;if(!binary)throw fail(503,'The video writer is unavailable.');return new Promise((resolve,reject)=>{
    const child=spawn(binary,['-v','error','-y','-framerate',String(FPS),'-i',path.join(folder,'f%04d.png'),'-c:v','libvpx-vp9','-pix_fmt','yuva420p','-b:v','0','-crf','30','-auto-alt-ref','0',target],{windowsHide:true,stdio:['ignore','ignore','pipe']});
    let log='';child.stderr.on('data',chunk=>{log=(log+chunk).slice(-600);});child.on('error',reject);
    child.on('close',code=>code===0?resolve():reject(fail(500,'The walk could not be written. '+log.trim())));
  });};
  async function run(id,job){
    const character=(await app({path:'/api/character-assets/'+encodeURIComponent(id),query:{limit:'1'}})).data;
    const picture=(character?.approved||[]).find(item=>item.role==='fullbody'&&item.available!==false);
    if(!picture)throw fail(409,'A walk needs the character\'s full-body picture.');
    const environment=job.environment||await environmentId();if(!environment)throw fail(503,'Start ComfyUI to make a walk.');
    const prepare=async assetId=>(await app({method:'POST',path:'/api/comfy/environments/'+encodeURIComponent(environment)+'/video/sources',body:{assetId}})).data;
    // The face is small in a full-body picture, so the face picture goes along as a second reference.
    const close=(character?.approved||[]).find(item=>item.role==='portrait'&&item.available!==false);
    if(!job.requestId){
      const source=await prepare(picture.assetId),faceSource=close?await prepare(close.assetId):null;
      // Asked before the video is made, which takes minutes: without BEN3 the walk could not be cut out.
      if(!(await cutout().capabilities(environment))?.fine)throw fail(409,'A walk is cut out with the BEN3 model, which is not in ComfyUI yet. Install it first: Library > Characters offers it when you make a walk, and AI tools use character_walk_setup_install.');
      const requestId=randomUUID();
      Object.assign(job,{requestId,environment});
      await app({method:'POST',path:'/api/mcp-composers/video/generate',body:{environmentId:environment,requestId,name:('Character walk · '+String(character.character?.name||id)).slice(0,120),
        settings:{recipeId:'fasth3-omni',mode:'reference',prompt:characterWalkPrompt({face:Boolean(faceSource)}),width:WIDTH,height:HEIGHT,frames:FRAMES,fps:FPS,seed:Math.floor(Math.random()*2**31),generateAudio:false,referenceSourceIds:[source.id,...(faceSource?[faceSource.id]:[])]}}});
      await remember(id,job);
    }
    const requestId=job.requestId;
    // Too long, or a read that fails: the walk's own ComfyUI prompt is cancelled.
    let promptId=null;
    const made=await waitForJob({intervalMs:pollMs,timeoutMs,sleepFirst:true,sleep:ms=>wait(ms),timedOut:()=>fail(504,'The walk video took too long.'),
      done:row=>['complete','failed','error','cancelled','canceled','rejected'].includes(row?.status),
      cancel:()=>promptId&&app({method:'POST',path:'/api/comfy/environments/'+encodeURIComponent(environment)+'/cancel',body:{promptId}}),
      read:async()=>{const row=(await app({path:'/api/mcp-composers/video/jobs/'+requestId,query:{environmentId:environment}})).data;if(row?.nativeId)promptId=row.nativeId;return row;}});
    if(made.status!=='complete')throw fail(502,'The walk video could not be made'+(made.error?.message?': '+String(made.error.message).slice(0,300):'.'));
    const output=await app({path:'/api/comfy/environments/'+encodeURIComponent(environment)+'/output',query:{promptId:made.nativeId,index:String(made.outputs?.find(item=>item.kind==='video')?.index??0)}});
    let bytes;try{bytes=await output.file.handle.readFile();}finally{await output.file?.handle?.close().catch(()=>{});}
    job.stage='cutting';await remember(id,job);
    const cut=await cutout().cutVideo(environment,{buffer:bytes,key:id,fine:true,frames:FRAMES});
    if(cut.frames.length<FPS)throw fail(502,'The walk came back too short.');
    // The frames are brought to the skin colour of the character's picture, so this may not fail quietly.
    const tone=await characterWalkToneOf(await still(picture.assetId));
    if(!tone)throw fail(422,'The full-body picture has no skin colour to match the walk to.');
    const lifts=characterWalkLifts(await Promise.all(cut.frames.map(frame=>characterWalkLightOf(frame))));
    for(let index=0;index<cut.frames.length;index++)cut.frames[index]=await characterWalkClean(cut.frames[index],{tone,lift:lifts[index]});
    const standing=await characterWalkStanding(cut.frames.at(-1));
    job.stage='saving';await remember(id,job);
    const folder=await mkdtemp(path.join(os.tmpdir(),'awiw-walk-'));
    try{
      for(let index=0;index<cut.frames.length;index++)await writeFile(path.join(folder,'f'+String(index+1).padStart(4,'0')+'.png'),cut.frames[index]);
      await encode(folder,path.join(folder,'walk.webm'));
      await mkdir(directory,{recursive:true});
      await writeFile(note(id)+'.tmp',JSON.stringify({...standing,frames:cut.frames.length,fps:FPS,picture:picture.assetId,face:close?.assetId||null,requestId,studio:'grey',cutModel:cut.model,tone:tone.bands.map(band=>band.map(value=>Math.round(value*1000)/1000)),madeAt:new Date().toISOString()}));
      await writeFile(video(id)+'.tmp',await readFile(path.join(folder,'walk.webm')));
      await replaceAtomicFile(video(id)+'.tmp',video(id));await replaceAtomicFile(note(id)+'.tmp',note(id));
    }finally{await rm(folder,{recursive:true,force:true}).catch(()=>{});await rm(video(id)+'.tmp',{force:true}).catch(()=>{});await rm(note(id)+'.tmp',{force:true}).catch(()=>{});}
  }
  function make(id,resume=null){
    if(making.has(id))return making.get(id);
    const job=resume||{stage:'video',startedAt:new Date().toISOString()};making.set(id,job);failed.delete(id);
    // The note that it is being made is written before the answer goes back, so a restart right after still finds it.
    job.ready=rm(failedNote(id),{force:true}).then(()=>remember(id,job));
    job.done=job.ready.then(()=>run(id,job)).catch(async error=>{const message=String(error?.message||'The walk could not be made.').slice(0,400);failed.set(id,message);await keep(failedNote(id),{message}).catch(()=>{});})
      .finally(async()=>{await rm(makingNote(id),{force:true}).catch(()=>{});making.delete(id);});
    return job;
  }
  // After a restart: the last failures are read back, and a walk that was being made carries on. One whose video was
  // already asked for waits for that same video; one stopped before that starts over.
  const restored=(async()=>{
    for(const name of await readdir(directory).catch(()=>[])){
      const id=name.replace(/\.(making|failed)\.json$/,''),kind=name.endsWith('.making.json')?'making':name.endsWith('.failed.json')?'failed':'';
      if(!kind||!ID.test(id))continue;
      try{const value=JSON.parse(await readFile(path.join(directory,name),'utf8'));
        if(kind==='failed'){if(!making.has(id))failed.set(id,String(value.message||'').slice(0,400));continue;}
        const resume={stage:'video',startedAt:typeof value.startedAt==='string'?value.startedAt:new Date().toISOString()};
        if(ID.test(String(value.requestId||''))&&ID.test(String(value.environment||'')))Object.assign(resume,{requestId:value.requestId,environment:value.environment});
        make(id,resume);
      }catch{await rm(path.join(directory,name),{force:true}).catch(()=>{});}
    }
  })();
  // Deleting a walk: the character goes back to standing still. Not while it is being made.
  async function remove(id){
    await restored;
    if(making.has(id))throw fail(409,'Wait for the walk that is being made.');
    const had=Boolean(await stat(video(id)).catch(()=>null))||failed.has(id);
    await removeCharacterWalk(dataDir,id);failed.delete(id);
    return {characterId:id,removed:had};
  }
  return {
    list:async()=>{await restored;return list();},
    remove,
    async handle({method,id}){
      await restored;
      if(!id){if(method!=='GET'&&method!=='HEAD')throw fail(405,'Method not allowed.');return {data:await list()};}
      if(method==='DELETE')return {data:await remove(id)};
      if(method==='POST'){const job=make(id);await job.ready.catch(()=>{});return {status:202,data:{characterId:id,stage:job.stage,startedAt:job.startedAt}};}
      if(method!=='GET'&&method!=='HEAD')throw fail(405,'Method not allowed.');
      const info=await stat(video(id)).catch(()=>null);if(!info?.isFile())throw fail(404,'This character has no walk yet.');
      return {file:{handle:await open(video(id),'r'),mime:'video/webm',cacheKey:'walk-'+id+':'+Math.round(info.mtimeMs)}};
    },
    busy:()=>making.size>0,
  };
}
