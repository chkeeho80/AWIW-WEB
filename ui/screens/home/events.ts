import {comet} from './comet.ts';
import {constellation} from './constellation.ts';
import {nebula} from './nebula.ts';
import {glow,type Lights} from './light.ts';
import {showerNow} from './season.ts';

/** What an event sees of the sky. Sizes are in the page's pixels, time in seconds, turn in radians. */
export type View={time:number;width:number;height:number;unit:number;turn:number;calm:boolean;lights:Lights;taken:(x:number,y:number)=>boolean};
export type SkyEvent={life:number;draw?:(g:CanvasRenderingContext2D,view:View,age:number)=>void};
type Meteor={from:number;x:number;y:number;vx:number;vy:number;length:number;life:number};

const random=(from:number,span:number)=>from+Math.random()*span;
const side=()=>Math.random()<.5?-1:1;

/**
 * Rare things that happen in Home's sky while it is calm: single meteors, a meteor shower, a slow comet, a breathing
 * nebula, a constellation that draws itself, and a forgotten result drifting closer. Only one rare event runs at a
 * time; single meteors come and go between. In the nights of a real meteor shower they keep falling from one point.
 */
export class SkyEvents {
  private meteors:Meteor[]=[];
  private meteorAt=0;
  private eventAt=0;
  private current?:SkyEvent&{name:string;from:number};
  private view?:View;
  private falling=showerNow();
  private askedAt=0;
  /** Where the shower's meteors come from, as a share of the width. */
  private readonly radiant=random(.2,.6);
  private readonly remember:()=>boolean;
  constructor(remember:()=>boolean){this.remember=remember;}

  private readonly kinds:Record<string,{weight:number;start:(view:View)=>SkyEvent|null}>={
    shower:{weight:10,start:view=>this.shower(view)},
    comet:{weight:25,start:comet},
    nebula:{weight:25,start:nebula},
    memory:{weight:25,start:()=>this.remember()?{life:0}:null},
    constellation:{weight:15,start:constellation},
  };

  draw(g:CanvasRenderingContext2D,view:View){
    const {time}=view;
    this.view=view;
    if(time>this.askedAt){this.askedAt=time+60;this.falling=showerNow();}
    this.meteorAt||=time+(this.falling?random(1,1.5):random(3,3));
    this.eventAt||=time+random(8,5);
    if(view.calm&&time>this.meteorAt&&this.current?.name!=='shower'){
      if(this.falling){
        // As dense as the real one: a shower of 150 an hour drops one about every two seconds, one of 10 every six.
        const pause=2*Math.sqrt(150/this.falling.hourly);
        this.fallFrom(view,view.width*this.radiant,0);
        this.meteorAt=time+random(pause*.4,pause*1.2);
      }else if(!this.meteors.length){this.meteor(view);this.meteorAt=time+random(14,20);}
    }
    if(!this.current&&view.calm&&time>this.eventAt&&!this.show(this.choose()))this.eventAt=time+10;
    if(this.current){
      const age=time-this.current.from;
      if(age>this.current.life){this.current=undefined;this.eventAt=time+random(25,25);}
      else this.current.draw?.(g,view,age);
    }
    this.drawMeteors(g,view);
  }
  /** Starts one event now. Also called by hand, to look at one while working on the sky. */
  show(name:string){
    const started=this.view&&this.kinds[name]?.start(this.view);
    if(!started)return false;
    this.current={...started,name,from:this.view!.time};
    return true;
  }
  private choose(){
    const kinds=Object.entries(this.kinds);
    let pick=Math.random()*kinds.reduce((sum,[,kind])=>sum+kind.weight,0);
    return kinds.find(([,kind])=>(pick-=kind.weight)<=0)![0];
  }
  private meteor({time,width,height}:View){
    const left=Math.random()<.5,angle=random(.25,.35),speed=width*random(.7,.5);
    this.meteors.push({from:time,x:width*(left?random(-.05,.55):random(.5,.55)),y:height*random(-.05,.35),
      vx:(left?1:-1)*speed*Math.cos(angle),vy:speed*Math.sin(angle),length:height*random(.14,.12),life:random(.9,.6)});
  }
  /** Six to nine meteors fan out from one point above the screen within a few seconds. */
  private shower(view:View):SkyEvent{
    const x=view.width*(this.falling?this.radiant:random(.25,.5)),count=6+Math.floor(Math.random()*4);
    for(let i=0;i<count;i++)this.fallFrom(view,x,i*.38+random(0,.3));
    return {life:count*.38+2};
  }
  private fallFrom({time,width,height}:View,x:number,late:number){
    const angle=Math.PI/2+side()*random(.2,.75),speed=width*random(.6,.4),away=height*random(.05,.3),cos=Math.cos(angle),sin=Math.sin(angle);
    this.meteors.push({from:time+late,x:x+cos*away,y:-height*.06+sin*away,vx:cos*speed,vy:sin*speed,length:height*random(.08,.1),life:random(.6,.45)});
  }
  private drawMeteors(g:CanvasRenderingContext2D,{time,unit,lights}:View){
    this.meteors=this.meteors.filter(m=>time-m.from<m.life);
    for(const m of this.meteors){
      const age=time-m.from;
      if(age<0)continue;
      const x=m.x+m.vx*age,y=m.y+m.vy*age,speed=Math.hypot(m.vx,m.vy),endX=x-m.vx/speed*m.length,endY=y-m.vy/speed*m.length;
      const trail=g.createLinearGradient(x,y,endX,endY);
      trail.addColorStop(0,'rgba(255,255,255,.95)');trail.addColorStop(.25,'rgba(200,215,255,.45)');trail.addColorStop(1,'rgba(160,180,255,0)');
      g.globalAlpha=Math.min(1,age/.15)*Math.min(1,(m.life-age)/.35);
      g.strokeStyle=trail;g.lineWidth=Math.max(1.2,1.8*unit);g.lineCap='round';
      g.beginPath();g.moveTo(x,y);g.lineTo(endX,endY);g.stroke();
      glow(g,lights.star.white,x,y,9*Math.max(.8,unit));
    }
  }
}
