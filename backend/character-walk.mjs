import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const FPS=24,FRAMES=124,WIDTH=768,HEIGHT=1344;

// What the video model is asked for: the person of the picture walking out of the back of an empty grey studio and
// standing still at the end, so the last frame can stay on the stage. The studio is an even mid-grey: dark hair and dark
// clothes stand out against it, so the cut-out keeps their shape from frame to frame (against black they were cut
// differently in every frame). What the cut-out leaves of the grey is taken away afterwards, by characterWalkClean.
export const characterWalkPrompt=({face=false}={})=>'The person from @image1, same hair, same body and the same clothes as in @image1'+(face?', with exactly the face of @image2 (the same person, shown close): keep that face, its features and its expression recognisable in every frame, most of all when the person is near the camera':', same face')+'. A fashion runway walk filmed by one fixed camera at waist height, full body in frame from head to feet the whole time, vertical framing. '
  +'The person starts far back as a small figure in an empty, plain mid-grey seamless studio with an even grey floor and no objects, and walks straight toward the camera with a slow, confident runway stride, arms relaxed, eyes on the camera. '
  +'In the last second the person stops, feet together, arms at the sides, standing upright and facing the camera, still, the whole body from head to feet filling the height of the frame. Soft, even warm light from above and the front; the face and the whole body are clearly lit. The camera never moves. No cuts.';

