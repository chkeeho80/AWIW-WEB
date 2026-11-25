import {spawn} from 'node:child_process';
import {access,mkdir,mkdtemp,link,copyFile,rename,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,resolve,delimiter} from 'node:path';
import {createHash} from 'node:crypto';
import {withBuildingCamera} from './location-building-capture.mjs';
import {buildBuilding,buildingPose} from './location-building.mjs';
import {stagePerformance,CAMERAS} from './location-blocking.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const worker=join(root,'scripts','location-blender.py');
export const managedBlender=join(root,'runtimes','blender','blender-4.5.17-windows-x64','blender.exe');
export const canInstall=process.platform==='win32'&&process.arch==='x64';
const exists=file=>access(file).then(()=>true,()=>false);
export async function blenderBinary(){
  const candidates=[process.env.AWIW_BLENDER_PATH,managedBlender,...(process.env.PATH||'').split(delimiter).filter(Boolean).map(d=>join(d,process.platform==='win32'?'blender.exe':'blender')),
    process.platform==='darwin'?'/Applications/Blender.app/Contents/MacOS/Blender':null];
  for(const p of candidates)if(p&&await exists(p))return p;return null;
}
function run(bin,args,signal,onOutput){
  signal.throwIfAborted();
  return new Promise((res,rej)=>{
    const child=spawn(bin,args,{stdio:['ignore','pipe','pipe'],windowsHide:true,signal});
    let tail='',line='';
    function data(chunk){tail=(tail+chunk).slice(-3000);line+=chunk;const rows=line.split(/\r?\n/);line=rows.pop().slice(-4000);for(const row of rows)onOutput?.(row);}
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');child.stdout.on('data',data);child.stderr.on('data',data);
    let launchError;child.once('error',e=>{launchError=e;});
    child.once('close',code=>{if(signal.aborted||launchError||code!==0)rej(signal.reason||launchError||Error(tail.trim().slice(-1600)||'Blender could not finish this take.'));else res();});
  });
}
let installing;
export function installBlender(signal){
  if(!canInstall)throw Error('Install Blender and set AWIW_BLENDER_PATH.');
  if(!installing)installing=run('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',join(root,'scripts/install-location-blender.ps1')],signal).finally(()=>{installing=null;});
  return installing;
}
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,20);
const setId=r=>hash([1,r.plan,r.photos]);
export function takeDescription(r,body){
  const performance=stagePerformance(r.plan,body),camera=body.camera??'edit';
  if(!CAMERAS.includes(camera))throw Error('Unknown camera.');
  const light=body.light??'day';
  if(!['day','night'].includes(light))throw Object.assign(Error('Choose day or night lighting.'),{statusCode:400});
  const set=setId(r),{start,end,reactAt}=performance;
  const revision=2,id=hash([revision,set,start,end,reactAt,light]);
  return {metadata:{id,set,start,end,reactAt,light,revision,duration:performance.duration},performance,camera};
}
export function renderCacheKey(p,camera,i){
  const frame=p.edit[i], delta=frame-p.reacted;
  const pose=delta<0?'rest':delta>=16?'turned':'reaction-'+p.reacted;
  const lens=camera==='edit'?(i>=156?'reverse':'follow'):camera;
  return lens+'-'+frame+'-'+pose+'.jpg';
}
async function workerStep(binary,tmp,signal,op,input,values,notify){
  const file=join(tmp,op+'.json');
  await writeFile(file,JSON.stringify(values));
  await run(binary,['--background','--factory-startup','--disable-autoexec',...(input?[input]:[]),'--python-exit-code','7','--python',worker,'--',op,file],signal,notify);
}
export async function masterSet({r,folder,signal}){
  const set=setId(r),target=join(folder,'takes');
  const base=join(target,'set-'+set+'.blend');
  if(await exists(base))return {set,base};
  const binary=await blenderBinary();if(!binary)throw Error('Prepare Blender first.');
  await mkdir(target,{recursive:true});
  const tmp=await mkdtemp(join(target,'working-'));
  try{
    const model=await withBuildingCamera({plan:r.plan,folder,keys:r.photos,width:480,height:270,signal},v=>v.exportSet());
    const output=join(tmp,'master.blend');
    await workerStep(binary,tmp,signal,'set',null,{set:model,setId:set,assets:join(root,'public/media/location-tour'),tourFolder:folder,output});
    await rename(output,base);return {set,base};
  }finally{await rm(tmp,{recursive:true,force:true,maxRetries:3});}
}
export function stillDescription(r,body){
  const model=buildBuilding(r.plan), stop=model.stops.find(s=>s.key===body.stop);
  const required=value=>{if(!Number.isFinite(value))throw Object.assign(Error('Invalid camera pose.'),{statusCode:400});return value;};
  const pos=body.pose??(stop&&buildingPose(model,stop.at));
  if(!pos)throw Object.assign(Error('Choose a room or a camera position.'),{statusCode:400});
  const rad=Math.PI/180,normal=v=>Math.round(v*10000)/10000;
  const pose=Object.fromEntries(['x','y','z','yaw','pitch'].map(k=>[k,normal(required(pos[k]))]));
  if(Object.values(pose).some(n=>Math.abs(n)>1000))throw Object.assign(Error('Camera outside this set.'),{statusCode:400});
  if(!body.pose){pose.yaw+=required(body.yaw??0)*rad;pose.pitch+=required(body.pitch??0)*rad;}
  pose.yaw=normal(Math.atan2(Math.sin(pose.yaw),Math.cos(pose.yaw)));pose.pitch=normal(Math.max(-1.56,Math.min(1.56,pose.pitch)));
  const mode=body.mode??'day',fov=required(body.fov??62);
  if(!['day','night'].includes(mode)||fov<20||fov>110)throw Object.assign(Error('Invalid lighting or field of view.'),{statusCode:400});
  const set=setId(r),id=hash([1,set,pose,fov,mode]);return {id,set,mode,pose,fov,stop:stop?.key||null};
}
export async function renderStill({r,folder,body,signal}){
  const still=stillDescription(r,body),{base}=await masterSet({r,folder,signal}),dir=join(folder,'takes');
  const output=join(dir,'still-'+still.id+'.jpg');
  if(!await exists(output)){
    const tmp=await mkdtemp(join(dir,'working-'));
    try{
      const binary=await blenderBinary();
      if(!binary)throw Error('Prepare Blender first.');
      const frame=join(tmp,'frame.jpg');
      await workerStep(binary,tmp,signal,'still',base,{...still,output:frame});
      await rename(frame,output);
    }finally{await rm(tmp,{recursive:true,force:true,maxRetries:3});}
  }
  return still;
}
export async function filmTake({r,folder,body,signal,ffmpegPath,progress}){
  const binary=await blenderBinary();if(!binary)throw Error('Prepare the Blender engine first.');
  const {metadata,performance,camera}=takeDescription(r,body),{id,set}=metadata;
  const target=join(folder,'takes');await mkdir(target,{recursive:true});
  const base=join(target,'set-'+set+'.blend'),scene=join(target,'take-'+id+'.blend'),movie=join(target,'take-'+id+'-'+camera+'.mp4');
  const tmp=await mkdtemp(join(target,'working-'));
  const execute=async(op,input,values,notify)=>{
    await workerStep(binary,tmp,signal,op,input,values,notify);
  };
  try{
    if(!await exists(base)){
      progress('set',0,0);
      await masterSet({r,folder,signal});
    }
    if(!await exists(scene)){
      progress('blocking',0,0);const output=join(tmp,'staged.blend');
      await execute('stage',base,{performance,light:metadata.light,output});await rename(output,scene);
    }
    if(!await exists(movie)){
      const cache=join(target,'frames-'+hash([3,set,performance.start,performance.end,metadata.light]));
      await mkdir(cache,{recursive:true});
      const paths=performance.edit.map((_,i)=>join(cache,renderCacheKey(performance,camera,i)));
      const unique=new Set(),missing=[];
      for(const [i,path] of paths.entries())if(!unique.has(path)){unique.add(path);if(!await exists(path))missing.push(i);}
      let rendered=240-missing.length;progress('render',rendered,240);
      if(missing.length)await execute('render',scene,{performance,camera,framesDir:tmp,indexes:missing,cachePaths:paths},s=>{if(/^AWIW_FRAME /.test(s))progress('render',++rendered,240);});
      for(const [i,path] of paths.entries()){
        const frame=join(tmp,String(i).padStart(4,'0')+'.jpg');
        await link(path,frame).catch(()=>copyFile(path,frame));
      }
      const output=join(tmp,'edit.mp4');
      await run(ffmpegPath||((await import('ffmpeg-static')).default),['-nostdin','-hide_banner','-loglevel','error','-framerate','24','-i',join(tmp,'%04d.jpg'),'-frames:v','240','-c:v','libx264','-pix_fmt','yuv420p','-crf','18','-movflags','+faststart',output],signal);
      await rename(output,movie);
    }
    return {...metadata,camera};
  }finally{await rm(tmp,{recursive:true,force:true,maxRetries:3,retryDelay:200});}
}
