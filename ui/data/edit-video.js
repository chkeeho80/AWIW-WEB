import {appRequest} from '../../shared/app-request.js';
import {videoEditIdentifier as valid} from '../../shared/edit-video-state.js';
import {createEditVideoUpscale} from '../../shared/edit-video-upscale.js';
import {t} from '../../shared/i18n.js';
import {INTRO} from '../../shared/video-intro.js';

const label=(key,values)=>t('editVideo.'+key,values);
const root='/api/edit-video';
/** The frames of the intro's light, to be taken out one by one. */
export async function openIntroLight(){
  const data=await (await fetch(INTRO.url)).arrayBuffer(),light=new ImageDecoder({type:'image/avif',data});
  await light.tracks.ready;return light;
}

export class EditVideos {
  constructor(ctx,signal,onCatalog){
    this.ctx=ctx;
    this.signal=signal;
    this.upscaler=createEditVideoUpscale({fetcher:ctx.fetcher,onStatus:onCatalog});
    signal.addEventListener('abort',()=>this.upscaler.destroy(),{once:true});
  }
  request(path,body,options={}){
    return appRequest(root+path,{body,signal:this.signal,fetcher:this.ctx.fetcher,fallback:label('error'),...options});
  }
  /** NVIDIA's RTX parts for one ComfyUI: what is there, or (prepare) fetching them. */
  rtxSetup(environmentId,prepare){
    return appRequest('/api/comfy/environments/'+encodeURIComponent(environmentId)+'/video/upscale/rtx-setup'+(prepare?'/prepare':''),
      {body:prepare?{}:undefined,signal:this.signal,fetcher:this.ctx.fetcher,fallback:label('error')});
  }
  async recent(){
    const {items}=await appRequest('/api/gallery/images?mediaType=video&limit=8',{fetcher:this.ctx.fetcher,signal:this.signal});
    return items.filter(row=>valid(row.id)&&row.availability!=='missing'&&(!row.mediaType||row.mediaType==='video')).slice(0,8);
  }
  async waveform(source,signal,bins=512){
    const row=await this.request('/sources/'+source.id+'/waveform?bins='+bins,undefined,{signal});
    if(row.sourceId!==source.id||row.sourceRevision!==source.revision||!Number.isFinite(row.duration)||row.duration<=0||
      !Array.isArray(row.peaks)||!row.peaks.length||row.peaks.length>512||row.peaks.some(n=>!Number.isFinite(n)||n<0||n>1))return [];
    return row.peaks;
  }
  /** How loud a sound is, and the gain that makes it as loud as films usually are (gainDb null: nothing is heard). */
  loudness(sourceId){return this.request('/sources/'+sourceId+'/loudness')}
  /** When the lines of a song are sung in this source; without words, the ones it was made with. */
  lyrics(sourceId,words,signal){return this.request('/sources/'+sourceId+'/lyrics',words,{signal})}
  async list(trash,signal=this.signal){
    return (await this.request('/works'+(trash?'?trash=true':''),undefined,{signal})).items.filter(row=>valid(row.id));
  }
  save(work,settings){
    const fresh=work.transient,body={name:work.name,...(work.sourceId?{sourceId:work.sourceId}:{}),settings};
    return this.request(fresh?'/works':'/works/'+work.id,fresh?body:{expectedRevision:work.revision,settings},{
      method:fresh?'POST':'PUT',signal:null
    });
  }
  update(work,patch){
    return this.request('/works/'+work.id,{expectedRevision:work.revision,...patch},{method:'PUT'});
  }
  async upload(file,limits,signal,progress,mediaType='video'){
    const max=(mediaType==='audio'?limits.soundBytes:limits.uploadBytes)||2**31;
    if(!file.size||file.size>max)throw Error(label('uploadLimit',{size:Math.round(max/2**20)}));
    const result=await this.request('/uploads',{name:file.name,size:file.size,mediaType},{signal});
    const id=result.upload?.id||result.id;
    if(!valid(id))throw Error(label('error'));
    const path='/uploads/'+id,chunk=Math.min(limits.chunkBytes||2**20,2**20);
    try{
      for(let offset=0;offset<file.size;offset+=chunk){
        const bytes=new Uint8Array(await file.slice(offset,offset+chunk).arrayBuffer());
        signal.throwIfAborted();
        let binary='';
        for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
        await this.request(path+'/chunks',{offset,data:btoa(binary)},{signal});
        progress((offset+bytes.length)/file.size);
      }
      return await this.request(path+'/complete',{},{signal});
    }catch(error){
      await this.request(path+'/cancel',{},{signal:null}).catch(()=>{});
      throw error;
    }
  }
}
