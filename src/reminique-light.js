import { limit, traits } from '../shared/star-nebula.js';
import { onWear, starBody, worn } from '../ui/parts/star/body.ts';

// One body of light follows the launcher, the greeting and then the conversation.
// Its geometry is deterministic so folding or changing size never replaces it.
export function createLight(shell,reduced) {
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  const ctx=canvas.getContext('2d');
  // Fine threads are lost when a large picture is shown small: a look of its own is drawn as large as it is seen.
  function fit(){
    const wide=worn()&&Math.min(720,Math.ceil(canvas.getBoundingClientRect().width*devicePixelRatio/20)*40)||720;
    if(canvas.width!==wide||canvas.height!==wide*11/18){canvas.width=wide;canvas.height=wide*11/18;ctx?.setTransform(wide/360,0,0,wide/360,wide/2,wide*11/36);}
    canvas.toggleAttribute('data-own',Boolean(worn()));
  }
  fit();
  const draw=ctx?starBody(ctx):()=>{};
  const star=shell.querySelector('.rmc-star');
  const shape=traits.map(()=>0);
  let desired=shape.slice(),flash=0,before=0,first=0;
  const paint=()=>draw(time,energy,x,y,Number(canvas.parentNode===star),dream,shape,flash,first);
  /** `begun`: shown as the ball it began with, which is what its traits colour. */
  function evolve(values={},begun=false){
    before=Number(begun);if(reduced())first=before;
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
      flash*=.946;first+=(before-first)*.12;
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
    fit();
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
  document.addEventListener('visibilitychange',syncMotion);
  document.addEventListener('fullscreenchange',syncMotion);
  window.addEventListener('resize',fit);
  onWear(()=>{fit();wake();});
  return {shape:()=>desired,move,wake,evolve,sparkle,syncMotion,origin:()=>canvas.getBoundingClientRect()};
}
