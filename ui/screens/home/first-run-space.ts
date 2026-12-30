import {clamp,gauss} from './light.ts';

export type Vector=[number,number,number];
/** Where it is seen from: round the middle, above the disc, how far away, and what lies in the middle of the screen. */
export type View={yaw:number;pitch:number;distance:number;x:number;y:number;
  /** How much of the sky is out, how much of the galaxy's own dust, and how far what was found has poured into it. */
  sky:number;galaxy:number;pour:number};
/** A cluster of lights, one for a file. `shown` is how much of it has come out, `lit` whether it comes along. */
export type Cluster={at:Vector;size:number;count:number;shown:number;lit:number};
type Program={program:WebGLProgram;at:Record<string,WebGLUniformLocation|null>};
type Body={points:WebGLVertexArrayObject;buffers:WebGLBuffer[];count:number};

const CLUSTERS=8;
/** More files than this share their lights. */
export const LIGHTS=150000;
const DUST=26000,SKY=34000,SCATTERED=3500,FOCAL=1/Math.tan(23*Math.PI/180);
const loose=()=>gauss()*.5;

const LOOK=`uniform mat3 uTurn;uniform vec3 uEye;uniform vec2 uFocal;uniform float uPixel,uTime;
  vec3 heat(float t){return t<.5?mix(vec3(1.,.70,.46),vec3(1.,.93,.84),t*2.):mix(vec3(1.,.93,.84),vec3(.62,.76,1.),t*2.-1.);}
  void nowhere(){gl_Position=vec4(9.,9.,9.,1.);gl_PointSize=1.;}`;
// Every light has two places: in the cluster it was found in, and on the arms of the one galaxy.
const LIGHT_PLACES=`#version 300 es
  precision highp float;layout(location=0)in vec4 found;layout(location=1)in vec4 arm;layout(location=2)in vec4 seed;
  ${LOOK}uniform vec4 uPlace[${CLUSTERS}];uniform vec2 uState[${CLUSTERS}];uniform float uDust,uPour,uSpin,uGas,uGalaxy,uFar;out vec3 vLight;out float vSoft;
  void main(){
    bool dust=uDust>.5;int id=int(found.w);vec4 place=dust?vec4(0.):uPlace[id];vec2 state=dust?vec2(uGalaxy,1.):uState[id];
    float turn=arm.y+uSpin*(.35+.65*exp(-arm.x*2.));vec3 there=vec3(cos(turn)*arm.x,arm.z,sin(turn)*arm.x)*15.,here=found.xyz*place.w+place.xyz;
    float t=clamp(uPour*1.55-seed.x*.55-arm.x*.12,0.,1.);t=dust?1.:t*t*t*(t*(t*6.-15.)+10.);
    vec3 way=there-here,p=mix(here,there,t);p+=sin(t*3.14159)*(cross(normalize(way+1e-3),vec3(.15,1.,.1))*length(way)*.22+vec3(seed.x-.5,seed.z-.5,seed.y)*1.6);
    if(dust)p=there*(1.25-.25*uGalaxy);
    vec3 q=uTurn*(p-uEye);float z=-q.z,wait=dust?seed.x*.6:seed.x*.75*(1.-seed.y);
    if(z<.25){nowhere();return;}
    float out1=smoothstep(wait,wait+(dust?.4:.25),state.x),warm=mix(.75,.25,arm.w)+(seed.z-.5)*.5,near=22./max(z,.6);
    gl_Position=vec4(q.xy*uFocal,0.,z);
    if(uGas>.5){
      // Some lights also carry the glow of the gas around them; in a small cluster all of them do.
      float few=step(1.5,seed.w);
      gl_PointSize=min(uPixel*near*(30.+seed.x*70.),300.*uPixel)*step(fract(seed.z*37.),mix(.3,1.,few*(1.-t)));
      vec3 gas=mix(vec3(.44,.5,.74),vec3(.98,.66,.46),smoothstep(.25,.9,t<.5?fract(seed.x*5.)*.8:arm.w));
      vLight=gas*.0034*out1*mix(state.y*mix(.9,1.9,few),state.y,t)*smoothstep(1.,5.,z);vSoft=1.;return;
    }
    float twinkle=.86+.14*sin(uTime*(.5+seed.z*1.4)+seed.x*90.),size=.95+seed.y*3.1*(.6+.4*near),blur=clamp(abs(z-uFar)/uFar-.35,0.,2.)*1.6;
    float light=(.075+seed.y*2.4)*twinkle*out1*(dust?1.:mix(seed.w,1.,t)*mix(.13*(1.-min(1.,uPour*3.)),1.,state.y));
    gl_PointSize=uPixel*clamp(size*pow(near,.38)+blur*.5,.9,4.6)*2.;
    vLight=heat(clamp(mix(seed.z,warm,t),0.,1.))*light*clamp(near,.35,1.25)*smoothstep(1.5,7.,z)/(1.+blur*blur*1.4);vSoft=0.;
  }`;
