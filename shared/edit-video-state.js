import {videoEditUpscaleDefaults as neutralUpscaleDefaults} from './edit-video-defaults.js';
import {readVideoCaptions} from './edit-video-captions.js';
import {videoUpscaleOutputSize} from './video-upscale-size.js';

const copy=value=>JSON.parse(JSON.stringify(value));

const neutralUpscale=value=>value&&typeof value==='object'&&!Array.isArray(value)&&value.enabled!==true&&Object.entries(value).every(([key,item])=>Object.hasOwn(neutralUpscaleDefaults,key)&&item===neutralUpscaleDefaults[key]);

export const videoEditIdentifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
// A work saved before a second sound could be added has no `sound`: none and null are the same edit.
export const videoEditFingerprint=value=>JSON.stringify(value||{},(key,item)=>{
  if(key==='sound'&&item===null)return undefined;
  if(key==='upscale'&&neutralUpscale(item))return undefined;
  if(key==='upscale'&&item?.target==='2x'){const {target:_target,...legacy}=item;return legacy;}
  if(key!=='subtitles'||!item||item.position!==null)return item;
  const {position:_position,...legacy}=item;return legacy;
});

// Saved preferences remain authored changes even while their engine is off.
// Render comparisons only include the optional upscale when it affects pixels.
export const videoEditRenderFingerprint=value=>JSON.stringify(value||{},(key,item)=>{
  if(key==='sound'&&item===null)return undefined;
  if(key==='upscale'&&!item?.enabled)return undefined;
  if(key==='upscale'&&item?.target==='2x'){const {target:_target,...legacy}=item;return legacy;}
  if(key!=='subtitles'||!item||item.position!==null)return item;
  const {position:_position,...legacy}=item;return legacy;
});

// Preserve older exports, but don't label the former landscape-only 4K render
// as matching today's portrait/square output merely because settings are equal.
export function videoEditResultDimensionsMatch(state){
  const settings=state.draft,result=state.job?.result,source=state.work?.source;
  if(!result||!settings?.upscale?.enabled||settings.upscale.target!=='4k')return true;
  const width=settings.canvas?.width||Math.floor((source?.width||0)/2)*2;
  const height=settings.canvas?.height||Math.floor((source?.height||0)/2)*2;
  const expected=videoUpscaleOutputSize({width,height},'4k');
  return result.width===expected.width&&result.height===expected.height;
}

export function videoEditMediaUrl(value){
  if(typeof value!=='string'||value.length>1200||/[\\\u0000-\u0020]/.test(value))return '';
  return /^\/api\/edit-video\/(?:sources|jobs)\/[A-Za-z0-9_-]{1,200}\/(?:file|poster)$/.test(value)||/^\/api\/edit-video\/jobs\/[A-Za-z0-9_-]{1,200}\/before$/.test(value)||/^\/api\/gallery\/images\/[A-Za-z0-9_-]{1,200}\/(?:file|thumbnail)$/.test(value)?value:'';
}

export function createVideoEditHistory(limit=60){
  let previous=[],next=[],last='',snapshot=null,group='';
  return {
    reset(value){previous=[];next=[];last=videoEditFingerprint(value);snapshot=copy(value);group='';},
    capture(value,{key='',at=Date.now()}={}){
      const stamp=videoEditFingerprint(value);if(stamp===last){snapshot=copy(value);return false;}
      // The comparison fingerprint omits neutral optional defaults. History
      // still preserves complete authored snapshots for Undo/Redo.
      if(!(key&&key===group&&at-this.lastAt<600))previous.push(copy(snapshot||{}));
      if(previous.length>limit)previous.shift();next=[];last=stamp;snapshot=copy(value);group=key;this.lastAt=at;return true;
    },
    undo(value){if(!previous.length)return null;next.push(copy(value));const result=previous.pop();last=videoEditFingerprint(result);snapshot=copy(result);group='';return copy(result);},
    redo(value){if(!next.length)return null;previous.push(copy(value));const result=next.pop();last=videoEditFingerprint(result);snapshot=copy(result);group='';return copy(result);},
    get canUndo(){return previous.length>0;},get canRedo(){return next.length>0;},
  };
}

export function videoEditSrtTimestamp(seconds){
  const value=Math.round(Number(seconds)*1000);if(!Number.isFinite(value)||value<0||value>3600000)throw new Error('Invalid subtitle time.');
  const hours=Math.floor(value/3600000),minutes=Math.floor(value/60000)%60,secs=Math.floor(value/1000)%60,millis=value%1000;
  return String(hours).padStart(2,'0')+':'+String(minutes).padStart(2,'0')+':'+String(secs).padStart(2,'0')+','+String(millis).padStart(3,'0');
}

