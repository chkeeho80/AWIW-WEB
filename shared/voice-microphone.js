import {t} from './i18n.js';
import './locales/microphone.js';

/** What went wrong with the microphone, in the person's words. */
const PROBLEMS={UNSUPPORTED:'unsupported',INSECURE_CONTEXT:'unsupported',PERMISSION_DENIED:'denied',DEVICE_NOT_FOUND:'missing',DEVICE_UNAVAILABLE:'busy',EMPTY_AUDIO:'empty'};
export const microphoneProblem=error=>t('microphone.'+(PROBLEMS[error?.code]||'failed'));

// Capture stays in this tab until the caller explicitly uploads the returned WAV.
// No speech service, persistent storage or microphone request runs on construction.
const MIN_SECONDS=0.3,MAX_WAVE_BYTES=32*1024*1024;
const MIME_TYPES=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'];
const ERROR_MESSAGES={
  UNSUPPORTED:'This browser does not support microphone recording.',
  INSECURE_CONTEXT:'Microphone recording requires localhost or HTTPS.',
  PERMISSION_DENIED:'Microphone permission was not granted.',
  DEVICE_NOT_FOUND:'No available microphone was found.',
  DEVICE_UNAVAILABLE:'The microphone is busy or unavailable.',
  RECORDING_FAILED:'The browser could not record microphone audio.',
  DECODE_FAILED:'The browser could not prepare the recorded audio.',
  EMPTY_AUDIO:'Record at least a short sentence before stopping.',
  AUDIO_TOO_LARGE:'The recorded audio is too large.',
  BUSY:'The previous recording is still being prepared.'
};
function captureError(code){return Object.assign(new Error(ERROR_MESSAGES[code]||ERROR_MESSAGES.RECORDING_FAILED),{code});}
function mediaError(error){
  const code=error?.name==='NotAllowedError'||error?.name==='SecurityError'?'PERMISSION_DENIED'
    :error?.name==='NotFoundError'||error?.name==='OverconstrainedError'?'DEVICE_NOT_FOUND'
    :error?.name==='NotReadableError'||error?.name==='AbortError'?'DEVICE_UNAVAILABLE':'RECORDING_FAILED';
  return captureError(code);
}
function deferred(){
  let resolve,reject,settled=false;
  const promise=new Promise((yes,no)=>{resolve=value=>{if(!settled){settled=true;yes(value);}};reject=error=>{if(!settled){settled=true;no(error);}};});
  // Automatic duration/device stops may finish before a caller retrieves stop().
  void promise.catch(()=>{});
  return {promise,resolve,reject};
}
function writeAscii(view,offset,text){for(let i=0;i<text.length;i++)view.setUint8(offset+i,text.charCodeAt(i));}
function encodeWave(buffer,Window){
  const channels=Number(buffer?.numberOfChannels),frames=Number(buffer?.length),sampleRate=Number(buffer?.sampleRate);
  if(!Number.isInteger(channels)||channels<1||!Number.isInteger(frames)||frames<1||!Number.isFinite(sampleRate)||sampleRate<8000||sampleRate>384000)throw captureError('DECODE_FAILED');
  const duration=frames/sampleRate;
  if(duration<MIN_SECONDS)throw captureError('EMPTY_AUDIO');
  const bytes=44+frames*2;if(bytes>MAX_WAVE_BYTES)throw captureError('AUDIO_TOO_LARGE');
  const output=new ArrayBuffer(bytes),view=new DataView(output);
  writeAscii(view,0,'RIFF');view.setUint32(4,bytes-8,true);writeAscii(view,8,'WAVE');writeAscii(view,12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,sampleRate,true);
  view.setUint32(28,sampleRate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);writeAscii(view,36,'data');view.setUint32(40,frames*2,true);
  const inputs=Array.from({length:channels},(_,index)=>buffer.getChannelData(index));
  for(let frame=0;frame<frames;frame++){
    let sample=0;for(const input of inputs)sample+=Number.isFinite(input[frame])?input[frame]:0;
    sample=Math.max(-1,Math.min(1,sample/channels));
    view.setInt16(44+frame*2,Math.round(sample*(sample<0?32768:32767)),true);
  }
  return {file:new Window.File([output],'microphone.wav',{type:'audio/wav'}),duration};
}

