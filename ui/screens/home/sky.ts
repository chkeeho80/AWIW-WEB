import type {SkyEntry} from '../../data/home.ts';
import {ROOM,STEP,drawFigure,figureAt,type DayFigure} from './day-figure.ts';
import {SkyEvents} from './events.ts';
import {bodyOf,loudnessOf,type Loudness} from './sounds.ts';
import type {SoundBody} from './sound-body.ts';
import {clamp,glow,hash,isSound,seeded,type Lights,type Sprite,type Starlight} from './light.ts';
import type {Memory} from './memory.ts';
import {Origin} from './origin.ts';
import type {WholeGalaxy} from './whole-galaxy.ts';
import {starFriend} from '../../parts/star/friend.ts';

type Placed=SkyEntry&{day:string;place:number};
/** A result and its place in the sky, counted from the newest. `free` is where it floats, in heights of the screen, when it is in no figure. x and y are around the middle of the screen, z is how far away it is. */
export type Item=Placed&{free:{x:number;y:number};x:number;y:number;z:number;twinkle:number;sprite:Sprite;joined?:boolean;
  element?:HTMLElement;seen:{x:number;y:number;radius:number;opacity:number;scale:number;unit:number};
  /** A sound: how loud it is, once read, and what it looks like while it is in sight. */
  loudness?:Loudness;reading?:boolean;body?:SoundBody;lit:number;hover:number};
type Star={x:number;y:number;z:number;size:number;colour:string;glow:Starlight;phase:number;speed:number};
type Glint={star:Star;from:number;life:number;size:number};
type Parts={canvas:HTMLCanvasElement;stage:HTMLElement;front:HTMLElement;items:HTMLElement;marks:HTMLElement;when:HTMLElement};
type Hooks={lights:Lights;signal:AbortSignal;resized:(unit:number)=>void;/** The eye is, or will come to rest, at this place: what lies around it is needed. */
  near:(place:number)=>void;
  /** What to call the time at a place while flying past too fast to see the results. */
  when:(place:number)=>string;remember:()=>boolean;forgotten:()=>void;
  /** The whole galaxy may rise by itself now: nobody is writing or looking at something. */
  mayRise:()=>boolean};
type Spot={x:number;y:number;z:number;k:number;turnedX:number;turnedY:number};

const DEPTH=9000;
// The fastest the stars pass, in their own depth a frame; faster than this they would only flicker.
const FASTEST=240;
// A sky with fewer results than this has no far end to find.
const DEEP=12;
// Star colours by temperature, like a real night sky: mostly white, some blue, a fair share of yellow and orange, and
// a few red ones. Kept soft so none of it reads as a warning colour.
const TEMPERATURES:[number,string,Starlight][]=[[.12,'rgb(205,216,255)','blue'],[.62,'rgb(238,241,255)','white'],
  [.78,'rgb(255,240,212)','core'],[.93,'rgb(255,208,160)','orange'],[1,'rgb(255,171,150)','red']];
// They fill a disc so the slowly turning sky never shows an empty corner.
function makeStars():Star[]{
  const random=seeded(7);
  return Array.from({length:4400},()=>{
    const angle=random()*Math.PI*2,away=3200*Math.sqrt(random()),x=Math.cos(angle)*away,y=Math.sin(angle)*away*.9,z=random()*DEPTH,size=random()*1.3+.3;
    const roll=random(),[,colour,light]=TEMPERATURES.find(([to])=>roll<to)!;
    return {x,y,z,size,colour,glow:light,phase:random()*6.3,speed:.6+random()*2};
  });
}

/**
 * The sky behind Home: stars, the results waiting among them, and the travel through both. Scrolling moves the eye
 * forward; newer results are near, older ones wait far away as stars. Nothing on screen says so; it is found by
 * scrolling. Scrolling on without a rest goes faster and faster, until the days fly by and only the stars and the month
 * are left; the oldest result waits at the end. Only the results around the eye are here. They are ordinary elements the screen renders; every frame the sky puts them in their place.
 */
