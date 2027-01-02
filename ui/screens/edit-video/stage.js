import {html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {keyed} from 'lit/directives/keyed.js';
import {dropCarried,landPicture} from '../../parts/carried-picture.ts';
import {motionReduced} from '../../parts/base.ts';
import {signatureLayer,signatureFrame} from '../../parts/edit/signature.js';
import {videoEditAudioGain,videoEditColourTable,videoEditCutSize,videoEditOutputSize,videoEditPreviewGeometry,videoEditMediaUrl,videoEditShapeWindow,videoEditWindow,moveVideoEditCrop,videoEditCaptionCues,
  COLORS,RATIOS,ratioOf} from '../../../shared/edit-video-state.js';
import {INTRO,introPlace,introRise} from '../../../shared/video-intro.js';
import {IntroLight} from './intro.js';
import {koEn as tr,t} from '../../../shared/i18n.js';
import {CAPTION_LOOKS,CAPTION_TINTS,captionLinger,captionLook,standingCaptions,withCaptionLook} from '../../../shared/caption-looks.js';
import {Film} from './film.js';
import {CaptionWords} from '../../parts/caption-words.js';
import {clock,colourNames,pickShape,putStamp,removeCue,stampState,writeCue} from './rows.js';

const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const px=n=>n+'px',pct=n=>100*n+'%';
const box=(el,{left,top,width,height})=>{if(el)Object.assign(el.style,{left:px(left),top:px(top),width:px(width),height:px(height)})};
const SHAPES=RATIOS.filter(([,width])=>width).map(([key,width,height])=>[key,width/height]);
const CORNERS=['nw','n','ne','e','se','s','sw','w'];
const TOP=22,GAP=10;

/** The picture above, the film below (film.js), and the clock both run by. */
export class Stage {
  probe=document.createElement('canvas');
  fonts=new Map();
  cues=[];
  sizes={width:1,height:1,foot:200,left:138};
  scale=1;
  /** The shape under the hand, on the picture or in the row. */
  over='';
  told=new Set();
  words=new CaptionWords();
  /** A look being tried on the picture: which one, and since when. */
  trying=null;
  constructor(view){this.v=view;this.light=new IntroLight();this.film=new Film(this)}
  get w(){return this.v.w}
  get root(){return this.v.shadowRoot}
  get draft(){return this.drag?.next&&this.drag.owner===this.owner?this.drag.next:this.w.draft}
  get media(){return this.root.querySelector('video.player')}
  get offset(){
    const w=this.w,job=w.job;
    if(this.active||!job)return 0;
    return job.result?.sourceStart??((job.settings?.trim.start??w.draft.trim.start)+(job.mode==='preview'?job.start||0:0));
  }
  get time(){return (this.media?.currentTime||0)+this.offset}
  get active(){return this.w.compare==='edit'}
  get owner(){return this.w.owner}
  ease(from,to,k){return Math.abs(to-from)<.0015?to:from+(to-from)*k}

  // ---------- the clock ----------
  seek(time){
    if(!this.media)return;
    if(this.media!==this.player||this.active&&this.media.dataset.evResult){this.resume=time;return}
    if(!this.active&&(time<this.offset||time>this.offset+this.media.duration)){
      this.w.compare='edit';this.resume=time;this.w.paint();return;
    }
    const duration=this.media.duration;
    if(!Number.isFinite(duration)){this.resume=time;return}
    this.media.currentTime=clamp(time-this.offset,0,Math.max(0,duration-.01));
    this.wake();
  }
  toggle(){
    const m=this.media;
    if(!m)return;
    if(!m.paused){m.pause();return}
    if(this.active){
      const {start,end}=this.w.draft.trim;
      if(this.time<start||this.time>=(end??m.duration)-.06)this.seek(start);
    }
    m.play().catch(e=>{if(this.media===m)this.w.fail(e)});
  }
  stop(){
    clearTimeout(this.hold);clearTimeout(this.hintTimer);this.drag=null;this.original=false;
    cancelAnimationFrame(this.frameId);this.frameId=0;this.v.sound.stop();
    this.observer?.disconnect();
    for(const m of this.root.querySelectorAll('video')){
      m.pause();m.removeAttribute('src');m.load();
    }
    for(const font of this.fonts.values())if(font)document.fonts.delete(font);
    this.fonts.clear();
  }
  /** After every drawing of the screen: a new player, a new size or a new work takes hold here. */
  sync(){
    const player=this.media,foot=this.root.querySelector('.foot');
    if(this.player!==player){
      const old=this.player;this.player=player;this.point=null;
      if(old&&player&&this.owner===this.last&&this.resume==null)this.resume=old.currentTime+this.playerOffset;
      this.playerOffset=this.offset;
      if(old){old.pause();old.removeAttribute('src');old.load()}
    }
    if(this.foot!==foot){
      this.observer?.disconnect();this.foot=foot;this.place=null;
      if(!foot){cancelAnimationFrame(this.frameId);this.frameId=0;return}
      const main=this.root.querySelector('main');
      this.observer=new ResizeObserver(()=>{
        const at=main.getBoundingClientRect();
        this.scale=at.width/Math.max(1,main.clientWidth);
        // Where the side menu lies over the page the film begins beside it; where it has its own room, sooner.
        this.sizes={width:main.clientWidth,height:main.clientHeight,foot:foot.offsetHeight,left:Math.max(82,138-at.left/this.scale)};
        this.w.paint();
      });
      this.observer.observe(main);this.observer.observe(foot);
    }
    if(!foot)return;
    if(this.last!==this.owner){
      this.last=this.owner;this.original=false;this.trying=null;this.drag=null;this.resume=null;this.place=null;this.over='';this.v.sound.drop();
      clearTimeout(this.hold);
      this.film.frames.open(this.w.work.source,this.owner.signal);
    }
    this.v.sound.sync();this.wake();
  }
  /** A video handed over from Create settles on the stage, and its film rolls out below. */
  async arrive(){
    const place=this.root.querySelector('.screen');
    // The stage finds its size over the first frames.
    for(let width=0,n=0;place&&n<40;n++){
      const now=place.getBoundingClientRect().width;
      if(now>9&&now===width)break;
      width=now;await new Promise(requestAnimationFrame);
    }
    if(!place?.isConnected)return dropCarried();
    const time=landPicture(place,620);
    if(time===undefined)return;
    this.film.rolled=performance.now();
    this.seek(clamp(time,0,this.w.work.source.duration-.05));
  }
  wake(){
    if(this.frameId||!this.foot||this.w.closed)return;
    this.was=performance.now();
    this.frameId=requestAnimationFrame(this.frame);
  }
  frame=now=>{
    this.frameId=0;
    const m=this.media,w=this.w;
    if(!m||!w.work?.source||w.closed)return;
    const k=motionReduced()||!this.place?1:1-Math.exp(-Math.min(50,Math.max(8,now-this.was))/95);
    this.was=now;
    this.play(m);this.open(m);
    const moving=this.film.layout(k,this.sizes),framing=this.settle(k);
    this.say();
    this.film.paint();
    if(this.point)this.lens();
    if(moving||framing||this.drag||this.trying&&now-this.trying.since<3200||!m.paused||m.seeking||this.film.busy)this.frameId=requestAnimationFrame(this.frame);
  };
  play(m){
    const {start,end}=this.draft.trim,stop=end??this.w.work.source.duration,{sound}=this.v,{audio}=this.draft;
    if(this.active&&!m.paused&&m.readyState>=2&&(this.time>=stop-.02||this.time<start-.12)){
      // The film begins again, except under a voice being recorded: that ends with the film.
      if(sound.recording)void sound.finish();
      else m.currentTime=start;
    }
    const heard=this.active&&!this.original;
    m.muted=heard&&(audio.muted||sound.recording);
    m.volume=heard?clamp(videoEditAudioGain(audio,this.time,start,stop),0,1):1;
    sound.tick(this.time,start,stop,heard&&!m.paused);
  }
  /** The intro over the picture, in step with the film. At rest it is only seen while it is being chosen, so that the first seconds can be edited. */
  open(m){
    const over=this.root.querySelector('.intro');
    if(!over)return;
    const time=this.time-this.draft.trim.start,on=time<INTRO.seconds&&(!m.paused||this.w.panel==='intro');
    over.hidden=!on;
    if(!on)return;
    over.firstElementChild.style.opacity=1-introRise(time);
    void this.light.paint(over.querySelector('canvas'),Math.max(0,time));
  }
  /** From the beginning, to see the intro. */
  async again(){
    await this.v.updateComplete;
    this.media?.pause();this.seek(this.w.draft.trim.start);this.toggle();
  }
  /** The words of the film as they stand in the picture now. */
  say(){
    const el=this.root.querySelector('.caption');
    if(!el||this.writing)return;
    const {time,standing,trying}=this,look=captionLook(this.captions),at=this.standingAt(time);
    if(look==='plain'){
      const line=standing[at]?.text||(trying?this.sample.text:'');
      this.words.clear(el);
      if(el.textContent!==line)el.textContent=line;
      el.hidden=!line;return;
    }
    const cue=standing[at]||trying&&this.sample;
    el.hidden=!cue;
    if(!cue)return;
    // Tried: it is written once in front of the eyes. At rest every word is there, to be read, changed and moved; the film running, they come as they are sung.
    const long=cue.end-cue.start,quick=Math.min(long,2.6);
    if(trying)this.words.draw(el,look,cue.text,motionReduced()?Infinity:(performance.now()-trying.since)/1000,quick);
    else if(this.media.paused)this.words.draw(el,look,cue.text,Infinity,long);
    else this.words.draw(el,look,cue.text,time-cue.start,long,captionLinger(standing,at));
  }
  /** Which caption stands in the picture at this time, one that lingers after its end too. */
  cueAt(time){return this.standing[this.standingAt(time)]?.at??-1}
  standingAt(time){
    const {standing}=this,said=standing.findLastIndex(cue=>time>=cue.start&&time<cue.end);
    return said>=0||captionLook(this.captions)==='plain'?said:standing.findIndex((cue,i)=>time>=cue.start&&time<cue.end+captionLinger(standing,i));
  }
  /** The captions as the export writes them, where two are said at once. */
  get standing(){
    const {cues}=this,plain=captionLook(this.captions)==='plain';
    if(this.stood?.cues!==cues||this.stood.plain!==plain)this.stood={cues,plain,rows:standingCaptions(cues,plain)};
    return this.stood.rows;
  }
  /** What a look is tried on where no caption stands: the nearest one, or a few words. */
  get sample(){return this.cues.findLast(cue=>cue.start<=this.time)||this.cues[0]||{start:0,end:2.6,text:tr('이렇게 써집니다','This is how it is written')}}
  /** The settings of the captions as they are shown, with the look being tried. */
  get captions(){const {subtitles}=this.draft;return this.trying?{...withCaptionLook(subtitles,this.trying.look,this.output),enabled:true}:subtitles}
  /** The size of the finished picture. */
  get output(){return videoEditOutputSize(this.w.work.source,this.draft)}
  /** Shows a look on the picture while the hand rests on its name ('' when it leaves). */
  tryLook(look){
    this.writing?.blur();
    this.trying=look?{look,since:performance.now()}:null;this.w.paint();
  }

  // ---------- the picture's place ----------
  /** The whole picture is shown while its shape is chosen or it is cut; otherwise only what is kept. */
  get whole(){const {w}=this,{canvas}=w.draft;return this.active&&!this.original&&w.panel==='frame'&&(w.crop||!(canvas.width&&canvas.fit==='contain'))}
  get goal(){
    const {w,sizes}=this,after=!this.active,d=this.draft,side=sizes.width<1100?150:430;
    const bounds={width:Math.max(80,sizes.width-side),height:Math.max(60,(this.film.top||sizes.height/2)-TOP-GAP)};
    return {bounds,...videoEditPreviewGeometry(after?w.job.result||w.work.source:w.work.source,d,bounds,{cropMode:after||this.original||this.whole,maxScale:after?1:Infinity})};
  }
  /** One step of the picture toward its place; true while it still moves. */
  settle(k){
    const {bounds,frame,clip,media}=this.goal,left=(this.sizes.width-bounds.width)/2;
    const goal=[left+frame.left,TOP+frame.top,frame.width,frame.height,clip.left,clip.top,clip.width,clip.height,media.left,media.top,media.width,media.height];
    // While the hand moves the frame, the picture stays under it.
    const step=this.drag?.next&&!this.whole?1:k,before=this.place?.join();
    this.place=this.place?this.place.map((n,i)=>this.ease(n,goal[i],step)):goal;
    const [x,y,w,h,cx,cy,cw,ch,mx,my,mw,mh]=this.place,q=s=>this.root.querySelector(s);
    const screen={left:x,top:y,width:w,height:h};
    box(q('.screen'),screen);box(q('.lens-frame'),screen);
    box(q('.clip'),{left:cx,top:cy,width:cw,height:ch});
    box(this.media,{left:mx-cx,top:my-cy,width:mw,height:mh});
    box(q('.shapes'),{left:mx,top:my,width:mw,height:mh});
    const light=q('.intro canvas');
    if(light)box(light,introPlace(w,h));
    const over=q('.over');
    if(over)over.style.scale=w/this.laid;
    return before!==this.place.join();
  }

  // ---------- the hand ----------
  preview(patch){
    this.drag.next={...(this.drag.next||this.w.draft),...patch};this.w.paint();
  }
  /** Follows one press. What it shows is only a preview; letting go makes it one step of the history. */
  follow(e,move,end){
    const el=e.currentTarget,{scale}=this,tap=this.drag={owner:this.owner,pointer:e.pointerId,time:this.time};
    el.setPointerCapture(e.pointerId);
    const events=new AbortController(),signal=AbortSignal.any([this.owner.signal,events.signal]);
    el.addEventListener('pointermove',event=>{
      if(this.drag!==tap||event.pointerId!==tap.pointer)return;
      const dx=(event.clientX-e.clientX)/scale,dy=(event.clientY-e.clientY)/scale;
      if(Math.hypot(dx,dy)>4)tap.moved=true;
      move({dx,dy,event,tap});this.wake();
    },{signal});
    const finish=event=>{
      if(event.pointerId!==tap.pointer)return;
      events.abort();
      if(this.drag!==tap)return;
      this.drag=null;
      const done=event.type==='pointerup'&&tap.owner===this.owner;
      if(done&&tap.next)this.w.put(Object.fromEntries(Object.keys(tap.next).filter(key=>tap.next[key]!==this.w.draft[key]).map(key=>[key,tap.next[key]])),Symbol());
      end({tap,done});this.w.paint();
    };
    for(const type of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(type,finish,{signal});
  }
  down=e=>{
    const {w}=this;
    if(e.button||this.drag||w.locked||e.target.closest('.stamp')||this.writing&&e.target.closest('.caption'))return;
    this.writing?.blur();this.hint();
    const before=structuredClone(w.draft),{source}=w.work,key=e.target.closest('[data-drag]')?.dataset.drag||'',{panel,color}=w,rule=COLORS[color];
    const shown=e.currentTarget.getBoundingClientRect(),film=this.root.querySelector('.shapes')?.getBoundingClientRect(),shape=this.over,held=this.whole;
    const corner=held&&w.crop&&CORNERS.includes(key)?key:'',framed=held&&(w.crop||before.canvas.width);
    if(this.active&&key!=='caption'&&!held)this.hold=setTimeout(()=>{if(!this.drag?.moved){this.original=true;w.paint()}},280);
    this.follow(e,({dx,dy,tap})=>{
      if(!tap.moved||this.original)return;
      clearTimeout(this.hold);
      const across=dx*this.scale,down=dy*this.scale;
      if(key==='caption'){
        const p=before.subtitles.position||{x:.5,y:1-before.subtitles.margin};
        this.preview({subtitles:{...before.subtitles,position:{x:clamp(p.x+across/shown.width,0,1),y:clamp(p.y+down/shown.height,0,1)}}});
      }else if(framed){
        const crop=moveVideoEditCrop(w.crop?before.crop:videoEditWindow(source,before),corner||'move',across/film.width,down/film.height);
        this.preview({crop,...(w.crop&&before.canvas.fit!=='contain'?{canvas:{...before.canvas,...videoEditCutSize(source,crop)}}:{})});
      }else if(this.active&&panel==='color'){
        const value=clamp(Math.round(rule.show(before.color[color])+dx/3),rule.min,rule.max);
        this.preview({color:{...before.color,[color]:Math.round(rule.keep(value)*1000)/1000}});
      }
      this.told.add(panel);
    },({tap,done})=>{
      clearTimeout(this.hold);
      if(this.original)this.original=false;
      else if(!done||tap.moved)return;
      else if(key==='caption')this.write(this.cueAt(this.time));
      else if(held&&shape&&!w.crop&&!before.canvas.width)pickShape(w,shape);
      else this.toggle();
    });
  };
  /** Which shape the hand is over: the smallest that holds the point. */
  hover=e=>{
    this.lens(e);
    if(this.drag)return;
    const {w}=this,{panel}=w,{canvas}=w.draft;
    const hint=!this.active||this.told.has(panel)?'':panel==='color'?tr('좌우로 끌면 ','Drag sideways: ')+colourNames()[w.color]:
      this.whole&&(w.crop||canvas.width)?tr('끌어서 자리 옮기기','Drag to move the frame'):'';
    this.hint(e.target.closest('.caption')&&this.active?tr('누르면 고치고, 끌면 옮겨요','Press to change it, drag to move it'):hint,e);
    if(!this.whole||w.crop||canvas.width)return this.reach('');
    const at=this.root.querySelector('.shapes').getBoundingClientRect(),x=(e.clientX-at.left)/at.width,y=(e.clientY-at.top)/at.height;
    const found=SHAPES.map(([key,ratio])=>[key,videoEditShapeWindow(w.work.source,ratio)]).filter(([,r])=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height)
      .sort(([,a],[,b])=>a.width*a.height-b.width*b.height)[0];
    this.reach(found?.[0]||'');
  };
  leave=()=>{this.point=null;const lens=this.root.querySelector('.lens');if(lens)lens.hidden=true;this.hint();this.reach('')};
  reach(shape){if(this.over!==shape){this.over=shape;this.w.paint()}}
  /** What a place does, near the hand that rests on it. */
  hint(text='',e){
    const el=this.root.querySelector('.hint');
    if(!el)return;
    if(e){
      const at=el.parentElement.getBoundingClientRect(),{scale,sizes}=this;
      el.style.left=clamp((e.clientX-at.left)/scale,110,sizes.width-110)+'px';el.style.top=(e.clientY-at.top)/scale-34+'px';
    }
    if(text===this.hinted)return;
    this.hinted=text;clearTimeout(this.hintTimer);delete el.dataset.on;
    if(text)this.hintTimer=setTimeout(()=>{el.textContent=text;el.dataset.on=''},260);
  }
  /** Writes a caption where it stands in the picture. */
  write(i){
    const {w}=this,cue=this.cues[i];
    if(!cue||w.locked)return;
    this.v.choose('captions');w.selected=i;this.media?.pause();
    if(this.time<cue.start||this.time>=cue.end)this.seek(cue.start+.001);
    void this.v.updateComplete.then(()=>{
      const el=this.root.querySelector('.caption');
      if(!el||w.closed)return;
      this.writing=el;el.hidden=false;this.words.clear(el);el.textContent=cue.text;el.contentEditable='plaintext-only';el.focus();
      getSelection()?.selectAllChildren(el);
    });
  }
  written={
    input:e=>{const text=e.target.textContent.slice(0,1000);if(text.trim())writeCue(this.w,this.w.selected,{text})},
    keydown:e=>{e.stopPropagation();if(e.key==='Escape'||e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();e.target.blur()}},
    blur:e=>{
      if(!this.writing)return;
      const empty=!e.target.textContent.trim();
      this.writing=null;e.target.contentEditable='false';getSelection()?.removeAllRanges();
      if(empty)removeCue(this.w,this.w.selected);
      this.w.paint();
    },
  };
  /** The result beside what it was made from, under a magnifier. */
  lens(event){
    const before=this.root.querySelector('video.before'),video=this.media;
    if(!before)return;
    const lens=this.root.querySelector('.lens');
    if(event){
      const frame=this.root.querySelector('.screen').getBoundingClientRect();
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

  // ---------- drawing ----------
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
  /** What is laid over the picture, at its final size; the layer grows and shrinks along with the picture. */
  overlays(g){
    const w=this.w,d=this.draft,s=this.captions,look=captionLook(s),mark=d.watermark;
    const style=p=>({fontFamily:this.font(p.font),fontSize:px(p.fontSize*g.scale),opacity:p.opacity,color:p.color,
      '--back':(p.backgroundOpacity||0)*100+'%',
      left:pct(p.x),top:pct(p.y),translate:-100*p.x+'% '+-100*p.y+'%'});
    const anchor=s.position||{x:.5,y:1-s.margin};
    const img=mark.type==='image'&&videoEditMediaUrl('/api/edit-video/sources/'+mark.imageSourceId+'/file');
    const surface=this.root.querySelector('.screen');
    this.laid=g.width;
    return html`<div class="over" style=${styleMap({width:px(g.width),height:px(g.height)})}>
      ${d.letterbox.enabled?html`<div class="bars" style=${styleMap({borderColor:d.letterbox.color,borderBlockWidth:px(g.height*d.letterbox.size)})}></div>`:nothing}
      ${d.title.enabled?html`<div class="words title" style=${styleMap({...style(d.title),'--padding':px(8*g.scale)})}>${d.title.text}</div>`:nothing}
      ${mark.enabled&&mark.type!=='signature'?html`<div class="words" style=${styleMap({...style(mark),width:img?pct(mark.width):null})}>
        ${img?html`<img src=${img} alt="">`:mark.text}</div>`:nothing}
      ${s.enabled?html`<div class="words caption" role="textbox" aria-label=${tr('자막','Caption')} spellcheck="false" data-drag="caption" data-look=${look} @input=${this.written.input} @keydown=${this.written.keydown} @blur=${this.written.blur}
        style=${styleMap({...style({...s,...anchor,font:look==='plain'?s.font:CAPTION_LOOKS[look].font}),translate:'-50% -100%','--tint':CAPTION_TINTS.hand,webkitTextStrokeWidth:look==='plain'?px(s.outline*2*g.scale):'0'})}></div>`:nothing}
      ${surface?signatureLayer(signatureFrame(stampState(w),w.stamps,surface,this.probe,{x:0,y:0,width:g.width,height:g.height},lum=>this.lit?this.lit[Math.round(lum*256)]:lum),state=>putStamp(w,state)):nothing}</div>`;
  }
  /** The shapes the picture can take, drawn on the whole of it. */
  shapes(){
    const {w,over}=this,{source}=w.work,d=this.draft,ratio=ratioOf(d.canvas),mine=videoEditWindow(source,d),cut=mine.width<.999||mine.height<.999;
    const lit=over?videoEditShapeWindow(source,SHAPES.find(([key])=>key===over)[1]):d.canvas.width||cut||w.crop?mine:null;
    const rect=(r,kind)=>html`<i data-shape=${kind} style=${styleMap({left:pct(r.x),top:pct(r.y),width:pct(r.width),height:pct(r.height)})}></i>`;
    return html`<div class="shapes">${lit?rect(lit,'on'):nothing}
      ${w.crop?html`<div class="cut" style=${styleMap({left:pct(mine.x),top:pct(mine.y),width:pct(mine.width),height:pct(mine.height)})}>
        ${CORNERS.map(at=>html`<b data-drag=${at} style=${styleMap({left:at.includes('w')?'0':at.includes('e')?'100%':'50%',top:at.includes('n')?'0':at.includes('s')?'100%':'50%',cursor:at+'-resize'})}></b>`)}</div>`:
      SHAPES.filter(([key])=>key!==(over||ratio)).map(([,shape])=>rect(videoEditShapeWindow(source,shape),over||d.canvas.width?'far':'near'))}</div>`;
  }
  picture(){
    const w=this.w,d=this.draft,source=w.work.source,after=!this.active,result=after?w.output.result:null,plain=this.original||after;
    if(this.srt!==d.subtitles.srt||this.captioned!==d.subtitles.enabled){this.srt=d.subtitles.srt;this.captioned=d.subtitles.enabled;this.cues=d.subtitles.enabled?videoEditCaptionCues(this.srt):[]}
    const before=after&&videoEditMediaUrl(w.job.result.beforeUrl),url=after?result?.url:videoEditMediaUrl(source.url),c=d.color;
    const corrected=!plain&&(d.colorTransform||c.brightness||c.contrast!==1||c.gamma!==1),key=JSON.stringify([c,d.colorTransform]);
    if(corrected&&this.colorKey!==key){
      this.colorKey=key;this.tables=[0,1,2].map(ch=>videoEditColourTable(c,d.colorTransform,ch));
    }
    this.lit=corrected?this.tables[1].split(' ').map(Number):null;
    const filter=plain?'none':'saturate('+c.saturation+')'+(corrected?' url(#edit-colour)':''),poster=videoEditMediaUrl(source.posterUrl);
    return html`${poster?html`<img class="ambient" alt="" aria-hidden="true" src=${poster}>`:nothing}
      <div class="screen" data-ev-stage data-tool=${this.active?w.panel:'after'} ?data-frame=${this.whole&&(w.crop||!!d.canvas.width)} style=${styleMap({backgroundColor:d.canvas.background})}
        @pointerdown=${this.down} @pointermove=${this.hover} @pointerleave=${this.leave}>
        ${corrected?html`<svg width="0" height="0" aria-hidden="true"><filter id="edit-colour" color-interpolation-filters="sRGB">
          <feComponentTransfer>
            <feFuncR type="table" tableValues=${this.tables[0]}></feFuncR>
            <feFuncG type="table" tableValues=${this.tables[1]}></feFuncG>
            <feFuncB type="table" tableValues=${this.tables[2]}></feFuncB>
          </feComponentTransfer>
        </filter></svg>`:nothing}
        <div class="clip">
        ${keyed(after?url:w.playerKey,html`<video class="player" src=${url} preload="auto" playsinline ?loop=${after} ?autoplay=${after} aria-label=${t(after?'editVideo.processed':'editVideo.original')}
          data-ev-work=${w.work.id} data-ev-result=${after&&!result?.stale?w.job.id:nothing} style=${styleMap({filter})}
          @loadedmetadata=${e=>{if(e.target!==this.media)return;const n=this.resume;this.resume=null;
            this.seek(after?clamp(n??this.offset,this.offset,this.offset+Math.max(0,e.target.duration-.001)):n??d.trim.start);w.paint()}}
          @error=${e=>{if(this.media===e.target)w.fail(Error(tr('영상을 재생할 수 없어요. 원본을 확인해 주세요.','Cannot play the video. Check the source.')))}}
          @play=${()=>w.paint()} @pause=${()=>{void this.v.sound.finish();w.paint()}} @loadeddata=${()=>w.paint()} @seeked=${()=>w.paint()} @timeupdate=${()=>this.wake()}></video>`)}
        </div>
        ${plain||this.whole?nothing:this.overlays(this.goal.frame)}
        ${d.intro&&!plain&&!this.whole?html`<div class="intro" hidden aria-hidden="true"><i></i><canvas width="1920" height="1080"></canvas></div>`:nothing}
        ${this.whole?this.shapes():nothing}
      </div>
      ${before?html`<video muted hidden playsinline class="before" src=${before} @loadeddata=${()=>this.lens()} @seeked=${()=>this.lens()}></video>
        <div class="lens-frame"><div class="lens" hidden><canvas width="360" height="360"></canvas><span>${tr('키우기 전','Before')}</span><em>${tr('키운 뒤','Upscaled')}</em></div></div>`:nothing}
      <button type="button" class="play" aria-label=${this.media&&!this.media.paused?tr('멈춤','Pause'):tr('재생','Play')} @click=${()=>this.toggle()}><svg viewBox="0 0 16 16" aria-hidden="true"><path d=${this.media&&!this.media.paused?'M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z':'M4 2.5v11l9-5.5z'}></path></svg></button>
      <canvas class="film" tabindex="0" role="slider" aria-label=${tr('필름','The film')} aria-valuemin="0" aria-valuemax=${source.duration} aria-valuenow=${this.time.toFixed(2)} aria-valuetext=${clock(this.time)}
        @pointerdown=${this.film.down} @pointermove=${this.film.hover} @pointerleave=${()=>this.hint()} @keydown=${this.film.keys}></canvas>
      <div class="hint" aria-hidden="true"></div>`;
  }
}
