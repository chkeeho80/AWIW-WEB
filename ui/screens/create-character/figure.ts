// The person of light on Create › Character's stage: some 43,000 points taken from photographs. Every word of the sentence
// moves or colours a part of them, and since their number and order never change, one look flows into the next.
import {figurePoints,type Point} from '../../data/figure-points.ts';
type Look=Record<string,string>;
type Goal={x:number;y:number;z:number;r:number;g:number;b:number;a:number;s:number;h:number;w:number};
type Dot=Goal&{to:Goal;part:string;ph:number;pull:number};
const {sin,cos,abs,max,min,sqrt}=Math;
const SKIN:Record<string,number[]>={fair:[255,226,206],light:[252,208,172],medium:[240,183,136],tan:[222,156,102],brown:[178,116,72],deep:[132,84,58]};
const HAIR:Record<string,number[]>={black:[122,132,164],darkBrown:[150,108,84],brown:[190,128,82],blonde:[255,216,138],red:[240,116,66],gray:[172,176,186],silver:[226,234,246]};
const EYE:Record<string,number[]>={brown:[176,112,70],darkBrown:[118,78,58],black:[130,130,150],blue:[96,170,255],green:[110,214,140],hazel:[206,176,92]};
const LIGHT:Record<string,number[]>={photoreal:[255,224,196],cinematic:[120,196,214],illustration:[255,196,150],anime:[250,170,214],threeD:[180,190,255]};
export const PART:Record<string,string>={age:'body',heritage:'body',gender:'body',height:'body',bodyType:'body',skinTone:'skin',skinDetails:'skin',faceShape:'face',eyes:'eyes',eyeColor:'eyes',brows:'brows',nose:'nose',lips:'lips',facialHair:'beard',hairStyle:'hair',hairColor:'hair',outfit:'outfit',style:'light'};
const NEAR=new Set(['skinTone','faceShape','eyes','hairStyle','hairColor','facialHair','brows','eyeColor','nose','lips','skinDetails']);
const rnd=(seed:number)=>()=>{seed=seed*16807%2147483647;return seed/2147483647};
/** The same number in the same order at all times: body 12000, face 20300, forehead and scalp, beard 1100, marks 90, hair. */
const SCALP=3400,HAIRS=6500;
/** Men from photographs of a man, women from a woman; nonbinary is her body and face under his hair. */
const parts=(l:Look)=>{const g=l.gender==='male'?'m':'f',h=l.gender==='female'?'f':'m';return {body:g+'-'+l.outfit,face:g+'-face',hair:h+'-'+l.hairStyle}};
const NAME=['body','hair','face','near','eyes','brows','nose','lips','outfit'];
const bump=(v:number,c:number,w:number)=>Math.exp(-(((v-c)/w)**2)),step=(v:number,a:number,b:number)=>{const u=min(1,max(0,(v-a)/(b-a)));return u*u*(3-2*u)};
// how wide the shoulders, waist and hips are, and how clearly the muscles show
const BODY:Record<string,number[]>={slim:[.82,.82,.88,.45],average:[.93,1.0,.98,.4],athletic:[1,1,1,1],muscular:[1.2,1.05,1.09,1.4],curvy:[.94,.9,1.12,.35],stocky:[1.14,1.3,1.18,.4]};

