// One body of light follows the launcher, the greeting and then the conversation.
// Its geometry is deterministic so folding or changing size never replaces it.
const tau=2*Math.PI;
const {sin,cos}=Math;
function nebula(ctx) {
  let seed=506;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  const dust=Array.from({length:600},()=>({
    angle:random()*tau,depth:random(),spread:random(),size:random()**5,amber:random()<.15,
  }));
  const hues=['#74ccff','#c1a3ff','#ffe3ac'];
  const rays=Array.from({length:121},(_,i)=>[cos(i*tau/120),sin(i*tau/120)]);
  const silk=ctx.createLinearGradient(-62,-20,55,42);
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
  return function draw(time,energy,x,y,small,dream) {
    const rise=.5+.5*cos(time*1.8);
    const bloom=dream*rise*rise*(3-2*rise);
    ctx.clearRect(-180,-110,360,220);
    ctx.save();
    ctx.globalCompositeOperation='lighter';
    const pulse=.5+.5*sin(time*1.6);
    const volume=(small?1.22:1)*(.94+pulse*.062+energy*.07);
    ctx.translate(x*7,y*5);
    ctx.scale(volume,volume);
    ctx.rotate(-.23+.1*sin(time*.55)+x*.18);
    // Soft reflected light and a dim centre give the filaments depth over any page.
    ctx.globalCompositeOperation='source-over';
    glow(0,0,92,'#030817',.94);
    ctx.globalCompositeOperation='lighter';
    glow(-21,-9,88,'#276aed',.40-.23*dream);
    glow(30,9,70,'#7c3ac8',.38+.13*dream);
    if(dream>.01)glow(-28,8,64,'#e68352',.32*dream);
    glow(-20,-24,50,'#1cb8ec',.27);
    // A stream of light passes behind the body and emerges on the near side.
    for(const side of [-1,1]) {
      for(let j=0;j<12;j++){
        const k=j/11;
        ctx.beginPath();
        for(let i=0;i<=108;i++) {
          const u=(i-54)/54;
          const ripple=sin(u*4.4+time*.64+k*1.25);
          const h=side*(14+20*(1-u*u))*sin(u*2.45+time*.24+1.24)+ripple*(9+6*k);
          ctx.lineTo(146*u,h+(k-.5)*(14+10*cos(u*8+time)));
        }
        ctx.strokeStyle=wisp;ctx.globalAlpha=(j===0?.42:.08)*(1-.48*k)*(1-.56*dream);
        ctx.lineWidth=j===0?.56:.4;ctx.stroke();
      }
    }
    // Sections of a warped sphere. Rotate each latitude in depth, then project it.
    const rings=small?30:63;
    const tilt=.72+.32*sin(time*.57)+y*.35,cz=cos(tilt),sz=sin(tilt);
    for(let j=0;j<=rings;j++) {
      const lat=(j/rings-.5)*Math.PI;
      const h=sin(lat),w=cos(lat),phase=lat*2.5+time*.61;
      const a=.3*sin(phase)+time*.24,ca=cos(a),sa=sin(a);
      ctx.beginPath();
      for(let i=0;i<rays.length;i++) {
        const [c,s]=rays[i],u=c*w,v=s*w;
        const wave=sin(3*v+2*h+time*.85)*cos(3.3*u+phase);
        const r=(54+11*wave+4*sin(4*u-3*v+2*h+time*.78))*(1-dream*.32-bloom*.32);
        const z=(v*sz+h*cz)*r;
        const scale=265/(265-z);
        const rx=(u*r+6*sin(phase)*h)*scale;
        const ry=((v*cz-h*sz)*r+5*wave)*scale;
        const px=rx*ca-ry*sa,py=rx*sa+ry*ca;
        ctx.lineTo(px,py);
        if ((i+3*j)%5===0) {
          const size=z>0?.97:.68;
          ctx.fillStyle=silk;ctx.globalAlpha=(.34+z/260)*(small?1.45:1);
          ctx.fillRect(px,py,size,size);
        }
      }
      ctx.globalAlpha=(.13+.10*(1-h*h))*(small?1.85:1)*(1-.72*bloom);
      ctx.strokeStyle=silk;ctx.lineWidth=small?.94:.59;ctx.stroke();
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
      const angle=p.angle+time*(.06+.14*p.depth);
      const r=(44+112*p.spread**2)*(1-dream*.62);
      let xx=r*cos(angle),yy=r*sin(angle)*(.64+.33*p.depth)+6*sin(time*.65+p.angle*5);
      if(points) {
        const target=points[index++%points.length];
        xx+=(target[0]-xx)*bloom*.95;yy+=(target[1]-yy)*bloom*.95;
      }
      const alpha=(1-.64*p.spread)*(.41+.56*p.depth);
      const color=p.amber || p.depth<bloom*.48?hues[2]:hues[xx+yy>8?1:0];
      mote(xx,yy,.3+.76*p.size,color,alpha);
      if(p.size>.83)glow(xx,yy,4.6,color,alpha*.52);
    }
    const coreX=-8+5*cos(time*.68),coreY=-3+7*sin(time*.78);
    glow(coreX,coreY,36,'#498fed',.78);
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
      if(last)time+=Math.min(85,dt)*(busy?.0026:.001-dream*.0004);
      last=now;
      x+=(tx-x)*.15;y+=(ty-y)*.15;
      energy+=(Number(busy)-energy)*.095;
      draw(time,energy,x,y,canvas.parentNode===star,dream);
    }
    frame=requestAnimationFrame(tick);
  }
  function wake() {
    if(reduced()) {
      dream=shell.classList.contains('rmc-dreaming')?1:0;
      draw(time,energy,x,y,canvas.parentNode===star,dream);return;
    }
    if(!frame && ctx && !reduced())frame=requestAnimationFrame(tick);
  }
  function move(target,from) {
    animation?.cancel();
    target.append(canvas);
    draw(time,energy,x,y,target===star,dream);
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
  }
  // The same canvas can disappear behind a modal or move to a hidden launcher.
  new IntersectionObserver(syncMotion).observe(canvas);
  new MutationObserver(syncMotion).observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
  document.addEventListener('visibilitychange',syncMotion);
  document.addEventListener('fullscreenchange',syncMotion);
  return {move,wake,origin:()=>canvas.getBoundingClientRect()};
}
