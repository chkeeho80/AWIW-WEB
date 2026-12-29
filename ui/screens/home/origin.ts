import {motionReduced} from '../../parts/base.ts';
import {clamp,ease,glow,type Lights} from './light.ts';

const SHRINK=.45,OPEN=1.25,END=4.6,NOTCHES=12;

/**
 * The far end of the sky. The oldest result stands there alone. Going on toward it, after a rest, draws every star in
 * behind it; then all of it bursts open once and the sky begins again at today.
 */
export class Origin {
  /** How far the stars have been drawn in, 0 to 1. */
  pull=0;
  private pulled=0;
  private arrived=0;
  private rested=false;
  private from=0;
  /** Called every frame while the eye is at the end, or not. */
  at(end:boolean,time:number,rolled:number,step:number){
    if(!end){this.arrived=0;this.rested=false;if(!this.from)this.pull=0;return;}
    this.arrived||=time;
    this.rested||=time-Math.max(this.arrived,rolled)>.5;
    if(!this.from&&time-this.pulled>.5)this.pull=Math.max(0,this.pull-.012*step);
  }
  /** Counts a step further toward the end. */
  toward(notches:number,time:number){
    if(!this.rested||this.from)return;
    this.pulled=time;this.pull=Math.min(1,this.pull+notches/NOTCHES);
    if(this.pull===1)this.from=time;
  }
  get bursting(){return !!this.from}
  /** The oldest result has shrunk away into the light: the eye can be back at today. */
  turned(time:number){return !!this.from&&time-this.from>=SHRINK}
  /** How much of the results and the question is there: they go dark for the burst and come back out of its light. */
  born(time:number){
    if(!this.from)return 1;
    const age=time-this.from;
    return age<SHRINK?1-ease(age/SHRINK):ease(clamp((age-OPEN-.9)/1.6));
  }
  /** Speed of the stars: inward while they are drawn in, outward out of the burst. */
  flow(time:number){
    if(motionReduced())return 0;
    if(!this.from)return -26*this.pull**1.5;
    const age=time-this.from;
    return age<SHRINK?-60:260*Math.exp(-Math.max(0,age-SHRINK)*1.15);
  }
  /** False once the new sky has settled. */
  draw(g:CanvasRenderingContext2D,time:number,width:number,height:number,{star}:Lights){
    const x=width/2,y=height/2;
    if(!this.from){
      if(this.pull<=0)return;
      const beat=1+.06*Math.sin(time*(5+9*this.pull));
      g.globalAlpha=.75*this.pull;glow(g,star.core,x,y,height*(.12+.5*this.pull)*beat);
      g.globalAlpha=.5*this.pull;glow(g,star.white,x,y,height*(.05+.2*this.pull)*beat);
      return;
    }
    const age=time-this.from,peak=motionReduced()?.4:1;
    if(age>END){this.from=0;this.pull=0;return;}
    if(age<SHRINK){
      const k=1-ease(age/SHRINK);
      g.globalAlpha=1;glow(g,star.core,x,y,height*(.03+.59*k));glow(g,star.white,x,y,height*(.02+.23*k));
      return;
    }
    // One soft light opens over everything and thins out; a pale wave runs ahead of it.
    const open=clamp((age-SHRINK)/(OPEN-SHRINK)),fade=1-ease(clamp((age-OPEN)/(END-OPEN))),reach=Math.hypot(width,height)*(.06+.75*(1-(1-open)**3));
    const light=g.createRadialGradient(x,y,0,x,y,reach);
    light.addColorStop(0,'rgba(255,250,238,1)');light.addColorStop(.35,'rgba(255,226,178,.72)');light.addColorStop(.7,'rgba(150,140,255,.26)');light.addColorStop(1,'rgba(60,80,200,0)');
    g.globalAlpha=peak*fade**1.6;g.fillStyle=light;g.fillRect(0,0,width,height);
    const run=clamp((age-SHRINK)/2.2),ring=Math.hypot(width,height)*.62*(1-(1-run)**2.2);
    if(run<1){
      const wide=height*.16,wave=g.createRadialGradient(x,y,Math.max(0,ring-wide),x,y,ring+wide*.35);
      wave.addColorStop(0,'rgba(255,240,214,0)');wave.addColorStop(.72,'rgba(255,240,214,.5)');wave.addColorStop(1,'rgba(180,190,255,0)');
      g.globalAlpha=peak*.55*(1-run)**1.3;g.fillStyle=wave;g.fillRect(0,0,width,height);
    }
  }
}
