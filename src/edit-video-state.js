const copy=value=>JSON.parse(JSON.stringify(value));

export const videoEditIdentifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
export const videoEditFingerprint=value=>JSON.stringify(value||{});

export function videoEditMediaUrl(value){
  if(typeof value!=='string'||value.length>1200||/[\\\u0000-\u0020]/.test(value))return '';
  return /^\/api\/edit-video\/(?:sources|jobs)\/[A-Za-z0-9_-]{1,200}\/(?:file|poster)$/.test(value)||/^\/api\/gallery\/images\/[A-Za-z0-9_-]{1,200}\/(?:file|thumbnail)$/.test(value)?value:'';
}

export function videoEditRecentItem(work){
  const result=(work.exports||[]).filter(row=>videoEditIdentifier(row.assetId)&&!row.deletedAt).sort((a,b)=>Date.parse(b.createdAt||b.savedAt||0)-Date.parse(a.createdAt||a.savedAt||0))[0];
  return {...work,title:work.name,preview:result?{type:'video',src:'/api/gallery/images/'+encodeURIComponent(result.assetId)+'/file',poster:'/api/gallery/images/'+encodeURIComponent(result.assetId)+'/thumbnail'}:work.source?.url?{type:'video',src:videoEditMediaUrl(work.source.url),poster:videoEditMediaUrl(work.source.posterUrl),provenance:'source'}:null};
}

export function createVideoEditHistory(limit=60){
  let previous=[],next=[],last='',group='';
  return {
    reset(value){previous=[];next=[];last=videoEditFingerprint(value);group='';},
    capture(value,{key='',at=Date.now()}={}){
      const stamp=videoEditFingerprint(value);if(stamp===last)return false;
      if(!(key&&key===group&&at-this.lastAt<600))previous.push(JSON.parse(last||'{}'));
      if(previous.length>limit)previous.shift();next=[];last=stamp;group=key;this.lastAt=at;return true;
    },
    undo(value){if(!previous.length)return null;next.push(copy(value));const result=previous.pop();last=videoEditFingerprint(result);group='';return copy(result);},
    redo(value){if(!next.length)return null;previous.push(copy(value));const result=next.pop();last=videoEditFingerprint(result);group='';return copy(result);},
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
  const parts=String(path).split('.');if(parts.length!==2||!Object.hasOwn(settings,parts[0])||!settings[parts[0]]||!Object.hasOwn(settings[parts[0]],parts[1]))return false;
  settings[parts[0]][parts[1]]=value;return true;
}
