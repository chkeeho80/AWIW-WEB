import * as T from './vendor/three.module.js';
import {GLTFLoader} from './vendor/GLTFLoader.js';

// The browser only displays Blender's published GLB. Positions in the camera manifest are Blender metres.
const world=p=>new T.Vector3(p[0],p[2],-p[1]);
export async function openHouseModel(canvas,url,model,signal,environment){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  const scene=new T.Scene();scene.background=new T.Color(0xc8c4ba);
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.6));renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;
  const camera=new T.PerspectiveCamera(60,1,.04,300);
  const furnished=['studio','authored'].includes(model.interior?.collection);
  scene.add(new T.HemisphereLight(0xfff1d5,0xa4a89e,furnished ? .48 : 2.6));
  const sun=new T.DirectionalLight(0xffdfaa,3.2);sun.position.set(-8,15,7);scene.add(sun);
  const fill=new T.DirectionalLight(0xb1cadb,1.1);fill.position.set(5,7,-9);scene.add(fill);
  let sky;
  if(furnished){
    sun.position.set(-18,10,10);sun.intensity=2.35;fill.intensity=.32;
    renderer.shadowMap.enabled=true;renderer.shadowMap.autoUpdate=false;
    sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
    const span=Math.max(model.width,model.depth)*.91;
    Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:.1,far:60});
    sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=.014;
  }
  let glb,scope='exterior',target,eye,yaw=0,pitch=0,distance,az=-.63,elev=.52,raf=0,last=0,drag;
  let eyeLevel=1.62;
  const furniture=[],keys=new Set(),opts={signal},floorHeight=model.storey;
  function dispose(){
    cancelAnimationFrame(raf);observer.disconnect();keys.clear();
    const geo=new Set(),mats=new Set(),tex=new Set();glb?.traverse(o=>{if(o.geometry)geo.add(o.geometry);for(const m of [].concat(o.material||[])){mats.add(m);for(const v of Object.values(m))if(v?.isTexture)tex.add(v);}});
    for(const v of [...tex,...mats,...geo])v.dispose();
    sky?.dispose();sun.shadow.dispose();renderer.dispose();renderer.forceContextLoss();
  }
  signal.addEventListener('abort',dispose,{once:true});
  function draw(){if(!glb||signal.aborted)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;if(w<1||h<1)return;
    const size=renderer.getSize(new T.Vector2());if(size.x!==w||size.y!==h)renderer.setSize(w,h,false);
    camera.aspect=w/h;camera.updateProjectionMatrix();
    if(eye){camera.position.copy(eye);const cp=Math.cos(pitch);camera.lookAt(eye.x+Math.sin(yaw)*cp,eye.y+Math.sin(pitch),eye.z-Math.cos(yaw)*cp);}
    else{const r=distance*(camera.aspect<1.25?1.36:1);camera.position.set(target.x+r*Math.sin(az)*Math.cos(elev),target.y+r*Math.sin(elev),target.z+r*Math.cos(az)*Math.cos(elev));camera.lookAt(target);}
    renderer.render(scene,camera);
  }
  function navigate(x,y){
    const oldX=eye.x,oldY=-eye.z,foot=eye.y-eyeLevel,half=model.width/2,front=-model.depth/2,back=-front;
    if(x< -half+.17||x>half-.17||y>back-.18||y<front+.17)return;
    const floor=Math.max(0,Math.min(model.levels-1,Math.round(foot/floorHeight)));
    const rooms=model.rooms.filter(r=>r.floor===floor);
    for(const side of [-1,1]){
      const wall=side*model.hall;
      if(Math.min(x,oldX)<=wall+.09&&Math.max(x,oldX)>=wall-.09&&!rooms.some(r=>Math.sign(r.door[0])===side&&(r.openHall?y>r.bounds[2]+.15&&y<r.bounds[3]-.15:Math.abs(y-r.door[1])<.48)))return;
      if(x*side>model.hall+.09)for(const r of rooms.filter(r=>Math.sign(r.door[0])===side)){
        const part=r.bounds[2];if(part>front+.1&&Math.min(y,oldY)<=part+.09&&Math.max(y,oldY)>=part-.09)return;
      }
    }
    if(furniture.some(b=>b.max.y>foot+.15&&b.min.y<foot+1.45&&x>b.min.x-.09&&x<b.max.x+.09&&-y>b.min.z-.09&&-y<b.max.z+.09))return;
    const [lo,hi,sw]=model.stair;let height=floor*floorHeight;
    if(Math.abs(x)<sw&&y>=lo&&y<=hi&&model.levels>1){
      const t=(y-lo)/(hi-lo),heights=Array.from({length:model.levels-1},(_,i)=>(i+t)*floorHeight);
      height=heights.reduce((a,b)=>Math.abs(a-foot)<Math.abs(b-foot)?a:b);
      if((Math.abs(oldX)>=sw||oldY<lo||oldY>hi)&&Math.abs(height-foot)>.20)return;
    }
    if(Math.abs(height-foot)>.23)return;
    eye.set(x,height+eyeLevel,-y);
  }
  function tick(now){raf=0;if(!eye||!keys.size||signal.aborted)return;
    const dt=Math.min(.055,(now-(last||now))/1000);last=now;
    const down=(a,b)=>keys.has(a)||keys.has(b)?1:0;
    const fw=down('w','arrowup')-down('s','arrowdown'),side=down('d','')-down('a','');
    yaw+=(down('arrowright','')-down('arrowleft',''))*dt*1.75;
    const rate=2.45*dt/(Math.hypot(fw,side)||1);
    navigate(eye.x+(fw*Math.sin(yaw)+side*Math.cos(yaw))*rate,-eye.z+(fw*Math.cos(yaw)-side*Math.sin(yaw))*rate);
    draw();raf=requestAnimationFrame(tick);
  }
  function select(view){
    if(furnished)renderer.shadowMap.needsUpdate=true;
    scope=view;const room=[...model.rooms,...(model.shots||[])].find(r=>r.id===scope),floor=/^floor-(\d+)$/.exec(scope);
    const idx=floor?Number(floor[1])-1:-1;
    glb?.traverse(o=>{if(o.name==='Roof'||o.name==='Site')o.visible=idx<0;const level=/^Level_(\d+)$/.exec(o.name);if(level)o.visible=idx<0||Number(level[1])-1===idx;});
    keys.clear();eye=null;az=-.64;elev=idx<0?.47:.89;distance=Math.max(model.depth,model.width)*(idx<0?1.64:1.34);
    target=new T.Vector3(0,idx<0?model.height*.42:idx*floorHeight+.65,0);
    if(room){eye=world(room.eye);const floor=room.floor??model.rooms.find(r=>r.id===room.roomId)?.floor??0;eyeLevel=eye.y-floor*floorHeight;const delta=world(room.aim).sub(eye).normalize();yaw=Math.atan2(delta.x,-delta.z);pitch=Math.asin(delta.y);}
    draw();
  }
  const observer=new ResizeObserver(()=>draw());observer.observe(canvas);
  try{
    const res=await fetch(url,{signal});if(!res.ok)throw Error('The Blender model could not be opened.');
    const manager=new T.LoadingManager();
    let missingImage=false;manager.onError=()=>{missingImage=true;};
    const loader=new GLTFLoader(manager);
    loader.register(parser=>{
      // Embedded maps are local blob images. Use the browser image loader (img-src).
      parser.textureLoader=new T.TextureLoader(manager);
      return {name:'AWIW_embedded_images'};
    });
    const content=await loader.parseAsync(await res.arrayBuffer(),'');glb=content.scene;
    if(missingImage)throw Error('The house materials could not be loaded. Reopen the model to try again.');
    if(signal.aborted){dispose();return;}
    scene.add(glb);glb.updateMatrixWorld(true);
    if(furnished){
      glb.traverse(n=>{
        if(!n.isMesh)return;
        n.receiveShadow=true;
        n.castShadow=![].concat(n.material).some(m=>m.transmission>.1||m.transparent&&m.opacity<.3);
      });
      if(model.environmentPreview||(environment?.provider==='polyhaven'&&environment.id==='lakeside_sunrise')){
        sky=await new T.TextureLoader().loadAsync(model.environmentPreview?new URL('environment.jpg',new URL(url,location.href)).href:'/public/media/location-tour/lakeside.jpg').catch(()=>null);
        if(signal.aborted){sky?.dispose();return;}
        if(sky){
          sky.mapping=T.EquirectangularReflectionMapping;sky.colorSpace=T.SRGBColorSpace;
          scene.environment=sky;scene.background=sky;scene.environmentIntensity=.78;
        }
      }
    }
    glb.traverse(n=>{if(n.name.startsWith('Furniture_-_')||n.name.startsWith('Furniture - ')||n.isMesh&&/^(Kitchen_cabinet_carcase|Seat_cushion|Mattress|Kitchen_cabinets|Island_stone|Writing_desk|Dining_tabletop|Stone_tub|Vanity)/i.test(n.name.replaceAll(' ','_')))furniture.push(new T.Box3().setFromObject(n));});
    select(scope);
  }catch(e){dispose();throw e;}
  canvas.addEventListener('pointerdown',e=>{canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];},opts);
  canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag[0],dy=e.clientY-drag[1];drag=[e.clientX,e.clientY];
    if(eye){yaw-=dx*.006;pitch=Math.max(-1.49,Math.min(1.49,pitch+dy*.006));}else{az-=dx*.006;elev=Math.max(.06,Math.min(1.55,elev+dy*.006));}draw();},opts);
  canvas.addEventListener('lostpointercapture',()=>{drag=null;},opts);
  canvas.addEventListener('wheel',e=>{if(eye)return;e.preventDefault();distance=Math.min(80,Math.max(4,distance*Math.exp(Math.sign(e.deltaY)*.1)));draw();},{...opts,passive:false});
  canvas.addEventListener('keydown',e=>{const key=e.key.toLowerCase();if(!/^(?:[wasd]|arrow(?:up|down|left|right))$/.test(key))return;e.preventDefault();
    if(!eye){if(key==='arrowleft'||key==='arrowright')az+=key==='arrowleft'?-.12:.12;else elev=Math.max(.08,Math.min(1.48,elev+(key==='arrowup'?.10:-.10)));draw();return;}
    keys.add(key);if(!raf){last=0;raf=requestAnimationFrame(tick);}},opts);
  canvas.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()),opts);canvas.addEventListener('blur',()=>keys.clear(),opts);
  return {select,step(dir){if(!eye)return;const side=dir==='left'?-1:dir==='right'?1:0,fw=dir==='forward'?1:dir==='back'?-1:0;navigate(eye.x+.26*(fw*Math.sin(yaw)+side*Math.cos(yaw)),-eye.z+.26*(fw*Math.cos(yaw)-side*Math.sin(yaw)));draw();}};
}
