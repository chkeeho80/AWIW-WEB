// A deep field of stars folds into three tilted ribbons around the same point of light.
// Only draw during the brief arrival/departure. The resting star costs no frames.
export function renderLight(canvas,reduced) {
  const ctx=canvas.getContext('2d');
  if (!ctx) return ()=>{};
  let seed=1089,frame=0;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  const dust=Array.from({length:920},(_,i)=>({
    angle:random()*Math.PI*2,r:random(),size:.32+random()**4*1.25,
    z:random(),band:i%3,jitter:(random()-.5)*2,
  }));
  const palette=['#94f6ec','#c2bcff','#c0e2ff'];
  const width=360,height=178;
  canvas.width=width*2;canvas.height=height*2;
  ctx.scale(2,2);
  ctx.translate(width/2,height/2);
  function glow(r,x,y,color) {
    const fill=ctx.createRadialGradient(x,y,0,x,y,r);
    fill.addColorStop(0,color);fill.addColorStop(1,'transparent');
    ctx.fillStyle=fill;ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  function paint(progress) {
    const t=1-progress;
    ctx.clearRect(-180,-89,360,178);
    ctx.globalCompositeOperation='lighter';
    ctx.globalAlpha=.72;
    glow(92,0,0,'#174888');glow(47,-8,-4,'#006d71');glow(65,42,-8,'#341e55');
    const tilts=[-.37,.5,-1.1];
    for (const [band,tilt] of tilts.entries()) {
      ctx.save();
      ctx.rotate(tilt+t*.45);
      const radius=[114,78,58][band]*(1+t);
      const color=ctx.createLinearGradient(-radius,0,radius,0);
      color.addColorStop(0,palette[band]);color.addColorStop(.45,'transparent');color.addColorStop(1,palette[band]);
      ctx.strokeStyle=color;
      ctx.globalAlpha=.53*progress;
      ctx.lineWidth=.8;
      ctx.beginPath();ctx.ellipse(0,0,radius,radius*.29,0,0,2*Math.PI);ctx.stroke();
      const phase=[-2.8,2.9,.36][band]-t*2.1;
      const x=Math.cos(phase)*radius,y=Math.sin(phase)*radius*.29;
      glow(10,x,y,palette[band]);
      ctx.globalAlpha=progress;
      ctx.fillStyle='#fff';
      ctx.beginPath();ctx.arc(x,y,band===0?2.3:1.6,0,Math.PI*2);ctx.fill();
      ctx.restore();
    }
    for (const p of dust) {
      const sky=p.z<.19;
      const angle=p.angle+t*1.45*(.3+p.z);
      const radius=16+(p.band===0?115:74)*p.r**1.75;
      const a=tilts[p.band],c=Math.cos(a),s=Math.sin(a);
      const x=Math.cos(angle)*radius,y=Math.sin(angle)*radius*.32+p.jitter*(1+p.r*7);
      const weight=sky?1:t**2;
      const px=(x*c-y*s)*(1-weight)+Math.cos(angle)*(58+p.r*139)*weight;
      const py=(x*s+y*c)*(1-weight)+Math.sin(angle)*(32+p.r*74)*weight;
      ctx.globalAlpha=(.18+.7*p.z)*(sky?.68:1)*(1-.6*t);
      ctx.fillStyle=palette[p.band];
      ctx.beginPath();ctx.arc(px,py,p.size*(sky?.7:.85),0,Math.PI*2);ctx.fill();
      if (p.size>1.22) glow(6,px,py,['#2fd6cc','#8872ff','#569fea'][p.band]);
    }
    ctx.globalAlpha=.85;
    glow(28,0,0,'#24bbaa');glow(14,0,0,'#fffce1');
    ctx.fillStyle='#fcffff';
    ctx.beginPath();ctx.moveTo(0,-26);ctx.quadraticCurveTo(1,0,32,0);
    ctx.quadraticCurveTo(1,0,0,26);ctx.quadraticCurveTo(-1,0,-32,0);ctx.quadraticCurveTo(-1,0,0,-26);ctx.fill();
  }
  return (leaving=false)=>{
    cancelAnimationFrame(frame);
    if (reduced()) {paint(1);return;}
    const start=performance.now();
    const tick=now=>{
      const t=Math.min(1,(now-start)/(leaving?245:880));
      paint(leaving?1-t*t:1-(1-t)**3);
      if(t<1 && canvas.isConnected) frame=requestAnimationFrame(tick);
    };
    tick(start);
  };
}