export class Sky {
  items:Item[]=[];
  /** How many results there are in all. */
  total=0;
  memory?:Memory;
  /** A result is being made: the question stays up, travel waits and the results step back. */
  busy=false;
  /** Something lies over the sky. */
  covered=false;
  /** The sound that is open: its player draws it, and the sky falls quiet around it. */
  heard?:Item;
  /** All of it seen from outside, on its one night. */
  whole?:WholeGalaxy;
  /** The question has moved up out of the middle. */
  up=false;
  width=1;
  height=1;
  readonly events:SkyEvents;
  private g:CanvasRenderingContext2D;
  private stars=makeStars();
  private glints:Glint[]=[];
  private frame=0;
  private last=0;
  private eye=0;
  private eyeTo=0;
  private shift=0;
  private still=0;
  private moving=0;
  private heading=0;
  private rolled=0;
  /** Steps of the wheel without a rest; they give the speed. */
  private charge=0;
  /** How fast the stars pass now, and how far they have. */
  private flow=0;
  private flown=0;
  private warp=0;
  private readonly origin=new Origin();
  private figures:DayFigure[]=[];
  /** The figure the eye is standing before. */
  private facing?:DayFigure;
  private dim=1;
  private question=1;
  private quiet=0;
  /** The star came out to talk: the right side is its own. */
  private beside=0;
  private reading=0;
  private readonly observer=new ResizeObserver(()=>this.resize());

  private readonly parts:Parts;
  private readonly hooks:Hooks;
  constructor(parts:Parts,hooks:Hooks){
    this.parts=parts;this.hooks=hooks;
    this.g=parts.canvas.getContext('2d')!;
    this.events=new SkyEvents(hooks.remember);
    this.resize();
    this.observer.observe(parts.stage);
    this.frame=requestAnimationFrame(this.draw);
  }
  stop(){cancelAnimationFrame(this.frame);this.observer.disconnect()}

  private get unit(){return this.height/1080}
  private get gap(){return this.height*.28}
  private get start(){return this.height*.56}
  private get deep(){return this.total>=DEEP}
  /** As far as the eye goes: just before the oldest result, which stands alone in the middle. */
  private get end(){return Math.max(0,this.depth(this.total-1)-this.height*(this.deep?.66:.18))}
  /** Everything but the oldest result fades as the eye comes to the end. */
  private get others(){return this.deep?clamp((this.end-this.eye)/(this.height*.5)):1}
  private get atEnd(){return this.deep&&this.end-this.eye<this.height*.04}
  /** How deep a place lies. A figure has free room in front of it. */
  private depth(place:number){return this.start+place*this.gap+this.figures.filter(({from})=>from<=place).length*ROOM*this.height}
  private placeAt(eye:number){
    let ahead=eye-this.start+this.height*.66;
    for(const {from} of this.figures){
      if(ahead<=from*this.gap)break;
      ahead=Math.max(from*this.gap,ahead-ROOM*this.height);
    }
    return clamp(Math.round(ahead/this.gap),0,Math.max(0,this.total-1));
  }
  /** The figure a result belongs to and which of its stars it is, the first made first. */
  private starOf(place:number){
    const figure=this.figures.find(({from,spots})=>place>=from&&place<from+spots.length);
    return figure&&{figure,star:figure.from+figure.spots.length-1-place};
  }
  /** The days that stand as constellations. */
  setFigures(figures:DayFigure[]){this.figures=figures.filter(({from,spots})=>from+spots.length<this.total);this.stand()}

  // The app zooms the page on large screens (html zoom 1.5 at 4K): a bounding box comes back multiplied by that zoom
  // while drawing and CSS positions use the page's own pixels, so the sky is sized from clientWidth.
  private resize(){
    const {stage}=this.parts,before=this.height,zoom=stage.getBoundingClientRect().width/stage.clientWidth||1;
    this.width=Math.max(1,stage.clientWidth);this.height=Math.max(1,stage.clientHeight);
    this.sizeCanvas(this.g,Math.min(2,devicePixelRatio*zoom));
    this.hooks.resized(this.unit);
    this.eye*=this.height/before;this.eyeTo*=this.height/before;
    this.stand();
  }
  private sizeCanvas(g:CanvasRenderingContext2D,density:number){
    g.canvas.width=this.width*density;g.canvas.height=this.height*density;
    g.setTransform(density,0,0,density,0,0);
  }
  /** A second canvas over the same stage. */
  layer(canvas:HTMLCanvasElement){
    const g=canvas.getContext('2d')!;
    this.sizeCanvas(g,this.g.getTransform().a);
    return g;
  }

