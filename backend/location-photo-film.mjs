import {spawn} from 'node:child_process';
import {mkdtemp,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

function encode(binary,args,cwd,signal){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const child=spawn(binary,['-nostdin','-hide_banner','-loglevel','error','-y',...args],{cwd,signal,windowsHide:true,stdio:['ignore','ignore','pipe']});let err='';
    child.stderr.on('data',data=>{err=(err+data).slice(-700);});
    child.once('error',reject);child.once('close',code=>code===0?resolve():reject(Error(err||'Photo tour encoding stopped.')));
  });
}

// Each take stays at its photographed camera station. A short fade marks travel
// between stations without inventing unseen geometry or footage between rooms.
export async function recordPhotoTour({files,folder,output,binary,signal,onProgress}){
  const temp=await mkdtemp(join(folder,'photo-film-'));
  try{
    const list=[];
    for(const [i,source] of files.entries()){
      onProgress(i,files.length);
      const name='room-'+i+'.mp4';
      const vf='format=yuv444p,scroll=h=0.0011,v360=input=e:output=flat:w=1280:h=720:h_fov=94:v_fov=62:yaw=30:pitch=-8,setsar=1,fade=in:0:9,fade=out:135:9,format=yuv420p';
      await encode(binary,['-loop','1','-framerate','24','-i',source,'-frames:v','144','-vf',vf,'-an','-c:v','libx264','-preset','veryfast','-crf','18',name],temp,signal);
      list.push("file '"+name+"'");
    }
    await writeFile(join(temp,'takes.txt'),list.join('\n'));
    const result=join(temp,'movie.mp4');
    await encode(binary,['-f','concat','-safe','1','-i','takes.txt','-c','copy','-movflags','+faststart',result],temp,signal);
    signal.throwIfAborted();await rename(result,output);onProgress(files.length,files.length);
  }finally{await rm(temp,{recursive:true,force:true});}
}
