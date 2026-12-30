import {follow,smooth} from './first-run-space.ts';
import {clamp,type Sprite} from './light.ts';

export type Spot={x:number;y:number};
export type Ease=(u:number)=>number;
/** Leaves slowly and stops slowly. The light has weight. */
export const calm:Ease=u=>u<.5?8*u**4:1-8*(1-u)**4;

const sprites=new Map<string,Sprite>();
/** A wide soft light of one colour ("r,g,b") that is nothing at its edge. */
function soft(colour:string){
  let made=sprites.get(colour);
  if(!made){
    made=document.createElement('canvas');
    made.width=made.height=256;
    const g=made.getContext('2d')!,light=g.createRadialGradient(128,128,0,128,128,128);
    for(let i=0;i<=20;i++)light.addColorStop(i/20,`rgba(${colour},${(1-i/20)**2.2*Math.exp(-i*.13)})`);
    g.fillStyle=light;g.fillRect(0,0,256,256);
    sprites.set(colour,made);
  }
  return made;
}
function shine(g:CanvasRenderingContext2D,colour:string,{x,y}:Spot,radius:number,light:number,height=radius){
  if(light<=0)return;
  g.globalAlpha=clamp(light);
  g.drawImage(soft(colour),x-radius,y-height,radius*2,height*2);
  g.globalAlpha=1;
}

const TRAIL=.8;
/**
 * The one orange light of the welcome. It keeps the middle, and space moves around it: it only travels when the person
 * is asked for something, slowly, and rests on the answer Enter takes.
 */
export class GuideLight {
  x=0;
  y=0;
  size=.4;
  toSize=1;
  lit=0;
  toLit=0;
  /** How quickly it comes out and goes. */
  pace=4;
  private trail:(Spot&{at:number})[]=[];
  private way?:{from:Spot;to:()=>Spot;ms:number;gone:number;ease:Ease;there:()=>void};
  private stay?:()=>Spot;

  /** Goes there in that time and then stays with the place, also when it moves. */
  go(to:()=>Spot,ms:number,ease=calm){
    return new Promise<void>(there=>{this.way={from:{x:this.x,y:this.y},to,ms:Math.max(1,ms),gone:0,ease,there};});
  }
  /** Stays with a place that may move away under it, such as the answer pointed at. */
  rest(at:()=>Spot){this.way=undefined;this.stay=at}
  /** Is there at once, without a way behind it. */
  put({x,y}:Spot){this.x=x;this.y=y;this.trail=[];this.way=this.stay=undefined}

  tick(dt:number,time:number){
    this.lit=follow(this.lit,this.toLit,this.pace,dt);
    this.size=follow(this.size,this.toSize,5,dt);
    if(this.way){
      const {from,to,ms,ease,there}=this.way,u=clamp((this.way.gone+=dt*1000)/ms),k=ease(u),end=to();
      this.x=from.x+(end.x-from.x)*k;this.y=from.y+(end.y-from.y)*k;
      if(u===1){this.rest(to);there();}
    }else if(this.stay){
      const at=this.stay();
      this.x=follow(this.x,at.x,8,dt);this.y=follow(this.y,at.y,8,dt);
    }
    this.trail.push({x:this.x,y:this.y,at:time});
    while(time-this.trail[0]!.at>TRAIL)this.trail.shift();
  }
  draw(g:CanvasRenderingContext2D,time:number,unit:number){
    const {lit,trail}=this,scale=Math.max(.8,unit)*this.size;
    if(lit<.01)return;
    for(const [width,colour,light] of [[20,'255,120,52',.05],[7,'255,150,84',.16],[2.4,'255,206,164',.95]] as const)for(let i=2;i<trail.length;i++){
      const [a,b,c]=[trail[i-2]!,trail[i-1]!,trail[i]!],k=i/trail.length,alpha=light*.55*k*k*(1-(time-c.at)/TRAIL)*lit;
      if(alpha<.004||Math.hypot(c.x-b.x,c.y-b.y)<.3)continue;
      g.strokeStyle=`rgba(${colour},${alpha})`;g.lineWidth=Math.max(.6,width*scale*k);
      g.beginPath();g.moveTo((a.x+b.x)/2,(a.y+b.y)/2);g.quadraticCurveTo(b.x,b.y,(b.x+c.x)/2,(b.y+c.y)/2);g.stroke();
    }
    const beat=lit*(.94+.06*Math.sin(time*2.2));
    shine(g,'255,122,54',this,300*scale,.5*beat);
    shine(g,'255,178,120',this,70*scale,.9*beat);
    shine(g,'255,150,90',this,260*scale,.4*beat,7*scale);
    g.fillStyle=`rgba(255,246,236,${beat})`;
    g.beginPath();g.arc(this.x,this.y,4.6*scale,0,7);g.fill();
  }
}

