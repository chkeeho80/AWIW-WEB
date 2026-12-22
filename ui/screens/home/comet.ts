import type {SkyEvent,View} from './events.ts';
import {clamp,glow} from './light.ts';

type Bit={x:number;y:number;vx:number;vy:number;age:number;life:number;size:number;ion:boolean;phase:number};
const random=Math.random;

/**
 * A comet crosses slowly in the upper half. Its head keeps boiling off light: two jets turn around the nucleus, and
 * what they throw off streams back into a blue ion tail and a warm, curling dust tail.
 */
export function comet({width,height}:View):SkyEvent{
  const fromLeft=random()<.5,startX=fromLeft?-width*.1:width*1.1,startY=height*(.12+random()*.22);
  const acrossX=width*1.2*(fromLeft?1:-1),acrossY=height*(random()*.2-.05),bend=height*(.04+random()*.06)*(random()<.5?-1:1);
  const life=26+random()*6,spin=(random()<.5?-1:1)*(1.6+random()*.8),curl=random()<.5?-1:1;
  const at=(t:number)=>({x:startX+acrossX*t,y:startY+acrossY*t+Math.sin(Math.PI*t)*bend});
  let bits:Bit[]=[],last=0,owed=0;
  return {life,draw(g,{height:h,unit,time,lights:{star}},age){
    const step=Math.min(.05,age-last),t=age/life,head=at(t),ahead=at(Math.min(1,t+.004));
    last=age;
    const dx=ahead.x-head.x,dy=ahead.y-head.y,far=Math.hypot(dx,dy)||1,u=Math.max(.8,unit);
    // Backwards along the path, and sideways from it.
    const backX=-dx/far,backY=-dy/far,sideX=-backY,sideY=backX,fade=clamp(Math.min(age/2.5,(life-age)/3.5));
    if(fade>.05)owed+=step*420;
    for(;owed>=1;owed--){
      const angle=age*spin+(random()<.5?0:Math.PI)+(random()-.5)*.6,r=(3+random()*5)*u,x=Math.cos(angle)*r,y=Math.sin(angle)*r,ion=random()<.38;
      const back=h*(ion?.16+random()*.1:.06+random()*.06),aside=(random()-.5)*h*(ion?.012:.05);
      bits.push({x:head.x+x,y:head.y+y,vx:backX*back+sideX*aside+x*2.2,vy:backY*back+sideY*aside+y*2.2,age:0,
        life:ion?1.6+random()*1.4:2.2+random()*2.4,size:(ion?7+random()*7:10+random()*14)*u,ion,phase:random()*6.3});
    }
    for(const p of bits){
      p.age+=step;p.x+=p.vx*step;p.y+=p.vy*step;
      // Dust drifts sideways and slows; ions keep streaming straight back.
      if(!p.ion){
        const drift=curl*h*.018*step,slow=1-.25*step;
        p.vx=(p.vx+sideX*drift)*slow;p.vy=(p.vy+sideY*drift)*slow;
      }
    }
    bits=bits.filter(p=>p.age<p.life);
    for(const p of bits){
      const k=p.age/p.life;
      g.globalAlpha=fade*Math.pow(1-k,1.4)*(p.ion?.2:.14)*(.75+.25*Math.sin(time*9+p.phase));
      glow(g,p.ion?star.blue:k<.25?star.white:star.core,p.x,p.y,p.size*(1+k*(p.ion?1.2:2.6))/2);
    }
    // A faint glow under the particles ties the tail into one stream.
    const endX=head.x+backX*h*.3,endY=head.y+backY*h*.3,tail=g.createLinearGradient(head.x,head.y,endX,endY);
    tail.addColorStop(0,'rgba(190,210,255,.28)');tail.addColorStop(1,'rgba(150,180,255,0)');
    g.globalAlpha=fade;g.strokeStyle=tail;g.lineWidth=16*u;g.lineCap='round';g.filter=`blur(${Math.round(9*u)}px)`;
    g.beginPath();g.moveTo(head.x,head.y);g.lineTo(endX,endY);g.stroke();
    g.filter='none';
    // The coma breathes and flickers around a hard white nucleus.
    const breath=1+.12*Math.sin(time*5.3)+.07*Math.sin(time*12.7);
    g.globalAlpha=fade*.45;glow(g,star.blue,head.x,head.y,35*u*breath);
    g.globalAlpha=fade*.7;glow(g,star.core,head.x,head.y,15*u*breath);
    g.globalAlpha=fade*.55;
    for(const jet of [0,Math.PI])glow(g,star.white,head.x+Math.cos(age*spin+jet)*7*u,head.y+Math.sin(age*spin+jet)*7*u,7*u);
    g.globalAlpha=fade;glow(g,star.white,head.x,head.y,5.5*u);
  }};
}
