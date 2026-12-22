import {clamp,ease,gauss,glow,tinted,type Lights,type Sprite} from './light.ts';
import type {HomeKind} from '../../data/home.ts';
import type {Point} from './points.ts';

type GalaxyKind=HomeKind|'auto';
// Each kind spins its own colours. "AI decides" starts in plain starlight and takes on those of the kind the AI picks.
const PALETTES:Record<GalaxyKind,{inner:[string,number][];outer:[string,number][]}>={
  auto:{inner:[['235,240,255',.9],['200,210,255',.85]],outer:[['130,160,255',.85],['180,140,255',.8],['255,178,110',.8]]},
  image:{inner:[['212,242,90',.9],['235,240,255',.9]],outer:[['130,160,255',.85],['180,140,255',.8],['255,120,150',.8]]},
  video:{inner:[['255,190,110',.92],['255,236,200',.9]],outer:[['255,112,88',.85],['214,90,170',.8],['255,160,80',.8]]},
  music:{inner:[['214,150,255',.92],['240,225,255',.9]],outer:[['255,120,200',.85],['120,110,255',.85],['170,120,255',.8]]},
  sfx:{inner:[['110,240,220',.92],['220,255,248',.9]],outer:[['80,170,255',.85],['150,255,170',.8],['70,210,230',.8]]},
  voice:{inner:[['255,196,176',.92],['255,240,232',.9]],outer:[['255,140,170',.85],['255,212,140',.8],['240,120,130',.8]]},
};
const COUNT=2400,ARMS=3,TILT=.46,TURN=-.22;
const GATHER=1500,CONDENSE=2000,RECOLOUR=1400,DISSOLVE=700;
type Colours={inner:Sprite[];outer:Sprite[];glow:number[]};
type Particle={from:readonly number[];r:number;angle:number;speed:number;part:'core'|'inner'|'outer';colour:number;size:number;phase:number;
  twinkle:number;delay:number;to?:Point};

/**
 * The small spiral galaxy that turns while a result is made. Its particles rise from the sentence that was typed,
 * and at the end fall into the points of the finished result.
 */
export class Galaxy {
  private frame=0;
  private readonly start=performance.now();
  private colours:Colours;
  private before?:Colours;
  private recolouredAt=0;
  private condenseAt=0;
  private dissolveAt=0;
  private landed?:()=>void;
  private readonly particles:Particle[];
  private readonly x:number;
  private readonly y:number;
  private readonly radius:number;
  private readonly made=new Map<GalaxyKind,Colours>();

  private readonly g:CanvasRenderingContext2D;
  private readonly lights:Lights;
  private readonly gone:()=>void;
  constructor(g:CanvasRenderingContext2D,width:number,height:number,from:readonly (readonly number[])[],
    kind:GalaxyKind,lights:Lights,gone:()=>void){
    this.g=g;this.lights=lights;this.gone=gone;
    this.x=width/2;this.y=height*.52;this.radius=Math.min(width,height)*.34;
    this.colours=this.coloursOf(kind);
    this.particles=Array.from({length:COUNT},(_,i)=>{
      const u=Math.pow(Math.random(),1.7),r=8+u*this.radius,part=u<.1?'core':u<.42?'inner':'outer',big=part==='core'?7:4;
      return {from:from[i*7%from.length]!,r,part,delay:Math.random()*.4,speed:.5+.07/Math.sqrt(.12+u),
        angle:(i%ARMS)*2*Math.PI/ARMS+Math.log(1+r/30)*2.3+gauss()*(.12+u*.38),
        colour:part==='inner'?(Math.random()<.75?0:1):Math.floor(Math.random()*3),
        size:(big+Math.random()*(part==='core'?7:5))*Math.max(.8,height/1080),phase:Math.random()*6.3,twinkle:Math.random()*2.5+.8};
    });
    this.frame=requestAnimationFrame(this.draw);
  }
  /** Falls into the points, one particle each; `landed` is called when they are all there. */
  condense(points:Point[],landed:()=>void){
    const to=points.length?points:[[this.x,this.y,'white'] as Point];
    this.particles.forEach((p,i)=>{p.to=to[i]});
    this.landed=landed;
    this.condenseAt=Math.max(performance.now(),this.start+GATHER);
  }
  dissolve(){this.dissolveAt=performance.now()}
  recolour(kind:GalaxyKind){
    const next=this.coloursOf(kind);
    if(next===this.colours)return;
    this.before=this.colours;this.colours=next;this.recolouredAt=performance.now();
  }
  stop(){cancelAnimationFrame(this.frame);this.g.clearRect(0,0,this.g.canvas.width,this.g.canvas.height)}