/** Something found in space, an AI or a folder: a star with a word beside it. `across` and `down` are shares of the screen. */
export type Sun={across:number;down:number;deep:number;size:number;colour:string;on:boolean;light:number;leaving?:boolean;
  /** The word stands under it, or beside it on the side that has room. */
  under?:boolean;
  /** The next one with this is joined to it by a line. */
  joined?:boolean;
  element?:HTMLElement};
export const sun=(across:number,down:number,deep:number,size:number,more:Partial<Sun>={}):Sun=>
  ({across,down,deep,size,colour:'255,226,196',on:true,light:0,...more});

/** Draws a star and puts its word beside it. */
export function drawSun(g:CanvasRenderingContext2D,star:Sun,at:Spot,dt:number,unit:number){
  star.light=follow(star.light,star.leaving?0:star.on?1:.16,star.leaving?3:5,dt);
  const scale=Math.max(.75,unit)*star.size,{element,light}=star;
  shine(g,star.colour,at,120*scale,.55*light);
  shine(g,'255,250,244',at,26*scale,light);
  shine(g,star.colour,at,170*scale,.42*light,5*scale);
  if(!element)return;
  const wide=element.offsetWidth,high=element.offsetHeight,x=star.under?at.x-wide/2:star.across>.5?at.x-wide:at.x;
  element.style.transform=`translate(${x.toFixed(1)}px,${(star.under?at.y+14*Math.max(.75,unit):at.y-high/2).toFixed(1)}px)`;
}
/** The line from one star to the next, as far as it has been drawn. */
export function drawLine(g:CanvasRenderingContext2D,from:Spot,to:Spot,part:number,light:number,unit:number){
  const k=smooth(clamp(part)),colour=g.createLinearGradient(from.x,from.y,to.x,to.y);
  if(!k)return;
  colour.addColorStop(0,`rgba(255,196,150,${.75*light})`);colour.addColorStop(1,`rgba(255,196,150,${.25*light})`);
  g.strokeStyle=colour;g.lineWidth=1.3*Math.max(1,unit);
  g.beginPath();g.moveTo(from.x,from.y);g.lineTo(from.x+(to.x-from.x)*k,from.y+(to.y-from.y)*k);g.stroke();
}
/** One ring of light going out from a place. */
export function drawRing(g:CanvasRenderingContext2D,{x,y}:Spot,radius:number,light:number,unit:number){
  for(const [width,alpha] of [[90,.035],[34,.06],[2.2,.3]] as const){
    g.strokeStyle=`rgba(255,186,134,${alpha*light})`;g.lineWidth=width*Math.max(.8,unit);
    g.beginPath();g.arc(x,y,Math.max(1,radius),0,7);g.stroke();
  }
}
const CLOUDS=[['70,86,170',-.62,.34,1.5],['120,70,140',.7,-.3,1.35],['40,96,130',.1,.62,1.6],['150,84,60',-.35,-.6,1.1],['60,70,160',.55,.5,1.3]] as const;
/** Faint colour far behind everything, passed as slowly as the stars go by. */
export function drawClouds(g:CanvasRenderingContext2D,width:number,height:number,{far,look}:{far:number;look:[number,number]},filled:number){
  CLOUDS.forEach(([colour,x,y,size],i)=>{
    const u=(far*2+i/CLOUDS.length)%1,near=.55+u*1.3;
    shine(g,colour,{x:width/2+x*width*.62*near-look[0]*width*near,y:height/2+y*height*.62*near-look[1]*height*near},height*size*near*.8,Math.sin(u*Math.PI)*.15*(.35+.65*filled));
  });
}
