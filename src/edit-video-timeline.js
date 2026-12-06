import {videoEditMediaUrl,videoEditCaptionCues} from './edit-video-state.js';
import {waveformLines} from './gallery-audio-waveforms.js';

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const number=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;
const precise=value=>Math.round(value*1000000)/1000000;
const clock=value=>{const seconds=Math.max(0,number(value)),minutes=Math.floor(seconds/60),rest=(seconds-minutes*60).toFixed(2);return minutes+':'+rest.padStart(5,'0');};
const tickClock=(value,interval)=>{const seconds=Math.max(0,value),minutes=Math.floor(seconds/60),digits=interval>=1?0:Math.min(3,Math.max(1,-Math.floor(Math.log10(interval)))),rest=(seconds-minutes*60).toFixed(digits);return minutes+':'+rest.padStart(digits?3+digits:2,'0');};
const defaults={timeline:'Timeline',timelineSource:'Video',timelineCaptions:'Captions',timelineAudio:'Sound',timelineSeek:'Seek original video',trimIn:'Trim start',trimOut:'Trim end',playhead:'Playhead',noCaptions:'No timed captions',setStartHere:'Start here',setEndHere:'End here',sourceAudio:'Original audio',noSourceAudio:'No recorded audio track',waveformPreparing:'Preparing waveform',waveformUnavailable:'Waveform unavailable',audioWaveform:'Measured original audio · gain and fades are previewed'};

/** One original-source timeline. This module never generates media or writes
 * settings itself; trim gestures report one grouped transaction to their owner. */
