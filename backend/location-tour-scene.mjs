// All lengths are metres. Both the recorded camera and the visitor use these walls,
// door apertures, stair treads and texture coordinates. Each atlas is a 3 × 2 contact sheet.
const LEVEL = 3.2, CEILING = 2.95, EYE = 1.55;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export function buildTourScene(plan) {
  const faces = [], stops = [], legs = [], zones = [], solids=[];
  let duration = 0, current;
  function camera(x, y, z, yaw, seconds, pitch=0) {
    const next = { x, y, z, yaw, pitch };
    if (current) {
      const time = seconds ?? Math.max(.55, Math.hypot(x-current.x,y-current.y,z-current.z)/1.65, Math.abs(yaw-current.yaw)/1.6);
      legs.push({ start: duration, time, from: current, to: next });
      duration += time;
    }
    current = next;
  }
  function turn(x,y,z,yaw) {
    const nearest = current.yaw + Math.atan2(Math.sin(yaw-current.yaw), Math.cos(yaw-current.yaw));
    camera(x,y,z,nearest);
  }
  let atlas = 'hall', descriptions=plan.hallSurfaces||[];
  const lights=[];
  // Furnishings are actual volumes with their own grain, cloth and shaded faces.
  // They keep their silhouette when one walks past or films them from the other side.
  function furnishing(kind,roomWidth,z0,roomDepth,y,level,wallSide) {
    const W=Math.min(roomWidth*.48,kind==='bed'?1.55:kind==='desk'?1.8:1.5);
    const D=Math.min(roomDepth*.34,kind==='bed'?1.95:kind==='table'?.82:.65);
    const sign=wallSide==='back'?-1:1, z=sign===1?z0+.14:z0+roomDepth-.14;
    const x=roomWidth*.68;
    function block(cx,cz,w,d,bottom,h,tile,tint) {
      const l=cx-w/2,r=cx+w/2,a=cz-d/2,b=cz+d/2,low=y+bottom,high=low+h;
      const facesOfBox=[
        [[l,low,a],[r,low,a],[r,high,a],[l,high,a]],
        [[r,low,a],[r,low,b],[r,high,b],[r,high,a]],
        [[r,low,b],[l,low,b],[l,high,b],[r,high,b]],
        [[l,low,b],[l,low,a],[l,high,a],[l,high,b]],
        [[l,high,a],[r,high,a],[r,high,b],[l,high,b]]];
      for(const [i,points] of facesOfBox.entries())faces.push({points,tile,atlas,tint,light:[.88,.72,.82,.94,1.12][i],
        uv:[[.28,.71],[.72,.71],[.72,.31],[.28,.31]]});
    }
    const at=d=>z+sign*d,wood=[.88,.74,.58],linen=[.82,.87,.93],dark=[.42,.42,.4],teal=[.34,.61,.59];
    const mid=at(D/2);
    if(kind==='bed') {
      block(x,mid,W,D,.1,.27,4,wood);block(x,mid,W+.02,D,.37,.18,5,linen);
      block(x,at(.07),W+.12,.12,.12,.98,4,wood);
      block(x,at(D*.71),W+.05,D*.57,.53,.075,5,teal);
      for(const side of [-1,1])block(x+side*W*.23,at(D*.18),W*.40,D*.18,.54,.12,5,linen);
    }else if(kind==='sofa'||kind==='bench'){
      block(x,mid,W,D,.09,.26,4,wood);block(x,mid,W,D,.35,.14,5,teal);
      if(kind==='sofa'){block(x,at(.10),W,.18,.44,.47,5,teal);
        for(const side of [-1,1])block(x+side*(W/2-.07),mid,.14,D,.35,.29,5,teal);}
    }else if(kind==='shelf'){
      for(const side of [-1,1])block(x+side*(W/2-.035),mid,.07,D,.02,1.82,4,wood);
      for(const h of [0,.43,.89,1.35,1.79])block(x,mid,W,D,h,.055,4,wood);
      for(let i=0;i<7;i++)block(x-W*.38+i*W*.072,mid,W*.064,D*.63,.485,.23+(i%3)*.045,5,i%2?teal:dark);
    }else{
      const H=kind==='desk'?1.02:.75;
      for(const side of [-1,1])for(const end of [-1,1])block(x+side*(W/2-.09),mid+end*(D/2-.09),.09,.09,.02,H-.04,4,dark);
      if(kind==='desk')block(x,mid,W-.12,D-.14,.09,H-.14,4,wood);
      block(x,mid,W+.08,D+.06,H-.045,.075,4,wood);
    }
    solids.push({floor:level,x:x-W/2-.07,X:x+W/2+.07,z:mid-D/2-.07,Z:mid+D/2+.07});
  }
  function face(points, tile, uv = [[0,1],[1,1],[1,0],[0,0]]) {
    const detail=descriptions[tile]||'';
    const small=/key rack|key hook|rack for.*keys|wall clock|small mirror|framed photograph/i.test(detail);
    const material=tile>=4 || !/window|rack|clock|cabinet|wardrobe|shelv|frame|mirror|door|mural|panelled/i.test(detail);
    faces.push({ points, tile, atlas, uv, small, material, oneSide: points[0][1] !== points[2][1] && (atlas !== 'hall' || points[0][0] === 0 && points[1][0] === 0) });
  }
  function wall(x,z,X,Z,y,h,tile,lo=0,hi=1,bottom=0,top=1) {
    const a=x+(X-x)*lo,b=z+(Z-z)*lo,c=x+(X-x)*hi,d=z+(Z-z)*hi;
    face([[a,y+h*bottom,b],[c,y+h*bottom,d],[c,y+h*top,d],[a,y+h*top,b]],tile,
      [[lo,1-bottom],[hi,1-bottom],[hi,1-top],[lo,1-top]]);
  }
  function flat(x,z,X,Z,y,tile) { face([[x,y,z],[X,y,z],[X,y,Z],[x,y,Z]],tile); }
  function doorway(x,z,X,Z,y,tile,half) {
    const lo=.5-half,hi=.5+half;
    wall(x,z,X,Z,y,CEILING,tile,0,lo); wall(x,z,X,Z,y,CEILING,tile,hi,1);
    wall(x,z,X,Z,y,CEILING,tile,lo,hi,.77,1);
  }
  camera(-1, EYE, -2.4, 0);
  stops.push({ key:'entrance', name:plan.name, floor:0, at:0 });
  const length=Math.max(9,...plan.floors.map(f=>f.rooms.reduce((sum,r)=>sum+r.depth,0)));
  for (const [level,floor] of plan.floors.entries()) {
    const y=level*LEVEL, eye=y+EYE;
    atlas='hall';descriptions=plan.hallSurfaces||[];
    flat(-2.1,0,0,length,y,4); flat(-2.1,0,0,length,y+CEILING,5);
    if(level===plan.floors.length-1) flat(-3.9,0,-2.1,length,y+CEILING,5);
    wall(-3.9,0,-3.9,length,y,CEILING,1);
    wall(-3.9,length,0,length,y,CEILING,2);
    wall(-3.9,0,-2.1,0,y,CEILING,0);
    if (!level) { doorway(-2.1,0,0,0,y,0,.35); flat(-2.1,-3,0,0,y,4); }
    else wall(-2.1,0,0,0,y,CEILING,0);
    // The stairwell stays open over each flight. Landings join it to the corridor at both ends.
    if(!level)flat(-3.9,0,-2.1,length,y-.025,4);
    flat(-3.9,0,-2.1,1,y,4); flat(-3.9,7,-2.1,length,y,4);
    zones.push({ floor:level,x:-2.1,X:0,z:0,Z:length });
    if (!level) camera(-1,eye,.65,current.yaw);
    let z=0;
    for (const [index,room] of floor.rooms.entries()) {
      const key='f'+level+'r'+index, Z=z+room.depth, X=room.width, middle=(z+Z)/2;
      atlas='hall';descriptions=plan.hallSurfaces||[]; doorway(0,z,0,Z,y,3,.65/room.depth);
      atlas=key;descriptions=room.surfaces||[];
      flat(0,z,X,Z,y,4); flat(0,z,X,Z,y+CEILING,5);
      wall(0,z,X,z,y,CEILING,0); wall(X,z,X,Z,y,CEILING,1);
      if(index===0){atlas='hall';wall(0,z-.025,X,z-.025,y,CEILING,0);atlas=key;}
      // An actual ceiling practical gives both the day and night passes a light source.
      const cx=X*.52,cz=middle;
      lights.push({x:cx,y:y+CEILING-.12,z:cz,level,room:key});
      flat(cx-.24,cz-.10,cx+.24,cz+.10,y+CEILING-.045,5);
      faces.at(-1).emitter=true;
      wall(X,Z,0,Z,y,CEILING,2); doorway(0,Z,0,z,y,3,.65/room.depth);
      const fixture=room.fixture ?? (/bedroom|침실|bedroom/i.test(room.name+' '+room.look)?'bed':/reception|접수|안내/.test(room.name+' '+room.look)?'desk':'none');
      if(fixture!=='none')furnishing(fixture,X,z,room.depth,y,level,room.fixtureWall);
      zones.push({ floor:level,x:0,X,z,Z,key,middle });
      turn(-1,eye,middle,0); turn(-1,eye,middle,Math.PI/2);
      camera(X*.43,eye,middle,current.yaw);
      const lookAtBack=room.fixtureWall==='back';
      turn(current.x,eye,middle,lookAtBack?.83:2.30);
      stops.push({ key, name:room.name, floor:level, at:duration });
      const startYaw=current.yaw;
      camera(current.x,eye,middle,startYaw+Math.PI/2,2.2,.22);
      camera(current.x,eye,middle,startYaw+Math.PI,2.2,-.2);
      camera(current.x,eye,middle,startYaw+1.5*Math.PI,2.2,0);
      camera(current.x,eye,middle,startYaw+2*Math.PI,2.2,0);
      camera(current.x,eye,middle,current.yaw,1.25,.99);
      camera(current.x,eye,middle,current.yaw,2.25,-.98);
      camera(current.x,eye,middle,current.yaw,1.1,0);
      turn(current.x,eye,middle,-Math.PI/2); camera(-1,eye,middle,current.yaw);
      z=Z;
    }
    atlas='hall';descriptions=plan.hallSurfaces||[];
    for(let cz=1.4;cz<length;cz+=3.4){
      lights.push({x:-1,y:y+CEILING-.12,z:cz,level,room:'hall'});
      flat(-1.17,cz-.06,-.83,cz+.06,y+CEILING-.04,5);faces.at(-1).emitter=true;
    }
    if(z<length) wall(0,z,0,length,y,CEILING,3);
    if(level+1<plan.floors.length) {
      // All flights head in the same direction; stacked flights retain headroom.
      for(let n=0;n<18;n++){
        const start=1+n/3, h=y+LEVEL*(n+1)/18;
        flat(-3.9,start,-2.1,start+1/3,h,4);
        wall(-3.9,start,-2.1,start,h-LEVEL/18,LEVEL/18,4);
      }
      turn(-1,eye,.65,Math.PI); turn(-3,eye,.65,-Math.PI/2);
      turn(-3,eye,1,0); camera(-3,eye+LEVEL,7,current.yaw,4.8);
      camera(-3,eye+LEVEL,7.35,current.yaw); turn(-1,eye+LEVEL,7.35,Math.PI/2);
    }
  }
return { faces, stops, legs, duration, zones, solids, lights, length, floors:plan.floors.length };
}
export function tourPose(scene, time) {
  const leg=scene.legs.find(l=>time<l.start+l.time)||scene.legs.at(-1);
  const t=clamp((time-leg.start)/leg.time,0,1), f=t*t*(3-2*t);
  return Object.fromEntries(Object.keys(leg.from).map(k=>[k,leg.from[k]+(leg.to[k]-leg.from[k])*f]));
}

