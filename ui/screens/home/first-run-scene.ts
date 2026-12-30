import {motionReduced} from '../../parts/base.ts';
import {Space,type Cluster,type Vector,type View} from './first-run-space.ts';
import {clamp} from './light.ts';

type Ease=(u:number)=>number;
export const smooth:Ease=u=>u*u*(3-2*u);
/** Leaves slowly and stops slowly: what moves here is heavy. */
const calm:Ease=u=>u<.5?16*u**5:1-(2-2*u)**5/2;
export const steady:Ease=u=>u;
/** Follows a value the same way at every frame rate. */
const follow=(from:number,to:number,rate:number,dt:number)=>from+(to-from)*(1-Math.exp(-dt*rate));

type Flight={from:Partial<View>;to:Partial<View>;start:number;length:number;ease:Ease};
/** Words beside a place of the space. */
export type Sign={at:Vector;leaving:boolean;element?:HTMLElement};
/** A find: its cluster of lights, and the words under it. `since` is when it began to come out. */
export type Find=Sign&Cluster&{on:boolean;since:number;
  /** Its shares of the screen, and how deep in the space it lies. */
  spot:Vector};
const BEGIN:View={yaw:0,pitch:.04,distance:30,x:0,y:0,sky:.25,galaxy:0,pour:0};

/**
 * What lies behind the words of the welcome, and the clock its steps are told by. Leaving the welcome ends every wait; a
 * hidden window stands still and goes on when it is seen again.
 */
export class Scene {
  readonly space:Space;
  finds:Find[]=[];
  /** The words of the AIs, which have no lights of their own. */
  names:Sign[]=[];
  width=1;
  height=1;
  /** 1 on a screen of 1920 by 1080. */
  unit=1;
  time=0;
  private flights:Flight[]=[];
  private pointer:[number,number]=[0,0];
  private look:[number,number]=[0,0];
  private waiting:(()=>void)[]=[];
  private frame_=0;
  private last=performance.now();
  /** A slow graphics card gets a coarser picture once, instead of a stuttering one. */
  private slow=0;
  private fine=2;
  /** Ends every wait of the steps; another one takes over when they are skipped. */
  steps:AbortSignal;
  constructor({host,space,signal,steps,resized}:{host:HTMLElement;space:HTMLCanvasElement;signal:AbortSignal;steps:AbortSignal;resized:(unit:number)=>void}){
    this.steps=steps;this.space=new Space(space);
    Object.assign(this.space.view,BEGIN);
    this.fit=()=>{
      // The app zooms the page on large screens: a bounding box comes back multiplied by that zoom.
      this.width=Math.max(1,host.clientWidth);this.height=Math.max(1,host.clientHeight);
      this.unit=Math.min(this.height/1080,this.width/1920);
      this.space.size(this.width,this.height,Math.min(this.fine,devicePixelRatio*(host.getBoundingClientRect().width/this.width||1)));
      for(const find of this.finds)find.at=this.space.place(...find.spot);
      resized(this.unit);
    };
    const observer=new ResizeObserver(this.fit);
    this.fit();observer.observe(host);
    host.addEventListener('pointermove',({clientX,clientY})=>{
      const at=host.getBoundingClientRect();
      this.pointer=[(clientX-at.left)/at.width-.5,(clientY-at.top)/at.height-.5];
    },{signal});
    signal.addEventListener('abort',()=>{cancelAnimationFrame(this.frame_);observer.disconnect();this.space.close();},{once:true});
    this.frame_=requestAnimationFrame(this.draw);
  }
  private readonly fit:()=>void;

  // ---- the clock ----
  frame(){
    const {steps}=this;
    steps.throwIfAborted();
    return new Promise<void>((next,left)=>{
      const stop=()=>left(steps.reason);
      steps.addEventListener('abort',stop,{once:true});
      this.waiting.push(()=>{steps.removeEventListener('abort',stop);next();});
    });
  }
  async wait(ms:number){
    for(const end=this.time+(motionReduced()?Math.min(ms,120):ms)/1000;this.time<end;)await this.frame();
  }
  /** Goes somewhere else, or lets something come out. The newest wish for a value is the one that counts. */
  fly(to:Partial<View>,ms:number,ease=calm){
    const keys=Object.keys(to) as (keyof View)[];
    for(const {to:earlier} of this.flights)for(const key of keys)delete earlier[key];
    this.flights.push({from:{...this.space.view},to:{...to},start:this.time,length:Math.max(1,motionReduced()?1:ms)/1000,ease});
  }
  /** Back to the empty sky of the beginning. */
  begin(ms=0){this.finds=[];this.space.hold([]);this.fly(BEGIN,ms);}
  /** The galaxy, seen from somewhere. */
  round(view:Partial<View>,ms=4600){this.fly({galaxy:1,sky:.62,x:0,y:0,...view},ms)}

  // ---- what is found ----
  hold(finds:Find[]){this.finds=finds;this.space.hold(finds);}
  /** What was not chosen, or everything, goes out; the words are the screen's to take away. */
  clear(){for(const sign of [...this.finds,...this.names])sign.leaving=true}

  private draw=(now:number)=>{
    this.frame_=requestAnimationFrame(this.draw);
    const passed=now-this.last;
    this.last=now;
    // Only a steady row of slow frames counts, not a hidden window or one hiccup.
    this.slow=passed>45&&passed<400?this.slow+1:Math.max(0,this.slow-1);
    if(this.slow>40&&this.fine>1){this.fine=.7;this.fit();}
    this.tick(Math.min(.05,passed/1000));
  };
  private tick(dt:number){
    const {space}=this,time=this.time+=dt,waiting=this.waiting,still=motionReduced();
    this.waiting=[];
    for(const next of waiting)next();
    this.flights=this.flights.filter(({from,to,start,length,ease})=>{
      const u=clamp((time-start)/length),k=ease(u);
      for(const key of Object.keys(to) as (keyof View)[])space.view[key]=from[key]!+(to[key]!-from[key]!)*k;
      return u<1;
    });
    for(const find of this.finds){
      find.shown=find.leaving?follow(find.shown,0,3,dt):still?1:smooth(clamp((time-find.since)/(find.count>1000?4.2:2.6)));
      find.lit=follow(find.lit,find.on?1:0,still?1000:5,dt);
    }
    this.look=[follow(this.look[0],still?0:this.pointer[0],1.6,dt),follow(this.look[1],still?0:this.pointer[1],1.6,dt)];
    space.tick(still?0:dt,still?0:time,this.look);
    for(const find of this.finds)this.put(find,find.size*(find.count>1000?.62:.75));
    for(const name of this.names)this.put(name,0);
  }
  /** Puts the words where their place is seen, `under` it, and keeps them inside the window. */
  private put({at,element}:Sign,under:number){
    if(!element)return;
    const {x,y,unit}=this.space.project([at[0],at[1]-under,at[2]]),edge=24;
    element.style.setProperty('--reach',(under*unit).toFixed(0)+'px');
    element.style.transform=`translate(${clamp(x-(under?20:0),edge,Math.max(edge,this.width-element.offsetWidth-edge)).toFixed(1)}px,${clamp(y,edge,this.height-element.offsetHeight-edge).toFixed(1)}px)`;
  }
}
