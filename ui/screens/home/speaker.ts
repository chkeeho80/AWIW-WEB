import {clamp,glow,seeded,tinted,type Sprite} from './light.ts';
import {DOTS,type Point} from './points.ts';
import {grain,loudAt,mix,paint,plain,smooth,spread,type Playing,type Rgb,type Shape,type SoundBody,type Spot} from './sound-body.ts';

const TAU=Math.PI*2,LIT:Rgb=[255,246,236],FAR:Rgb=[206,120,214],NIGHT:Rgb=[10,12,22];
const TINTS:Rgb[]=[[255,190,158],[255,206,142],[255,164,168]];
/** How fast words leave the lips, in sides of the face's picture a second, and the pause before they begin again in the sky. */
const SPEED=.55,PAUSE=1.2;
type Grain={x:number;y:number;light:number;size:number;colour:string};
type Dust=Grain&{phase:number;dot:string};

/** The points of a profile (`faces.ts`): x and y from the lips, and brightness. */
function unpack(face:string){
  const bytes=Uint8Array.from(atob(face),letter=>letter.charCodeAt(0)),count=bytes.length/5,places=new Int16Array(bytes.buffer,0,count*2);
  return Array.from({length:count},(_,i)=>[places[i*2]!/16384,places[i*2+1]!/16384,bytes[count*4+i]!/255] as const);
}
/** A voice: somebody's profile that shows only where the light catches it, and what they say going out from the lips. */
export class Speaker implements SoundBody {
  private readonly face:Dust[];
  private readonly words:(Grain&{away:number})[]=[];
  private readonly peaks:number[];
  private readonly seconds:number;
  private readonly side:1|-1;
  private readonly lead:number;
  private readonly lips:Sprite;
  constructor({peaks,seconds,seed}:Shape,face:string){
    const random=seeded(seed),tint=TINTS[seed%TINTS.length]!;
    this.peaks=smooth(peaks,1);this.seconds=seconds;this.side=seed%2?-1:1;this.lead=random()*seconds;this.lips=tinted(plain(tint),.85);
    this.face=unpack(face).map(([x,y,light])=>{
      const colour=mix(tint,LIT,clamp(light*.95-random()*.6));
      return {x,y,light:light*(.55+.45*random()),size:.42+random()**5*1.4,phase:random()*TAU,colour:paint(colour),dot:paint(mix(NIGHT,colour,light**1.6))};
    });
    while(this.words.length<8000){
      const away=.03+random()**.75*1.25,angle=spread(random)*.24+.02;
      if(Math.abs(angle)>.7)continue;
      this.words.push({x:Math.cos(angle)*away,y:Math.sin(angle)*away,away:away+(random()-.5)*.01,size:.42+random()**5*1.8,
        light:(1-(angle/.75)**2)*(1-away/1.3)**1.1*(.3+.7*random()),colour:paint(mix(mix(LIT,tint,clamp(away*2)),FAR,clamp(away*1.3-.45)))});
    }
  }
  private lipsAt({x,y,scale}:Spot){const side=172*scale;return {x,y:y+side*.13,side}}
  private loud(at:number){
    const now=at%(this.seconds+PAUSE);
    return at<0||now>this.seconds?0:loudAt(this.peaks,now/this.seconds);
  }
  draw(g:CanvasRenderingContext2D,spot:Spot,light:number,time:number,playing?:Playing){
    const {x,y,side}=this.lipsAt(spot),{scale}=spot,toward=this.side*side,now=playing?.at??time*.8+this.lead,speaking=playing?.loud??this.loud(now);
    const dot=grain(spot)*.88,share=Math.min(1,.44+scale*.2),small=1+.75*clamp(1-scale/1.6);
    for(let i=0;i<this.face.length*share;i++){
      const p=this.face[i]!,size=p.size*dot;
      g.globalAlpha=clamp(light*small*p.light*(.86+.3*speaking+.16*Math.sin(time*1.3+p.phase)));g.fillStyle=p.colour;
      g.fillRect(x+p.x*toward-size/2,y+p.y*side-size/2,size,size);
    }
    // What was said a moment ago is a little farther away.
    for(let i=0;i<this.words.length*share;i++){
      const p=this.words[i]!,said=now-p.away/SPEED,loud=playing&&said<0?0:this.loud(said);
      const shine=p.light*small*loud**.9*(.16+.84*Math.max(0,Math.sin((p.away-now*SPEED)*62))**2)*(playing?4.4:2.8);
      if(shine<.02)continue;
      const size=p.size*dot*(1+.6*loud);
      g.globalAlpha=clamp(light*shine);g.fillStyle=p.colour;g.fillRect(x+p.x*toward-size/2,y+p.y*side-size/2,size,size);
    }
    g.globalAlpha=light*(.05+.45*speaking);glow(g,this.lips,x+toward*.012,y,side*(.03+.055*speaking));
  }
  points(spot:Spot){
    const {x,y,side}=this.lipsAt(spot);
    return this.face.slice(0,DOTS).map((p):Point=>[x+p.x*side*this.side,y+p.y*side,p.dot]);
  }
  place(width:number,height:number,under:boolean){return {x:width/2-this.side*height*.1,y:height*(under?.47:.4),scale:height*(under?.48:.68)/172,unit:height/1080}}
}
