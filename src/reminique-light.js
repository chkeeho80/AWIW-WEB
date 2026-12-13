// One body of light follows the launcher, the greeting and then the conversation.
// Its geometry is deterministic so folding or changing size never replaces it.
const tau=2*Math.PI;
const {sin,cos}=Math;
const traits=['curiosity','initiative','adventure','reflection','play','candor','warmth'];
const limit=v=>Math.max(-1,Math.min(1,v));
const positive=v=>Math.max(0,v);
function nebula(ctx) {
  let seed=506;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  const dust=Array.from({length:600},()=>({
    angle:random()*tau,depth:random(),spread:random(),size:random()**5,amber:random()<.15,
  }));
  const hues=['#74ccff','#c1a3ff','#ffe3ac'];
  const rays=Array.from({length:121},(_,i)=>[cos(i*tau/120),sin(i*tau/120)]);
  const silk=ctx.createLinearGradient(-62,-20,55,42);
  function thread(colors){
    const gradient=ctx.createLinearGradient(-66,-37,59,38);
    colors.forEach((color,i)=>gradient.addColorStop(i/(colors.length-1),color));
    return gradient;
  }
  const dawn=thread(['#ffb2bc','#ffe89c','#ff965c','#fb77a8','#c296ff']);
  const tide=thread(['#6efeff','#39ecd3','#63a8ff','#75f5ff','#e4fddd']);
  const iris=thread(['#9f8aff','#8aa7ff','#b476fe','#ff83d1','#ffde96']);
  const wisp=ctx.createLinearGradient(-146,0,146,0);
  for(const [pos,c] of [[0,'transparent'],[.2,'#92dfff'],[.5,'#82adff'],[.74,'#c5a0ff'],[1,'transparent']])
    wisp.addColorStop(pos,c);
  for(const [offset,color] of [[0,'#649eff'],[.26,'#7eeaff'],[.62,'#739aff'],[.91,'#b690ff'],[1,'#ffdcbb']])
    silk.addColorStop(offset,color);
  function glow(x,y,r,color,opacity) {
    const halo=ctx.createRadialGradient(x,y,0,x,y,r);
    halo.addColorStop(0,color);halo.addColorStop(1,'transparent');
    ctx.globalAlpha=opacity;ctx.fillStyle=halo;ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  function mote(x,y,r,color,alpha) {
    ctx.globalAlpha=alpha;ctx.fillStyle=color;
    ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill();
  }
  const cluster=[[-111,13],[-84,-8],[-63,-43],[-32,-18],[-15,19],[17,36],[40,3],[74,-12],[90,-39],[115,-21],[65,44],[-68,30]];
  const paths=[[0,1,2,3,4,5,6,7,8,9],[1,11,4],[3,6,10,5],[7,9]];
  return function draw(time,energy,x,y,small,dream,shape,flash) {
    const [curious,lead,brave,deep,fun,clear,kind]=shape;
    const warmth=limit(kind+fun*.36+flash*.6);
    const blue=limit(curious-kind*.6+lead*.28);
    const rose=limit(brave*.75+deep*.58+fun*.52);
    const amplitude=Math.max(...shape.map(Math.abs));
    const calm=limit(deep-fun*.6-lead*.4);
    const play=limit(fun+flash*.86);
    const shapeTime=time*.81;
    const lift=positive(play)*sin(time*2.4);
    const weave=limit(brave+.48*play+.18*lead);
    const wide=1+limit(deep*.8+brave*.65-clear*.8)*.29;
    const high=1+limit(clear*.74-deep*.8+lead*.23)*.21;
    const rise=.5+.5*cos(time*1.8);
    const bloom=dream*rise*rise*(3-2*rise);
    ctx.clearRect(-180,-110,360,220);
    ctx.save();
    ctx.globalCompositeOperation='lighter';
    const pulse=.5+.5*sin(time*1.6);
    const volume=(small?1.22:1)*(.94+pulse*.062+energy*.07+.041*lift)*(1-amplitude*.045);
    ctx.translate(x*7,y*5);
    ctx.scale(volume,volume);
    ctx.rotate(-.23+.1*sin(time*.55)+x*.18-.32*lead+.19*deep+.13*lift);
    // Soft reflected light and a dim centre give the filaments depth over any page.
    ctx.globalCompositeOperation='source-over';
    glow(0,0,92,'#030817',.94);
    ctx.globalCompositeOperation='lighter';
    glow(-21,-9,88,'#276aed',(.40-.23*dream)*(1-positive(warmth)*.7));
    glow(30,9,70,'#7c3ac8',.38+.13*dream);
    if(dream>.01)glow(-28,8,64,'#e68352',.32*dream);
    glow(-20,-24,50,'#1cb8ec',.27);
    if(warmth>.01)glow(3,5,75,'#ff6832',warmth*.68);
    if(blue>.01)glow(-18,-6,78,'#1ee5bb',blue*.35);
    if(rose>.01)glow(28,0,77,'#e659cf',rose*.34);
    // A stream of light passes behind the body and emerges on the near side.
    for(const side of [-1,1]) {
      for(let j=0;j<12;j++){
        const k=j/11;
        ctx.beginPath();
        for(let i=0;i<=108;i++) {
          const u=(i-54)/54;
          const ripple=sin(u*4.4+time*.64+k*1.25);
          const h=side*(14+20*(1-u*u)+16*weave)*sin(u*(2.45+1.3*weave)+time*.24+1.24)+ripple*(9+6*k-5*calm);
          ctx.lineTo(146*u,h+(k-.5)*(14+10*cos(u*8+time)));
        }
        ctx.strokeStyle=wisp;ctx.globalAlpha=(j===0?.42:.08)*(1-.48*k)*(1-.56*dream);
        ctx.lineWidth=j===0?.56:.4;ctx.stroke();
      }
    }
    // Sections of a warped sphere. Rotate each latitude in depth, then project it.
    const rings=small?30:63;
    const tilt=.72+.32*sin(time*.57)+y*.35+.55*deep-.32*clear,cz=cos(tilt),sz=sin(tilt);
    const accent=warmth>=Math.max(blue,rose)?dawn:blue>rose?tide:iris;
    const mix=Math.max(0,warmth,blue,rose);
    for(let j=0;j<=rings;j++) {
      const lat=(j/rings-.5)*Math.PI;
      const h=sin(lat),w=cos(lat),phase=lat*2.5+time*.61;
      const a=.3*sin(phase)+time*.24,ca=cos(a),sa=sin(a);
      const detail=sin(5*lat+shapeTime)*weave;
      const polar=1+.35*clear*(h*h-.4);
      const ink=mix>0&&((j*31)%61)<mix*60?accent:silk;
      ctx.fillStyle=ink;
      ctx.beginPath();
      for(let i=0;i<rays.length;i++) {
        const [c,s]=rays[i],u=c*w,v=s*w;
        const wave=sin(3*v+2*h+time*.85)*cos(3.3*u+phase);
        const ridges=(detail*10+9*weave*(u*u-v*v)+8*curious*(v*h+u*v)+lift*7*u);
        const r=(54+(11+5*weave-5*calm)*wave+4*sin(4*u-3*v+2*h+time*.78)+ridges)
          *polar*(1-dream*.32-bloom*.32);
        const z=(v*sz+h*cz)*r;
        const scale=265/(265-z);
        const rx=(u*r+6*sin(phase)*h)*scale;
        const ry=((v*cz-h*sz)*r+5*wave)*scale;
        const px=(rx*ca-ry*sa)*wide+lift*4*h,py=(rx*sa+ry*ca)*high-lift*5;
        ctx.lineTo(px,py);
        if ((i+3*j)%5===0) {
          const size=z>0?.97:.68;
          ctx.globalAlpha=(.34+z/260)*(small?1.45:1);
          ctx.fillRect(px,py,size,size);
        }
      }
      ctx.globalAlpha=(.13+.10*(1-h*h))*(small?1.85:1)*(1-.72*bloom);
      ctx.strokeStyle=ink;ctx.lineWidth=small?.94:.59;ctx.stroke();
    }
    // Slim, tinted orbital trails with a luminous leading point. Preserve
    // the original silhouette in the absence of experience.
    for(const [i,power] of [curious,lead,play].entries()){
      const amount=positive(power)*(1-dream);
      if(amount<.012)continue;
      const tint=['#62ffe3','#93ccff','#ffd795'][i];
      const phi=(i-1)*.62+.23*sin(shapeTime+i);
      const c=cos(phi),s=sin(phi),speed=[.93,.68,1.32][i];
      for(let n=0;n<42;n++){
        const t=n/41,a=time*speed+i*2.8+(t-1)*(3.8+1.75*amount);
        const u=cos(a)*(83+19*amount+9*sin(time+i)),v=sin(a)*(25+10*i)+lift*5;
        const px=u*c-v*s,py=u*s+v*c;
        if(n){
          ctx.lineTo(px,py);ctx.globalAlpha=amount*t*.73;ctx.strokeStyle=tint;
          ctx.lineWidth=(small?1.4:.8)*t+.12;ctx.stroke();
        }
        ctx.beginPath();ctx.moveTo(px,py);
        if(n===41){
          glow(px,py,14,tint,amount*.92);mote(px,py,small?2.6:2,'#fff0cd',amount);
        }
      }
    }
    const points=dream>.005?cluster.map(([x,y],i)=>{
      const zoom=(small?.72:1)*(.26+.74*rise);
      return [x*zoom+sin(i+time)*4,y*zoom+cos(i*4+time)*5];
    }):null;
    if(points) {
      ctx.strokeStyle='#ffe6af';ctx.globalAlpha=bloom*.75;ctx.lineWidth=small?1.15:.78;
      for(const path of paths) {
        ctx.beginPath();for(const i of path)ctx.lineTo(...points[i]);ctx.stroke();
      }
      for(const [px,py] of points) {
        glow(px,py,10,'#ffb967',bloom*.75);
        mote(px,py,small?2:1.45,'#ffeac2',bloom);
      }
    }
    let index=0;
    for (const p of dust) {
      const angle=p.angle+time*(.06+.14*p.depth)+play*.14*sin(p.angle*4+time*1.9);
      const r=(44+112*p.spread**2)*(1-dream*.62);
      let xx=r*cos(angle),yy=r*sin(angle)*(.64+.33*p.depth)+6*sin(time*.65+p.angle*5);
      if(points) {
        const target=points[index++%points.length];
        xx+=(target[0]-xx)*bloom*.95;yy+=(target[1]-yy)*bloom*.95;
      }
      const alpha=(1-.64*p.spread)*(.41+.56*p.depth);
      const color=p.amber || p.depth<Math.max(bloom*.48,warmth*.72)?hues[2]:p.depth<blue*.57?'#70ffe1':hues[xx+yy>8?1:0];
      mote(xx,yy,.3+.76*p.size,color,alpha);
      if(p.size>.83)glow(xx,yy,4.6,color,alpha*.52);
    }
    const coreX=-8+5*cos(time*.68),coreY=-3+7*sin(time*.78);
    glow(coreX,coreY,36,'#498fed',.78-positive(warmth)*.63);
    if(warmth>0)glow(coreX,coreY,32,'#ff9f58',warmth*.9);
    glow(coreX,coreY,13,'#a2ecff',.55+energy*.35);
    glow(coreX,coreY,6,'#f1fdff',.85);
    mote(coreX,coreY,1.7,'#ffffff',.95);
    for (let i=0;i<3;i++) {
      const a=i*tau/3+time*.35;
      const px=cos(a)*(79+i*12),py=sin(a)*36+6*sin(a*3+time);
      glow(px,py,9,hues[i],.55);
      mote(px,py,i===2?1.45:1.1,'#fffefa',.94);
    }
    ctx.restore();
  };
}

export function createLight(shell,reduced) {
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  canvas.width=720;canvas.height=440;
  const ctx=canvas.getContext('2d');
  ctx?.setTransform(2,0,0,2,360,220);
  const draw=ctx?nebula(ctx):()=>{};
  const star=shell.querySelector('.rmc-star');
  const shape=traits.map(()=>0);
  let desired=shape.slice(),flash=0;
  const paint=()=>draw(time,energy,x,y,canvas.parentNode===star,dream,shape,flash);
  function evolve(values={}){
    desired=traits.map(key=>limit(values[key]||0));
    if(reduced())shape.splice(0,traits.length,...desired);
    wake();
  }
  function sparkle(){if(!reduced()){flash=1;wake();}}
  let animation,frame=0,last=0,time=.8,energy=0,tx=0,ty=0,x=0,y=0,dream=0;
  const visible=()=>!document.hidden && canvas.getClientRects().length && !document.fullscreenElement;
  function tick(now) {
    frame=0;
    if(!visible() || reduced()) {last=0;return;}
    const busy=shell.classList.contains('rmc-busy')||shell.classList.contains('rmc-observing');
    // Preserve the same phase and speed on hover. The small idle light only
    // needs about 20 redraws a second; use a faster cadence while interacting.
    const idle=canvas.parentNode===star && !busy && Math.abs(tx-x)+Math.abs(ty-y)<.01;
    const dt=now-last;
    if (dt>(idle?48:32)) {
      dream+=(Number(shell.classList.contains('rmc-dreaming'))-dream)*.085;
      if(last)time+=Math.min(85,dt)*(busy?.0026:.001-dream*.0004)*(1+.29*shape[4]-.26*shape[3]+.1*shape[1]);
      for(let i=0;i<shape.length;i++)shape[i]+=(desired[i]-shape[i])*.09;
      flash*=.946;
      last=now;
      x+=(tx-x)*.15;y+=(ty-y)*.15;
      energy+=(Number(busy)-energy)*.095;
      paint();
    }
    frame=requestAnimationFrame(tick);
  }
  function wake() {
    if(reduced()) {
      dream=shell.classList.contains('rmc-dreaming')?1:0;
      shape.splice(0,traits.length,...desired);flash=0;paint();return;
    }
    if(!frame && ctx && !reduced())frame=requestAnimationFrame(tick);
  }
  function move(target,from) {
    animation?.cancel();
    target.append(canvas);
    paint();
    if(!visible())return;
    if(!reduced() && from?.width) {
      const to=canvas.getBoundingClientRect();
      const dx=from.left+from.width/2-to.left-to.width/2,dy=from.top+from.height/2-to.top-to.height/2;
      const zoom=to.width/canvas.offsetWidth;
      animation=canvas.animate([{transform:'translate('+dx/zoom+'px,'+dy/zoom+'px) scale('+from.width/to.width+')'},
        {transform:'none'}],{duration:target===star?430:640,easing:'cubic-bezier(.17,.75,.22,1)'});
    }
    wake();
  }
  function react(event) {
    if(reduced())return;
    if(event) {
      const r=canvas.getBoundingClientRect();
      tx=Math.tanh((event.clientX-r.x-r.width/2)/90);
      ty=Math.tanh((event.clientY-r.y-r.height/2)/90);
    } else {tx=0;ty=0;}
    wake();
  }
  shell.addEventListener('pointermove',react);
  shell.addEventListener('pointerleave',()=>react());
  function syncMotion() {
    if(visible() && !reduced()) {wake();return;}
    cancelAnimationFrame(frame);
    frame=last=0;
    animation?.cancel();
    if(visible()&&reduced())wake();
  }
  // The same canvas can disappear behind a modal or move to a hidden launcher.
  new IntersectionObserver(syncMotion).observe(canvas);
  new MutationObserver(syncMotion).observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
  document.addEventListener('visibilitychange',syncMotion);
  document.addEventListener('fullscreenchange',syncMotion);
  return {move,wake,evolve,sparkle,origin:()=>canvas.getBoundingClientRect()};
}
