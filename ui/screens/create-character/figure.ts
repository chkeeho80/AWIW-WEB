// The person of light on Create › Character's stage: a dark shape before a light, fine dust along its outline, and below the
// hips the dust comes loose and drifts away. Only the outer shape is drawn: no skin, no face, no lines of clothing.
// The words of the sentence change that shape, and the same dust flows into the new one.
import {figureOutlines,type Outline} from '../../data/figure-outlines.ts';
type Look=Record<string,string>;
/** `u`,`v` is the way out of the shape, `a` how bright the grain is, `hair` whether it lies on hair. */
type Place={x:number;y:number;u:number;v:number;a:number;hair:number};
type Grain=Place&{to:Place;rim:boolean;near:boolean;ph:number;r:number;pull:number};
const {sin,cos,exp,max,min,hypot,floor,pow}=Math;
const HAIR:Record<string,number[]>={black:[215,192,183],darkBrown:[221,163,124],brown:[236,169,117],blonde:[255,202,137],red:[255,152,102],gray:[209,187,172],silver:[238,218,204]};
const LIGHT:Record<string,number[]>={photoreal:[255,214,176],cinematic:[120,196,214],illustration:[255,196,150],anime:[250,170,214],threeD:[180,190,255]};
const DUST=[255,196,146],PALE=[255,232,208];
/** What each word changes of the person; the other words have nothing to show in a silhouette. */
export const PART:Record<string,string>={gender:'body',height:'body',bodyType:'body',outfit:'body',faceShape:'body',hairStyle:'hair',hairColor:'hair',style:'light'};
const NEAR=new Set(['faceShape','hairStyle','hairColor']);
/** How wide the shoulders, the waist and the hips are. */
const BODY:Record<string,number[]>={slim:[.82,.82,.88],average:[.93,1,.98],athletic:[1,1,1],muscular:[1.2,1.05,1.09],curvy:[.94,.9,1.12],stocky:[1.14,1.3,1.18]};
/** Grains inside, along the outline, and more of both for when the person is near. */
const INSIDE=38000,RIM=9000,NEAR_INSIDE=10000,NEAR_RIM=2400,LOOSE=2600;
/** The shape on a grid, in heads: its step, its width and height, and the rows above the crown. */
const Q=.0075,MX=400,MY=1100,TOP=64;
const rnd=(seed:number)=>()=>{seed=seed*16807%2147483647;return seed/2147483647};
const step=(v:number,a:number,b:number)=>{const u=min(1,max(0,(v-a)/(b-a)));return u*u*(3-2*u)};
const canvas=()=>Object.assign(document.createElement('canvas'),{width:MX,height:MY});

