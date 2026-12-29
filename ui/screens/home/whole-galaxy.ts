import {motionReduced} from '../../parts/base.ts';
import {NUMBERS,layGalaxy,mix,type Days,type Vector} from './galaxy-stars.ts';
import {clamp,ease} from './light.ts';

type Parts={canvas:HTMLCanvasElement;label:HTMLElement;stage:HTMLElement};

/** Fewer works than this do not draw a galaxy. */
const ENOUGH=300;
/** The one night of the year it can be seen: the second of August. */
const isTheNight=(date:Date)=>date.getMonth()===7&&date.getDate()===2;

// Seconds the eye takes to stand back, and the lens it looks through.
const RISE=12,LENS=1.5;
const unitOf=([x,y,z]:Vector):Vector=>{const l=Math.hypot(x,y,z);return [x/l,y/l,z/l]};
const across=(a:Vector,b:Vector):Vector=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

const PLACES=`attribute vec4 at;attribute vec4 light;attribute float beat;
uniform mat3 view;uniform vec3 eye;uniform float turn,time,high,aspect,lit;varying vec4 seen;varying float cloud;
void main(){
  float s=sin(turn),c=cos(turn);vec3 e=view*(vec3(at.x*c-at.y*s,at.x*s+at.y*c,at.z)-eye);
  gl_Position=vec4(e.x*${LENS.toFixed(1)}/aspect,e.y*${LENS.toFixed(1)},e.z>.004?0.:2.*e.z,e.z);
  cloud=step(50.,at.w);float d=max(e.z,.02),wide=at.w*high/1000.*(cloud>.5?min(3.,1.6/d):clamp(1.5/d,.75,9.));
  float glimmer=mix(.78+.22*sin(time*(.7+fract(beat*7.)*1.8)+beat),1.,cloud),near=cloud>.5?smoothstep(.1,.9,e.z):smoothstep(.004,.05,e.z);
  seen=vec4(light.rgb,light.a*glimmer*near*lit);gl_PointSize=max(wide*2.2,1.5);
}`;
const LIGHTS=`precision mediump float;varying vec4 seen;varying float cloud;
void main(){
  float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;
  float g=cloud>.5?(1.-r)*(1.-r):exp(-r*r*5.)*(1.-r*.6)+.8*smoothstep(.34,0.,r);
  vec3 c=mix(seen.rgb,vec3(1.),cloud>.5?0.:.3*smoothstep(.5,0.,r))*seen.a*g;gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));
}`;

