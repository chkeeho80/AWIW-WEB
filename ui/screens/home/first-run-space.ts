type Vector=[number,number,number];
type Program={program:WebGLProgram;at:Record<string,WebGLUniformLocation|null>;fields:string[]};

const FOCAL=1/Math.tan(25*Math.PI/180),DEEP=120,STARS=5200,BODY=20480,SOURCES=6;
export const smooth=(u:number)=>u*u*(3-2*u);
/** Follows a value the same way at every frame rate. */
export const follow=(from:number,to:number,rate:number,dt:number)=>from+(to-from)*(1-Math.exp(-dt*rate));

const LOOK=`precision highp float;uniform vec2 uLook;uniform float uWide;
  vec4 see(vec3 p){float a=uLook.x,b=uLook.y;p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz;p.yz=mat2(cos(b),-sin(b),sin(b),cos(b))*p.yz;
    return vec4(p.x*${FOCAL}/uWide,p.y*${FOCAL},-p.z*.98,-p.z);}`;
// Every star is two points, its light and the end of its streak, so that one buffer draws both.
const STAR_PLACES=`${LOOK}attribute vec4 place;attribute vec4 seed;uniform float uGone,uSpeed,uFill,uPixel,uTime,uLine;varying vec4 vLight;
  void main(){float z=mod(place.z+uGone,${DEEP}.)-${DEEP}.;float far=smoothstep(${DEEP}.,70.,-z)*smoothstep(.5,5.,-z);z-=place.w*uSpeed*.055;
    gl_Position=see(vec3(place.xy,min(z,-.3)));
    float on=smoothstep(seed.x-.04,seed.x+.02,uFill),twinkle=.72+.28*sin(uTime*(.6+seed.y*1.6)+seed.z*40.);
    vec3 colour=mix(vec3(.74,.83,1.),vec3(1.,.86,.72),step(.72,seed.y));float light=on*far*twinkle*(.7+seed.w*seed.w*.7);
    vLight=vec4(colour,uLine>.5?light*(1.-place.w)*clamp(uSpeed*.05,0.,.9):light);
    gl_PointSize=clamp(uPixel*(.75+pow(seed.w,12.)*5.4)*26./max(-z,3.),1.2,uPixel*15.);}`;
const STAR_LIGHT=`precision highp float;uniform float uLine;varying vec4 vLight;
  void main(){float k=1.;if(uLine<.5){float d=length(gl_PointCoord-.5)*2.;k=exp(-d*d*16.)+.22*pow(max(0.,1.-d),2.);}gl_FragColor=vec4(vLight.rgb*vLight.a*k,1.);}`;
// What the folders hold, as one body: it leaves the suns it was found in and settles on the arms of a galaxy.
const BODY_PLACES=`${LOOK}attribute vec4 place;attribute vec4 seed;uniform vec3 uFrom[${SOURCES}],uAt;uniform float uPour,uTilt,uTime,uPixel,uShown;varying vec4 vLight;
  void main(){float t=smoothstep(0.,1.,clamp((uPour-seed.x)/.32,0.,1.));
    float turn=place.y+uTime*(.07+.09*(1.-place.x));vec3 arm=vec3(cos(turn)*place.x,place.z,sin(turn)*place.x)*12.5;
    arm.yz=mat2(cos(uTilt),-sin(uTilt),sin(uTilt),cos(uTilt))*arm.yz;arm+=uAt;
    vec3 from=uFrom[0];${Array.from({length:SOURCES-1},(_,i)=>`if(seed.z>${i+.5})from=uFrom[${i+1}];`).join('')}
    vec3 way=mix(from,arm,.5)+vec3(-(arm.y-from.y),arm.x-from.x,6.)*.55+(seed.xyw-.5)*5.,p=mix(mix(from,way,t),mix(way,arm,t),t);
    gl_Position=see(p);float on=step(seed.x,uPour)*smoothstep(0.,.06,t+.001);if(-p.z<.6)on=0.;
    vec3 tint=seed.w<.55?vec3(1.,.93,.84):seed.w<.86?vec3(.68,.8,1.):vec3(1.,.66,.4);tint=mix(tint,vec3(1.,.95,.88),exp(-place.x*7.));
    vLight=vec4(tint,uShown*on*(.95+pow(seed.w,6.)*1.2)*smoothstep(.6,6.,-p.z));
    gl_PointSize=clamp(uPixel*(.8+pow(fract(seed.w*17.3),10.)*3.)*30./max(-p.z,1.5),1.6,uPixel*15.);}`;
