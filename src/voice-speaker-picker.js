import {t} from './i18n.js';
import {renderIcon} from './icons.js';
import './locales/composer-voice.js';

const tr=(key,values)=>t('composerVoice.'+key,values);
const supported=new Set(['qwen3-tts-custom-voice','qwen3-tts-0.6b-custom-voice']);
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(value);
const pending=value=>['requesting','queued','running'].includes(value?.status);
const metadata={sohee:['female','Korean'],ryan:['male','English'],aiden:['male','English'],vivian:['female','Chinese'],serena:['female','Chinese'],uncle_fu:['male','Chinese'],dylan:['male','Chinese'],eric:['male','Chinese'],ono_anna:['female','Japanese']};
const keyFor=(modelId,voice)=>modelId+'\0'+voice;
export function safeVoiceSpeakerPreviewUrl(value){
  return typeof value==='string'&&/^\/api\/voice\/(?:previews|presets)\/[A-Za-z0-9_-]{1,100}\/file$/.test(value)?value:'';
}

// Selection belongs to the Composer. Filtering and listening never call onSelect.
// Preview work is shared by the backend cache; leaving this UI only stops its
// own playback and polling, and never cancels another browser's preparation.
export function createVoiceSpeakerPicker({fetcher=(...args)=>fetch(...args),onSelect=()=>{},onStateChange=()=>{},pollMs=1000,audioFactory}={}){
  let host,events,externalSignal,externalAbort,audio,grid,feedback,filters,requestController,epoch=0,activeKey='',playingKey='',notice='',error=false,lastStatus='';
  const state={modelId:'',speakers:[],selected:'',ready:false,busy:false,filter:'all'},rows=new Map(),previews=new Map();
  const translated=key=>{const value=tr(key);return value.startsWith('composerVoice.')?key:value;};
  function entries(){
    const result=[],seen=new Set();
    for(const value of state.speakers||[]){
      const item=typeof value==='string'?{id:value}:value;if(!item||!validId(item.id)||seen.has(item.id))continue;
      seen.add(item.id);const fallback=metadata[item.id]||[],preview=item.preview&&typeof item.preview==='object'?item.preview:{};
      const name=tr('speaker_'+item.id);result.push({id:item.id,label:typeof item.label==='string'&&item.label?item.label:name.startsWith('composerVoice.')?item.id:name.split(' · ')[0],gender:['male','female'].includes(item.gender)?item.gender:fallback[0]||'',nativeLanguage:item.nativeLanguage||fallback[1]||'',preview:{...preview,url:safeVoiceSpeakerPreviewUrl(preview.url),canGenerate:preview.canGenerate===undefined?state.ready:preview.canGenerate===true}});
    }
    if(validId(state.selected)&&!seen.has(state.selected))result.push({id:state.selected,label:state.selected,gender:'',nativeLanguage:'',unavailable:true,preview:{status:'missing',canGenerate:false,url:''}});
    return result;
  }
  const previewOf=item=>previews.get(keyFor(state.modelId,item.id))||item.preview;
  function emit(){
    const value={busy:Boolean(activeKey),playing:Boolean(playingKey)},next=JSON.stringify(value);if(next===lastStatus)return;
    lastStatus=next;onStateChange(value);
  }
  function stopPlayback(){
    if(audio){audio.pause();audio.removeAttribute('src');audio.load?.();}playingKey='';
  }
  function stopRequest(){requestController?.abort();requestController=null;activeKey='';}
  function stop(){++epoch;stopRequest();stopPlayback();notice='';error=false;emit();}
  function setPreview(key,value){
    previews.set(key,value);if(previews.size>64){const oldest=[...previews.keys()].find(id=>id!==activeKey&&id!==playingKey);if(oldest)previews.delete(oldest);}
  }
  function paint(){
    if(!host)return;host.hidden=!supported.has(state.modelId);const choices=entries();
    for(const button of filters.querySelectorAll('[data-vsp-filter]')){const filter=button.dataset.vspFilter;button.setAttribute('aria-pressed',String(filter===state.filter));button.querySelector('span').textContent=tr(filter==='all'?'speakerAll':filter);button.querySelector('small').textContent=String(filter==='all'?choices.length:choices.filter(item=>item.gender===filter).length);}
    const live=new Set();
    for(const item of choices){
      live.add(item.id);let row=rows.get(item.id);
      if(!row){row=host.ownerDocument.createElement('div');row.className='vsp-choice';row.innerHTML=`<button type="button" class="vsp-select"><span class="vsp-name"></span><span class="vsp-language"></span></button><button type="button" class="vsp-preview">${renderIcon('play',{size:14})}</button>`;row.querySelector('.vsp-select').dataset.vspSelect=item.id;row.querySelector('.vsp-preview').dataset.vspPreview=item.id;rows.set(item.id,row);grid.append(row);}
      row.hidden=state.filter!=='all'&&item.gender!==state.filter;row.classList.toggle('is-selected',item.id===state.selected);
      const select=row.querySelector('.vsp-select'),button=row.querySelector('.vsp-preview'),preview=previewOf(item),key=keyFor(state.modelId,item.id),playing=playingKey===key;
      select.disabled=state.busy||item.unavailable;select.setAttribute('aria-pressed',String(item.id===state.selected));select.setAttribute('aria-label',tr('speakerChoose',{name:item.label}));select.querySelector('.vsp-name').textContent=item.label;
      select.querySelector('.vsp-language').textContent=item.unavailable?tr('speakerUnknown'):item.nativeLanguage?translated(item.nativeLanguage):'';
      const cached=preview.status==='complete'&&safeVoiceSpeakerPreviewUrl(preview.url),existing=pending(preview)&&validId(preview.id),canStart=!state.busy&&state.ready&&item.preview.canGenerate&&!activeKey;
      button.disabled=activeKey===key||!cached&&!existing&&!canStart;button.classList.toggle('is-playing',playing);button.classList.toggle('is-preparing',activeKey===key);button.setAttribute('aria-pressed',String(playing));
      const label=tr(playing?'speakerPreviewPause':activeKey===key?'speakerPreviewPreparing':'speakerPreview',{name:item.label});button.setAttribute('aria-label',label);button.title=button.disabled&&activeKey!==key?tr('speakerPreviewUnavailable'):label;
      const icon=playing?'pause':'play';if(button.dataset.icon!==icon){button.innerHTML=renderIcon(icon,{size:14});button.dataset.icon=icon;}
    }
    for(const [id,row]of rows)if(!live.has(id)){row.remove();rows.delete(id);}
    feedback.textContent=notice;feedback.hidden=!notice;feedback.classList.toggle('is-error',error);emit();
  }
  async function request(url,body,signal){
    const response=await fetcher(url,{signal,...(body?{method:'POST',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)}:{})}),value=await response.json();
    if(!response.ok)throw Error(value.error?.message||value.message||tr('speakerPreviewFailed'));
    return value.preview;
  }
  function checked(value,modelId,voice){
    if(!value||!validId(value.id)||value.modelId!==modelId||value.voice!==voice||!['queued','running','complete','failed','cancelled'].includes(value.status))throw Error(tr('speakerPreviewFailed'));
    return {...value,url:safeVoiceSpeakerPreviewUrl(value.url)};
  }
  function delay(signal){
    return new Promise(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve(!signal.aborted);},timer=setTimeout(done,Math.max(100,pollMs));signal.addEventListener('abort',done,{once:true});if(signal.aborted)done();});
  }
  async function play(item,preview,key,own){
    const url=safeVoiceSpeakerPreviewUrl(preview.url);if(!url)throw Error(tr('speakerPreviewLoadError'));
    if(audio.getAttribute('src')!==url){audio.pause();audio.setAttribute('src',url);}else if(audio.ended)audio.currentTime=0;
    try{await audio.play();if(own!==epoch||!host)return;playingKey=key;notice='';error=false;paint();}
    catch(cause){if(own!==epoch||!host)return;playingKey='';notice=tr(cause.name==='NotAllowedError'?'speakerPreviewReady':'speakerPreviewLoadError');error=cause.name!=='NotAllowedError';if(error)setPreview(key,{...preview,status:'failed',url:''});paint();}
  }
  async function previewVoice(id){
    if(!supported.has(state.modelId))return;const item=entries().find(row=>row.id===id);if(!item||item.unavailable)return;
    const key=keyFor(state.modelId,id),preview=previewOf(item);if(activeKey===key)return;
    if(playingKey===key){audio.pause();playingKey='';notice='';paint();return;}
    if(preview.status==='complete'&&safeVoiceSpeakerPreviewUrl(preview.url)){stopRequest();const own=++epoch;playingKey='';await play(item,preview,key,own);return;}
    const existing=validId(preview.id)&&pending(preview);if(!existing&&(!state.ready||state.busy||!item.preview.canGenerate)||activeKey)return;
    stopPlayback();const own=++epoch,modelId=state.modelId;requestController=new (host.ownerDocument.defaultView.AbortController)();const signal=requestController.signal;activeKey=key;notice=tr('speakerPreviewPreparing',{name:item.label});error=false;paint();
    const current=()=>own===epoch&&host?.isConnected&&activeKey===key&&!signal.aborted;
    try{
      let value=checked(validId(preview.id)&&pending(preview)?await request('/api/voice/previews/'+encodeURIComponent(preview.id),null,signal):await request('/api/voice/previews',{modelId,voice:id},signal),modelId,id);
      for(let count=0;current();count++){
        setPreview(key,value);notice=tr(value.status==='queued'?'speakerPreviewQueued':'speakerPreviewPreparing',{name:item.label});paint();
        if(value.status==='complete'){if(!value.url)throw Error(tr('speakerPreviewLoadError'));activeKey='';notice='';paint();await play(item,value,key,own);return;}
        if(value.status==='failed'||value.status==='cancelled')throw Error(typeof value.error==='string'?value.error:value.error?.message||tr(value.status==='cancelled'?'speakerPreviewCancelled':'speakerPreviewFailed'));
        if(count>=119){notice=tr('speakerPreviewWaiting');return;}
        if(!await delay(signal)||!current())return;
        value=checked(await request('/api/voice/previews/'+encodeURIComponent(value.id),null,signal),modelId,id);
      }
    }catch(cause){if(!current()||cause.name==='AbortError')return;setPreview(key,{...preview,status:'failed',url:''});notice=String(cause.message||tr('speakerPreviewFailed')).slice(0,400);error=true;}
    finally{if(own===epoch){activeKey='';requestController=null;paint();}}
  }
  function mount(element,{signal}={}){
    unmount();if(!element||signal?.aborted)return;host=element;events=new (host.ownerDocument.defaultView.AbortController)();host.classList.add('voice-speaker-picker');
    host.innerHTML=`<div class="vsp-filters" role="group" aria-label="${tr('speakerChoices')}">${['all','male','female'].map(filter=>`<button type="button" data-vsp-filter="${filter}" aria-pressed="false"><span></span><small></small></button>`).join('')}</div><div class="vsp-grid" role="group" aria-label="${tr('speakerChoices')}"></div><p class="vsp-feedback" role="status" aria-live="polite" hidden></p>`;
    filters=host.querySelector('.vsp-filters');grid=host.querySelector('.vsp-grid');feedback=host.querySelector('.vsp-feedback');audio=audioFactory?audioFactory(host.ownerDocument):host.ownerDocument.createElement('audio');audio.preload='none';audio.hidden=true;audio.setAttribute('aria-hidden','true');host.append(audio);
    host.addEventListener('click',event=>{const button=event.target.closest('button');if(!button||button.disabled)return;if(button.dataset.vspFilter){state.filter=button.dataset.vspFilter;paint();}else if(button.dataset.vspSelect){onSelect(button.dataset.vspSelect);}else if(button.dataset.vspPreview){void previewVoice(button.dataset.vspPreview);}},{signal:events.signal});
    audio.addEventListener('ended',()=>{playingKey='';paint();},{signal:events.signal});audio.addEventListener('pause',()=>{playingKey='';paint();},{signal:events.signal});audio.addEventListener('error',()=>{if(!playingKey)return;const key=playingKey;playingKey='';const previous=previews.get(key)||{};setPreview(key,{...previous,status:'failed',url:''});notice=tr('speakerPreviewLoadError');error=true;paint();},{signal:events.signal});
    if(signal){externalSignal=signal;externalAbort=()=>unmount();signal.addEventListener('abort',externalAbort,{once:true});}paint();
  }
  function update(value={}){
    const previousModel=state.modelId;for(const field of ['modelId','selected'])if(Object.hasOwn(value,field))state[field]=typeof value[field]==='string'?value[field]:'';for(const field of ['ready','busy'])if(Object.hasOwn(value,field))state[field]=value[field]===true;if(Array.isArray(value.speakers))state.speakers=value.speakers;
    if(state.modelId!==previousModel){stop();state.filter='all';}paint();
  }
  function unmount(){
    if(externalSignal&&externalAbort)externalSignal.removeEventListener('abort',externalAbort);externalSignal=externalAbort=null;events?.abort();events=null;stop();audio?.remove();audio=null;host=null;grid=feedback=filters=null;rows.clear();
  }
  const voiceOf=key=>key&&key.startsWith(keyFor(state.modelId,''))?key.slice(keyFor(state.modelId,'').length):'';
  // The stage's voice cards audition through the same cached samples and player.
  return {mount,update,unmount,isBusy:()=>Boolean(activeKey),preview:id=>previewVoice(id),status:()=>({preparing:voiceOf(activeKey),playing:voiceOf(playingKey),supported:supported.has(state.modelId),ready:state.ready})};
}
