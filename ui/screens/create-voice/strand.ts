import {html} from 'lit';
import {zoomOf} from '../../parts/side-menu.ts';
import type {VoiceSession} from '../../data/create-voice.ts';

// A voice is drawn as one ribbon: how high it speaks is up and down, how loud is how thick, and low is warm, high is cool.
// One strand crosses the stage; when voices are made it parts into one strand for each of them.
type Heard=NonNullable<Awaited<ReturnType<VoiceSession['shape']>>>;
export type Sound=Heard&{shape:number[][];tone:number[];born:number;marks?:number[];of?:string};
export type Row={id:string;sound?:Sound;waiting:boolean;live:boolean;over?:boolean;left:number;width:number;middle:number;tall:number};
/** What the single strand shows: a sound, the microphone, or a calm line in the colour given. */
export type One={sound?:Sound;tone:number[];middle:number;wide:number;thick:number;live:boolean;level?:number;sweep?:boolean;
  /** The colour stays as given, whatever is heard. */ fixed?:boolean};
const N=140,{sin,abs,max,min,PI}=Math;
const mix=(a:number,b:number,by:number)=>a+(b-a)*by;
const ease=(by:number)=>by<=0?0:by>=1?1:1-(1-by)**3;
export const plain=(text:string)=>text.replace(/\s/g,'').length;
const tone=(hz:number)=>{const high=min(1,max(0,Math.log2(hz/80)/2.1));return [.8+high*.03,.14-high*.02,430-high*210]};
export const ink=([light,chroma,hue]:number[],alpha=1)=>`oklch(${light.toFixed(3)} ${chroma.toFixed(3)} ${((hue%360+360)%360).toFixed(0)} / ${alpha})`;

