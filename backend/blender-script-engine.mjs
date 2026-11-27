import {cp,copyFile,lstat,mkdir,mkdtemp,readdir,rename,rm,stat} from 'node:fs/promises';
import {join,dirname,basename,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
const exec=promisify(execFile);
const windowsWorker=fileURLToPath(new URL('./blender-isolated.ps1',import.meta.url));
const worker=fileURLToPath(new URL('./blender-script-worker.py',import.meta.url));
const preparing=new Map();
async function isolatedEngine(bin,cache){
  // Only the private Blender distribution copy is readable by AppContainers.
  // Never change permissions on the user's installation or the projects directory.
  const source=dirname(bin);
  const versions=(await readdir(source,{withFileTypes:true})).filter(item=>item.isDirectory()&&/^\d+\.\d+$/.test(item.name)).map(item=>item.name);
  if(basename(bin).toLowerCase()!=='blender.exe'||!versions.length)throw Error('Choose a complete Windows Blender distribution.');
  const stamp=(await stat(bin)).mtimeMs;
  const key=createHash('sha256').update(resolve(bin)+'\n'+stamp).digest('hex').slice(0,20);
  const dest=join(cache,'engine-'+key), exe=join(dest,basename(bin));
  if(await stat(exe).then(s=>s.isFile(),()=>false))return exe;
  if(preparing.has(dest))return preparing.get(dest);
  const pending=(async()=>{
    await mkdir(cache,{recursive:true});
    const stage=await mkdtemp(join(cache,'engine-'));
    try{
      await cp(source,stage,{recursive:true,filter:async path=>{
        if((await lstat(path)).isSymbolicLink())return false;
        const local=relative(source,path);
        if(!local)return true;
        const [top,sub]=local.split(sep);
        if(versions.includes(top))return !sub||['scripts','datafiles','python'].includes(sub);
        if(['blender.crt','blender.shared'].includes(top))return true;
        return !sub&&(top===basename(bin)||top.toLowerCase().endsWith('.dll'));
      }});
      await exec(join(process.env.SystemRoot,'System32','icacls.exe'),[stage,'/grant','*S-1-15-2-1:(OI)(CI)RX','/q'],{windowsHide:true});
      try{await rename(stage,dest);}catch(error){if(!await stat(exe).then(s=>s.isFile(),()=>false))throw error;}
      return exe;
    }finally{await rm(stage,{recursive:true,force:true,maxRetries:3});}
  })();
  preparing.set(dest,pending);
  try{return await pending;}finally{preparing.delete(dest);}
}
export async function runBlenderScript(bin,workspace,cache,signal){
  if(process.platform!=='win32')throw Error('The isolated Blender Python worker currently requires Windows.');
  await copyFile(worker,join(workspace,'worker.py'));
  const exe=await isolatedEngine(bin,cache);
  signal.throwIfAborted();
  const powershell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const container='AWIW.Blender.'+randomUUID().replaceAll('-','');
  const args=['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned','-File',windowsWorker,'-Container',container];
  try{
    await exec(powershell,[...args,'-Engine',exe,'-Work',workspace],{signal,windowsHide:true,maxBuffer:128*1024});
  }finally{
    if(signal.aborted)await exec(powershell,[...args,'-Cleanup'],{windowsHide:true});
  }
}