const SKY_PLACES=`#version 300 es
  precision highp float;layout(location=0)in vec4 star;${LOOK}uniform float uSky;out vec3 vLight;out float vSoft;
  void main(){
    vec3 q=uTurn*star.xyz;if(q.z>-.02){nowhere();return;}
    gl_Position=vec4(q.xy*uFocal,0.,-q.z);
    float seed=abs(star.w),hue=fract(seed*913.);bool river=star.w<0.;
    if(river&&hue<.3){vLight=mix(vec3(.46,.52,.72),vec3(.9,.66,.5),fract(hue*71.))*.0042*uSky;gl_PointSize=uPixel*(46.+seed*110.);vSoft=1.;return;}
    vLight=heat(hue)*(river?.34+pow(seed,7.)*.9:.3+pow(seed,9.)*1.5)*smoothstep(hue*.7,hue*.7+.3,uSky)*(.85+.15*sin(uTime*(.4+hue)+hue*70.));
    gl_PointSize=uPixel*(river?1.9:2.1+pow(seed,20.)*3.2);vSoft=0.;
  }`;
const POINT=`#version 300 es
  precision highp float;in vec3 vLight;in float vSoft;out vec4 colour;
  void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;colour=vec4(vLight*(vSoft>.5?pow(1.-d*d,2.6):exp(-d*d*9.)+.05*pow(1.-d,2.)),1.);}`;
