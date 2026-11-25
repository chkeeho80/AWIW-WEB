import * as T from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import {RISE,HEIGHT,HALL} from '../backend/location-building.mjs';

const ASSETS='/public/media/location-tour/';
export async function openBuilding(canvas,model,{photos={},width=1000,height=600,fov=62}={}){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
  try{return await setup(renderer,model,photos,width,height,fov);}
  catch(error){renderer.dispose();renderer.forceContextLoss();throw error;}
}
async function setup(renderer,b,photos,width,height,fov){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(fov,width/height,.055,550);
  renderer.setSize(width,height,false);renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  const loader=new T.TextureLoader(),textures=new Set(),materials=new Set();
  async function texture(url){const t=await loader.loadAsync(url);textures.add(t);t.colorSpace=T.SRGBColorSpace;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());return t;}
  const [wood,sky,garden]=await Promise.all([texture(ASSETS+'oak.jpg'),b.lake?texture(ASSETS+'lakeside.jpg'):null,b.lake?texture(ASSETS+'garden.jpg'):null]);
  if(sky)sky.mapping=T.EquirectangularReflectionMapping;
  wood.wrapS=wood.wrapT=T.RepeatWrapping;
  function mat(color,more={}){const m=new T.MeshStandardMaterial({color,roughness:.72,...more});materials.add(m);return m;}
  const m={
    ivory:mat('#e4ddd0'),chalk:mat('#f6f0e2'),oak:mat('#c6a584',{map:wood}),wood:mat('#88694e',{map:wood}),roof:mat('#2f3b3e',{metalness:.32}),
    brass:mat('#ab8452',{metalness:.6,roughness:.31}),metal:mat('#363a36',{metalness:.48}),
    linen:mat('#c7bdab'),velvet:mat('#667b73'),rust:mat('#ad7156'),slate:mat('#515d60'),
    stone:mat('#c5bcb0'),dark:mat('#2d393a'),white:mat('#f6f3ea'),leaf:mat('#4f6751'),
    glaze:mat('#738878',{roughness:.24}),ground:mat('#848775'),lamp:mat('#ffdeb0',{emissive:'#ffb352',emissiveIntensity:.7}),
    rug:mat('#b1a894'),glass:mat('#c2d6d8',{transparent:true,opacity:.085,depthWrite:false,roughness:.12})
  };
  const matsByRoom=new Map();
  // An existing tour's photographic plates still belong to the same room and surface.
  await Promise.all(Object.entries(photos).map(async([key,url])=>{
    const atlas=await texture(url);
    matsByRoom.set(key,Array.from({length:6},(_,side)=>{
      const tile=atlas.clone();textures.add(tile);tile.repeat.set(1/3,1/2);tile.offset.set((side%3)/3,side<3?.5:0);tile.needsUpdate=true;
      return mat('#ffffff',{map:tile});
    }));
  }));
  const catalogue={sofa:'sofa_03',chair:'modern_arm_chair_01',coffee:'coffee_table_round_01',plant:'potted_plant_02',diningChair:'dining_chair_02',daybed:'vintage_day_bed'};
  const wanted=new Set(b.levels.flatMap(f=>f.rooms.flatMap(r=>r.pieces.map(p=>p.type))));
  if(wanted.has('dining'))wanted.add('diningChair');
  if(b.levels.some(f=>f.rooms.some(r=>r.role==='entry')))wanted.add('daybed');
  const placements=[],props=new Map(),loadedGeo=new Set(),gltf=new GLTFLoader();
  await Promise.all(Object.entries(catalogue).filter(([key])=>wanted.has(key)).map(async([key,id])=>{
    const {scene:object}=await gltf.loadAsync(ASSETS+'props/'+id+'.glb');
    object.traverse(n=>{if(!n.isMesh)return;n.castShadow=true;n.receiveShadow=true;loadedGeo.add(n.geometry);
      for(const material of [].concat(n.material)){materials.add(material);for(const v of Object.values(material))if(v?.isTexture)textures.add(v);}
    });
    const bounds=new T.Box3().setFromObject(object),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
    object.position.sub(new T.Vector3(center.x,bounds.min.y,center.z));
    const group=new T.Group();group.add(object);props.set(key,{group,size});
  }));
  function placeProp(key,x,z,w,d,rotation=0){
    const src=props.get(key);if(!src)return false;
    const clone=src.group.clone(true);const scale=Math.min(w/src.size.x,d/src.size.z);
    clone.scale.setScalar(scale);clone.position.set(x,0,z);clone.rotation.y=rotation;group.add(clone);placements.push({asset:catalogue[key],node:clone.children[0]});return true;
  }
  const floorWood=wood.clone();textures.add(floorWood);floorWood.repeat.set(2.4,2.3);floorWood.needsUpdate=true;
  const oakFloor=mat('#ecddc7',{map:floorWood,roughness:.53});
  const geo={box:new T.BoxGeometry(),ball:new T.SphereGeometry(.5,20,14),cylinder:new T.CylinderGeometry(.5,.5,1,24),shade:new T.CylinderGeometry(.32,.5,1,24),leaf:new T.SphereGeometry(.5,8,6)};
  const floors=[],caps=[],routeLines=[],marks=[],practicals=[],batches=new Map();
  let group=scene;
  const dummy=new T.Object3D();
  function shape(type,x,y,z,w,h,d,material,rz=0,ry=0,rx=0){
    if(Math.min(w,h,d)<.001)return;
    const id=group.id+'/'+type+'/'+material.id;
    if(!batches.has(id))batches.set(id,{group,type,material,matrices:[]});
    dummy.position.set(x,y,z);dummy.rotation.set(rx,ry,rz);dummy.scale.set(w,h,d);dummy.updateMatrix();
    batches.get(id).matrices.push(dummy.matrix.clone());
  }
  const box=(x,y,z,w,h,d,material)=>shape('box',x,y,z,w,h,d,material);
  const ell=(x,y,z,w,h,d,material)=>shape('ball',x,y,z,w,h,d,material);
  const cylinder=(x,y,z,w,h,d,material)=>shape('cylinder',x,y,z,w,h,d,material);
  const rail=(x,y,z,X,Y,Z,thick,material)=>{
    const v=new T.Vector3(X-x,Y-y,Z-z),len=v.length();dummy.position.set((x+X)/2,(y+Y)/2,(z+Z)/2);
    dummy.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize());dummy.scale.set(thick,len,thick);dummy.updateMatrix();
    const id=group.id+'/cylinder/'+material.id;
    if(!batches.has(id))batches.set(id,{group,type:'cylinder',material,matrices:[]});batches.get(id).matrices.push(dummy.matrix.clone());
  };
  function legs(x,z,w,d,h,material){for(const a of [-1,1])for(const c of [-1,1])cylinder(x+a*w*.42,h/2,z+c*d*.38,.055,h,.055,material);}
  function lamp(x,y,z){
    cylinder(x,y+.035,z,.23,.07,.23,m.brass);cylinder(x,y+.25,z,.035,.46,.035,m.brass);
    shape('shade',x,y+.48,z,.36,.27,.36,m.lamp);
  }
  function chair(x,z,w,d){
    legs(x,z,w*.87,d,.39,m.wood);box(x,.44,z,w,.14,d,m.linen);
    box(x,.70,z+d*.41,w,.48,.08,m.wood);box(x,.68,z+d*.35,w*.88,.32,.065,m.linen);
  }
  function plant(x,z){
    shape('shade',x,.24,z,.39,.46,.39,m.stone);for(let k=0;k<14;k++){const a=2.4*k,rad=.13+.12*Math.sin(k*1.7),Y=.72+.3*Math.cos(k*1.2);
      const X=x+Math.cos(a)*rad,Z=z+Math.sin(a)*rad;rail(x,.38,z,X,Y,Z,.016,m.leaf);
      shape('leaf',X,Y+.12,Z,.13,.36,.055,m.leaf,.5*Math.sin(a),a);}
  }
  function dresser(x,z,w,d,h){
    box(x,h/2,z,w,h,d,m.wood);
    for(let i=0;i<4;i++){const X=x-w/2+(i+.5)*w/4;
      box(X,h/2,z-d/2,w/4-.012,h-.06,.035,m.oak);box(X,h*.72,z-d/2-.025,.16,.018,.023,m.brass);}
    box(x,h+.025,z,w+.04,.05,d+.04,m.stone);
  }
  function dress(p,role){
    const {type,x,z,w,d}=p;
    const prop=type==='sofa'&&role==='entry'?'daybed':type;
    if(placeProp(prop,x,z,w,d,type==='sofa'||type==='chair'?Math.PI:0))return;
    if(type==='plant')return plant(x,z);
    if(type==='chair')return chair(x,z,w,d);
    if(type==='stool'){legs(x,z,w,d,.56,m.wood);cylinder(x,.61,z,w,.08,d,m.oak);return;}
    if(type==='bed'){
      box(x,.28,z,w,.36,d,m.wood);box(x,.53,z,w-.04,.22,d-.04,m.white);
      box(x,.74,z+d*.48,w+.12,1.1,.09,m.wood);
      box(x,.68,z-d*.13,w+.04,.1,d*.68,m.linen);
      box(x,.746,z-d*.28,w+.055,.045,d*.19,m.velvet);
      for(const sign of [-1,1])ell(x+sign*w*.236,.71,z+d*.28,w*.44,.17,d*.23,m.white);
      return;
    }
    if(type==='sofa'){
      legs(x,z,w,d,.15,m.wood);box(x,.3,z,w,.34,d,m.velvet);box(x,.66,z+d*.40,w,.59,.16,m.velvet);
      for(const s of [-1,1]){box(x+s*w*.46,.49,z,w*.09,.38,d,m.velvet);ell(x+s*w*.22,.51,z,w*.46,.22,d*.82,m.linen);
        shape('ball',x+s*w*.29,.74,z+d*.2,.42,.43,.18,s<0?m.rust:m.velvet,0,-s*.18,-.20);}
      return;
    }
    if(type==='lampTable'){cylinder(x,.28,z,w*.7,.51,d*.7,m.wood);cylinder(x,.55,z,w,.05,d,m.oak);lamp(x,.58,z);return;}
    if(type==='coffee'||type==='dining'||type==='desk'){
      const h=type==='coffee'?.36:.75;legs(x,z,w,d,h,m.wood);box(x,h,z,w,.065,d,m.oak);
      cylinder(x+w*.21,h+.12,z,.115,.21,.115,m.glaze);box(x-w*.22,h+.058,z,.28,.045,.2,m.chalk);
      if(type==='dining'){for(const a of [-1,1])for(const c of [-1,1])placeProp('diningChair',x+a*w*.31,z+c*d*.74,.52,.51,c<0?0:Math.PI);}
      return;
    }
    if(type==='shelf'){
      for(const s of [-1,1])box(x+s*w*.49,1.04,z,.055,2.08,d,m.wood);
      for(let j=0;j<5;j++){
        const y=.16+j*.46;box(x,y,z,w,.047,d,m.oak);
        if(j<4)for(let i=0;i<Math.floor(w/.099);i++){
          if((i+j*2)%14>9)continue;const h=.22+.1*(1+Math.sin(i*8+j))*.5;
          box(x-w/2+.12+i*.094,y+h/2+.026,z,.065,h,d*.75,[m.linen,m.velvet,m.rust,m.stone,m.dark][(i+j)%5]);
        }
      }return;
    }
    if(type==='bath'){
      ell(x,.34,z,w,.69,d,m.white);ell(x,.59,z,w*.86,.17,d*.76,m.glaze);
      cylinder(x+w*.48,.43,z,.035,.84,.035,m.brass);rail(x+w*.48,.84,z,x+w*.34,.84,z,.035,m.brass);return;
    }
    const h=type==='cabinet'?.68:.88;dresser(x,z,w,d,h);
    if(type==='kitchen'||type==='vanity'){box(x,h+.07,z,w*.27,.035,d*.64,m.dark);rail(x,h+.09,z+d*.24,x,h+.4,z+d*.24,.035,m.brass);rail(x,h+.4,z+d*.24,x,h+.4,z,.035,m.brass);}
    else {shape('shade',x+w*.27,h+.16,z,.2,.24,.2,m.glaze);box(x-w*.18,h+.068,z,.32,.06,.21,m.chalk);}
  }
  const L=b.length;
  for(const [n,f] of b.levels.entries()){
    group=new T.Group();scene.add(group);floors.push(group);const floorGroup=group;
    const cap=new T.Group();floorGroup.add(cap);caps.push(cap);
    for(const s of f.surfaces){
      const x=(s.x+s.X)/2,z=(s.z+s.Z)/2,w=s.X-s.x,d=s.Z-s.z,photo=matsByRoom.get(s.key);
      box(x,-.09,z,w,.18,d,photo?.[4]||oakFloor);
      if(s.key!=='terrace'&&s.key!=='balcony'){group=cap;box(x,HEIGHT+.03,z,w,.065,d,photo?.[5]||m.ivory);group=floorGroup;}
    }
    // The stairwell has a roof on the top storey only; its opening stays clear on the floors below.
    if(n===b.levels.length-1){group=cap;box(0,HEIGHT+.03,L+2.55,5.9,.065,1.8,m.ivory);group=floorGroup;}
    for(const w of f.walls){
      const photo=matsByRoom.get(w.key)?.[w.axis==='x'?(w.at>0?1:3):(w.at===0?0:2)];
      const panel=(a,c,low,top,mat,th=.15)=>{
        if(c<=a||top<=low)return;const mid=(a+c)/2,span=c-a,y=(low+top)/2,h=top-low;
        if(w.axis==='x')box(w.at,y,mid,th,h,span,mat);else box(mid,y,w.at,span,h,th,mat);
      };
      const wallMat=photo||m.ivory;
      const wall=(a,c,lo=0,hi=HEIGHT)=>{panel(a,c,lo,hi,wallMat);if(lo===0)panel(a,c,.02,.095,m.wood,.17);};
      if(w.kind==='solid'){wall(w.start,w.end);continue;}
      wall(w.start,w.lo);wall(w.hi,w.end);
      const sill=w.kind==='window'?.51:0,top=w.kind==='window'?HEIGHT-.29:2.52;
      wall(w.lo,w.hi,top,HEIGHT);
      if(sill){wall(w.lo,w.hi,0,sill);panel(w.lo,w.hi,sill,top,m.glass,.015);
        panel(w.lo-.06,w.hi+.06,sill-.04,sill+.04,m.oak,.21);
        const slots=Math.ceil((w.hi-w.lo)/1.8);
        for(let i=1;i<slots;i++){const a=w.lo+(w.hi-w.lo)*i/slots;panel(a-.023,a+.023,sill,top,m.metal,.08);}
      }
      for(const a of [w.lo,w.hi])panel(a-.04,a+.04,sill,top,m.metal,.17);
      panel(w.lo,w.hi,top-.045,top+.045,m.metal,.17);
    }
    if(b.lake&&n<2){
      const a=-HALL-b.wings[0],c=HALL+b.wings[1],front=n?-1.85:-4;
      for(let x=a+.08;x<c;x+=.95){
        if(!n&&Math.abs(x)<1.6)continue;
        cylinder(x,.43,front,.048,.86,.048,m.metal);
      }
      if(n)rail(a,.89,front,c,.89,front,.065,m.wood);
      else {rail(a,.89,front,-1.65,.89,front,.065,m.wood);rail(1.65,.89,front,c,.89,front,.065,m.wood);}
      for(const x of [a,c])rail(x,.89,front,x,.89,0,.065,m.wood);
    }
    for(const r of f.rooms){
      const x=r.cx,z=r.cz;
      if(['living','bedroom','study'].includes(r.role)){
        box(x,.009,z+.23,(r.X-r.x)*.68,.018,(r.Z-r.z)*.60,m.rug);
        for(const s of [-1,1])box(x,.021,z+.23+s*(r.Z-r.z)*.27,(r.X-r.x)*.64,.004,.017,m.linen);
      }
      for(const p of r.pieces)dress(p,r.role);
      if(!matsByRoom.has(r.key)){
        // Fixed architectural details move with the room on a cutaway.
        const wallZ=r.Z-.13,rw=r.X-r.x;
        if(r.Z<L-.05){
          const panelW=rw*.73;
          box(r.cx,1.54,wallZ,panelW,2.92,.04,m.wood);
          for(let k=0;k<Math.floor(panelW/.078);k++)box(r.cx-panelW/2+k*.078,1.54,wallZ-.032,.048,2.91,.045,m.oak);
          const artX=r.cx-.25;box(artX,1.7,wallZ-.09,1.24,1.21,.065,m.metal);box(artX,1.7,wallZ-.13,1.15,1.12,.03,m.chalk);
          ell(artX-.14,1.78,wallZ-.155,.57,.58,.012,m.rust);box(artX+.18,1.56,wallZ-.17,.28,.59,.011,m.velvet);
        }
        const outer=r.sign<0?r.x:r.X;
        for(const sign of [-1,1]){const cz=r.cz+sign*(r.Z-r.z)*.35;
          for(let k=0;k<6;k++)cylinder(outer-r.sign*(.15+.032*Math.sin(k*2)),1.61,cz+k*.051,.088,2.78,.115,m.linen);}
        group=cap;
        for(let k=0;k<Math.floor(rw/.19);k++)box(r.x+.13+k*.19,HEIGHT-.027,r.cz,.027,.055,r.Z-r.z,m.oak);
        group=floorGroup;
      }
      marks.push({key:r.key,name:r.name,level:n,x,z});
      group=cap;cylinder(x,HEIGHT-.18,z,.023,.34,.023,m.brass);shape('shade',x,HEIGHT-.41,z,.42,.28,.42,m.lamp);group=floorGroup;
      practicals.push([x,n*RISE+HEIGHT-.48,z]);
    }
    if(n+1<b.levels.length){
      const z=L+2.55;
      for(let i=0;i<20;i++){const x=-2.95+(i+.5)*5.9/20,h=(i+1)*RISE/20;
        box(x,h-.09,z,5.9/20+.012,.18,1.8,m.oak);
        if(i%2===0)for(const s of [-1,1])cylinder(x,h+.44,z+s*.86,.03,.9,.03,m.metal);
      }
      for(const s of [-1,1])rail(-2.95,.95,z+s*.86,2.95,RISE+.95,z+s*.86,.065,m.wood);
    }
    // Guard the open edge of the return walkway. Both landings remain accessible.
    if(b.levels.length>1){for(let k=0;k<=14;k++)cylinder(-2.9+k*5.8/14,.48,L+1.64,.025,.97,.025,m.metal);
      rail(-2.94,.98,L+1.64,2.94,.98,L+1.64,.053,m.oak);}
    const pts=[];for(const r of f.rooms)pts.push(new T.Vector3(0,.13,r.cz),new T.Vector3(r.sign*(HALL+(r.X-r.x)*.48),.13,r.cz),new T.Vector3(0,.13,r.cz));
    pts.unshift(new T.Vector3(0,.13,n?L+.85:-2));pts.push(new T.Vector3(0,.13,L+.85),new T.Vector3(-3.56,.13,L+.85),new T.Vector3(-3.56,.13,L+2.55));
    if(n+1<b.levels.length)pts.push(new T.Vector3(-2.95,.13,L+2.55),new T.Vector3(2.95,RISE+.13,L+2.55));
    const lineMat=new T.LineBasicMaterial({color:'#eb842c'});materials.add(lineMat);
    const line=new T.Line(new T.BufferGeometry().setFromPoints(pts),lineMat);floorGroup.add(line);routeLines.push(line);
  }
  const roof=new T.Group();scene.add(roof);group=roof;
  const upper=b.levels.at(-1);
  for(const s of upper.surfaces.filter(s=>!['terrace','balcony'].includes(s.key)))box((s.x+s.X)/2,0,(s.z+s.Z)/2,s.X-s.x+.22,.22,s.Z-s.z+.22,m.roof);
  box(0,0,L+2.55,6.05,.22,1.95,m.roof);
  roof.position.y=(b.levels.length-1)*RISE+HEIGHT+.18;
  group=scene;box(0,-.29,L*.5,b.wings[0]+b.wings[1]+3.8,.18,L+1.1,m.slate);
  if(garden){
    garden.wrapS=garden.wrapT=T.RepeatWrapping;garden.repeat.set(8,7);
    const turf=mat('#bbc5ae',{map:garden}),water=mat('#53868b',{metalness:.45,roughness:.20});
    box(0,-.48,L*.5+6,52,.22,L+30,turf);box(0,-.67,-43,120,.12,69,water);
    for(let i=0;i<26;i++)box(0,-.13,-3.9-i*.28,1.74,.16,.265,m.oak);
    for(const x of [-.75,.75])for(let i=0;i<4;i++)cylinder(x,-.58,-4.5-2*i,.11,.86,.11,m.wood);
  }
  for(const batch of batches.values()){
    const mesh=new T.InstancedMesh(geo[batch.type],batch.material,batch.matrices.length);
    batch.matrices.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));mesh.castShadow=batch.material!==m.glass;mesh.receiveShadow=true;batch.group.add(mesh);
  }
  const hemi=new T.HemisphereLight('#fff4e3','#c4aa8a',1.32);scene.add(hemi);
  const sun=new T.DirectionalLight('#ffdcaa',2.35);sun.position.set(-13,19,-8);sun.target.position.set(0,0,L*.46);scene.add(sun,sun.target);sun.castShadow=true;
  const range=Math.max(19,L*.85,b.levels.length*4);Object.assign(sun.shadow.camera,{left:-range,right:range,top:range,bottom:-range,near:.1,far:120});sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0004;sun.shadow.normalBias=.025;
  const bulbs=Array.from({length:3},()=>{const light=new T.PointLight('#ffbe78',10,10);scene.add(light);return light;});
  let current='',night=false,overview=true,cut=-1,showRoute=true;
  function configure(s){
    const stamp=[s.mode,s.view==='model',s.floor,s.route].join('/');
    if(current===stamp)return;current=stamp;night=s.mode==='night';overview=s.view==='model';cut=s.floor??-1;showRoute=s.route!==false;
    floors.forEach((g,i)=>{g.position.y=i*(overview&&cut===-1?RISE+2.6:RISE);g.visible=!overview||cut<0||cut===i;caps[i].visible=!overview||cut===-2;routeLines[i].visible=overview&&showRoute&&cut!==-2;});
    roof.visible=!overview||cut===-2;
    scene.background=overview||!sky?new T.Color(night?'#1c2b38':'#d6dfde'):sky;
    scene.environment=sky;scene.environmentIntensity=night?.13:.6;scene.backgroundIntensity=night?.12:1;scene.backgroundRotation.y=2.05;scene.environmentRotation.y=2.05;
    hemi.intensity=night?.45:1.52;sun.intensity=night?.18:2.55;sun.color.set(night?'#9ebcff':'#ffe2b6');
    renderer.toneMappingExposure=night?1.05:1.12;m.lamp.emissiveIntensity=night?2:.65;
  }
  function render(s){
    configure(s);
    if(overview){
      const y=cut<0?(b.levels.length-1)*(RISE+2.6)/2+1.3:cut*RISE+1.1;
      const r=Math.max(L+4,b.wings[0]+b.wings[1]+3,cut<0?b.levels.length*(RISE+2.6):0)*s.zoom*(camera.aspect<1.35?1.32:1);
      const z=L*.5+.5;camera.position.set(r*Math.sin(s.az)*Math.cos(s.el),y+r*Math.sin(s.el),z+r*Math.cos(s.az)*Math.cos(s.el));camera.lookAt(0,y,z);
    }else{
      const p=s.pose,cp=Math.cos(p.pitch);camera.position.set(p.x,p.y,p.z);
      camera.lookAt(p.x+Math.sin(p.yaw)*cp,p.y+Math.sin(p.pitch),p.z+Math.cos(p.yaw)*cp);
    }
    const nearest=practicals.map(p=>({p,d:camera.position.distanceToSquared(new T.Vector3(...p))})).sort((a,b)=>a.d-b.d);
    bulbs.forEach((light,i)=>{light.visible=!overview&&!!nearest[i];if(nearest[i])light.position.set(...nearest[i].p);light.intensity=night?22:5;});
    renderer.render(scene,camera);
  }
  function labels(){if(!overview||cut===-2)return [];return marks.filter(p=>cut===-1||cut===p.level).map(p=>{
    const pos=new T.Vector3(p.x,floors[p.level].position.y+1.6,p.z).project(camera);
    return {...p,u:(pos.x+1)*.5,v:(1-pos.y)*.5,visible:pos.z>-1&&pos.z<1};
  });}
  function resize(w,h){renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
  function dispose(){for(const g of loadedGeo)g.dispose();for(const g of Object.values(geo))g.dispose();for(const l of routeLines)l.geometry.dispose();
    scene.traverse(o=>{if(o.isInstancedMesh)o.dispose();});sun.shadow.dispose();materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());renderer.dispose();renderer.forceContextLoss();}
  function exportSet(){
    configure({view:'walk',mode:'day'});scene.updateMatrixWorld(true);
    const meshes={};
    for(const [key,g] of Object.entries(geo))meshes[key]={vertices:Array.from(g.attributes.position.array),uv:Array.from(g.attributes.uv.array),triangles:Array.from(g.index.array)};
    const surfaces=[],ids=new Map();
    function material(mat){
      if(ids.has(mat))return ids.get(mat);
      const id=surfaces.length;ids.set(mat,id);
      const url=mat.map?.image?.src, texture=url?new URL(url,location.href).pathname.split('/').pop():null;
      surfaces.push({name:Object.keys(m).find(key=>m[key]===mat)||'Surface '+id,color:mat.color.toArray(),roughness:mat.roughness,metal:mat.metalness,alpha:mat.opacity,emission:mat.emissive.toArray(),texture,repeat:mat.map?.repeat.toArray(),offset:mat.map?.offset.toArray()});
      return id;
    }
    const geometry=[...batches.values()].map(batch=>({shape:batch.type,material:material(batch.material),matrices:batch.matrices.map(local=>new T.Matrix4().multiplyMatrices(batch.group.matrixWorld,local).toArray())}));
    return {meshes,surfaces,geometry,props:placements.map(p=>({asset:p.asset,matrix:p.node.matrixWorld.toArray()})),lamps:practicals,lake:b.lake,name:b.name};
  }
  return {render,labels,resize,dispose,exportSet};
}
