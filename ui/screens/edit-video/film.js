import {motionReduced} from '../../parts/base.ts';
import {koEn as tr} from '../../../shared/i18n.js';
import {changeVideoEditCaption,videoEditAudioGain,videoEditLevels,videoEditLoudness,videoEditSoundGain,videoEditSoundSpan,videoEditTimeLens} from '../../../shared/edit-video-state.js';
import {clock} from './rows.js';
import {Frames} from './frames.js';

const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const cents=n=>Math.round(n*1000)/1000;
// How tall the four lanes of the film stand for each tool: captions, pictures, the video's sound, the added sound.
const LANES={source:[27,92,26,0],frame:[0,44,0,0],captions:[42,66,20,0],audio:[0,46,64,64],color:[0,44,0,0],text:[0,44,0,0],intro:[0,44,0,0],upscale:[0,44,0,0]};
const RIGHT=56,HEAD=30,SIDE=12,CAPTION=.2;
const CURSORS={seek:'pointer',cue:'grab',level:'move'};
const HINTS={
  start:['끌어서 앞을 자르기','Drag to cut the beginning'],end:['끌어서 뒤를 자르기','Drag to cut the end'],
  'cue-start':['끌어서 시작 맞추기','Drag to set where it starts'],'cue-end':['끌어서 끝 맞추기','Drag to set where it ends'],cue:['끌어서 옮기기','Drag to move'],
  'sound-start':['끌어서 앞을 자르기','Drag to cut the beginning'],'sound-end':['끌어서 뒤를 자르기','Drag to cut the end'],
  fadeIn:['옆으로 끌면 서서히 커져요','Drag sideways to fade in'],fadeOut:['옆으로 끌면 서서히 작아져요','Drag sideways to fade out'],
  audio:['위아래로 음량','Up and down for the volume'],sound:['위아래로 음량, 옆으로 자리','Up and down for the volume, sideways to move'],
};

/** The film across the page. Pulling an edge opens the time around it, so that it can be set to the very frame. */
export class Film {
  lanes=[0,44,0,0];
  focus=0;depth=0;opened=0;
  /** What is said over the playhead while something is dragged. */
  spoken='';
  levels=new WeakMap();
  constructor(stage){
    this.stage=stage;
    this.frames=new Frames(()=>stage.wake());
  }
  get w(){return this.stage.w}
  get sound(){return this.stage.v.sound}
  get canvas(){return this.stage.root.querySelector('.film')}
  get length(){return this.w.work.source.duration}
  get lens(){return videoEditTimeLens(this.focus,this.depth)}
  x(time){return this.lens.open(clamp(time/this.length,0,1))*this.width}
  at(x){return this.lens.close(clamp(x/this.width,0,1))*this.length}
  /** The part a sound is heard in: the video's own between the cuts, the added one where it lies. */
  span(key){
    const {trim,sound}=this.stage.draft,end=trim.end??this.length;
    if(key==='audio')return {from:trim.start,to:end};
    return videoEditSoundSpan(sound,this.sound.source()?.duration||0,trim.start,end);
  }

  // ---------- its place ----------
  /** One step toward where everything should stand; true while something still moves. */
  layout(k,{width,height,foot,left}){
    const aim=[...(this.stage.active?LANES[this.w.panel]:LANES.frame)],captions=this.stage.cues.length,{ease}=this.stage;
    if(!captions&&this.w.panel==='source')aim[0]=0;
    if(!this.w.work.source.hasAudio)aim[2]=0;
    if(!this.sound.shown)aim[3]=0;
    const before=[...this.lanes,this.depth].join();
    this.lanes=this.lanes.map((n,i)=>ease(n,aim[i],k));
    this.depth=ease(this.depth,this.opened,k*.9);
    this.left=left;this.width=width-left-RIGHT;
    let y=HEAD;
    this.rows=this.lanes.map((tall,i)=>{const row=[y,tall];y+=tall+(i>0&&(this.lanes[i+1]||0)>2?5:0);return row});
    this.ticks=y+5;this.height=y+24;
    this.top=height-foot-this.height-14;
    return before!==[...this.lanes,this.depth].join();
  }

