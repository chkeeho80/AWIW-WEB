import {aspectOf} from '../../../shared/motion-project.js';
import {motionStageLayout} from '../../../shared/motion-stage-layout.js';
import {mountMotionScene} from '../../../shared/motion-empty-scene.js';
import {timeText} from '../../../shared/motion-authoring.js';
import type {MotionSession} from '../../data/create-motion.ts';

// Layout and time updates write only to the affected box, video and playhead.
export class MotionStage{
  private root:ShadowRoot;
  private s:MotionSession;
  private scene?:ReturnType<typeof mountMotionScene>;
  private size?:ResizeObserver;
  private media=new Set<HTMLVideoElement>();
  private drag?:{id:number;x:number;w:number;offset:number;end:boolean};
  private frame=0;
  constructor(root:ShadowRoot,s:MotionSession){this.root=root;this.s=s}
  private video(name:string){return this.root.querySelector<HTMLVideoElement>('[data-player="'+name+'"]')}
  private get area(){return this.root.querySelector<HTMLElement>('[data-cmw]')}
  clear(){
    this.drag=undefined;cancelAnimationFrame(this.frame);this.scene?.stop();this.scene=undefined;
    this.size?.disconnect();this.size=undefined;
    for(const el of this.media)el.pause();
    this.media.clear();
  }
  private place=()=>{
    const bench=this.area;if(!bench)return;
    const p=this.s.project,v=this.s.state,step=p.stepNow();
    const rail=bench.querySelector<HTMLElement>('.work-strip');
    const boxes=motionStageLayout({width:bench.clientWidth,height:bench.clientHeight,step,aspects:p.aspects(),
      takes:!!rail,railLeft:rail?.offsetLeft,single:v.view==='single',steps:v.showSteps,hasRef:!!v.ref,hasBase:!!v.base});
    for(const el of bench.querySelectorAll<HTMLElement>('[data-cmw-box]')){
      const key=el.dataset.cmwBox!,box=boxes[key as Exclude<keyof typeof boxes,'step'>];
      if(!box)continue;
      el.style.left=box.x+'px';el.style.top=box.y+'px';el.style.width=box.w+'px';
      if(['ref','person','steps'].includes(key))el.style.height=box.h+'px';
    }
    // Settings that fill the page leave no room to see the stage: it steps back until they close.
    bench.toggleAttribute('data-low',bench.clientHeight<320);
    this.scene?.update(this.root.querySelector('dialog[open]')?'paused':step);
  };
  measure=(e:Event)=>{
    const el=e.target as HTMLVideoElement|HTMLImageElement,key=el.dataset.aspect;
    if(!key||!el.isConnected)return;
    const ratio=el instanceof HTMLVideoElement?aspectOf(el.videoWidth,el.videoHeight):aspectOf(el.naturalWidth,el.naturalHeight);
    if(Number.isFinite(ratio)&&ratio>0){this.s.state.measured[key]=ratio;this.place()}
    if(el instanceof HTMLVideoElement){
      if(key==='ref')this.s.project.lasts(el.duration);
      if(el.hasAttribute('data-refvideo'))el.currentTime=this.s.state.draft.start;
      if(el.dataset.player==='ref'&&Number(el.dataset.offset))el.currentTime=Number(el.dataset.offset);
    }
  };
  update(){
    const bench=this.area;if(!bench)return;
    if(!this.scene){
      this.scene=mountMotionScene(bench);this.size=new ResizeObserver(this.place);this.size.observe(bench);
      bench.dataset.still='';this.frame=requestAnimationFrame(()=>{this.frame=requestAnimationFrame(()=>delete bench.dataset.still)});
    }
    this.place();
    const v=this.s.state,result=this.s.project.stepNow()==='result',modal=!!this.root.querySelector('dialog[open]');
    const next=new Set(this.root.querySelectorAll<HTMLVideoElement>('video'));
    for(const el of this.media)if(!next.has(el))el.pause();
    this.media=next;
    for(const el of next){
      const word=!!el.closest('.slot');
      if(!bench.contains(el)&&!word)continue;
      const playing=!modal&&(word||el.hasAttribute('data-refvideo')?!result:result&&v.playing&&(el.dataset.player==='result'||v.view==='pair'));
      if(el.dataset.player)el.loop=v.loop&&!Number(el.dataset.offset);
      if(!playing)el.pause();
      else if(el.paused&&!el.error){
        if(el.ended)el.currentTime=0;
        void el.play().catch(()=>{});
      }
    }
    const video=this.video('result');
    if(video)this.sync(video);
  }
  loop=(e:Event)=>{
    const el=e.currentTarget as HTMLVideoElement;
    const d=this.s.state.draft,len=this.s.project.usedSeconds(d.seconds);
    if(el.ended||el.currentTime<d.start-.05||el.currentTime>d.start+len){
      el.currentTime=d.start;
      if(e.type==='ended'&&this.media.has(el)&&!this.root.querySelector('dialog[open]')&&this.s.project.stepNow()!=='result')void el.play().catch(()=>{});
    }
    const marker=this.root.querySelector<HTMLElement>('[data-ph]');
    if(marker)marker.style.left=Math.max(0,Math.min(100,100*(el.currentTime-d.start)/len))+'%';
  };
  sync(result:HTMLVideoElement){
    const time=this.root.querySelector('[data-time]'),bar=this.root.querySelector<HTMLInputElement>('[data-scrub]');
    if(!result.duration||!Number.isFinite(result.duration))return;
    if(time)time.textContent=timeText(result.currentTime)+' / '+timeText(result.duration);
    if(bar){bar.max=String(result.duration);bar.value=String(result.currentTime);bar.style.setProperty('--at',String(result.currentTime/result.duration))}
    const other=this.video('ref');
    if(other?.duration){
      const target=Math.min(other.duration,result.currentTime+Number(other.dataset.offset||0));
      if(Math.abs(other.currentTime-target)>.08)other.currentTime=target;
      if(other.paused&&!result.paused&&this.s.state.view==='pair'&&target<other.duration)void other.play().catch(()=>{});
    }
  }
  seek=(time:number)=>{
    const result=this.video('result');if(!result?.duration)return;
    result.currentTime=Math.max(0,Math.min(result.duration,time));this.sync(result);
  };
  start=(e:PointerEvent)=>{
    if(e.button!==0||!this.s.project.duration())return;
    const el=e.currentTarget as HTMLElement,rect=el.getBoundingClientRect();
    const target=e.target as HTMLElement,end=target.hasAttribute('data-edge'),at=(e.clientX-rect.left)/rect.width*this.s.project.duration();
    // Taken by its end, the stretch keeps its start; taken in the middle, it keeps its length.
    const offset=end?at-this.s.project.usedSeconds(this.s.state.draft.seconds):target.closest('[data-sel]')?at-this.s.state.draft.start:this.s.project.usedSeconds(this.s.state.draft.seconds)/2;
    el.setPointerCapture(e.pointerId);this.drag={id:e.pointerId,x:rect.left,w:rect.width,offset,end};this.move(e);
  };
  move=(e:PointerEvent)=>{
    const d=this.drag;if(!d||e.pointerId!==d.id)return;
    const p=this.s.project,draft=this.s.state.draft,to=(e.clientX-d.x)/d.w*p.duration()-d.offset;
    if(!d.end){p.moveStart(to);this.preview();return}
    const room=p.duration()-draft.start+.05,list=p.lengths().filter((n,i)=>!i||p.usedSeconds(n)<=room);
    const near=list.reduce((best,n)=>Math.abs(p.usedSeconds(n)-to)<Math.abs(p.usedSeconds(best)-to)?n:best);
    if(near!==draft.seconds)p.number('seconds',near);
  };
  private preview(){
    const el=this.root.querySelector<HTMLVideoElement>('[data-refvideo]');
    if(el?.readyState)el.currentTime=this.s.state.draft.start;
    this.s.update();
  }
  end=()=>{if(this.drag){this.drag=undefined;this.s.changed()}};
  key=(e:KeyboardEvent)=>{
    if((e.target as HTMLElement).hasAttribute('data-edge')){
      const by={ArrowLeft:-1,ArrowRight:1}[e.key];
      if(by){e.preventDefault();this.s.project.changeLength(by)}
      return;
    }
    const v=this.s.state.draft.start;
    const pos=({ArrowLeft:v-.1,ArrowRight:v+.1,Home:0,End:this.s.project.duration()} as Record<string,number>)[e.key];
    if(pos===undefined)return;
    e.preventDefault();this.s.project.moveStart(pos);this.preview();this.s.changed();
  };
}
