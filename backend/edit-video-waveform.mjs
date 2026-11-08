import {promises as fs,constants} from 'node:fs';
import {createGalleryWaveforms,waveformBins} from './gallery-waveform.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const signature=info=>[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].map(String).join(':');
const identifier=value=>typeof value==='string'&&/^evs_[a-f0-9-]{36}$/.test(value);
const MAX_BYTES=512*1024**2,MAX_SECONDS=1800;

export function normalizeVideoEditWaveformQuery(query=new URLSearchParams()){
  if(!(query instanceof URLSearchParams))throw fail(400,'Choose only a waveform bin count.');
  const entries=[...query];
  if(entries.length>1||entries.some(([key])=>key!=='bins'))throw fail(400,'Choose only a waveform bin count.');
  return {bins:waveformBins(entries[0]?.[1]??160)};
}

// The Edit owner resolves an immutable private source. Reuse the measured
// waveform engine; neither caller paths nor gallery URL guesses are accepted.
export function createVideoEditWaveforms({resolveSource,scratchDir,validateScratch,waveformOptions={}}={}){
  if(typeof resolveSource!=='function')throw fail(500,'Video waveforms require the editing-source owner.');
  const owner=createGalleryWaveforms({...waveformOptions,scratchDir,validateScratch,
    inputLimit:Math.min(MAX_BYTES,waveformOptions.inputLimit??MAX_BYTES),durationLimit:Math.min(MAX_SECONDS,waveformOptions.durationLimit??MAX_SECONDS)});
  const active=new Set(),pending=new Set();let closed=false,closing;
  function read(sourceId,{bins=160,signal}={}){
    if(closed)return Promise.reject(fail(503,'Video waveform preparation is stopped.'));
    if(!identifier(sourceId))return Promise.reject(fail(400,'Choose a registered editing video.'));
    let count;try{count=waveformBins(bins);}catch(error){return Promise.reject(error);}
    const controller=new AbortController(),combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
    active.add(controller);
    const task=(async()=>{
      combined.throwIfAborted();const source=await resolveSource(sourceId);combined.throwIfAborted();
      if(source?.id!==sourceId||source.mediaType!=='video'||source.hasAudio!==true)throw fail(422,'This editing video has no original audio waveform.');
      if(typeof source.path!=='string'||typeof source.assertCurrent!=='function'||typeof source.signature!=='string'||!/^[a-f0-9]{64}$/.test(source.revision))throw fail(409,'The editing source no longer has a verified file revision.');
      if(!Number.isSafeInteger(source.bytes)||source.bytes<=0||source.bytes>MAX_BYTES||!Number.isFinite(source.duration)||source.duration<=0||source.duration>MAX_SECONDS)throw fail(413,'Waveform previews support source videos up to 512 MiB and 30 minutes.');
      await source.assertCurrent();combined.throwIfAborted();
      const handle=await fs.open(source.path,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
      try{
        const info=await handle.stat({bigint:true});
        if(!info.isFile()||info.size!==BigInt(source.bytes)||signature(info)!==source.signature)throw fail(409,'The editing video changed before waveform preparation.');
        const value=await owner.read({handle,size:source.bytes,revision:source.revision,bins:count,signal:combined,assertCurrent:source.assertCurrent});
        combined.throwIfAborted();await source.assertCurrent();
        return {...value,sourceId,sourceRevision:source.revision,sourceDuration:source.duration};
      }finally{await handle.close();}
    })().finally(()=>{active.delete(controller);pending.delete(task);});
    pending.add(task);return task;
  }
  return {read,close(){if(closing)return closing;closed=true;for(const controller of active)controller.abort();closing=Promise.allSettled([owner.close(),...pending]).then(()=>{});return closing;}};
}
