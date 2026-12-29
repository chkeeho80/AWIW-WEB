import {thread} from './constellation.ts';
import {clamp,hash,seeded,type Lights} from './light.ts';

type Spot={x:number;y:number};
/** A day whose works stand as a constellation: the first of them, how many, and the lines between them. Sizes are in heights of the screen. */
export type DayFigure={day:string;from:number;spots:Spot[];lines:[number,number][]};

const FEWEST=5,DAYS_AROUND=14,DAY=864e5;
/** Free depth in front of a figure, and between one of its works and the next. */
export const ROOM=2.6,STEP=.13;

/** The days that were the busiest of the two weeks before and after them; `days` is newest first. Today is still being made. */
export function busiestDays(days:[day:string,count:number][],today:string){
  const at=(day:string)=>Date.parse(day+'T00:00Z')/DAY;
  let from=0;
  return days.flatMap(([day,count],i)=>{
    const first=from;
    from+=count;
    const beaten=days.some(([other,more],j)=>j!==i&&Math.abs(at(other)-at(day))<=DAYS_AROUND&&(more>count||more===count&&j<i));
    return count<FEWEST||day===today||beaten?[]:[{day,count,from:first}];
  });
}
/** The same day always has the same figure: its works walk across the sky in the order they were made, the last two joining where they are nearest. */
export function figureOf({day,count,from}:{day:string;count:number;from:number}):DayFigure{
  const random=seeded(hash(day)*977),n=Math.min(count,7+hash(day)%3),lines:[number,number][]=[];
  const apart=(a:Spot,b:Spot)=>Math.hypot(a.x-b.x,a.y-b.y);
  let spots:Spot[]=[];
  for(let attempt=0;attempt<30;attempt++){
    const tilt=(random()-.5)*.9,cos=Math.cos(tilt),sin=Math.sin(tilt),up=random()<.5?1:-1;
    spots=Array.from({length:n},(_,i)=>{
      const x=(i/(n-1)*2-1)*1.06+(random()-.5)*.12,y=(random()-.5)*.76+(i%2?.25:-.25)*up;
      return {x:x*cos-y*sin*.8,y:x*sin*.8+y*cos};
    });
    if(spots.every((a,i)=>spots.every((b,j)=>j<=i||apart(a,b)>.24)))break;
  }
  for(let i=1;i<n;i++){
    const nearest=spots.slice(0,i).reduce((best,spot,j)=>apart(spot,spots[i]!)<apart(spots[best]!,spots[i]!)?j:best,i-1);
    lines.push([i>=n-2?nearest:i-1,i]);
  }
  return {day,from,spots,lines};
}
/** How much of the figure is there from this far away: the lines draw themselves while coming closer and let go just before it is reached. */
export function figureAt(far:number){
  const drawn=clamp((4.3-far)/1.7),held=clamp((far-1.15)/.6);
  return {drawn,held,whole:drawn>=1?held:0};
}
export function drawFigure(g:CanvasRenderingContext2D,{lines}:DayFigure,spots:Spot[],name:string,far:number,light:number,height:number,lights:Lights){
  const {drawn,held}=figureAt(far),u=Math.max(.8,height/1080),steps=drawn*lines.length;
  if(held*light<=.01||!drawn)return;
  lines.forEach(([a,b],i)=>thread(g,spots[a]!,spots[b]!,clamp(steps-i),u,held*light,.7,lights));
  const named=clamp((steps-lines.length+.6)/.6)*clamp((far-1.5)/.6)*light;
  if(!named)return;
  g.save();
  g.globalCompositeOperation='source-over';g.globalAlpha=.7*named;g.fillStyle='rgb(223,230,255)';g.textAlign='center';
  g.font=`500 ${Math.round(19*u)}px ${getComputedStyle(g.canvas).fontFamily}`;
  g.fillText(name,spots.reduce((sum,{x})=>sum+x,0)/spots.length,Math.min(height-28*u,Math.max(...spots.map(({y})=>y))+72*u));
  g.restore();
}
