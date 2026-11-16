import {videoUpscaleOutputSize} from './video-upscale-size.js';

const copy=value=>JSON.parse(JSON.stringify(value));
const neutralUpscaleDefaults={enabled:false,environmentId:'',engine:'seedvr2',scale:2,target:'2x',model:'',vae:'',quality:'ULTRA',strength:1};
const neutralUpscale=value=>value&&typeof value==='object'&&!Array.isArray(value)&&value.enabled!==true&&Object.entries(value).every(([key,item])=>Object.hasOwn(neutralUpscaleDefaults,key)&&item===neutralUpscaleDefaults[key]);

export const videoEditIdentifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
export const videoEditFingerprint=value=>JSON.stringify(value||{},(key,item)=>{
  if(key==='upscale'&&neutralUpscale(item))return undefined;
  if(key==='upscale'&&item?.target==='2x'){const {target:_target,...legacy}=item;return legacy;}
  if(key!=='subtitles'||!item||item.position!==null)return item;
  const {position:_position,...legacy}=item;return legacy;
});

// Saved preferences remain authored changes even while their engine is off.
// Render comparisons only include the optional upscale when it affects pixels.
export const videoEditRenderFingerprint=value=>JSON.stringify(value||{},(key,item)=>{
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

export function videoEditRecentItem(work){
  const result=(work.exports||[]).filter(row=>videoEditIdentifier(row.assetId)&&!row.deletedAt).sort((a,b)=>Date.parse(b.createdAt||b.savedAt||0)-Date.parse(a.createdAt||a.savedAt||0))[0];
  return {...work,title:work.name,preview:result?{type:'video',src:'/api/gallery/images/'+encodeURIComponent(result.assetId)+'/file',poster:'/api/gallery/images/'+encodeURIComponent(result.assetId)+'/thumbnail'}:work.source?.url?{type:'video',src:videoEditMediaUrl(work.source.url),poster:videoEditMediaUrl(work.source.posterUrl),provenance:'source'}:null};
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

export function appendVideoEditCaption(srt,{start,end,text}){
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>3600||typeof text!=='string'||!text.trim())return null;
  const source=String(srt||'').replace(/\r\n?/g,'\n').trim(),count=source?source.split(/\n\s*\n/).length:0;
  return (source?source+'\n\n':'')+(count+1)+'\n'+videoEditSrtTimestamp(start)+' --> '+videoEditSrtTimestamp(end)+'\n'+text.trim();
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

export function videoEditFieldValue(element){
  if(element.type==='checkbox')return element.checked;
  if(element.dataset.evNullable!==undefined&&element.value==='')return null;
  if(element.type==='number'||element.type==='range'){
    if(element.value===''||!Number.isFinite(Number(element.value)))return undefined;
    return Number(element.value)/(element.dataset.evPercent!==undefined?100:1);
  }
  return element.value;
}

export function setVideoEditField(settings,path,value){
  const parts=String(path).split('.');
  if(parts.length===3&&parts[0]==='subtitles'&&parts[1]==='position'&&['x','y'].includes(parts[2])&&settings?.subtitles){
    settings.subtitles.position={x:.5,y:1-settings.subtitles.margin,...settings.subtitles.position,[parts[2]]:value};return true;
  }
  if(parts.length!==2||!Object.hasOwn(settings,parts[0])||!settings[parts[0]]||!Object.hasOwn(settings[parts[0]],parts[1]))return false;
  settings[parts[0]][parts[1]]=value;return true;
}

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const even=value=>Math.max(2,Math.floor(value/2)*2);

// Crop coordinates belong to the unscaled source. Overlay positions belong to
// the complete output canvas, including contain padding and letterbox bars.
export function videoEditPreviewGeometry(source,settings,bounds,{cropMode=false}={}){
  const sw=Number(source.width)||16,sh=Number(source.height)||9;
  const width=cropMode?sw:settings.canvas.width||even(sw),height=cropMode?sh:settings.canvas.height||even(sh);
  const scale=Math.min(Math.max(1,bounds.width)/width,Math.max(1,bounds.height)/height);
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
  const time=part=>{const match=/^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{3})$/.exec(part);return match?Number(match[1])*3600+Number(match[2])*60+Number(match[3])+Number(match[4])/1000:NaN;};
  return String(srt||'').replace(/\r\n?/g,'\n').trim().split(/\n[\t ]*\n/).map(block=>{
    const lines=block.split('\n');if(/^\d+$/.test(lines[0]?.trim()))lines.shift();
    const match=/^\s*(\S+)\s*-->\s*(\S+)\s*$/.exec(lines.shift()||'');
    return match?{start:time(match[1]),end:time(match[2]),text:lines.join('\n')}:null;
  }).filter(cue=>cue&&Number.isFinite(cue.start)&&cue.end>cue.start&&cue.text.trim());
}
