import * as z from 'zod/v4';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

const finite=z.number().finite();
const vector=z.tuple([finite,finite,finite]);
const size=z.tuple(Array.from({length:3},()=>finite.min(.005).max(18)));
const color=z.string().regex(/^#[0-9a-fA-F]{6}$/);
const material=z.enum(['fabric','wood','metal','brass','stone','ceramic','glass','paint']);
export const designer=z.enum(['codex','claude','gemini','grok']);
export const props=['sofa_03','modern_arm_chair_01','dining_chair_02','coffee_table_round_01','potted_plant_02','vintage_day_bed','ceramic_vase_03','vintage_electric_kettle','bananas','atelier_linen_sofa','atelier_oak_sofa','atelier_velvet_sofa','atelier_leather_chair','atelier_tea_table','atelier_framed_print','atelier_table_radio','atelier_reading_lamp','atelier_flatweave'];
const forms=['sofa','chair','table','bed','cabinet','lamp','rug','curtain','panel','slatted_ceiling','vase','assembly',...props];
const part=z.strictObject({shape:z.enum(['rounded','ellipsoid','disc','cone','pillow','rail','sweep','turned']),at:vector,size,rotation:vector.optional(),material,color,points:z.array(vector).min(2).max(32).optional(),radius:finite.min(.003).max(.25).optional(),rings:z.array(z.tuple([finite.min(.001).max(1),finite.min(-.5).max(.5)])).min(2).max(36).optional()});
const itemSchema=z.strictObject({
  id:z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),name:z.string().trim().min(1).max(80),form:z.enum(forms),
  at:vector,size,yaw:finite.min(-360).max(360),material,color,accent:color.optional(),
  detail:z.enum(['rounded','tailored','fluted','arched','slender']).optional(),
  seatStyle:z.enum(['loose','crescent','chesterfield']).optional(),throw:z.boolean().optional(),parts:z.array(part).max(36).optional()
});
export const roomDesign=z.strictObject({intent:z.string().trim().min(1).max(800),items:z.array(itemSchema).min(1).max(36)});
const bad=message=>Object.assign(Error(message),{statusCode:422});
const short=n=>Math.round(n*100)/100;
export function roomContext(room,model){
  const [west,east,south,north]=room.bounds,local=p=>[short(p[0]-west),short(p[1]-south),short(p[2]-room.door[2])];
  return {id:room.id,name:room.name,kind:room.kind,width:short(east-west),depth:short(north-south),height:model.storey-.23,
    door:local(room.door),camera:local(room.eye),looksAt:local(room.aim),windows:[east<0?'west':'east',...(Math.abs(south+model.depth/2)<.02?['south']:[]),...(Math.abs(north-model.depth/2)<.02?['north']:[])]};
}
export function checkDesign(raw,context,objectId){
  const result=roomDesign.safeParse(raw);
  if(!result.success)throw bad(result.error.issues.slice(0,6).map(i=>i.path.join('.')+' '+i.message).join('; '));
  const design=result.data,ids=new Set();
  if(objectId&&(design.items.length!==1||design.items[0].id!==objectId))throw bad('Return exactly the selected object with the same id '+objectId);
  for(const item of design.items){
    if(ids.has(item.id))throw bad('Duplicate object ID '+item.id);
    ids.add(item.id);
    if(item.form==='assembly'&&!item.parts?.length)throw bad(item.id+' needs modeled parts.');
    const [x,y,z]=item.at,[width,depth,height]=item.size,angle=item.yaw*Math.PI/180;
    const a=Math.abs(Math.cos(angle)),b=Math.abs(Math.sin(angle)),hx=(a*width+b*depth)/2,hy=(a*depth+b*width)/2;
    if(x<hx-.035||x+hx>context.width+.035||y<hy-.035||y+hy>context.depth+.035||z<-.01||z+height>context.height+.05)throw bad(item.id+' crosses the room bounds. at is bottom center in metres; account for rotated size.');
    if(height+z>.12&&z<1.85){
      for(const [point,clearance,label] of [[context.door,.68,'doorway'],[context.camera,.22,'camera']]){
        const dx=point[0]-x,dy=point[1]-y;
        const ox=Math.max(0,Math.abs(dx*Math.cos(angle)+dy*Math.sin(angle))-width/2);
        const oy=Math.max(0,Math.abs(-dx*Math.sin(angle)+dy*Math.cos(angle))-depth/2);
        if(Math.hypot(ox,oy)<clearance)throw bad(item.id+' obstructs the '+label+'. Move it clear.');
      }
    }
    // Parts live inside a normalized design box; wide transforms cannot escape the room.
    for(const p of item.parts||[]){
      if(p.shape==='sweep'&&(!p.points||p.points.some(v=>v.some(q=>Math.abs(q)>.5))))throw bad(item.id+' needs a sweep path inside [-0.5,0.5] on each axis.');
      if(p.shape==='turned'&&!p.rings)throw bad(item.id+' needs a turned radius/height profile.');
      if(p.at.some(q=>Math.abs(q)>2)||p.size.some(q=>q>3)||p.rotation?.some(q=>Math.abs(q)>360))throw bad(item.id+' has invalid part coordinates.');
    }
  }
  return design;
}
export function checkCirculation(design,context){
  const solids=design.items.filter(i=>i.at[2]<1.7&&i.at[2]+i.size[2]>.20);
  if(!solids.length)return;
  const step=.18, cols=Math.ceil(context.width/step), rows=Math.ceil(context.depth/step);
  const free=(x,y)=>solids.every(i=>{
    const theta=i.yaw*Math.PI/180,dx=x-i.at[0],dy=y-i.at[1];
    const a=Math.max(0,Math.abs(dx*Math.cos(theta)+dy*Math.sin(theta))-i.size[0]/2);
    const b=Math.max(0,Math.abs(-dx*Math.sin(theta)+dy*Math.cos(theta))-i.size[1]/2);
    return Math.hypot(a,b)>=.30;
  });
  const points=new Map();
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=(i+.5)*step,y=(j+.5)*step;
    if(x>=.29&&y>=.29&&x<=context.width-.29&&y<=context.depth-.29&&free(x,y))points.set(j*cols+i,[x,y]);
  }
  const near=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
  const door=[context.door[0]<.1?.39:context.width-.39,context.door[1]];
  const start=[...points].sort((a,b)=>near(a[1],door)-near(b[1],door))[0];
  if(!start||near(start[1],door)>.38)throw bad('Clear standing space immediately inside the doorway.');
  const queue=[start[0]],seen=new Set(queue);
  for(let j=0;j<queue.length;j++)for(const key of [queue[j]-1,queue[j]+1,queue[j]-cols,queue[j]+cols]){
    if(!seen.has(key)&&points.has(key)&&near(points.get(key),points.get(queue[j]))<step*1.1){queue.push(key);seen.add(key);}
  }
  if(!queue.some(k=>near(points.get(k),context.camera)<.5))throw bad('Keep a continuous actor route from the door to the camera side of the room.');
  if(queue.length*step*step<Math.min(1.5,context.width*context.depth*.15))throw bad('Make enough connected standing space for the actors.');
}
export async function designRoom({think,provider,brief,room,model,openRooms,objectId,prior,reference,continuity,signal}){
  const context=roomContext(room,model);
  let attachments=[];
  if(reference){
    const bytes=await readFile(reference);
    attachments=[{id:'room-reference',name:room.id+'-day.jpg',kind:'image',mime:'image/jpeg',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),bytes}];
  }
  const prompt=[
    'You are the production designer of a persistent Blender drama set. Design the actual objects, silhouettes, relationships, composition and acting space in this measured room. Use the user language for item names and intent. Return a single JSON object only.',
    'Room geometry in metres, origin at southwest floor corner. Positive X east, Y north, Z up. at is bottom centre. At yaw 0 all furniture faces south (-Y), +90 faces east. The camera and doorway must stay clear. Design the view from the camera as well as its reverse; allow a 0.85m walking route. Respect neighbouring rooms, windows, and practical use. Use a coherent palette, lighting, wall treatment, textile or fine details suited to the actual brief. Furniture surfaces must support accessories physically. Avoid interpenetration. Available measured context: '+JSON.stringify(context),
    openRooms?.includes(room.id)||room.openHall?'The entire hall-facing wall is open. Keep a standing camera aisle and views into the facing kitchen clear.':'',
    'Room plan and adjacent spaces: '+JSON.stringify(model.rooms.map(r=>[r.floor+1,r.name,r.kind])),
    'Shape vocabulary: '+forms.join(', ')+'. Sofa/chair/bed include upholstery, lamp includes a practical light, panel has relief. Use the supplied artist-built or scanned furniture for realistic residential briefs. atelier_linen_sofa is a three-seat fabric sofa with loose pillows (2.54 x 0.95 x 1.03 m); atelier_velvet_sofa is a contemporary recessed-arm velvet sofa bed with tufted seats and tapered metal feet; atelier_oak_sofa is a wood-and-leather day sofa with woven cushions and fringed pillows, atelier_leather_chair is a cognac armchair, atelier_tea_table includes a tea service, atelier_flatweave has knotted ends, and atelier_framed_print, atelier_reading_lamp and atelier_table_radio are finished dressing. Use close-to-native proportions. Catalog meshes keep their authored finishes. For seats choose seatStyle crescent (continuous curved sculptural back) or chesterfield (deep button-tufting and scroll arms) or loose (separate tailored cushions); throw:true drapes a woven throw over a loose or chesterfield seat. Use these to differentiate silhouettes according to the brief. For a novel form use assembly, or supplement any form with parts. The renderer fits the completed object to its size. Do not choose a fixed furniture bundle. Aim for 6–12 deliberately chosen objects in a complete room, including substantial hero furniture. Use the brief to decide which forms to select or construct.',
    'Schema: {"intent":"specific design and circulation choices","items":[{"id":"stable-slug","name":"human-readable name","form":"sofa","at":[2,2,0],"size":[2.2,.94,.86],"yaw":0,"material":"fabric","color":"#897966","accent":"#534537","detail":"tailored","parts":[]}]}. Use strict JSON numbers (0.94, not .94). Materials: fabric wood metal brass stone ceramic glass paint. detail (optional): rounded, tailored, fluted, arched, slender. A part is {"shape":"rounded|ellipsoid|disc|cone|pillow|rail","at":[x,y,z],"size":[w,d,h],"rotation":[rx,ry,rz],"material":"wood","color":"#794e30"}. Part coordinates are normalized to object dimensions (center at 0,0,0.5; z is part centre); rotation in degrees. For bespoke bentwood or tubular frames use shape sweep, points:[[x,y,z],...] in [-0.5,0.5] relative to part size, radius in metres. For turned ceramics, flared architectural bases or custom lamps use shape turned and rings:[[radius fraction of width,height fraction -0.5 to 0.5],...]. Use named catalog assets for artist-modeled upholstery when appropriate.',
    reference?'The attached photograph is the actual BEFORE render from this camera. Inspect it when making your decisions.':'',
    continuity?'Established art direction in other rooms: '+JSON.stringify(continuity):'',
    prior?'Previously authored objects: '+JSON.stringify(prior):'',
    objectId?'Return just the updated object '+objectId+' with its original ID. The others will be kept.':'Design all furnishings of this room.',
    'House/interior brief: '+brief
  ].join('\n');
  let problem='';
  for(let attempt=0;attempt<3;attempt++){
    const answer=await think({provider,attachments,signal,prompt:prompt+problem});
    try{const design=checkDesign(JSON.parse(answer.slice(answer.indexOf('{'),answer.lastIndexOf('}')+1)),context,objectId);
      checkCirculation(objectId?{items:prior.items.map(i=>i.id===objectId?design.items[0]:i)}:design,context);return design;}
    catch(e){problem='\nRevise your previous JSON to correct: '+e.message+'\nPrevious answer: '+answer.slice(0,22000);if(attempt===2)throw bad('Interior design for '+room.name+': '+e.message);}
  }
}