export function changeVideoEditCaption(srt,index,caption){
  const cues=videoEditCaptionCues(srt);if(index>=cues.length)return null;
  if(caption!==null){
    if(!caption||!Number.isFinite(caption.start)||!Number.isFinite(caption.end)||caption.start<0||caption.end<=caption.start||caption.end>3600||!String(caption.text||'').trim())return null;
    const next={start:caption.start,end:caption.end,text:String(caption.text).trim()};
    if(index<0)cues.push(next);else cues[index]=next;
  }else if(index>=0)cues.splice(index,1);else return null;
  return cues.sort((a,b)=>a.start-b.start).map((cue,at)=>(at+1)+'\n'+videoEditSrtTimestamp(cue.start)+' --> '+videoEditSrtTimestamp(cue.end)+'\n'+cue.text).join('\n\n');
}

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const even=value=>Math.max(2,Math.floor(value/2)*2);

// Crop coordinates belong to the unscaled source. Overlay positions belong to
// the complete output canvas, including contain padding and letterbox bars.
export function videoEditPreviewGeometry(source,settings,bounds,{cropMode=false,maxScale=Infinity}={}){
  const sw=Number(source.width)||16,sh=Number(source.height)||9;
  const width=cropMode?sw:settings.canvas.width||even(sw),height=cropMode?sh:settings.canvas.height||even(sh);
  const scale=Math.min(maxScale,Math.max(1,bounds.width)/width,Math.max(1,bounds.height)/height);
  const frame={left:(bounds.width-width*scale)/2,top:(bounds.height-height*scale)/2,width:width*scale,height:height*scale,scale,outputWidth:width,outputHeight:height};
  const crop=settings.crop,cw=even(sw*crop.width),ch=even(sh*crop.height),cx=Math.floor(sw*crop.x/2)*2,cy=Math.floor(sh*crop.y/2)*2;
  const fit=cropMode?1:(settings.canvas.fit==='cover'?Math.max(width/cw,height/ch):Math.min(width/cw,height/ch));
  return {frame,clip:cropMode?{left:0,top:0,width:frame.width,height:frame.height}:{left:(width-cw*fit)/2*scale,top:(height-ch*fit)/2*scale,width:cw*fit*scale,height:ch*fit*scale},media:{left:cropMode?0:((width-cw*fit)/2-cx*fit)*scale,top:cropMode?0:((height-ch*fit)/2-cy*fit)*scale,width:sw*fit*scale,height:sh*fit*scale},crop:{left:crop.x*frame.width,top:crop.y*frame.height,width:crop.width*frame.width,height:crop.height*frame.height}};
}

export function moveVideoEditCrop(crop,handle,dx,dy){
  let {x,y,width,height}=crop;const right=x+width,bottom=y+height;
  if(handle==='move'){x=clamp(x+dx,0,1-width);y=clamp(y+dy,0,1-height);}
  else{
    if(handle.includes('w')){x=clamp(x+dx,0,right-.01);width=right-x;}
    if(handle.includes('e'))width=clamp(width+dx,.01,1-x);
    if(handle.includes('n')){y=clamp(y+dy,0,bottom-.01);height=bottom-y;}
    if(handle.includes('s'))height=clamp(height+dy,.01,1-y);
  }
  return {x,y,width,height};
}

export function videoEditCaptionCues(srt){
  try{return readVideoCaptions(srt)}catch{return []}
}

export function videoEditResultState(state){
  const result=state.job?.result;
  const current=videoEditRenderFingerprint({sourceId:state.work?.sourceId,settings:state.draft});
  const sourceUrl=result&&/^[A-Za-z0-9_-]{1,200}$/.test(state.job?.sourceId||'')?'/api/edit-video/sources/'+encodeURIComponent(state.job.sourceId)+'/file':videoEditMediaUrl(state.work?.source?.url);
  const beforeUrl=videoEditMediaUrl(result?.beforeUrl);
  return {result,url:videoEditMediaUrl(result?.url),stale:Boolean(state.jobSettings&&(current!==state.jobSettings||!videoEditResultDimensionsMatch(state))),sourceUrl,comparisonUrl:beforeUrl||sourceUrl,comparisonStart:beforeUrl?0:result?.sourceStart||0};
}

export const TOOLS = ['source', 'frame', 'captions', 'audio', 'color', 'text', 'upscale'];
export const RATIOS = [['original', null, null], ['portrait', 1080, 1920], ['landscape', 1920, 1080], ['square', 1080, 1080]];
export const RATIO_NAMES = { portrait: '9:16', landscape: '16:9', square: '1:1' };
// What a colour word shows (−100…+100 around "as it is") and what the saved setting holds.
export const COLORS = { brightness: { min: -50, max: 50, show: v => v * 100, keep: v => v / 100 }, contrast: { min: -50, max: 100, show: v => (v - 1) * 100, keep: v => 1 + v / 100 }, saturation: { min: -100, max: 100, show: v => (v - 1) * 100, keep: v => 1 + v / 100 } };
export const running = job => ['queued', 'running', 'stopping'].includes(job?.status);
export const ratioOf = canvas => RATIOS.find(([, w, hgt]) => w === canvas.width && hgt === canvas.height)?.[0] || 'custom';