  add(entries:Placed[]){
    const {star,kind}=this.hooks.lights,here=new Set(this.items.map(item=>item.assetId));
    for(const entry of entries){
      if(here.has(entry.assetId))continue;
      const i=entry.place,random=seeded(hash(entry.assetId)),angle=.6+i*2.39996+(random()-.5)*.5,away=.28+random()*.34;
      this.items.push({...entry,free:{x:Math.cos(angle)*away*1.25,y:Math.sin(angle)*away*.8},x:0,y:0,z:0,twinkle:random()*6,
        sprite:isSound(entry.kind)?kind[entry.kind].sprite:entry.fromHome?star.lime:random()<.5?star.blue:star.white,
        seen:{x:0,y:0,radius:0,opacity:0,scale:0,unit:this.unit},lit:0,hover:0});
    }
    this.items.sort((a,b)=>a.place-b.place);
    this.stand();
  }
  /** Lets go of the results for which this is not true. */
  keep(wanted:(place:number)=>boolean){this.items=this.items.filter(item=>item===this.heard||wanted(item.place))}
  /** A finished result becomes the nearest star; the others make room behind it. */
  join(entry:SkyEntry&{day:string}){
    for(const other of this.items)other.place++;
    for(const figure of this.figures)figure.from++;
    this.total++;
    this.add([{...entry,place:0}]);
    this.shift=-this.gap;
    Object.assign(this.items[0]!,{free:{x:-.48,y:-.16},twinkle:1,joined:true});
    this.stand();
  }
  /** Puts every result in its place: in its day's figure, alone at the far end, or floating free but inside the screen when it comes nearest. */
  private stand(){
    const {height}=this,near=this.start/(height*.667),wide=this.width*.36*near,high=height*.34*near;
    for(const item of this.items){
      const own=this.starOf(item.place);
      item.z=this.depth(own?own.figure.from:item.place);
      if(own){
        const {x,y}=own.figure.spots[own.star]!,size=height*Math.min(1,this.width/height/1.35);
        item.x=x*size;item.y=y*size;item.z+=own.star*STEP*height;
      }else if(this.deep&&item.place===this.total-1)item.x=item.y=0;
      else{item.x=clamp(item.free.x*height,-wide,wide);item.y=clamp(item.free.y*height,-high,high);}
    }
  }
  travel(delta:number){
    if(!delta||this.origin.bursting)return;
    const time=performance.now()/1000,notches=Math.abs(delta)/100,rest=time-this.rolled;
    this.rolled=time;
    // Back from today, after a rest, there is only the outside.
    if((this.whole?.open||this.eye<1&&!this.eyeTo&&rest>.5)&&this.whole?.travel(delta,time))return;
    if(Math.sign(delta)!==this.heading){
      // Turning the other way brakes at once.
      if(this.warp>.05)this.eyeTo=this.eye;
      this.heading=Math.sign(delta);this.charge=0;
    }
    if(delta>0&&this.atEnd){
      this.origin.toward(notches,time);
      return;
    }
    this.charge=Math.max(0,this.charge-Math.max(0,rest-.5)*30)+notches;
    // Slow for the first dozen steps, then faster and faster. At full speed the whole sky takes about sixty steps.
    const faster=Math.min(Math.max(1,this.total/30),Math.exp(Math.max(0,this.charge-14)*.11));
    this.eyeTo=clamp(this.eyeTo+delta*1.5*this.unit*faster,0,this.end);
  }
  home(){this.eyeTo=0;this.whole?.back()}

