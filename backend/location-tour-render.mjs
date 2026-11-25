// Perspective-correct scan conversion. Keeping one renderer makes a saved production
// still identical to a frame visited at that position on the tour. UVs are top-origin.
function cutNear(vertices) {
  const result=[];
  let a=vertices.at(-1);
  for(const b of vertices) {
    if ((a.z>.065)!==(b.z>.065)) {
      const t=(.065-a.z)/(b.z-a.z);
      result.push({x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y),z:.065,u:a.u+t*(b.u-a.u),v:a.v+t*(b.v-a.v)});
    }
    if(b.z>.065) result.push(b);
    a=b;
  }
  return result;
}
export function makeTourRenderer(scene, textures, width, height) {
  const pixels=new Uint8ClampedArray(width*height*4), depth=new Float32Array(width*height);
  const rgba=new Uint32Array(pixels.buffer), focal=width*.64;
  const lightSize=32;
  // Bake incident light in world coordinates once. A wall split by a door retains
  // a continuous falloff, and floor, furniture and ceiling share the same lamps.
  const lighting=new Map(scene.faces.map(face=>{
    const map=new Float32Array(lightSize*lightSize),[a,b,,d]=face.points,[uv0,uv1,,uv3]=face.uv;
    const level=Math.floor((a[1]+.10)/3.2);
    const nearby=scene.lights.filter(l=>l.level===level&&l.room===face.atlas);
    for(let y=0;y<lightSize;y++)for(let x=0;x<lightSize;x++){
      const u=((x+.5)/lightSize-uv0[0])/(uv1[0]-uv0[0]),v=((y+.5)/lightSize-uv0[1])/(uv3[1]-uv0[1]);
      const wx=a[0]+(b[0]-a[0])*u+(d[0]-a[0])*v,wy=a[1]+(b[1]-a[1])*u+(d[1]-a[1])*v,wz=a[2]+(b[2]-a[2])*u+(d[2]-a[2])*v;
      let amount=0;for(const l of nearby){const dist=(l.x-wx)**2+(l.y-wy)**2+(l.z-wz)**2;amount+=1.55/(1+.55*dist);}
      for(const s of scene.solids){
        if(s.floor!==level||wy>level*3.2+.08)continue;
        const distance=Math.hypot(Math.max(s.x-wx,0,wx-s.X),Math.max(s.z-wz,0,wz-s.Z));if(distance<.55)amount-=.26*(1-distance/.55);
      }
      map[y*lightSize+x]=Math.max(-.22,Math.min(.79,amount));
    }
    return [face,map];
  }));
  const detailUv=v=>v<.31?v*.12/.31:v>.69?.88+(v-.69)*.12/.31:.12+(v-.31)*.76/.38;
  function render(pose, mode='day') {
    const night=mode==='night', cy=Math.cos(pose.yaw),sy=Math.sin(pose.yaw),cp=Math.cos(pose.pitch),sp=Math.sin(pose.pitch);
    rgba.fill(night?0xff271b12:0xffd8c6ad); depth.fill(0);
    for(const face of scene.faces) {
      const texture=textures[face.atlas];
      if(!texture) throw new Error('Missing photographic surface: '+face.atlas);
      const [a,b]=face.points;
      if(face.oneSide && (b[0]-a[0])*(pose.z-a[2])-(b[2]-a[2])*(pose.x-a[0])<=0) continue;
      const vertices=face.points.map(([x,y,z],i)=>{
        const dx=x-pose.x,dz=z-pose.z,dy=y-pose.y,forward=dx*sy+dz*cy;
        return {x:dx*cy-dz*sy,y:dy*cp-forward*sp,z:forward*cp+dy*sp,u:face.uv[i][0],v:face.uv[i][1]};
      });
      if(vertices.every(p=>p.z<=.065)) continue;
      const polygon=cutNear(vertices).map(p=>{const iz=1/p.z;return {x:width/2+p.x*focal*iz,y:height/2-p.y*focal*iz,iz,u:p.u*iz,v:p.v*iz};});
      if(polygon.length<3) continue;
      const lo=Math.max(0,Math.ceil(Math.min(...polygon.map(p=>p.y))-.5));
      const hi=Math.min(height,Math.ceil(Math.max(...polygon.map(p=>p.y))-.5));
      const tw=Math.floor(texture.width/3),th=Math.floor(texture.height/2);
      const ox=(face.tile%3)*tw,oy=Math.floor(face.tile/3)*th;
      const gain=(night?[.62,.47,.42,.48,.48,.38][face.tile]:[.99,.9,.86,.94,1,.91][face.tile])*(face.light||1);
      const [red,green,blue]=face.tint||[1,1,1];
      // Take the centre of shared material plates. An orthophoto of plaster may
      // still include a sliver of sky or a neighbouring surface at its edge.
      const inset=face.material?.24:.045, light=lighting.get(face);
      for(let y=lo;y<hi;y++){
        const row=y+.5;let left,right;
        for(let k=0;k<polygon.length;k++){
          const s=polygon[k],e=polygon[(k+1)%polygon.length];
          if((s.y<=row)===(e.y<=row))continue;
          const t=(row-s.y)/(e.y-s.y),v={x:s.x+(e.x-s.x)*t,iz:s.iz+(e.iz-s.iz)*t,u:s.u+(e.u-s.u)*t,v:s.v+(e.v-s.v)*t};
          if(!left)left=v;else right=v;
        }
        if(!right)continue;
        if(left.x>right.x)[left,right]=[right,left];
        const x0=Math.max(0,Math.ceil(left.x-.5)),x1=Math.min(width,Math.ceil(right.x-.5));
        if(x0>=x1)continue;
        const span=right.x-left.x,di=(right.iz-left.iz)/span,du=(right.u-left.u)/span,dv=(right.v-left.v)/span,offset=x0+.5-left.x;
        let iz=left.iz+di*offset,u=left.u+du*offset,v=left.v+dv*offset;
        for(let x=x0;x<x1;x++,iz+=di,u+=du,v+=dv) {
          const idx=y*width+x;
          if(iz<=depth[idx])continue;
          depth[idx]=iz;
          const U=Math.min(1,Math.max(0,u/iz)),V=Math.min(1,Math.max(0,v/iz));
          const su=face.small?detailUv(U):U,sv=face.small?detailUv(V):V;
          const tx=ox+1+Math.floor((inset+su*(1-2*inset))*(tw-3)),ty=oy+1+Math.floor((inset+sv*(1-2*inset))*(th-3)),i=(ty*texture.width+tx)*4,dst=idx*4;
          const incident=light[Math.min(31,Math.floor(V*32))*32+Math.min(31,Math.floor(U*32))];
          const shade=face.emitter?(night?2.2:1.22):night?gain*.59+incident*.74:gain*.86+incident*.29;
          pixels[dst]=texture.data[i]*shade*red*(night?1.08:1);
          pixels[dst+1]=texture.data[i+1]*shade*green*(night?.91:1);
          pixels[dst+2]=texture.data[i+2]*shade*blue*(night?.81:1);
        }
      }
    }
    return pixels;
  }
  return {render};
}