  // ---------- drawing ----------
  paint(){
    const el=this.canvas,{w,stage,width,height}=this;
    if(!el||width<40)return;
    this.look??=((style,colour,size)=>({face:style.fontFamily,paper:colour('--create-paper'),word:colour('--create-word'),mint:colour('--create-mint'),rose:colour('--create-rose'),
      dark:colour('--color-stage'),panel:colour('--create-panel'),small:size('--font-size-create-compact'),time:size('--font-size-create-how'),caption:size('--font-size-create-how')}))
      (getComputedStyle(el),name=>getComputedStyle(el).getPropertyValue(name).trim(),name=>parseFloat(getComputedStyle(el).getPropertyValue(name)));
    const {look}=this,sharp=(devicePixelRatio||1)*stage.scale,W=Math.round((width+2*SIDE)*sharp),H=Math.round(height*sharp);
    if(el.width!==W||el.height!==H){el.width=W;el.height=H}
    Object.assign(el.style,{left:this.left-SIDE+'px',top:this.top+'px',width:width+2*SIDE+'px',height:height+'px'});
    const play=stage.root.querySelector('.play');
    if(play){play.style.left=this.left-62+'px';play.style.top=this.top+this.rows[1][0]+this.rows[1][1]/2+'px';}
    const c=this.c=el.getContext('2d'),{start,end:cut}=stage.draft.trim,end=cut??this.length,panel=stage.active?w.panel:'';
    c.setTransform(sharp,0,0,sharp,SIDE*sharp,0);c.clearRect(-SIDE,0,width+2*SIDE,height);
    this.busy=this.pictures(start,end);
    this.captions(panel);
    if(this.rows[2][1]>2)this.wave('audio',this.rows[2],panel==='audio'?look.word:look.paper);
    if(this.rows[3][1]>2)this.wave('sound',this.rows[3],this.sound.rec?look.rose:look.mint);
    if(panel==='audio'&&!this.sound.rec)this.fades();
    if(stage.active&&!stage.original){
      const [y,tall]=this.rows[1],big=panel==='source';
      for(const time of [start,end])this.grip(this.x(time),y-(big?5:0),tall+(big?10:0),big?look.word:look.paper,big?6:4);
    }
    this.seconds();this.playhead();
  }
  grip(x,y,tall,color,wide){const {c}=this;c.fillStyle=color;c.beginPath();c.roundRect(x-wide/2,y,wide,tall,3);c.fill()}
  /** Returns whether pictures are still coming in. */
  pictures(start,end){
    const {c,look,width,frames}=this,[y,tall]=this.rows[1],{width:sw,height:sh}=this.w.work.source,shape=sw/sh;
    const count=Math.max(4,Math.round(width/(tall*shape))),cell=width/count,now=performance.now(),still=motionReduced();
    let coming=false;
    c.save();c.beginPath();c.roundRect(0,y,width,tall,7);c.clip();c.fillStyle=look.panel;c.fillRect(0,y,width,tall);
    frames.forget();
    // Around an opened edge the nearest frames matter first.
    const cells=Array.from({length:count},(_,i)=>i);
    if(this.opened)cells.sort((a,b)=>Math.abs(a+.5-this.focus*count)-Math.abs(b+.5-this.focus*count));
    for(const i of cells){
      const item=frames.at(this.at((i+.5)*cell),this.at((i+1)*cell)-this.at(i*cell));
      if(!item)continue;
      let seen=still?1:clamp((now-item.born)/260,0,1),low=0;
      if(this.rolled&&!still){const p=clamp((now-this.rolled-180-i*28)/420,0,1);seen=Math.min(seen,p);low=(1-p)*10}
      if(seen<1)coming=true;
      const {frame}=item,scale=Math.max((cell-1)/frame.width,tall/frame.height),fw=frame.width*scale,fh=frame.height*scale;
      c.save();c.globalAlpha=seen;c.beginPath();c.rect(i*cell,y,cell-1,tall);c.clip();
      c.drawImage(frame,i*cell+(cell-1-fw)/2,y+(tall-fh)/2+low,fw,fh);c.restore();
    }
    if(!coming&&frames.kept.size)this.rolled=0;
    if(!this.stage.original){c.globalAlpha=.76;c.fillStyle=look.dark;c.fillRect(0,y,this.x(start),tall);c.fillRect(this.x(end),y,width,tall)}
    c.restore();frames.next();
    return coming;
  }
  captions(panel){
    const {c,look,length}=this,[y,lane]=this.rows[0],tall=lane-7;
    if(tall<2)return;
    this.stage.cues.forEach((cue,i)=>{
      if(cue.start>=length)return;
      const x=this.x(cue.start),wide=Math.max(4,this.x(cue.end)-x),on=panel==='captions'&&this.w.selected===i;
      c.save();c.globalAlpha=Math.min(1,tall/12);
      c.beginPath();c.roundRect(x,y,wide,tall,7);c.save();c.globalAlpha*=on?1:.16;c.fillStyle=on?look.word:look.paper;c.fill();c.restore();c.clip();
      c.fillStyle=on?look.dark:look.paper;c.font=`620 ${Math.min(look.caption,tall*.72)}px ${look.face}`;c.textBaseline='middle';
      c.fillText(cue.text.replaceAll('\n',' '),x+11,y+tall/2+.5);c.restore();
    });
  }
  leveled(peaks){
    if(!this.levels.has(peaks))this.levels.set(peaks,videoEditLevels(peaks));
    return this.levels.get(peaks);
  }
  /** Strokes as loud as they are heard; what is cut away stays as a faint trace. */
  wave(key,[y,tall],color){
    const {c,length,sound,stage}=this,{draft}=stage,rec=key==='sound'&&sound.rec,added=draft.sound,span=this.span(key),step=5;
    let from=0,to=length,read,gain;
    if(rec){
      from=Math.max(0,rec.at??stage.time);to=Math.max(from,Math.min(length,rec.to??from));
      read=time=>rec.peaks[Math.floor((time-from)/Math.max(.01,to-from)*rec.peaks.length)]||0;gain=()=>1;
    }else if(key==='audio'){
      const levels=this.leveled(this.w.peaks);
      read=(a,b)=>videoEditLoudness(levels,a/length,b/length);
      gain=time=>time>=span.from&&time<=span.to?videoEditAudioGain({...draft.audio,muted:false},time,span.from,span.to):.25;
    }else{
      if(!added)return;
      const known=sound.known.get(added.sourceId),levels=this.leveled(known?.peaks||[]),whole=known?.source?.duration||length;
      from=added.at;to=sound.end(added);
      read=(a,b)=>videoEditLoudness(levels,(added.start+a-from)/whole,(added.start+b-from)/whole);
      gain=time=>span&&time>=span.from&&time<span.to?videoEditSoundGain(added,span,time):.25;
    }
    const laid=key==='sound'&&!rec?clamp((performance.now()-(sound.laid||0))/500,0,1):1;
    if(laid<1&&!motionReduced())this.busy=true;
    c.fillStyle=color;
    const left=this.x(from),right=left+(this.x(to)-left)*(motionReduced()?1:1-(1-laid)**3);
    if(key==='sound'){c.globalAlpha=.1;c.beginPath();c.roundRect(left,y,Math.max(2,right-left),tall,7);c.fill()}
    for(let x=Math.ceil(left/step)*step;x<right;x+=step){
      const a=this.at(x),b=this.at(x+step),heard=!span||a>=span.from&&a<=span.to;
      const stroke=Math.max(1.5,Math.min(1,read(a,b)*gain(a)*.82)*tall);
      c.globalAlpha=(key==='audio'&&draft.audio.muted?.18:color===this.look.paper?.62:1)*(heard?1:.28);
      c.beginPath();c.roundRect(x,y+(tall-stroke)/2,2.4,stroke,2);c.fill();
    }
    c.globalAlpha=1;
    if(key==='sound'&&!rec&&this.w.panel==='audio'){
      this.grip(this.x(from),y+8,tall-16,color,4);this.grip(this.x(to),y+8,tall-16,color,4);
    }
  }
  /** Where a sound begins to be heard in full and where it starts to go: a dot to drag and the slope to it. */
  corners(key){
    const value=this.stage.draft[key],span=this.span(key),row=this.rows[key==='audio'?2:3];
    if(!value||!span||row[1]<20||key==='audio'&&(value.muted||!this.w.work.source.hasAudio))return null;
    const {fadeIn,fadeOut}=key==='audio'?value:span;
    return {row,from:span.from,to:span.to,fadeIn:span.from+fadeIn,fadeOut:span.to-fadeOut};
  }
  fades(){
    const {c,look}=this;
    for(const key of ['audio','sound']){
      const at=this.corners(key);if(!at)continue;
      const [y,tall]=at.row;
      c.strokeStyle=c.fillStyle=key==='audio'?look.word:look.mint;c.lineWidth=1.3;c.globalAlpha=.85;c.beginPath();
      if(at.fadeIn>at.from){c.moveTo(this.x(at.from),y+tall);c.lineTo(this.x(at.fadeIn),y)}
      if(at.fadeOut<at.to){c.moveTo(this.x(at.to),y+tall);c.lineTo(this.x(at.fadeOut),y)}
      c.stroke();
      for(const time of [at.fadeIn,at.fadeOut]){c.beginPath();c.arc(this.x(time),y,4.5,0,7);c.fill()}
      c.globalAlpha=1;
    }
  }
  seconds(){
    const {c,look,length,width,depth}=this,fps=this.w.work.source.fps||30,open=depth>.4;
    const every=[.5,1,2,5,10,30,60,120,300,600].find(n=>width/length*n>74)||1200;
    c.font=`560 ${look.small}px ${look.face}`;c.textBaseline='top';c.textAlign='center';c.fillStyle=look.paper;
    let last=-99;
    for(let i=0;i*every<=length+.001;i++){
      const x=this.x(i*every);
      if(x-last<38)continue;
      c.globalAlpha=.5;c.fillText(clock(i*every).replace(/\.0$/,''),clamp(x,5,width-7),this.ticks+7);last=x;
    }
    if(open){
      const from=Math.max(0,Math.floor((this.focus*length-4)*fps)),to=Math.min(length*fps,from+8*fps);
      for(let i=from;i<=to;i++){
        const x=this.x(i/fps),room=this.x((i+1)/fps)-x;
        if(room>4){c.globalAlpha=clamp((room-4)/14,0,.5);c.fillRect(x-.5,this.ticks,1,4)}
      }
    }
    c.globalAlpha=1;
  }
  playhead(){
    const {c,look,width,stage}=this,x=this.x(stage.time),text=this.spoken||clock(stage.time);
    c.fillStyle=look.paper;c.fillRect(x-.75,HEAD-8,1.5,this.ticks-2-HEAD+8);
    c.font=`660 ${look.time}px ${look.face}`;c.textBaseline='top';
    const wide=c.measureText(text).width/2+2;
    c.fillStyle=this.spoken?look.word:look.paper;c.fillText(text,clamp(x,wide,width-wide),4);c.textAlign='left';
  }

