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

export function mountRoomPhotos(el,{label,signal,generate,report}) {
  const q=s=>el.querySelector(s);
  const room=q('[data-photo-room]'),light=q('[data-photo-light]'),guide=q('[data-photo-guide]'),make=q('[data-photo-make]'),all=q('[data-photo-all]'),save=q('[data-photo-save]'),note=q('[data-photo-note]'),canvas=q('canvas'),raw=q('[data-panorama-file]');
  let record,viewer,last='',camera='',submitted=false,serial=0;
  function update(r){
    if(!r?.plan)return;
    if(r.id!==record?.id){
      room.replaceChildren(...r.plan.floors.flatMap((f,i)=>f.rooms.map((v,j)=>new Option(f.name+' · '+v.name,'f'+i+'r'+j))));
      room.value=(r.panoramas||[]).find(k=>k.endsWith('-day'))?.split('-')[0]||room.options[0].value;
      light.value='day';guide.checked=false;
    }
    record=r;const key=room.value+'-'+light.value,ready=r.panoramas.includes(key);
    const running=['room-photography','planning','photographing','filming-day','filming-night','photo-film-day','photo-film-night'].includes(r.state);
    make.hidden=ready;make.disabled=submitted||running||!r.ready;
    all.hidden=Array.from(room.options).every(o=>r.panoramas.includes(o.value+'-'+light.value));all.disabled=make.disabled||running||submitted||!r.ready;
    q('[data-photo-film]').hidden=!all.hidden||Boolean(r.photoVideos?.[light.value]);q('[data-photo-film]').disabled=running||submitted;
    const movie=q('[data-photo-video]');movie.hidden=!r.photoVideos?.[light.value];if(!movie.hidden)movie.href='/api/canvas/location-tours/'+r.id+'/photo-'+light.value+'.mp4';
    const playback=q('[data-photo-playback]'),video=playback.querySelector('video');playback.hidden=movie.hidden;
    const src=playback.open&&!movie.hidden?movie.href:'';
    if(src&&video.src!==src)video.src=src;
    else if(!src&&video.hasAttribute('src')){video.removeAttribute('src');video.load();}
    q('[data-photo-position]').textContent=room.selectedOptions[0].text;
    const photographed=Array.from(room.options).filter(o=>r.panoramas.includes(o.value+'-'+light.value));
    for(const b of el.querySelectorAll('[data-photo-next],[data-photo-prev]'))b.disabled=photographed.length<2;
    guide.disabled=!ready;save.disabled=true;raw.hidden=!ready;
    const root='/api/canvas/location-tours/'+encodeURIComponent(r.id)+'/panorama-'+key;
    if(ready)raw.href=root+'.jpg';
    note.textContent=ready?label('드래그 또는 방향키로 둘러보기 · 휠로 확대','Drag or use arrow keys to look around · Scroll to zoom'):
      running?label('촬영 중 · 완성된 다른 방은 바로 볼 수 있어요.','Photography in progress · Finished rooms are available.'):
      label('이 방을 촬영하면 한 지점에서 천장과 바닥까지 둘러볼 수 있어요.','Photograph this room to look around from floor to ceiling.');
    const url=ready?root+(guide.checked?'-guide':'')+'.jpg':'';
    canvas.parentElement.hidden=!ready;
    if(last!==url||camera!==room.value){
      const n=++serial,reset=camera!==room.value;last=url;camera=room.value;
      if(ready&&!viewer)viewer=openPhotoView(canvas,signal);
      if(viewer)void viewer.load(url,reset).then(()=>{if(n===serial)save.disabled=!url;}).catch(e=>{if(n===serial&&!signal.aborted){last=null;report(e);}});
    }else save.disabled=!ready;
  }
  async function shoot(stop,film=false){
    submitted=true;update(record);
    try{await generate(stop,light.value,film);}catch(e){report(e);}finally{submitted=false;if(!signal.aborted)update(record);}
  }
  signal.addEventListener('abort',()=>{const video=q('[data-photo-playback] video');if(video?.hasAttribute('src')){video.removeAttribute('src');video.load();}},{once:true});
  q('[data-photo-playback]').addEventListener('toggle',()=>{if(record)update(record);},{signal});
  for(const input of [room,light,guide])input.addEventListener('change',()=>update(record),{signal});
  for(const [selector,step] of [['[data-photo-prev]',-1],['[data-photo-next]',1]])q(selector).addEventListener('click',()=>{
    const rooms=Array.from(room.options).filter(o=>record.panoramas.includes(o.value+'-'+light.value));
    const i=rooms.findIndex(o=>o.value===room.value);
    if(rooms.length){room.value=rooms[(i+step+rooms.length)%rooms.length].value;update(record);}
  },{signal});
  q('[data-photo-film]').addEventListener('click',()=>shoot('all',true),{signal});
  make.addEventListener('click',()=>shoot(room.value),{signal});all.addEventListener('click',()=>shoot('all'),{signal});
  save.addEventListener('click',()=>viewer?.save(record.name+'-'+room.selectedOptions[0].text+'-'+light.value+(guide.checked?'-3d':'')),{signal});
  return {update};
}