/** How far inside the outline every cell of the grid lies (0 is outside), and which cells are hair. */
function shapeOf(l:Look,all:Record<string,Outline>){
  const g=l.gender==='male'?'m':'f',head=l.gender==='female'?'f':'m',[sh,wa,hi]=BODY[l.bodyType].map((v,i)=>l.gender==='nonbinary'?v*[1.06,1,.95][i]:v);
  const width=(y:number)=>1+(sh-1)*step(y,1.15,1.6)*(1-step(y,2.2,3.1))+(wa-1)*step(y,2.2,3.1)*(1-step(y,3.1,3.8))+(hi-1)*step(y,3.1,3.8)*(1-.35*step(y,4.4,5.6)-.5*step(y,6.6,7.2));
  // the arms keep their thickness and move with the shoulders
  const body=(x:number,y:number)=>{const s=Math.sign(x),far=Math.abs(x),arm=step(far,.56,.7)*step(y,1.5,1.9)*(1-step(y,4.9,5.2));return x*width(y)*(1-arm)+s*(far+.62*(sh-1)+(far-.62)*(sh-1)*.7)*arm};
  const jaw:Record<string,number>={round:.12,angular:.1,heart:-.14,long:-.07},face=(x:number,y:number)=>x*(1+(jaw[l.faceShape]||0)*step(y,.6,.85)*(1-step(y,1.1,1.3)));
  let fill=new Float32Array(MX*MY);const hair=new Uint8Array(MX*MY);
  const lay=({top,rows}:Outline,move:(x:number,y:number)=>number,into:{[i:number]:number}[])=>rows.forEach((row,n)=>{const y=(top+n)*.03,j=floor(y/Q)+TOP;
    for(let i=0;i<row.length;i+=2){const a=max(0,Math.round(move(row[i]/400,y)/Q)+MX/2),b=min(MX,Math.round(move(row[i+1]/400,y)/Q)+MX/2);for(let t=0;t<4;t++)for(let x=a;x<b;x++)for(const one of into)one[(j+t)*MX+x]=1}});
  lay(all[g+'-'+l.outfit],body,[fill]);lay(all[g+'-face'],face,[fill]);lay(all[head+'-'+l.hairStyle],x=>x,l.hairStyle==='bald'?[fill]:[fill,hair]);
  // evened out, so that the rows do not show as steps
  for(let n=0;n<3;n++)for(const w of [1,MX]){const R=4,out=new Float32Array(MX*MY);let sum=0;
    for(let line=0;line<(w===1?MY:MX);line++){const from=w===1?line*MX:line,size=w===1?MX:MY;sum=0;for(let i=0;i<R;i++)sum+=fill[from+i*w];for(let i=0;i<size;i++){if(i+R<size)sum+=fill[from+(i+R)*w];if(i>R)sum-=fill[from+(i-R-1)*w];out[from+i*w]=sum/(2*R+1)}}fill=out}
  let deep=new Float32Array(MX*MY);const side=Q,slant=Q*Math.SQRT2;
  for(let k=0;k<deep.length;k++)deep[k]=fill[k]>.5?9:0;
  for(let k=MX+1;k<deep.length;k++)if(deep[k])deep[k]=min(deep[k],deep[k-1]+side,deep[k-MX]+side,deep[k-MX-1]+slant,deep[k-MX+1]+slant);
  for(let k=deep.length-MX-2;k>=0;k--)if(deep[k])deep[k]=min(deep[k],deep[k+1]+side,deep[k+MX]+side,deep[k+MX+1]+slant,deep[k+MX-1]+slant);
  for(let n=0;n<3;n++){const c=deep;deep=new Float32Array(c.length);for(let k=MX;k<c.length-MX;k++)if(c[k])deep[k]=(c[k]*2+c[k-1]+c[k+1]+c[k-MX]+c[k+MX])/6}
  return {deep,hair};
}
type Shape=ReturnType<typeof shapeOf>;

/** `count` places in the shape, more of them where `want` is larger. They come side by side of the body, in bands from
 *  head to foot, so that the same grain stands at nearly the same place in every look. */
function scatter({deep,hair}:Shape,count:number,low:number,r:()=>number,want:(d:number,y:number)=>number,bright:(d:number,y:number)=>number){
  const BAND=16,out:Place[]=[],rows=min(MY-BAND,floor(low/Q)+TOP),walk=(each:(k:number,w:number)=>void)=>{for(const from of [4,MX/2])for(let top=BAND;top<rows;top+=BAND)for(let i=from;i<from+MX/2-4;i++)for(let j=top;j<top+BAND;j++){const k=j*MX+i;if(deep[k])each(k,want(deep[k],(j-TOP)*Q))}};
  let total=0;walk((_,w)=>{total+=w});
  const at=Array.from({length:count},r).sort((a,b)=>a-b);let sum=0,n=0;
  walk((k,w)=>{sum+=w;while(n<count&&at[n]*total<=sum){
    const gx=deep[k-3]-deep[k+3],gy=deep[k-3*MX]-deep[k+3*MX],size=hypot(gx,gy)||1,y=(floor(k/MX)-TOP+r())*Q;
    out.push({x:(k%MX-MX/2+r())*Q,y,u:gx/size,v:gy/size,a:bright(deep[k],y),hair:hair[k]});n++}});
  while(out.length<count)out.push({...out[out.length-1]});
  return out;
}