function drawn(heard:Heard):Sound{
  let height=0,loud=0;
  let shape=heard.points.map(([hz,level])=>{
    height+=((hz?max(-.7,min(.7,Math.log2(hz/heard.pitch))):height*.8)-height)*.5;loud+=((hz?level:0)-loud)*.55;return [height,loud];
  });
  for(let n=0;n<3;n++)shape=shape.map((q,i,all)=>{const a=all[i-1]||q,b=all[i+1]||q;return [(a[0]+2*q[0]+b[0])/4,(a[1]+2*q[1]+b[1])/4]});
  const even=Array.from({length:N},(_,i)=>{
    const x=i/(N-1)*(shape.length-1),a=shape[Math.floor(x)]||[0,0],b=shape[Math.ceil(x)]||a,end=min(1,i/5,(N-1-i)/5);
    return [mix(a[0],b[0],x%1),mix(a[1],b[1],x%1)*end];
  });
  return {...heard,shape:even,tone:tone(heard.pitch),born:performance.now()};
}
/** Where each letter is in the sound, by how much voice has passed: an estimate, not a word timing. */
export function letterTimes(sound:Sound,text:string){
  if(sound.marks&&sound.of===text)return sound.marks;
  const voiced=sound.points.map(point=>point[1]>.12?point[1]:0),all=voiced.reduce((a,b)=>a+b,0),count=plain(text),out:number[]=[];
  for(let i=0,j=0,passed=0;i<count;i++){while(j<voiced.length-1&&passed+voiced[j]<all*(i+.5)/count)passed+=voiced[j++];out.push(j)}
  sound.of=text;return sound.marks=out;
}
/** The sounds that have been listened to here, each read once. */
export class Sounds{
  private known=new Map<string,Sound>();
  private asked=new Set<string>();
  private repaint:()=>void;
  constructor(repaint:()=>void){this.repaint=repaint}
  get(s:VoiceSession,url=''){
    if(url&&!this.asked.has(url)){
      this.asked.add(url);
      void s.shape(url).then(heard=>{if(heard){this.known.set(url,drawn(heard));this.repaint()}});
    }
    return this.known.get(url);
  }
}
/** The face of a voice: its own ribbon, small. */
export function face(sound?:Sound,own=true){
  if(!sound)return html`<svg class="face" aria-hidden="true" viewBox="0 0 80 40"><path d="M2 20 Q14 14 26 20 T50 20 T78 20" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
  const at=Array.from({length:28},(_,i)=>sound.shape[Math.floor(i/27*(N-1))]);
  const edge=(side:number)=>at.map(([y,loud],i)=>`${(2+i*76/27).toFixed(1)} ${(20-y*22+side*(.7+loud*8)).toFixed(1)}`);
  return html`<svg class="face" aria-hidden="true" viewBox="0 0 80 40"><path d="M${[...edge(-1),...edge(1).reverse()].join('L')}Z" fill=${own?ink(sound.tone):'currentColor'}/></svg>`;
}

export class Strand{
  private split=0;
  private y=0;
  private was?:Sound;
  private now?:Sound;
  private turned=0;
  private then=0;
  /** How much of the way is gone in this moment, for something that goes `by` of it in a sixtieth of a second. */
  pace=(by:number)=>by;
  /** Where the single strand runs just now, for the names that ride on it. */
  get height(){return this.y}
  static wave(x:number,u:number,time:number){return sin(x/(150*u)+time*.9)*14*u}
  /** Draws one moment. True while something is still on its way. */
  draw(canvas:HTMLCanvasElement,one:One,rows:Row[],now:number,at:number,still:boolean){
    const pen=canvas.getContext('2d');if(!pen)return false;
    const W=canvas.offsetWidth,H=canvas.offsetHeight,scale=min(2,devicePixelRatio)*zoomOf(canvas),u=min(W/1560,H/780),time=still?0:now/1000;
    const wide=Math.round(W*scale),tall=Math.round(H*scale);
    if(canvas.width!==wide||canvas.height!==tall){canvas.width=wide;canvas.height=tall}
    pen.setTransform(scale,0,0,scale,0,0);pen.clearRect(0,0,W,H);
    const passed=min(12,max(0,now-this.then)/16.7);this.then=now;this.pace=by=>1-(1-by)**passed;
    if(one.sound!==this.now){this.was=this.now;this.now=one.sound;this.turned=still?-1e6:now}
    const goal=rows.length?1:0,follow=(from:number,to:number,by:number,near:number)=>still||abs(to-from)<near?to:from+(to-from)*this.pace(by);
    this.split=follow(this.split,goal,.07,.002);this.y=follow(this.y||one.middle,one.middle,.08,.1);
    const blend=ease((now-this.turned)/900),open=this.split,playing=rows.some(row=>row.live);let growing=blend<1||open!==goal||this.y!==one.middle;
    const from=this.was,to=this.now,tint=one.fixed?one.tone:from&&to?from.tone.map((v,i)=>mix(v,to.tone[i],blend)):to?.tone||one.tone;
    for(const [k,row] of (rows.length?rows:[undefined]).entries()){
      const sound=row?.sound,age=sound?still?1:ease((now-sound.born)/1100):0,color=sound?.tone||tint;
      if(row&&(row.waiting||age<1))growing=true;
      if(row&&!sound&&!row.waiting)continue;
      const middle=row?mix(this.y,row.middle,open):this.y,x=mix(W/2-one.wide/2,row?.left??0,row?open:0),width=row?mix(one.wide,row.width,open):one.wide;
      const amp=row?row.tall*.62:95*u,thick=row?row.tall*.2:one.thick,dim=playing&&!row?.live&&!row?.over?.35:1;
      const point=(i:number):number[]=>{
        const breath=still?0:sin(i/9+time*1.5+k*2)*.05;
        if(sound)return [sound.shape[i][0]*age+breath*.08,sound.shape[i][1]*age];
        if(one.level!==undefined&&!row){const p=i/(N-1),e=sin(p*PI),level=one.level;return [sin(p*22+time*7)*.4*e*level,e*level*(.45+.55*abs(sin(p*31-time*9)))]}
        const a=from?.shape[i]||[0,0],b=to?.shape[i]||[0,0],shown=row?1-open:1;
        return [mix(a[0],b[0],blend)*shown+breath+(row&&!still?sin(i/7+time*4+k)*.07*open:0),mix(a[1],b[1],blend)*shown];
      };
      const points=Array.from({length:N},(_,i)=>{const [y,loud]=point(i);return [x+width*i/(N-1),middle-y*amp,.9*u+loud*thick]});
      const skin=pen.createLinearGradient(x,0,x+width,0);
      for(let q=0;q<=20;q++){const [y,loud]=point(Math.round(q/20*(N-1)));skin.addColorStop(q/20,ink([min(.93,color[0]-.06+loud*.13+max(0,y)*.12),color[1]*(1+(.5-loud)*.12),color[2]-y*150]))}
      const tail=row?1-open:1;
      if(tail>.01)for(const side of [0,1]){ // both ends run on out of the page
        const [ex,ey]=points[side?N-1:0],far=side?W:0,fade=pen.createLinearGradient(ex,0,far,0);pen.beginPath();pen.moveTo(ex,ey);
        for(let q=1;q<=40;q++){const at=mix(ex,far,q/40),z=min(1,q/14),by=z*z*(3-2*z);pen.lineTo(at,mix(ey,middle,by)+Strand.wave(at,u,time)*by)}
        fade.addColorStop(0,ink(color,.7*tail));fade.addColorStop(1,ink(color,0));pen.strokeStyle=fade;pen.lineWidth=1.6*u;pen.stroke();
      }
      const body=(first:number,last:number,alpha:number,blur:number)=>{
        if(last-first<2)return;
        const part=points.slice(first,last),along=(line:number[][])=>line.forEach((p,i)=>{const next=line[i+1]||p;pen.quadraticCurveTo(p[0],p[1],(p[0]+next[0])/2,(p[1]+next[1])/2)});
        pen.globalAlpha=alpha*dim;pen.filter=blur?`blur(${blur*u}px)`:'none';pen.beginPath();pen.moveTo(part[0][0],part[0][1]-part[0][2]);
        along(part.map(p=>[p[0],p[1]-p[2]]));along(part.map(p=>[p[0],p[1]+p[2]]).reverse());pen.closePath();pen.fillStyle=skin;pen.fill();pen.filter='none';pen.globalAlpha=1;
      };
      const upto=sound?Math.round(N*age):N,live=row?row.live:one.live,sweep=row?.waiting||!row&&one.sweep,heard=live?at:undefined;
      if(sweep&&heard===undefined){ // not here yet: light runs along it
        const mid=Math.round(N*(.5+.5*sin(time*1.3+k*1.4)));
        body(0,N,row?.2:.3,0);body(max(0,mid-14),min(N,mid+14),.9,6);body(max(0,mid-9),min(N,mid+9),1,0);
      }else if(heard!==undefined){
        const spoken=max(2,Math.round(upto*heard)),[px,py,half]=points[min(N-1,spoken)];
        body(0,upto,.26,0);body(0,spoken,.5,15);body(0,spoken,1,0);
        pen.fillStyle=ink([1,0,0]);pen.shadowColor=ink(color);pen.shadowBlur=18*u;pen.beginPath();pen.arc(px,py,(4+half*.18)*u+2,0,7);pen.fill();pen.shadowBlur=0;
      }else{body(0,upto,.38,13);body(0,upto,.9,0)}
    }
    return growing;
  }
}
