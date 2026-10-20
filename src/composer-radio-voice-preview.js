// Auditions are separate from episode history, selected results and Assets.
// Only the native temporary audio URL is presented, never autoplayed.
export function createRadioVoicePreview({tr,esc,request,route,context,onChange=()=>{},safeUrl}) {
  let host,receipt=null,job=null,error='',text='',submitting=false,canceling=false,uncertain=false,polling=false,version=0,mediaKey='';
  const active=value=>['queued','running'].includes(value?.status);
  const busy=()=>submitting||canceling||uncertain||!!(receipt&&!job)||active(job);
  function restore(value){version++;receipt=value?.receipt&&typeof value.receipt.requestId==='string'&&typeof value.receipt.environmentId==='string'?structuredClone(value.receipt):null;text=typeof value?.text==='string'&&value.text?value.text.slice(0,240):tr('voiceSample');job=null;error='';submitting=canceling=uncertain=polling=false;mediaKey=null;paint();}
  const snapshot=()=>({text,receipt:receipt?structuredClone(receipt):null});
  function usesPreviousSettings(current){
    const input=receipt?.input;if(!input)return false;
    const character=current.draft.cast.find(value=>value.id===input.character.id);
    return !character||current.environmentId!==receipt.environmentId||current.draft.model!==input.model||current.draft.language!==input.language||current.draft.seed!==input.seed
      ||character.speaker!==input.character.speaker||character.instruct!==input.character.instruct||text.trim()!==input.text;
  }
  function availability(){const current=context();return current.catalog?.ready===true&&current.catalog?.voicePreviewSupported===true&&current.catalog.models?.includes(current.draft.model)&&Number.isSafeInteger(current.draft.seed)&&current.draft.seed>=0;}
  function paint(){
    if(!host)return;
    const current=context(),slot=host.querySelector('[data-cr-voice-preview]');if(!slot)return;
    const input=slot.querySelector('[data-cr-voice-text]');if(input&&input.value!==text)input.value=text;
    for(const button of host.querySelectorAll('[data-cr-action=voice-preview]')){
      const character=current.draft.cast.find(value=>value.id===button.dataset.value);
      button.disabled=busy()||!availability()||current.episodeBusy||!character?.name?.trim()||!current.speakers.some(value=>value.id===character?.speaker);
    }
    const message=slot.querySelector('[data-cr-voice-status]');
    const node=job?.progress?.node,progress=active(job)&&Number.isFinite(node?.value)&&node.max>0?` · ${Math.round(node.value/node.max*100)}%`:'';
    const state=!current.catalog?.ready&&!receipt?(current.setupReason||tr('generationSpeechNeeded')):error?error:submitting?tr('voiceSubmitting'):uncertain?tr('voiceUncertain'):job?tr('voiceStatus',{name:receipt?.characterName||'',voice:receipt?.speaker||'',status:tr(job.status==='running'?'voiceGenerating':['queued','complete','failed','canceled'].includes(job.status)?job.status:'unknown')})+progress+(job.status==='complete'&&usesPreviousSettings(current)?' · '+tr('voicePreviousSettings'):''):!current.catalog?.ready?(current.setupReason||tr('generationSpeechNeeded')):current.catalog?.voicePreviewSupported!==true?tr('voicePreviewUnavailable'):tr('voicePreviewHelp');
    if(message.textContent!==state)message.textContent=state;
    message.classList.toggle('cr-error',!!error);message.classList.toggle('cr-muted',!error);
    const stop=slot.querySelector('[data-cr-action=voice-stop]');stop.hidden=!active(job);stop.disabled=canceling;
    const reconnect=slot.querySelector('[data-cr-action=voice-reconnect]');reconnect.hidden=!receipt||(!uncertain&&!error);reconnect.disabled=submitting||polling;
    const file=job?.status==='complete'&&job.outputsFinalized!==false?(job.files||[]).find(value=>value.type==='temp'&&safeUrl(value.url)&&/\.(flac|wav|mp3|ogg|opus)$/i.test(value.filename||'')):null;
    const key=file?`${job.promptId}:${file.url}`:'';
    if(key!==mediaKey){slot.querySelector('[data-cr-voice-audio]').innerHTML=file?`<audio controls preload="metadata" src="${esc(file.url)}" aria-label="${esc(tr('voiceAudioLabel',{name:receipt?.characterName||''}))}"></audio>`:'';mediaKey=key;}
  }
  const changed=()=>{onChange();paint();};
  async function poll({retry=false}={}){
    if(!host||!receipt||submitting||polling||(!active(job)&&job&&!uncertain&&!error))return;
    const own=version,selected=receipt;polling=true;
    try{
      const result=await request(route('/radio/voice-previews'+(selected.promptId?'/'+encodeURIComponent(selected.promptId):''),selected.environmentId));
      if(own!==version)return;
      const found=selected.promptId?(result.job||result):(result.items||[]).find(value=>value.previewRequestId===selected.requestId);
      if(found){job=found;receipt.promptId=found.promptId;uncertain=false;error=found.error||found.connectionError||'';if(found.status==='complete'&&found.outputsFinalized!==false&&!(found.files||[]).some(value=>value.type==='temp'&&safeUrl(value.url)))error=tr('voiceNoAudio');}
      else if(retry&&selected.input){
        const result=await request(route('/radio/voice-previews',selected.environmentId),selected.input);if(own!==version)return;
        job=result.job||null;receipt.promptId=job?.promptId||result.prompt_id||result.promptId||'';uncertain=!receipt.promptId;error='';
      }else{uncertain=true;error='';}
    }catch(reason){if(own===version&&reason.name!=='AbortError'){error=reason.message;if(reason.statusCode===404){receipt=null;job=null;uncertain=false;}}}
    finally{if(own===version){polling=false;changed();}}
  }
  async function start(characterId){
    const current=context(),character=current.draft.cast.find(value=>value.id===characterId);
    if(busy()||!availability()||current.episodeBusy||!character?.name?.trim())return;
    if(!text.trim()||text.length>240){error=tr('voiceSentenceRequired');paint();host.querySelector('[data-cr-voice-text]')?.focus();return;}
    const own=version,body={requestId:globalThis.crypto.randomUUID(),model:current.draft.model,language:current.draft.language,character:structuredClone(character),text:text.trim(),seed:current.draft.seed,executionBinding:current.executionBinding};
    receipt={requestId:body.requestId,environmentId:current.environmentId,characterName:character.name,speaker:character.speaker,input:structuredClone(body)};job=null;submitting=true;uncertain=false;error='';changed();
    try{const result=await request(route('/radio/voice-previews',receipt.environmentId),body);if(own!==version)return;job=result.job||null;receipt.promptId=job?.promptId||result.prompt_id||result.promptId||'';if(!receipt.promptId)uncertain=true;}
    catch(reason){if(own===version&&reason.name!=='AbortError'){uncertain=!reason.statusCode||reason.statusCode>=500;error=reason.message;if(!uncertain)receipt=null;}}
    finally{if(own===version){submitting=false;changed();if(receipt&&!error)await poll();}}
  }
  async function cancel(){if(canceling||!active(job)||!receipt?.promptId)return;const own=version;canceling=true;changed();try{await request(route('/cancel',receipt.environmentId),{promptId:receipt.promptId});}catch(reason){if(own===version&&reason.name!=='AbortError')error=reason.message;}finally{if(own===version){canceling=false;changed();await poll();}}}
  return {busy,snapshot,restore,paint,poll,start,cancel,mount(element){host=element;mediaKey=null;if(!text)text=tr('voiceSample');paint();void poll();},unmount(){version++;host=null;submitting=canceling=polling=false;},input(value){text=value;error='';changed();}};
}