// The finish: bright places lean over softly instead of burning out, and a breath of grain keeps the dark from banding.
const WHOLE=`#version 300 es
  void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;
const FINISH=`#version 300 es
  precision highp float;uniform sampler2D uImage;uniform float uTime;out vec4 colour;
  void main(){
    vec3 c=1.-exp(-texelFetch(uImage,ivec2(gl_FragCoord.xy),0).rgb*1.25);vec2 u=gl_FragCoord.xy/vec2(textureSize(uImage,0))-.5;
    c=pow(c+vec3(.0065,.008,.014)*(1.-dot(u,u)*1.6),vec3(.86));
    colour=vec4(c+(fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.23))+mod(uTime,10.))*43758.5)-.5)/200.,1.);
  }`;

/** A place in the galaxy: how far out, at which turn, above or below the disc, and how near the warm middle. */
function onArm(i:number):[number,number,number,number]{
  const kind=Math.random(),side=i%2;
  if(kind<.15)return [Math.abs(loose())*.12,Math.random()*Math.PI*2,loose()*.055,1];
  let away:number,turn:number,over:number;
  if(kind<.53){
    away=Math.min(1.25,-Math.log(1-Math.random()*.97)*.33+.03);turn=Math.random()*Math.PI*2;over=loose()*(.016+.05*Math.exp(-away*5));
  }else{
    away=.06+Math.random()**.72*1.04;
    const knot=Math.sin(away*23+side*2)*.07+Math.sin(away*51+side*4)*.045;
    turn=side*Math.PI+(i%5?0:1.1+away*.5)+Math.log(away*8+1)*2.35+knot+loose()*(.12+.3*Math.random()*Math.random())+(Math.random()<.2?Math.random()*.7:0);
    away+=loose()*.03;over=loose()*(.011+.04*Math.exp(-away*6));
  }
  return [away,turn,over,Math.exp(-away*3.2)];
}
/** Very many faint lights and a handful of bright ones, as real stars are; the fewer there are, the brighter each is. */
const brightness=(count:number)=>Math.random()**(count>1000?13:count>200?5:1.6);
const own=(count:number)=>count>1000?1:count>200?2.2:count>20?3.4:6;
/** A cluster has a dense heart, thin edges and a few knots of its own. */
function inCluster(knots:number[][],lean:number):Vector{
  const [kx,ky,kz,wide]=knots[Math.random()<.45?0:Math.floor(Math.random()*knots.length)] as [number,number,number,number];
  const away=wide*Math.sqrt(Math.max(Math.random(),.02)**-.75-1)*(Math.random()<.2?1.5:1),turn=Math.random()*Math.PI*2,down=Math.acos(2*Math.random()-1);
  const x=kx+away*Math.sin(down)*Math.cos(turn)*1.25,y=ky+away*Math.cos(down)*.72;
  return [x*Math.cos(lean)-y*Math.sin(lean),x*Math.sin(lean)+y*Math.cos(lean),kz+away*Math.sin(down)*Math.sin(turn)];
}
/** The far sky: scattered stars, and a faint river of them with dark lanes across the view. */
function farSky(){
  const stars=new Float32Array(SKY*4),length=Math.hypot(.62,.74,.26),pole=[.62/length,.74/length,.26/length] as Vector;
  const above=([x,y,z]:Vector)=>x*pole[0]+y*pole[1]+z*pole[2],unit=([x,y,z]:Vector):Vector=>{const l=Math.hypot(x,y,z)||1;return [x/l,y/l,z/l]};
  for(let i=0;i<SKY;){
    let star=unit([gauss(),gauss(),gauss()]);
    const river=i>SCATTERED;
    if(river){
      const to=loose()*.13-above(star);
      star=unit([star[0]+pole[0]*to,star[1]+pole[1]*to,star[2]+pole[2]*to]);
      const along=Math.atan2(star[1],star[0])*3+star[2]*4,over=above(star);
      const lane=Math.sin(along*2.1+over*22)*.5+Math.sin(along*4.7-over*31+1)*.32+Math.sin(along*9.3+over*17)*.2;
      if(lane>.18&&Math.abs(over)<.16&&Math.random()<.86||Math.sin(along*.8)<-.2&&Math.random()<.5)continue;
    }
    stars.set([...star,river?-Math.random():Math.random()],i++*4);
  }
  return stars;
}

/**
 * The space of the welcome. One light stands for one file: what was found lies there as clusters, and brought in it becomes
 * the arms of one galaxy. Nothing in it travels by itself; only the place it is seen from does.
 * On a PC without WebGL 2 it stays dark and everything else goes on.
 */
export class Space {
  view:View={yaw:0,pitch:.04,distance:30,x:0,y:0,sky:0,galaxy:0,pour:0};
  clusters:Cluster[]=[];
  /** The first one is always there: the galaxy's own dust, so that a few files make a galaxy too. */
  private bodies:Body[]=[];
  private readonly gl:WebGL2RenderingContext|null;
  private lights!:Program;
  private stars!:Program;
  private finish!:Program;
  private sky!:Body;
  private image!:{frame:WebGLFramebuffer;texture?:WebGLTexture};
  private spin=0;
  private turn=[1,0,0,0,1,0,0,0,1];
  private eye:Vector=[0,0,30];
  private width=1;
  private height=1;

  constructor(canvas:HTMLCanvasElement){
    const gl=this.gl=canvas.getContext('webgl2',{antialias:false,alpha:false,powerPreference:'high-performance'});
    if(!gl)return;
    // Light is added up far beyond white before the finish; without this the picture keeps only what fits.
    gl.getExtension('EXT_color_buffer_float');
    this.lights=this.program(LIGHT_PLACES,POINT);this.stars=this.program(SKY_PLACES,POINT);this.finish=this.program(WHOLE,FINISH);
    this.sky=this.body([farSky()]);
    this.bodies=[this.dust()];
    this.image={frame:gl.createFramebuffer()};
  }
  size(width:number,height:number,density:number){
    const {gl}=this;
    this.width=width;this.height=height;
    if(!gl)return;
    const wide=gl.canvas.width=Math.round(width*density),high=gl.canvas.height=Math.round(height*density);
    gl.deleteTexture(this.image.texture??null);
    gl.bindTexture(gl.TEXTURE_2D,this.image.texture=gl.createTexture());
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA16F,wide,high);
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.image.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.image.texture,0);
  }
  /** Gives the graphics memory back at once; a browser only keeps a few of these. */
  close(){this.gl?.getExtension('WEBGL_lose_context')?.loseContext()}

  /** Makes the lights of these clusters, at most CLUSTERS of them. */
  hold(clusters:Cluster[]){
    this.clusters=clusters;
    const {gl}=this;
    if(!gl)return;
    for(const {points,buffers} of this.bodies.splice(1)){gl.deleteVertexArray(points);buffers.forEach(buffer=>gl.deleteBuffer(buffer));}
    const files=clusters.reduce((sum,{count})=>sum+count,0),share=Math.min(1,LIGHTS/Math.max(1,files)),many=clusters.map(({count})=>Math.max(1,Math.round(count*share)));
    const total=many.reduce((a,b)=>a+b,0),found=new Float32Array(total*4),arm=new Float32Array(total*4),seed=new Float32Array(total*4);
    let k=0;
    many.forEach((lights,id)=>{
      const knots=Array.from({length:lights>1000?9:lights>100?3:1},(_,i)=>i?[loose()*.42,loose()*.26,loose()*.4,.1+Math.random()*.22]:[0,0,0,.26]);
      for(let i=0;i<lights;i++,k++){
        found.set([...inCluster(knots,id%2?.42:-.42),id],k*4);arm.set(onArm(k),k*4);
        seed.set([Math.random(),brightness(lights),Math.random(),own(lights)],k*4);
      }
    });
    if(total)this.bodies.push(this.body([found,arm,seed]));
  }
  private dust(){
    const arm=new Float32Array(DUST*4),seed=new Float32Array(DUST*4);
    for(let i=0;i<DUST;i++){arm.set(onArm(i),i*4);seed.set([Math.random(),brightness(DUST),Math.random(),1],i*4);}
    return this.body([new Float32Array(DUST*4),arm,seed]);
  }

  /** The point that deep in the space that is seen at this share of the screen before anything has moved. */
  place(across:number,down:number,z:number):Vector{
    const half=(30-z)/FOCAL;
    return [(across-.5)*2*half*this.width/this.height,(.5-down)*2*half,z];
  }
  /** Where a point of the space is on the screen, and how large a unit is there. */
  project([x,y,z]:Vector){
    const {turn:t,width,height}=this,dx=x-this.eye[0],dy=y-this.eye[1],dz=z-this.eye[2];
    const at=(row:number)=>t[row]!*dx+t[row+3]!*dy+t[row+6]!*dz,unit=FOCAL/Math.max(.01,-at(2))*height/2;
    return {x:width/2+at(0)*unit,y:height/2-at(1)*unit,unit};
  }

  /** `look` is how far the person leans to the side and up, in the pointer's shares of the screen. */
  tick(dt:number,time:number,[across,down]:[number,number]){
    const {yaw,pitch,distance,x,y}=this.view,a=yaw+across*.09,b=clamp(pitch+down*.06,-1.5,1.5);
    const [ca,sa,cb,sb]=[Math.cos(a),Math.sin(a),Math.cos(b),Math.sin(b)];
    this.spin+=dt*.035;
    this.eye=[x+sa*cb*distance,y+sb*distance,ca*cb*distance];
    this.turn=[ca,-sa*sb,sa*cb,0,cb,sb,-sa,-ca*sb,ca*cb];
    this.draw(time);
  }
  private program(places:string,light:string):Program{
    const gl=this.gl!,program=gl.createProgram();
    for(const [kind,source] of [[gl.VERTEX_SHADER,places],[gl.FRAGMENT_SHADER,light]] as const){
      const shader=gl.createShader(kind)!;
      gl.shaderSource(shader,source);gl.compileShader(shader);gl.attachShader(program,shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)&&!gl.isContextLost())console.error('The welcome sky:',gl.getProgramInfoLog(program));
    const names=Array.from({length:gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS)},(_,i)=>gl.getActiveUniform(program,i)!.name.replace('[0]',''));
    return {program,at:Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(program,name)]))};
  }
  private body(fields:Float32Array[]):Body{
    const gl=this.gl!,points=gl.createVertexArray();
    gl.bindVertexArray(points);
    const buffers=fields.map((numbers,slot)=>{
      const buffer=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,numbers,gl.STATIC_DRAW);
      gl.enableVertexAttribArray(slot);gl.vertexAttribPointer(slot,4,gl.FLOAT,false,0,0);
      return buffer;
    });
    return {points,buffers,count:fields[0]!.length/4};
  }
  private use({program,at}:Program,values:Record<string,number>){
    const gl=this.gl!;
    gl.useProgram(program);
    gl.uniformMatrix3fv(at.uTurn!,false,this.turn);gl.uniform2f(at.uFocal!,FOCAL*this.height/this.width,FOCAL);
    if(at.uEye)gl.uniform3fv(at.uEye,this.eye);
    for(const [name,value] of Object.entries({uPixel:gl.canvas.height/1080,...values}))gl.uniform1f(at[name]??null,value);
  }
  private draw(time:number){
    const {gl,lights,finish,sky,view,clusters}=this;
    if(!gl||gl.isContextLost())return;
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.image.frame);
    gl.viewport(0,0,gl.canvas.width,gl.canvas.height);
    gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
    this.use(this.stars,{uSky:view.sky,uTime:time});
    gl.bindVertexArray(sky.points);gl.drawArrays(gl.POINTS,0,sky.count);
    this.use(lights,{uPour:view.pour,uSpin:this.spin,uGalaxy:view.galaxy,uFar:view.distance,uTime:time});
    if(clusters.length){
      gl.uniform4fv(lights.at.uPlace!,clusters.flatMap(({at,size})=>[...at,size]));
      gl.uniform2fv(lights.at.uState!,clusters.flatMap(({shown,lit})=>[shown,lit]));
    }
    this.bodies.forEach(({points,count},i)=>{
      if(!i&&view.galaxy<.004)return;
      gl.uniform1f(lights.at.uDust!,i?0:1);gl.bindVertexArray(points);
      for(const gas of [1,0]){gl.uniform1f(lights.at.uGas!,gas);gl.drawArrays(gl.POINTS,0,count);}
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.BLEND);
    gl.useProgram(finish.program);gl.uniform1f(finish.at.uTime!,time);
    gl.bindTexture(gl.TEXTURE_2D,this.image.texture!);gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
}
