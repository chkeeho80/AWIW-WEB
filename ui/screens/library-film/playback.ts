import {html,svg,nothing,render} from 'lit';
import {zoomOf} from '../../parts/side-menu.ts';
import {source,tr,type Board,type Work} from '../../data/library-film.ts';
import {plan,cutName,cutLabel,plainName} from './works.ts';
import {clock,counted,SOUND_OFF,SOUND_ON,type Locate} from './views.ts';

// Only the current cut and the playhead change while playing.
export function playback(host:HTMLElement,root:HTMLElement,from:Locate,signal:AbortSignal){
  const $=(name:string)=>root.querySelector<HTMLElement>(`[data-lc="${name}"]`)!;
  const video=$('video') as HTMLVideoElement,poster=$('poster') as HTMLImageElement;
  let frame=0,wireFrame=0,slideTimer=0,board:Board|undefined;
  const s={...plan(),one:undefined as Work|undefined,part:-1,muted:true,covered:false};
  const play=()=>{if(!s.covered)void video.play().catch(()=>{});};
  const resize=()=>{size();wire();};
  const observer=new ResizeObserver(resize);
  observer.observe(root);
  render(SOUND_OFF,$('sound'));
  $('film').addEventListener('transitionend',wire,{signal});
  video.addEventListener('playing',()=>video.classList.add('is-on'),{signal});
  video.addEventListener('ended',()=>{
    if(s.mode==='cuts'&&s.parts.length)playPart((Number(video.dataset.part)+1)%s.parts.length);
  },{signal});
  signal.addEventListener('abort',()=>{
    observer.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(wireFrame);
    clearTimeout(slideTimer);
    poster.onload=null;
    video.pause();
    video.removeAttribute('src');
    video.load();
  },{once:true});
  function cover(value:boolean){
    s.covered=value;
    if(value)video.pause();
    else if(s.one&&s.mode!=='stills'&&!$('film').classList.contains('is-paused'))play();
  }
  function size() { if (!root) return; const W = root.clientWidth, H = root.clientHeight; if (!W || !H) return; const k = Math.max(.72, Math.min(W / 1660, H / 1000)); host.style.setProperty('--k', k.toFixed(4));
    root.classList.toggle('is-narrow', W < 1250); const film = $('film'); if (!film) return;
    const [w, hgt] = String(s.one?.screening?.ratio || board?.ratio || '9:16').split(':').map(Number), r = (w || 9) / (hgt || 16), side = (W < 1250 ? 330 : 500) * k, maxH = H - 330 * k, maxW = Math.max(220, W - 2 * side);
    let fh = maxH, fw = fh * r; if (fw > maxW) { fw = maxW; fh = fw / r; } film.style.width = Math.round(fw) + 'px'; film.style.height = Math.round(fh) + 'px'; }
  function show(one:Board,work?:Work,error=''){
    board=one;
    s.one=work;
    Object.assign(s,plan(work));
    const filmBox=$('film');
    clearTimeout(slideTimer);
    poster.onload=null;
    s.part=-1;
    video.pause(); video.removeAttribute('src'); video.load(); video.classList.remove('is-on'); poster.classList.remove('is-on'); filmBox.classList.remove('is-paused');
    const cover = one.cover ? source(one.cover, one.id, '') : null; $('glow').style.backgroundImage = cover?.thumb ? `url("${cover.thumb}")` : 'none';
    if (cover?.thumb) { poster.src = cover.thumb; poster.classList.add('is-on'); } else poster.removeAttribute('src');
    render(nothing,$('made'));
    render(nothing,$('wires'));
    root.classList.toggle('is-waiting', !work);
    size();
    const {parts}=s;
    render(parts.map(({item,seconds},index)=>{
      const pic=from(item).thumb;
      return html`<button type="button" class="lc-seg" data-lc-seg=${index} style="--w:${Math.max(seconds,2)}">${pic?html`<img src=${pic} alt="" loading="lazy" draggable="false">`:nothing}<b>${cutLabel(item.title)}</b><em>${Math.round(seconds)}${tr('sec')}</em></button>`;
    }),$('track'));
    $('line').hidden=$('cut').hidden=!parts.length;
    if(!work){$('tag').textContent=error||tr('loading');return;}
    $('sound').hidden=s.mode==='stills';
    video.muted=s.muted;
    if(s.film||parts.length){
      $('tag').textContent=tr('tag_'+s.mode);
      render(counted('line_'+s.mode,parts.length),$('lineHead'));
      video.loop=!!s.film;
      if(s.film){video.src=from(s.film).file;play();}
      else playPart(0);
    }
    else { $('tag').textContent = tr(s.stills.length ? 'tag_stills' : 'tag_none'); $('clock').textContent = ''; slides(0); }
    if (parts.length) tick(0, true); }
  function playPart(index:number) { const part = s.parts[index]; if (!part || !video) return; video.dataset.part = String(index); video.muted = s.muted; video.src = from(part.item).file; play(); }
  function slides(index:number) {
    const list=s.stills;
    if(!list.length||signal.aborted)return;
    if(index&&list.length===1&&poster.classList.contains('is-on'))return;
    const got=from(list[index%list.length]);
    // Keep this board's cover visible until its first still replaces it.
    if(index)poster.classList.remove('is-on');
    slideTimer=window.setTimeout(()=>{
      if(signal.aborted||s.stills!==list)return;
      poster.onload=()=>{if(!signal.aborted&&s.stills===list)poster.classList.add('is-on');};
      poster.src=got.file||got.thumb;
      slideTimer=window.setTimeout(()=>slides(index+1),3800);
    },260);
  }

  // The cut that is playing: its number and name, its place on the line, and what it was made from, wired into the film.
  function tick(index:number, force=false) { const part = s.parts[index]; if (!part || (index === s.part && !force)) return; s.part = index; const title = part.item.title;
    $('cutNum').textContent = cutLabel(title) || String(index + 1); $('cutName').textContent = cutName(title) || tr('unnamed'); $('cutOf').textContent = tr('cutOf', { at: index + 1, n: s.parts.length, s: Math.round(part.seconds) });
    const cut = $('cut'); cut.classList.remove('is-tick'); void cut.offsetWidth; cut.classList.add('is-tick');
    for (const seg of $('track').children) { const n = Number(seg.getAttribute('data-lc-seg')); seg.classList.toggle('is-now', n === index); seg.classList.toggle('is-past', n < index); }
    render(html`<div class="lc-made-head">${tr('madeFrom')}</div>${part.made.length?part.made.map((made,n)=>{
      const got=from(made),pic=got.thumb||got.file;
      return html`<button type="button" class="lc-ing is-${made.role}" style="--i:${n}"
        data-lc-open=${made.nodeId||nothing} data-lc-asset=${!made.nodeId&&made.assetId||nothing} ?disabled=${!made.nodeId&&!made.assetId}>
        <span class="lc-ing-pic">${pic?html`<img src=${pic} alt="" draggable="false">`:nothing}</span>
        <span class="lc-ing-text"><small>${tr('role_'+made.role)}</small><strong>${plainName(made.title)||tr('unnamed')}</strong></span></button>`;
    }):html`<div class="lc-made-none">${tr('madeNone')}</div>`}`,$('made'));
    const glow = from(part.item).thumb; if (glow) $('glow').style.backgroundImage = `url("${glow}")`;
    cancelAnimationFrame(wireFrame);
    wireFrame=requestAnimationFrame(wire);
  }

  function wire() { const lines = $('wires'), film = $('film'); if (!lines || !film) return; const pics = [...root.querySelectorAll('.lc-ing-pic')], base = root.getBoundingClientRect(), f = film.getBoundingClientRect(); if (!pics.length || root.classList.contains('is-narrow')) { render(nothing,lines); return; }
    const z = zoomOf(root), x0 = (f.right - base.left) / z + 2, mid = (f.top - base.top + f.height / 2) / z, n = pics.length;
    render(pics.map((pic, index) => { const r = pic.getBoundingClientRect(), x1 = (r.left - base.left) / z - 10, y1 = (r.top - base.top + r.height / 2) / z, y0 = mid + (index - (n - 1) / 2) * Math.min(46, f.height / z / (n + 1)), dx = (x1 - x0) * .5, length = Math.hypot(x1 - x0, y1 - y0) * 1.25;
      return svg`<path style="--len:${length.toFixed(0)}" d="M${x1.toFixed(1)},${y1.toFixed(1)} C${(x1 - dx).toFixed(1)},${y1.toFixed(1)} ${(x0 + dx).toFixed(1)},${y0.toFixed(1)} ${x0.toFixed(1)},${y0.toFixed(1)}"/><circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="3.2"/>`; }), lines); }

  function playhead() { if (!root) return; frame = requestAnimationFrame(playhead); const mark = $('play'); if (!video || !mark) return;
    if (!s.parts.length || !s.total || !s.one || s.covered) { mark.hidden = true; return; } let at = 0;
    if (s.mode === 'film') { if (!video.duration) { mark.hidden = true; return; } at = video.currentTime / video.duration * s.total; }
    else { const index = Number(video.dataset.part) || 0; at = (s.starts[index] || 0) + Math.min(video.currentTime || 0, s.parts[index]?.seconds || 0); }
    let index=s.starts.length-1; while(index>0&&s.starts[index]>at+.01)index--; tick(index);
    const seg = $('track').children[index]; if (seg) { const r = seg.getBoundingClientRect(), line = $('line').getBoundingClientRect(), within = Math.min(1, Math.max(0, (at - s.starts[index]) / s.parts[index].seconds)); mark.style.left = (r.left - line.left + r.width * within) / zoomOf($('line')) + 'px'; mark.hidden = false; }
    $('clock').textContent = `${clock(at)} / ${clock(s.mode === 'film' && video.duration ? video.duration : s.total)}`; }

  function seek(index:number) { if (!s.parts[index] || !video) return; if (s.mode === 'film') { if (!video.duration) return; video.currentTime = s.starts[index] / s.total * video.duration + .02; play(); } else if (s.mode === 'cuts') playPart(index); $('film').classList.remove('is-paused'); }
  function toggle() { if (!video || s.mode === 'stills' || !s.one) return; if (video.paused) { play(); $('film').classList.remove('is-paused'); } else { video.pause(); $('film').classList.add('is-paused'); } }
  function sound(){
    s.muted=!s.muted;
    video.muted=s.muted;
    render(s.muted?SOUND_OFF:SOUND_ON,$('sound'));
    $('sound').setAttribute('aria-pressed',String(!s.muted));
  }
  root.addEventListener('pointermove',event=>{
    const seg=(event.target as Element).closest<HTMLElement>('[data-lc-seg]'),tip=$('tip');
    if(!seg){tip.classList.remove('is-on');return;}
    const r=seg.getBoundingClientRect(),line=$('line');
    tip.textContent=s.parts[Number(seg.dataset.lcSeg)]?.item.title||'';
    tip.style.left=(r.left-line.getBoundingClientRect().left+r.width/2)/zoomOf(line)+'px';
    tip.classList.add('is-on');
  },{signal});
  size();
  frame=requestAnimationFrame(playhead);
  return {show,cover,seek,sound,toggle,move:(by:number)=>seek(Math.max(0,Math.min(s.part+by,s.parts.length-1))),
    ingredients:()=>s.parts[s.part]?.made.filter(i=>i.nodeId)??[]};
}
