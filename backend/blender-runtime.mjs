import {spawn} from 'node:child_process';
import {access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join,delimiter} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
export const managedBlender=join(root,'runtimes','blender','blender-4.5.17-windows-x64','blender.exe');
export const canInstall=process.platform==='win32'&&process.arch==='x64';
const exists=file=>access(file).then(()=>true,()=>false);
export async function blenderBinary(){
  const candidates=[process.env.AWIW_BLENDER_PATH,managedBlender,...(process.env.PATH||'').split(delimiter).filter(Boolean).map(d=>join(d,process.platform==='win32'?'blender.exe':'blender')),
    process.platform==='darwin'?'/Applications/Blender.app/Contents/MacOS/Blender':null];
  for(const p of candidates)if(p&&await exists(p))return p;return null;
}
export function runBlenderProcess(bin,args,signal,onOutput){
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
  if(!installing)installing=runBlenderProcess('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',join(root,'scripts/install-location-blender.ps1')],signal).finally(()=>{installing=null;});
  return installing;
}