  private project(x:number,y:number,z:number){
    const far=z-this.eye,k=this.height*.667/far;
    return far<=1?null:{x:this.width/2+x*k,y:this.height/2+y*k,k,far};
  }
  /** Where a star is now. The whole sky turns very slowly around the middle, one turn in about nine minutes. */
  private spot(star:Star,turn:number):Spot{
    const cos=Math.cos(turn),sin=Math.sin(turn),{unit}=this;
    let z=(star.z-this.flown)%DEPTH;
    if(z<=1)z+=DEPTH;
    const k=this.height*.667/unit/z,turnedX=(star.x*cos-star.y*sin)*unit,turnedY=(star.x*sin+star.y*cos)*unit;
    return {z,k,turnedX,turnedY,x:this.width/2+turnedX*k,y:this.height/2+turnedY*k};
  }

  private draw=(now:number)=>{
    this.frame=requestAnimationFrame(this.draw);
    const step=Math.min(50,now-(this.last||now))/16.7,{g,width,height,unit}=this,time=now/1000,turn=time*.012;
    this.last=now;
    if(document.hidden)return;
    if(this.origin.turned(time)){this.eye=this.eyeTo=0;this.charge=0;}
    const before=this.eye;
    this.eye+=(this.eyeTo-this.eye)*.075*step;
    const speed=this.eye-before,travelling=Math.abs(speed)>.25||Math.abs(this.eyeTo-this.eye)>6;
    this.still=travelling?0:this.still+step;
    this.moving+=((travelling?1:0)-this.moving)*(travelling?.12:.035)*step;
    this.shift-=this.shift*.06*step;
    this.dim+=((this.busy?.3:1)-this.dim)*.04*step;
    this.quiet+=(Number(!!this.heard&&this.covered)-this.quiet)*.1*step;
    this.beside+=(Number(starFriend.speaking)-this.beside)*.1*step;
    // The stars keep up with the eye as far as an eye can follow them.
    const {origin,whole}=this;
    if(whole){
      if(this.busy||this.covered)whole.back();
      else if(this.still>180&&this.eye<1&&!whole.open&&whole.due&&this.hooks.mayRise())whole.rise(time);
      whole.draw(time,step);
    }
    const outside=whole?.away??0,passing=FASTEST*Math.tanh(speed/unit/FASTEST)+origin.flow(time)-(whole?.speed??0)*280;
    this.flow+=(passing-this.flow)*(origin.bursting?.3:.5)*step;
    this.flown=(this.flown+this.flow*step)%DEPTH;
    this.warp+=(clamp((Math.abs(speed)/unit-90)/500)-this.warp)*.12*step;
    origin.at(this.atEnd,time,this.rolled,step);
    if(time-this.rolled>.12||Math.abs(this.eyeTo-this.eye)<this.gap*30)this.hooks.near(this.placeAt(this.eyeTo));
    const streak=Math.min(40,Math.abs(this.flow)*1.2),calm=streak<=1.5&&!origin.pull;
    g.clearRect(0,0,width,height);
    g.globalCompositeOperation='lighter';
    this.drawStars(time,turn,streak,this.flow);
    if(calm)this.drawGlints(time,turn,step);
    else this.glints=[];
    if(this.warp>.02){
      g.globalAlpha=.3*this.warp;glow(g,this.hooks.lights.star.blue,width/2,height/2,height*.9,height*.6);
      g.globalAlpha=.35*this.warp;glow(g,this.hooks.lights.star.white,width/2,height/2,height*.16);
    }
    const born=origin.born(time)*clamp(1-outside*12),{others}=this;
    this.drawFigures(born*(1-this.question)*(1-this.quiet)*this.dim);
    for(const item of this.items)this.drawItem(item,time,step,item.place===this.total-1?born:born*others);
    origin.draw(g,time,width,height,this.hooks.lights);
    this.events.draw(g,{time,width,height,unit,turn,lights:this.hooks.lights,calm:!outside&&!this.busy&&!this.covered&&!this.facing&&calm&&this.still>20,
      taken:(x,y)=>this.items.some(({seen})=>seen.opacity>.15&&Math.hypot(x-seen.x,y-seen.y)<seen.radius+height*.04)});
    if(this.memory&&!this.memory.draw(g,time,unit,this.dim*born,this.hooks.lights)){this.memory=undefined;this.hooks.forgotten();}
    g.globalAlpha=1;g.globalCompositeOperation='source-over';
    this.placeMarks();
    this.placeQuestion(step,born);
  };
  private drawStars(time:number,turn:number,streak:number,speed:number){
    const {g,width,height,unit}=this;
    for(const star of this.stars){
      const {x,y,z,k,turnedX,turnedY}=this.spot(star,turn);
      if(x<-20||x>width+20||y<-20||y>height+20)continue;
      const size=star.size*Math.min(3,k*2.2);
      g.globalAlpha=Math.min(1,(1-z/DEPTH)*1.6)*(.55+.45*Math.sin(time*star.speed+star.phase));
      if(streak>1.5){
        const back=height*.667/unit/Math.max(1,z+speed*streak*.6);
        g.strokeStyle=star.colour;g.lineWidth=Math.max(.5,size*.7);
        g.beginPath();g.moveTo(x,y);g.lineTo(width/2+turnedX*back,height/2+turnedY*back);g.stroke();
      }else{g.fillStyle=star.colour;g.fillRect(x-size/2,y-size/2,size,size);}
    }
  }
  /** Now and then a random far star swells into a faint halo and settles back. */
  private drawGlints(time:number,turn:number,step:number){
    const {g,width,height}=this,u=Math.max(.8,this.unit),{star:lights}=this.hooks.lights;
    if(this.glints.length<6&&Math.random()<.035*step)
      this.glints.push({star:this.stars[Math.floor(Math.random()*this.stars.length)]!,from:time,life:1.2+Math.random()*1.3,size:.7+Math.random()*.8});
    this.glints=this.glints.filter(glint=>time-glint.from<glint.life);
    for(const {star,from,life,size} of this.glints){
      const {x,y}=this.spot(star,turn),swell=Math.sin(Math.PI*(time-from)/life)**2;
      if(this.question>.3&&Math.abs(x-width/2)<width*.22&&Math.abs(y-height/2)<height*.14)continue;
      g.globalAlpha=.35*swell;glow(g,lights[star.glow],x,y,(10+22*swell)*size*u);
      g.globalAlpha=.9*swell;glow(g,lights.white,x,y,(3+6*swell)*size*u);
    }
  }
  private drawFigures(light:number){
    this.facing=undefined;
    for(const figure of this.figures){
      const far=(this.depth(figure.from)-this.eye)/this.height,n=figure.spots.length;
      if(far<1.1||far>4.4)continue;
      if(far<3.6&&this.eye>this.height*.3)this.facing=figure;
      const works=this.items.filter(({place})=>place>=figure.from&&place<figure.from+n).reverse();
      if(works.length===n)drawFigure(this.g,figure,works.map(({x,y,z})=>this.project(x,y,z+this.shift)!),works[0]!.day,far,light,this.height,this.hooks.lights);
    }
  }
  private drawItem(item:Item,time:number,step:number,born:number){
    const {g,width,height,unit}=this,{element,seen}=item,at=this.project(item.x,item.y,item.z+this.shift),passed=height*.11;
    if(!element)return;
    if(!at||at.far<passed){seen.opacity=0;element.style.opacity='0';element.style.pointerEvents='none';return;}
    const {x,y,k,far}=at,near=clamp((height*1.75-far)/(height*.55)),leaving=clamp((far-passed)/(height*.62-passed));
    // Before a whole figure its stars can be touched to see the work, and the ones behind it step back.
    const {facing}=this,mine=!!facing&&item.place>=facing.from&&item.place<facing.from+facing.spots.length;
    const whole=facing?figureAt((this.depth(facing.from)-this.eye)/height).whole*(1-this.question):0,glance=mine&&whole>.5;
    if(!isSound(item.kind))item.hover+=(Number(glance&&element.matches(':hover'))-item.hover)*.14*step;
    const light=(mine?1:1-.93*whole)*(1-near*.85)*Math.min(1,(DEPTH*unit*1.6-far)/(4000*unit))*(1-this.question*.6)*(1-this.quiet)*born;
    if(light>.02){
      const radius=Math.max(6,67.2*k)*(mine?1+.9*whole:1)*(.75+.25*Math.sin(time*1.7+item.twinkle));
      g.globalAlpha=light;glow(g,item.sprite,x,y,radius);
      g.globalAlpha=light*.9;glow(g,this.hooks.lights.star.core,x,y,radius*.35);
    }
    // Results step aside for the question in the middle.
    const aside=clamp((Math.hypot((x-width/2)/(width*.25),(y-height/2)/(height*.36))-.8)/.3);
    const shown=Math.max(near*leaving,isSound(item.kind)?0:item.hover),opacity=shown*(1-this.question*(1-aside))*this.dim*(1-this.quiet)*(1-this.beside*clamp((x-width*.55)/(width*.1)))*born;
    const scale=k*1.05+item.hover*Math.max(0,.8-k*1.05)*(isSound(item.kind)?0:1);
    Object.assign(seen,{x,y,radius:height*.168*k,opacity,scale:k*1.05*unit,unit});
    Object.assign(element.style,{opacity:opacity.toFixed(3),pointerEvents:opacity>.4||glance?'auto':'none',zIndex:String(Math.round(10000-far*(1-item.hover))),
      transform:`translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${scale.toFixed(4)})`});
    element.style.setProperty('--caption',clamp((height*1.2-far)/(height*.37)).toFixed(3));
    if(isSound(item.kind)&&item!==this.heard)this.drawSound(item,time,step);
  }
  /** A sound has no picture. It is drawn as what it is, brighter and a little larger while the pointer rests on it. */
  private drawSound(item:Item,time:number,step:number){
    const {seen}=item;
    if(seen.opacity<.01){item.body=undefined;item.lit=0;return;}
    const body=this.bodyOf(item);
    if(!body)return;
    item.hover+=(Number(item.element!.matches(':hover'))-item.hover)*.12*step;
    item.lit+=(1-item.lit)*.06*step;
    body.draw(this.g,{...seen,scale:seen.scale*(1+.1*item.hover)},seen.opacity*item.lit*(1+.35*item.hover),time);
  }
  /** Its loudness is read when it first comes into sight, two at a time. */
  private bodyOf(item:Item){
    if(item.body)return item.body;
    if(item.loudness)return item.body=bodyOf(item,item.loudness,this.hooks.lights);
    if(item.reading||this.reading>1)return;
    item.reading=true;this.reading++;
    void loudnessOf(item,this.hooks.signal).then(loudness=>{item.loudness=loudness;this.reading--;});
    return;
  }
  /** The days between the results, seen only while travelling. */
  get days(){return this.items.filter((item,i)=>i&&this.items[i-1]!.place===item.place-1&&this.items[i-1]!.day!==item.day)}
  private placeMarks(){
    const {height}=this;
    this.days.forEach((item,i)=>{
      const mark=this.parts.marks.children[i] as HTMLElement|undefined,at=this.project(0,-height*.055,item.z+this.shift-this.gap*.5);
      if(!mark)return;
      // A figure carries its own date.
      if(this.starOf(item.place)){mark.style.opacity='0';return;}
      const opacity=at?clamp((height*2.4-at.far)/(height*.83))*clamp((at.far-height*.13)/(height*.33))*this.moving*this.others*(1-clamp(this.warp*8)):0;
      mark.style.opacity=opacity.toFixed(3);
      if(at)mark.style.transform=`translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px) translate(-50%,-50%) scale(${(at.k*1.1).toFixed(4)})`;
    });
    const {when}=this.parts,shown=clamp(this.warp*5);
    if(shown>.01)when.textContent=this.hooks.when(this.placeAt(this.eye));
    when.style.opacity=shown.toFixed(3);
  }
  /** The question flies past when leaving now, and rises again once travel stops. */
  private placeQuestion(step:number,born:number){
    const {front}=this.parts,{eye,height}=this,to=this.busy||this.still>40&&!this.atEnd&&!this.facing?born:born*clamp(1-eye/(height*.3));
    this.question+=(to-this.question)*(to>this.question?.045:.12)*step;
    const passing=eye<height*.3&&this.still<=40;
    front.style.setProperty('--touch',this.question*(1-this.quiet)>.6?'auto':'none');
    Object.assign(front.style,{opacity:(this.question*(1-this.quiet)).toFixed(3),
      transform:this.up?'':`translate(-50%,-50%) scale(${(passing?1+eye/(height*.46):1+(1-this.question)*.35).toFixed(4)})`});
  }
}
