// A visual comparison of two actual media files. The rendered player owns time
// and sound; the muted original follows its recorded source-range offset.
export function createVideoEditComparison({stage,media,sourceUrl,sourceStart=0,labels=key=>key}) {
  const doc=stage.ownerDocument,view=doc.defaultView,events=new view.AbortController(),signal=events.signal;
  const safeSource=videoEditMediaUrl(sourceUrl);if(!safeSource)throw new TypeError('Choose a retained video source for comparison.');
  const offset=Number.isFinite(sourceStart)?Math.max(0,sourceStart):0;let drag=null,resize,destroyed=false;
  const wrapper=doc.createElement('div');wrapper.className='ev-split-comparison';
  const frame=doc.createElement('div');frame.className='ev-comparison-frame';
  const original=doc.createElement('video');original.src=safeSource;original.muted=true;original.playsInline=true;original.preload='metadata';original.className='ev-comparison-original';original.setAttribute('aria-label',labels('original'));
  const handle=doc.createElement('input');handle.type='range';handle.min='0';handle.max='100';handle.step='1';handle.value='50';handle.className='ev-comparison-slider';handle.setAttribute('aria-label',labels('comparisonPosition'));
  const line=doc.createElement('span');line.className='ev-comparison-line';line.setAttribute('aria-hidden','true');
  line.style.bottom='0';
  const grip=doc.createElement('button');grip.type='button';grip.className='ev-comparison-grip';grip.setAttribute('role','slider');grip.setAttribute('aria-label',labels('comparisonPosition'));grip.setAttribute('aria-valuemin','0');grip.setAttribute('aria-valuemax','100');grip.innerHTML=renderIcon('chevron-left',{size:13})+renderIcon('chevron-right',{size:13});
  const caption=doc.createElement('span');caption.className='ev-comparison-labels';caption.textContent=labels('original')+' / '+labels('processed');
  media.classList.add('ev-comparison-result');frame.append(media,original,line,grip);wrapper.append(frame,handle,caption);stage.replaceChildren(wrapper);stage.classList.add('has-comparison');
  const position=()=>{wrapper.style.setProperty('--ev-compare-position',handle.value+'%');frame.style.setProperty('--ev-compare-position',handle.value+'%');grip.setAttribute('aria-valuenow',handle.value);grip.style.left=handle.value+'%';};
  const layout=()=>{const bounds=wrapper.getBoundingClientRect(),width=bounds.width||stage.clientWidth||640,height=bounds.height||stage.clientHeight||360,ratio=media.videoWidth&&media.videoHeight?media.videoWidth/media.videoHeight:width/height,fw=Math.min(width,height*ratio),fh=fw/ratio;Object.assign(frame.style,{left:(width-fw)/2+'px',top:(height-fh)/2+'px',width:fw+'px',height:fh+'px'});};
  const sync=()=>{if(destroyed)return;const limit=Number.isFinite(original.duration)?Math.max(0,original.duration-.001):Infinity,time=Math.min(limit,Math.max(0,(Number(media.currentTime)||0)+offset));if(Math.abs((Number(original.currentTime)||0)-time)>.08)try{original.currentTime=time;}catch{}original.playbackRate=media.playbackRate||1;layout();};
  for(const name of ['timeupdate','seeking','seeked','loadedmetadata','ratechange'])media.addEventListener(name,sync,{signal});
  original.addEventListener('loadedmetadata',sync,{signal});
  media.addEventListener('play',()=>{sync();try{void original.play()?.catch(()=>{});}catch{}},{signal});
  media.addEventListener('pause',()=>{try{original.pause();}catch{}},{signal});
  media.addEventListener('ended',()=>{try{original.pause();}catch{}},{signal});
  handle.addEventListener('input',position,{signal});position();sync();
  const move=event=>{const bounds=frame.getBoundingClientRect();if(bounds.width>0){handle.value=String(Math.max(0,Math.min(100,Math.round((event.clientX-bounds.left)/bounds.width*100))));position();}};
  grip.addEventListener('pointerdown',event=>{if(event.button!==0||drag)return;event.preventDefault();drag={id:event.pointerId,value:handle.value};try{grip.setPointerCapture(event.pointerId);}catch{}},{signal});
  view.addEventListener('pointermove',event=>{if(drag?.id===event.pointerId){event.preventDefault();move(event);}},{signal});
  const finish=cancel=>{if(!drag)return;const own=drag;drag=null;try{grip.releasePointerCapture(own.id);}catch{}if(cancel){handle.value=own.value;position();}};
  view.addEventListener('pointerup',event=>{if(drag?.id===event.pointerId)finish(false);},{signal});view.addEventListener('pointercancel',event=>{if(drag?.id===event.pointerId)finish(true);},{signal});
  grip.addEventListener('lostpointercapture',()=>finish(true),{signal});view.addEventListener('blur',()=>finish(true),{signal});
  grip.addEventListener('keydown',event=>{if(event.key==='Escape'&&drag){event.preventDefault();finish(true);return;}if(!['ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(event.key))return;event.preventDefault();const step=event.shiftKey||event.key.startsWith('Page')?10:1;handle.value=String(event.key==='Home'?0:event.key==='End'?100:Math.max(0,Math.min(100,Number(handle.value)+(['ArrowLeft','PageDown'].includes(event.key)?-step:step))));position();},{signal});
  if(view.ResizeObserver){resize=new view.ResizeObserver(layout);resize.observe(wrapper);}else view.addEventListener('resize',layout,{signal});
  return {update:sync,finish(){finish(false);},destroy(){if(destroyed)return;destroyed=true;finish(true);events.abort();resize?.disconnect();try{original.pause();original.removeAttribute('src');original.load();}catch{}stage.classList.remove('has-comparison');}};
}
import {videoEditMediaUrl} from './edit-video-state.js';
import {renderIcon} from './icons.js';