// Takes away what the cut-out left of the studio. The studio's colour is known (it is what the cut-out made see-through,
// read row by row), so near the edge of the person: a pixel of that colour is background the cut-out kept (between
// fingers, beside the hair) and becomes see-through, and a half see-through pixel gives back the part of its colour
// that was studio, which is what showed as a light rim in the dark room. Far from the edge nothing is touched.
export async function characterWalkClean(png,{near=14,far=34,tintNear=5,tintFar=14}={}){
  const {data,info}=await sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true}),W=info.width,H=info.height,size=W*H;
  const studio=new Float32Array(H*3),seen=new Uint8Array(H);
  for(let y=0;y<H;y++){let r=0,g=0,b=0,n=0;for(let x=0;x<W;x++){const i=(y*W+x)*4;if(data[i+3]<8){r+=data[i];g+=data[i+1];b+=data[i+2];n++;}}if(n>W*.05){studio[y*3]=r/n;studio[y*3+1]=g/n;studio[y*3+2]=b/n;seen[y]=1;}}
  let last=-1;for(let y=0;y<H;y++)if(seen[y]){if(last<0)for(let k=0;k<y;k++)for(let c=0;c<3;c++)studio[k*3+c]=studio[y*3+c];last=y;}else if(last>=0)for(let c=0;c<3;c++)studio[y*3+c]=studio[last*3+c];
  if(last<0)return png;
  // Which pixels lie within reach of the see-through part: counted with a summed table of the see-through pixels.
  const sum=new Uint32Array((W+1)*(H+1));
  for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){row+=data[(y*W+x)*4+3]<128?1:0;sum[(y+1)*(W+1)+x+1]=sum[y*(W+1)+x+1]+row;}}
  // The edge band is as wide as a hand is thick: a fortieth of the person's height. Skin in shadow can be as dark as
  // the studio but never as colourless, so a pixel counts as studio only when brightness and tint both match.
  let top=-1,bottom=-1;for(let y=0;y<H;y++){if(sum[(y+1)*(W+1)+W]-sum[y*(W+1)+W]<W){if(top<0)top=y;bottom=y;}}
  const reach=Math.max(3,Math.round((bottom-top)/40));
  const out=Buffer.from(data);
  for(let y=0;y<H;y++){
    const y0=Math.max(0,y-reach),y1=Math.min(H,y+reach+1),br=studio[y*3],bg=studio[y*3+1],bb=studio[y*3+2];
    for(let x=0;x<W;x++){
      const i=(y*W+x)*4;let a=data[i+3];if(!a)continue;
      const x0=Math.max(0,x-reach),x1=Math.min(W,x+reach+1);
      if(!(sum[y1*(W+1)+x1]-sum[y0*(W+1)+x1]-sum[y1*(W+1)+x0]+sum[y0*(W+1)+x0]))continue;
      const d=Math.max(Math.abs(data[i]-br),Math.abs(data[i+1]-bg),Math.abs(data[i+2]-bb)),tint=Math.max(Math.abs((data[i]-data[i+1])-(br-bg)),Math.abs((data[i+1]-data[i+2])-(bg-bb)));
      const keep=Math.max(Math.min(1,Math.max(0,(d-near)/(far-near))),Math.min(1,Math.max(0,(tint-tintNear)/(tintFar-tintNear))));
      if(keep<1)a=Math.round(a*keep);
      if(a<250&&a>0){const k=a/255;out[i]=Math.max(0,Math.min(255,Math.round((data[i]-(1-k)*br)/k)));out[i+1]=Math.max(0,Math.min(255,Math.round((data[i+1]-(1-k)*bg)/k)));out[i+2]=Math.max(0,Math.min(255,Math.round((data[i+2]-(1-k)*bb)/k)));}
      out[i+3]=a;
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
// last frame. One walk per character; making it again replaces it. The generated video itself stays in ComfyUI's output.
export function createCharacterWalks({dataDir,app,cutout,environmentId,ffmpeg,pollMs=3000,timeoutMs=30*60*1000}={}){
  const directory=path.resolve(dataDir,'character-walk'),making=new Map(),failed=new Map();
  const video=id=>path.join(directory,id+'.webm'),note=id=>path.join(directory,id+'.json');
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
    const environment=await environmentId();if(!environment)throw fail(503,'Start ComfyUI to make a walk.');
    const prepare=async assetId=>(await app({method:'POST',path:'/api/comfy/environments/'+encodeURIComponent(environment)+'/video/sources',body:{assetId}})).data;
    // The face is small in a full-body picture, so the face picture goes along as a second reference.
    const close=(character?.approved||[]).find(item=>item.role==='portrait'&&item.available!==false);
    const source=await prepare(picture.assetId),faceSource=close?await prepare(close.assetId):null;
    const requestId=randomUUID();
    await app({method:'POST',path:'/api/mcp-composers/video/generate',body:{environmentId:environment,requestId,name:('Character walk · '+String(character.character?.name||id)).slice(0,120),
      settings:{recipeId:'fasth3-omni',mode:'reference',prompt:characterWalkPrompt({face:Boolean(faceSource)}),width:WIDTH,height:HEIGHT,frames:FRAMES,fps:FPS,seed:Math.floor(Math.random()*2**31),generateAudio:false,referenceSourceIds:[source.id,...(faceSource?[faceSource.id]:[])]}}});
    let made;const started=Date.now();
    for(;;){
      await wait(pollMs);made=(await app({path:'/api/mcp-composers/video/jobs/'+requestId,query:{environmentId:environment}})).data;
      if(made?.status==='complete')break;
      if(['failed','error','cancelled','canceled','rejected'].includes(made?.status))throw fail(502,'The walk video could not be made'+(made.error?.message?': '+String(made.error.message).slice(0,300):'.'));
      if(Date.now()-started>timeoutMs)throw fail(504,'The walk video took too long.');
    }
    const output=await app({path:'/api/comfy/environments/'+encodeURIComponent(environment)+'/output',query:{promptId:made.nativeId,index:String(made.outputs?.find(item=>item.kind==='video')?.index??0)}});
    let bytes;try{bytes=await output.file.handle.readFile();}finally{await output.file?.handle?.close().catch(()=>{});}
    job.stage='cutting';
    const cut=await cutout().cutVideo(environment,{buffer:bytes,key:id});
    if(cut.frames.length<FPS)throw fail(502,'The walk came back too short.');
    for(let index=0;index<cut.frames.length;index++)cut.frames[index]=await characterWalkClean(cut.frames[index]);
    const standing=await characterWalkStanding(cut.frames.at(-1));
    job.stage='saving';
    const folder=await mkdtemp(path.join(os.tmpdir(),'awiw-walk-'));
    try{
      for(let index=0;index<cut.frames.length;index++)await writeFile(path.join(folder,'f'+String(index+1).padStart(4,'0')+'.png'),cut.frames[index]);
      await encode(folder,path.join(folder,'walk.webm'));
      await mkdir(directory,{recursive:true});
      await writeFile(note(id)+'.tmp',JSON.stringify({...standing,frames:cut.frames.length,fps:FPS,picture:picture.assetId,face:close?.assetId||null,requestId,madeAt:new Date().toISOString()}));
      await writeFile(video(id)+'.tmp',await readFile(path.join(folder,'walk.webm')));
      await rename(video(id)+'.tmp',video(id));await rename(note(id)+'.tmp',note(id));
    }finally{await rm(folder,{recursive:true,force:true}).catch(()=>{});await rm(video(id)+'.tmp',{force:true}).catch(()=>{});await rm(note(id)+'.tmp',{force:true}).catch(()=>{});}
  }
  function make(id){
    if(making.has(id))return making.get(id);
    const job={stage:'video',startedAt:new Date().toISOString()};making.set(id,job);failed.delete(id);
    job.done=run(id,job).catch(error=>{failed.set(id,String(error?.message||'The walk could not be made.').slice(0,400));}).finally(()=>making.delete(id));
    return job;
  }
  return {
    list,
    async handle({method,id}){
      if(!id){if(method!=='GET'&&method!=='HEAD')throw fail(405,'Method not allowed.');return {data:await list()};}
      if(method==='POST'){const job=make(id);return {status:202,data:{characterId:id,stage:job.stage,startedAt:job.startedAt}};}
      if(method!=='GET'&&method!=='HEAD')throw fail(405,'Method not allowed.');
      const info=await stat(video(id)).catch(()=>null);if(!info?.isFile())throw fail(404,'This character has no walk yet.');
      return {file:{handle:await open(video(id),'r'),mime:'video/webm',cacheKey:'walk-'+id+':'+Math.round(info.mtimeMs)}};
    },
    busy:()=>making.size>0,
  };
}
