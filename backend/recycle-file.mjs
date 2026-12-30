import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {fileTrouble} from './file-trouble.mjs';

const READY='AWIW_RECYCLE_READY',DONE='AWIW_RECYCLED',FAILED='AWIW_RECYCLE_FAILED ';
// Starting the helper takes about half a second, so one helper takes the files of a batch in turn and goes when none
// follows for a moment.
let helper=null,line=Promise.resolve();
function startHelper(){
  const executable=process.env.SystemRoot?join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'):'powershell.exe';
  const child=spawn(executable,['-NoLogo','-NoProfile','-NonInteractive','-STA','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./recycle-file.ps1',import.meta.url))],{windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
  const said=[];let rest='',errors='',waiting=null,ended=null,idle=null;
  const tell=()=>{if(waiting&&(said.length||ended)){const {resolve,reject}=waiting;waiting=null;said.length?resolve(said.shift()):reject(ended);}};
  const end=error=>{ended||=error;if(helper===self)helper=null;clearTimeout(idle);tell();};
  child.stdin.on('error',()=>{});child.on('error',end);
  child.stdout.setEncoding('utf8').on('data',data=>{const lines=(rest+data).split(/\r?\n/);rest=lines.pop().slice(-8192);said.push(...lines.filter(Boolean));tell();});
  child.stderr.on('data',data=>{errors=(errors+data.toString()).slice(-4096);});
  child.on('close',()=>end(new Error(errors.trim()||'Windows could not recycle the file. Its metadata record was kept.')));
  const self={
    next:()=>new Promise((resolve,reject)=>{waiting={resolve,reject};tell();}),
    send:file=>child.stdin.write(JSON.stringify({path:file})+'\n'),
    stop(error){end(error);child.kill();},
    use(){clearTimeout(idle);child.ref();child.stdin.ref?.();child.stdout.ref?.();child.stderr.ref?.();},
    rest(){child.unref();child.stdin.unref?.();child.stdout.unref?.();child.stderr.unref?.();idle=setTimeout(()=>{if(helper===self)helper=null;child.stdin.end();},2000);idle.unref?.();},
  };
  return self;
}
async function recycleNext(file,validate){
  const own=helper||=startHelper();own.use();
  let timer;const late=new Promise((resolve,reject)=>{timer=setTimeout(()=>{const error=new Error('Recycle Bin operation timed out. Check the file before retrying.');own.stop(error);reject(error);},60000);});
  const run=async()=>{
    if(!own.ready&&await own.next()!==READY)throw new Error('Windows could not recycle the file. Its metadata record was kept.');
    own.ready=true;await validate();own.ready=false;own.send(file);
    const answer=await own.next();
    if(answer.startsWith(FAILED)){
      const said=answer.slice(FAILED.length).trim(),known=fileTrouble({message:said})?.message;
      if(!known&&said.startsWith('HRESULT'))console.error('Recycle Bin: '+said);
      throw new Error(known||(said.startsWith('HRESULT')?'':said)||'Windows could not recycle the file. Its metadata record was kept.');
    }
    if(answer!==DONE)throw new Error('Windows could not recycle the file. Its metadata record was kept.');
  };
  try{await Promise.race([run(),late]);}finally{clearTimeout(timer);own.rest();}
}
// The helper uses IFileOperation and rejects non-recycling operations. There is
// deliberately no fallback to unlink when a drive/file cannot be recycled.
export function recycleFile(file,{mode='recycle',validate=async()=>{}}={}){
  if(mode!=='recycle'||process.platform!=='win32')return Promise.reject(new Error('Windows Recycle Bin deletion is not available on this system. The file was kept.'));
  const task=line.then(()=>recycleNext(file,validate));line=task.catch(()=>{});return task;
}
