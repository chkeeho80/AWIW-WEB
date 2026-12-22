import { appRequest } from '../../shared/app-request.js';
import { createLive, isAbort } from './live.ts';
import { environmentList } from './comfy-environments.ts';
import { newComposerEnvironment } from '../../shared/composer-execution-environment.js';
import { attachmentLimits, readAttachmentChunk, attachmentChunkBase64 } from '../../shared/synavique-materials-ui.js';
import { enKo as tr } from '../../shared/i18n.js';

const base='/api/synavique';
const key=encodeURIComponent;
const room=id=>'/rooms/'+key(id);
export const request=(path,options={})=>appRequest(base+path,{cache:'no-store',...options});
const post=(path,body={},signal)=>request(path,{body,signal});
const put=(path,body)=>request(path,{body,method:'PUT'});
const boards='/api/canvas/boards';

export const talks={
  async list(signal){
    const [list,trash]=await Promise.all([request('/rooms',{signal}),request('/trash',{signal}).catch(error=>{
      if(isAbort(error))throw error;
      return {error};
    })]);
    return {rooms:list.rooms,trash:trash.rooms,trashError:trash.error};
  },
  recent:signal=>appRequest('/api/gallery/images?limit=3&mediaType=image&sort=recent',{signal}),
  create:(title,settings)=>post('/rooms',{title:title||undefined,...(Object.keys(settings).length?{settings}:{})}),
  title:(id,title)=>put(room(id),{title}),
  remove:id=>request(room(id),{method:'DELETE',body:{}}),
  restore:id=>post(room(id)+'/restore'),
  purge:id=>post(id==='all'?'/trash/empty':room(id)+'/purge'),
  settings:(id,settings)=>put(room(id),{settings}),
  defaults:settings=>put('/defaults',{settings}),
  read:(id,range,signal)=>request(room(id)+'?'+new URLSearchParams({view:'timeline',limit:'100',...range}),{signal}),
  send:(id,body)=>post(room(id)+'/messages',body),
  stop:id=>post(room(id)+'/stop'),
  answer:(id,item,body)=>post(room(id)+'/interactions/'+key(item.id),{runId:item.runId,...body}),
  choose:(id,message,preview,body)=>post(room(id)+'/messages/'+key(message)+'/media/'+key(preview)+'/choose',body),
  boardList:signal=>appRequest(boards,{signal}),
  async createBoard(name,signal){
    const rows=await new Promise((accept,reject)=>{
      if(signal.aborted)return reject(signal.reason);
      const cancel=()=>{off();reject(signal.reason)};
      const off=environmentList.subscribe(value=>{
        off();signal.removeEventListener('abort',cancel);
        if(value.error)reject(new Error(value.error.message));else accept(value.items);
      });
      signal.addEventListener('abort',cancel,{once:true});environmentList.refresh();
    });
    const {environmentId,executionBinding}=newComposerEnvironment(rows);
    if(!environmentId)throw new Error(tr('Start ComfyUI first.','먼저 ComfyUI를 켜 주세요.'));
    return appRequest(boards,{body:{name,environmentId,...(executionBinding?{executionBinding}:{})},signal});
  },
  place:(board,item,title)=>appRequest(boards+'/'+key(board)+'/apply',{body:{ops:[{
    op:'add',kind:item.mediaType,assetId:item.assetId,title,
    ...(item.mediaType!=='audio'&&item.width>0&&item.height>0?{size:[item.width,item.height]}:{})
  }]}}),
};

export async function attachments(id,items,signal,progress){
  const path=room(id)+'/attachments',assetIds=items.filter(v=>v.assetId).map(v=>v.assetId);
  const result=assetIds.length?(await post(path+'/assets',{assetIds},signal)).attachments.map(v=>v.id):[];
  if(result.length!==assetIds.length)throw new Error(tr('Check the attachments.','첨부한 자산을 확인해 주세요.'));
  const chunkBytes=attachmentLimits.uploadChunkBytes;
  for(const item of items){
    if(!item.file)continue;
    const {file}=item;
    const {upload}=await post(path,{name:file.name,mime:file.type||'',size:file.size,chunkBytes},signal);
    const dest=path+'/'+key(upload.id),count=Math.ceil(file.size/chunkBytes);
    for(let index=0;index<count;index++){
      signal.throwIfAborted();
      const bytes=await readAttachmentChunk(file,index,chunkBytes);
      await post(dest+'/chunks',{index,dataBase64:attachmentChunkBase64(bytes,0,btoa,chunkBytes)},signal);
      progress(item,(index+1)/count);
    }
    result.push((await post(dest+'/complete',{},signal)).attachment.id);
  }
  return result;
}

export function listen(id,apply){
  let poll,source;
  const fallback=()=>{poll??=setInterval(()=>apply('refresh'),4000)};
  if(typeof EventSource==='function'){
    source=new EventSource(base+room(id)+'/events');
    for(const name of ['changed','delta','running','activity','media-preview','done','deleted']){
      source.addEventListener(name,event=>{
        let data;
        try{data=JSON.parse(event.data||'{}')}catch{apply('refresh');return}
        apply(name,data);
      });
    }
    source.onerror=fallback;
    source.onopen=()=>{if(poll){clearInterval(poll);poll=null;apply('refresh')}};
  }else fallback();
  return ()=>{source?.close();clearInterval(poll)};
}

function feed(path,delay=()=>null){
  return createLive({initial:null,delay,async read(_,signal){
    try{return await request(path,{signal})}
    catch(error){if(isAbort(error))throw error;return {error}}
  }});
}
export const accounts={
  health:feed('/health'),config:feed('/config'),versions:feed('/cli-updates'),
  usage:id=>feed('/usage'+(id?'?roomId='+key(id):''),()=>60000),
  login:id=>post('/providers/'+key(id)+'/login'),
  watchLogin:id=>feed('/providers/'+key(id)+'/login',v=>v?.status==='waiting'?1500:null),
  update:id=>post('/providers/'+key(id)+'/update'),
  async refresh(){
    const [health,config]=await Promise.all([request('/health?refresh=1'),request('/config?refresh=1')]);
    this.health.set(health);this.config.set(config);
  }
};
