import {clamp,glow,seeded,tinted,type Sprite} from './light.ts';
import {DOTS,type Point} from './points.ts';
import {grain,loudAt,mix,paint,plain,smooth,spread,type Playing,type Rgb,type Shape,type SoundBody,type Spot} from './sound-body.ts';

const TAU=Math.PI*2,HOT:Rgb=[255,250,236],COLD:Rgb=[96,130,255];
type Spark={x:number;y:number;part:number;light:number;size:number;phase:number;colour:string};

/** A sound effect: threads of light thrown out from one point, and every new noise runs out along them. */
export class Burst implements SoundBody {
  private readonly sparks:Spark[];
  private readonly level:number[];
  private readonly seconds:number;
  private readonly lead:number;
  private readonly middle:Sprite;
  private readonly haze:Sprite;
  constructor({peaks,seconds,seed}:Shape,colour:Rgb){
    const random=seeded(seed),soft=smooth(peaks,2),top=Math.max(...soft)||1;
    this.level=soft.map(value=>(value/top)**.7);this.seconds=seconds;this.lead=random()*6;
    this.middle=tinted(plain(colour),.85);this.haze=tinted(plain(mix(colour,COLD,.5)),.3);
    const threads=Array.from({length:74},()=>({angle:random()*TAU,reach:.45+.55*random()**.7,bend:(random()-.5)*.5,light:.35+.65*random()}));
    this.sparks=Array.from({length:6500},()=>{
      const thread=threads[Math.floor(random()*threads.length)]!,part=random()**.62,away=part*thread.reach;
      const angle=thread.angle+thread.bend*part*part+spread(random)*.02/(.25+away),knot=.5+.5*Math.sin(part*19+thread.angle*5),shell=Math.exp(-(((part-.86)/.1)**2));
      return {x:Math.cos(angle)*away,y:Math.sin(angle)*away,part,light:thread.light*(.16+.34*knot+.75*shell)*(.3+.7*random()),size:.42+random()**5*2,phase:random()*TAU,
        colour:paint(mix(mix(HOT,colour,clamp(part*1.7)),COLD,clamp(part*1.5-.75)*.8))};
    });
  }
  private loud(at:number){return at<0||at>this.seconds?0:loudAt(this.level,at/this.seconds)}
  draw(g:CanvasRenderingContext2D,spot:Spot,light:number,time:number,playing?:Playing){
    const {x,y,scale}=spot,at=playing?.at??(time+this.lead)%(this.seconds+2.4),now=this.loud(at),radius=92*scale*(1+.05*now),dot=grain(spot);
    g.globalAlpha=light*.4;glow(g,this.haze,x,y,radius*1.15);
    for(let i=0,many=Math.min(this.sparks.length,Math.round(900+scale*1500));i<many;i++){
      const p=this.sparks[i]!,lit=this.loud(at-p.part*.75),size=p.size*dot*(1+.5*lit);
      g.globalAlpha=clamp(light*p.light*(.5+.12*Math.sin(time*1.4+p.phase)+1.5*lit));g.fillStyle=p.colour;
      g.fillRect(x+p.x*radius-size/2,y+p.y*radius-size/2,size,size);
    }
    g.globalAlpha=light*(.5+.5*now);glow(g,this.middle,x,y,radius*(.09+.26*now));
  }
  points({x,y,scale}:Spot){return this.sparks.slice(0,DOTS).map((p):Point=>[x+p.x*92*scale,y+p.y*92*scale,p.colour])}
  place(width:number,height:number,under:boolean){return {x:width/2,y:height*(under?.45:.4),scale:height*(under?.26:.33)/92,unit:height/1080}}
}