export class Figure{
  dots:Dot[]=[];look:Look={};
  private view={k:0,x:0,y:3.8};private yaw=0;private tall=1;private hot='';private last=0;private near=false;private mix=0;meet=false;private light=[255,224,196];private lift=0;
  private gl?:WebGLRenderingContext|null;private halo?:WebGLUniformLocation|null;private buf=new Float32Array(0);
  private screen={x:0,y:0,k:1};
  /** The colour and the letters of the height's ruler. */
  ruler='white';font='sans-serif';
  hover='';hold='';scan=false;gone=false;
  /** Sends every point to where these words want it; clothes or hair used for the first time are read first. */
  async set(look:Look){
    this.look={...look};const names=parts(look),read=()=>[figurePoints(names.body,true),figurePoints(names.face),figurePoints(names.hair)];
    const got=read();
    if(!got.every(Array.isArray)){
      await Promise.all(got);
      if(Object.entries(look).some(([key,v])=>this.look[key]!==v))return;
    }
    const [body,face,hair]=read() as Point[][],goals=this.goals(look,body,face,hair);
    if(!this.dots.length){const r=rnd(7);this.dots=goals.map(({part,...to})=>({...to,x:to.x+(r()-.5)*4,y:to.y+(r()-.5)*4,a:0,to,part,ph:r()*6.28,pull:.045+r()*.06}));return}
    goals.forEach(({part,...to},i)=>{const d=this.dots[i];d.to=to;d.part=part;d.pull=.04+(i*.618%1)*.08});
  }
  /** Where each point stands for these words. */
  private goals(l:Look,body:Point[],face:Point[],style:Point[]){
    const r=rnd(42),out:(Goal&{part:string})[]=[],skin=SKIN[l.skinTone],hair=HAIR[l.hairColor],eye=EYE[l.eyeColor],shape=l.faceShape,female=l.gender!=='male';
    const [sh,wa,hi,mu]=BODY[l.bodyType].map((v,i)=>l.gender==='male'?v:l.gender==='female'?[v,v,v,v*.6][i]:[v*1.06,v,v*.95,v*.8][i]);
    // a little deeper than the light of the photograph
    const deep=(v:number)=>min(1.15,Math.pow(max(0,v-.12)/.62,1.7)*.95);
    const put=(part:string,x:number,y:number,z:number,c:number[],a:number,s:number,h=0,w=0,veiled?:number)=>out.push({part,x,y,z,r:c[0],g:c[1],b:c[2],a,s,h:deep(h)*(veiled??1),w});
    const tone=(c:number[],k:number)=>c.map(v=>min(255,v*k));
    const headX=(x:number,y:number)=>{const low=step(y,.62,1.1)*(1-step(y,1.16,1.4)),jawy=bump(y,.95,.17);let k=1;
      if(shape==='round')k+=.17*bump(y,.92,.24);if(shape==='angular')k+=.15*jawy;if(shape==='heart')k+=.06*bump(y,.55,.2)-.2*low;if(shape==='long')k-=.07*step(y,.3,.7)*(1-step(y,1.2,1.5));return x+x*(k-1)*(.12+.88*step(abs(x),.05,.24))};
    const headY=(y:number)=>{const u=step(y,.55,1.143);return y+(shape==='long'?.1:shape==='round'?-.065:0)*u*(1-step(y,1.2,1.6))};
    const width=(y:number)=>1+(sh-1)*step(y,1.15,1.6)*(1-step(y,2.2,3.1))+(wa-1)*step(y,2.2,3.1)*(1-step(y,3.1,3.8))+(hi-1)*step(y,3.1,3.8)*(1-.35*step(y,4.4,5.6)-.5*step(y,6.6,7.2));
    // where hair lies, the skin and cloth under it do not shine through
    const GX=80,GY=130,Q=.03;let cover=new Float32Array(GX*GY),any=false;for(const p of style)if(p[0]===1){const i=Math.round(p[2]/Q+14)*GX+Math.round(p[1]/Q+GX/2);if(i>=0&&i<cover.length){cover[i]++;any=true}}
    for(let t=0;t<2;t++)cover=cover.map((_,i)=>{let n=0;for(const d of [0,1,-1,GX,-GX,GX+1,GX-1,1-GX,-1-GX])n+=cover[i+d]||0;return n/9});
    const under=(x:number,y:number)=>{if(!any||y>3.2)return 1;const u=x/Q+GX/2,v=y/Q+14,i=Math.floor(v)*GX+Math.floor(u),a=u%1,b=v%1;
      return 1-step((cover[i]*(1-a)+cover[i+1]*a)*(1-b)+(cover[i+GX]*(1-a)+cover[i+GX+1]*a)*b,.5,2)*.9};
    for(const [kind,x0,y0,z,lum,e,w,h,colour] of body){const veil=under(x0,y0);
      const s=Math.sign(x0),far=abs(x0),arm=step(far,.56,.7)*step(y0,1.5,1.9)*(1-step(y0,4.9,5.2)),x=x0*width(y0)*(1-arm)+s*(far+.62*(sh-1)+(far-.62)*(sh-1)*.7)*arm;
      if(kind===8)put('outfit',x,y0,z,tone(colour!,.72+lum*.6),(.09+e*.6+max(0,lum-.5)*.55)*veil,1+e*.2,h,w,veil);
      else put('body',x,y0,z,tone(skin,.5+lum*.75),max(.03,min(1,.1+lum**1.6*.62+min(e,.6)*.36*mu+(lum-.6)*.5*mu))*veil,.85+e*.45,h,w,veil);
    }
    const mid=(kind:number)=>{let y=0,n=0;for(const p of face)if(p[0]===kind){y+=p[2];n++}return y/n},browY=mid(5),lipY=mid(7);
    // the outline of the face at every height, for the beard
    const jaw=Array.from({length:40},(_,i)=>face.reduce((m,p)=>p[0]===2&&abs(p[2]-i*.03)<.03?max(m,abs(p[1])):m,.05));
    const edge=(y:number)=>{const q=min(38,max(0,y/.03)),i=Math.floor(q);return jaw[i]+(jaw[i+1]-jaw[i])*(q-i)};
    // hair that comes from the photograph of the face itself keeps that forehead
    const scalp=style.filter(p=>p[0]===2&&(!female||p[2]<.47)),own=!scalp.length;
    // the forehead comes from the photograph of the hair and fades into the face below it
    const base=(x:number,y:number)=>own?1:female?step(y,.38,.46):abs(x)<.09?step(y,.52,.6):step(y,.44,.52);
    for(const [kind,x0,y0,z,l0,e,w,h] of face){
      const part=NAME[kind],b=r(),veil=under(x0,y0)*base(x0,y0),lum=kind===2&&y0<.52&&own?min(l0,.62):l0,s=Math.sign(x0);
      if(kind===4){const cx=s*.146,cy=.616;let u=x0-cx,v=y0-cy;const iris=u*u+(v*1.02)**2<.0021;
        const [sx,sy]=({almond:[1,1],round:[.97,1.36],monolid:[1.04,.78],hooded:[1.0,.9]} as Record<string,number[]>)[l.eyes]||[1,1];if(!iris){u*=sx;v*=sy;v+=l.eyes==='almond'?-u*s*.05:l.eyes==='hooded'?u*s*.12:0}else v*=min(1.12,sy);
        const crease=v<-.034&&l.eyes==='monolid'?.15:1;
        put('eyes',headX(cx+u,cy),headY(cy+v),z,iris?tone(eye,.4+lum*1.7):tone(lum<.3?[150,120,104]:[255,236,220],.6+lum*.7),(iris?.3+lum*.6:.2+e*.4+lum*.35)*crease,1,h,w);continue}
      if(kind===5){const t=(x0-s*.15)*s;let v=y0-browY;v*=l.brows==='thick'?1.55:l.brows==='soft'?.95:1;if(l.brows==='arched')v-=.032*bump(t,.03,.07)-.012;if(l.brows==='straight')v*=.92;
        put('brows',headX(x0,browY),headY(browY+v),z,tone(hair,.62+lum),(l.brows==='soft'?.3:l.brows==='thick'?.8:.55)*(.5+b*.7),.95,h*.8,w);continue}
      if(kind===6){const k=({balanced:1,straight:.92,rounded:1.2,defined:.88} as Record<string,number>)[l.nose]||1,low=step(y0,.68,.8);
        put('nose',headX(x0*(1+(k-1)*low*(1-step(abs(x0),.05,.1))),y0),headY(y0+(l.nose==='rounded'?.012*low:0)),z+(l.nose==='defined'?.05:0),tone(skin,.45+lum*.8),min(1,(.1+lum*.42+e*(female?.3:.5))*(l.nose==='defined'?1.35:1)),.9,h,w);continue}
      if(kind===7){const k=({natural:1,thin:.68,full:1.36} as Record<string,number>)[l.lips]||1;put('lips',headX(x0,lipY),headY(lipY+(y0-lipY)*k),z,[min(255,skin[0]*(.55+lum*.7)),skin[1]*(.3+lum*.75),skin[2]*(.34+lum*.75)],.22+lum*.5+e*.6,.95,h,w);continue}
      put(part,headX(x0,y0),headY(y0),z,tone(skin,.36+lum*.9),min(1,(.05+lum**1.7*.62+min(e,.4)*(female?.16:.3)))*veil,1+min(e,.5)*.2,h,w,veil);
    }
    const fade=(y:number)=>.5*sqrt(max(0,1-min(1,(abs(y-.6)/.75)**2)));
    for(let i=0;i<SCALP;i++){const p=scalp[i],there=!p?0:l.hairStyle==='bald'&&!female&&abs(p[1])>.3?1:1-base(p[1],p[2]);if(p)put('face',headX(p[1],p[2]),p[2],p[3],tone(skin,.36+p[4]*.9),min(1,.05+p[4]**1.7*.62+min(p[5],.5)*.4)*there,1,p[7],p[6],there);else put('face',(r()-.5)*.5,.2+r()*.25,.4,skin,0,1)}
    // beard and marks of the skin
    const beard=l.facialHair;
    for(let i=0;i<1100;i++){const lip=i%5===0,chin=i%3===0;let x,y;if(lip){const t=r()*2-1;x=t*.115;y=lipY-.057+t*t*.03+(r()-.5)*.022}else if(chin){x=(r()*2-1)*.13;y=1.035+r()*.1-x*x*1.2}else{y=.72+r()*.4;const w=edge(min(1.11,y));x=(r()<.5?-1:1)*w*(1-r()*r()*.3)}
      put('beard',headX(x,y),headY(y),fade(y),tone(hair,.7+r()*.3),beard==='cleanShaven'?0:beard==='stubble'?.16+r()*.16:.4+r()*.45,beard==='stubble'?.75:1)}
    for(let i=0;i<90;i++){const d=l.skinDetails,s=i%2?1:-1;
      if(d==='freckles')put('skin',headX(s*(.04+r()*.19),.8),.7+r()*.12,.46,[224,140,92],.75,1.5);
      else if(d==='beautyMark')put('skin',.17+cos(i)*.005*r(),.83+sin(i)*.005*r(),.42,[150,96,74],.5,1.4);
      else if(d==='lightScars'){const t=i/90;put('skin',i<45?-.22+t*.16:.08+t*.05,i<45?.74+t*.2:.38+t*.1,.42,[255,196,184],.6,1)}
      else put('skin',s*.15,.76,.42,skin,0,1)}
    const quiet=l.hairStyle==='buzz'?.62:1;
    for(let i=0;i<HAIRS;i++){const p=style[i];if(p?.[0]!==1){put('hair',(r()-.5)*.6,.1+r()*.1,.2,hair,0,1);continue}
      const [,x,y,z,lum,e,w,h]=p;put('hair',x,y,z,tone(hair,.55+lum*1.7+e*.5),min(1,.22+e*.7+lum*.7)*quiet,.9+e*.4,h*1.6,w)}
    return out;
  }
  /** The word a place on the stage belongs to. */
  at(px:number,py:number):string{
    const {x,y,k}=this.screen,fx=(px-x)/k,fy=(py-y)/k;
    const hx=abs(fx),y1=fy;
    if(this.near){
      if(hx<.27&&y1>.46&&y1<.555)return'brows';if(hx<.24&&hx>.06&&y1>=.555&&y1<.68)return'eyes';if(hx<.09&&y1>=.6&&y1<.88)return'nose';if(hx<.14&&y1>=.88&&y1<1.02)return'lips';if(hx<.2&&y1>=1.02&&y1<1.17)return'facialHair';
      if(hx<.5&&y1<=.42&&y1>-.2||hx>.34&&hx<.55&&y1<.62&&y1>0)return'hairStyle';if(hx<.4&&y1>.3&&y1<1.16)return'faceShape';if(hx<1.05&&y1>1.2&&y1<2.2)return'skinTone';return'';
    }
    if(y1<-.35||y1>7.8||hx>1.25)return'';if(y1<.4&&hx<.6)return'hairStyle';if(y1<1.2&&hx<.55)return'faceShape';
    if(y1>3.45&&y1<4.3&&hx<.7)return'outfit';if(y1>=1.2&&(y1<3.5||y1<4.8&&hx>.7))return'bodyType';if(y1>4.2&&hx<.8)return'height';return'';
  }
  draw(c:HTMLCanvasElement,stars:HTMLCanvasElement,W:number,H:number,d:number,clock:number,mouse:{x:number;y:number},still:boolean){
    const time=still?0:clock;
    const dt=min(1,max(.001,clock-this.last))*60;this.last=clock;const ez=(p:number)=>still?1:1-Math.pow(1-p,dt);
    const g=c.getContext('2d')!,PW=Math.round(W*d),PH=Math.round(H*d);for(const one of [c,stars])if(one.width!==PW||one.height!==PH){one.width=PW;one.height=PH}
    g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,W,H);
    const word=this.hold||this.hover;if(this.hold)this.near=NEAR.has(this.hold);
    this.hot=word?PART[word]:'';const hot=this.hot;
    const cm=Number(this.look.height)||180,e=ez(.07);this.tall+=(1+(cm/180-1)*.6-this.tall)*e;
    const HIGH=7.62,whole=H*.86/HIGH,near=min(H/1.62,W/2.2),floor=H*.955;const [to,top]=this.meet?[H*.374,H*.147]:this.near?[near,H*.5-.66*near]:[whole*this.tall,floor-HIGH*whole*this.tall];
    const v0=this.view;if(!v0.k){v0.k=to;v0.y=top}const was=v0.k;v0.k*=Math.pow(to/was,e);v0.y+=(top-v0.y)*(abs(to-was)>whole*.002?min(1,(v0.k-was)/(to-was)):e);
    this.mix+=((this.near||this.meet?1:0)-this.mix)*e;const mixed=this.mix,k=v0.k,X=W/2+(this.meet?H*.008:0),Y=v0.y,wy=Y;
    this.screen={x:X,y:Y,k};
    this.yaw+=(((this.meet?0:still?0:(mouse.x-.5)*.8+sin(time*.45)*.06))-this.yaw)*ez(.06);
    const L=LIGHT[this.look.style]||LIGHT.photoreal;this.light=this.light.map((v,i)=>v+(L[i]-v)*e);const key=this.light.map(v=>v|0).join(',');
    this.lift+=((this.gone?0:1)-this.lift)*ez(this.meet?.028:.06);const show=this.lift;
    const cy=floor-H*.5,glow=g.createRadialGradient(X-H*.08,cy,0,X,cy+H*.05,H*.8);glow.addColorStop(0,`rgba(${key},${hot==='light'?.32:.17})`);glow.addColorStop(.5,`rgba(${key},.05)`);glow.addColorStop(1,`rgba(${key},0)`);g.fillStyle=glow;g.fillRect(0,0,W,H);
    g.save();g.translate(X,floor);g.scale(1,.16);const sh=g.createRadialGradient(0,0,0,0,0,H*.28);sh.addColorStop(0,`rgba(0,0,0,${.6*(1-mixed)*show})`);sh.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=sh;g.beginPath();g.arc(0,0,H*.28,0,7);g.fill();g.restore();
    if(word==='height'&&!this.near&&show>.5){const x=X+1.55*whole;g.strokeStyle=g.fillStyle=this.ruler;g.lineWidth=1.3;g.beginPath();g.moveTo(x,floor);g.lineTo(x,wy);g.moveTo(x-10,wy);g.lineTo(x+10,wy);for(let q=10;q<cm;q+=10){const y=floor-(floor-wy)*q/cm;g.moveTo(x-(q%50?3:7),y);g.lineTo(x,y)}g.stroke();g.font=`640 ${max(15,whole*.2)}px ${this.font}`;g.fillText(cm+' cm',x+18,wy+6)}
    // the points
    const cs=cos(this.yaw),sn=sin(this.yaw),grow=d*max(1,H/800)*(1.75+mixed*.75),drift=(this.meet?.004:.008*(1-mixed*.72)),sweep=this.scan&&!still?((time*.42)%1)*(this.meet?2.2:7.4)-.3:-9,n=this.dots.length;
    if(this.buf.length!==n*9)this.buf=new Float32Array(n*9);const o=this.buf;let q=0;
    // a small person packs the points together: dimmer, or they burn white
    const thin=min(1,Math.pow(k*d/grow/48,1.7));
    for(const p of this.dots){
      const t=p.to,v=ez(p.pull);p.x+=(t.x-p.x)*v;p.y+=(t.y-p.y)*v;p.z+=(t.z-p.z)*v;p.r+=(t.r-p.r)*v;p.g+=(t.g-p.g)*v;p.b+=(t.b-p.b)*v;p.a+=(t.a-p.a)*v;p.s+=(t.s-p.s)*v;p.h+=(t.h-p.h)*v;p.w+=(t.w-p.w)*v;
      let a=0,halo=0;const part=p.part,flesh=part==='body'||part==='outfit',turn=flesh||part==='near'?.5+.5*(1-min(1,max(0,p.y-1.1))):1;
      const x=X+(p.x*(turn===1?cs:1)+p.z*sn*turn+sin(time*.7+p.ph)*drift)*k,y=Y+(p.y+cos(time*.55+p.ph*1.3)*drift)*k;
      if(p.a>.012&&y>-6&&y<H+6){
        const lit=hot&&hot!=='light'&&(part===hot||hot==='body'&&part==='outfit'||hot==='skin'&&(part==='face'||flesh||part==='near'||part==='nose')||hot==='face'&&(part==='nose'||part==='near'));
        const pass=sweep>-9?Math.exp(-(((p.y-sweep)/(this.meet?.12:.3))**2)):0;
        const on=show*(hot&&hot!=='light'?lit?1.35:.5:1)*(sweep>-9?.5+pass*1.7:1);a=p.a*(.72+.28*sin(time*1.7+p.ph))*on;halo=p.h*on;
        if(flesh){const f=(1-mixed)*(p.y<1.14?max(0,(p.y-1.02)/.12):1);a*=f;halo*=f}
        else if(part==='near'){const f=mixed*(1-max(0,min(1,(p.y-1.35)/.85))*.85);a*=f;halo*=f}
        else a*=part==='hair'?.42+mixed*.62:part==='eyes'||part==='lips'||part==='brows'?.16+mixed*.66:.42+mixed*.54;
      }
      o[q++]=x/W*2-1;o[q++]=1-y/H*2;o[q++]=p.s*grow*(flesh?1:.7+mixed*.3);o[q++]=p.r/255;o[q++]=p.g/255;o[q++]=p.b/255;o[q++]=min(1,a*thin);o[q++]=halo;o[q++]=p.w*k*d*4.6;
    }
    this.shine(stars,PW,PH,n);
  }
  private shine(c:HTMLCanvasElement,w:number,h:number,n:number){
    let gl=this.gl;
    if(!gl){gl=this.gl=c.getContext('webgl',{premultipliedAlpha:true,antialias:false});if(!gl)return;const make=(kind:number,src:string)=>{const s=gl!.createShader(kind)!;gl!.shaderSource(s,src);gl!.compileShader(s);return s},p=gl.createProgram()!;
      gl.attachShader(p,make(gl.VERTEX_SHADER,'attribute vec3 p;attribute vec3 c;attribute vec3 a;uniform vec2 h;varying vec3 v;void main(){gl_Position=vec4(p.xy,0.,1.);gl_PointSize=h.x>0.?a.z:p.z*2.2;v=c*(h.x>0.?a.y*h.y:a.x);}'));
      gl.attachShader(p,make(gl.FRAGMENT_SHADER,'precision highp float;uniform vec2 h;varying vec3 v;void main(){float d=length(gl_PointCoord-.5)*2.;float g=pow(max(0.,1.-d),2.);gl_FragColor=vec4(v*(h.x>0.?g:smoothstep(.62,.28,d)+.22*g),0.);}'));
      gl.linkProgram(p);gl.useProgram(p);this.halo=gl.getUniformLocation(p,'h');gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());let from=0;for(const [name,size] of [['p',3],['c',3],['a',3]] as const){const at=gl.getAttribLocation(p,name);gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,size,gl.FLOAT,false,36,from);from+=size*4}gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE)}
    gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.bufferData(gl.ARRAY_BUFFER,this.buf,gl.DYNAMIC_DRAW);
    // first a wide faint halo for each point, which fills skin and cloth, then the point itself
    gl.uniform2f(this.halo!,1,.62/3.96);gl.drawArrays(gl.POINTS,0,n);gl.uniform2f(this.halo!,0,1);gl.drawArrays(gl.POINTS,0,n);
  }
  step(near:boolean){if(!this.hold)this.near=near}
  get seen(){return this.lift}
  get close(){return this.near}
}
