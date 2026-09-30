import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

// The helper uses IFileOperation and rejects non-recycling operations. There is
// deliberately no fallback to unlink when a drive/file cannot be recycled.
export function recycleFile(file,{mode='recycle',validate=async()=>{}}={}){
  if(mode!=='recycle'||process.platform!=='win32')return Promise.reject(new Error('Windows Recycle Bin deletion is not available on this system. The file was kept.'));
  return new Promise((resolve,reject)=>{
    const executable=process.env.SystemRoot?join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'):'powershell.exe';
    const child=spawn(executable,['-NoLogo','-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./recycle-file.ps1',import.meta.url))],{windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
    let output='',errors='',sent=false,settled=false;
    const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve();};
    const timer=setTimeout(()=>{child.kill();finish(new Error('Recycle Bin operation timed out. Check the file before retrying.'));},60000);timer.unref?.();
    child.stdin.on('error',()=>{});child.on('error',finish);
    child.stdout.on('data',data=>{output=(output+data.toString()).slice(-8192);if(!sent&&output.includes('AWIW_RECYCLE_READY')){sent=true;Promise.resolve().then(validate).then(()=>{if(!settled)child.stdin.end(JSON.stringify({path:file})+'\n');}).catch(error=>{child.kill();finish(error);});}});
    child.stderr.on('data',data=>{errors=(errors+data.toString()).slice(-4096);});
    child.on('close',code=>finish(code===0&&output.includes('AWIW_RECYCLED')?null:new Error(errors.trim()||'Windows could not recycle the file. Its metadata record was kept.')));
  });
}
