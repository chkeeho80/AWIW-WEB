import {clamp,glow,seeded,tinted,type Sprite} from './light.ts';
import {DOTS,type Point} from './points.ts';
import {grain,loudAt,mix,paint,plain,smooth,spread,type Playing,type Rgb,type Shape,type SoundBody,type Spot} from './sound-body.ts';

const TAU=Math.PI*2,WARM:Rgb=[255,236,214],WHITE:Rgb=[255,255,255];
const TINTS:[Rgb,Rgb][]=[[[226,160,255],[126,108,255]],[[255,150,206],[150,96,255]],[[150,196,255],[108,92,240]],[[255,176,160],[214,92,214]]];
type Star={angle:number;away:number;part:number;lift:number;size:number;light:number;colour:string;phase:number};
type Cloud={angle:number;away:number;part:number;light:number;size:number;sprite:Sprite};

/** Music: a galaxy. The song starts in the middle and winds outward; where it is loud, more stars gather. */
export class SongGalaxy implements SoundBody {
  private readonly stars:Star[]=[];
  private readonly clouds:Cloud[];
  private readonly turns:number;
  private readonly tilt:number;
  private readonly roll:number;
  private readonly spin:number;
  private readonly size:number;
  private readonly core:Sprite;
  private readonly haze:Sprite;
  constructor({peaks,seconds,seed}:Shape){
    const random=seeded(seed),[inner,outer]=TINTS[seed%TINTS.length]!,soft=smooth(peaks,2);
    // Quiet and loud are told apart within the song itself.
    const sorted=[...soft].sort((a,b)=>a-b),low=sorted[Math.floor(sorted.length*.06)]!,high=sorted[Math.floor(sorted.length*.96)]!;
    const level=soft.map(value=>clamp((value-low)/(high-low||1)));
    this.turns=clamp(.7+seconds/130,.95,2.6);
    this.size=clamp(.76+seconds/900,.76,1.05);
    this.tilt=.42+random()*.2;this.roll=(random()-.5)*.8;this.spin=random()*TAU;
    this.core=tinted(plain(WARM),.85);this.haze=tinted(plain(mix(inner,outer,.5)),.42);
    while(this.stars.length<15000){
      const part=random()**.86,loud=loudAt(level,part);
      if(random()>.13+.87*loud**1.5)continue;
      // Two arms, the song and a fainter echo of it on the other side, and a thin field of stars between them.
      const away=this.away(part),field=random()<.13,echo=random()<.32,wide=field?.13:(.014+.042*loud)*(.5+away);
      const colour=mix(mix(WARM,inner,clamp(away*2.1)),outer,clamp(away*1.3-.4));
      this.stars.push({part,angle:part*this.turns*TAU+(echo?Math.PI:0)+spread(random)*wide*.8/Math.max(.22,away),away:Math.max(.01,away+spread(random)*wide),
        lift:spread(random)*.02*(1.2-away),size:.42+random()**5*2,light:(field?.3:echo?.5:1)*(.3+.7*random()),
        colour:paint(mix(colour,WHITE,.12+random()**3*.6)),phase:random()*TAU});
    }
    const haze=[inner,mix(inner,outer,.6),outer].map(colour=>tinted(plain(colour),.5));
    this.clouds=Array.from({length:150},(_,i)=>{
      const part=(i+random())/150,loud=loudAt(level,part),away=this.away(part);
      return {part,angle:part*this.turns*TAU+spread(random)*.05,away:away+spread(random)*.015,light:.05+.3*loud**1.6,
        size:.05+.09*loud*(.6+away*.6),sprite:haze[Math.min(2,Math.floor(away*3))]!};
    });
  }
  private away(part:number){return .13+.87*part**.8}
  private radius(scale:number){return 112*scale*this.size}
  private turned(time:number){return this.spin-time*.07}
  private at(angle:number,away:number,lift:number,radius:number):[number,number]{
    const x=Math.cos(angle)*away*radius,y=(Math.sin(angle)*away*this.tilt+lift)*radius,cos=Math.cos(this.roll),sin=Math.sin(this.roll);
    return [x*cos-y*sin,x*sin+y*cos];
  }
  draw(g:CanvasRenderingContext2D,spot:Spot,light:number,time:number,playing?:Playing){
    const {x,y,scale}=spot,radius=this.radius(scale),turn=this.turned(time),many=Math.min(this.stars.length,Math.round(1500+scale*2900)),dot=grain(spot);
    g.globalAlpha=light*.34;glow(g,this.haze,x,y,radius*1.2,radius*1.2*(.4+this.tilt*.6));
    for(const cloud of this.clouds){
      const [dx,dy]=this.at(cloud.angle+turn,cloud.away,0,radius);
      g.globalAlpha=clamp(light*cloud.light*(playing?cloud.part<playing.part?1.15:.3:.8));
      glow(g,cloud.sprite,x+dx,y+dy,radius*cloud.size,radius*cloud.size*(.5+this.tilt*.5));
    }
    for(let i=0;i<many;i++){
      const star=this.stars[i]!,[dx,dy]=this.at(star.angle+turn,star.away,star.lift,radius);
      let shine=star.light*(.74+.26*Math.sin(time*1.6+star.phase)),size=star.size*dot;
      if(playing){
        // What has been heard is lit; the last moments of it flare.
        const since=playing.part-star.part;
        shine*=since>0?1.1:.3;
        if(since>0&&since<.035){const flare=1-since/.035;shine+=1.3*flare;size*=1+.5*flare*playing.loud;}
      }
      g.globalAlpha=clamp(light*shine);g.fillStyle=star.colour;g.fillRect(x+dx-size/2,y+dy-size/2,size,size);
    }
    const beat=playing?.loud??.4+.15*Math.sin(time*.9+this.spin);
    g.globalAlpha=light*.9;glow(g,this.core,x,y,radius*(.09+.035*beat));
    g.globalAlpha=light*.5;glow(g,this.core,x,y,radius*(.26+.1*beat),radius*(.15+.06*beat));
    if(playing){
      const [dx,dy]=this.at(playing.part*this.turns*TAU+turn,this.away(playing.part),0,radius);
      g.globalAlpha=light;glow(g,this.core,x+dx,y+dy,(8+13*playing.loud)*Math.max(1,scale*.42));
    }
  }
  points({x,y,scale}:Spot,time:number){
    const radius=this.radius(scale),turn=this.turned(time);
    return this.stars.slice(0,DOTS).map((star):Point=>{
      const [dx,dy]=this.at(star.angle+turn,star.away,star.lift,radius);
      return [x+dx,y+dy,star.colour];
    });
  }
  place(width:number,height:number,under:boolean){return {x:width/2,y:height*(under?.45:.385),scale:height*(under?.4:.46)/112,unit:height/1080}}
  partAt(x:number,y:number,spot:Spot,time:number){
    const radius=this.radius(spot.scale),turn=this.turned(time);
    let part=0,near=Infinity;
    for(let i=0;i<=500;i++){
      const [dx,dy]=this.at(i/500*this.turns*TAU+turn,this.away(i/500),0,radius),far=Math.hypot(spot.x+dx-x,spot.y+dy-y);
      if(far<near){near=far;part=i/500;}
    }
    return near<radius*.16?part:undefined;
  }
}
