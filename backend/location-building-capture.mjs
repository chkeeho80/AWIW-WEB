import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { access, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { cubeAngles, stitchPanorama } from './location-panorama.mjs';
import { buildBuilding } from './location-building.mjs';

async function browserPath(){
  const candidates=process.platform==='win32'?[
    ...[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean).flatMap(root=>[join(root,'Google/Chrome/Application/chrome.exe'),join(root,'Microsoft/Edge/Application/msedge.exe')])
  ]:process.platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']:['/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome'];
  for(const p of candidates){try{await access(p);return p;}catch{}}
  throw new Error('Install Chrome or Edge to record the 3D tour.');
}
const modules=['src/location-building-view.js','src/vendor/three.module.js','src/vendor/GLTFLoader.js','src/vendor/BufferGeometryUtils.js','backend/location-building.mjs','public/media/location-tour/oak.jpg','public/media/location-tour/garden.jpg','public/media/location-tour/lakeside.jpg'];
const capturePage='<!doctype html><canvas></canvas><script type="module">import {openBuilding} from "/src/location-building-view.js"; import {buildBuilding,buildingPose} from "/backend/location-building.mjs";let model,view;window.start=async(plan,opts)=>{model=buildBuilding(plan);view=await openBuilding(document.querySelector("canvas"),model,opts);return model.duration;};window.exportSet=()=>view.exportSet();window.capture=(time,mode,yaw,png,pitch)=>{const pose=buildingPose(model,time);pose.yaw+=yaw;if(pitch!=null)pose.pitch=pitch;view.render({pose,view:"walk",mode});return document.querySelector("canvas").toDataURL(png?"image/png":"image/jpeg",.92).split(",")[1];};</script>';
export async function withBuildingCamera({plan,folder,keys=[],width,height,fov=62,signal=AbortSignal.timeout(180000)},work){
  const binary=await browserPath(),token=randomUUID(),files=new Map(modules.map(p=>['/'+p,new URL('../'+p,import.meta.url)]));
  const directory=new URL('../public/media/location-tour/props/',import.meta.url);
  for(const item of await readdir(directory,{withFileTypes:true}))if(item.isFile()&&/^[a-z0-9_-]+\.(?:webp|glb)$/.test(item.name))files.set('/public/media/location-tour/props/'+item.name,new URL(item.name,directory));
  const photos={};for(const key of keys){if(!/^(hall|f\d+r\d+)$/.test(key))throw Error('Invalid surface ID.');
    const url='/plates/'+key+'.jpg';files.set(url,join(folder,key+'.jpg'));photos[key]=url;}
  const http=createServer(async(req,res)=>{
    const finish=(code,headers,data)=>{res.writeHead(code,headers);res.end(data);};
    if(req.headers.host!=='127.0.0.1:'+http.address()?.port)return finish(403,{},'');
    if(req.url==='/'+token)return finish(200,{'Content-Type':'text/html','Set-Cookie':'tour='+token+'; HttpOnly; SameSite=Strict; Path=/','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; style-src 'unsafe-inline'"},capturePage);
    const target=files.get(req.url);
    if(!target||req.headers.cookie!=='tour='+token)return finish(404,{},'');
    try{finish(200,{'Content-Type':req.url.endsWith('.jpg')?'image/jpeg':req.url.endsWith('.webp')?'image/webp':req.url.endsWith('.glb')?'model/gltf-binary':'text/javascript'},await readFile(target));}catch{finish(404,{},'');}
  });
  const profile=await mkdtemp(join(tmpdir(),'awiw-location-camera-'));let child,closed,dead=false;
  const pending=new Map();let next=0,buffer='';
  const quit=()=>child?.kill();
  signal.addEventListener('abort',quit,{once:true});
  try{
    signal.throwIfAborted();http.listen(0,'127.0.0.1');await once(http,'listening');
    child=spawn(binary,['--headless','--remote-debugging-pipe','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-sync','--disable-background-networking','--disable-component-update','--enable-unsafe-swiftshader','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']});
    closed=new Promise(resolve=>child.once('close',resolve));
    function fail(){dead=true;for(const accept of pending.values())accept({error:{message:'The capture browser stopped.'}});pending.clear();}
    child.on('error',fail);child.once('close',fail);child.stdio[3].on('error',fail);
    child.stdio[4].setEncoding('utf8');child.stdio[4].on('data',data=>{
      buffer+=data;let i;while((i=buffer.indexOf('\0'))!==-1){
        const msg=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);pending.get(msg.id)?.(msg);pending.delete(msg.id);}
    });
    function send(method,params={},sessionId){
      signal.throwIfAborted();if(dead)throw Error('The capture browser stopped.');
      const id=++next;return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{pending.delete(id);reject(Error('Timed out capturing the location.'));},45000);
        pending.set(id,m=>{clearTimeout(timer);m.error?reject(Error(m.error.message)):resolve(m.result);});
        child.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
      });
    }
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
    async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId);
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
    await send('Page.navigate',{url:'http://127.0.0.1:'+http.address().port+'/'+token},sessionId);
    const until=Date.now()+20000;
    while(!await evaluate('typeof window.start==="function"')){if(Date.now()>until)throw Error('Could not load the 3D capture page.');await new Promise(r=>setTimeout(r,50));}
    const duration=await evaluate('start('+JSON.stringify(plan)+','+JSON.stringify({photos,width,height,fov})+')');
    const capture=async(time,mode,yaw=0,png=false,pitch=null)=>Buffer.from(await evaluate('capture('+[time,mode,yaw,png,pitch].map(v=>JSON.stringify(v)).join(',')+')'),'base64');
    return await work({capture,duration,exportSet:()=>evaluate('window.exportSet()')});
  }finally{
    signal.removeEventListener('abort',quit);quit();if(closed)await closed;
    http.closeAllConnections();http.close();await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:150}).catch(()=>{});
  }
}
export async function captureBuildingFrame(opts,mode,key,yaw=0){
  const spot=buildBuilding(opts.plan).stops.find(s=>s.key===key);
  if(!spot)throw Object.assign(Error('Choose a listed camera stop.'),{statusCode:400});
  return withBuildingCamera({...opts,width:1024,height:576},({capture})=>capture(spot.at,mode,Math.max(-360,Math.min(360,Number(yaw)||0))*Math.PI/180,true));
}
export async function captureRoomPanorama(opts, mode, key) {
  const stop = buildBuilding(opts.plan).stops.find(s => s.key === key);
  if (!stop) throw Error('Unknown room camera.');
  return withBuildingCamera({...opts,width:768,height:768,fov:90},async ({capture})=>{
    const faces=[];
    for(const [yaw,pitch] of cubeAngles) faces.push(await capture(stop.at,mode,yaw*Math.PI/180,true,Math.max(-89.99999,Math.min(89.99999,pitch))*Math.PI/180));
    return stitchPanorama(faces);
  });
}
export async function recordBuilding(opts,onProgress,signal){
  const {ffmpegPath,output,mode,width=960,height=540,fps=24}=opts;
  return withBuildingCamera({...opts,width,height,signal},async({capture,duration})=>{
    const proc=spawn(ffmpegPath,['-nostdin','-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-framerate',String(fps),'-i','pipe:0','-an','-c:v','libx264','-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','pipe']});
    const total=Math.ceil(duration*fps),stop=()=>proc.kill();let error='';
    proc.stderr.on('data',d=>{error=(error+d).slice(-1200);});signal.addEventListener('abort',stop,{once:true});
    async function* frames(){for(let i=0;i<total;i++){signal.throwIfAborted();yield await capture(i/fps,mode);if(i%fps===0)onProgress(i,total);}}
    try{await Promise.all([pipeline(Readable.from(frames()),proc.stdin),once(proc,'close').then(([code])=>{if(code)throw Error(error||'Video encoding interrupted.');})]);onProgress(total,total);}
    finally{signal.removeEventListener('abort',stop);if(proc.exitCode===null)stop();}
  });
}
