import {html,render} from 'lit';
import {cutout,walkUrl,type Person} from '../../data/library-characters.ts';
import {original} from '../../data/library-media.ts';
import {facts,say} from './actions.ts';
type Bounds={aspect:number;cx:number;wide:number;top:number;bottom:number;cut:boolean;ghost?:boolean};
type Figure={p:Person;i:number;el:HTMLElement;body:HTMLImageElement;refl:HTMLImageElement;walk:HTMLVideoElement;tag:HTMLElement;box:Bounds;role:string;over:boolean;set:boolean;canWalk?:boolean;fresh?:boolean;pending?:string};
const BASE=1000,WALK_RATE=1.5;
export const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));
export const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
export const stageRole=(p:Person)=>p.walk&&p.roles.fullbody?'fullbody':['front','portrait','fullbody','fullbodyBack'].find(role=>p.roles[role])||'';
export function figures(signal:AbortSignal){
  const boxes=new Map<string,Promise<Bounds|null>>();
  function boxOf(url:string) {
    if (boxes.has(url)) return boxes.get(url)!;
    const promise = new Promise<Bounds|null>(resolve => {
      const img = new Image();
      img.onload = () => {
        const w = 96, h = Math.max(1, Math.round(96 * img.naturalHeight / img.naturalWidth)), canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
        const g = canvas.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0, w, h);
        const a = g.getImageData(0, 0, w, h).data; let x0 = w, x1 = 0, y0 = h, y1 = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[(y * w + x) * 4 + 3] > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 < x0) { x0 = 0; x1 = w - 1; y0 = 0; y1 = h - 1; }
        resolve({ aspect: img.naturalWidth / img.naturalHeight, cx: (x0 + x1 + 1) / 2 / w, wide: (x1 + 1 - x0) / w, top: y0 / h, bottom: (y1 + 1) / h, cut: (y1 + 1) / h > .985 });
      };
      img.onerror = () => { boxes.delete(url); resolve(null); }; img.src = url; // (Not remembered: it is asked for again the next time.)
    });
    boxes.set(url, promise); return promise;
  }
  async function setRole(fig:Figure, role:string) {
    fig.pending=role;const id=fig.p.roles[role]; if (!id) { fig.el.classList.add('is-ghost'); return false; }
    // Without its cut-out the picture stands there whole, with soft edges.
    let url = cutout(id), box = await boxOf(url); const whole = !box; if (whole) box = await boxOf(url = original(id));
    if (signal.aborted || fig.pending!==role || !fig.el.isConnected) return false;
    if (!box) { if (!fig.role) fig.el.classList.add('is-ghost'); return false; }
    fig.role = role; fig.box = box; fig.el.classList.remove('is-ghost'); fig.body.src = url; fig.refl.src = url;
    for (const img of [fig.body, fig.refl]) { img.style.height = BASE + 'px'; img.style.width = BASE * box.aspect + 'px'; img.style.left = -box.cx * BASE * box.aspect + 'px'; img.style.top = -box.bottom * BASE + 'px'; }
    fig.refl.style.transformOrigin = '50% ' + box.bottom * 100 + '%'; fig.refl.style.display = box.cut ? 'none' : '';
    const veil = whole ? 'radial-gradient(closest-side,var(--color-search-video) 62%,transparent)' : box.cut ? 'linear-gradient(180deg,var(--color-search-video) 62%,transparent 97%),linear-gradient(90deg,transparent 1%,var(--color-search-video) 20%,var(--color-search-video) 80%,transparent 99%)' : '';
    fig.body.style.webkitMaskImage = fig.body.style.maskImage = veil; fig.body.style.webkitMaskComposite = veil && !whole ? 'source-in' : ''; fig.body.style.maskComposite = veil && !whole ? 'intersect' : '';
    fig.canWalk=false;placeWalk(fig); return true;
  }

  // The walk video is laid in the person's own space so its last frame stands exactly where the still stands.
  function placeWalk(fig:Figure) {
    const v = fig.p.walk, b = fig.box; if (!v || b.cut || b.ghost || fig.role !== 'fullbody') return;
    const s = (b.bottom - b.top) * BASE / (v.bottom - v.top);
    Object.assign(fig.walk.style, { width: v.width * s + 'px', height: v.height * s + 'px', left: -v.centre * s + 'px', top: -v.bottom * s + 'px' }); fig.canWalk = true;
  }
  return setRole;
}
  export function still(fig:Figure) { if (!fig) return; fig.el.classList.remove('is-walking'); fig.walk.pause(); }
