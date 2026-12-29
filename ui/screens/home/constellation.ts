import {getLocale} from '../../../shared/i18n.js';
import {CONSTELLATIONS,constellationShape,middleHours} from './constellations.ts';
import type {SkyEvent,View} from './events.ts';
import {clamp,glow,type Lights} from './light.ts';
import {eveningWeight} from './season.ts';

const random=Math.random,TINT={r:'red',o:'orange',y:'core'} as const;
type Spot={x:number;y:number};
const turned=({x,y}:Spot,angle:number)=>({x:x*Math.cos(angle)-y*Math.sin(angle),y:x*Math.sin(angle)+y*Math.cos(angle)});

/** A free place at one side of the screen, clear of the question in the middle and of the results. */
function place(shape:Spot[],{width,height,taken}:View){
  const xs=shape.map(p=>p.x),ys=shape.map(p=>p.y),left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
  const clear=({x,y}:Spot)=>x>width*.04&&x<width*.96&&y>height*.06&&y<height*.9
    &&(Math.abs(x-width/2)>width*.25||Math.abs(y-height/2)>height*.2)&&!taken(x,y);
  for(let attempt=0;attempt<40;attempt++){
    const scale=height*(.34-attempt*.004)/Math.max(right-left,bottom-top),tilt=(random()-.5)*.7;
    const x=width*(random()<.5?.1+random()*.2:.7+random()*.2),y=height*(.2+random()*.6);
    const spots=shape.map(p=>{
      const spot=turned({x:(p.x-(left+right)/2)*scale,y:(p.y-(top+bottom)/2)*scale},tilt);
      return {x:x+spot.x,y:y+spot.y};
    });
    if(spots.every(clear))return spots;
  }
  return null;
}
/** A thread between two stars, drawn as far as k, so fine it never touches them. A point of light runs at its end until it arrives. */
export function thread(g:CanvasRenderingContext2D,a:Spot,b:Spot,k:number,u:number,fade:number,strength:number,{star}:Lights){
  if(!k)return;
  const gap=10*u,far=Math.hypot(b.x-a.x,b.y-a.y)||1,dx=(b.x-a.x)/far,dy=(b.y-a.y)/far,reach=Math.max(0,(far-gap*2)*k);
  const x=a.x+dx*gap,y=a.y+dy*gap,endX=x+dx*reach,endY=y+dy*reach,line=g.createLinearGradient(x,y,endX,endY);
  line.addColorStop(0,'rgba(200,215,255,0)');line.addColorStop(.2,`rgba(200,215,255,${strength})`);
  line.addColorStop(.8,`rgba(200,215,255,${strength})`);line.addColorStop(1,`rgba(220,230,255,${k<1?.5:0})`);
  g.globalAlpha=fade;g.strokeStyle=line;g.lineWidth=Math.max(.8,.8*u);g.lineCap='round';
  g.beginPath();g.moveTo(x,y);g.lineTo(endX,endY);g.stroke();
  if(k<1){g.globalAlpha=.9*fade;glow(g,star.white,endX,endY,6*u);}
}
/** Any of them may come; the ones that stand high this evening come far more often. */
function ofSeason(){
  const weights=CONSTELLATIONS.map(({stars})=>eveningWeight(middleHours(stars)));
  let pick=random()*weights.reduce((sum,weight)=>sum+weight,0);
  return CONSTELLATIONS[Math.max(0,weights.findIndex(weight=>(pick-=weight)<=0))]!;
}
/**
 * A real constellation wakes in one corner of the sky: its stars bloom one after another, a single point of light
 * traces the figure with a thread so fine it never touches the stars, its name surfaces faintly, then it fades.
 */
export function constellation(view:View):SkyEvent|null{
  const figure=ofSeason(),shape=constellationShape(figure),spots=place(shape,view);
  if(!spots)return null;
  const TRAVEL=.8,order=[...new Set([...figure.lines.flat(),...shape.keys()])];
  const woken=order.length*.32+.5,traced=woken+figure.lines.length*TRAVEL,life=Math.max(traced+9,16);
  const breaths=shape.map(()=>random()*6.3),firstTurn=view.turn;
  return {life,draw(g,{time,width,height,unit,turn,lights},age){
    const {star}=lights;
    // The figure turns with the sky around the middle of the screen.
    const points=spots.map(p=>{
      const {x,y}=turned({x:p.x-width/2,y:p.y-height/2},turn-firstTurn);
      return {x:width/2+x,y:height/2+y};
    });
    const fade=Math.min(1,(life-age)/3),u=Math.max(.8,unit);
    figure.lines.forEach(([from,to],n)=>thread(g,points[from]!,points[to]!,clamp((age-woken-n*TRAVEL)/TRAVEL),u,fade,.24,lights));
    points.forEach(({x,y},i)=>{
      const k=clamp((age-order.indexOf(i)*.32)/.9);
      if(!k)return;
      const {magnitude,colour}=shape[i]!,bloom=Math.sin(k*Math.PI/2)*fade,size=u*clamp(1.3-magnitude*.2,.45,1.4)*(.85+.15*Math.sin(time*1.6+breaths[i]!));
      const tint=star[colour?TINT[colour]:'blue'];
      g.globalAlpha=(colour?.55:.35)*bloom;glow(g,tint,x,y,(12+9*(1-k))*size);
      g.globalAlpha=.95*bloom;glow(g,colour?tint:star.white,x,y,6*size);
    });
    // Its name, once the figure is whole.
    const named=clamp((age-traced+.4)/1.6)*fade;
    if(!named)return;
    g.save();
    g.globalCompositeOperation='source-over';g.globalAlpha=.55*named;g.fillStyle='rgb(223,230,255)';g.textAlign='center';
    g.font=`500 ${Math.round(15*u)}px ${getComputedStyle(g.canvas).fontFamily}`;
    const x=points.reduce((sum,p)=>sum+p.x,0)/points.length,y=Math.max(...points.map(p=>p.y))+34*u;
    g.fillText(figure[getLocale()==='en'?'en':'ko'],x,Math.min(height-20*u,y));
    g.restore();
  }};
}
