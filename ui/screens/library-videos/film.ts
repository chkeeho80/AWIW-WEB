import {html,render,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import type {Track} from '../../data/library-tracks.ts';
import {dayKey,dayName,len} from './detail.ts';

const radius=1500,edge=1.5,step=32,gap=10,y=452;
export const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
export const aspect=(v:Track)=>clamp((v.width||9)/(v.height||16),.5,1.9);
export const monthName=(key:string)=>key.replace('-','. ');
const count=(n:number)=>L(n.toLocaleString()+'개',n.toLocaleString()+(n===1?' video':' videos'));
type Day={key:string;name:string;month:string;from:number;list:Track[]};
type Cell={day:Day;left:number;width:number;mid:number;n:number};
export function spool(items:Track[]){
  const dates=new Map<string,Track[]>(),months=new Map<string,Track[]>(),frames:Cell[]=[],cells:Cell[]=[],days:Day[]=[];
  for(const v of items){
    const key=dayKey(v);
    if(!dates.has(key))dates.set(key,[]);
    dates.get(key)!.push(v);
  }
  let left=0;
  function add(day:Day,width:number,n=-1){
    const c={day,width,n,left,mid:left+width/2};
    cells.push(c);if(n>=0)frames.push(c);left+=width+gap;
  }
  const order:Track[]=[];
  for(const [key,list] of dates){
    const month=key.slice(0,7),day={key,month,list,name:dayName(key),from:frames.length};
    days.push(day);add(day,190);
    if(!months.has(month))months.set(month,[]);
    for(const v of list){
      months.get(month)!.push(v);order.push(v);
      add(day,Math.round(430*aspect(v)),frames.length);
    }
  }
  return {days,frames,cells,months,order,nearest:(at:number)=>nearest(frames,at)};
}
function lower(list:Cell[],position:number){
  let lo=0,hi=list.length;
  while(lo<hi){
    const k=(lo+hi)>>1;
    if(list[k].left+list[k].width<position)lo=k+1;else hi=k;
  }
  return lo;
}
function nearest(list:Cell[],at:number){
  const i=Math.min(lower(list,at),list.length-1);
  return i>0&&Math.abs(list[i-1].mid-at)<Math.abs(list[i].mid-at)?i:Math.max(0,i);
}
/** A preview that cannot be read leaves an empty frame, not the browser's broken picture. */
export const shownIfRead=(e:Event)=>{(e.target as HTMLElement).style.visibility=e.type==='error'?'hidden':'';};
type Drag={timeline:true}|{timeline:false;x:number;time:number;distance:number;speed:number};
export class Film{
  data=spool([]);
  index=-1;
  private root:HTMLElement;
  private stage:HTMLElement;
  private strip:HTMLElement;
  private ribbon:HTMLElement;
  private bar:HTMLElement;
  private dot:HTMLElement;
  private tip:HTMLElement;
  private scale=1;
  private width=0;
  private grow=1;
  private pos=0;
  private goal=0;
  private speed=0;
  private lift=0;
  private raised=false;
  private running=0;
  private idle=0;
  private pause=0;
  private wheelAt=0;
  private wheelFrom=0;
  private start=-1;
  private end=-1;
  private drag?:Drag;
  private focus:(v?:Track)=>void;
  private stopped:()=>boolean;
  private toggle:(on:boolean)=>void;
  get current(){return this.data.order[this.index];}
  get moving(){return !!this.drag||this.pos!==this.goal;}
  constructor(root:HTMLElement,signal:AbortSignal,focus:(v?:Track)=>void,stopped:()=>boolean,toggle:(on:boolean)=>void,open:()=>void){
    this.root=root;this.focus=focus;this.stopped=stopped;this.toggle=toggle;
    const get=(cls:string)=>root.querySelector<HTMLElement>('.lr-'+cls)!;
    this.stage=get('stage');this.strip=get('frames');this.ribbon=get('ribbon');this.bar=get('all');this.dot=get('now');this.tip=get('tip');
    const segments=[];
    for(let x=-Math.ceil(radius*edge/step)*step;x<=radius*edge+step;x+=step){
      const a=x/radius;
      segments.push(html`<i style=${'transform:rotateY('+a.toFixed(5)+'rad) translate3d(-17px,0,'+radius+'px);--dim:'+Math.max(.2,Math.cos(a)**1.6).toFixed(3)}></i>`);
    }
    render(segments,this.ribbon);
    const o={signal};
    signal.addEventListener('abort',()=>{clearTimeout(this.idle);clearTimeout(this.pause);cancelAnimationFrame(this.running);},{once:true});
    root.addEventListener('wheel',e=>{
      if(stopped()||!this.data.frames.length||(e.target as Element).closest('.lr-top'))return;
      const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;
      e.preventDefault();if(!d)return;
      this.speed=0;
      if(e.deltaMode||Math.abs(d)>=40){
        const now=performance.now();this.shift(Math.sign(d)*(now-this.wheelAt<70?2:1));this.wheelAt=now;return;
      }
      if(!this.idle)this.wheelFrom=this.data.nearest(this.goal);
      this.goal=this.limit(this.goal+d*1.7);this.run();clearTimeout(this.idle);
      this.idle=window.setTimeout(()=>{
        let n=this.data.nearest(this.goal);
        if(n===this.wheelFrom&&Math.abs(this.goal-this.data.frames[n].mid)>24)n+=Math.sign(d);
        this.center(n);
      },150);
    },{signal,passive:false});
    this.stage.addEventListener('pointerdown',e=>{
      if(e.button||!(e.target as Element).closest('.lr-cell'))return;
      this.stopWheel();this.stage.setPointerCapture(e.pointerId);
      this.drag={timeline:false,x:e.clientX,time:performance.now(),distance:0,speed:0};
    },o);
    this.stage.addEventListener('pointermove',e=>{
      const d=this.drag;if(!d||d.timeline)return;
      const dx=(e.clientX-d.x)/this.scale,now=performance.now();
      d.speed=-dx*16/Math.max(1,now-d.time);d.x=e.clientX;d.time=now;d.distance+=Math.abs(dx);
      if(d.distance>4){this.toggle(false);this.goal=this.pos=this.limit(this.pos-dx);this.run();}
    },o);
    this.stage.addEventListener('pointerup',e=>{
      const d=this.drag;this.drag=undefined;if(!d||d.timeline)return;
      if(d.distance<=4){
        const target=(root.getRootNode() as ShadowRoot).elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('.lr-cell');
        if(!target)return;
        const n=Number(target.dataset.lrDay??target.dataset.lrN);
        if(!target.dataset.lrDay&&n===this.index&&Math.abs(this.pos-this.goal)<2)open();else this.center(n);
      }else{
        this.speed=clamp(d.speed,-140,140);
        if(Math.abs(this.speed)<=.3)this.shift(0);else this.run();
      }
    },o);
    this.stage.addEventListener('pointercancel',()=>{this.drag=undefined;this.shift(0);},o);
    const point=(e:PointerEvent)=>{
      const r=this.bar.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;
      const frames=this.data.frames,n=clamp(Math.floor(x*frames.length),0,frames.length-1),day=frames[n]?.day;
      if(!day)return;
      if(this.drag?.timeline)this.center(n);
      render(html`<b>${day.name}</b>${monthName(day.month)} · ${count(day.list.length)}`,this.tip);
      this.tip.style.left=clamp(x*this.bar.clientWidth,60,this.bar.clientWidth-60)+'px';this.tip.classList.add('is-on');
    };
    this.bar.addEventListener('pointerdown',e=>{if(!e.button){this.drag={timeline:true};this.bar.setPointerCapture(e.pointerId);point(e);}},o);
    this.bar.addEventListener('pointermove',point,o);
    const release=()=>{this.drag=undefined;this.run();};
    this.bar.addEventListener('pointerup',release,o);this.bar.addEventListener('pointercancel',release,o);
    this.bar.addEventListener('pointerleave',()=>{if(!this.drag)this.tip.classList.remove('is-on');},o);
  }
  private stopWheel(){this.speed=0;clearTimeout(this.idle);this.idle=0;}
  private limit(n:number){const f=this.data.frames;return f.length?clamp(n,f[0].mid,f[f.length-1].mid):0;}
  shift(step:number){this.center(this.data.nearest(this.goal)+step);}
  day(dir:number){
    const {days,frames}=this.data,frame=frames[this.data.nearest(this.goal)];if(!frame)return;
    const day=frame.day;
    this.center(dir<0&&frame.n>day.from?day.from:days[clamp(days.indexOf(day)+dir,0,days.length-1)].from);
  }
  center(index:number,immediate=false){
    this.stopWheel();
    const frames=this.data.frames,c=frames[clamp(index,0,frames.length-1)];
    this.goal=c?.mid??0;if(immediate)this.pos=this.goal;
    this.run();
  }
  private run(){if(!this.running)this.running=requestAnimationFrame(this.tick);}
  // The original lift and glide advanced together while settling. Integrate their
  // combined steps, but keep only one scheduled frame and one DOM paint.
  private steps=1;
  private tick=()=>{
    this.running=0;
    let next=0;
    for(let i=0;i<this.steps;i++)next+=this.advance();
    this.steps=Math.max(1,next);
    this.paint();
    if(next)this.run();
  };
  private advance(){
    if(!this.drag||this.drag.timeline){
      if(Math.abs(this.speed)>.3){
        this.goal=this.limit(this.goal+this.speed);this.speed*=.94;
        if(Math.abs(this.speed)<=.3)this.shift(0);
      }
      const delta=this.goal-this.pos;
      this.pos+=Math.abs(delta)<.4?delta:delta*(this.drag ? .3 : .16);
    }
    const aim=this.raised?1:0;
    this.lift+=(aim-this.lift)*(aim<this.lift ? .45 : .2);
    if(Math.abs(aim-this.lift)<.004)this.lift=aim;
    if(Math.abs(this.pos-this.goal)>=1.5||this.drag)this.raised=false;
    if(this.lift!==(this.raised?1:0))return 2;
    return Number(this.goal!==this.pos||Math.abs(this.speed)>.3);
  }
  reset(data:ReturnType<typeof spool>,keep?:string){
    this.data=data;this.start=this.end=this.index=-1;
    this.center(data.order.findIndex(v=>v.id===keep),true);this.layout();
    if(!data.frames.length){render(nothing,this.strip);this.focus();this.toggle(false);}
  }
  layout(){
    const h=this.root.clientHeight;this.scale=clamp(h/1080,.55,1.7);this.width=this.root.clientWidth/this.scale;
    this.grow=h>=900?1.3:1.15;
    this.stage.style.transform='scale('+this.scale+')';this.stage.style.width=this.width+'px';
    this.ribbon.parentElement!.style.perspectiveOrigin=this.width/2+'px 452px';
    this.root.querySelector<HTMLElement>('.lr-glow')!.style.left=this.width/2+'px';
    this.root.querySelector<HTMLElement>('.lr-cap')!.style.top=Math.round((452+215*this.grow+28)*this.scale)+'px';
    this.paint();
  }
  refresh(){this.start=-1;this.paint();}
  paint(){
    const {cells,frames,order}=this.data;
    if(!frames.length)return;
    const reach=radius*edge+300,a=lower(cells,this.pos-reach);
    let b=a;while(b<cells.length&&cells[b].left<this.pos+reach)b++;
    const n=this.data.nearest(this.pos),near=frames[n],changed=n!==this.index;
    if(a!==this.start||b!==this.end){
      this.start=a;this.end=b;
      this.toggle(false);
      render(cells.slice(a,b).map(c=>{
        const v=order[c.n];
        return html`<div class=${'lr-cell'+(!v?' is-lead':'')} data-lr-day=${!v?c.day.from:nothing} data-lr-n=${v?c.n:nothing} style=${'width:'+(c.width+gap)+'px'}>
        ${!v?html`<div class="lr-lead"><b>${c.day.name}</b><span>${count(c.day.list.length)}</span></div>`:
        html`<div class=${'lr-fr'+(v.availability&&v.availability!=='available'?' is-gone':'')} style=${'width:'+c.width+'px'}>
          <img draggable="false" decoding="async" src=${v.thumbnailUrl||''} alt="" @load=${shownIfRead} @error=${shownIfRead}>${v.duration?html`<span class="lr-len">${len(v.duration)}</span>`:nothing}${v.favorite?html`<span class="lr-heart">♥</span>`:nothing}</div>`}</div>`;
      }),this.strip);
    }
    const push=this.lift*near.width*(this.grow-1)/2;
    for(let i=a;i<b;i++){
      const c=cells[i],me=c===near,el=this.strip.children[i-a] as HTMLElement;
      const angle=(c.mid-this.pos+(me?0:Math.sign(c.mid-near.mid)*push))/radius;
      el.classList.toggle('is-on',me);el.style.visibility=Math.abs(angle)>edge?'hidden':'';
      if(Math.abs(angle)>edge)continue;
      const sc=me?1+this.lift*(this.grow-1):1;
      el.style.transform=`translate3d(${(this.width/2).toFixed(1)}px,${y}px,${-radius}px) rotateY(${angle.toFixed(4)}rad) translate3d(${(-(c.width+gap)/2*sc).toFixed(1)}px,0,${(radius+1+(me?this.lift*40:0)).toFixed(1)}px)${sc>1.001?' scale('+sc.toFixed(4)+')':''}`;
      el.style.setProperty('--dim',Math.max(.22,Math.cos(angle)**1.6).toFixed(3));
    }
    this.ribbon.style.transform=`translate3d(${(this.width/2).toFixed(1)}px,452px,-1500px) rotateY(${(-((this.pos%step+step)%step)/radius).toFixed(5)}rad)`;
    this.dot.style.left=((n+.5)/frames.length*100).toFixed(3)+'%';
    if(changed){this.index=n;this.toggle(false);this.focus(near.day.list[n-near.day.from]);}
    const settled=Math.abs(this.pos-this.goal)<1.5&&!this.drag;
    this.root.querySelector('.lr-cap')!.classList.toggle('is-on',settled);
    if(!settled){
      clearTimeout(this.pause);this.pause=0;
      if(this.raised){this.raised=false;this.run();}
    }else{
      if(!this.pause)this.pause=window.setTimeout(()=>{
        if(!this.stopped()){this.raised=true;this.run();}
        else this.pause=0;
      },440);
      if(!this.stopped())this.toggle(true);
    }
  }
}
