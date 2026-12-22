import type {SkyEntry} from '../../data/home.ts';
import {clamp,ease,glow,type Lights} from './light.ts';

const LIFE=90,COME=1.6,STAY=14,LEAVE=2.4;

/**
 * A random older result from the library, waiting as a star unlike the others: it beats twice, sends a gold ripple
 * out, and rests, over and over. Touched, it comes close and shows what it is; left alone, it fades after a while.
 */
export class Memory {
  element?:HTMLElement;
  near=false;
  private from=performance.now()/1000;
  private readonly x:number;
  private readonly y:number;
  private readonly nearX:number;
  readonly entry:SkyEntry;
  private readonly height:number;
  constructor(entry:SkyEntry,width:number,height:number){
    this.entry=entry;this.height=height;
    // Somewhere away from the question, not too near the edge.
    const left=Math.random()<.5;
    this.x=width*(left?.1+Math.random()*.18:.72+Math.random()*.18);
    this.y=height*(.16+Math.random()*.68);
    this.nearX=width*(left?.24:.76);
  }
  come(){this.near=true;this.from=performance.now()/1000}
  /** False once it is gone. */
  draw(g:CanvasRenderingContext2D,time:number,unit:number,dim:number,{star}:Lights){
    const age=time-this.from,u=Math.max(.8,unit);
    if(age>(this.near?COME+STAY+LEAVE:LIFE))return false;
    if(this.near)this.approach(g,age,u,star.core);
    else this.beat(g,age,u,dim,star);
    return true;
  }
  private beat(g:CanvasRenderingContext2D,age:number,u:number,dim:number,star:Lights['star']){
    const {x,y}=this,fade=Math.min(1,age/3,(LIFE-age)/4)*dim,beat=age%2.8;
    const pulse=Math.exp(-(((beat-.15)/.09)**2))+.7*Math.exp(-(((beat-.45)/.09)**2)),core=(7+6*pulse)*u;
    g.globalAlpha=fade*(.45+.4*pulse);glow(g,star.lime,x,y,(30+26*pulse)*u);
    g.globalAlpha=fade*(.7+.3*pulse);glow(g,star.core,x,y,core*1.6);
    g.globalAlpha=fade;glow(g,star.white,x,y,core*.6);
    if(beat>.15&&beat<2.2){
      const k=(beat-.15)/2.05;
      g.globalAlpha=fade*.35*Math.pow(1-k,1.8);g.strokeStyle='rgb(246,231,196)';g.lineWidth=1.2*u;
      g.beginPath();g.arc(x,y,(8+70*Math.sqrt(k))*u,0,Math.PI*2);g.stroke();
    }
    this.show(x,y,1,fade>.3?1:0,fade>.3);
  }
  private approach(g:CanvasRenderingContext2D,age:number,u:number,sprite:HTMLCanvasElement){
    const k=ease(Math.min(1,age/COME))*(1-ease(clamp((age-COME-STAY)/LEAVE)));
    const x=this.x+(this.nearX-this.x)*k,y=this.y+(this.height*.48-this.y)*k;
    g.globalAlpha=(1-k)*.9;glow(g,sprite,x,y,40*u);
    this.element?.style.setProperty('--caption',clamp(k*2-1).toFixed(3));
    this.show(x,y,.05+.95*k*(this.height/1080)*1.15,Math.min(1,k*1.4),k>.6);
  }
  private show(x:number,y:number,scale:number,opacity:number,open:boolean){
    if(this.element)Object.assign(this.element.style,{opacity:opacity.toFixed(3),pointerEvents:open?'auto':'none',
      transform:`translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${scale.toFixed(4)})`});
  }
}
