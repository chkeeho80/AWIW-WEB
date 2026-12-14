import {logicalRect,pageZoom} from './ui-geometry.js';
import {videoEditMediaUrl,videoEditPreviewGeometry,moveVideoEditCrop,videoEditCaptionCues} from './edit-video-state.js';

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const copy=value=>JSON.parse(JSON.stringify(value));
const clock=value=>Math.floor(Math.max(0,value)/60)+':'+String(Math.floor(Math.max(0,value))%60).padStart(2,'0');
const px=value=>Math.round(value*1000)/1000+'px';

/** Browser editing aid. It never changes or replaces an encoded render result.
 * Source crop and output overlay coordinates are deliberately separate. */
export function createVideoEditPreview({stage,media,getState,onEdit,onSelect=()=>{},playbackHost,compactPlayback=false,labels}){
  const doc=stage.ownerDocument,view=doc.defaultView,controller=new view.AbortController(),signal=controller.signal;
  let geometry=null,drag=null,destroyed=false,resize=null,loadedCues='',cues=[],lastCaption=null,colorStamp='',fontPending=new Set(),selectedKind='';
  const sourcePin=state=>JSON.stringify([state.source?.id||'',state.source?.revision||'',state.source?.width,state.source?.height]);
  const familyById=new Map(),captionExtras=new Map(),filterId='ev-live-'+Math.random().toString(36).slice(2);
  stage.classList.add('is-live');stage.replaceChildren();
  const frame=doc.createElement('div');frame.className='ev-live-frame';frame.dataset.evLiveFrame='';
  frame.innerHTML='<div class="ev-live-viewport" data-ev-live-viewport></div><div class="ev-live-bars ev-live-bar-top"></div><div class="ev-live-bars ev-live-bar-bottom"></div>'+
    '<div class="ev-live-text ev-live-title" data-ev-drag="title" tabindex="0"></div><div class="ev-live-text ev-live-watermark" data-ev-drag="watermark" tabindex="0"></div>'+
    '<div class="ev-live-text ev-live-caption" data-ev-drag="caption" tabindex="0"></div><div class="ev-crop-box" data-ev-drag="crop:move">'+['nw','n','ne','e','se','s','sw','w'].map(handle=>'<button type="button" class="ev-crop-handle ev-crop-'+handle+'" data-ev-drag="crop:'+handle+'"></button>').join('')+'</div>';
  const viewport=frame.querySelector('[data-ev-live-viewport]');viewport.append(media);media.controls=false;
  const title=frame.querySelector('[data-ev-drag=title]'),mark=frame.querySelector('[data-ev-drag=watermark]'),caption=frame.querySelector('[data-ev-drag=caption]'),crop=frame.querySelector('.ev-crop-box');
  const selected=doc.createElement('div');selected.className='ev-live-selection';selected.hidden=true;selected.dataset.evOverlaySelection='';
  for(const corner of ['nw','ne','se','sw']){const handle=doc.createElement('button');handle.type='button';handle.className='ev-overlay-handle ev-overlay-'+corner;handle.dataset.evOverlayCorner=corner;handle.setAttribute('aria-label',labels('resizeCrop'));selected.append(handle);}frame.append(selected);
  title.setAttribute('aria-label',labels('dragTitle'));mark.setAttribute('aria-label',labels('dragWatermark'));caption.setAttribute('aria-label',labels('dragCaption'));
  for(const handle of crop.querySelectorAll('button'))handle.setAttribute('aria-label',labels('resizeCrop')+' '+handle.dataset.evDrag.split(':')[1]);
  const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('class','ev-live-filter');svg.setAttribute('aria-hidden','true');
  svg.innerHTML='<defs><filter id="'+filterId+'" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table"/><feFuncG type="table"/><feFuncB type="table"/></feComponentTransfer></filter></defs>';
  const functions=[...svg.querySelectorAll('feFuncR,feFuncG,feFuncB')];
  stage.append(frame,svg);
  const playback=doc.createElement('div');playback.className='ev-live-playback';playback.dataset.evLivePlayback='';
  const play=doc.createElement('button');play.type='button';play.className='button';play.textContent=labels('play');play.dataset.evPlay='';
  const seek=doc.createElement('input');seek.type='range';seek.min='0';seek.step='.01';seek.dataset.evSeek='';seek.setAttribute('aria-label',labels('playhead'));
  if(compactPlayback){seek.hidden=true;seek.disabled=true;seek.tabIndex=-1;}
  const time=doc.createElement('span');time.className='ev-live-time';playback.append(play,seek,time);if(playbackHost)playbackHost.append(playback);else stage.after(playback);
  play.addEventListener('click',()=>{if(media.paused)void media.play()?.catch(()=>{});else media.pause();},{signal});
  seek.addEventListener('input',()=>{media.currentTime=Number(seek.value);updateTime();},{signal});
  for(const event of ['timeupdate','seeked','play','pause','loadedmetadata'])media.addEventListener(event,()=>{update();updateTime();},{signal});

  function ensureFont(fontId,fonts){
    const item=fonts.find(font=>font.id===fontId)||fonts[0],id=item?.id||'default';
    if(familyById.has(id))return familyById.get(id);
    const fallback={default:'"Noto Sans CJK KR","Malgun Gothic",sans-serif',malgun:'"Malgun Gothic",sans-serif',sans:'"DejaVu Sans",sans-serif',system:'Arial,sans-serif'}[id]||'sans-serif';
    if(item?.url&&/^\/api\/edit-video\/fonts\/[A-Za-z0-9_-]{1,100}\/file$/.test(item.url)&&view.FontFace&&!fontPending.has(id)){
      fontPending.add(id);const name='AWIWEdit_'+id;
      const face=new view.FontFace(name,'url("'+item.url+'")');
      void face.load().then(loaded=>{if(destroyed)return;doc.fonts.add(loaded);familyById.set(id,'"'+name+'"');update();}).catch(()=>{});
    }
    return fallback;
  }
  function updateTime(){
    const state=getState(),duration=Number(state.source.duration)||0,position=Number(media.currentTime)||0;
    seek.max=String(duration);if(doc.activeElement!==seek)seek.value=String(position);
    play.textContent=labels(media.paused?'play':'pause');time.textContent=clock(position)+' / '+clock(duration);
  }
  function place(element,options,{captionMode=false}={}){
    const {settings,fonts=[]}=getState(),g=geometry.frame;
    element.style.fontFamily=ensureFont(options.font,fonts);element.style.fontSize=px(options.fontSize*g.scale);element.style.color=options.color;
    element.style.opacity=String(options.opacity??1);element.style.setProperty('--ev-text-pad',px(8*g.scale));
    element.style.backgroundColor=options.backgroundOpacity?'rgba(0,0,0,'+options.backgroundOpacity+')':'transparent';
    const outline=captionMode?options.outline*g.scale:0;element.style.webkitTextStroke=outline?px(outline)+' #000':'0px';
    // drawtext anchors the text before drawing its decorative 8px box. Keep
    // that padding outside the normalized available-position calculation.
    const decoration=element===title?16*g.scale:0;
    const width=Math.max(0,element.offsetWidth-decoration)||Math.min(g.width,(element.textContent?.length||1)*options.fontSize*g.scale*.6),height=Math.max(0,element.offsetHeight-decoration)||options.fontSize*g.scale*1.2;
    if(captionMode){const anchor=settings.subtitles.position||{x:.5,y:1-settings.subtitles.margin};element.style.left=px(g.width*anchor.x-width/2);element.style.top=px(g.height*anchor.y-height);}
    else{element.style.left=px(Math.max(0,g.width-width)*options.x);element.style.top=px(Math.max(0,g.height-height)*options.y);}
  }
  function colorPreview(settings){
    const c=settings.color,transform=settings.colorTransform;
    const stamp=JSON.stringify([c,transform]);if(stamp===colorStamp)return;colorStamp=stamp;
    for(let channel=0;channel<3;channel++){
      const points=Array.from({length:257},(_,index)=>{
        // FFmpeg eq brightness adds luma rather than multiplying RGB. This
        // browser RGB aid approximates that lift; encoded YUV remains final.
        let value=Math.pow(clamp((index/256-.5)*c.contrast+.5+c.brightness,0,1),1/c.gamma)*255;
        if(transform){value=clamp(Math.pow(value/255,1/(transform.gamma?.[channel]||1))*255*transform.gain[channel]+transform.offset[channel],0,255);
          if(transform.curves){const at=value/255*16,lo=Math.min(15,Math.floor(at)),t=at-lo,p=transform.curves[channel];value=p[lo]+(p[lo+1]-p[lo])*t;}}
        return clamp(value/255,0,1).toFixed(5);
      });functions[channel].setAttribute('tableValues',points.join(' '));
    }
    media.style.filter='saturate('+c.saturation+') url(#'+filterId+')';
  }
  function update(){
    if(destroyed)return;const state=getState(),settings=state.settings,cropMode=state.tool==='crop';
    if(drag&&(state.disabled||sourcePin(state)!==drag.pin))finish(true,sourcePin(state)===drag.pin);
    const bounds=stage.getBoundingClientRect(),width=stage.clientWidth||bounds.width||640,height=stage.clientHeight||bounds.height||360;
    geometry=videoEditPreviewGeometry(state.source,settings,{width,height},{cropMode});const g=geometry.frame;
    Object.assign(frame.style,{left:px(g.left),top:px(g.top),width:px(g.width),height:px(g.height),background:settings.canvas.background});
    Object.assign(viewport.style,{left:px(geometry.clip.left),top:px(geometry.clip.top),width:px(geometry.clip.width),height:px(geometry.clip.height)});
    Object.assign(media.style,{left:px(geometry.media.left-geometry.clip.left),top:px(geometry.media.top-geometry.clip.top),width:px(geometry.media.width),height:px(geometry.media.height)});
    frame.dataset.tool=state.tool;frame.dataset.disabled=String(Boolean(state.disabled));crop.hidden=!cropMode;
    if(cropMode)Object.assign(crop.style,{left:px(geometry.crop.left),top:px(geometry.crop.top),width:px(geometry.crop.width),height:px(geometry.crop.height)});
    for(const bar of frame.querySelectorAll('.ev-live-bars')){bar.hidden=cropMode||!settings.letterbox.enabled;bar.style.height=px(g.height*settings.letterbox.size);bar.style.background=settings.letterbox.color;}
    colorPreview(settings);
    title.hidden=cropMode||!settings.title.enabled||!settings.title.text.trim();title.textContent=settings.title.text;place(title,settings.title);
    mark.hidden=cropMode||!settings.watermark.enabled||settings.watermark.type==='signature'; // 서명 is drawn by the signature panel
    if(settings.watermark.type==='image'){
      const source=state.logo?.id===settings.watermark.imageSourceId?state.logo:null,url=videoEditMediaUrl(source?.url)||(settings.watermark.imageSourceId?'/api/edit-video/sources/'+encodeURIComponent(settings.watermark.imageSourceId)+'/file':'');
      let image=mark.querySelector('img');if(!image){mark.replaceChildren();image=doc.createElement('img');image.alt=labels('selectedLogo');image.draggable=false;image.addEventListener('load',()=>update(),{signal});mark.append(image);}
      if(image.getAttribute('src')!==url)image.src=url;mark.hidden=mark.hidden||!url;
      const iw=source?.width||image.naturalWidth||1,ih=source?.height||image.naturalHeight||1,scale=Math.min(g.outputWidth*settings.watermark.width/iw,g.outputHeight/ih)*g.scale;
      image.style.width=px(iw*scale);image.style.height=px(ih*scale);mark.classList.add('is-image');mark.style.zIndex='3';
    }else{mark.classList.remove('is-image');mark.style.zIndex='';mark.textContent=settings.watermark.text;mark.hidden=mark.hidden||!settings.watermark.text.trim();}
    place(mark,settings.watermark);
    if(loadedCues!==settings.subtitles.srt){loadedCues=settings.subtitles.srt;cues=videoEditCaptionCues(loadedCues);}
    const activeCues=cues.map((cue,index)=>({...cue,index})).filter(cue=>media.currentTime>=cue.start&&media.currentTime<cue.end),separate=Boolean(settings.subtitles.position);
    const active=separate?activeCues[0]?.text||'':activeCues.map(cue=>cue.text).join('\n');
    if(lastCaption!==active){lastCaption=active;caption.textContent=active||labels('captionPosition');}
    caption.dataset.evCueIndex=String(activeCues[0]?.index??-1);
    caption.hidden=cropMode||!settings.subtitles.enabled||!active;place(caption,settings.subtitles,{captionMode:true});
    const remaining=new Set(captionExtras.keys());
    if(separate)for(let index=1;index<activeCues.length;index++){
      let element=captionExtras.get(index);if(!element){element=doc.createElement('div');element.className='ev-live-text ev-live-caption';element.dataset.evDrag='caption';element.setAttribute('aria-label',labels('dragCaption'));frame.insertBefore(element,crop);captionExtras.set(index,element);}
      remaining.delete(index);element.dataset.evCueIndex=String(activeCues[index].index);element.textContent=activeCues[index].text;element.hidden=cropMode||!settings.subtitles.enabled;place(element,settings.subtitles,{captionMode:true});
    }
    for(const index of remaining){captionExtras.get(index).remove();captionExtras.delete(index);}
    updateSelection(state,cropMode);
    updateTime();
  }
  function updateSelection(state,cropMode){
    const kind=state.panel==='text'?state.subtool:state.panel==='captions'?'caption':state.panel?null:selectedKind;
    let element=kind==='title'?title:kind==='watermark'?mark:kind==='caption'?caption:null;
    if(kind==='caption'&&Number.isInteger(state.selectedCue)&&state.selectedCue>=0)element=[caption,...captionExtras.values()].find(node=>Number(node.dataset.evCueIndex)===state.selectedCue);
    selected.hidden=Boolean(cropMode||state.disabled||!element||element.hidden);if(selected.hidden)return;
    // Measured in the page's own pixels: large screens zoom the whole page (ui-geometry.js).
    const outer=logicalRect(frame),bounds=logicalRect(element),scale=geometry.frame.scale;
    const width=bounds.width||element.offsetWidth||Math.max(10,(element.textContent||'').length*(state.settings[kind==='caption'?'subtitles':kind]?.fontSize||20)*scale*.6),height=bounds.height||element.offsetHeight||(state.settings[kind==='caption'?'subtitles':kind]?.fontSize||20)*scale*1.2;
    Object.assign(selected.style,{left:px(bounds.width?bounds.left-outer.left:parseFloat(element.style.left)||0),top:px(bounds.height?bounds.top-outer.top:parseFloat(element.style.top)||0),width:px(width),height:px(height)});
    selected.dataset.kind=kind;
    for(const handle of selected.children){handle.dataset.evDrag=kind+':resize-'+handle.dataset.evOverlayCorner;handle.dataset.evCueIndex=element.dataset.evCueIndex||'-1';handle.setAttribute('aria-label',(kind==='title'?labels('dragTitle'):kind==='watermark'?labels('dragWatermark'):labels('dragCaption'))+' · '+labels('resizeCrop'));}
  }
  function fieldsForDrag(kind,original,dx,dy,rect,elementSize){
    if(kind.startsWith('crop:'))return {crop:moveVideoEditCrop(original.crop,kind.split(':')[1],dx/rect.width,dy/rect.height)};
    if(kind.includes(':resize-')){
      const [base,action]=kind.split(':'),corner=action.slice(7),group=base==='caption'?'subtitles':base,value=original[group];
      const wanted=Math.max(.05,1+((corner.includes('w')?-dx:dx)/Math.max(1,elementSize.width)+(corner.includes('n')?-dy:dy)/Math.max(1,elementSize.height))/2);
      const size=base==='watermark'&&value.type==='image'?clamp(value.width*wanted,.02,1):clamp(Math.round(value.fontSize*wanted),8,256),factor=base==='watermark'&&value.type==='image'?size/value.width:size/value.fontSize;
      const width=elementSize.width*factor,height=elementSize.height*factor,left=elementSize.left+(corner.includes('w')?elementSize.width-width:0),top=elementSize.top+(corner.includes('n')?elementSize.height-height:0);
      if(base==='caption')return {subtitles:{...value,fontSize:size,position:{x:clamp((left+width/2)/rect.width,0,1),y:clamp((top+height)/rect.height,0,1)}}};
      return {[group]:{...value,[base==='watermark'&&value.type==='image'?'width':'fontSize']:size,x:clamp(left/Math.max(1,rect.width-width),0,1),y:clamp(top/Math.max(1,rect.height-height),0,1)}};
    }
    if(kind==='caption'){const position=original.subtitles.position||{x:.5,y:1-original.subtitles.margin};return {subtitles:{...original.subtitles,position:{x:clamp(position.x+dx/rect.width,0,1),y:clamp(position.y+dy/rect.height,0,1)}}};}
    const prefix=kind==='title'?'title':'watermark',value=original[prefix];
    return {[prefix]:{...value,x:clamp(value.x+dx/Math.max(1,rect.width-elementSize.width),0,1),y:clamp(value.y+dy/Math.max(1,rect.height-elementSize.height),0,1)}};
  }
  function finish(cancel=false,notify=true){
    if(!drag)return;const own=drag;drag=null;frame.classList.remove('is-dragging');
    try{own.target.releasePointerCapture(own.pointerId);}catch{}
    if(notify&&sourcePin(getState())===own.pin)onEdit(cancel?{[own.group]:own.original[own.group]}:own.latest,{phase:cancel?'cancel':'commit',key:'drag-'+own.kind});update();
  }
  frame.addEventListener('pointerdown',event=>{
    const target=event.target.closest('[data-ev-drag]'),state=getState();if(!target||event.button!==0||drag||state.disabled)return;
    event.preventDefault();const kind=target.dataset.evDrag,base=kind.split(':')[0],group=base==='crop'?'crop':base==='caption'?'subtitles':base;
    selectedKind=base;onSelect(base==='crop'?kind:base,target);
    const element=base==='title'?title:base==='watermark'?mark:base==='caption'?[caption,...captionExtras.values()].find(node=>node.dataset.evCueIndex===target.dataset.evCueIndex)||caption:target;
    const rect=logicalRect(frame),elementRect=logicalRect(element),zoom=pageZoom();
    const decoration=base==='title'?16*geometry.frame.scale:0;
    drag={kind,group,pin:sourcePin(state),target,pointerId:event.pointerId,x:event.clientX/zoom,y:event.clientY/zoom,zoom,original:copy(state.settings),rect:{width:rect.width||geometry.frame.width,height:rect.height||geometry.frame.height},elementSize:{left:parseFloat(element.style.left)||0,top:parseFloat(element.style.top)||0,width:Math.max(1,(elementRect.width||element.offsetWidth)-decoration),height:Math.max(1,(elementRect.height||element.offsetHeight)-decoration)},latest:{[group]:copy(state.settings[group])}};
    onEdit(null,{phase:'begin',key:'drag-'+kind});
    try{target.setPointerCapture(event.pointerId);}catch{}frame.classList.add('is-dragging');
  },{signal});
  view.addEventListener('pointermove',event=>{if(!drag||event.pointerId!==drag.pointerId)return;const state=getState();if(state.disabled||sourcePin(state)!==drag.pin){finish(true,sourcePin(state)===drag.pin);return;}event.preventDefault();drag.latest=fieldsForDrag(drag.kind,drag.original,event.clientX/drag.zoom-drag.x,event.clientY/drag.zoom-drag.y,drag.rect,drag.elementSize);onEdit(drag.latest,{phase:'move',key:'drag-'+drag.kind});update();},{signal});
  view.addEventListener('pointerup',event=>{if(drag&&event.pointerId===drag.pointerId){const state=getState(),current=sourcePin(state)===drag.pin;finish(Boolean(state.disabled||!current),current);}},{signal});
  view.addEventListener('pointercancel',event=>{if(drag&&event.pointerId===drag.pointerId)finish(true);},{signal});
  frame.addEventListener('lostpointercapture',event=>{if(drag&&event.pointerId===drag.pointerId)finish(true);},{signal});
  view.addEventListener('blur',()=>finish(true),{signal});
  frame.addEventListener('keydown',event=>{if(event.key==='Escape'&&drag){event.preventDefault();finish(true);}},{signal});
  if(view.ResizeObserver){resize=new view.ResizeObserver(()=>update());resize.observe(stage);}else view.addEventListener('resize',()=>update(),{signal});
  update();
  return {update,finish:()=>finish(),destroy(){if(destroyed)return;destroyed=true;if(drag)finish(true,sourcePin(getState())===drag.pin);controller.abort();resize?.disconnect();stage.classList.remove('is-live');playback.remove();}};
}
