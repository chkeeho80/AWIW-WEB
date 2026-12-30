import {motionReduced} from '../../parts/base.ts';
import {GuideLight,calm,drawClouds,drawLine,drawRing,drawSun,type Ease,type Spot,type Sun} from './first-run-light.ts';
import {Space,smooth} from './first-run-space.ts';
import {clamp} from './light.ts';

type Ring=Spot&{from:number};
type Flying={element:HTMLElement;x:number;y:number;z:number;light:number};
const RING=2.9;

/**
 * Everything that moves behind the words of the welcome, and the clock its steps are told by. Leaving the welcome ends
 * every wait; a hidden window stands still and goes on when it is seen again.
 */
export class Scene {
  readonly light=new GuideLight();
  readonly space:Space;
  suns:Sun[]=[];
  /** How many of the lines between joined stars are drawn. */
  lines=0;
  width=1;
  height=1;
  /** 1 on a screen of 1800 by 1080. */
  unit=1;
  time=0;
  /** Only the light is left: Home is what lies behind it. */
  landed=false;
  private rings:Ring[]=[];
  private flying:Flying[]=[];
  private pointer:[number,number]=[0,0];
  private waiting:(()=>void)[]=[];
  private frame_=0;
  private last=performance.now();
  private readonly g:CanvasRenderingContext2D;
  private readonly host:HTMLElement;
  /** Ends every wait of the steps; another one takes over when they are skipped. */
  steps:AbortSignal;
  constructor({host,space,front,signal,steps,resized}:{host:HTMLElement;space:HTMLCanvasElement;front:HTMLCanvasElement;signal:AbortSignal;steps:AbortSignal;resized:(unit:number)=>void}){
    this.host=host;this.steps=steps;this.g=front.getContext('2d')!;this.space=new Space(space);
    const fit=()=>{
      // The app zooms the page on large screens: a bounding box comes back multiplied by that zoom.
      this.width=Math.max(1,host.clientWidth);this.height=Math.max(1,host.clientHeight);
      this.unit=Math.min(this.height/1080,this.width/1800);
      const density=Math.min(2,devicePixelRatio*this.zoom),fine=Math.min(density,2600/this.width);
      this.space.size(this.width,this.height,density);
      front.width=this.width*fine;front.height=this.height*fine;this.g.setTransform(fine,0,0,fine,0,0);
      resized(this.unit);
    };
    const observer=new ResizeObserver(fit);
    fit();observer.observe(host);
    host.addEventListener('pointermove',({clientX,clientY})=>{
      const at=host.getBoundingClientRect();
      this.pointer=[(clientX-at.left)/at.width-.5,(clientY-at.top)/at.height-.5];
    },{signal});
    signal.addEventListener('abort',()=>{cancelAnimationFrame(this.frame_);observer.disconnect();this.space.close();},{once:true});
    this.frame_=requestAnimationFrame(this.draw);
  }
  private get zoom(){return this.host.getBoundingClientRect().width/this.host.clientWidth||1}
  get middle():Spot{return {x:this.width/2,y:this.height/2}}
  /** Where an element is, in the pixels everything here is drawn in. */
  box(element:Element){
    const {left,top,width,height}=element.getBoundingClientRect(),at=this.host.getBoundingClientRect(),{zoom}=this;
    return {x:(left-at.left)/zoom,y:(top-at.top)/zoom,width:width/zoom,height:height/zoom};
  }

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
  /** Calls with the share of the time that is over, every frame, up to 1. */
  async over(ms:number,each:(u:number)=>void,ease:Ease=smooth){
    for(const from=this.time,length=Math.max(1,motionReduced()?1:ms)/1000;;await this.frame()){
      const u=clamp((this.time-from)/length);
      each(ease(u));
      if(u===1)return;
    }
  }
  /** The light goes to a place and stays with it. */
  lead(to:()=>Spot,ms:number,ease=calm){return this.light.go(to,motionReduced()?1:ms,ease)}
  /** The person moves on: space goes by, and the light glides ahead into the middle of it. */
  async travel(ms=950,speed=42){
    this.light.toSize=.75;this.space.toSpeed=motionReduced()?1:speed;this.space.fill=Math.min(1,this.space.fill+.03);
    void this.lead(()=>this.middle,ms);
    await this.wait(ms);
    this.space.toSpeed=1.1;this.light.toSize=1;
  }

  // ---- what is found ----
  /** Sends a ring of light out from the light and gives its radius now; it lasts almost three seconds. */
  ring(){
    const ring={x:this.light.x,y:this.light.y,from:this.time},end=Math.hypot(this.width,this.height)*.62;
    this.rings.push(ring);
    return {radius:()=>motionReduced()?Infinity:end*(1-(1-clamp((this.time-ring.from)/RING))**1.7),over:()=>this.time-ring.from>=(motionReduced()?0:RING)};
  }
  sunAt({across,down,deep}:Sun){return this.space.project(this.space.place(across,down,deep))}
  /** The stars go out; their words are the screen's to take away. */
  clear(){for(const star of this.suns)star.leaving=true}
  /** Pictures drift past on the way, once. The elements belong to the screen. */
  pass(elements:HTMLElement[]){
    this.flying=elements.map((element,i)=>{
      const turn=i*2.4,away=7+Math.random()*4;
      return {element,x:Math.cos(turn)*away*1.35,y:Math.sin(turn)*away*.75,z:-34-i*7.5-Math.random()*4,light:1};
    });
  }

  private draw=(now:number)=>{
    this.frame_=requestAnimationFrame(this.draw);
    this.tick(Math.min(.05,(now-this.last)/1000));
    this.last=now;
  };
  private tick(dt:number){
    const {g,space,light,unit,width,height}=this,time=this.time+=dt,waiting=this.waiting;
    this.waiting=[];
    for(const next of waiting)next();
    g.clearRect(0,0,width,height);
    g.globalCompositeOperation='lighter';
    if(!this.landed){
      space.tick(dt,time,motionReduced()?[0,0]:this.pointer);
      drawClouds(g,width,height,space.way,space.filled);
      this.rings=this.rings.filter(({from})=>time-from<RING);
      if(!motionReduced())for(const ring of this.rings){
        const u=(time-ring.from)/RING;
        drawRing(g,ring,Math.hypot(width,height)*.62*(1-(1-u)**1.7),1-u,unit);
      }
      this.drawSuns(dt);
      this.drawFlying(dt);
    }
    light.tick(dt,time);
    light.draw(g,time,unit);
  }
  private drawSuns(dt:number){
    this.suns=this.suns.filter(({leaving,light})=>!leaving||light>.01);
    const joined=this.suns.filter(star=>star.joined);
    joined.slice(1).forEach((star,i)=>drawLine(this.g,this.sunAt(joined[i]!),this.sunAt(star),this.lines-i,joined[i]!.light,this.unit));
    for(const star of this.suns)drawSun(this.g,star,this.sunAt(star),dt,this.unit);
  }
  private drawFlying(dt:number){
    this.flying=this.flying.filter(flying=>{
      const {element}=flying;
      flying.z+=this.space.speed*dt;
      if(flying.z>-1.6||!element.isConnected){element.style.opacity='0';return false;}
      const {x,y,unit}=this.space.project([flying.x,flying.y,flying.z]);
      // What has not passed when the flight ends fades where it is.
      if(this.space.toSpeed<5)flying.light=clamp(flying.light-.05);
      element.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${(unit*2.5/230).toFixed(4)})`;
      element.style.opacity=(clamp((flying.z+52)/20)*clamp((-1.6-flying.z)/3)*flying.light).toFixed(3);
      return true;
    });
  }
}