  private coloursOf(kind:GalaxyKind){
    let made=this.made.get(kind);
    if(!made){
      const {inner,outer}=PALETTES[kind],middle=kind==='auto'?'225,230,255':this.lights.kind[kind].rgb;
      made={inner:inner.map(c=>tinted(...c)),outer:outer.map(c=>tinted(...c)),glow:middle.split(',').map(Number)};
      this.made.set(kind,made);
    }
    return made;
  }
  /** Where a particle is on its arm. */
  private orbit(p:Particle,seconds:number):[number,number]{
    const angle=p.angle+seconds*p.speed,x=Math.cos(angle)*p.r,y=Math.sin(angle)*p.r*TILT;
    return [this.x+x*Math.cos(TURN)-y*Math.sin(TURN),this.y+x*Math.sin(TURN)+y*Math.cos(TURN)];
  }
  private middle(seconds:number,mix:number,alpha:number){
    const {g,x,y,radius,before}=this,colour=this.colours.glow.map((v,i)=>Math.round(before?before.glow[i]!+(v-before.glow[i]!)*mix:v));
    const light=g.createRadialGradient(0,0,0,0,0,radius*.55*(1+Math.sin(seconds*1.8)*.08));
    light.addColorStop(0,`rgba(255,240,200,${.55*alpha})`);
    light.addColorStop(.25,`rgba(${colour},${.16*alpha})`);
    light.addColorStop(1,'rgba(0,0,0,0)');
    g.globalAlpha=1;g.fillStyle=light;
    g.save();g.translate(x,y);g.rotate(TURN);g.scale(1,TILT*1.4);g.fillRect(-radius,-radius,radius*2,radius*2);g.restore();
  }
  private draw=(now:number)=>{
    const {g}=this,age=now-this.start,seconds=age/1000,falling=this.condenseAt?now-this.condenseAt:-1;
    const fade=this.dissolveAt?clamp(1-(now-this.dissolveAt)/DISSOLVE):1;
    const light=Math.min(1,age/GATHER)*(falling>0?clamp(1-falling/CONDENSE*1.6):1)*fade;
    const mix=this.before?Math.min(1,(now-this.recolouredAt)/RECOLOUR):1;
    g.clearRect(0,0,g.canvas.width,g.canvas.height);
    g.globalCompositeOperation='lighter';
    this.middle(seconds,mix,light);
    if(mix>=1)this.before=undefined;
    const pixels:[number,number,string,number][]=[];
    for(const p of this.particles){
      let [x,y]=this.orbit(p,seconds),k=0;
      if(age<GATHER){
        const q=ease(clamp((age/GATHER-p.delay*.6)/(1-p.delay*.6))),swing=Math.sin(q*Math.PI)*80,[fromX,fromY]=p.from as [number,number];
        x=fromX+(x-fromX)*q+Math.cos(p.angle)*swing;
        y=fromY+(y-fromY)*q+Math.sin(p.angle)*swing*.5;
      }else if(falling>=0){
        if(!p.to)continue;
        k=ease(clamp((falling/CONDENSE-p.delay)/(1-p.delay)));
        const spin=(1-k)**3*.135,dx=p.to[0]-x,dy=p.to[1]-y;
        x+=dx*k-dy*spin;y+=dy*k+dx*spin;
        if(k>.55){pixels.push([x,y,p.to[2],k]);continue;}
      }
      const twinkle=.55+.45*Math.sin(seconds*p.twinkle+p.phase),size=p.size*(1-k*.7)*(.7+.3*twinkle)/2;
      const alpha=((p.part==='core'?.9:.65)*twinkle*Math.max(0,1-k*1.4)+.08)*(this.dissolveAt?light:1);
      if(p.part==='core'){g.globalAlpha=alpha;glow(g,this.lights.star.core,x,y,size);continue;}
      if(this.before){g.globalAlpha=alpha*(1-mix);glow(g,this.before[p.part][p.colour]!,x,y,size);}
      g.globalAlpha=alpha*(this.before?mix:1);glow(g,this.colours[p.part][p.colour]!,x,y,size);
    }
    g.globalCompositeOperation='source-over';
    for(const [x,y,colour,k] of pixels){
      const size=1.6+(k-.55)*6;
      g.globalAlpha=Math.min(1,(k-.55)*3);g.fillStyle=colour;g.fillRect(x-size/2,y-size/2,size,size);
    }
    g.globalAlpha=1;
    // The last picture of the galaxy stays under the result while that fades in.
    if(falling>CONDENSE+150){this.landed!();setTimeout(this.end,1100);return;}
    if(this.dissolveAt&&fade<=0){this.end();return;}
    this.frame=requestAnimationFrame(this.draw);
  };
  private end=()=>{this.stop();this.gone()};
}