export function makeFigure(p:Person,i:number,stage:HTMLElement):Figure{
  const el=document.createElement('div');el.className='lu-fig';el.dataset.luFig=String(i);
  render(html`<img class="lu-refl" alt=""><img class="lu-body" alt=${p.name}><video class="lu-walk" muted playsinline preload="none"></video><i class="lu-ghost"></i><span class="lu-tag">${p.name}</span>`,el);
  stage.append(el);
  const fig:Figure={p,i,el,body:el.querySelector('.lu-body')!,refl:el.querySelector('.lu-refl')!,walk:el.querySelector('video')!,tag:el.querySelector('.lu-tag')!,
    box:{aspect:.4,cx:.5,wide:1,top:0,bottom:1,cut:false,ghost:true},role:'',over:false,set:false};
  el.onpointerenter=()=>{fig.over=true;};el.onpointerleave=()=>{fig.over=false;};return fig;
}
export type CastStage={
  cast:Person[];figs:Figure[];chips:HTMLElement[];shown:number;target:number;pos:number;on:number;lit:number;restAt:number;mode:'line'|'near'|'far';
  stop:()=>void;
};
export function watchStage(root:HTMLElement,signal:AbortSignal,state:CastStage){
  let W=0,H=0,k=1,raf=0,last=performance.now(),far=0,near=0;
  const $=(name:string)=>root.querySelector<HTMLInputElement>('[data-lu="'+name+'"]')!;
  const at=()=>clamp(Math.round(state.target),0,Math.max(0,state.cast.length-1));
  function enter(i:number){
    const {figs}=state;
    for(const fig of figs)if(fig.i!==i)still(fig);
    state.on=i;state.lit=0;const fig=figs[i];if(!fig?.canWalk||fig.role!=='fullbody'||!fig.p.walk)return;
    if(!fig.walk.src)fig.walk.src=walkUrl(fig.p.id)+'?v='+fig.p.walk.version;
    fig.walk.playbackRate=WALK_RATE;try{fig.walk.currentTime=0;}catch{}
    void fig.walk.play().then(()=>{if(!signal.aborted&&state.on===i&&state.mode!=='far')fig.el.classList.add('is-walking');}).catch(()=>still(fig));
  }
  function show(i:number){
    if(i===state.shown)return;state.shown=i;const p=state.cast[i],wall=$('wall'),under=$('under');if(!p)return;
    wall.classList.add('is-out');under.classList.add('is-out');state.stop();
    setTimeout(()=>{
      if(signal.aborted||state.shown!==i||state.cast[i]!==p)return;
      const wide=[...p.name].reduce((sum,ch)=>sum+(ch.charCodeAt(0)>255?1:.58),0);
      wall.textContent = p.name; wall.style.fontSize = `calc(${Math.min(330, 1500 / Math.max(2.2, wide))}px * var(--k))`;
      $('facts').textContent=facts(p);render(say(p),$('say'));wall.classList.remove('is-out');under.classList.remove('is-out');
    },150);
  }
  function layout(now:number){
    if(signal.aborted)return;raf=requestAnimationFrame(layout);
    const {figs,chips,mode,target,restAt}=state;
    let {pos,on,lit}=state;
    const farTo=mode==='far'?1:0,nearTo=mode==='near'?1:0;
    const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; const ease = (rate:number) => 1 - Math.exp(-dt * rate);
    pos += (target - pos) * ease(9); far += (farTo - far) * ease(7); near += (nearTo - near) * ease(7);
    const n = figs.length, here = at(), unit = H * .66 / 180, shot = $('shot').classList.contains('is-on'), query = $('find').value.trim().toLowerCase();
    const rows = n <= 8 ? 1 : n <= 20 ? 2 : n <= 33 ? 3 : n <= 48 ? 4 : Math.ceil(n / 14), cols = Math.max(1, Math.ceil(n / rows)), farSize = Math.min(.54, .84 / rows - .035);
    // Who is on: while the strip moves the stage empties; once it rests the chosen one comes on.
    if (mode === 'line') { if (on !== here) { lit += (0 - lit) * ease(16); if ((lit < .03 || on < 0) && n && figs[here]?.set && now - restAt > 420 && Math.abs(target - pos) < .04){ enter(here);on=state.on;lit=state.lit;} } else lit += (1 - lit) * ease(figs[on]?.el.classList.contains('is-walking') ? 14 : 1.9); }
    else { if (mode === 'near' && on !== here) on = here; lit += (1 - lit) * ease(8); }
    state.pos=pos;state.on=on;state.lit=lit;
    root.dataset.on = mode === 'line' && on === here && lit > .12 ? '1' : '0';
    for (const fig of figs) {
      if(mode==='line'&&far<.002&&near<.002&&fig.i!==on&&fig.el.style.visibility==='hidden')continue;
      const b = fig.box, p = fig.p, d = fig.i - pos, ad = Math.abs(d), frac = Math.max(.05, b.bottom - b.top), full = !b.cut;
      const bust = full ? 0 : Math.min(H * .74, W * .3 * frac / (b.wide * b.aspect)); // a picture that ends at the chest: a bust that never reaches the words
      const mine = fig.i === on, rise = mine ? lit : 0;
      let x = W * .5, y = H * .79 + (1 - rise) * H * .012, tall = full ? H * .64 / 180 * p.cm : Math.min(H * .6, bust), light = .2 + .8 * rise, alpha = mine ? clamp(rise * 1.6, 0, 1) : 0, blur = 0, tag = 0;
      if (far > .002) {
        const row = Math.floor(fig.i / cols), col = fig.i % cols, inRow = Math.min(cols, n - row * cols), step = Math.min(W * .9 / cols, H * farSize * .56), match = !query || p.name.toLowerCase().includes(query);
        const fx = W * .5 + (col - (inRow - 1) / 2) * step, fy = rows === 1 ? H * .82 : H * (.945 - (rows - 1 - row) * (farSize + .045));
        x = lerp(x, fx, far); y = lerp(y, fy, far); tall = lerp(tall, unit * p.cm * farSize / .66, far); light = lerp(light, (fig.over ? 1.08 : .86) * (match ? 1 : .22), far); alpha = lerp(alpha, 1, far); tag = lerp(tag, match ? .78 : .2, far);
      }
      if (near > .002) {
        if (fig.i === here) { x = lerp(x, W * .34, near); y = lerp(y, full ? H * .93 : Math.min(H * .95, H * .57 + bust / 2), near); tall = lerp(tall, full ? unit * p.cm * 1.21 : bust, near); light = lerp(light, 1, near); alpha = lerp(alpha, shot ? 0 : 1, near); tag = 0; }
        else { alpha *= clamp(1 - near * 1.6, 0, 1); x += Math.sign(d) * W * .12 * near; blur += near * 6; tag *= 1 - near; }
      }
      const s = tall / (frac * BASE), el = fig.el;
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(4)})`;
      el.style.zIndex = String(far > .5 ? 100 + Math.floor(fig.i / cols) : 100 - Math.round(ad * 10));
      el.style.opacity = alpha.toFixed(3); el.style.visibility = alpha < .01 ? 'hidden' : '';
      el.style.filter = `brightness(${clamp(light, 0, 1.1).toFixed(3)})` + (blur > .05 ? ` blur(${(blur * k).toFixed(1)}px)` : '');
      fig.tag.style.fontSize = (Math.max(12, 15 * k) / s).toFixed(1) + 'px'; fig.tag.style.top = (14 * k / s).toFixed(1) + 'px'; fig.tag.style.opacity = tag.toFixed(2);
    }
    const step = 132 * k;
    chips.forEach((el, i) => { const d = i - pos, ad = Math.abs(d); if (ad > 9) { el.style.visibility = 'hidden'; return; } el.style.visibility = ''; el.style.transform = `translateX(${(d * step).toFixed(1)}px) scale(${(1 - clamp(ad, 0, 1) * .14).toFixed(3)})`; el.style.opacity = clamp(1.15 - ad * .2, 0, 1).toFixed(2); el.classList.toggle('is-on', i === here); });
    const quiet = far > .4 || near > .25 || !n || on !== here; $('wall').style.visibility = quiet ? 'hidden' : ''; $('under').style.visibility = quiet ? 'hidden' : '';
    if (!quiet) show(here);
  }
  function size(){
    W=root.clientWidth;H=root.clientHeight;k=H/1080;
    ((root.getRootNode() as ShadowRoot).host as HTMLElement).style.setProperty('--k',String(k));
  }
  const watch=new ResizeObserver(size);watch.observe(root);size();raf=requestAnimationFrame(layout);
  signal.addEventListener('abort',()=>{watch.disconnect();cancelAnimationFrame(raf);state.figs.forEach(still);},{once:true});
  return {width:()=>W};
}
