import {clamp,seeded} from './light.ts';

export type Days=[day:string,count:number][];
export type Vector=[number,number,number];
/** How many numbers one star takes. */
export const NUMBERS=9;
export const mix=(a:number,b:number,k:number)=>a+(b-a)*k;

/**
 * Every work as one star. The oldest lie in the middle and the newest at the rim, along two arms; a day with many
 * works is a thick stretch of an arm. `stars` holds NUMBERS numbers each: place, size, colour, light and beat. The works
 * come first, `works` of them, then the clouds they shine through. `dayOf` is the day of a work, as its place in `days`.
 */
export function layGalaxy(days:Days){
  const random=seeded(802),gauss=()=>Math.sqrt(-2*Math.log(random()+1e-9))*Math.cos(6.2832*random());
  const noon=(day:string)=>Date.parse(day+'T00:00Z')/864e5,last=noon(days[0]![0]),first=noon(days.at(-1)![0]),span=Math.max(1,last-first);
  const works=days.reduce((sum,[,count])=>sum+count,0),large=Math.min(2.2,Math.max(1,(12000/works)**.3)),dense=Math.min(1,(50000/works)**.45);
  const stars:number[]=[],clouds:number[]=[],dayOf=new Uint32Array(works);
  const place=(age:number,spread:number)=>{
    const r=.02+.98*age**.74,arm=random()<.5?0:Math.PI,turn=arm+Math.log(r+.09)*2.9+r*2.2+gauss()*(.5-.24*age)*spread;
    const away=r+gauss()*.018*spread+(random()<.12?gauss()*.07:0);
    return {x:Math.cos(turn)*away,y:Math.sin(turn)*away,z:gauss()*(.012+.075*Math.exp(-r*r*18)),r:away};
  };
  // Warm in the middle, blue at the rim, with a few of another colour everywhere.
  const colour=(r:number):Vector=>{
    const k=clamp(r*1.25),odd=random();
    return odd<.03&&r>.25?[1,.45,.62]:odd<.2?[1,.86,.66]:[mix(1,.55,k),mix(.78,.66,k),mix(.45,1,k)];
  };
  let work=0;
  days.forEach(([day,count],i)=>{
    const age=(noon(day)-first)/span;
    for(let n=0;n<count;n++){
      const {x,y,z,r}=place(clamp(age+(random()-.5)/span),1),big=random()<.012*large*dense||count<12&&random()<.3;
      // A crowded stretch would burn out to white: each of its stars shines less.
      const calm=1/(1+count/(340*Math.max(r,.12)*Math.max(r,.3)));
      stars.push(x,y,z,(big?3.4+random()*2:1+random()*1.1)*large,...colour(r),big?.95*Math.max(calm,.7):(.5+random()*.45)*Math.max(calm,.2)*dense,random()*6.3);
      dayOf[work++]=i;
    }
    for(let n=0;n<count/32;n++){const {x,y,z,r}=place(age,.8);clouds.push(x,y,z*.5,50+random()*70,...colour(r),.0095*dense,0);}
  });
  for(let n=0;n<40;n++)clouds.push(gauss()*.035,gauss()*.035,gauss()*.02,51+random()**2*170,1,.82,.56,.03,0);
  return {stars:new Float32Array([...stars,...clouds]),works,dayOf};
}
