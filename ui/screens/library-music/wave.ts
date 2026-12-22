import {getLocale,koEn as L} from '../../../shared/i18n.js';
import {motionReduced} from '../../parts/base.ts';
import {reportDetail} from '../../parts/library/subject.ts';
import type {PickState} from '../../data/library-tracks.ts';
import {original} from '../../data/library-media.ts';
import {clock,EYE,GOLD,rnd,mix,spoken,timingText,type Bar} from './sound.ts';

const SEAM=5,RMAX=172;
const LINES = [[1, 3.2, 0, 3, 1], [.7, 4.6, 1.3, 2, .7], [.45, 6.1, 2.4, 1.5, .5], [.25, 8.3, .7, 1, .35]];
const lerp = (a:number,b:number,t:number) => a + (b - a) * t, clamp = (v:number,a:number,b:number) => Math.min(b, Math.max(a, v)), rgba = (c:number[],a:number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const big = (d:number) => clamp((Math.log(Math.max(4, d)) - Math.log(4)) / (Math.log(320) - Math.log(4)), 0, 1);
  const months = (i:number) => getLocale() === 'ko' ? (i + 1) + '월' : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i];
const ease=(v:number)=>v*v*(3-2*v);
type Hooks={
  signal:AbortSignal;host:HTMLElement;root:HTMLElement;
  learn:(s:Bar)=>void;refresh:()=>void;select:(n:number,range:boolean)=>void;
  change:(v:{type:'audio';id:string}|null,options?:{replace:boolean})=>void;
  state:()=>{pick:PickState;loading:boolean;query:string;order:string;chosen:Set<string>;choosing:boolean;any:boolean;busy:boolean};
  error:(message:string)=>void;
};
// The canvas and the player share one clock. Lit updates only on a change of track or controls.
export function wave(hooks:Hooks){
  const {host,root,signal,learn,change:onDetailChange}=hooks;
  const $=(s:string)=>root.querySelector<HTMLElement>(s)!;
  const cv=root.querySelector('canvas')!,g=cv.getContext('2d')!;
  const audio=new Audio();audio.preload='none';
  let ac:AudioContext|undefined,raf=0;
  let W=0,H=0,K=1,T=1,mid=0,list:Bar[]=[],f=0,ft=0,O=0,opened=false;
  let hover:Bar|null=null,sounding:Bar|null=null;
  let mouse={x:-999,y:-999,in:false},dwell=0,lastX=-999,moved=false,wheel=0,lastStep=0,rot=0,wrapOn=false,sp=30;
  let fade=0,fadeTo=0,unlocked=!!navigator.userActivation?.hasBeenActive,lean=.5,phase=0,level=.12,showLift=0,hintKey='';
  const calm=motionReduced();
  const current=()=>list[ft];
  const toast=(msg:string)=>hooks.error(msg);
  function pluckTone(s:Bar,soft=false) {
    if (!unlocked || calm || hooks.state().choosing || (opened && fadeTo > 0)) return; try { ac ||= new AudioContext(); if (ac.state === 'suspended') ac.resume(); const t = ac.currentTime, o = ac.createOscillator(), o2 = ac.createOscillator(), v = ac.createGain(), f0 = 880 * Math.pow(2, -3.2 * big(s.duration));
      o.type = 'triangle'; o.frequency.value = f0; o2.type = 'sine'; o2.frequency.value = f0 * 2.01; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(soft ? .025 : .04, t + .006); v.gain.exponentialRampToValueAtTime(.0005, t + 1.1); o.connect(v); o2.connect(v); v.connect(ac.destination); o.start(t); o2.start(t); o.stop(t + 1.2); o2.stop(t + 1.2); } catch { /* the wave is silent without it */ }
  }
  function sound(s:Bar,from?:number|null,loudly=false) {
    if (!s || !audio) return; if (s.v.availability === 'missing') { if (loudly) toast(L('이 소리의 파일을 찾을 수 없어요.', 'The file of this sound cannot be found.')); return; }
    const failed = (error:Error) => {
      if (error?.name === 'AbortError') return; // another sound took its place before it began
      if (sounding === s) fadeTo = 0; // it is not playing, so the next press starts it
      if (loudly && error?.name !== 'NotAllowedError') toast(L('이 소리를 재생하지 못했어요.', 'This sound could not be played.')); // after a reload the browser waits for a first click
    };
    if (sounding !== s) { sounding = s; audio.src = s.v.audioUrl || original(s.id); audio.volume = 0; fade = 0; const at = from ?? s.loud * s.duration; audio.addEventListener('loadedmetadata', () => { try { if (s===sounding&&at > 0) audio.currentTime = at; } catch { /* starts at the beginning */ } }, { once: true }); audio.play().catch(failed); }
    else { if (from != null) audio.currentTime = from; audio.play().catch(failed); }
    fadeTo = 1;
  }
  const hush = () => { fadeTo = 0; };
  const toggle = () => { const cur = current(); if (!cur) return; if (sounding === cur && fadeTo > 0) hush(); else sound(cur, sounding === cur ? null : 0, true); };
  function go(n:number) {
    const len = list.length; if (!len) return; const to = wrapOn ? ((n % len) + len) % len : clamp(n, 0, len - 1), ring = len + SEAM;
    if (to !== ft) { if (wrapOn) { if (to - f > ring / 2) f += ring; else if (f - to > ring / 2) f -= ring; } ft = to; moved = true; hush(); hooks.refresh(); }
  }
  function open(s:Bar,quiet=false) { if (!s || hooks.state().choosing) return; go(s.li); opened=true;hooks.refresh(); learn(s); if (Math.abs(f - ft) < .03) sound(s, 0, true); else moved = true; if (!quiet) onDetailChange({ type: 'audio', id: s.id }); }
  function close(quiet=false) { if (!opened) return false; opened = false; hooks.refresh();reportDetail(host); hush(); if (!quiet) onDetailChange(null); return true; }
  function pal(x:number,t:number) { const h = (((x / W * 230 + t * 38) % 360) + 360) % 360, sat = .62, lig = .7, q = lig + sat - lig * sat, p = 2 * lig - q, f2 = (v:number) => { v = ((v % 1) + 1) % 1; return v < 1 / 6 ? p + (q - p) * 6 * v : v < .5 ? q : v < 2 / 3 ? p + (q - p) * (2 / 3 - v) * 6 : p; }; return [f2(h / 360 + 1 / 3), f2(h / 360), f2(h / 360 - 1 / 3)].map(v => Math.round(v * 255)); }
  // The wave is a shape fixed on the screen; the sounds pass through it, one bar each.
  const Yc = (x:number,t:number) => { const u = x / W; return mid + H * .06 * Math.sin(u * 6.3 + 1 + Math.sin(t * .25) * .3) + H * .018 * Math.sin(u * 14 + 2 - t * .15); };
  const Hh = (x:number) => { const u = clamp(x / W, 0, 1); return H * .2 * (.16 + .84 * Math.abs(Math.sin(u * 10.4 + .6)) * (.45 + .55 * Math.pow(Math.sin(u * 3.3 + 1.1), 2))) * Math.pow(Math.sin(Math.PI * u), .45) * (.6 + .4 * Math.abs(Math.sin(x * .21 / K))); };
  function resize() {
    const r = devicePixelRatio || 1; W = root.clientWidth; H = root.clientHeight; if (!W || !H) return; K = Math.min(W / 1920, H / 1080) * (W < 1500 ? 1.12 : 1); T = Math.max(K, .8); host.style.setProperty('--k', T.toFixed(4)); root.classList.toggle('is-narrow', W < 1400); root.classList.toggle('is-short', H < 820);
    cv.width = Math.round(W * r); cv.height = Math.round(H * r); g.setTransform(r, 0, 0, r, 0, 0);
  }
  function icon(s:Bar,x:number,y:number,R:number,a:number,playing:boolean,t:number,full:boolean) {
    const show = full ? showLift : 0, c = show > .01 ? mix(s.base, pal(W * (.5 + .3 * Math.sin(t * .5)), t), show * .8) : s.base;
    if (!spoken(s.kind)) {
      g.beginPath(); g.arc(x, y, R, 0, 7); g.fillStyle = `rgba(35,32,29,${a})`; g.fill(); g.strokeStyle = rgba(c, a * .9); g.lineWidth = (full ? 1.6 : 1.2) * K; g.stroke();
      if (full) for (const q of [.84, .7, .56, .42]) { g.beginPath(); g.arc(x, y, R * q, 0, 7); g.strokeStyle = rgba(c, a * .22); g.lineWidth = K; g.stroke(); g.beginPath(); g.arc(x, y, R * q, rot + q * 9, rot + q * 9 + .7 + show * .9); g.strokeStyle = rgba(show > .01 ? mix(c, pal(q * W * 2.4, t * 1.4), show) : c, a * (.5 + .4 * show)); g.lineWidth = (1 + show * .8) * K; g.stroke(); }
      else { g.beginPath(); g.arc(x, y, R * .72, 0, 7); g.strokeStyle = rgba(c, a * .4); g.lineWidth = K; g.stroke(); }
      g.beginPath(); g.arc(x, y, R * .2, 0, 7); g.fillStyle = rgba(c, a); g.fill();
      if (full) { g.beginPath(); g.arc(x, y, R * .04, 0, 7); g.fillStyle = `rgba(27,26,25,${a})`; g.fill(); g.beginPath(); g.moveTo(x + Math.cos(rot) * R * .09, y + Math.sin(rot) * R * .09); g.lineTo(x + Math.cos(rot) * R * .17, y + Math.sin(rot) * R * .17); g.strokeStyle = `rgba(27,26,25,${a * .7})`; g.lineWidth = 2 * K; g.stroke(); }
    } else {
      g.beginPath(); g.arc(x, y, R, 0, 7); g.fillStyle = `rgba(30,38,40,${a})`; g.fill(); g.strokeStyle = rgba(c, a * .9); g.lineWidth = (full ? 1.6 : 1.2) * K; g.stroke();
      const n = full ? 17 : 5, gap = R * (full ? 1.2 : 1) / n; g.lineCap = 'round'; g.lineWidth = Math.max(1.5, gap * .34); g.strokeStyle = rgba(c, a);
      for (let k = 0; k < n; k++) { const p = s.peaks ? s.peaks[Math.floor((k + .5) * s.peaks.length / n)] || .3 : .25 + .5 * rnd(s.i * 5.1 + k * 2.3), h = R * .55 * (.15 + p) * Math.sin(Math.PI * (k + .7) / (n + .4)) * (playing ? .65 + .35 * Math.sin(t * 9 + k * 1.3) : 1), bx = x + (k - (n - 1) / 2) * gap; g.beginPath(); g.moveTo(bx, y - h); g.lineTo(bx, y + h); g.stroke(); } g.lineCap = 'butt';
    }
  }
  // The same light as Create › Voice: four layered lines, each a soft glow under a crisp stroke, fading into the dark at
  // both ends, leaning toward the pointer and swelling while a sound plays.
  function lightLines(c:number[],to:number,t:number) {
    level += (to - level) * .05; lean += ((mouse.in ? clamp(.5 + (mouse.x / W - .5) * .5, .25, .75) : .5) - lean) * .04; if (!calm) phase += .016 * (.9 + level * 2.6);
    const amp = Math.min(H * .2, 14 * K + level * H * .2), grd = g.createLinearGradient(0, 0, W, 0); grd.addColorStop(0, rgba(c, 0)); if (showLift > .01) for (const [at, al] of [[.14, .5], [.3, .9], [.5, 1], [.7, .9], [.86, .5]]) grd.addColorStop(at, rgba(mix(c, pal(at * W, t), showLift * .9), al)); else grd.addColorStop(clamp(lean, .15, .85), rgba(c, 1)); grd.addColorStop(1, rgba(c, 0));
    g.save(); g.strokeStyle = grd; g.lineCap = 'round'; const centre = lean * W, spread = W * .62;
    for (const [scale, wv, offset, weight, alpha] of LINES) {
      g.beginPath(); for (let x = 0; x <= W; x += 6) { const d = (x - centre) / spread, env = Math.exp(-d * d * 2.2), y = Yc(x, t) + Math.sin(x / W * Math.PI * 2 * wv + phase * (1 + scale) + offset) * amp * scale * env * (.75 + .25 * Math.sin(x * .03 / K + phase + offset)); x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.globalAlpha = alpha * .35; g.lineWidth = weight * 6 * K; g.filter = 'blur(' + Math.max(1, Math.round(6 * K)) + 'px)'; g.stroke();
      g.globalAlpha = alpha * .9; g.lineWidth = weight * K; g.filter = 'none'; g.stroke();
    }
    g.restore();
  }
  function step(now:number){
    if(signal.aborted)return;
    raf=requestAnimationFrame(step);if(!W||!H)return;
    const time=now/1000,t=calm?0:time;
    const {busy,pick,loading,query,order,chosen,choosing,any}=hooks.state();
    f += (ft - f) * (calm ? 1 : .13); fade += (fadeTo - fade) * .12; audio.volume = clamp(fade, 0, 1); O += ((opened ? 1 : 0) - O) * (calm ? 1 : .09); const oe = ease(clamp(O, 0, 1)); mid = H * lerp(.47, .385, oe);
    if (fadeTo === 0 && fade < .02 && !audio.paused) { audio.pause(); sounding = null; }
    const cur = current(), n = list.length, cx = W / 2; sp = clamp(W / Math.max(1, n), 17 * K, 46 * K); wrapOn = n * sp >= W * .9; const extra = Math.max(1, Math.round(sp / (11.6 * K)) - 1), playing = cur && sounding === cur && fadeTo > 0;
    if (playing && !calm) rot += .012;
    const ring = n + (wrapOn ? SEAM : 0), near = n ? ((Math.round(f) % ring) + ring) % ring : 0, marked = list[near] || null; if (near !== lastStep && marked) { lastStep = near; marked.pluck = 1; pluckTone(marked, true); }
    if (marked) learn(marked);
    for (const s of list) {
      s.pluck *= .95; s.amp += ((s === sounding && fadeTo > 0 ? 1 : 0) - s.amp) * .08; if (s.li < 0) { s.sa = 0; s.front = 0; continue; }
      let d = s.li - f; if (wrapOn) d = (((d + ring / 2) % ring) + ring) % ring - ring / 2;
      s.sx = cx + d * sp; s.cy = Yc(s.sx, t); s.A = Hh(s.sx) * (.8 + .4 * big(s.duration)); s.front = clamp(1 - Math.abs(d), 0, 1);
      s.sa += (clamp(Math.min(s.sx - 20 * K, W - 20 * K - s.sx) / (200 * K), 0, 1) - s.sa) * .25;
    }
    const R = cur ? RMAX * K * ease(cur.front) * oe : 0, onDisc = cur && opened && Math.hypot(mouse.x - cur.sx, mouse.y - cur.cy) < R;
    // The pointer finds the bar it is on.
    let hit = null; if (mouse.in && !busy && !onDisc) { const s = barAt(mouse); if (s && (s.front < .5 || choosing)) hit = s; }
    if (!busy) for (const s of list) if (s.front < .5 && lastX > -900 && (lastX - s.sx) * (mouse.x - s.sx) < 0 && Math.abs(mouse.y - s.cy) < s.A + 20 * K) { s.pluck = 1; pluckTone(s); }
    lastX = mouse.in && !busy ? mouse.x : -999;
    if (hit !== hover) { hover = hit; dwell = now; if (hover) learn(hover); if (!hover && !(opened && sounding === cur)) hush(); }
    if (hover && unlocked && !opened && !choosing && now - dwell > 280 && (sounding !== hover || fadeTo === 0)) sound(hover);
    if(moved&&Math.abs(f-ft)<.03){
      moved=false;
      if(opened&&cur){
        sound(cur,0,true);
        if(/[?&]asset=/.test(location.hash)&&!location.hash.includes('asset='+encodeURIComponent(cur.id)))onDetailChange({type:'audio',id:cur.id},{replace:true});
      }
    }
    const onMid = cur && !opened && Math.abs(mouse.x - cur.sx) < 60 * K && mouse.y > cur.cy - cur.A - 150 * K && mouse.y < cur.cy + cur.A + 30 * K; cv.style.cursor = hover || onDisc || onMid ? 'pointer' : 'default';
    g.clearRect(0, 0, W, H);
    const c0 = cur ? cur.base : GOLD, rad = g.createRadialGradient(cx, mid, 0, cx, mid, H * .8); rad.addColorStop(0, 'rgba(58,53,47,.75)'); rad.addColorStop(.5, 'rgba(40,37,34,.3)'); rad.addColorStop(1, 'rgba(27,26,25,0)'); g.fillStyle = rad; g.fillRect(0, 0, W, H);
    const lift = cur ? cur.amp : 0; showLift = lift;
    lightLines(c0, .16 + .7 * lift, t);
    g.lineCap = 'round';
    for (const s of list) {
      if (s.sa < .02) continue; const picked = choosing && chosen.has(s.id), c = lift > .01 ? mix(s.c, pal(s.sx, t), lift * .9) : s.c, on = !choosing && (s === hover || s === marked), h = s.A * (1 + (on ? .14 : 0) + .3 * s.pluck * Math.sin(time * 26) + .16 * lift * Math.sin(t * 7 + s.sx * .02));
      // While choosing, the rest of the wave goes dim; a chosen bar is white and thick with a filled mark over it, and the bar under the pointer shows the empty mark it would get.
      const aim = choosing && s === hover && !picked;
      if (picked) { g.save(); g.shadowColor = `rgba(255,250,235,${.7 * s.sa})`; g.shadowBlur = 16 * K; g.lineWidth = 6.5 * K; g.strokeStyle = `rgba(250,246,236,${s.sa})`; g.beginPath(); g.moveTo(s.sx, s.cy - h); g.lineTo(s.sx, s.cy + h); g.stroke(); g.restore(); }
      else { g.lineWidth = (on ? 5 : 3.2) * K; g.strokeStyle = choosing ? rgba(s.c, s.sa * (aim ? .9 : .3)) : on ? rgba(lift > .01 ? mix(s.base, pal(s.sx, t), lift * .9) : s.base, s.sa) : rgba(c, s.sa * lerp(s.al, .5 + .5 * s.al, lift)); g.beginPath(); g.moveTo(s.sx, s.cy - h); g.lineTo(s.sx, s.cy + h); g.stroke(); }
      if (picked || aim) { const my = s.cy - h - 20 * K, mr = 8.5 * K; g.beginPath(); g.arc(s.sx, my, mr, 0, 7); if (picked) { g.fillStyle = `rgba(250,246,236,${s.sa})`; g.fill(); g.beginPath(); g.moveTo(s.sx - mr * .45, my + mr * .02); g.lineTo(s.sx - mr * .1, my + mr * .38); g.lineTo(s.sx + mr * .48, my - mr * .34); g.strokeStyle = `rgba(27,26,25,${s.sa})`; g.lineWidth = 1.9 * K; g.stroke(); } else { g.strokeStyle = `rgba(236,231,220,${.7 * s.sa})`; g.lineWidth = 1.4 * K; g.stroke(); } }
    }
    // The wave is a frame that is always there: faint bars fill the whole width, and a sound is one of them lit up.
    // Between the newest and the first sound the bars stay low, so the join can still be seen.
    { const m = extra + 1, p = sp / m, turn = Math.max(1, ring * m), k0 = Math.floor(f * m - (cx + 30) / p), k1 = Math.ceil(f * m + (W - cx + 30) / p);
      for (let k = k0; k <= k1; k++) { const kk = wrapOn ? ((k % turn) + turn) % turn : k, at = kk / m; if (kk % m === 0 && at >= 0 && at < n) continue;
        const x = cx + (k - f * m) * p, y = Yc(x, t), quiet = wrapOn && at > n - 1 ? .4 : 1, own = n ? list[clamp(Math.round(at), 0, n - 1)] : null, v = rnd(kk * 7.3 + 2.1), v2 = rnd(kk * 1.9 + 5.7), base = own ? own.c : GOLD, c = lift > .01 ? mix(base, pal(x, t), lift * .9) : base;
        const hh = Hh(x) * (.16 + .84 * v * v) * quiet * (1 + .16 * lift * Math.sin(t * 7 + x * .02)), fadeX = clamp(Math.min(x - 20 * K, W - 20 * K - x) / (200 * K), 0, 1);
        g.lineWidth = (1.3 + 1.3 * v2) * K; g.strokeStyle = rgba(c, fadeX * (.2 + .38 * v2) * (quiet < 1 ? .7 : 1) * (choosing ? .45 : 1)); g.beginPath(); g.moveTo(x, y - hh); g.lineTo(x, y + hh); g.stroke(); } }
    if (!n) { g.font = `${Math.round(22 * T)}px Georgia, "Noto Serif KR", "Nanum Myeongjo", serif`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = 'rgba(236,231,220,.62)'; g.fillText(loading ? L('소리를 읽는 중…', 'Reading the sounds…') : any || query || pick.view !== 'all' || pick.format ? L('찾는 소리가 없습니다', 'No sound matches') : L('아직 소리가 없습니다 · 만들기에서 첫 소리를 만들어 보세요', 'No sounds yet · make your first one in Create'), cx, mid + H * .25); }
    g.lineCap = 'butt';
    // Where the row begins and ends, and which month each stretch is from.
    if (n && oe < .98) { g.font = `${Math.round(15 * T)}px "Pretendard Variable", Pretendard, "Malgun Gothic", sans-serif`; g.textBaseline = 'top'; const y = mid + H * .245, see = 1 - oe, taken:[number,number][] = [], recent = order === 'recent', pad = 18 * K;
      // A label is drawn only where it has room: the two ends of the row first, then the months.
      const put = (x:number,text:string,a:number,align:string,tick:string,must:boolean) => { const w = g.measureText(text).width, x0 = align === 'right' ? x - 8 * K - w : x + 8 * K, x1 = x0 + w; if (!must && taken.some(([p, q]) => x0 < q + pad && x1 > p - pad)) return; taken.push([x0, x1]); g.fillStyle = tick; g.fillRect(x, y - 12 * K, 1, 8 * K); g.textAlign = 'left'; g.fillStyle = `rgba(236,231,220,${a * see})`; g.fillText(text, x0, y); };
      const a = list[0], z = list[n - 1]; if (a.sa > .05) put(a.sx - sp / 2, recent ? (pick.sort === 'oldest' ? L('처음 · ', 'First · ') : L('최근 · ', 'Newest · ')) + months(a.month) : L('짧은 것', 'Shortest'), a.sa * .8, 'left', rgba(a.base, a.sa * .7 * see), true);
      if (z.sa > .05 && n > 1) put(z.sx + sp / 2, recent ? (pick.sort === 'oldest' ? L('최근', 'Newest') : L('처음', 'First')) : L('긴 것', 'Longest'), z.sa * .5, 'right', `rgba(236,231,220,${z.sa * .3 * see})`, false);
      if (recent) { let was = -1; list.forEach((s, j) => { if (j && s.month !== was && s.sa > .05) put(s.sx - sp / 2, months(s.month), s.sa * .34, 'left', `rgba(236,231,220,${s.sa * .16 * see})`, false); was = s.month; }); } }
    // Only a chosen sound grows out of its bar: a record for music, a ring with its voice for speech.
    for (const s of list.filter(s => s.front > .02).sort((a, b) => a.front - b.front)) { const r = RMAX * K * ease(s.front) * oe; if (r < 1) continue; const a = clamp(r / (40 * K), 0, 1), c = s === cur && lift > .01 ? mix(s.base, pal(W * (.5 + .3 * Math.sin(t * .5)), t), lift * .8) : s.base; g.save(); g.shadowColor = rgba(c, (.3 + .2 * s.amp) * a); g.shadowBlur = 70 * K; g.beginPath(); g.arc(s.sx, s.cy, r, 0, 7); g.fillStyle = 'rgba(30,28,26,1)'; g.fill(); g.restore(); icon(s, s.sx, s.cy, r, a, playing && s === cur, time, r > 60 * K);
      if (sounding === s && audio.duration && s.front > .8) { const p = audio.currentTime / audio.duration; g.beginPath(); g.arc(s.sx, s.cy, r + 12 * K, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); g.strokeStyle = rgba(c, s.amp * oe); g.lineWidth = 2.5 * K; g.lineCap = 'round'; g.stroke(); g.lineCap = 'butt'; } }
    // A small sign over the bar the pointer is on, or over the one standing in the middle.
    const tag = $('.ld-tag'), who = choosing ? null : hover || marked, sa = busy ? 0 : hover ? 1 : clamp(1 - O * 2.5, 0, 1);
    if (who && sa > .02) { const y = who.cy - who.A - 78 * K, c = who.base; g.setLineDash([3 * K, 5 * K]); g.beginPath(); g.moveTo(who.sx, y + 32 * K); g.lineTo(who.sx, who.cy - who.A - 14 * K); g.strokeStyle = rgba(c, .5 * sa); g.lineWidth = K; g.stroke(); g.setLineDash([]); icon(who, who.sx, y, 28 * K, sa, sounding === who, time, false);
      tag.style.left = clamp(who.sx, 220 * K, W - 220 * K) + 'px'; tag.style.top = y - 40 * K - 4 * T + 'px'; const text = who.label.length > 40 ? who.label.slice(0, 39) + '…' : who.label, sub = EYE[who.kind] + ' · ' + clock(who.duration) + (who.v.favorite ? ' · ★' : ''); if (tag.firstChild!.textContent !== text) tag.firstChild!.textContent = text; if (tag.lastChild!.textContent !== sub) tag.lastChild!.textContent = sub; tag.style.setProperty("--presence",String(sa)); } else tag.style.setProperty("--presence","0");
    const nowEl = $('.ld-now'), oa = cur ? oe * clamp(1 - Math.abs(f - ft) * 2.2, 0, 1) : 0; nowEl.style.setProperty("--presence",String(oa)); nowEl.style.visibility = oa < .02 ? 'hidden' : 'visible'; const acts = $('.ld-acts'); acts.style.opacity = String(oe); acts.style.visibility = oe < .02 ? 'hidden' : 'visible';

    reportDetail(host,opened&&cur&&oa>.5?cur.id:undefined);
    if(opened&&cur){
      const voice=spoken(cur.kind);
      const lyric=voice?'':timingText(cur.timing,sounding===cur&&!audio.paused?audio.currentTime:-1);
      const line=$('.ld-line'),text=voice?(cur.first&&cur.first!==cur.label?'“'+cur.first+'”':''):lyric||cur.mood;
      if(line.textContent!==text){line.className=voice?'ld-line':lyric?'ld-line is-sung':'ld-line is-mood';line.textContent=text;}
    }
    const sign = playing ? '❙❙' : '▶', play = $('[data-ld="play"]'); if (play.textContent !== sign) play.textContent = sign;
    if (opened && cur) { const here = sounding === cur && audio.duration ? audio.currentTime : 0, long = sounding === cur && audio.duration ? audio.duration : cur.duration; $('.ld-seek i').style.width = (long ? clamp(here / long, 0, 1) * 100 : 0) + '%'; const text = clock(here) + ' / ' + clock(long), el = $('.ld-time'); if (el.textContent !== text) el.textContent = text; }
    const hint = choosing ? '' : !n ? '' : opened ? L('원을 누르면 듣기·멈추기 · 좌우 화살표로 다음 소리 · 빈 곳을 누르거나 Esc로 닫기', 'Press the disc to play or pause · arrow keys for the next sound · press an empty place or Esc to close') : L('휠로 넘기기 · 막대에 머물면 미리 듣기 · 누르면 열림', 'Turn the wheel to move · rest on a bar to hear it · press to open');
    if (hint !== hintKey) { hintKey = hint; $('.ld-hint').textContent = hint; }
  }

  // The bar at a place on the screen, the one in the middle included.
  const barAt = (p:{x:number;y:number}) => { let hit = null; if (p.y > 110 * K && p.y < H * .63) for (const s of list) if (s.sa > .08 && Math.abs(p.x - s.sx) < sp / 2 && Math.abs(p.y - s.cy) < s.A + 46 * K) hit = s; return hit; };
  const at=(e:MouseEvent)=>{const b=cv.getBoundingClientRect();return {x:(e.clientX-b.left)*W/b.width,y:(e.clientY-b.top)*H/b.height};};
    cv.addEventListener('pointermove', event => { mouse = { ...at(event), in: true }; }, { signal });
    cv.addEventListener('pointerleave', () => { mouse.in = false; }, { signal });
    addEventListener('pointerdown', () => { unlocked = true; }, { capture: true, signal });
    cv.addEventListener('click', event => {
      const cur = current(), p = at(event); if (hooks.state().busy) return;
      const bar = barAt(p); if (hooks.state().choosing) { if (bar) hooks.select(bar.li,event.shiftKey); return; }
      if (bar && bar !== cur && !(opened && cur && Math.hypot(p.x - cur.sx, p.y - cur.cy) < RMAX * K)) return open(bar);
      if (!cur) return;
      if (opened) { if (Math.hypot(p.x - cur.sx, p.y - cur.cy) < RMAX * K) toggle(); else close(); }
      else if (Math.abs(p.x - cur.sx) < 60 * K && p.y > cur.cy - cur.A - 150 * K && p.y < cur.cy + cur.A + 30 * K) open(cur);
    }, { signal });
  root.addEventListener('wheel',e=>{
    if(hooks.state().busy||(e.target as Element).closest('.ld-sel-menu'))return;
    e.preventDefault();if(opened)close();wheel+=e.deltaY+e.deltaX;
    if(Math.abs(wheel)>50){go(ft+Math.sign(wheel));wheel=0;}
  },{signal,passive:false});
  audio.addEventListener('ended',()=>{
    const cur=current();
    if(opened&&sounding===cur&&cur.li<list.length-1&&!hooks.state().busy){sounding=null;go(cur.li+1);}
    else hush();
  },{signal});
  audio.addEventListener('error',()=>{if(sounding)hush();},{signal});
  const observer=new ResizeObserver(resize);observer.observe(root);resize();raf=requestAnimationFrame(step);
  signal.addEventListener('abort',()=>{
    observer.disconnect();cancelAnimationFrame(raf);audio.pause();audio.removeAttribute('src');audio.load();void ac?.close();reportDetail(host);
  },{once:true});
  return {current,close,open,hush,toggle,go,
    get opened(){return opened;},get playing(){return !!sounding;},
    reset(bars:Bar[],id?:string){
      list=bars;const at=list.findIndex(s=>s.id===id);ft=Math.max(0,at);if(at<0)f=ft;hover=null;
      list.forEach((s,i)=>s.li=i);if(!list.length)close();hooks.refresh();
    },
    shift(dir:number){go(ft+dir);},
    seek(ratio:number){const s=current();if(s)sound(s,clamp(ratio,0,.995)*(sounding===s&&audio.duration?audio.duration:s.duration),true);}
  };
}
