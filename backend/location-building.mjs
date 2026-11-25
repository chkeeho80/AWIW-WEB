// The walk surface, wall apertures and camera path share one metre-based floor plan.
export const RISE = 3.35, HEIGHT = 3.13, EYE = 1.58, HALL = 1.48;
export const SAMPLE = 'lakeside-residence';
const fixture = (name, role, width, depth) => ({name, role, width, depth});
export const lakesidePlan = {
  name:'호숫가 주택 · Lakeside House', setting:'lake',
  floors:[
    {name:'1층',rooms:[fixture('거실','living',6.8,5.8),fixture('다이닝','dining',5.5,5.2),fixture('주방','kitchen',6.3,4.8),fixture('현관 라운지','entry',5.5,4.2)]},
    {name:'2층',rooms:[fixture('안방','bedroom',6.8,5.8),fixture('서재','study',5.5,5.2),fixture('침실 2','bedroom',6.3,4.8),fixture('욕실','bath',5.5,4.2)]}
  ]
};
const roles = [
  ['kitchen',/주방|부엌|kitchen|pantry/i],['bath',/욕실|화장실|bath|shower/i],
  ['bedroom',/침실|안방|bedroom|guest room|^bed$/i],['dining',/식당|다이닝|dining|restaurant|^table$/i],
  ['study',/서재|사무|library|office|study|^desk$|^shelf$/i],['living',/거실|응접|living|lounge|sofa/i],
  ['entry',/현관|접수|entry|foyer|lobby|bench/i]
];
function roleOf(room) {
  if(roles.some(([role])=>room.role===role))return room.role;
  for(const value of [room.name,room.fixture]) {
    const match=roles.find(([,pattern])=>pattern.test(value||'')); if(match)return match[0];
  }
  return 'room';
}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const span=(room,key)=>clamp(Number(room?.[key])||5,3,12);
export function buildBuilding(plan) {
  const wings=[0,1].map(side=>Math.max(3.6,...plan.floors.flatMap(f=>f.rooms.filter((_,i)=>i%2===side).map(r=>span(r,'width')))));
  const depths=plan.floors.map(f=>f.rooms.filter((_,i)=>i%2===0).map((r,i)=>Math.max(span(r,'depth'),span(f.rooms[2*i+1],'depth'))));
  const length=Math.max(...depths.map(row=>row.reduce((a,b)=>a+b,0)));
  const levels=plan.floors.map((f,level)=>{
    const rooms=[],walls=[],obstacles=[],surfaces=[];
    const wall=(axis,at,start,end,kind='solid',width=0,key='hall')=>{
      const center=(start+end)/2;
      walls.push({axis,at,start,end,kind,lo:center-width/2,hi:center+width/2,key});
    };
    const slab=(x,z,X,Z,key='hall')=>surfaces.push({x,z,X,Z,key});
    const sum=depths[level].reduce((a,b)=>a+b,0);
    let start=0;
    for(const [row,depth] of depths[level].entries()){
      const end=start+depth*length/sum;
      for(const side of [0,1]){
        const index=row*2+side,sign=side===0?-1:1,src=f.rooms[index];
        if(!src){wall('x',sign*HALL,start,end,'window',(end-start)*.62);continue;}
        const edge=sign*(HALL+wings[side]),x=Math.min(sign*HALL,edge),X=Math.max(sign*HALL,edge);
        const key='f'+level+'r'+index,role=roleOf(src),cx=(x+X)/2,cz=(start+end)/2;
        const room={...src,key,role,level,x,X,z:start,Z:end,cx,cz,sign};
        rooms.push(room);slab(x,start,X,end,key);
        wall('x',sign*HALL,start,end,'door',Math.min((end-start)*.64,['living','dining','entry'].includes(role)?2.8:1.6),key);
        wall('x',edge,start,end,'window',(end-start)*.76,key);
        if(row===0)wall('z',start,x,X,'window',(X-x)*.66,key);
        const last=!f.rooms[index+2];
        wall('z',end,x,X,last?'window':'solid',last?(X-x)*.65:0,key);
        const layout=furnitureFor(room);
        room.pieces=layout;
        for(const p of layout)if(p.solid)obstacles.push({x:p.x-p.w/2,X:p.x+p.w/2,z:p.z-p.d/2,Z:p.z+p.d/2});
      }
      start=end;
    }
    slab(-HALL,0,HALL,length);wall('z',0,-HALL,HALL,!level||plan.setting==='lake'&&level===1?'door':'window',1.8);
    // The return walkway AROUND the stair never covers the flight below it.
    slab(-4.35,length,4.35,length+1.65);
    slab(-4.35,length+1.65,-2.95,length+3.45);
    slab(2.95,length+1.65,4.35,length+3.45);
    wall('z',length,-4.35,-HALL);wall('z',length,HALL,4.35);
    wall('x',-4.35,length,length+3.45,'window',2.2);wall('x',4.35,length,length+3.45,'window',2.2);
    wall('z',length+3.45,-4.35,4.35,'window',6.8);
    if(!level)slab(plan.setting==='lake'?-HALL-wings[0]:-3,-4,plan.setting==='lake'?HALL+wings[1]:3,0,'terrace');
    if(plan.setting==='lake'&&level===1)slab(-HALL-wings[0],-1.85,HALL+wings[1],0,'balcony');
    return {name:f.name,rooms,walls,obstacles,surfaces};
  });
  const model={levels,length,wings,lake:plan.setting==='lake',name:plan.name};
  Object.assign(model,cameraRoute(model));
  return model;
}
function furnitureFor(room){
  const {x,X,z,Z,cx,role,sign}=room,w=X-x,d=Z-z;
  const pieces=[];
  function place(type,u,v,pw,pd,solid=true){
    // Positions are measured outwards from the doorway, keeping its middle aisle clear.
    const px=sign<0?X-w*u:x+w*u;
    pieces.push({type,x:px,z:z+d*v,w:Math.min(pw,w*.74),d:Math.min(pd,d*.45),solid});
  }
  if(role==='bedroom'){place('bed',.54,.78,2.05,2.15);place('lampTable',.82,.82,.42,.44);place('cabinet',.51,.09,2.2,.45);}
  else if(role==='living'){place('sofa',.58,.81,2.9,1.05);place('coffee',.73,.55,1.35,.62);place('chair',.76,.22,.74,.8);place('cabinet',.36,.07,2.25,.44);}
  else if(role==='kitchen'){place('kitchen',.53,.91,w*.8,.72);place('island',.61,.25,2.2,.9);place('stool',.65,.42,.35,.35);}
  else if(role==='dining'){place('dining',.63,.75,2.25,1);place('cabinet',.56,.09,2,.46);}
  else if(role==='study'){place('shelf',.53,.93,w*.8,.4);place('desk',.68,.24,1.82,.76);place('chair',.7,.42,.58,.54);}
  else if(role==='bath'){place('bath',.6,.79,2,.89);place('vanity',.43,.12,1.55,.55);}
  else {place(role==='entry'?'sofa':'cabinet',.61,.82,2.2,.8);place('lampTable',.74,.15,.55,.55);}
  if(w>4.4 && d>3.8)place('plant',.91,.1,.45,.45);
  return pieces;
}
const inside=(r,x,z)=>x>=r.x&&x<=r.X&&z>=r.z&&z<=r.Z;
export function roomAt(b,p){
  const level=clamp(Math.round((p.y-EYE)/RISE),0,b.levels.length-1),floor=b.levels[level];
  const room=floor.rooms.find(r=>inside(r,p.x,p.z));
  return {level,key:room?.key||(p.z<0?(level?'balcony':'entrance'):p.z>b.length?'stairs':'hall'),name:room?.name};
}
export function walk(b,p,forward,side=0){
  const dx=Math.sin(p.yaw)*forward+Math.cos(p.yaw)*side,dz=Math.cos(p.yaw)*forward-Math.sin(p.yaw)*side;
  const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.09));
  let out={...p};
  function step(x,z){
    const near=roomAt(b,out).level, floor=b.levels[near],L=b.length;
    const stair=z>=L+1.65&&z<L+3.34&&Math.abs(x)<2.95;
    let ground=near*RISE;
    if(stair){
      const rise=(x+2.95)*RISE/5.9,flight=Math.round((out.y-EYE-rise)/RISE);
      if(flight<0||flight+1>=b.levels.length||out.z<L+1.65&&Math.abs(out.x)<2.95)return;
      ground=flight*RISE+rise;
    }else{
      if(out.z>=L+1.65&&Math.abs(out.x)<2.95&&z<L+1.65)return;
      if(!floor.surfaces.some(r=>inside(r,x,z)))return;
    }
    if(Math.abs(out.y-EYE-ground)>.18)return;
    for(const w of floor.walls){
      const along=w.axis==='x'?z:x,across=w.axis==='x'?x:z;
      if(Math.abs(across-w.at)<.18&&along>w.start-.14&&along<w.end+.14&&!(w.kind==='door'&&along>w.lo+.14&&along<w.hi-.14))return;
    }
    if(floor.obstacles.some(s=>x>s.x-.10&&x<s.X+.10&&z>s.z-.10&&z<s.Z+.10))return;
    out={...out,x,z,y:ground+EYE};
  }
  for(let i=0;i<n;i++){if(dx)step(out.x+dx/n,out.z);if(dz)step(out.x,out.z+dz/n);}
  return out;
}
function cameraRoute(b){
  const legs=[],stops=[];let duration=0,last;
  function mark(x,y,z,yaw,pitch=0,sweep=false){
    if(last&&!sweep)yaw=last.yaw+Math.atan2(Math.sin(yaw-last.yaw),Math.cos(yaw-last.yaw));
    const next={x,y,z,yaw,pitch};
    if(last){
      const seconds=Math.max(.32,Math.hypot(x-last.x,y-last.y,z-last.z)/1.85,Math.abs(yaw-last.yaw)/1.02);
      legs.push({start:duration,seconds,a:last,b:next});duration+=seconds;
    }last=next;
  }
  // An exterior pass approaches the front terrace before entering the same coordinate system.
  const radius=Math.max(13,b.length+3,b.levels.length*3.8),targetZ=b.length*.45,high=b.levels.length*RISE;
  for(let i=0;i<=12;i++){
    const angle=1.05*(1-i/12),x=radius*Math.sin(angle),z=targetZ-radius*Math.cos(angle);
    mark(x,high+2.7-i*.13,z,Math.atan2(-x,targetZ-z),-.32);
  }
  mark(0,EYE+1.3,-7,0,-.12);mark(0,EYE,-3,0);
  stops.push({key:'entrance',name:'현관',floor:0,at:duration});
  for(const [level,f] of b.levels.entries()){
    const y=level*RISE+EYE;
    for(const r of f.rooms){
      const yaw=r.sign*Math.PI/2,side=r.sign;
      mark(0,y,r.cz,0);mark(0,y,r.cz,yaw);
      const focus=r.pieces.find(p=>p.type!=='plant'),cx=side*(HALL+(r.X-r.x)*.48);
      mark(cx,y,r.cz,focus?Math.atan2(focus.x-cx,focus.z-r.cz):yaw,-.11);
      stops.push({key:r.key,name:r.name,floor:level,at:duration});
      mark(last.x,y,last.z,last.yaw+2*Math.PI,-.065,true);
      mark(last.x,y,last.z,-yaw);mark(0,y,r.cz,-yaw);
    }
    if(level+1<b.levels.length){const L=b.length;
      mark(0,y,L+.85,0);mark(-3.56,y,L+.85,-Math.PI/2);mark(-3.56,y,L+2.55,0);
      mark(-2.95,y,L+2.55,Math.PI/2,.13);mark(2.95,y+RISE,L+2.55,Math.PI/2,.13);
      mark(3.58,y+RISE,L+2.55,Math.PI/2);mark(3.58,y+RISE,L+.85,Math.PI);mark(0,y+RISE,L+.85,-Math.PI/2);
    }
  }
  return {legs,stops,duration};
}
export function buildingPose(model,t){
  const leg=model.legs.find(s=>t<s.start+s.seconds)||model.legs.at(-1);
  const f=clamp((t-leg.start)/leg.seconds,0,1),a=f*f*(3-2*f);
  return Object.fromEntries(Object.keys(leg.a).map(k=>[k,leg.a[k]+(leg.b[k]-leg.a[k])*a]));
}
