// The points of the figure of light (Create › Character), sampled from photographs: a body in its clothes, a face, a head of
// hair, each in its own file in public/figure. Read when first needed, then kept for as long as the page lives.
export type Point=[kind:number,x:number,y:number,z:number,lum:number,edge:number,wide:number,shade:number,colour?:number[]];
const kept=new Map<string,Point[]>(),coming=new Map<string,Promise<void>>();

/** One point is 10 bytes, 12 with the colour of the cloth. */
function read(base64:string,coloured:boolean){
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),v=new DataView(bytes.buffer),step=coloured?12:10,rows:Point[]=[];
  for(let o=0;o<v.byteLength;o+=step){
    const c=coloured?v.getUint16(o+10,true):0;
    rows.push([v.getUint8(o+7),v.getInt16(o,true)/4000,v.getInt16(o+2,true)/4000,v.getUint8(o+4)/400,v.getUint8(o+5)/255,v.getUint8(o+6)/255,
      v.getUint8(o+8)/2550,v.getUint8(o+9)/255,coloured?[c>>11<<3,(c>>5&63)<<2,(c&31)<<3]:undefined]);
  }
  return rows;
}
export function figurePoints(name:string,coloured=false):Point[]|Promise<void>{
  const have=kept.get(name);if(have)return have;
  let on=coming.get(name);
  if(!on){
    on=fetch('/public/figure/'+name+'.json').then(r=>{if(!r.ok)throw Error(name);return r.json()}).then(data=>{kept.set(name,read(data.points,coloured))});
    on.catch(()=>coming.delete(name));coming.set(name,on);
  }
  return on;
}