export function createVoiceMicrophone({getWindow=()=>window,onState=()=>{},maxSeconds=120}={}){
  const limit=Number.isFinite(maxSeconds)&&maxSeconds>=MIN_SECONDS?Math.min(120,maxSeconds):120;
  let current=null,lastResult=null,lastError=null,state={status:'idle',elapsedSeconds:0};
  const supported=()=>{try{const Window=getWindow?.();return !!(Window?.isSecureContext!==false&&Window?.navigator?.mediaDevices?.getUserMedia&&Window.MediaRecorder&&(Window.AudioContext||Window.webkitAudioContext)&&Window.Blob&&Window.File);}catch{return false;}};
  const snapshot=()=>({...state,supported:supported(),error:state.error?{...state.error}:undefined});
  const emit=value=>{state={...value,...(current?.deviceLabel?{deviceLabel:current.deviceLabel}:{})};try{onState(snapshot());}catch{/* A view callback must not keep a microphone open. */}};
  const isCurrent=session=>current===session&&!session.cancelled&&!session.finished;
  const elapsed=session=>Math.min(limit,Math.max(0,(session.now()-session.startedAt)/1000));
  function clearTimer(session){if(session.timer!==null){session.Window.clearInterval(session.timer);session.timer=null;}}
  function releaseTracks(session){
    for(const track of session.stream?.getTracks?.()||[]){
      const listener=session.trackListeners.get(track);if(listener)track.removeEventListener?.('ended',listener);
      if(session.releasedTracks.has(track))continue;session.releasedTracks.add(track);
      try{track.stop();}catch{/* Continue releasing all remaining tracks. */}
    }
    session.trackListeners.clear();
  }
  function detachRecorder(session){
    const recorder=session.recorder;if(!recorder)return;
    recorder.ondataavailable=null;recorder.onstop=null;recorder.onerror=null;
  }
  function closeContext(session){const context=session.context;session.context=null;if(context)try{void Promise.resolve(context.close?.()).catch(()=>{});}catch{/* Context is already closed. */}}
  function clear(session){clearTimer(session);detachRecorder(session);releaseTracks(session);closeContext(session);session.chunks.length=0;}
  function fail(session,error){
    if(!isCurrent(session))return;
    session.finished=true;detachRecorder(session);
    try{if(session.recorder?.state!=='inactive')session.recorder?.stop();}catch{/* Tracks are still released below. */}
    clear(session);current=null;lastResult=null;lastError=error;
    emit({status:'error',elapsedSeconds:session.startedAt?elapsed(session):0,error:{code:error.code||'RECORDING_FAILED',message:error.message}});
    session.started.reject(error);session.result.reject(error);
  }
  async function finish(session){
    if(!isCurrent(session)||session.finishing)return;session.finishing=true;
    clearTimer(session);releaseTracks(session);
    emit({status:'processing',elapsedSeconds:elapsed(session),...(session.stopReason?{stopReason:session.stopReason}:{})});
    try{
      const blob=new session.Window.Blob(session.chunks,{type:session.recorder?.mimeType||session.mimeType||'audio/webm'});
      if(!blob.size)throw captureError('EMPTY_AUDIO');
      const input=await blob.arrayBuffer();if(!isCurrent(session))return;
      const AudioContext=session.Window.AudioContext||session.Window.webkitAudioContext;
      session.context=new AudioContext();
      let decoded;
      try{decoded=await session.context.decodeAudioData(input);}catch{throw captureError('DECODE_FAILED');}
      if(!isCurrent(session))return;
      const result=encodeWave(decoded,session.Window);
      session.finished=true;clear(session);current=null;lastResult=result;lastError=null;
      const stopReason=session.stopReason;
      session.result.resolve(result);
      emit({status:'idle',elapsedSeconds:result.duration,...(stopReason?{stopReason}:{})});
    }catch(error){fail(session,error?.code?error:captureError('DECODE_FAILED'));}
  }
  function requestStop(session,reason){
    if(!isCurrent(session)||session.stopping)return;session.stopping=true;session.stopReason=reason||undefined;
    clearTimer(session);
    emit({status:'processing',elapsedSeconds:elapsed(session),...(session.stopReason?{stopReason:session.stopReason}:{})});
    try{
      if(session.recorder?.state==='inactive')void finish(session);
      else session.recorder.stop();
      // MediaRecorder.stop queues the final dataavailable event before stop.
      releaseTracks(session);
    }catch{fail(session,captureError('RECORDING_FAILED'));}
  }
  function start({deviceId}={}){
    if(current){if(state.status==='processing')return Promise.reject(captureError('BUSY'));return current.started.promise;}
    const Window=getWindow?.();
    let supportError=null;
    if(Window?.isSecureContext===false)supportError=captureError('INSECURE_CONTEXT');
    else if(!Window?.navigator?.mediaDevices?.getUserMedia||!Window.MediaRecorder||!(Window.AudioContext||Window.webkitAudioContext)||!Window.Blob||!Window.File)supportError=captureError('UNSUPPORTED');
    if(supportError){lastResult=null;lastError=supportError;emit({status:'error',elapsedSeconds:0,error:{code:supportError.code,message:supportError.message}});return Promise.reject(supportError);}
    const session={Window,stream:null,recorder:null,chunks:[],bytes:0,trackListeners:new Map(),releasedTracks:new Set(),timer:null,context:null,startedAt:0,now:()=>Window.performance?.now?.()??Date.now(),started:deferred(),result:deferred(),cancelled:false,finished:false,stopping:false,finishing:false};
    current=session;lastResult=null;lastError=null;emit({status:'requesting',elapsedSeconds:0});
    // An ignored permission prompt may remain pending indefinitely. cancel() settles
    // the caller immediately and releases any stream that resolves afterwards.
    void Promise.resolve().then(()=>{
      if(!isCurrent(session))return null;
      const selected=typeof deviceId==='string'&&deviceId?{deviceId:{exact:deviceId}}:true;
      return Window.navigator.mediaDevices.getUserMedia({audio:selected,video:false});
    }).then(stream=>{
      if(!stream)return;
      session.stream=stream;
      if(!isCurrent(session)){releaseTracks(session);return;}
      const tracks=stream.getAudioTracks?.()||stream.getTracks?.()||[];
      if(!tracks.length||tracks.every(track=>track.readyState==='ended'))throw captureError('DEVICE_UNAVAILABLE');
      session.deviceLabel=String(tracks.find(track=>track.label)?.label||'').slice(0,200);
      session.mimeType=MIME_TYPES.find(value=>{try{return Window.MediaRecorder.isTypeSupported?.(value);}catch{return false;}})||'';
      session.recorder=session.mimeType?new Window.MediaRecorder(stream,{mimeType:session.mimeType}):new Window.MediaRecorder(stream);
      session.recorder.ondataavailable=event=>{
        if(!isCurrent(session)||!event.data?.size)return;
        session.bytes+=event.data.size;
        if(session.bytes>MAX_WAVE_BYTES){fail(session,captureError('AUDIO_TOO_LARGE'));return;}
        session.chunks.push(event.data);
      };
      session.recorder.onerror=()=>fail(session,captureError('RECORDING_FAILED'));
      session.recorder.onstop=()=>{if(!session.stopping)session.stopReason='device-ended';void finish(session);};
      for(const track of tracks){const listener=()=>requestStop(session,'device-ended');session.trackListeners.set(track,listener);track.addEventListener?.('ended',listener);}
      session.recorder.start(1000);session.startedAt=session.now();
      session.timer=Window.setInterval(()=>{
        if(!isCurrent(session)||session.stopping)return;
        const seconds=elapsed(session);emit({status:'recording',elapsedSeconds:seconds});
        if(seconds>=limit)requestStop(session,'limit');
      },200);
      emit({status:'recording',elapsedSeconds:0});session.started.resolve(true);
    }).catch(error=>fail(session,error?.code?error:mediaError(error)));
    return session.started.promise;
  }
  function stop(){
    if(!current){if(lastError)return Promise.reject(lastError);return Promise.resolve(lastResult);}
    if(state.status==='requesting'){cancel();return Promise.resolve(null);}
    const session=current;requestStop(session);return session.result.promise;
  }
  function cancel(){
    const session=current;current=null;lastResult=null;lastError=null;
    if(session){session.cancelled=true;detachRecorder(session);try{if(session.recorder?.state!=='inactive')session.recorder?.stop();}catch{/* Device may already have stopped. */}clear(session);session.started.resolve(false);session.result.resolve(null);}
    emit({status:'idle',elapsedSeconds:0});
  }
  return {start,stop,cancel,dispose:cancel,getState:snapshot,getStream:()=>current&&!current.stopping?current.stream:null};
}