export const previousVideoOptions = d0 => [d0.title?.enabled && d0.title.text?.trim() && 'old_title', d0.letterbox?.enabled && 'old_bars', (d0.colorTransform || d0.color?.gamma !== 1) && 'old_color', d0.output?.fps && 'old_fps', d0.watermark?.enabled && d0.watermark.type !== 'signature' && 'old_mark'].filter(Boolean);
export function retireHiddenVideoEditSettings(draft) {
  if (!draft) return false; const before = videoEditFingerprint(draft);
  if (draft.title) draft.title.enabled = false; if (draft.letterbox) draft.letterbox.enabled = false; draft.colorTransform = null;
  if (draft.color) draft.color.gamma = 1; if (draft.output) draft.output.fps = null;
  if (draft.watermark?.enabled && draft.watermark.type !== 'signature') draft.watermark.enabled = false;
  return videoEditFingerprint(draft) !== before;
}

export function videoEditColourTable(c,transform,channel){
  return Array.from({length:257},(_,index)=>{
        // FFmpeg eq brightness adds luma rather than multiplying RGB. This
        // browser RGB aid approximates that lift; encoded YUV remains final.
        let value=Math.pow(clamp((index/256-.5)*c.contrast+.5+c.brightness,0,1),1/c.gamma)*255;
        if(transform){value=clamp(Math.pow(value/255,1/(transform.gamma?.[channel]||1))*255*transform.gain[channel]+transform.offset[channel],0,255);
          if(transform.curves){const at=value/255*16,lo=Math.min(15,Math.floor(at)),t=at-lo,p=transform.curves[channel];value=p[lo]+(p[lo+1]-p[lo])*t;}}
        return clamp(value/255,0,1).toFixed(5);
      }).join(' ');
}

// Time and gain are relative to the retained source interval, including overlapping fades.
export function videoEditAudioGain(audio,time,start,end){
  if(audio.muted)return 0;
  const fadeIn=audio.fadeIn?clamp((time-start)/audio.fadeIn,0,1):1;
  const fadeOut=audio.fadeOut?clamp((end-time)/audio.fadeOut,0,1):1;
  return 10**((audio.gainDb||0)/20)*fadeIn*fadeOut;
}

/** Where the added sound is heard on the original film, and where in its own file that begins. Its fades belong to the part
 *  that is heard: they shrink together when it is too short for both. Null when none of it falls inside the kept film. */
export function videoEditSoundSpan(sound,length,start,end){
  if(!sound||!(length>0))return null;
  const from=Math.max(sound.at,start),to=Math.min(sound.at+Math.min(sound.end??length,length)-sound.start,end);
  if(!(to-from>.001))return null;
  const fit=Math.min(1,(to-from)/((sound.fadeIn+sound.fadeOut)||1));
  return {from,to,file:sound.start+from-sound.at,fadeIn:sound.fadeIn*fit,fadeOut:sound.fadeOut*fit};
}
export const videoEditSoundGain=(sound,span,time)=>!span||time<span.from||time>=span.to?0:videoEditAudioGain({gainDb:sound.gainDb,fadeIn:span.fadeIn,fadeOut:span.fadeOut},time,span.from,span.to);
/** The added sound's line under the film, from its place to `to`: `count` strokes as loud as they are heard. */
export function videoEditSoundBars(sound,peaks,length,to,count,start,end){
  const span=videoEditSoundSpan(sound,length,start,end),top=Math.max(.02,...peaks);
  return Array.from({length:count},(_,i)=>{
    const time=sound.at+(i+.5)/count*(to-sound.at),inside=!!span&&time>=span.from&&time<span.to;
    const peak=peaks[Math.min(peaks.length-1,Math.floor((sound.start+time-sound.at)/length*peaks.length))]||0;
    return {inside,level:Math.sqrt(peak/top)*(inside?videoEditSoundGain(sound,span,time):.25)};
  });
}

export const videoEditSeconds = value => (Math.round(Number(value) * 10) / 10).toFixed(1);

export function videoEditWaveform(peaks,audio,duration,start,end){
  const top=Math.max(.02,...peaks);
  return peaks.map((peak,i)=>{
    const time=(i+.5)/peaks.length*duration,inside=time>=start&&time<=end;
    const gain=inside?videoEditAudioGain(audio,time,start,end):.25;
    return {inside,level:Math.sqrt(peak/top)*gain};
  });
}