export function createVideoEditTimeline({host,getState,onSeek=()=>{},onTrim=()=>{},onCaption=()=>{},labels=key=>defaults[key]||key}){
  const doc=host.ownerDocument,view=doc.defaultView,controller=new view.AbortController(),signal=controller.signal;
  const text=key=>{const value=labels(key);return value&&value!==key&&value!=='editVideo.'+key?value:defaults[key]||key;};
  let destroyed=false,drag=null,sourcePin='',tickStamp='',cueStamp='',waveStamp='',resize;
  const cueNodes=new Map(),cueRecords=new Map();
  const root=doc.createElement('section');root.className='ev-timeline';root.setAttribute('aria-label',text('timeline'));
  root.innerHTML='<header class="ev-timeline-header"><strong></strong><output class="ev-timeline-range"></output></header><div class="ev-timeline-body"><div class="ev-timeline-labels" aria-hidden="true"><span></span><span></span><span></span><span></span></div><div class="ev-timeline-area"><div class="ev-timeline-ruler" data-ev-timeline-ruler></div><div class="ev-timeline-source"><div class="ev-timeline-clip"><img class="ev-timeline-poster" alt="" draggable="false" hidden><span class="ev-timeline-clip-copy"><strong></strong><small></small></span></div><span class="ev-timeline-offcut ev-timeline-offcut-before"></span><span class="ev-timeline-offcut ev-timeline-offcut-after"></span><span class="ev-timeline-selection"></span><button type="button" class="ev-timeline-trim ev-timeline-trim-in" data-ev-timeline-trim="in" role="slider"></button><button type="button" class="ev-timeline-trim ev-timeline-trim-out" data-ev-timeline-trim="out" role="slider"></button></div><div class="ev-timeline-captions"><div class="ev-timeline-cue-layer"></div><span class="ev-timeline-empty"></span></div><div class="ev-timeline-audio"><span data-ev-timeline-audio></span></div><div class="ev-timeline-head"><button type="button" class="ev-timeline-head-knob" data-ev-timeline-head role="slider"></button></div></div></div>';
  const area=root.querySelector('.ev-timeline-area'),ruler=root.querySelector('[data-ev-timeline-ruler]'),range=root.querySelector('.ev-timeline-range');
  const playbackHost=doc.createElement('div');playbackHost.className='ev-timeline-playback';playbackHost.dataset.evTimelinePlayback='';range.before(playbackHost);
  const marks=doc.createElement('div');marks.className='ev-timeline-marks';
  for(const [kind,key]of [['in','setStartHere'],['out','setEndHere']]){const button=doc.createElement('button');button.type='button';button.className='button';button.dataset.evTimelineMark=kind;button.textContent=text(key);marks.append(button);}range.after(marks);
  const clip=root.querySelector('.ev-timeline-clip'),poster=root.querySelector('.ev-timeline-poster'),clipName=clip.querySelector('strong'),clipDuration=clip.querySelector('small');
  const before=root.querySelector('.ev-timeline-offcut-before'),after=root.querySelector('.ev-timeline-offcut-after'),selection=root.querySelector('.ev-timeline-selection');
  const input=root.querySelector('[data-ev-timeline-trim=in]'),output=root.querySelector('[data-ev-timeline-trim=out]'),head=root.querySelector('.ev-timeline-head'),knob=root.querySelector('[data-ev-timeline-head]');
  const cueLayer=root.querySelector('.ev-timeline-cue-layer'),empty=root.querySelector('.ev-timeline-empty');
  const audio=root.querySelector('[data-ev-timeline-audio]'),audioTrack=root.querySelector('.ev-timeline-audio'),wave=doc.createElement('canvas');wave.className='ev-timeline-waveform';wave.setAttribute('aria-label',text('audioWaveform'));wave.setAttribute('role','img');wave.hidden=true;audioTrack.prepend(wave);
  root.querySelector('header strong').textContent=text('timeline');const names=root.querySelectorAll('.ev-timeline-labels span');names[1].textContent=text('timelineSource');names[2].textContent=text('timelineCaptions');names[3].textContent=text('timelineAudio');empty.textContent=text('noCaptions');
  input.setAttribute('aria-label',text('trimIn'));output.setAttribute('aria-label',text('trimOut'));knob.setAttribute('aria-label',text('playhead'));
  for(const control of [input,output,knob])control.setAttribute('aria-orientation','horizontal');
  host.append(root);
  function read(){
    const state=getState()||{},source=state.source||{},duration=Math.max(0,number(source.duration)),step=Math.min(duration||1,1/Math.max(1,number(source.fps,24)));
    const start=clamp(number(state.settings?.trim?.start),0,Math.max(0,duration-step)),end=clamp(state.settings?.trim?.end==null?duration:number(state.settings.trim.end,duration),start+step,duration);
    return {state,source,duration,step,start,end,disabled:Boolean(state.disabled)||duration<=0,pin:JSON.stringify([source.id||'',source.revision||'',duration])};
  }
  function slider(control,value,min,max,disabled,label){
    control.disabled=disabled;control.setAttribute('aria-valuemin',String(precise(min)));control.setAttribute('aria-valuemax',String(precise(max)));control.setAttribute('aria-valuenow',String(precise(value)));control.setAttribute('aria-valuetext',label+' '+clock(value));
  }
  function paintTicks(duration){
    const width=area.getBoundingClientRect().width||area.clientWidth||640,stamp=duration+':'+Math.round(width);if(stamp===tickStamp)return;tickStamp=stamp;
    const count=Math.max(1,Math.min(30,Math.floor(width/90))),raw=(duration||1)/count,power=10**Math.floor(Math.log10(raw)),factor=[1,2,5,10].find(value=>raw/power<=value*1.0000001),step=factor*power,fragment=doc.createDocumentFragment(),times=[];
    for(let index=0;index<=Math.floor(duration/step+1e-8);index++)times.push(precise(index*step));
    const last=times.at(-1)||0;if(duration>0&&Math.abs(duration-last)>1e-6&&(duration-last)/duration*width>=82)times.push(duration);
    for(const time of times){const node=doc.createElement('span');node.className='ev-timeline-tick';node.style.left=(duration?time/duration*100:0)+'%';node.textContent=tickClock(time,time===duration&&time!==last?Math.min(step,.01):step);if(duration&&time/duration>.94)node.classList.add('is-end');fragment.append(node);}
    ruler.replaceChildren(fragment);
  }
  function paintCues(data){
    const srt=String(data.state.settings?.subtitles?.srt||'').slice(0,64000),enabled=Boolean(data.state.settings?.subtitles?.enabled),stamp=data.pin+':'+enabled+':'+srt;
    if(stamp!==cueStamp){
      cueStamp=stamp;const records=[];
      for(const [index,block]of srt.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split(/\n[\t ]*\n/).entries()){
        const cue=videoEditCaptionCues(block)[0];if(cue&&cue.start<data.duration&&cue.end>0)records.push({...cue,index});
      }
      const retained=new Set(),lanes=[];cueRecords.clear();
      for(const record of records){
        retained.add(record.index);cueRecords.set(record.index,record);let node=cueNodes.get(record.index);
        if(!node){node=doc.createElement('button');node.type='button';node.className='ev-timeline-cue';node.dataset.evTimelineCue=String(record.index);cueNodes.set(record.index,node);cueLayer.append(node);}
        if(node.textContent!==record.text)node.textContent=record.text;node.title=clock(record.start)+' – '+clock(record.end)+' · '+record.text;
        const start=clamp(record.start,0,data.duration),end=clamp(record.end,0,data.duration);let lane=lanes.findIndex(until=>until<=start);if(lane<0)lane=lanes.length;lanes[lane]=end;
        node.style.left=(start/data.duration*100)+'%';node.style.width=((end-start)/data.duration*100)+'%';node.style.top=(lane*22)+'px';
      }
      for(const [index,node]of cueNodes)if(!retained.has(index)){node.remove();cueNodes.delete(index);}
      cueLayer.style.height=(Math.max(1,lanes.length)*22)+'px';empty.hidden=records.length>0;
    }
    root.querySelector('.ev-timeline-captions').classList.toggle('is-muted',!enabled);
    for(const [index,node]of cueNodes){const cue=cueRecords.get(index);node.disabled=data.disabled;node.classList.toggle('is-current',enabled&&number(data.state.currentTime)>=cue.start&&number(data.state.currentTime)<cue.end);node.classList.toggle('is-selected',Number.isInteger(data.state.selectedCue)&&data.state.selectedCue===index);node.setAttribute('aria-pressed',String(Number.isInteger(data.state.selectedCue)&&data.state.selectedCue===index));}
  }
  function paintWaveform(data){
    const value=data.state.waveform,recorded=data.source.hasAudio===true,valid=recorded&&value?.state==='ready'&&value.sourceId===data.source.id&&value.sourceRevision===data.source.revision&&value.method==='ffmpeg-native-channel-peaks-v1'&&Array.isArray(value.peaks)&&value.peaks.length>=32&&value.peaks.length<=512&&value.peaks.every(peak=>Number.isFinite(peak)&&peak>=0&&peak<=1)&&Number.isFinite(value.duration)&&value.duration>0;
    const status=!recorded?'no-audio':valid?'ready':value?.state==='loading'?'loading':'unavailable';
    audioTrack.dataset.waveformState=status;audio.dataset.recorded=String(recorded);audio.classList.toggle('is-muted',Boolean(data.state.settings?.audio?.muted));wave.hidden=!valid;audio.hidden=valid;
    audio.textContent=text(status==='no-audio'?'noSourceAudio':status==='loading'?'waveformPreparing':'waveformUnavailable');audio.style.left='0';audio.style.width='100%';
    if(!valid){waveStamp='';return;}
    const width=Math.max(1,Math.round(audioTrack.getBoundingClientRect().width||area.getBoundingClientRect().width||640)),height=24,ratio=Math.min(2,view.devicePixelRatio||1),settings=data.state.settings?.audio||{},stamp=JSON.stringify([data.pin,value.revision,value.duration,value.peaks,width,ratio,data.start,data.end,settings]);
    if(stamp===waveStamp)return;waveStamp=stamp;
    const context=wave.getContext('2d');if(!context)return;wave.width=Math.round(width*ratio);wave.height=Math.round(height*ratio);context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,width,height);
    const style=view.getComputedStyle(root),active=style.getPropertyValue('--studio-blue').trim()||style.getPropertyValue('--accent').trim()||'#8bb7fa',inactive=style.getPropertyValue('--muted').trim()||'#777';
    const step=width*value.duration/data.duration/value.peaks.length,fadeIn=Math.max(0,number(settings.fadeIn)),fadeOut=Math.max(0,number(settings.fadeOut)),gain=10**(clamp(number(settings.gainDb),-60,24)/20);
    // The sound is drawn as thin flowing lines whose swing follows the loudness
    // (with gain and fades applied inside the kept range), the kept range bright.
    const amplitudes=[];
    for(const [index,peak]of value.peaks.entries()){
      const time=(index+.5)/value.peaks.length*value.duration;if(time>data.duration)break;
      const selected=time>=data.start&&time<=data.end,envelope=selected?Math.min(1,fadeIn?(time-data.start)/fadeIn:1,fadeOut?(data.end-time)/fadeOut:1):1;
      amplitudes.push(clamp(peak*(selected?gain*Math.max(0,envelope):1),0,1));
    }
    const span=step*amplitudes.length,keepFrom=data.start/data.duration*width,keepTo=data.end/data.duration*width;
    if(amplitudes.length){const lines=waveformLines(amplitudes,span,height,.9,Math.max(5,Math.round(span/12))).reverse();
      context.lineJoin='round';context.lineCap='round';
      for(const [colour,alpha,from,to] of [[inactive,.35,0,width],[active,settings.muted?.35:1,keepFrom,keepTo]]){
        context.save();context.beginPath();context.rect(from,0,Math.max(0,to-from),height);context.clip();context.strokeStyle=colour;
        for(const line of lines){context.globalAlpha=alpha*line.alpha;context.lineWidth=line.scale===1?1.2:.8;context.beginPath();line.points.forEach(([x,y],i)=>i?context.lineTo(x,y):context.moveTo(x,y));context.stroke();}
        context.restore();}}
    context.globalAlpha=1;
  }
  function update(){
    if(destroyed)return;let data=read();
    if(drag&&(drag.pin!==data.pin||data.disabled))finish(true,drag.pin===data.pin);data=read();
    if(sourcePin!==data.pin){sourcePin=data.pin;tickStamp='';cueStamp='';const url=videoEditMediaUrl(data.source.posterUrl||data.source.poster||'');poster.hidden=!url;if(url)poster.src=url;else poster.removeAttribute('src');}
    if(clipName.textContent!==(data.source.name||text('timelineSource')))clipName.textContent=data.source.name||text('timelineSource');
    clipDuration.textContent=clock(data.duration);range.textContent=clock(data.start)+' – '+clock(data.end)+' · '+clock(data.end-data.start);
    const percent=value=>data.duration?value/data.duration*100:0,start=percent(data.start),end=percent(data.end);
    input.style.left=start+'%';output.style.left=end+'%';before.style.width=start+'%';after.style.left=end+'%';selection.style.left=start+'%';selection.style.width=Math.max(0,end-start)+'%';head.style.left=percent(clamp(number(data.state.currentTime),0,data.duration))+'%';
    slider(input,data.start,0,Math.max(0,data.end-data.step),data.disabled,text('trimIn'));slider(output,data.end,Math.min(data.duration,data.start+data.step),data.duration,data.disabled,text('trimOut'));slider(knob,clamp(number(data.state.currentTime),0,data.duration),0,data.duration,data.disabled,text('playhead'));
    for(const control of marks.children)control.disabled=data.disabled;
    root.classList.toggle('is-disabled',data.disabled);paintTicks(data.duration);paintCues(data);paintWaveform(data);
  }
  function seekAt(event){const data=read();if(data.disabled)return;const rect=area.getBoundingClientRect();if(rect.width>0)onSeek(precise(clamp((event.clientX-rect.left)/rect.width,0,1)*data.duration));}
  function finish(cancel=false,notify=true){
    if(!drag)return;const own=drag;drag=null;root.classList.remove('is-dragging');try{own.target.releasePointerCapture(own.pointerId);}catch{}
    notify=notify&&read().pin===own.pin;
    if(notify&&own.kind!=='seek')onTrim(cancel?own.original:own.latest,{phase:cancel?'cancel':'commit',key:own.key});
    else if(notify&&cancel)onSeek(own.originalTime);
  }
  area.addEventListener('pointerdown',event=>{
    const data=read();if(event.button!==0||data.disabled||drag||event.target.closest('[data-ev-timeline-cue]'))return;
    const target=event.target.closest('[data-ev-timeline-trim],[data-ev-timeline-head]'),kind=target?.dataset.evTimelineTrim||'seek';event.preventDefault();
    const rect=area.getBoundingClientRect();if(rect.width<=0)return;
    drag={kind,key:'timeline-trim-'+kind,pin:data.pin,target:target||area,pointerId:event.pointerId,x:event.clientX,width:rect.width,duration:data.duration,step:data.step,start:data.start,end:data.end,originalTime:clamp(number(data.state.currentTime),0,data.duration),original:{...data.state.settings.trim},latest:{start:data.start,end:data.end}};
    const own=drag;if(kind==='seek')seekAt(event);else onTrim({...drag.original},{phase:'begin',key:drag.key});
    if(drag!==own)return;try{drag.target.setPointerCapture(event.pointerId);}catch{}root.classList.add('is-dragging');
  },{signal});
  view.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.pointerId)return;const data=read();if(data.disabled||data.pin!==drag.pin){finish(true,data.pin===drag.pin);update();return;}event.preventDefault();
    if(drag.kind==='seek'){seekAt(event);return;}
    const delta=(event.clientX-drag.x)/drag.width*drag.duration;
    drag.latest=drag.kind==='in'?{start:precise(clamp(drag.start+delta,0,drag.end-drag.step)),end:drag.end}:{start:drag.start,end:precise(clamp(drag.end+delta,drag.start+drag.step,drag.duration))};
    onTrim({...drag.latest},{phase:'move',key:drag.key});update();
  },{signal});
  view.addEventListener('pointerup',event=>{if(drag&&event.pointerId===drag.pointerId){finish();update();}},{signal});
  view.addEventListener('pointercancel',event=>{if(drag&&event.pointerId===drag.pointerId){finish(true);update();}},{signal});
  view.addEventListener('blur',()=>{if(drag){finish(true,drag.pin===read().pin);update();}},{signal});
  root.addEventListener('lostpointercapture',event=>{if(drag&&event.pointerId===drag.pointerId){finish(true,drag.pin===read().pin);update();}},{signal});
  root.addEventListener('click',event=>{
    const node=event.target.closest('[data-ev-timeline-cue]'),record=cueRecords.get(Number(node?.dataset.evTimelineCue));if(node&&!node.disabled&&record)onCaption({...record});
    const mark=event.target.closest('[data-ev-timeline-mark]'),data=read();if(!mark||mark.disabled||data.disabled)return;
    const kind=mark.dataset.evTimelineMark,value=clamp(number(data.state.currentTime),kind==='in'?0:data.start+data.step,kind==='in'?data.end-data.step:data.duration),next={start:data.start,end:data.end,[kind==='in'?'start':'end']:precise(value)},key='timeline-trim-'+kind;
    onTrim({...data.state.settings.trim},{phase:'begin',key});onTrim(next,{phase:'move',key});onTrim(next,{phase:'commit',key});update();
  },{signal});
  root.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&drag){event.preventDefault();finish(true);update();return;}
    const target=event.target.closest('[data-ev-timeline-trim],[data-ev-timeline-head]'),data=read();if(!target||data.disabled||!['ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(event.key))return;event.preventDefault();
    const increment=event.shiftKey||event.key.startsWith('Page')?1:data.step,direction=['ArrowLeft','PageDown'].includes(event.key)?-1:1,kind=target.dataset.evTimelineTrim;
    if(!kind){const time=event.key==='Home'?0:event.key==='End'?data.duration:clamp(number(data.state.currentTime)+direction*increment,0,data.duration);onSeek(precise(time));return;}
    const old=kind==='in'?data.start:data.end,min=kind==='in'?0:data.start+data.step,max=kind==='in'?data.end-data.step:data.duration,value=event.key==='Home'?min:event.key==='End'?max:clamp(old+direction*increment,min,max),next={start:data.start,end:data.end,[kind==='in'?'start':'end']:precise(value)},key='timeline-trim-'+kind;
    onTrim({...data.state.settings.trim},{phase:'begin',key});onTrim(next,{phase:'move',key});onTrim(next,{phase:'commit',key});update();
  },{signal});
  poster.addEventListener('error',()=>{poster.hidden=true;},{signal});
  if(view.ResizeObserver){resize=new view.ResizeObserver(()=>update());resize.observe(area);}else view.addEventListener('resize',()=>update(),{signal});
  update();
  return {update,destroy(){if(destroyed)return;if(drag)finish(true,drag.pin===read().pin);destroyed=true;controller.abort();resize?.disconnect();root.remove();}};
}