const BODY_LIGHT=`precision highp float;varying vec4 vLight;
  void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(vLight.rgb*(exp(-d*d*7.)+.12*pow(max(0.,1.-d),2.))*vLight.a,1.);}`;

const loose=()=>Math.random()+Math.random()+Math.random()-1.5;
function starFields(){
  const place:number[]=[],seed:number[]=[];
  for(let i=0;i<STARS;i++){
    // The first forty are there from the start; the others come out as the sky fills.
    const away=2.5+Math.random()**.6*70,turn=Math.random()*Math.PI*2,numbers=[i<40?0:Math.random(),Math.random(),Math.random(),Math.random()];
    for(const end of [0,1]){place.push(Math.cos(turn)*away,Math.sin(turn)*away*.8,-(i*7.13%DEEP),end);seed.push(...numbers);}
  }
  return {place,seed};
}
function armPlaces(){
  const place:number[]=[];
  for(let i=0;i<BODY;i++){
    const core=Math.random()<.2,away=core?Math.hypot(loose(),loose())*.17:Math.max(.02,Math.min(1.12,Math.random()**.7*.96+loose()*.05));
    const turn=core?Math.random()*Math.PI*2:i%2*Math.PI+Math.log(away*9+1)*2.9+loose()*(Math.random()<.4?1.7:.36);
    place.push(away,turn,loose()*(.02+.07*Math.exp(-away*6)),0);
  }
  return place;
}

/**
 * The space the welcome flies through: stars that streak with the speed, and one body of lights for what was found.
 * On a PC without WebGL it stays dark and everything else goes on.
 */
export class Space {
  /** How fast it is flown through, and how fast it should be. */
  speed=0;
  toSpeed=1.1;
  /** How much of the sky is out, 0 to 1. */
  filled=.012;
  fill=.02;
  /** The body: how far it has poured, how much of it is seen, where it lies and how it leans. */
  pour=0;
  shown=0;
  toShown=0;
  at:Vector=[0,0,-27];
  tilt=.95;
  private look=[0,0];
  private width=1;
  private height=1;
  private gone=0;
  private from:Vector[]=Array.from({length:SOURCES},()=>[0,0,-30]);
  private readonly gl:WebGLRenderingContext|null;
  private stars!:Program;
  private body!:Program;
  private fields!:Record<'starPlace'|'starSeed'|'bodyPlace'|'bodySeed',WebGLBuffer>;

  constructor(canvas:HTMLCanvasElement){
    this.gl=canvas.getContext('webgl',{antialias:false,alpha:false,powerPreference:'high-performance'});
    if(!this.gl)return;
    const {place,seed}=starFields();
    this.stars=this.program(STAR_PLACES,STAR_LIGHT);this.body=this.program(BODY_PLACES,BODY_LIGHT);
    this.fields={starPlace:this.field(place),starSeed:this.field(seed),bodyPlace:this.field(armPlaces()),bodySeed:this.field([])};
  }
  size(width:number,height:number,density:number){
    this.width=width;this.height=height;
    if(this.gl)Object.assign(this.gl.canvas,{width:width*density,height:height*density});
  }
  /** Gives the graphics memory back at once; a browser only keeps a few of these. */
  close(){this.gl?.getExtension('WEBGL_lose_context')?.loseContext()}
  /** The lights start from these places, each in the share it holds. */
  pourFrom(places:{at:Vector;weight:number}[]){
    const total=places.reduce((sum,{weight})=>sum+weight,0),seed:number[]=[];
    this.from=this.from.map((at,i)=>places[i]?.at??at);
    for(let i=0;i<BODY;i++){
      let left=Math.random()*total,source=places.findIndex(({weight})=>(left-=weight)<=0);
      if(source<0)source=0;
      seed.push(Math.random(),Math.random(),source,Math.random());
    }
    if(this.gl)this.fields.bodySeed=this.field(seed);
    Object.assign(this,{pour:0,shown:1,toShown:1,at:[0,0,-27],tilt:.95});
  }

