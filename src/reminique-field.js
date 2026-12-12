import { group } from './reminique-layout.js';

const tau = Math.PI * 2;
const limit = (x,min,max) => Math.min(max,Math.max(min,x));
const mix = (a,b,t) => a+(b-a)*t;
function aura(tone) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 160;
  const c = tile.getContext('2d');
  const grad = c.createRadialGradient(80,80,0,80,80,80);
  for (const [r,a] of [[0,'ff'],[.04,'d9'],[.12,'6c'],[.3,'32'],[.62,'0e'],[1,'00']]) grad.addColorStop(r,tone+a);
  c.fillStyle = grad;
  c.fillRect(0,0,160,160);
  return tile;
}

// Keep the expensive fibre drawing off the animation path. Between camera
// movements the only moving pixels are small signals on actual connections.
export function createField({ canvas, light, hint, choose, signal, paused }) {
  const base = canvas.getContext('2d'), glow = light.getContext('2d');
  const tiles = new Map();
  function shine(c,x,y,r,tone,opacity=1,ry=r) {
    if (!tiles.has(tone)) tiles.set(tone,aura(tone));
    c.globalAlpha = opacity;
    c.drawImage(tiles.get(tone),x-r,y-ry,2*r,2*ry);
    c.globalAlpha = 1;
  }
  function dot(c,x,y,r,tone) {
    c.fillStyle = tone;
    c.beginPath();
    c.arc(x,y,r,0,tau);
    c.fill();
  }
  let graph, focus, hover, kind='', match, observing=false, suspended=false, frame=0, dirty=true;
  const sparks=new Map();
  let w=0,h=0, time=0, last=0, fit=1, flight, growth, labels=[];
  const camera = { x:0,y:0,z:0,yaw:0,pitch:0,zoom:1,shift:0 };
  const active = p => (!kind || kind===group(p)) && (!match || match.has(p));
  const bright = p => {
    if (observing) return active(p);
    const center = hover || focus;
    return center ? p===center || center.adjacent.has(p) : active(p);
  };
  function invalidate() { dirty=true; schedule(); }
  function schedule() {
    if (!frame && !suspended && !signal.aborted && !document.hidden && graph?.points.length) frame=requestAnimationFrame(draw);
  }
  function resize() {
    w=canvas.clientWidth; h=canvas.clientHeight;
    const dpr = Math.min(2,window.devicePixelRatio||1,Math.sqrt(3800000/(w*h)));
    for (const c of [base,glow]) {
      c.canvas.width=Math.round(w*dpr);
      c.canvas.height=Math.round(h*dpr);
      c.setTransform(dpr,0,0,dpr,0,0);
    }
    invalidate();
  }
  function project() {
    const {yaw,pitch,zoom,shift}=camera;
    const ca=Math.cos(yaw), sa=Math.sin(yaw), cb=Math.cos(pitch), sb=Math.sin(pitch);
    const mobile = w<=720, portrait = w<h;
    const stacked=mobile && h>540;
    const cx=observing ? (stacked?w/2:Math.max(96,(w-Math.min(407,w*.45))/2))
      : (w+ (mobile ? 0 : 45))/2 - (mobile ? 0 : Math.min(190,w*.21))*shift;
    const reserve=graph.replay ? Math.min(mobile?160:106,h*.29) : 0;
    const cy=observing ? (stacked ? Math.max(112,(h-Math.min(h*.62,540)-24)/2) : h*.51)
      : (h-reserve)*.51 - (mobile ? h*.18*shift : 0);
    const width=Math.min((w-(mobile?24:98))*.497,(h-reserve)*.92);
    const height=Math.min((h-reserve)*.432,w*.76);
    fit=Math.max(1,Math.min(width,height));
    for (const p of graph.points) {
      const dx=p.x-camera.x, dy=p.y-camera.y, dz=(p.z-camera.z)*fit;
      const x=(portrait ? dy : dx)*width, y=(portrait ? -dx : dy)*height;
      const depth=dz*ca+x*sa, z=depth*cb+y*sb;
      p.scale=1/limit(1-z/(fit*4),.62,1.55);
      p.sx=cx+(x*ca-dz*sa)*p.scale*zoom;
      p.sy=cy+(y*cb-depth*sb)*p.scale*zoom;
      p.inView=p.sx>-20 && p.sy>-20 && p.sx<w+20 && p.sy<h+20;
      p.radius=(p.hub ? 2.6+Math.min(3.6,Math.sqrt(p.adjacent.size)*.26)
        : p.root ? 2.75 : p.adjacent.size ? 1.25+p.seed*1.1 : .78+p.seed*.82)*p.scale*Math.pow(zoom,.31)*(mobile && graph.points.length>300 ? .69 : 1);
    }
  }
  function paths() {
    const center=hover||focus;
    for (const e of graph.edges) {
      const {from:a,to:b,seed,tone}=e;
      const dx=b.sx-a.sx,dy=b.sy-a.sy;
      const bend=(.11+seed*.24)*(a.seed>.48?1:-1);
      e.x1=a.sx+dx*.22+dy*bend; e.y1=a.sy+dy*.22-dx*bend;
      e.x2=b.sx-dx*.31-dy*bend*.23; e.y2=b.sy-dy*.31+dx*bend*.23;
      e.lit=center ? a===center || b===center : (active(a)||active(b));
      if (!(a.inView||b.inView) && ((a.sx<0&&b.sx<0)||(a.sx>w&&b.sx>w)||(a.sy<0&&b.sy<0)||(a.sy>h&&b.sy>h))) {
        e.lit=false;
        continue;
      }
      const strong = center && e.lit;
      const power = e.lit ? strong ? .68 : .24+seed*.27 : .053;
      base.strokeStyle=tone;
      base.beginPath();
      base.moveTo(a.sx,a.sy);
      base.bezierCurveTo(e.x1,e.y1,e.x2,e.y2,b.sx,b.sy);
      if (e.lit) {
        base.lineWidth=strong?4:3.2;
        base.globalAlpha=power*.12;
        base.stroke();
      }
      base.lineWidth=strong ? 1.1 : .52+seed*.31;
      base.globalAlpha=power*(w<640 && graph.edges.length>300 ? .67 : 1);
      base.stroke();
    }
    base.globalAlpha=1;
  }
  function drawLabels() {
    const center=hover||focus;
    const choices=graph.replay ? graph.roots : focus ? [...focus.adjacent].sort((a,b)=>b.hub-a.hub||b.adjacent.size-a.adjacent.size) : graph.ordered;
    labels=[];
    base.font='500 14px system-ui, sans-serif';
    base.textBaseline='middle';
    for (const p of choices) {
      if (!p.inView || !bright(p) || !p.name || p===hover || (center && !center.adjacent.has(p))) continue;
      if (graph.replay && !p.hub && p.adjacent.size<4) continue;
      if (!focus && !kind && !match && !p.hub && graph.roots.some(n=>n.hub)) continue;
      const len=w<620?98:154;
      let name=p.name;
      if (base.measureText(name).width>len) {
        name=Array.from(name).slice(0,24).join('');
        while (name.length && base.measureText(name+'…').width>len) name=name.slice(0,-1);
        name+='…';
      }
      const size=base.measureText(name).width;
      const x=p.sx-(p.sx+size>w-35?size+19: -19), y=p.sy-23;
      if (x<(w<=720?8:72)||y<104||y>h-(graph.replay?(w<=720?215:176):90)||x+size>w-8) continue;
      if (observing && (w<=720 ? y>h*.32 : x+size>w-450)) continue;
      if (focus && (w<=720 ? y>h*.57 : x+size>w-360)) continue;
      if (labels.some(l=>x<l.x+l.size+32 && x+size+32>l.x && Math.abs(y-l.y)<52)) continue;
      if (graph.roots.some(n=>n!==p && n.sx>x-7 && n.sx<x+size+7 && Math.abs(y-n.sy)<12)) continue;
      labels.push({x,y,size,p});
      base.shadowColor='#020414';
      base.shadowBlur=5;
      base.strokeStyle='#060a19d4';
      base.lineWidth=5;
      base.lineJoin='round';
      base.strokeText(name,x,y);
      base.fillStyle=p.hub?'#fff1db':'#e5edff';
      base.fillText(name,x,y);
      base.shadowBlur=0;
      if (labels.length >= (w<640?4:8)) break;
    }
  }
  function paint() {
    project();
    base.clearRect(0,0,w,h);
    base.globalCompositeOperation='lighter';
    for (const p of graph.roots.slice(0,14)) {
      if (!p.inView || !bright(p)) continue;
      const r = (p.rank<5?.92:.48)*fit;
      shine(base,p.sx,p.sy,r,p.rank%2?'#694adf':'#245daf',.34,r*.81);
    }
    paths();
    // Keep the warm centre distinct even where a hundred filaments converge.
    base.globalCompositeOperation='source-over';
    for (const p of graph.roots) {
      if (p.inView && p.hub && bright(p) && p.adjacent.size>10) {
        shine(base,p.sx,p.sy,p.radius*6,'#432b36',1);
        dot(base,p.sx,p.sy,p.radius*1.35,'#773e1e');
      }
    }
    base.globalCompositeOperation='lighter';
    for (let i=graph.ordered.length-1;i>=0;i--) {
      const p=graph.ordered[i];
      if (!p.inView) continue;
      const {sx:x,sy:y,tone}=p;
      const main = p===focus||p===hover||p===graph.marker, lit=bright(p);
      const r = main ? Math.max(p.radius,4.5) : observing && lit ? Math.max(p.radius,match.size<16?4:2) : p.radius;
      if (!lit) {
        base.globalAlpha=.22;
        dot(base,x,y,r*.7,tone);
        base.globalAlpha=1;
        continue;
      }
      const power = p.adjacent.size || kind || match || main ? 1 : .61;
      shine(base,x,y,r*(p.root?11:7),tone,power*.68);
      if (p.hub || main) {
        shine(base,x,y,r*5,tone,.77);
        shine(base,x,y,r*12,tone,.68,r*.43);
        base.strokeStyle=tone;
        base.lineWidth=.75;
        base.globalAlpha=main?.95:.58;
        base.beginPath();
        base.arc(x,y,r*(main?3.5:2.1),0,tau);
        base.stroke();
        base.globalAlpha=1;
      }
      base.globalCompositeOperation='source-over';
      base.globalAlpha=power;
      dot(base,x,y,r,tone);
      base.globalCompositeOperation='lighter';
      base.globalAlpha=1;
      if (p.root || main) dot(base,x,y,r*.57,'#fff9f4');
    }
    base.globalCompositeOperation='source-over';
    drawLabels();
    dirty=false;
  }

  function signalAt(e,t,strength) {
    const {from:a,to:b,tone}=e;
    const q=1-t, u=q*q*q,v=3*q*q*t,m=3*q*t*t,n=t*t*t;
    const x=u*a.sx+v*e.x1+m*e.x2+n*b.sx, y=u*a.sy+v*e.y1+m*e.y2+n*b.sy;
    shine(glow,x,y,11,tone,strength);
    glow.globalAlpha=strength;
    dot(glow,x,y,1.18,'#e3f7ff');
    glow.globalAlpha=1;
  }
  function animate() {
    glow.clearRect(0,0,w,h);
    if (paused) return;
    glow.globalCompositeOperation='lighter';
    for (const [p,born] of sparks) {
      const age=(time-born)/1100;
      if (age>=1) {sparks.delete(p);continue;}
      if (!p.inView) continue;
      const radius=6+23*(1-(1-age)**3);
      shine(glow,p.sx,p.sy,radius*1.6,p.tone,(1-age)**2*.95);
      glow.globalAlpha=(1-age)**2*.68;
      glow.lineWidth=1.1;
      glow.strokeStyle=p.tone;
      glow.beginPath();
      glow.arc(p.sx,p.sy,radius,0,tau);
      glow.stroke();
      glow.globalAlpha=1;
    }
    const span=Math.max(1,graph.edges.length/160);
    const elapsed=growth ? (time-growth.at)/1600 : 2;
    for (const e of graph.edges) {
      if (!e.lit) continue;
      if (graph.replay && (sparks.has(e.from)||sparks.has(e.to))) {
        const from=sparks.get(e.from)??-Infinity, to=sparks.get(e.to)??-Infinity;
        const t=(time-Math.max(from,to))/1100;
        signalAt(e,from>to?t:1-t,Math.sin(Math.PI*t));
      } else if (elapsed<1.5 && growth.added.has(e)) {
        const t=elapsed-e.seed*.5;
        if (t>=0 && t<1) signalAt(e,t,.84);
      } else if (e.seed*span < 1 || focus || hover) {
        const t=(time/(3300+e.seed*4200)+e.seed*19)%1;
        signalAt(e,t,Math.sin(Math.PI*t)*.83);
      }
    }
    if (elapsed>=1.5) growth=null;
    for (const p of focus ? [focus] : graph.roots.slice(0,18)) {
      if (!p.inView || !bright(p)) continue;
      const t=(p.seed+time/4100)%1;
      glow.beginPath();
      glow.arc(p.sx,p.sy,(2+t*6)*p.radius,0,tau);
      glow.strokeStyle=p.tone;
      glow.globalAlpha=(1-t)*.54;
      glow.lineWidth=.88;
      glow.stroke();
      glow.globalAlpha=1;
      shine(glow,p.sx,p.sy,54,p.tone,.34+.26*Math.sin(t*tau));
    }
  }
  function draw(stamp) {
    frame=0;
    if (!w || !h || suspended || document.hidden || signal.aborted) return;
    if (!dirty && stamp-last<32) { schedule(); return; }
    time+=Math.min(64,stamp-last);
    last=stamp;
    if (flight) {
      const t=paused?1:Math.min((time-flight.at)/650,1), ease=t*t*(3-2*t);
      for (const key of Object.keys(flight.to)) camera[key]=mix(flight.from[key],flight.to[key],ease);
      if (t===1) flight=null;
      dirty=true;
    }
    if (dirty) paint();
    animate();
    if (!paused) schedule();
  }
  function move(to) {
    flight={from:{...camera},to,at:time};
    showHint(null);
    invalidate();
  }
  function select(p) {
    focus=p;
    move(p ? { x:p.x,y:p.y,z:p.z,shift:1,zoom:p.adjacent.size>38?1.46:1.98 }
      : { x:0,y:0,z:0,shift:0,yaw:0,pitch:0,zoom:1 });
  }
  function zoom(factor) {
    if (flight) Object.assign(camera,flight.to);
    flight=null;
    camera.zoom=limit(camera.zoom*factor,.45,7);
    showHint(null);
    invalidate();
  }
  function rotate(x,y) {
    if (flight) Object.assign(camera,flight.to);
    flight=null;
    camera.yaw+=x*.006;
    camera.pitch=limit(camera.pitch+y*.006,-1.5,1.5);
    showHint(null);
    invalidate();
  }
  function hit(x,y) {
    const label=labels.find(l=>x>=l.x-2&&x<=l.x+l.size+2&&Math.abs(y-l.y)<10);
    if (label) return label.p;
    let best=null,dist=Infinity;
    for (const p of graph?.points||[]) {
      if (!p.inView || (!focus && !active(p))) continue;
      const d=Math.hypot(p.sx-x,p.sy-y);
      if (d>p.radius+10) continue;
      const score=d-p.radius;
      if (score<dist) {dist=score;best=p;}
    }
    return best;
  }
  function showHint(p) {
    if (p===hover) return;
    hover=p;
    hint.hidden=!p;
    canvas.classList.toggle('is-hot',!!p);
    if (p) {
      hint.textContent=p.name;
      hint.style.left=limit(p.sx+14,8,w-hint.offsetWidth-10)+'px';
      hint.style.top=Math.max(8,p.sy-43)+'px';
    }
    invalidate();
  }
  const fingers=new Map();
  const distance=()=>{
    const [a,b]=[...fingers.values()];
    return Math.hypot(a.x-b.x,a.y-b.y);
  };
  function xy(event) {
    const box=canvas.getBoundingClientRect();
    return { x:(event.clientX-box.left)*w/box.width, y:(event.clientY-box.top)*h/box.height };
  }
  let dragged=false;
  canvas.addEventListener('pointerdown',event=>{
    if (event.button!==0) return;
    canvas.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId,xy(event));
    dragged=fingers.size>1;
  },{signal});
  canvas.addEventListener('pointermove',event=>{
    const old=fingers.get(event.pointerId), p=xy(event);
    if (!old) {
      if (!flight && !fingers.size && event.pointerType!=='touch') showHint(hit(p.x,p.y));
      return;
    }
    if (fingers.size>1) {
      const before=distance();
      fingers.set(event.pointerId,p);
      if (before>1 && fingers.size===2) zoom(distance()/before);
    } else if (dragged || Math.hypot(p.x-old.x,p.y-old.y)>4) {
      dragged=true;
      rotate(p.x-old.x,p.y-old.y);
      fingers.set(event.pointerId,p);
    }
  },{signal});
  canvas.addEventListener('pointerup',event=>{
    if (!fingers.delete(event.pointerId)||dragged) return;
    const p=xy(event);
    choose(hit(p.x,p.y));
  },{signal});
  canvas.addEventListener('lostpointercapture',e=>fingers.delete(e.pointerId),{signal});
  canvas.addEventListener('pointerleave',()=>showHint(null),{signal});
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    zoom(Math.exp(limit(-e.deltaY,-220,220)*.0015));
  },{signal,passive:false});
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  document.addEventListener('visibilitychange',schedule,{signal});
  signal.addEventListener('abort',()=>{ observer.disconnect(); cancelAnimationFrame(frame); },{once:true});
  return {
    zoom, rotate, select,
    replay(next,arrivals,continuous) {
      if (!graph?.replay) {
        focus=null; kind=''; match=null; flight=null;
        Object.assign(camera,{x:0,y:0,z:0,yaw:0,pitch:0,zoom:1,shift:0});
      }
      graph=next;
      growth=null;
      if (!continuous) sparks.clear();
      if (!paused) for (const p of arrivals) sparks.set(p,time);
      labels=[];
      showHint(null);
      invalidate();
    },
    update(next,selected) {
      sparks.clear();
      if (graph?.replay) {
        flight=null;
        Object.assign(camera,{x:0,y:0,z:0,yaw:0,pitch:0,zoom:1,shift:0});
      }
      const edgeId=e=>[e.from.id,e.to.id].sort().join('/');
      const old=new Set(graph?.edges.map(edgeId));
      graph=next;
      growth={ at:time, added:new Set(next.edges.filter(e=>!old.has(edgeId(e)))) };
      labels=[];
      if (!graph.points.length) resize();
      if (selected || focus) select(selected);
      else showHint(null);
      invalidate();
    },
    spotlight(points) {
      focus=null;kind='';observing=points.length>0;
      match=observing?new Set(points):null;
      if (!observing) {showHint(null);invalidate();return;}
      // Aim the camera at the day's results, above a bottom sheet or left
      // of the details pane. Point positions in the shared graph stay fixed.
      const middle=key=>{
        const values=points.map(p=>p[key]);
        return (Math.min(...values)+Math.max(...values))/2;
      };
      const zoom=points.length===1?1.1:w<=720 && h>540?.28:Math.max(.4,Math.min(.75,1-410/w));
      move({x:middle('x'),y:middle('y'),z:middle('z'),shift:1,yaw:0,pitch:0,zoom});
    },
    filter(type,results) { observing=false; kind=type; match=results; showHint(null); invalidate(); },
    pause(value) { paused=value; growth=null; sparks.clear(); invalidate(); },
    suspend(value) { suspended=value; if (!value) invalidate(); },
  };
}