/** One night a year the eye can stand back out of the sky and see all of it at once: a galaxy of every work ever made. */
export class WholeGalaxy {
  days:Days=[];
  /** How far the eye has stood back, 0 to 1. */
  away=0;
  /** How much of that was in the last frame. */
  speed=0;
  private to=0;
  /** When it began to rise by itself; 0 once a hand is on the wheel. */
  private rising=0;
  private begun=0;
  private laid?:ReturnType<typeof layGalaxy>;
  private gl?:WebGLRenderingContext|null;
  private program?:WebGLProgram;
  private pointer?:{x:number;y:number};
  private readonly parts:Parts;
  private readonly dayName:(day:string)=>string;
  constructor(parts:Parts,signal:AbortSignal,dayName:(day:string)=>string){
    this.parts=parts;this.dayName=dayName;
    parts.stage.addEventListener('pointermove',({clientX,clientY})=>{
      const box=parts.stage.getBoundingClientRect(),zoom=box.width/parts.stage.clientWidth||1;
      this.pointer={x:(clientX-box.left)/zoom,y:(clientY-box.top)/zoom};
    },{signal});
    parts.stage.addEventListener('pointerleave',()=>{this.pointer=undefined;},{signal});
    signal.addEventListener('abort',()=>this.gl?.getExtension('WEBGL_lose_context')?.loseContext(),{once:true});
  }
  get due(){return isTheNight(new Date())&&this.gl!==null&&this.days.reduce((sum,[,count])=>sum+count,0)>=ENOUGH}
  get open(){return this.away>0||this.to>0}
  /** Stands back by itself, slowly. */
  rise(time:number){if(this.ready(time))this.rising=time;}
  back(){this.rising=0;this.to=0}
  /** The wheel stands back or comes in again; false when it is not about this. */
  travel(delta:number,time:number){
    if(!this.open&&(delta>=0||!this.due||!this.ready(time)))return false;
    this.rising=0;this.to=clamp(this.to-delta*.0011);
    return true;
  }
  draw(time:number,step:number){
    const before=this.away,{canvas,label}=this.parts;
    if(this.rising)this.away=this.to=Math.max(this.away,ease(clamp((time-this.rising)/RISE)));
    else this.away+=(this.to-this.away)*.045*step;
    if(!this.to&&this.away<.002)this.away=0;
    this.speed=step?(this.away-before)/step:0;
    canvas.hidden=!this.open;
    if(this.open)this.paint(time);
    else label.style.opacity='0';
  }
  /** Lays the stars on the graphics card the first time. */
  private ready(time:number){
    if(this.gl===null)return false;
    this.begun=time;
    const gl=this.gl??=this.parts.canvas.getContext('webgl',{antialias:false});
    if(!gl)return false;
    if(!this.program){
      const program=this.program=gl.createProgram()!;
      for(const [type,text] of [[gl.VERTEX_SHADER,PLACES],[gl.FRAGMENT_SHADER,LIGHTS]] as const){
        const shader=gl.createShader(type)!;
        gl.shaderSource(shader,text);gl.compileShader(shader);gl.attachShader(program,shader);
      }
      gl.linkProgram(program);gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
      let from=0;
      for(const [name,size] of [['at',4],['light',4],['beat',1]] as const){
        const at=gl.getAttribLocation(program,name);
        gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,size,gl.FLOAT,false,NUMBERS*4,from);from+=size*4;
      }
    }
    this.laid=layGalaxy(this.days);
    gl.bufferData(gl.ARRAY_BUFFER,this.laid.stars,gl.STATIC_DRAW);
    return true;
  }
  /** From inside the rim, where today stands, up and out until all of it is in sight. */
  private camera(k:number){
    const angle=mix(.35,-1.05,k),out=mix(.86,1.42,k**1.3),eye:Vector=[Math.cos(angle)*out,Math.sin(angle)*out,mix(.035,1.06,k*k*(3-2*k))];
    const ahead=unitOf([-eye[0],-eye[1],mix(0,-.05,k)-eye[2]]),side=unitOf(across(ahead,[0,0,1])),top=across(side,ahead),cos=Math.cos(.22*k),sin=Math.sin(.22*k);
    return {eye,ahead,right:side.map((x,i)=>x*cos+top[i]!*sin) as Vector,up:top.map((x,i)=>x*cos-side[i]!*sin) as Vector};
  }
  private paint(time:number){
    const {gl,program,laid}=this,{canvas,stage}=this.parts,still=motionReduced(),turn=still?0:(time-this.begun)*.018;
    const density=Math.min(2,devicePixelRatio*(stage.getBoundingClientRect().width/stage.clientWidth||1)),width=Math.round(stage.clientWidth*density),height=Math.round(stage.clientHeight*density);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    const {eye,ahead,right,up}=this.camera(still?1:this.away),at=(name:string)=>gl!.getUniformLocation(program!,name);
    gl!.viewport(0,0,width,height);gl!.clearColor(0,0,0,0);gl!.clear(gl!.COLOR_BUFFER_BIT);
    gl!.uniformMatrix3fv(at('view'),false,[right[0],up[0],ahead[0],right[1],up[1],ahead[1],right[2],up[2],ahead[2]]);
    gl!.uniform3fv(at('eye'),eye);
    // Seen from the side all of the middle lies in one line: it shines less until the eye is above it.
    const lit=ease(clamp(this.away*4.5))*(still?1:mix(.4,1,clamp(this.away*1.6)));
    for(const [name,value] of [['turn',turn],['time',time],['high',height],['aspect',width/height],['lit',lit]] as const)gl!.uniform1f(at(name),value);
    gl!.drawArrays(gl!.POINTS,0,laid!.stars.length/NUMBERS);
    this.nameDay(eye,right,up,ahead,turn);
  }
  /** The day of the star under the pointer. */
  private nameDay(eye:Vector,right:Vector,up:Vector,ahead:Vector,turn:number){
    const {label,stage}=this.parts,{stars,works,dayOf}=this.laid!,{pointer}=this,width=stage.clientWidth,height=stage.clientHeight;
    let best=-1,least=15**2;
    if(pointer&&this.away>.85){
      const sin=Math.sin(turn),cos=Math.cos(turn),lens=LENS*height/2;
      for(let i=0;i<works;i++){
        const o=i*NUMBERS,sx=stars[o]!,sy=stars[o+1]!,x=sx*cos-sy*sin-eye[0],y=sx*sin+sy*cos-eye[1],z=stars[o+2]!-eye[2];
        const far=ahead[0]*x+ahead[1]*y+ahead[2]*z,dx=width/2+(right[0]*x+right[1]*y+right[2]*z)/far*lens-pointer.x,dy=height/2-(up[0]*x+up[1]*y+up[2]*z)/far*lens-pointer.y,d=dx*dx+dy*dy;
        if(d<least){least=d;best=i;}
      }
    }
    label.style.opacity=best<0?'0':'1';
    if(best<0)return;
    label.textContent=this.dayName(this.days[dayOf[best]!]![0]);
    label.style.transform=`translate(${pointer!.x+16}px,${pointer!.y-28}px)`;
  }
}
