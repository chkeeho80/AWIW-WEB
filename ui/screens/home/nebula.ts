import type {SkyEvent,View} from './events.ts';

const COLOURS=['150,110,255','90,130,255','80,200,210','210,100,200','225,80,100','245,125,145'];
const random=Math.random;
const colour=()=>COLOURS[Math.floor(random()*COLOURS.length)]!;

/** A faint coloured cloud swells on one side of the sky and fades again. */
export function nebula({width,height}:View):SkyEvent{
  const size=1024,middle=size/2,cloud=document.createElement('canvas'),main=colour();
  cloud.width=cloud.height=size;
  const c=cloud.getContext('2d')!;
  for(let i=0;i<22;i++){
    const rgb=random()<.6?main:colour(),r=size*(.12+random()*.26),angle=random()*6.3,away=size*.28*Math.sqrt(random());
    const x=middle+Math.cos(angle)*away*1.3,y=middle+Math.sin(angle)*away*.75,puff=c.createRadialGradient(x,y,0,x,y,r);
    puff.addColorStop(0,`rgba(${rgb},${.05+random()*.07})`);puff.addColorStop(1,`rgba(${rgb},0)`);
    c.fillStyle=puff;c.fillRect(0,0,size,size);
  }
  // Fade the cloud out toward its edges so no straight border ever shows.
  const mask=c.createRadialGradient(middle,middle,size*.12,middle,middle,middle);
  mask.addColorStop(0,'rgba(0,0,0,1)');mask.addColorStop(1,'rgba(0,0,0,0)');
  c.globalCompositeOperation='destination-in';c.fillStyle=mask;c.fillRect(0,0,size,size);
  const x=width*(random()<.5?.15+random()*.15:.7+random()*.15),y=height*(.25+random()*.5),spin=random()*6.3,life=55+random()*15;
  return {life,draw(g,view,age){
    const t=age/life,s=view.height*1.15*(1+t*.08);
    g.save();g.translate(x+t*view.width*.02,y);g.rotate(spin+view.turn);
    g.globalAlpha=Math.sin(Math.PI*t)**2;g.drawImage(cloud,-s/2,-s*.4,s,s*.8);
    g.restore();
  }};
}
