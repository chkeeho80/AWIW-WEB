import {buildBuilding, HALL, RISE} from './location-building.mjs';
const fail=message=>Object.assign(Error(message),{statusCode:400});
export const CAMERAS=['edit','follow','reverse'];
export const FPS=24, EDIT_FRAMES=240;
export function stageOptions(plan){
  const rooms=buildBuilding(plan).levels.flatMap(f=>f.rooms.map(r=>({key:r.key,name:f.name+' · '+r.name,role:r.role})));
  return {rooms,start:rooms.find(r=>r.role==='bedroom')?.key||rooms.at(-1).key,end:rooms.find(r=>r.role==='living')?.key||rooms[0].key};
}
// All positions use the same metres as the walkthrough. Keep enough clearance for a performer's torso.
function inRoomPath(room,begin,finish){
  const margin=.21,grid=.22;
  const clear=([x,z])=>x>=room.x+margin&&x<=room.X-margin&&z>=room.z+margin&&z<=room.Z-margin&&
    !room.pieces.some(p=>p.solid&&Math.abs(x-p.x)<p.w/2+margin&&Math.abs(z-p.z)<p.d/2+margin);
  const line=(a,b)=>{const n=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.08));for(let i=0;i<=n;i++)if(!clear([a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n]))return false;return true;};
  const points=new Map();
  for(let i=0;room.x+margin+i*grid<=room.X-margin;i++)for(let j=0;room.z+margin+j*grid<=room.Z-margin;j++){
    const p=[room.x+margin+i*grid,room.z+margin+j*grid];if(clear(p))points.set(i+','+j,p);
  }
  const closest=pos=>[...points].reduce((best,v)=>!best||Math.hypot(v[1][0]-pos[0],v[1][1]-pos[1])<Math.hypot(best[1][0]-pos[0],best[1][1]-pos[1])?v:best,null);
  const first=closest(begin),last=closest(finish);if(!first||!last)throw fail('There is no standing room here.');
  const queue=[first[0]],previous=new Map([[first[0],null]]);
  for(let n=0;n<queue.length&&!previous.has(last[0]);n++){const key=queue[n],[i,j]=key.split(',').map(Number);
    for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){
      const next=(i+di)+','+(j+dj);if(points.has(next)&&!previous.has(next)&&line(points.get(key),points.get(next))){previous.set(next,key);queue.push(next);}
    }
  }
  if(!previous.has(last[0]))throw fail('Furniture blocks this route. Choose another room.');
  const route=[];for(let key=last[0];key!==null;key=previous.get(key))route.unshift(points.get(key));
  if(clear(begin)&&line(begin,route[0]))route.unshift(begin);if(clear(finish)&&line(route.at(-1),finish))route.push(finish);
  const smooth=[route[0]];for(let i=0;i<route.length-1;){let j=route.length-1;while(j>i+1&&!line(route[i],route[j]))j--;smooth.push(route[j]);i=j;}
  return smooth;
}
export function stagePerformance(plan,spec){
  const b=buildBuilding(plan),rooms=b.levels.flatMap(f=>f.rooms),a=rooms.find(r=>r.key===spec.start),e=rooms.find(r=>r.key===spec.end);
  if(!a||!e)throw fail('Select the starting room and destination.');
  const react=spec.reactAt??7;if(typeof react!=='number'||!Number.isFinite(react)||react<0||react>9)throw fail('Choose a reaction time from 0 to 9 seconds.');
  const points=[];function mark(x,z,f){const p=[x,z,f*RISE];if(!points.length||Math.hypot(...p.map((v,i)=>v-points.at(-1)[i]))>.015)points.push(p);}
  const door=r=>r.sign*(HALL+.33);
  const destination=[e.sign*(HALL+(e.X-e.x)*.88),e.cz];
  const start=[a.sign*(HALL+(a.X-a.x)*.49),a.cz];
  if(a===e){for(const [x,z] of inRoomPath(e,start,destination))mark(x,z,e.level);}
  else{
    for(const [x,z] of inRoomPath(a,start,[door(a),a.cz]))mark(x,z,a.level);
    mark(0,a.cz,a.level);
    let f=a.level;
    while(f!==e.level){
      const d=Math.sign(e.level-f),side=-d;
      mark(0,b.length+.83,f);mark(side*3.62,b.length+.83,f);mark(side*3.62,b.length+2.55,f);
      mark(side*2.95,b.length+2.55,f);mark(-side*2.95,b.length+2.55,f+d);
      mark(-side*3.62,b.length+2.55,f+d);mark(-side*3.62,b.length+.83,f+d);mark(0,b.length+.83,f+d);f+=d;
    }
    mark(0,e.cz,e.level);
    for(const [x,z] of inRoomPath(e,[door(e),e.cz],destination))mark(x,z,e.level);
  }
  if(points.length<2)throw fail('Choose a longer path.');
  const sofa=e.pieces.find(p=>p.type==='sofa'),seat=sofa?[sofa.x,sofa.z-.20*sofa.d,e.level*RISE]:[door(e),e.z+.6,e.level*RISE];
  const cumulative=[0];for(let i=1;i<points.length;i++)cumulative.push(cumulative.at(-1)+Math.hypot(...points[i].map((v,k)=>v-points[i-1][k])));
  const distance=cumulative.at(-1),travel=Math.max(3,distance/1.65),duration=travel+2.5;
  function sample(t){
    const dist=Math.min(distance,Math.max(0,t)*distance/travel);let i=1;while(i<points.length-1&&cumulative[i]<dist)i++;
    const p=points[i-1],q=points[i],u=(dist-cumulative[i-1])/(cumulative[i]-cumulative[i-1]);return p.map((v,k)=>v+(q[k]-v)*u);
  }
  const edit=Array.from({length:EDIT_FRAMES},(_,n)=>{
    const sec=n/FPS;
    if(duration<=10)return 1+Math.round(sec*duration/10*FPS);
    // Ellipses in the edit preserve the actor's natural walking speed in the full take.
    const middle=Math.max(2.4,Math.min(duration-7.6,duration*.5-1.3));
    const t=sec<2.4?sec:sec<5?middle+sec-2.4:duration-5+sec-5;
    return 1+Math.round(t*FPS);
  });
  const reacted=edit[Math.round(react*FPS)],frames=[];
  for(let n=0;n<=Math.ceil(duration*FPS);n++){
    const t=n/FPS,p=sample(t),p0=sample(Math.min(travel-.32,t)-.22),p1=sample(Math.min(travel-.32,t)+.44),angle=Math.atan2(p1[0]-p0[0],p1[1]-p0[1]);
    frames.push({p,angle,dist:Math.min(travel,t)*distance/travel});
  }
  return {version:1,points,frames,edit,reacted,reactAt:react,start:a.key,end:e.key,seat,seated:Boolean(sofa),roomSign:e.sign,roomBounds:[e.x,e.X,e.z,e.Z],duration,travel,distance};
}
