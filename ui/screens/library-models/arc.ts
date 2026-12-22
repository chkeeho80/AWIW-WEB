import {html,render,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {thumbnail} from '../../data/library-media.ts';
import type {Model} from '../../data/library-models.ts';
import {clamp,title,tone,small,poster} from './catalog.ts';

const WY = 1440, R = 1100, STEP = 7.1 * Math.PI / 180, EASE = 'cubic-bezier(.2,.9,.2,1)';
const HERO = { y: 492, w: 240, h: 336 };
export type Rect={x:number;y:number;w:number;h:number};
type Card=Model|{id:string};
export function picture(url:string,relative=false){
  return url?html`<img alt="" style=${relative?'position:relative':nothing} src=${url}
    @load=${(e:Event)=>(e.target as Element).classList.add('is-in')}
    @error=${(e:Event)=>(e.target as HTMLImageElement).hidden=true}>`:nothing;
}
type Events={activate:(m:Model,from:Rect)=>void;image:(id:string)=>void;pick:(m:Model)=>void;choosing:()=>boolean;selected:Set<string>};
export function createArc(root:HTMLElement,signal:AbortSignal,events:Events){
  const get=(cls:string)=>root.querySelector<HTMLElement>('.ld-'+cls)!;
  const stage=get('stage'),ringEl=get('ring'),strip=get('strip'),heroEl=get('hero'),tint=get('tint'),dot=get('scrub-bar').firstElementChild as HTMLElement,count=get('scrub-n');
  const ring={list:[] as Card[],kind:'lora',rot:0,target:0,span:50,born:0,from:0,nodes:new Map<number,HTMLButtonElement>(),total:0};
  let width=1920,scale=1,settle=0,running=0,drag:{x:number;at:number;moved:boolean}|null=null;
  let matches:Set<string>|null=null,current:HTMLElement|null=null;
  const local=(r:DOMRect)=>{const s=stage.getBoundingClientRect(),k=s.width/width;return {x:(r.left-s.left)/k,y:(r.top-s.top)/k,w:r.width/k,h:r.height/k};};
  function fit() {
    const w = root.clientWidth, h = root.clientHeight; if (!w || !h) return;
    scale = Math.min(h / 1080, w / 1400); width = Math.round(w / scale);
    stage.style.width = width + 'px'; stage.style.transform = `translate(0,${Math.max(0, (h - 1080 * scale) / 2)}px) scale(${scale})`; kick();
  }
  function set(list:Card[],kind:'lora'|'pic'|'ghost',at=0,total=list.length){
    ring.span=kind==='lora'?50:24;
    ring.nodes.clear();ringEl.replaceChildren();
    Object.assign(ring,{list,kind,rot:at,target:at,born:performance.now(),from:at,total});kick();
  }
  function card(i:number){
    const m=ring.list[i],el=document.createElement('button');el.type='button';el.dataset.i=String(i);
    if('family' in m){
      el.className='ld-rc'+(m.availability==='missing'?' is-gone':'');
      render(html`<span class="ld-rc-img" style=${'--c:'+tone(m)}><b>${title(m)}</b>${picture(small(m),true)}<u></u></span><span class="ld-rc-name">${title(m)}</span>`,el);
    }else{
      const ghost=ring.kind==='ghost';el.className=ghost?'ld-rc is-pic is-ghost':'ld-rc is-pic';
      if(ghost)el.tabIndex=-1;
      render(html`<span class="ld-rc-img">${!ghost?picture(thumbnail(m.id)):i===2?html`<b>${L('만들면 여기에 놓여요','Pictures you make will stand here')}</b>`:nothing}</span>`,el);
    }
    ringEl.append(el);return el;
  }
  function kick(){if(!signal.aborted)running||=requestAnimationFrame(tick);}
  function tick(now:number) {
    running = 0; if (signal.aborted) return;
    const n = ring.list.length, cx = width / 2, span = Math.min(ring.span * Math.PI / 180, Math.asin(Math.min(1, (cx - 70) / R)));
    ring.rot += (ring.target - ring.rot) * .17; if (Math.abs(ring.target - ring.rot) < .002) ring.rot = ring.target;
    const lo = Math.max(0, Math.floor(ring.rot - span / STEP - 1)), hi = Math.min(n - 1, Math.ceil(ring.rot + span / STEP + 1)), keep = new Set();
    const front = Math.round(ring.rot), hits=ring.kind==='lora'?matches:null;
    let young = false;
    for (let i = lo; i <= hi; i++) {
      const a = (i - ring.rot) * STEP, edge = clamp((span - Math.abs(a)) / (STEP * .9), 0, 1); if (edge <= 0) continue;
      keep.add(i); let el = ring.nodes.get(i); if (!el) { el = card(i); ring.nodes.set(i, el); }
      const age = clamp((now - ring.born - Math.abs(i - ring.from) * 45) / 520, 0, 1), e = 1 - Math.pow(1 - age, 3); if (age < 1) young = true;
      const near = Math.max(0, 1 - Math.abs(a) / STEP), r = R * (.5 + .5 * e), s = (1 + .2 * near) * (.6 + .4 * e);
      el.style.transform = `translate(${(cx + r * Math.sin(a)).toFixed(1)}px,${(WY - r * Math.cos(a)).toFixed(1)}px) rotate(${a.toFixed(4)}rad) scale(${s.toFixed(3)})`;
      el.style.opacity = (edge * e).toFixed(3); el.style.zIndex = String(20 - Math.abs(i - front));
      el.classList.toggle('is-front', i === front); el.classList.toggle('is-hit', !!hits?.has(ring.list[i].id)); if (ring.kind === 'lora') el.classList.toggle('is-picked', events.selected.has(ring.list[i].id));
    }
    for (const [i, el] of ring.nodes) if (!keep.has(i)) { el.remove(); ring.nodes.delete(i); }
    ringEl.classList.toggle('is-finding', !!hits);
    dot.style.left = (n > 1 ? ring.rot / (n - 1) * 100 : 50) + '%';
    if (n && ring.kind !== 'ghost') count.textContent = `${front + 1} / ${ring.total.toLocaleString()}`;
    if (ring.rot !== ring.target || young) kick();
  }
  const turn = (to:number) => { ring.target = clamp(to, 0, Math.max(0, ring.list.length - 1)); kick(); };
  function hero(m:Model|undefined,fromRect?:Rect,label=''){
    const old=current,el=document.createElement('div');current=el;
    el.className='ld-hero-card';el.style.setProperty('--c',m?tone(m):'var(--color-library-empty-base)');
    const load=(url:string,target:HTMLElement,done:()=>void)=>{
      if(!url)return;
      const probe=new Image();
      probe.onload=()=>{if(!signal.aborted&&el===current){target.style.backgroundImage='url('+JSON.stringify(probe.src)+')';done();}};
      probe.src=url;
    };
    tint.classList.remove('is-in');
    if(m){
      el.classList.add('is-blank');
      load(poster(m)||small(m),el,()=>el.classList.remove('is-blank'));
      load(small(m),tint,()=>tint.classList.add('is-in'));
    }else render(html`<b>${label}</b>`,el);
    heroEl.append(el);
    if (fromRect) { const x = width / 2 - HERO.w / 2; el.animate([{ transform: `translate(${fromRect.x - x}px,${fromRect.y - HERO.y}px) scale(${fromRect.w / HERO.w},${fromRect.h / HERO.h})`, transformOrigin: '0 0', opacity: .4 }, { transform: 'none', transformOrigin: '0 0', opacity: 1 }], { duration: 760, easing: EASE }); }
    else el.animate([{ opacity: 0, transform: 'scale(.9) translateY(30px)' }, { opacity: 1, transform: 'none' }], { duration: 600, easing: EASE });
    if (old) old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.86) translateY(40px)' }], { duration: 420, easing: 'ease-in' }).onfinish = () => old.remove();
  }
  const o={signal};
    root.addEventListener('wheel', e => {
      if ((e.target as Element).closest('.ld-sheet,.ld-show,textarea')) return;
      if ((e.target as Element).closest('.ld-strip')) { strip.scrollLeft += e.deltaY || e.deltaX; e.preventDefault(); return; }
      e.preventDefault(); turn(ring.target + clamp((Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) / 100, -3, 3));
      clearTimeout(settle); settle = window.setTimeout(() => turn(Math.round(ring.target)), 140);
    }, { signal, passive: false });
    ringEl.addEventListener('pointerdown', e => { if (e.button) return; drag = { x: e.clientX, at: ring.target, moved: false }; ringEl.setPointerCapture(e.pointerId); }, o);
    ringEl.addEventListener('pointermove', e => { if (!drag) return; const d = (e.clientX - drag.x) / scale; if (Math.abs(d) > 5) drag.moved = true; if (drag.moved) turn(drag.at - d / 136); }, o);
    ringEl.addEventListener('pointercancel', () => { drag = null; }, o);
    ringEl.addEventListener('pointerup', e => {
      const d = drag; drag = null; if (!d) return; if (d.moved) return turn(Math.round(ring.target));
      const el = (root.getRootNode() as ShadowRoot).elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.ld-rc'); if (!el) return; const i = Number(el.dataset.i);
      if (ring.kind === 'lora' && (events.choosing() || e.ctrlKey || e.metaKey)) return events.pick(ring.list[i] as Model);
      if (i !== Math.round(ring.target)) return turn(i);
      if (ring.kind === 'lora') events.activate(ring.list[i] as Model, local(el.querySelector('.ld-rc-img')!.getBoundingClientRect())); else if (ring.kind === 'pic') events.image(ring.list[i].id);
    }, o);
  const watch=new ResizeObserver(fit);watch.observe(root);fit();
  signal.addEventListener('abort',()=>{watch.disconnect();clearTimeout(settle);cancelAnimationFrame(running);},{once:true});
  return {hero,local,set,turn,kick,ring,strip,count,search:(models:Model[])=>{matches=models.length?new Set(models.map(m=>m.id)):null;kick();}};
}
