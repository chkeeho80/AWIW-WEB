// Render the same rectilinear camera as the Canvas still exporter, directly from a 360 photograph.
export function openPhotoView(canvas,signal) {
  const gl=canvas.getContext('webgl',{alpha:false,antialias:false,preserveDrawingBuffer:true});
  if(!gl)throw Error('WebGL is required to look around the photograph.');
  const shaders=[];
  function compile(type,source){
    const shader=gl.createShader(type);shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));return shader;
  }
  const program=gl.createProgram();
  gl.attachShader(program,compile(gl.VERTEX_SHADER,'attribute vec2 point; varying vec2 screen; void main(){screen=point;gl_Position=vec4(point,0.,1.);}'));
  gl.attachShader(program,compile(gl.FRAGMENT_SHADER,`precision highp float;
    varying vec2 screen; uniform sampler2D photo; uniform vec4 camera;
    void main(){
      float u=screen.x*camera.z*camera.w,v=screen.y*camera.z;
      float sy=sin(camera.x),cy=cos(camera.x),sp=sin(camera.y),cp=cos(camera.y);
      float f=cp-sp*v; vec3 ray=normalize(vec3(sy*f-cy*u,sp+cp*v,cy*f+sy*u));
      vec2 uv=vec2(fract(.5-atan(ray.x,ray.z)/6.28318530718),.5-asin(clamp(ray.y,-1.,1.))/3.14159265359);
      gl_FragColor=texture2D(photo,uv);
    }`));
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  const point=gl.getAttribLocation(program,'point');gl.enableVertexAttribArray(point);gl.vertexAttribPointer(point,2,gl.FLOAT,false,0,0);
  const camera=gl.getUniformLocation(program,'camera'),tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
  for(const [param,value] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,param,value);
  let yaw=-32,pitch=-9,fov=65,request=0,loaded=false,pointer;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  function draw(){
    const rect=canvas.getBoundingClientRect();if(!loaded||!rect.width||!rect.height)return;
    const scale=Math.min(devicePixelRatio||1,2,2000/rect.width);
    const w=Math.round(rect.width*scale),h=Math.round(rect.height*scale);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    gl.viewport(0,0,w,h);
    gl.uniform4f(camera,yaw*Math.PI/180,pitch*Math.PI/180,Math.tan(fov*Math.PI/360),w/h);gl.drawArrays(gl.TRIANGLES,0,3);
  }
  async function load(url,reset){
    const n=++request;loaded=false;gl.clear(gl.COLOR_BUFFER_BIT);
    if(reset){yaw=-32;pitch=-9;fov=65;}if(!url)return;
    const img=new Image();img.src=url;
    await img.decode();
    if(n!==request||signal.aborted)return;
    gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,img);
    loaded=true;draw();
  }
  const opts={signal};
  canvas.addEventListener('pointerdown',e=>{if(pointer)return;canvas.setPointerCapture(e.pointerId);pointer=[e.pointerId,e.clientX,e.clientY];canvas.focus({preventScroll:true});},opts);
  canvas.addEventListener('pointermove',e=>{if(!pointer||e.pointerId!==pointer[0])return;
    const degrees=fov/Math.max(canvas.clientHeight,1);yaw+=(e.clientX-pointer[1])*degrees;pitch=clamp(pitch+(e.clientY-pointer[2])*degrees,-90,90);pointer=[e.pointerId,e.clientX,e.clientY];draw();},opts);
  canvas.addEventListener('lostpointercapture',()=>pointer=null,opts);
  canvas.addEventListener('wheel',e=>{e.preventDefault();fov=clamp(fov+Math.sign(e.deltaY)*4,35,95);draw();},{signal,passive:false});
  canvas.addEventListener('keydown',e=>{
    const keys={ArrowLeft:[8,0],ArrowRight:[-8,0],ArrowUp:[0,8],ArrowDown:[0,-8]};
    const move=keys[e.key];if(!move)return;e.preventDefault();yaw+=move[0];pitch=clamp(pitch+move[1],-90,90);draw();
  },opts);
  const observer=new ResizeObserver(draw);observer.observe(canvas);
  signal.addEventListener('abort',()=>{request++;observer.disconnect();gl.deleteBuffer(buffer);gl.deleteTexture(tex);gl.deleteProgram(program);shaders.forEach(s=>gl.deleteShader(s));gl.getExtension('WEBGL_lose_context')?.loseContext();},{once:true});
  return {load,save(name){if(loaded){draw();const a=document.createElement('a');a.download=name+'.png';a.href=canvas.toDataURL('image/png');a.click();}}};
}