  /** Where a point of the space is on the screen, and how large a unit is there. */
  project([x,y,z]:Vector){
    const [a,b]=this.look as [number,number],{width,height}=this;
    [x,z]=[Math.cos(a)*x+Math.sin(a)*z,-Math.sin(a)*x+Math.cos(a)*z];
    [y,z]=[Math.cos(b)*y+Math.sin(b)*z,-Math.sin(b)*y+Math.cos(b)*z];
    const unit=FOCAL/Math.max(.01,-z)*height/2;
    return {x:width/2+x*unit,y:height/2-y*unit,unit};
  }
  /** The point that deep in the space that is seen at this share of the screen. */
  place(across:number,down:number,z:number):Vector{return [(across-.5)*2*this.width/this.height*-z/FOCAL,(.5-down)*2*-z/FOCAL,z]}

  /** `pointer` is where the mouse is, from -.5 to .5 both ways. */
  tick(dt:number,time:number,pointer:[number,number]){
    this.speed=follow(this.speed,this.toSpeed,this.toSpeed>this.speed?3:2.4,dt);
    this.gone=(this.gone+this.speed*dt)%DEEP;
    this.filled=follow(this.filled,this.fill,1.4,dt);
    this.shown=follow(this.shown,this.toShown,3.4,dt);
    this.look=[follow(this.look[0]!,pointer[0]*.075+Math.sin(time*.13)*.012,2.2,dt),follow(this.look[1]!,pointer[1]*.05,2.2,dt)];
    this.draw(time);
  }
  /** How far the flight has come and where it looks, for what drifts with it. */
  get way(){return {far:this.gone/DEEP,look:this.look as [number,number]}}

  private program(places:string,light:string):Program{
    const gl=this.gl!,program=gl.createProgram();
    for(const [kind,source] of [[gl.VERTEX_SHADER,places],[gl.FRAGMENT_SHADER,light]] as const){
      const shader=gl.createShader(kind)!;
      gl.shaderSource(shader,source);gl.compileShader(shader);gl.attachShader(program,shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)&&!gl.isContextLost())console.error('The welcome sky:',gl.getProgramInfoLog(program));
    const names=Array.from({length:gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS)},(_,i)=>gl.getActiveUniform(program,i)!.name.replace('[0]',''));
    return {program,at:Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(program,name)])),fields:['place','seed']};
  }
  private field(numbers:number[]){
    const gl=this.gl!,buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(numbers),gl.STATIC_DRAW);
    return buffer;
  }
  private use({program,at,fields}:Program,buffers:WebGLBuffer[],values:Record<string,number>){
    const gl=this.gl!;
    gl.useProgram(program);
    gl.uniform2fv(at.uLook!,this.look);
    for(const [name,value] of Object.entries({uWide:this.width/this.height,uPixel:gl.canvas.height/1080,...values}))gl.uniform1f(at[name]??null,value);
    fields.forEach((name,i)=>{
      const slot=gl.getAttribLocation(program,name);
      gl.bindBuffer(gl.ARRAY_BUFFER,buffers[i]!);gl.enableVertexAttribArray(slot);gl.vertexAttribPointer(slot,4,gl.FLOAT,false,0,0);
    });
  }
  private draw(time:number){
    const {gl,stars,body,fields}=this;
    if(!gl||gl.isContextLost())return;
    gl.viewport(0,0,gl.canvas.width,gl.canvas.height);
    gl.clearColor(.0125,.0155,.031,1);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
    this.use(stars,[fields.starPlace,fields.starSeed],{uGone:this.gone,uSpeed:this.speed,uFill:this.filled,uTime:time,uLine:1});
    if(this.speed>.8)gl.drawArrays(gl.LINES,0,STARS*2);
    gl.uniform1f(stars.at.uLine!,0);gl.drawArrays(gl.POINTS,0,STARS*2);
    if(this.shown<.004)return;
    this.use(body,[fields.bodyPlace,fields.bodySeed],{uPour:this.pour,uTilt:this.tilt,uTime:time,uShown:this.shown});
    gl.uniform3fv(body.at.uFrom!,this.from.flat());gl.uniform3fv(body.at.uAt!,this.at);
    gl.drawArrays(gl.POINTS,0,BODY);
  }
}
