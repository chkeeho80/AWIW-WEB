import {readFile,mkdir,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';

const catalog=new URL('../resources/blender-sets/cmu-motions.txt',import.meta.url);
let entries;
async function motions(){
  if(!entries)entries=(await readFile(catalog,'utf8')).trim().split(/\r?\n/).map(line=>{
    const [id,...words]=line.split('\t');return {id,description:words.join(' ')};
  });
  return entries;
}
function words(value){
  return String(value).toLowerCase().match(/[a-z0-9_]+/g)?.map(w=>w.replace(/ing$/,'').replace(/s$/,''))??[];
}
export async function searchMotion(query){
  const terms=words(query).filter(t=>!['on','to','the','and','a','in','of'].includes(t));
  return (await motions()).map(entry=>{
    const phrase=entry.description.toLowerCase(),tokens=words(phrase);
    const score=terms.reduce((n,t)=>n+(entry.id===t?100:tokens.includes(t)?3:t.length>=3&&tokens.some(w=>w.startsWith(t))?1:0),0);
    return {...entry,score};
  }).filter(m=>m.score>0).sort((a,b)=>b.score-a.score||a.description.length-b.description.length||a.id.localeCompare(b.id)).slice(0,18);
}
export async function getMotion(id,cache,signal){
  const entry=(await motions()).find(m=>m.id===id);
  if(!entry)throw Error('Unknown CMU motion ID. Search the catalog first.');
  const directory=join(cache,'motions'),file=join(directory,id+'.bvh');
  const url='https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/'+id.split('_')[0].padStart(3,'0')+'/'+id+'.bvh';
  const valid=b=>b.length<=24*1024*1024&&b.subarray(0,16).toString('ascii').startsWith('HIERARCHY')&&b.includes(Buffer.from('Frame Time:'));
  let bytes=await readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!bytes||!valid(bytes)){
    const res=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(45000)]),redirect:'error'});
    if(!res.ok)throw Error('CMU download failed ('+res.status+'). Choose another clip or author the motion.');
    const chunks=[];let size=0;
    for await(const chunk of res.body){
      size+=chunk.length;if(size>24*1024*1024)throw Error('Selected BVH exceeds the worker file limit.');
      chunks.push(chunk);
    }
    bytes=Buffer.concat(chunks);if(!valid(bytes))throw Error('Invalid BVH motion.');
    await mkdir(directory,{recursive:true});
    const temp=file+'.'+randomUUID();try{await writeFile(temp,bytes);await rename(temp,file);}finally{await rm(temp,{force:true});}
  }
  return {...entry,file,url,sha256:createHash('sha256').update(bytes).digest('hex')};
}