// Walk the same connected space by hand. Small steps keep the camera from
// crossing a partition between ticks; only door widths and landings connect zones.
export function walkTour(scene, pose, forward, side=0) {
  const dx=Math.sin(pose.yaw)*forward+Math.cos(pose.yaw)*side;
  const dz=Math.cos(pose.yaw)*forward-Math.sin(pose.yaw)*side;
  const steps=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.12));
  let p={...pose};
  const surface=(x,z,oldY)=>{
    const level=Math.max(0,Math.min(scene.floors-1,Math.round((oldY-EYE)/LEVEL)));
    if(x>=-2.1 && x<=0 && z>=0 && z<=scene.length)return {h:level*LEVEL,zone:'hall'};
    if(level===0 && z<0 && z>=-2.8 && x> -1.68 && x<-.42)return {h:0,zone:'entry'};
    if(x>0){
      if(scene.solids.some(s=>s.floor===level&&x>s.x&&x<s.X&&z>s.z&&z<s.Z))return null;
      const room=scene.zones.find(r=>r.key&&r.floor===level&&x<=r.X-.08&&z>r.z+.05&&z<r.Z-.05);
      return room?{h:level*LEVEL,zone:room.key,middle:room.middle}:null;
    }
    if(x< -2.1 && x>=-3.8 && z>=.05 && z<scene.length-.05){
      if(z<=1 || z>=7)return {h:level*LEVEL,zone:'landing'};
      const rise=LEVEL*(z-1)/6,flight=Math.round((oldY-EYE-rise)/LEVEL);
      return flight>=0&&flight<scene.floors-1?{h:flight*LEVEL+rise,zone:'stair'}:null;
    }
    return null;
  };
  for(let i=0;i<steps;i++){
    const x=p.x+dx/steps,z=p.z+dz/steps,from=surface(p.x,p.z,p.y),to=surface(x,z,p.y);
    if(!from||!to||Math.abs(to.h+EYE-p.y)>.16)break;
    if(from.zone!==to.zone){
      const room=from.middle!==undefined?from:to.middle!==undefined?to:null;
      if(room && (!(from.zone==='hall'||to.zone==='hall') || Math.abs(z-room.middle)>.54))break;
      if((from.zone==='entry'||to.zone==='entry') && !(x> -1.68 && x<-.42))break;
      if((from.zone==='stair'&&to.zone==='hall')||(from.zone==='hall'&&to.zone==='stair'))break;
      if(from.zone==='entry'&&to.zone!=='hall'||to.zone==='entry'&&from.zone!=='hall')break;
    }
    p={...p,x,y:to.h+EYE,z};
  }
  return p;
}
