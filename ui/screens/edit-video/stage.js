import {dropCarried,landPicture} from '../../parts/carried-picture.ts';
import {motionReduced} from '../../parts/base.ts';
import {placeLight} from '../../parts/edit/tool-light.js';
import {html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {keyed} from 'lit/directives/keyed.js';
import {videoEditAudioGain,videoEditWaveform,videoEditColourTable,videoEditPreviewGeometry,videoEditMediaUrl,moveVideoEditCrop,COLORS,videoEditCaptionCues} from '../../../shared/edit-video-state.js';
import {signatureLayer,signatureFrame} from '../../parts/edit/signature.js';
import {say,stampState,putStamp} from './panels.js';
import {koEn as tr,t} from '../../../shared/i18n.js';

const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const px=n=>n+'px',pct=n=>100*n+'%';
const rect=({left,top,width,height})=>({left:px(left),top:px(top),width:px(width),height:px(height)});
const clock=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.floor(t%60)).padStart(2,'0');
const handles=['nw','n','ne','e','se','s','sw','w'];

// A second, muted decoder samples the strip once for this revision, then releases the file.
function frames(source,canvases,signal){
  const video=document.createElement('video');
  video.muted=true;video.playsInline=true;
  let i=0;
  const close=()=>{video.removeAttribute('src');video.load();signal.removeEventListener('abort',close)};
  const next=()=>{
    if(i===canvases.length)return close();
    video.currentTime=Math.min(Math.max(0,video.duration-.01),video.duration*(i+.5)/canvases.length);
  };
  signal.addEventListener('abort',close,{once:true});
  video.addEventListener('loadedmetadata',next,{once:true,signal});
  video.addEventListener('seeked',()=>{
    if(i>=canvases.length)return;
    const cell=canvases[i++],w=cell.width,h=cell.height,scale=Math.max(w/video.videoWidth,h/video.videoHeight);
    const width=video.videoWidth*scale,height=video.videoHeight*scale;
    cell.getContext('2d').drawImage(video,(w-width)/2,(h-height)/2,width,height);next();
  },{signal});
  video.src=videoEditMediaUrl(source.url);
}
export class Stage {
  probe=document.createElement('canvas');
  fonts=new Map();
  constructor(view){this.v=view}
  get w(){return this.v.w}
  get draft(){return this.drag?.next&&this.drag.owner===this.owner?this.drag.next:this.w.draft}
  get media(){return this.v.shadowRoot.querySelector('video.player')}
  get offset(){
    const w=this.w,job=w.job;
    if(this.active||!job)return 0;
    return job.result?.sourceStart??((job.settings?.trim.start??w.draft.trim.start)+(job.mode==='preview'?job.start||0:0));
  }
  get time(){return (this.media?.currentTime||0)+this.offset}
  get active(){return this.w.compare==='edit'}
  get owner(){return this.w.owner}
  seek(time){
    if(!this.media)return;
    if(this.media!==this.player||this.active&&this.media.dataset.evResult){this.resume=time;return}
    if(!this.active&&(time<this.offset||time>this.offset+this.media.duration)){
      this.w.compare='edit';this.resume=time;this.w.paint();return;
    }
    const duration=this.media.duration;
    if(!Number.isFinite(duration)){this.resume=time;return}
    this.media.currentTime=clamp(time-this.offset,0,duration);
    this.tick();
  }
  toggle(){
    const m=this.media;
    if(!m)return;
    if(!m.paused){m.pause();return}
    if(this.active){
      const {start,end}=this.w.draft.trim;
      if(this.time<start||this.time>=(end??m.duration)-.03)this.seek(start);
    }
    m.play().catch(e=>{if(this.media===m)this.w.fail(e)});
  }
  stop(){
    clearTimeout(this.hold);this.drag=null;this.original=false;
    cancelAnimationFrame(this.frameId);this.v.sound.stop();
    this.observer?.disconnect();
    for(const m of this.v.shadowRoot.querySelectorAll('video')){
      m.pause();m.removeAttribute('src');m.load();
    }
    for(const font of this.fonts.values())if(font)document.fonts.delete(font);
    this.fonts.clear();
  }
  sync(){
    const player=this.media;
    if(this.player!==player){
      const old=this.player;this.player=player;this.point=null;
      if(old&&player&&this.owner===this.last&&this.resume==null)this.resume=old.currentTime+this.playerOffset;
      this.playerOffset=this.offset;
      if(old){old.pause();old.removeAttribute('src');old.load()}
    }
    const box=this.v.shadowRoot.querySelector('.space');
    if(this.box!==box){
      this.observer?.disconnect();this.box=box;
      if(!box){cancelAnimationFrame(this.frameId);return}
      this.observer=new ResizeObserver(()=>{this.align();this.w.paint()});this.observer.observe(box);
    }
    if(!box)return;
    this.align();
    if(this.last!==this.owner){
      this.last=this.owner;this.original=false;this.drag=null;this.resume=null;this.v.sound.drop();
      clearTimeout(this.hold);
      frames(this.w.work.source,this.v.shadowRoot.querySelectorAll('.cells canvas'),this.owner.signal);
    }
    this.v.sound.sync();this.tick();
  }
  /** A video handed over from Create settles on the stage, and its film rolls out below. */
  async arrive(){
    const root=this.v.shadowRoot,place=root.querySelector('.clip');
    // The stage finds its size over the first frames.
    for(let width=0,n=0;place&&n<40;n++){
      const now=place.getBoundingClientRect().width;
      if(now>9&&now===width)break;
      width=now;await new Promise(requestAnimationFrame);
    }
    if(!place?.isConnected)return dropCarried();
    const time=landPicture(place,620);
    if(time===undefined)return;
    this.seek(clamp(time,0,this.w.work.source.duration-.05));
    if(!motionReduced())root.querySelectorAll('.cells canvas').forEach((cell,i)=>cell.animate([{opacity:0,translate:'0 10px'},{opacity:1,translate:'0 0'}],
      {duration:420,delay:180+i*28,easing:'cubic-bezier(.2,.85,.2,1)',fill:'backwards'}));
  }
  align(){
    placeLight(this.v.shadowRoot);
  }
  tick(){
    const m=this.media,w=this.w;
    if(!m||!w.work?.source||w.closed)return;
    const d=this.draft,{start,end}=d.trim,duration=w.work.source.duration;
    if(this.active&&!m.paused&&m.readyState>=2&&(this.time>=(end??duration)-.02||this.time<start-.12)){
      // The film begins again, except under a voice being recorded: that ends with the film.
      if(this.v.sound.recording)void this.v.sound.finish();
      else m.currentTime=start;
    }
    const pos=this.time,r=this.v.shadowRoot;
    r.querySelector('.track').style.setProperty('--head',pct(clamp(pos/duration,0,1)));
    r.querySelector('time').textContent=clock(pos)+' / '+clock(duration);
    if(this.active&&!this.original){
      m.muted=d.audio.muted||this.v.sound.recording;m.volume=clamp(videoEditAudioGain(d.audio,pos,start,end??duration),0,1);
    }else{m.muted=false;m.volume=1}
    this.v.sound.tick(pos,start,end??duration,this.active&&!this.original&&!m.paused);
    const cap=r.querySelector('.caption');
    if(cap){
      const cues=this.cues.filter(c=>pos>=c.start&&pos<c.end),line=cues.map(c=>c.text).join('\n');
      if(cap.textContent!==line)cap.textContent=line;
      cap.hidden=!line;
    }
    if(this.point)this.lens();
    if(!m.paused){
      cancelAnimationFrame(this.frameId);
      this.frameId=requestAnimationFrame(()=>this.tick());
    }
  }
  trim(key,n,preview){
    const w=this.w,d=w.draft,duration=w.work.source.duration,step=Math.min(duration,Math.max(.1,1/(w.work.source.fps||30)));
    const time=key==='start'?clamp(n,0,(d.trim.end??duration)-step):clamp(n,d.trim.start+step,duration);
    const trim={...d.trim,[key]:key==='end'&&time>=duration-.01?null:Math.round(time*100)/100};
    if(preview)preview('trim',trim);
    else w.set('trim',trim,'trim.'+key);
    if(!preview)this.seek(time);
  }
  pointer(e,track=false){
    if(e.button!==0||this.drag||this.w.locked||e.target.closest('.stamp'))return;
    const w=this.w,key=e.target.dataset.drag||(track?'seek':'picture'),added=key.startsWith('sound');
    if(added&&w.panel!=='audio')this.v.choose('audio');
    // Dragging must not focus a trim control and turn subsequent navigation into edits.
    if(track){
      e.preventDefault();
      this.v.shadowRoot.querySelector('.grip:focus')?.blur();
    }
    const element=e.currentTarget;
    element.setPointerCapture(e.pointerId);
    const box=element.getBoundingClientRect(),start=e.clientX,y=e.clientY;
    const src=w.work.source,d=w.draft,color=w.color,rule=COLORS[color],before=structuredClone(d);
    const scale=this.v.shadowRoot.querySelector('.film').getBoundingClientRect().width/1120;
    const tap=this.drag={owner:this.owner,pointer:e.pointerId,time:this.time};
    // Preview while held. Only a completed gesture enters history and autosave.
    const preview=(field,value)=>{
      tap.field=field;tap.next={...w.draft,[field]:value};w.paint();
    };
    if(key==='picture'&&this.active&&!w.crop)this.hold=setTimeout(()=>{this.original=true;w.paint()},280);
    const move=event=>{
      if(this.drag!==tap||tap.owner!==this.owner||event.pointerId!==tap.pointer)return;
      const dx=event.clientX-start,dy=event.clientY-y;
      if(Math.hypot(dx,dy)>3){tap.moved=true;clearTimeout(this.hold)}
      const at=clamp((event.clientX-box.left)/box.width,0,1)*src.duration;
      if(key==='seek')this.seek(clamp(at,d.trim.start,Math.max(d.trim.start,(d.trim.end??src.duration)-.02)));
      else if(key==='start'||key==='end')this.trim(key,at,preview);
      else if(added){
        if(!tap.moved)return;
        tap.axis??=Math.abs(dx)>=Math.abs(dy)?'x':'y';
        preview('sound',this.v.sound.dragged(before.sound,key,dx/box.width*src.duration,dy,tap.axis));
      }else if(key==='volume')preview('audio',{...before.audio,muted:false,gainDb:clamp(Math.round(((before.audio.muted?0:before.audio.gainDb)-dy/3)*2)/2,-60,24)});
      else if(key==='caption'){
        const p=before.subtitles.position||{x:.5,y:1-d.subtitles.margin};
        preview('subtitles',{...before.subtitles,position:{x:clamp(p.x+dx/box.width,0,1),y:clamp(p.y+dy/box.height,0,1)}});
      }else if(w.crop&&key!=='picture')preview('crop',moveVideoEditCrop(before.crop,key,dx/box.width,dy/box.height));
      else if(tap.moved&&this.active&&w.panel==='color'&&!this.original){
        const amount=clamp(Math.round(rule.show(before.color[color])+dx/(3*scale)),rule.min,rule.max);
        tap.amount=amount;
        preview('color',{...before.color,[color]:Math.round(rule.keep(amount)*1000)/1000});
      }
    };
    const end=event=>{
      if(event.pointerId!==tap.pointer)return;
      events.abort();
      if(this.drag!==tap)return;
      this.drag=null;clearTimeout(this.hold);
      const commit=event.type==='pointerup'&&tap.owner===this.owner;
      if(this.original)this.original=false;
      else if(!commit){if(tap.field==='trim'||key==='seek')this.seek(tap.time)}
      else if(tap.field){
        w.set(tap.field,tap.next[tap.field],Symbol());
        if(tap.field==='trim'){
          const {start,end}=tap.next.trim;
          this.seek(key==='start'?start:Math.max(start,(end??src.duration)-.5));
        }
      }
      else if(!tap.moved&&key==='picture')this.toggle();
      w.paint();
    };
    const events=new AbortController(),signal=AbortSignal.any([this.owner.signal,events.signal]);
    element.addEventListener('pointermove',move,{signal});
    for(const type of ['pointerup','pointercancel','lostpointercapture'])element.addEventListener(type,end,{signal});
    if(key==='seek')move(e);
  }
  lens(event){
    const before=this.v.shadowRoot.querySelector('video.before'),video=this.media;
    if(!before)return;
    const lens=this.v.shadowRoot.querySelector('.lens');
    if(event){
      const frame=event.currentTarget.getBoundingClientRect();
      this.point={x:(event.clientX-frame.left)/frame.width,y:(event.clientY-frame.top)/frame.height};
    }
    if(!this.point||!video?.videoWidth||!before.videoWidth)return;
    const target=video.currentTime;
    if(Math.abs(target-before.currentTime)>.085){
      if(!before.seeking&&before.seekable.length&&target<=before.seekable.end(before.seekable.length-1))before.currentTime=target;
      else if(!before.seeking)lens.hidden=true;
      return;
    }
    if(before.readyState<2||video.readyState<2)return;
    const {x,y}=this.point,ctx=lens.querySelector('canvas').getContext('2d');
    lens.hidden=false;lens.style.left=pct(x);lens.style.top=pct(y);
    ctx.clearRect(0,0,360,360);
    for(const [i,from] of [before,video].entries()){
      const w=from.videoWidth,h=from.videoHeight,size=.14*Math.max(w,h);
      ctx.save();ctx.beginPath();ctx.rect(i*180,0,180,360);ctx.clip();ctx.imageSmoothingEnabled=false;
      ctx.drawImage(from,x*w-size/2,y*h-size/2,size,size,0,0,360,360);ctx.restore();
    }
  }
  font(id){
    const item=this.w.capabilities.fonts?.find(f=>f.id===id);
    if(!item||!/^\/api\/edit-video\/fonts\/[\w-]+\/file$/.test(item.url))return '';
    if(!this.fonts.has(id)){
      this.fonts.set(id,null);
      const face=new FontFace('Edit_'+id,'url("'+item.url+'")');
      face.load().then(font=>{
        if(this.w.closed)return;
        document.fonts.add(font);this.fonts.set(id,font);this.w.paint();
      }).catch(()=>{});
    }
    return this.fonts.get(id)?.family||'';
  }
  overlays(g){
    const w=this.w,d=this.draft,s=d.subtitles,mark=d.watermark;
    const style=p=>({fontFamily:this.font(p.font),fontSize:px(p.fontSize*g.scale),opacity:p.opacity,color:p.color,
      '--back':(p.backgroundOpacity||0)*100+'%',
      left:pct(p.x),top:pct(p.y),translate:-100*p.x+'% '+-100*p.y+'%'});
    const anchor=s.position||{x:.5,y:1-s.margin};
    const img=mark.type==='image'&&videoEditMediaUrl('/api/edit-video/sources/'+mark.imageSourceId+'/file');
    const surface=this.v.shadowRoot.querySelector('.screen');
    return html`${d.letterbox.enabled?html`<div class="bars" style=${styleMap({borderColor:d.letterbox.color,borderBlockWidth:px(g.height*d.letterbox.size)})}></div>`:nothing}
      ${d.title.enabled?html`<div class="words title" style=${styleMap({...style(d.title),'--padding':px(8*g.scale)})}>${d.title.text}</div>`:nothing}
      ${mark.enabled&&mark.type!=='signature'?html`<div class="words" style=${styleMap({...style(mark),width:img?pct(mark.width):null})}>
        ${img?html`<img src=${img} alt="">`:mark.text}</div>`:nothing}
      ${s.enabled?html`<div class="words caption" data-drag="caption" style=${styleMap({...style({...s,...anchor}),translate:'-50% -100%',
        webkitTextStrokeWidth:px(s.outline*g.scale)})}></div>`:nothing}
      ${surface?signatureLayer(signatureFrame(stampState(w),w.stamps,surface,this.probe,{x:0,y:0,width:g.width,height:g.height}),s=>putStamp(w,s)):nothing}`;
  }
  picture(){
    const w=this.w,d=this.draft,source=w.work.source,sourceUrl=videoEditMediaUrl(source.url);
    const after=!this.active,result=after?w.output.result:null,original=this.original||w.crop||after;
    const bounds={width:this.box?.clientWidth||1,height:this.box?.clientHeight||1};
    const animate=this.lastWidth===bounds.width&&this.lastHeight===bounds.height&&this.owner===this.last&&!w.crop&&!this.drag&&!this.original&&!after;
    this.lastWidth=bounds.width;this.lastHeight=bounds.height;
    const geom=videoEditPreviewGeometry(after?w.job.result:source,d,bounds,{cropMode:original,maxScale:after?1:Infinity});
    const g=geom.frame,clip=geom.clip,media=geom.media;
    const before=after&&videoEditMediaUrl(w.job.result.beforeUrl);
    const url=after?result?.url:sourceUrl,c=d.color;
    const corrected=!original&&(d.colorTransform||c.brightness||c.contrast!==1||c.gamma!==1);
    const key=JSON.stringify([c,d.colorTransform]);
    if(corrected&&this.colorKey!==key){
      this.colorKey=key;this.tables=[0,1,2].map(ch=>videoEditColourTable(c,d.colorTransform,ch));
    }
    const filter=original?'none':'saturate('+c.saturation+')'+(corrected?' url(#edit-colour)':'');
    if(this.srt!==d.subtitles.srt){this.srt=d.subtitles.srt;this.cues=videoEditCaptionCues(this.srt)}
    const poster=videoEditMediaUrl(source.posterUrl);
    return html`${poster?html`<img class="glow" alt="" src=${poster}>`:nothing}
      <div class="space" ?data-animate=${animate} style=${styleMap({'--gap':px(g.left),'--edge':px(g.top)})}>
      <div class="screen" data-ev-stage style=${styleMap({...rect(g),backgroundColor:d.canvas.background})}
        @pointerdown=${e=>this.pointer(e)} @pointermove=${e=>this.lens(e)}
        @pointerleave=${e=>{const lens=this.v.shadowRoot.querySelector('.lens');this.point=null;if(lens)lens.hidden=true}}>
        ${corrected?html`<svg width="0" height="0" aria-hidden="true"><filter id="edit-colour" color-interpolation-filters="sRGB">
          <feComponentTransfer>
            <feFuncR type="table" tableValues=${this.tables[0]}></feFuncR>
            <feFuncG type="table" tableValues=${this.tables[1]}></feFuncG>
            <feFuncB type="table" tableValues=${this.tables[2]}></feFuncB>
          </feComponentTransfer>
        </filter></svg>`:nothing}
        <div class="clip" style=${styleMap(rect(clip))}>
        ${keyed(after?url:w.playerKey,html`<video class="player" src=${url} preload="auto" playsinline ?loop=${after} ?autoplay=${after} aria-label=${t(after?'editVideo.processed':'editVideo.original')}
          data-ev-work=${w.work.id} data-ev-result=${after&&!result?.stale?w.job.id:nothing}
          style=${styleMap({...rect({...media,left:media.left-clip.left,top:media.top-clip.top}),filter})}
          @loadedmetadata=${e=>{if(e.target!==this.media)return;const n=this.resume;this.resume=null;
            this.seek(after?clamp(n??this.offset,this.offset,this.offset+Math.max(0,e.target.duration-.001)):n??d.trim.start);w.paint()}}
          @error=${e=>{if(this.media===e.target)w.fail(Error(tSource()))}}
          @play=${()=>w.paint()} @pause=${()=>{void this.v.sound.finish();w.paint()}} @seeked=${()=>this.tick()} @timeupdate=${()=>this.tick()}></video>`)}
        </div>
        ${!original?this.overlays(g):nothing}
        ${!after&&w.crop?html`<div class="crop" data-drag="move" style=${styleMap(rect(geom.crop))}>
          ${handles.map(h=>html`<i data-drag=${h} style=${styleMap({left:h.includes('w')?'7px':h.includes('e')?'calc(100% - 7px)':'50%',
            top:h.includes('n')?'7px':h.includes('s')?'calc(100% - 7px)':'50%',cursor:h+'-resize'})}></i>`)}</div>`:nothing}
        ${this.drag?.amount!=null?html`<strong class="amount">${this.drag.amount>0?'+':''}${this.drag.amount}<small>${say(w.color)}</small></strong>`:nothing}
      </div>
      ${before?html`<video muted hidden playsinline class="before" src=${before} @loadeddata=${()=>this.lens()} @seeked=${()=>this.lens()}></video>
        <div class="lens-frame" style=${styleMap(rect(g))}><div class="lens" hidden><canvas width="360" height="360"></canvas><span>${say('loupeNow')}</span><em>${say('loupeUp')}</em></div></div>`:nothing}
      ${this.v.sides()}
    </div>`;
  }
  film(){
    const w=this.w,d=this.draft,s=w.work.source,duration=s.duration,end=d.trim.end??duration;
    const grip=(key,time)=>html`<button class="grip" data-drag=${key} aria-label=${say(key==='start'?'startHere':'endHere')}
      style=${styleMap({left:pct(time/duration)})}
      @keydown=${e=>{if(['ArrowRight','ArrowLeft'].includes(e.key)){
        e.preventDefault();this.trim(key,time+(e.shiftKey?1:1/(s.fps||10))*(e.key==='ArrowRight'?1:-1));
      }}}></button>`;
    return html`<section class="film">
      <div class="transport"><button @click=${()=>this.toggle()}>${say(this.media&&!this.media.paused?'pause':'play')}</button>
      <time></time>
      </div>
      <div class="track" @pointerdown=${e=>this.pointer(e,true)}>
        <div class="cells">${Array.from({length:16},()=>html`<canvas width="176" height="152"></canvas>`)}
        <div class="kept" style=${styleMap({left:pct(d.trim.start/duration),width:pct((end-d.trim.start)/duration)})}></div></div>
        ${this.active?html`${grip('start',d.trim.start)}${grip('end',end)}`:nothing}
        ${d.subtitles.enabled?this.cues.map((cue,i)=>html`<button class="cue" aria-pressed=${w.selected===i} title=${cue.text} aria-label=${cue.text}
          @pointerdown=${e=>e.stopPropagation()} @click=${()=>this.v.selectCue(i)}
          style=${styleMap({left:pct(cue.start/duration),width:pct(Math.max(0,Math.min(duration,cue.end)-cue.start)/duration)})}>${cue.text}</button>`):nothing}
        ${s.hasAudio?html`<div class="wave" data-drag=${this.active&&w.panel==='audio'?'volume':'seek'}>
          ${videoEditWaveform(w.peaks,d.audio,duration,d.trim.start,end).map(({inside,level})=>
            html`<i ?data-outside=${!inside} style=${styleMap({height:pct(Math.min(1,level))})}></i>`)}</div>`:nothing}
        ${this.active?this.v.sound.line():nothing}
      </div>
    </section>`;
  }
}
const tSource=()=>tr('영상을 재생할 수 없어요. 원본을 확인해 주세요.','Cannot play video. Check the source.');