export class Figure{
  private grains:Grain[]=[];private outline:Grain[]=[];private look:Look={};
  private view={k:0,y:0};private tall=1;private last=0;private near=false;private mix=0;private light=LIGHT.photoreal;private lift=0;private lamp=-.8;
  private dark=canvas();private before=canvas();private work=canvas();private turned=1;
  private gl?:WebGLRenderingContext|null;private buf=new Float32Array(0);
  private screen={x:0,y:0,k:1};
  /** The colour and the letters of the height's ruler. */
  ruler='white';font='sans-serif';
  hover='';hold='';scan=false;gone=false;meet=false;
  /** The grains have new places that have not been drawn yet. */
  moved=false;
  /** Sends every grain to where these words want it. */
  async set(look:Look){
    this.look={...look};let all=figureOutlines();
    if(all instanceof Promise){all=await all;if(Object.entries(look).some(([key,v])=>this.look[key]!==v))return}
    const shape=shapeOf(look,all),r=rnd(11);
    const inside=(d:number,y:number)=>(.22+.78*exp(-d/.1))*(1-.93*step(y,2.6,6.6)),glow=(d:number,y:number)=>exp(-d/.075)*(1-.8*step(y,3.3,4.3));
    const rim=(d:number)=>d<.07?exp(-d/.022):0,stays=(_:number,y:number)=>1-step(y,2.4,4.1);
    const places=[scatter(shape,INSIDE,7.7,r,inside,glow),scatter(shape,RIM,7.7,r,rim,stays),scatter(shape,NEAR_INSIDE,2.4,r,inside,glow),scatter(shape,NEAR_RIM,2.4,r,rim,stays)];
    let i=0;const first=!this.grains.length;
    places.forEach((list,kind)=>{for(const to of list){
      if(first)this.grains.push({...to,x:to.x+(r()-.5)*4,y:to.y+(r()-.5)*4,a:0,to,rim:kind%2===1,near:kind>1,ph:r()*6.283,r:r(),pull:.045+r()*.06});
      else{const p=this.grains[i];p.to=to;p.pull=.04+(i*.618%1)*.08}i++}});
    this.outline=this.grains.slice(INSIDE,INSIDE+RIM);
    [this.before,this.dark]=[this.dark,this.before];this.turned=0;this.moved=true;
    const g=this.dark.getContext('2d')!,px=g.createImageData(MX,MY);for(let k=0;k<shape.deep.length;k++){px.data[k*4]=10;px.data[k*4+1]=9;px.data[k*4+2]=11;px.data[k*4+3]=255*step(shape.deep[k],0,.022)}g.putImageData(px,0,0);
  }
  /** The word a place on the stage belongs to. */
  at(px:number,py:number):string{
    const {x,y,k}=this.screen,far=Math.abs((px-x)/k),fy=(py-y)/k;
    if(fy<-.35||fy>7.8||far>1.25)return'';
    if(fy<.42)return far<.6?'hairStyle':'';if(fy<1.2)return far<.55?'faceShape':'';
    if(this.near)return fy<2.2?'outfit':'';
    if(fy>4.2)return far<.8?'height':'';return fy>3.3&&far<.7?'outfit':'bodyType';
  }
  draw(c:HTMLCanvasElement,dust:HTMLCanvasElement,W:number,H:number,d:number,clock:number,mouse:{x:number;y:number},still:boolean){
    const t=still?0:clock,dt=min(1,max(.001,clock-this.last))*60;this.last=clock;const ez=(p:number)=>still?1:1-pow(1-p,dt);
    const g=c.getContext('2d')!,PW=Math.round(W*d),PH=Math.round(H*d);for(const one of [c,dust])if(one.width!==PW||one.height!==PH){one.width=PW;one.height=PH}
    g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,W,H);
    const word=this.hold||this.hover,part=PART[word];if(this.hold)this.near=NEAR.has(this.hold);
    // where the person stands: whole on the floor, near, or with the head where the faces will appear
    const cm=Number(this.look.height)||180,e=ez(.07);this.tall+=(1+(cm/180-1)*.6-this.tall)*e;
    const HIGH=7.62,whole=H*.86/HIGH,near=min(H/1.62,W/2.2),floorY=H*.955,[to,top]=this.meet?[H*.374,H*.147]:this.near?[near,H*.5-.66*near]:[whole*this.tall,floorY-HIGH*whole*this.tall];
    const v0=this.view;if(!v0.k){v0.k=to;v0.y=top}const was=v0.k;v0.k*=pow(to/was,e);v0.y+=(top-v0.y)*(Math.abs(to-was)>whole*.002?min(1,(v0.k-was)/(to-was)):e);
    this.mix+=((this.near||this.meet?1:0)-this.mix)*e;const mix=this.mix,k=v0.k,X=W/2+(this.meet?H*.008:0),Y=v0.y;this.screen={x:X,y:Y,k};
    this.lift+=((this.gone?0:1)-this.lift)*ez(this.meet?.028:.06);const show=this.lift;
    // the light behind: it stands on the left, and goes along when the pointer goes to the right
    const L=LIGHT[this.look.style]||LIGHT.photoreal;this.light=this.light.map((v,i)=>v+(L[i]-v)*e);const key=this.light.map(v=>v|0).join(',');
    this.lamp+=((still||this.meet?-.8:-.8+1.6*step(mouse.x,.5,1))-this.lamp)*ez(.05);const lamp=this.lamp;
    const gx=X+(lamp+.8)*H*.06,gy=Y+(2.6-mix*2)*k,R=H*(.52+mix*.1),glow=g.createRadialGradient(gx,gy,0,gx,gy,R);
    for(const [at,much] of [[0,1],[.2,.72],[.42,.34],[.65,.11],[.85,.025],[1,0]])glow.addColorStop(at,`rgba(${key},${much*(part==='light'?.64:.5)})`);g.fillStyle=glow;g.fillRect(0,0,W,H);
    if(word==='height'&&!this.near&&show>.5){const x=X+1.55*whole;g.strokeStyle=g.fillStyle=this.ruler;g.lineWidth=1.3;g.beginPath();g.moveTo(x,floorY);g.lineTo(x,Y);g.moveTo(x-10,Y);g.lineTo(x+10,Y);for(let q=10;q<cm;q+=10){const y=floorY-(floorY-Y)*q/cm;g.moveTo(x-(q%50?3:7),y);g.lineTo(x,y)}g.stroke();g.font=`640 ${max(15,whole*.2)}px ${this.font}`;g.fillText(cm+' cm',x+18,Y+6)}
    if(show>.01){
      // the dark of the body, gone where the dust comes loose
      this.turned+=(1-this.turned)*ez(.09);const m=this.work.getContext('2d')!,from=2.4-.9*mix,end=5.6-2.9*mix,fade=m.createLinearGradient(0,(from/Q)+TOP,0,(end/Q)+TOP);
      m.globalCompositeOperation='source-over';m.clearRect(0,0,MX,MY);m.globalAlpha=1-this.turned;m.drawImage(this.before,0,0);m.globalCompositeOperation='lighter';m.globalAlpha=this.turned;m.drawImage(this.dark,0,0);
      for(let i=0;i<=8;i++)fade.addColorStop(i/8,`rgba(0,0,0,${1-step(i/8,0,1)})`);m.globalAlpha=1;m.globalCompositeOperation='destination-in';m.fillStyle=fade;m.fillRect(0,0,MX,MY);
      g.globalAlpha=show;g.drawImage(this.work,X-MX/2*Q*k,Y-TOP*Q*k,MX*Q*k,MY*Q*k);g.globalAlpha=1;
    }
    const n=this.grains.length+LOOSE;if(this.buf.length!==n*7)this.buf=new Float32Array(n*7);const o=this.buf;let q=0;
    // a small person packs the grains together: dimmer, or they burn white
    const thin=show*min(1,pow(k/(115+480*mix),1.2)),grow=d*max(1,H/1070)*(1+.25*mix),from=2.2-1.1*mix,end=6.6-4.2*mix,sweep=this.scan&&!still?((t*.42)%1)*(this.meet?2.2:7.4)-.3:-9,wide=this.meet?.12:.3;
    const tint=HAIR[this.look.hairColor]||HAIR.black,other=part==='hair'?.6:1,mine=part==='hair'?1.5:1;
    const put=(x:number,y:number,s:number,a:number,c0:number,c1:number,c2:number)=>{const size=s*grow,small=min(1,size);o[q++]=(X+x*k)/W*2-1;o[q++]=1-(Y+y*k)/H*2;o[q++]=max(1,size);o[q++]=c0/255;o[q++]=c1/255;o[q++]=c2/255;o[q++]=min(1,a)*small*small};
    const lit=(p:Place)=>.2+1.15*max(0,p.u*lamp-p.v*.6)+.45*max(0,-p.u*lamp-p.v*.4);
    const below=(y:number)=>(1-mix*step(y,1.35,2.1))*(sweep>-9?.55+1.7*exp(-(((y-sweep)/wide)**2)):1)*thin;
    for(const p of this.grains){
      const w=p.to,v=ez(p.pull);p.x+=(w.x-p.x)*v;p.y+=(w.y-p.y)*v;p.u+=(w.u-p.u)*v;p.v+=(w.v-p.v)*v;p.a+=(w.a-p.a)*v;p.hair+=(w.hair-p.hair)*v;
      const h=p.hair,much=below(p.y)*(p.near?mix:1)*(h>.5?mine:other);let x=p.x,y=p.y;
      if(much<.01){put(0,-9,1,0,0,0,0);continue}
      if(p.rim){put(x,y,.8+p.r*.7,1.25*lit(p)*p.a*(.75+.25*sin(t*1.3+p.ph))*(.4+p.r*.6)*much,PALE[0]+(tint[0]-PALE[0])*h*.4,PALE[1]+(tint[1]-PALE[1])*h*.4,PALE[2]+(tint[2]-PALE[2])*h*.4);continue}
      const loose=step(y,from,end),go=(t*.05*(.6+p.r)+p.ph)%1;x+=sin(t*.6+p.ph)*.012+loose*(sin(y*1.7+t*.35+p.ph)*.16+go*.5*(p.r-.3));y+=cos(t*.5+p.ph*1.3)*.012-loose*go*.7;
      put(x,y,.8+p.r*.75,(.07+1.5*p.a*lit(p))*(.81+.19*max(-1,min(1,p.x*lamp*1.3)))*(.72+.28*sin(t*1.5+p.ph))*(.45+p.r*p.r*1.1)*much,DUST[0]+(tint[0]-DUST[0])*h,DUST[1]+(tint[1]-DUST[1])*h,DUST[2]+(tint[2]-DUST[2])*h);
    }
    // dust that leaves the outline and is carried off
    for(let i=0;i<LOOSE;i++){const p=this.outline[i*997%RIM];if(!p){put(0,-9,1,0,0,0,0);continue}
      const big=(i*.618)%1,go=(t*.06*(.5+(i*.414)%1)+(i*.732)%1)%1,far=go*1.25;
      put(p.x+p.u*far*.35*(.3+big)+far*(.35+big*.8)+sin(t*.4+i)*.05*go,p.y+p.v*far*.2-far*(.3+big*.5),.8+big*.9,min(1,go*7)*pow(1-go,1.6)*.75*below(p.y),PALE[0],PALE[1],PALE[2])}
    this.shine(dust,PW,PH,n);
  }
  private shine(c:HTMLCanvasElement,w:number,h:number,n:number){
    let gl=this.gl;
    if(!gl){gl=this.gl=c.getContext('webgl',{premultipliedAlpha:true,antialias:false});if(!gl)return;const make=(kind:number,src:string)=>{const s=gl!.createShader(kind)!;gl!.shaderSource(s,src);gl!.compileShader(s);return s},p=gl.createProgram()!;
      gl.attachShader(p,make(gl.VERTEX_SHADER,'attribute vec3 p;attribute vec3 c;attribute float a;varying vec3 v;void main(){gl_Position=vec4(p.xy,0.,1.);gl_PointSize=p.z;v=c*a;}'));
      gl.attachShader(p,make(gl.FRAGMENT_SHADER,'precision mediump float;varying vec3 v;void main(){gl_FragColor=vec4(v,0.);}'));
      gl.linkProgram(p);gl.useProgram(p);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());let from=0;for(const [name,size] of [['p',3],['c',3],['a',1]] as const){const at=gl.getAttribLocation(p,name);gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,size,gl.FLOAT,false,28,from);from+=size*4}gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE)}
    gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.bufferData(gl.ARRAY_BUFFER,this.buf,gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.POINTS,0,n);
  }
  step(near:boolean){if(!this.hold)this.near=near}
  get seen(){return this.lift}
  get close(){return this.near}
}