  // ---------- the hand ----------
  hit(x,y){
    const {w,stage,sound}=this,{draft}=stage,near=(time,far=12)=>Math.abs(x-this.x(time))<far,inside=([top,tall],more=0)=>tall>3&&y>=top-more&&y<=top+tall+more;
    if(!stage.active)return {kind:'seek'};
    if(w.panel==='audio'&&!sound.rec){
      for(const key of ['sound','audio']){
        const at=this.corners(key);
        if(at&&Math.abs(y-at.row[0])<11){
          if(near(at.fadeIn,10))return {kind:'fadeIn',key};
          if(near(at.fadeOut,10))return {kind:'fadeOut',key};
        }
      }
      if(draft.sound&&inside(this.rows[3])){
        const from=draft.sound.at,to=sound.end(draft.sound);
        if(near(from,9))return {kind:'sound-start',edge:from};
        if(near(to,9))return {kind:'sound-end',edge:to};
        if(x>this.x(from)&&x<this.x(to))return {kind:'level',key:'sound'};
      }
      if(w.work.source.hasAudio&&inside(this.rows[2]))return {kind:'level',key:'audio'};
    }
    if(inside(this.rows[0]))for(let i=stage.cues.length;i--;){
      const cue=stage.cues[i];
      if(w.panel==='captions'&&near(cue.start,8))return {kind:'cue-start',i,edge:cue.start};
      if(w.panel==='captions'&&near(cue.end,8))return {kind:'cue-end',i,edge:Math.min(cue.end,this.length)};
      if(x>this.x(cue.start)&&x<this.x(cue.end))return {kind:'cue',i};
    }
    const {start,end}=draft.trim;
    if(inside(this.rows[1],6)){
      if(near(start,13))return {kind:'start',edge:start};
      if(near(end??this.length,13))return {kind:'end',edge:end??this.length};
    }
    return {kind:'seek'};
  }
  place(e){const box=this.canvas.getBoundingClientRect(),{scale}=this.stage;return [(e.clientX-box.left)/scale-SIDE,(e.clientY-box.top)/scale]}
  hover=e=>{
    if(this.stage.drag)return;
    const it=this.hit(...this.place(e)),hint=HINTS[it.kind==='level'?it.key:it.kind];
    this.canvas.style.cursor=CURSORS[it.kind]||'ew-resize';
    this.stage.hint(hint?tr(...hint):'',e);
  };
  down=e=>{
    const {stage,w}=this;
    if(e.button||stage.drag||w.locked)return;
    const [x,y]=this.place(e),it=this.hit(x,y),before=structuredClone(w.draft),{length}=this,fps=w.work.source.fps||30;
    const frame=time=>cents(Math.round(time*fps)/fps),time=this.at(x),cue=stage.cues[it.i],cues=stage.cues;
    const say=(ko,en)=>{this.spoken=tr(ko,en)};
    stage.hint();
    if(it.kind!=='seek')stage.media?.pause();
    if(cue&&w.selected!==it.i){w.selected=it.i;if(w.panel!=='captions')this.stage.v.choose('captions');w.paint()}
    // Time opens until a frame is wide enough to take hold of; a short film hardly needs it.
    if(it.edge!==undefined){this.focus=clamp(it.edge/length,0,1);this.opened=clamp(28*fps*length/this.width-1,0,6);stage.seek(it.edge)}
    // The hand holds the edge where it took it, in the opened time as well.
    const held=it.edge===undefined?0:x-it.edge/length*this.width;
    const move=({dx,dy,event,tap})=>{
      const now=this.at(this.place(event)[0]-held),by=now-time,{trim}=before;
      if(it.kind==='seek')return stage.seek(now);
      if(it.kind==='start'){
        const start=frame(clamp(now,0,(trim.end??length)-Math.min(.1,length/2)));
        stage.preview({trim:{...trim,start}});stage.seek(start);say(start.toFixed(2)+'초부터','from '+start.toFixed(2)+' s');
      }
      if(it.kind==='end'){
        const end=clamp(now,trim.start+Math.min(.1,length/2),length),whole=end>=length-.01;
        stage.preview({trim:{...trim,end:whole?null:frame(end)}});stage.seek(end-.05);say(end.toFixed(2)+'초까지','to '+end.toFixed(2)+' s');
      }
      if(cue){
        const min=cues[it.i-1]?.end<=cue.start?cues[it.i-1].end:0,max=cues[it.i+1]?.start>=cue.end?cues[it.i+1].start:Math.max(length,cue.end);
        const next={...cue};
        if(it.kind==='cue-start')next.start=frame(clamp(now,min,cue.end-CAPTION));
        if(it.kind==='cue-end')next.end=frame(clamp(now,cue.start+CAPTION,max));
        if(it.kind==='cue'){
          if(!tap.moved)return;
          const shift=frame(clamp(by,min-cue.start,max-cue.end));next.start=cents(cue.start+shift);next.end=cents(cue.end+shift);
        }
        const srt=changeVideoEditCaption(before.subtitles.srt,it.i,next);if(srt===null)return;
        stage.preview({subtitles:{...before.subtitles,srt}});stage.seek(it.kind==='cue-end'?next.end-.05:next.start+.001);
        if(it.kind==='cue-end')say(clock(next.end)+'초까지','to '+clock(next.end));else say(clock(next.start)+'초부터','from '+clock(next.start));
      }
      if(it.kind==='fadeIn'||it.kind==='fadeOut'){
        const {from,to}=this.span(it.key),long=Math.round(clamp(it.kind==='fadeIn'?now-from:to-now,0,Math.min(30,(to-from)/2))*10)/10;
        stage.preview({[it.key]:{...before[it.key],[it.kind]:long}});
        if(it.kind==='fadeIn')say('서서히 켜기 '+long.toFixed(1)+'초','fade in '+long.toFixed(1)+' s');else say('서서히 끄기 '+long.toFixed(1)+'초','fade out '+long.toFixed(1)+' s');
      }
      if(it.kind==='sound-start'||it.kind==='sound-end'){
        const sound=this.sound.dragged(before.sound,it.kind,now-it.edge),edge=it.kind==='sound-start'?sound.at:this.sound.end(sound);
        stage.preview({sound});stage.seek(edge-(it.kind==='sound-end'?.05:0));
        if(it.kind==='sound-start')say(clock(edge)+'초부터','from '+clock(edge));else say(clock(edge)+'초까지','to '+clock(edge));
      }
      if(it.kind==='level'){
        if(!tap.moved)return;
        tap.axis??=it.key==='sound'&&Math.abs(dx)>=Math.abs(dy)?'x':'y';
        if(tap.axis==='x'){const sound=this.sound.dragged(before.sound,'move',by);stage.preview({sound});stage.seek(sound.at);say(clock(sound.at)+'초부터','from '+clock(sound.at));return}
        const old=before[it.key],gainDb=clamp(Math.round((it.key==='audio'&&old.muted?0:old.gainDb)-dy/5),-60,24);
        stage.preview({[it.key]:{...old,...(it.key==='audio'?{muted:false}:{}),gainDb}});
        this.spoken=(gainDb>0?'+':'')+gainDb+' dB';
      }
    };
    stage.follow(e,move,({tap,done})=>{
      this.opened=0;this.spoken='';
      if(!done&&it.kind!=='seek')stage.seek(tap.time);
      if(done&&!tap.moved&&(it.kind==='level'||it.kind==='cue'))stage.seek(time);
    });
    if(it.kind==='seek')stage.seek(time);
  };
  keys=e=>{
    const {stage,w}=this,way={ArrowRight:1,ArrowLeft:-1}[e.key],louder={ArrowUp:1,ArrowDown:-1}[e.key],fps=w.work.source.fps||30;
    if(way){
      e.preventDefault();stage.media?.pause();
      stage.seek((Math.round(stage.time*fps)+way*(e.shiftKey?Math.round(fps):1))/fps+.001);
    }else if(louder&&w.panel==='audio'&&!w.locked){
      const key=w.draft.sound?'sound':'audio';if(key==='audio'&&!w.work.source.hasAudio)return;
      e.preventDefault();w.patch(key,'gainDb',clamp(w.draft[key].gainDb+louder,-60,24));
    }
  };
}
