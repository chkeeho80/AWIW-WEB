import{a as kt,c as yt,d as wt}from"./chunk-R5GC5RMO.js";import{a as H}from"./chunk-PWNUPZGK.js";import{a as ft,b as T}from"./chunk-ZSQI3JLD.js";import{b as gt,c as bt}from"./chunk-BNRTLTNS.js";import"./chunk-SHDUR6Y5.js";import"./chunk-2KIUMR4W.js";import{a as ut,b as p,c as C,e as v,g as $,h as vt,i as ht}from"./chunk-WCJ3225F.js";import{a as pt,f as _,j as mt}from"./chunk-5X7LX6OG.js";import"./chunk-VC46IEJQ.js";var n=(a,t)=>_("libraryFilm."+a,t);async function D(a,t){let i=await mt(a,{signal:t,fallback:n("failed")});return i.data??i}async function xt(a){let[t,i]=await Promise.all([D("/api/canvas/library",a),D("/api/gallery/origins?mediaType=all",a).catch(()=>null)]);return{list:t.canvases??[],sections:i?.sections??{}}}function Z(a,t,i){return D("/api/canvas/library/"+encodeURIComponent(a)+"?state="+t,i)}async function $t(a,t,i){let s=new URLSearchParams({mediaType:"all",origin:a,sort:"recent",offset:String(t),limit:"60"}),e=await D("/api/gallery/images?"+s,i);return{items:(e.items??[]).map(l=>({assetId:l.id,media:l.mediaType||"image",title:l.name||l.file||"",seconds:l.duration})),total:e.total??0}}var M=(a,t,i="")=>a.assetId?{thumb:gt(a.assetId),file:bt(a.assetId)}:a?.fileId?{thumb:`/api/canvas/boards/${encodeURIComponent(t)}/files/${encodeURIComponent(a.fileId)}/thumbnail`,file:`/api/canvas/boards/${encodeURIComponent(t)}/files/${encodeURIComponent(a.fileId)}`}:a?.promptId?{thumb:"",file:`/api/comfy/environments/${encodeURIComponent(i)}/output?promptId=${encodeURIComponent(a.promptId)}&index=${encodeURIComponent(String(a.index))}`}:{thumb:"",file:""};var Yt=["film","cut","place","prop","picture","sound","take"],j=[["set-studio","section_setStudio"],["film","section_film"],["legacy","section_legacy"],["test","section_test"],["internal","section_internal"]],A={created:(a,t)=>String(t.createdAt).localeCompare(String(a.createdAt)),updated:(a,t)=>String(t.updatedAt).localeCompare(String(a.updatedAt)),name:(a,t)=>String(a.name).localeCompare(String(t.name),void 0,{numeric:!0,sensitivity:"base"}),most:(a,t)=>t.used-a.used||String(t.createdAt).localeCompare(String(a.createdAt))},zt="awiw.library-canvas.order",It=a=>{let t=/(?:^|[^A-Za-z])C(\d+)/.exec(String(a||""));return t?Number(t[1]):1/0},Kt=a=>/^\s*\((?:보류|held|hold)\)/i.test(String(a||"")),J=a=>{let t=/(?:^|[^A-Za-z])(C\d+[a-z]?)/i.exec(String(a||""));return t?t[1]:""},Lt=a=>String(a||"").replace(/^\s*C\d+[a-z]?(?:-\d+[a-z]?)?\s*/i,"").trim()||String(a||""),St=a=>String(a||"").replace(/^(?:장소|옷|소품|Place|Clothes|Prop)\s*·\s*/i,""),W=a=>a.nodeId||a.assetId||`${a.promptId}:${a.index}`;function Q(a){try{a&&localStorage.setItem(zt,a);let t=a||localStorage.getItem(zt);if(t&&Object.hasOwn(A,t))return t}catch{}return a||"created"}var Ct=a=>a.sort((t,i)=>It(t.title)-It(i.title));function P(a){return Yt.map(t=>{let i=a.filter(s=>s.kind===t);return{kind:t,rows:t==="cut"?Ct(i):i}}).filter(t=>t.rows.length)}function tt(a){let t=a?.items??[],i=a?.screening,s=new Map(t.filter(h=>h.nodeId).map(h=>[h.nodeId,h])),e=i?.film&&s.get(i.film.nodeId),r=e?.media==="video"?e:void 0,l=e?(i?.film?.parts??[]).map(h=>s.get(h)).filter(h=>h?.media==="video"):[];l.length||(l=Ct(t.filter(h=>h.kind==="cut"&&h.media==="video"&&!Kt(h.title))));function d(h){let L=[];for(let R of h.nodeId&&i?.made?.[h.nodeId]||[]){let N=s.get(R.nodeId);if(R.role==="person"?L.push({...R,media:"image"}):N&&L.push({...N,role:R.role}),L.length===5)break}return L}let b=[],w=0,x=l.map(h=>{let L=Math.max(1,Number(h.seconds)||5);return b.push(w),w+=L,{item:h,seconds:L,made:d(h)}}),o=t.filter(h=>h.media==="image"&&["picture","place","prop"].includes(h.kind||""));return{film:r,parts:x,stills:o,starts:b,total:w,mode:r?"film":x.length?"cuts":"stills"}}var E=a=>p`<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${a}</svg>`,Ft=E(C`<path d="M7 17 17 7M8 7h9v9"/>`),Rt=E(C`<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>`),Xt=E(C`<path d="m15 18-6-6 6-6"/>`),Gt=E(C`<path d="m9 18 6-6-6-6"/>`),Tt=E(C`<path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12"/>`),at=E(C`<path d="M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6"/>`),Y=a=>{let t=Math.max(0,Math.round(Number(a)||0));return`${Math.floor(t/60)}:${String(t%60).padStart(2,"0")}`},Mt=a=>{let t=new Date(a);if(Number.isNaN(t.getTime()))return"";try{return new Intl.DateTimeFormat(pt()==="ko"?"ko-KR":"en-US",{month:"long",day:"numeric"}).format(t)}catch{return t.toLocaleDateString()}};function it(a,t){let[i,s]=n(a,{n:"|"}).split("|");return p`${i}<b>${t}</b>${s}`}function At(a){let t=a.kinds||{},i=t.film?[n("fact_film")]:[],s=["cut","place","prop","picture","sound"].filter(e=>t[e]).map(e=>it("fact_"+e,t[e]));return[Mt(a.createdAt),...[...i,...s].slice(0,3)].filter(Boolean).map((e,r)=>p`${r?p`<i>·</i>`:v}${e}`)}var Et=a=>Object.keys(A).map(t=>p`<button type="button" data-lc-order=${t} aria-pressed=${t===a}>${n("order_"+t)}</button>`),Ot=(a,t)=>["used","discarded"].map(i=>p`<button type="button" data-lc-state=${i} aria-pressed=${i===t}>${n(i)} <b>${a[i]}</b></button>`);function Bt(a,t,i,s,e){let r=a.filter(d=>(d.name||"").toLowerCase().includes(i.trim().toLowerCase())),l=j.filter(([d])=>s[d]>0);return p`<div class="lc-wall">${r.length?r.map((d,b)=>{let w=d.cover&&M(d.cover,d.id).thumb,x=d.kinds||{},o=x.film?p`<em>${n("poster_film")}</em>`:x.cut?n("fact_cut",{n:x.cut}):x.picture?n("fact_picture",{n:x.picture}):n("things",{n:d.used});return p`<button type="button" class="lc-poster${d===t?" is-current":""}" data-lc-canvas=${d.id} style="--i:${Math.min(b,40)}">
      <span class="lc-poster-pic">${w?p`<img src=${w} alt="" loading="lazy" draggable="false">`:p`<i class="lc-mark">${T(e)}</i>`}</span>
      <strong>${d.name||n("untitled")}</strong><small>${Mt(d.createdAt)}<i>·</i>${o}</small></button>`}):et(n("none"))}</div>${l.length?p`<div class="lc-other"><span>${n("other")}</span>${l.map(([d,b])=>p`<button type="button" data-lc-section=${d}>${n(b)} <b>${s[d]}</b></button>`)}</div>`:v}`}var et=a=>p`<p class="lc-quiet">${a}</p>`,Nt=a=>a.title||a.name||n("unnamed"),qt=a=>a.alsoIn?.length?_("directorCanvas.pickerAlsoIn",{names:a.alsoIn.map(t=>t.name||n("unnamed")).join(", ")}):"";function rt(a,t,i,s,e){if(t||!a)return et(t||n("loading"));function r(l){let{thumb:d,file:b}=i(l),w=l.media==="video",x=l.media==="audio"?p`<span class="lc-note-mark">${T(s)}</span>`:!d&&b&&w?p`<video src="${b}#t=0.5" muted preload="metadata" playsinline tabindex="-1"></video>`:d||b?p`<img src=${d||b} alt="" loading="lazy" draggable="false">`:v;return p`<button type="button" class="lc-brick is-${l.kind||"picture"}${w?" is-video":""}" data-lc-open=${W(l)} title=${qt(l)||v}>${x}${w&&l.seconds?p`<em>${Y(l.seconds)}</em>`:v}${l.title?p`<span>${Nt(l)}</span>`:v}</button>`}return e!==void 0?p`<div class="lc-bricks">${a.map(r)}</div>${a.length<e?p`<p class="lc-more"><button type="button" data-lc-more>${n("more")} · ${a.length} / ${e}</button></p>`:v}`:a.length?P(a).map(({kind:l,rows:d},b)=>p`<section class="lc-kind" style="--i:${b}"><h3>${n("kind_"+l)} <b>${d.length}</b></h3><div class="lc-bricks is-${l}">${d.map(r)}</div></section>`):et(n("none"))}function Ut(a,t,i,s){if(!a[t])return v;let e=a[t],r=i(e),l=e.media==="video"?p`<video src="${r.file}" controls autoplay loop playsinline>
      </video>`:e.media==="audio"?p`<div class="lc-view-sound">${s("music")}<audio src="${r.file}" controls autoplay>
      </audio>
      </div>`:p`<img src="${r.file||r.thumb||""}" alt="">`,d=e.assetId?p`<a href="#assets/${e.media==="video"?"videos":e.media==="audio"?"music":"images"}?asset=${encodeURIComponent(e.assetId)}">${n("openAsset")}</a>`:"",b=e.role?n("role_"+e.role):e.kind?n("kind_"+e.kind):"";return p`<div class="lc-view-top">
      <div>
      <strong>${Nt(e)}</strong>
      <span>${[b,a.length>1?`${t+1} / ${a.length}`:"",qt(e)].filter(Boolean).join(" · ")}</span>
      </div>${d}<button type="button" data-lc-close>${n("close")} ${s("x")}</button>
      </div>
      <div class="lc-view-stage">
      <button type="button" class="lc-view-nav" data-lc-step="-1" aria-label="${n("previous")}" ?hidden=${a.length<2}>${Xt}</button>
      <div class="lc-view-media">${l}</div>
      <button type="button" class="lc-view-nav" data-lc-step="1" aria-label="${n("next")}" ?hidden=${a.length<2}>${Gt}</button>
      </div>`}function _t(a,t,i,s){let e=c=>t.querySelector(`[data-lc="${c}"]`),r=e("video"),l=e("poster"),d=0,b=0,w=0,x,o={...tt(),one:void 0,part:-1,muted:!0,covered:!1},h=()=>{o.covered||r.play().catch(()=>{})},L=()=>{K(),G()},R=new ResizeObserver(L);R.observe(t),$(at,e("sound")),e("film").addEventListener("transitionend",G,{signal:s}),r.addEventListener("playing",()=>r.classList.add("is-on"),{signal:s}),r.addEventListener("ended",()=>{o.mode==="cuts"&&o.parts.length&&X((Number(r.dataset.part)+1)%o.parts.length)},{signal:s}),s.addEventListener("abort",()=>{R.disconnect(),cancelAnimationFrame(d),cancelAnimationFrame(b),clearTimeout(w),l.onload=null,r.pause(),r.removeAttribute("src"),r.load()},{once:!0});function N(c){o.covered=c,c?r.pause():o.one&&o.mode!=="stills"&&!e("film").classList.contains("is-paused")&&h()}function K(){if(!t)return;let c=t.clientWidth,m=t.clientHeight;if(!c||!m)return;let u=Math.max(.72,Math.min(c/1660,m/1e3));a.style.setProperty("--k",u.toFixed(4)),t.classList.toggle("is-narrow",c<1250);let k=e("film");if(!k)return;let[g,y]=String(o.one?.screening?.ratio||x?.ratio||"9:16").split(":").map(Number),f=(g||9)/(y||16),z=(c<1250?330:500)*u,S=m-330*u,I=Math.max(220,c-2*z),O=S,F=O*f;F>I&&(F=I,O=F/f),k.style.width=Math.round(F)+"px",k.style.height=Math.round(O)+"px"}function Dt(c,m,u=""){x=c,o.one=m,Object.assign(o,tt(m));let k=e("film");clearTimeout(w),l.onload=null,o.part=-1,r.pause(),r.removeAttribute("src"),r.load(),r.classList.remove("is-on"),l.classList.remove("is-on"),k.classList.remove("is-paused");let g=c.cover?M(c.cover,c.id,""):null;e("glow").style.backgroundImage=g?.thumb?`url("${g.thumb}")`:"none",g?.thumb?(l.src=g.thumb,l.classList.add("is-on")):l.removeAttribute("src"),$(v,e("made")),$(v,e("wires")),t.classList.toggle("is-waiting",!m),K();let{parts:y}=o;if($(y.map(({item:f,seconds:z},S)=>{let I=i(f).thumb;return p`<button type="button" class="lc-seg" data-lc-seg=${S} style="--w:${Math.max(z,2)}">${I?p`<img src=${I} alt="" loading="lazy" draggable="false">`:v}<b>${J(f.title)}</b><em>${Math.round(z)}${n("sec")}</em></button>`}),e("track")),e("line").hidden=e("cut").hidden=!y.length,!m){e("tag").textContent=u||n("loading");return}e("sound").hidden=o.mode==="stills",r.muted=o.muted,o.film||y.length?(e("tag").textContent=n("tag_"+o.mode),$(it("line_"+o.mode,y.length),e("lineHead")),r.loop=!!o.film,o.film?(r.src=i(o.film).file,h()):X(0)):(e("tag").textContent=n(o.stills.length?"tag_stills":"tag_none"),e("clock").textContent="",ot(0)),y.length&&nt(0,!0)}function X(c){let m=o.parts[c];!m||!r||(r.dataset.part=String(c),r.muted=o.muted,r.src=i(m.item).file,h())}function ot(c){let m=o.stills;if(!m.length||s.aborted||c&&m.length===1&&l.classList.contains("is-on"))return;let u=i(m[c%m.length]);c&&l.classList.remove("is-on"),w=window.setTimeout(()=>{s.aborted||o.stills!==m||(l.onload=()=>{!s.aborted&&o.stills===m&&l.classList.add("is-on")},l.src=u.file||u.thumb,w=window.setTimeout(()=>ot(c+1),3800))},260)}function nt(c,m=!1){let u=o.parts[c];if(!u||c===o.part&&!m)return;o.part=c;let k=u.item.title;e("cutNum").textContent=J(k)||String(c+1),e("cutName").textContent=Lt(k)||n("unnamed"),e("cutOf").textContent=n("cutOf",{at:c+1,n:o.parts.length,s:Math.round(u.seconds)});let g=e("cut");g.classList.remove("is-tick"),g.offsetWidth,g.classList.add("is-tick");for(let f of e("track").children){let z=Number(f.getAttribute("data-lc-seg"));f.classList.toggle("is-now",z===c),f.classList.toggle("is-past",z<c)}$(p`<div class="lc-made-head">${n("madeFrom")}</div>${u.made.length?u.made.map((f,z)=>{let S=i(f),I=S.thumb||S.file;return p`<button type="button" class="lc-ing is-${f.role}" style="--i:${z}"
        data-lc-open=${f.nodeId||v} data-lc-asset=${!f.nodeId&&f.assetId||v} ?disabled=${!f.nodeId&&!f.assetId}>
        <span class="lc-ing-pic">${I?p`<img src=${I} alt="" draggable="false">`:v}</span>
        <span class="lc-ing-text"><small>${n("role_"+f.role)}</small><strong>${St(f.title)||n("unnamed")}</strong></span></button>`}):p`<div class="lc-made-none">${n("madeNone")}</div>`}`,e("made"));let y=i(u.item).thumb;y&&(e("glow").style.backgroundImage=`url("${y}")`),cancelAnimationFrame(b),b=requestAnimationFrame(G)}function G(){let c=e("wires"),m=e("film");if(!c||!m)return;let u=[...t.querySelectorAll(".lc-ing-pic")],k=t.getBoundingClientRect(),g=m.getBoundingClientRect();if(!u.length||t.classList.contains("is-narrow")){$(v,c);return}let y=H(t),f=(g.right-k.left)/y+2,z=(g.top-k.top+g.height/2)/y,S=u.length;$(u.map((I,O)=>{let F=I.getBoundingClientRect(),q=(F.left-k.left)/y-10,V=(F.top-k.top+F.height/2)/y,U=z+(O-(S-1)/2)*Math.min(46,g.height/y/(S+1)),dt=(q-f)*.5,Pt=Math.hypot(q-f,V-U)*1.25;return C`<path style="--len:${Pt.toFixed(0)}" d="M${q.toFixed(1)},${V.toFixed(1)} C${(q-dt).toFixed(1)},${V.toFixed(1)} ${(f+dt).toFixed(1)},${U.toFixed(1)} ${f.toFixed(1)},${U.toFixed(1)}"/><circle cx="${f.toFixed(1)}" cy="${U.toFixed(1)}" r="3.2"/>`}),c)}function lt(){if(!t)return;d=requestAnimationFrame(lt);let c=e("play");if(!r||!c)return;if(!o.parts.length||!o.total||!o.one||o.covered){c.hidden=!0;return}let m=0;if(o.mode==="film"){if(!r.duration){c.hidden=!0;return}m=r.currentTime/r.duration*o.total}else{let g=Number(r.dataset.part)||0;m=(o.starts[g]||0)+Math.min(r.currentTime||0,o.parts[g]?.seconds||0)}let u=o.starts.length-1;for(;u>0&&o.starts[u]>m+.01;)u--;nt(u);let k=e("track").children[u];if(k){let g=k.getBoundingClientRect(),y=e("line").getBoundingClientRect(),f=Math.min(1,Math.max(0,(m-o.starts[u])/o.parts[u].seconds));c.style.left=(g.left-y.left+g.width*f)/H(e("line"))+"px",c.hidden=!1}e("clock").textContent=`${Y(m)} / ${Y(o.mode==="film"&&r.duration?r.duration:o.total)}`}function ct(c){if(!(!o.parts[c]||!r)){if(o.mode==="film"){if(!r.duration)return;r.currentTime=o.starts[c]/o.total*r.duration+.02,h()}else o.mode==="cuts"&&X(c);e("film").classList.remove("is-paused")}}function jt(){!r||o.mode==="stills"||!o.one||(r.paused?(h(),e("film").classList.remove("is-paused")):(r.pause(),e("film").classList.add("is-paused")))}function Wt(){o.muted=!o.muted,r.muted=o.muted,$(o.muted?at:Tt,e("sound")),e("sound").setAttribute("aria-pressed",String(!o.muted))}return t.addEventListener("pointermove",c=>{let m=c.target.closest("[data-lc-seg]"),u=e("tip");if(!m){u.classList.remove("is-on");return}let k=m.getBoundingClientRect(),g=e("line");u.textContent=o.parts[Number(m.dataset.lcSeg)]?.item.title||"",u.style.left=(k.left-g.getBoundingClientRect().left+k.width/2)/H(g)+"px",u.classList.add("is-on")},{signal:s}),K(),d=requestAnimationFrame(lt),{show:Dt,cover:N,seek:ct,sound:Wt,toggle:jt,move:c=>ct(Math.max(0,Math.min(o.part+c,o.parts.length-1))),ingredients:()=>o.parts[o.part]?.made.filter(c=>c.nodeId)??[]}}var Ht=ut`
  ${ft}
  .library-canvas{ --ink:var(--color-library-title); --dim:var(--color-cinema-1); --faint:var(--color-cinema-2); --lime:var(--accent,var(--color-cinema-3)); --ease:cubic-bezier(.2,.8,.2,1); position:absolute; inset:0; overflow:hidden; background:var(--color-cinema-4); color:var(--ink); font-size:var(--font-size-cinema-scaled-1); line-height:1.45; -webkit-font-smoothing:antialiased; user-select:none; }
  button { font:inherit; color:inherit; background:none; border:0; padding:0; margin:0; cursor:pointer; }

  a{ color:inherit; text-decoration:none; }

  .library-canvas b{ font-weight:600; color:var(--ink); }
  .library-canvas i{ font-style:normal; }
  .lc-grow{ flex:1; }
  .lc-glow{ position:absolute; inset:-12%; background-size:cover; background-position:center; filter:blur(calc(90px*var(--k))) saturate(1.25); opacity:.34; }
  .lc-veil{ position:absolute; inset:0; background:radial-gradient(ellipse at 50% 46%,var(--color-cinema-5) 0%,var(--color-cinema-6) 62%,var(--color-cinema-4) 100%); }

  :host{ display:block; position:relative; height:100%; min-height:0; line-height:1.5; }
  .lc-crumb{ position:absolute; left:0; top:calc(44px - 30px * var(--k)); }
  .lc-top{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); right:calc(52px*var(--k)); top:calc(30px*var(--k)); display:flex; align-items:center; gap:calc(26px*var(--k)); z-index:var(--layer-letter-gutter); }
  .lc-word{ display:inline-flex; align-items:center; gap:.4em; font-size:var(--font-size-cinema-scaled-2); color:var(--dim); padding:calc(8px*var(--k)) 0; white-space:nowrap; }
  .lc-word:hover{ color:var(--ink); }
  .lc-word b{ margin-left:.2em; }
  .lc-go{ display:inline-flex; align-items:center; gap:calc(8px*var(--k)); height:calc(40px*var(--k)); padding:0 calc(18px*var(--k)); border-radius:var(--radius-library-scaled-20); background:var(--lime); color:var(--color-cinema-7); font-weight:650; font-size:var(--font-size-cinema-scaled-2); white-space:nowrap; }
  .lc-go:hover{ filter:brightness(1.08); }

  .lc-roll{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); top:calc(98px*var(--k)); width:calc(430px*var(--k)); z-index:var(--layer-4); }
  .lc-near{ display:block; max-width:100%; text-align:left; font-size:var(--font-size-cinema-scaled-1); color:var(--faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; padding:calc(5px*var(--k)) 0; }
  .lc-near:hover{ color:var(--dim); }
  .lc-near:empty{ display:none; }
  .lc-roll h1{ margin:calc(10px*var(--k)) 0 calc(12px*var(--k)); font-size:var(--font-size-cinema-scaled-4); line-height:1.16; font-weight:680; letter-spacing:-.02em; text-wrap:balance; word-break:keep-all; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
  .lc-facts{ margin:0 0 calc(14px*var(--k)); font-size:var(--font-size-cinema-scaled-2); color:var(--dim); }
  .lc-facts i{ margin:0 .55em; color:var(--faint); }

  @keyframes lc-rise{from{ opacity:0; transform:translateY(calc(18px*var(--k))); }}

  .lc-cut{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); bottom:calc(206px*var(--k)); width:calc(420px*var(--k)); z-index:var(--layer-4); }
  .lc-cut-num{ font-size:var(--font-size-library-scaled-112); line-height:.9; font-weight:700; letter-spacing:-.05em; color:transparent; -webkit-text-stroke:1.5px var(--color-cinema-8); font-variant-numeric:tabular-nums; }
  .lc-cut-name{ margin-top:calc(14px*var(--k)); font-size:var(--font-size-cinema-scaled-6); font-weight:620; letter-spacing:-.01em; word-break:keep-all; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .lc-cut-of{ margin-top:calc(6px*var(--k)); font-size:var(--font-size-cinema-scaled-2); color:var(--dim); }

  @keyframes lc-tick{from{ opacity:0; transform:translateX(calc(-14px*var(--k))); }}

  .lc-film{ position:absolute; left:50%; top:47%; transform:translate(-50%,-50%); border-radius:var(--font-size-cinema-scaled-2); overflow:hidden; background:var(--color-search-video); box-shadow:var(--shadow-cinema-scaled-7); cursor:pointer; z-index:var(--layer-curate-count); }
  .lc-film video,.lc-film img{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; }
  .lc-fade{ opacity:0; }
  .lc-fade.is-on{ opacity:1; }
  .lc-tag{ position:absolute; left:calc(14px*var(--k)); top:calc(12px*var(--k)); max-width:calc(100% - 70px*var(--k)); font-size:var(--font-size-cinema-scaled-8); letter-spacing:.05em; color:var(--color-cinema-10); background:var(--color-cinema-11); backdrop-filter:blur(8px); padding:calc(4px*var(--k)) calc(10px*var(--k)); border-radius:var(--radius-cinema-scaled-9); z-index:var(--layer-curate-veil); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lc-sound{ position:absolute; right:calc(12px*var(--k)); top:calc(10px*var(--k)); width:calc(34px*var(--k)); height:calc(34px*var(--k)); border-radius:var(--radius-50pct); background:var(--color-cinema-11); backdrop-filter:blur(8px); display:grid; place-items:center; font-size:var(--font-size-cinema-scaled-10); z-index:var(--layer-curate-veil); opacity:0; }
  .lc-film:hover .lc-sound,.lc-sound[aria-pressed=true],.lc-sound:focus-visible{ opacity:1; }
  .lc-big{ position:absolute; inset:0; display:grid; place-items:center; z-index:var(--layer-envelope-1); opacity:0; background:var(--color-cinema-12); pointer-events:none; }
  .lc-film.is-paused .lc-big{ opacity:1; }
  .lc-big i{ width:calc(74px*var(--k)); height:calc(74px*var(--k)); border-radius:var(--radius-50pct); background:var(--color-wave-14); backdrop-filter:blur(10px); display:grid; place-items:center; font-size:var(--font-size-library-scaled-30); }

  .lc-wires{ position:absolute; inset:0; width:100%; height:100%; z-index:var(--layer-curate-veil); pointer-events:none; }
  .lc-wires path{ fill:none; stroke:var(--color-cinema-2); stroke-width:1.4; stroke-dasharray:var(--len); stroke-dashoffset:var(--len); }
  .lc-wires circle{ fill:var(--lime); opacity:0; }
  @keyframes lc-draw{to{ stroke-dashoffset:0; }}
  @keyframes lc-dot{to{ opacity:.95; }}
  .lc-made{ position:absolute; right:calc(52px*var(--k)); top:47%; transform:translateY(-50%); width:calc(310px*var(--k)); display:flex; flex-direction:column; gap:calc(20px*var(--k)); z-index:var(--layer-4); }
  .lc-made-head{ font-size:var(--font-size-cinema-scaled-12); letter-spacing:.08em; text-transform:uppercase; color:var(--dim); }
  .lc-made-none{ font-size:var(--font-size-cinema-scaled-2); color:var(--faint); }
  .lc-ing{ display:flex; align-items:center; gap:calc(16px*var(--k)); text-align:left; }
  @keyframes lc-slide{from{ opacity:0; transform:translateX(calc(26px*var(--k))); }}
  .lc-ing-pic{ flex:none; width:calc(104px*var(--k)); height:calc(78px*var(--k)); border-radius:var(--radius-cinema-scaled-13); overflow:hidden; background:var(--color-cinema-13); box-shadow:var(--shadow-cinema-scaled-14); }
  .lc-ing.is-person .lc-ing-pic{ width:calc(78px*var(--k)); border-radius:var(--radius-50pct); margin:0 calc(13px*var(--k)); }
  .lc-ing-pic img{ width:100%; height:100%; object-fit:cover; display:block; }
  .lc-ing.is-person .lc-ing-pic img{ object-position:50% 18%; }
  .lc-ing:hover .lc-ing-pic{ transform:scale(1.08); }
  .lc-ing-text{ min-width:0; }
  .lc-ing-text small{ display:block; font-size:var(--font-size-cinema-scaled-8); letter-spacing:.07em; text-transform:uppercase; color:var(--dim); }
  .lc-ing-text strong{ display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin-top:calc(2px*var(--k)); font-size:var(--font-size-cinema-scaled-1); font-weight:560; line-height:1.3; word-break:keep-all; overflow-wrap:anywhere; }

  .lc-line{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); right:calc(52px*var(--k)); bottom:calc(58px*var(--k)); height:calc(104px*var(--k)); z-index:var(--layer-4); }
  .lc-line-head{ position:absolute; left:0; top:0; font-size:var(--font-size-cinema-scaled-12); color:var(--dim); }
  .lc-clock{ position:absolute; right:0; top:0; font-size:var(--font-size-cinema-scaled-12); color:var(--dim); font-variant-numeric:tabular-nums; }
  .lc-track{ position:absolute; left:0; right:0; top:calc(28px*var(--k)); height:calc(62px*var(--k)); display:flex; gap:calc(4px*var(--k)); }
  .lc-seg{ position:relative; flex:var(--w) 1 0; min-width:calc(22px*var(--k)); max-width:calc(var(--w)*40px*var(--k)); border-radius:var(--radius-library-scaled-7); overflow:hidden; background:var(--color-cinema-15); opacity:.42; }
  .lc-seg img{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; filter:saturate(.7); }
  .lc-seg b{ position:absolute; left:calc(8px*var(--k)); top:calc(5px*var(--k)); font-size:var(--font-size-cinema-scaled-8); font-weight:650; color:var(--color-table-white); text-shadow:0 1px 6px var(--color-search-video); }
  .lc-seg em{ position:absolute; right:calc(7px*var(--k)); bottom:calc(4px*var(--k)); font-size:var(--radius-cinema-scaled-9); font-style:normal; color:var(--color-cinema-16); text-shadow:0 1px 6px var(--color-search-video); }
  .lc-seg:hover{ opacity:.92; transform:translateY(calc(-4px*var(--k))); }
  .lc-seg.is-past{ opacity:.82; }
  .lc-seg.is-past img{ filter:none; }
  .lc-seg.is-now{ opacity:1; transform:translateY(calc(-6px*var(--k))); box-shadow:var(--shadow-cinema-scaled-16); }
  .lc-seg.is-now img{ filter:none; }
  .lc-play{ position:absolute; top:calc(18px*var(--k)); width:2px; height:calc(80px*var(--k)); background:var(--lime); border-radius:var(--radius-1); box-shadow:var(--shadow-cinema-17); pointer-events:none; z-index:var(--layer-curate-veil); }
  .lc-tip{ position:absolute; bottom:calc(100% - 12px*var(--k)); transform:translateX(-50%); font-size:var(--font-size-cinema-scaled-12); background:var(--color-cinema-18); padding:calc(6px*var(--k)) calc(12px*var(--k)); border-radius:var(--radius-cinema-scaled-17); white-space:nowrap; pointer-events:none; opacity:0; z-index:var(--layer-studio-words); }
  .lc-tip.is-on{ opacity:1; }
  .lc-foot{ position:absolute; left:var(--library-edge,calc(52px*var(--k))); right:calc(52px*var(--k)); bottom:calc(20px*var(--k)); display:flex; gap:calc(24px*var(--k)); font-size:var(--font-size-cinema-scaled-12); color:var(--faint); z-index:var(--layer-4); white-space:nowrap; }
  .lc-foot button{ color:var(--dim); }
  .lc-foot button:hover{ color:var(--ink); }
  .lc-foot button:empty{ display:none; }
  .library-canvas.is-waiting .lc-made,.library-canvas.is-empty :is(.lc-roll,.lc-top .lc-word,.lc-go,.lc-foot){ visibility:hidden; }

  .library-canvas.is-under>:is(.lc-top,.lc-roll,.lc-cut,.lc-film,.lc-made,.lc-wires,.lc-line,.lc-foot){ filter:blur(calc(14px*var(--k))); opacity:.35; }
  .lc-layer{ position:absolute; inset:0; z-index:var(--layer-letter-more); overflow:hidden auto; padding:calc(30px*var(--k)) calc(52px*var(--k)) calc(80px*var(--k)) var(--library-edge,calc(52px*var(--k))); background:var(--color-cinema-19); opacity:0; pointer-events:none; user-select:text; }
  .lc-layer.is-open{ opacity:1; pointer-events:auto; }
  .lc-layer-top{ display:flex; align-items:center; gap:calc(28px*var(--k)); min-height:calc(40px*var(--k)); }
  .lc-layer-top h2{ margin:0; font-size:var(--font-size-library-scaled-30); font-weight:680; letter-spacing:-.02em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
  .lc-layer-say{ margin:calc(8px*var(--k)) 0 calc(30px*var(--k)); color:var(--dim); }
  .lc-find{ display:flex; align-items:center; gap:calc(10px*var(--k)); height:calc(40px*var(--k)); width:calc(280px*var(--k)); padding:0 calc(14px*var(--k)); border-radius:var(--radius-library-scaled-20); background:var(--color-table-source-line); color:var(--dim); }
  .lc-find input{ flex:1; min-width:0; width:auto; height:100%; min-height:0; background:none; border:0; border-radius:0; outline:0; color:var(--ink); font:inherit; padding:0; margin:0; box-shadow:none; appearance:none; }

  .lc-find:focus-within{ background:var(--color-wave-15); }
  .lc-words{ display:flex; gap:calc(22px*var(--k)); font-size:var(--font-size-cinema-scaled-2); white-space:nowrap; }
  .lc-words button{ color:var(--faint); }
  .lc-words button:hover{ color:var(--dim); }
  .lc-words button[aria-pressed=true]{ color:var(--ink); }
  .lc-words button b{ color:inherit; margin-left:.25em; }
  .lc-wall{ display:grid; grid-template-columns:repeat(auto-fill,minmax(calc(190px*var(--k)),1fr)); gap:calc(30px*var(--k)) calc(22px*var(--k)); }
  .lc-poster{ display:block; text-align:left; min-width:0; opacity:0; transform:translateY(calc(16px*var(--k))); }

  @keyframes lc-pop{to{ opacity:1; transform:none; }}
  .lc-poster-pic{ display:grid; place-items:center; aspect-ratio:3/4; border-radius:var(--radius-cinema-scaled-13); overflow:hidden; background:var(--color-cinema-20); color:var(--faint); font-size:var(--font-size-cinema-scaled-18); }
  .lc-mark :is(img,svg){ width:calc(38px*var(--k)); height:calc(38px*var(--k)); object-fit:contain; opacity:.3; }
  :is(.lc-word,.lc-find,.lc-view-top) :is(img,svg){ flex:none; width:1.05em; height:1.05em; object-fit:contain; opacity:.7; }
  :is(.lc-note-mark,.lc-view-sound)>:is(img,svg){ width:1em; height:1em; object-fit:contain; opacity:.4; }
  .lc-poster-pic img{ width:100%; height:100%; object-fit:cover; display:block; }
  .lc-poster:hover .lc-poster-pic{ transform:scale(1.04); }
  .lc-poster.is-current .lc-poster-pic{ box-shadow:var(--shadow-cinema-21); }
  .lc-poster strong{ display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin-top:calc(11px*var(--k)); font-size:var(--font-size-cinema-scaled-1); font-weight:580; line-height:1.3; word-break:keep-all; overflow-wrap:anywhere; }
  .lc-poster small{ display:block; margin-top:calc(2px*var(--k)); font-size:var(--font-size-cinema-scaled-12); color:var(--dim); }
  .lc-poster small i{ margin:0 .4em; color:var(--faint); }
  .lc-poster small em{ font-style:normal; color:var(--lime); }
  .lc-other{ display:flex; flex-wrap:wrap; align-items:center; gap:calc(10px*var(--k)) calc(32px*var(--k)); margin-top:calc(54px*var(--k)); color:var(--faint); font-size:var(--font-size-cinema-scaled-1); }
  .lc-other button{ color:var(--dim); }
  .lc-other button:hover{ color:var(--ink); }
  .lc-quiet{ margin:calc(40px*var(--k)) 0; color:var(--dim); }
  .lc-kind{ margin-top:calc(36px*var(--k)); }
  .lc-kind h3{ margin:0 0 calc(14px*var(--k)); font-size:var(--font-size-cinema-scaled-12); font-weight:500; letter-spacing:.08em; text-transform:uppercase; color:var(--dim); }
  .lc-kind h3 b{ margin-left:.5em; }
  .lc-bricks{ display:grid; grid-template-columns:repeat(auto-fill,minmax(calc(150px*var(--k)),1fr)); gap:calc(10px*var(--k)); }
  .lc-bricks.is-film,.lc-bricks.is-cut{ grid-template-columns:repeat(auto-fill,minmax(calc(132px*var(--k)),1fr)); }
  .lc-layer .lc-bricks{ margin-top:calc(26px*var(--k)); }
  .lc-kind .lc-bricks{ margin-top:0; }
  .lc-brick{ position:relative; aspect-ratio:1; border-radius:var(--radius-cinema-scaled-19); overflow:hidden; background:var(--color-cinema-20); display:block; min-width:0; }
  .lc-brick.is-video{ aspect-ratio:3/4; }
  .lc-brick img,.lc-brick video{ width:100%; height:100%; object-fit:cover; display:block; }
  .lc-brick:hover :is(img,video){ transform:scale(1.06); }
  .lc-brick span{ position:absolute; left:0; right:0; bottom:0; padding:calc(22px*var(--k)) calc(9px*var(--k)) calc(7px*var(--k)); font-size:var(--font-size-cinema-scaled-8); line-height:1.25; text-align:left; color:var(--color-table-white); background:linear-gradient(transparent,var(--color-cinema-22)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; opacity:0; }
  .lc-brick:hover span,.lc-brick.is-video span{ opacity:1; }
  .lc-brick em{ position:absolute; right:calc(7px*var(--k)); top:calc(6px*var(--k)); font-size:var(--radius-cinema-scaled-9); font-style:normal; color:var(--color-table-white); background:var(--color-cinema-14); padding:calc(1px*var(--k)) calc(6px*var(--k)); border-radius:var(--radius-cinema-scaled-19); }
  .lc-note-mark{ position:absolute; inset:0; display:grid; place-items:center; color:var(--faint); font-size:var(--font-size-library-scaled-30); }
  .lc-more{ margin:calc(28px*var(--k)) 0 0; text-align:center; }
  .lc-more button{ color:var(--dim); }
  .lc-more button:hover{ color:var(--ink); }

  .lc-view{ position:absolute; inset:0; z-index:var(--layer-studio-notice); display:flex; flex-direction:column; background:var(--color-cinema-23); backdrop-filter:blur(calc(22px*var(--k))); opacity:0; pointer-events:none; }
  .lc-view.is-open{ opacity:1; pointer-events:auto; }
  .lc-view-top{ display:flex; align-items:center; gap:calc(28px*var(--k)); padding:calc(30px*var(--k)) calc(52px*var(--k)) 0; font-size:var(--font-size-cinema-scaled-2); color:var(--dim); }
  .lc-view-top>div{ flex:1; min-width:0; }
  .lc-view-top strong{ display:block; font-size:var(--radius-library-scaled-20); font-weight:620; color:var(--ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .lc-view-top :is(a,button){ display:inline-flex; align-items:center; gap:.4em; color:var(--dim); white-space:nowrap; }
  .lc-view-top :is(a,button):hover{ color:var(--ink); }
  .lc-view-stage{ flex:1; min-height:0; display:flex; align-items:center; gap:calc(18px*var(--k)); padding:calc(24px*var(--k)) calc(30px*var(--k)) calc(40px*var(--k)); }
  .lc-view-media{ flex:1; min-width:0; min-height:0; align-self:stretch; position:relative; }
  .lc-view-media>:is(img,video){ position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
  .lc-view-media>.lc-view-sound{ position:absolute; inset:0; align-content:center; }
  .lc-view-nav{ flex:none; width:calc(48px*var(--k)); height:calc(48px*var(--k)); border-radius:var(--radius-50pct); display:grid; place-items:center; font-size:var(--font-size-library-scaled-24); color:var(--dim); }
  .lc-view-nav:hover{ color:var(--ink); background:var(--color-reel-5); }
  .lc-view-sound{ display:grid; place-items:center; gap:calc(24px*var(--k)); color:var(--faint); font-size:var(--font-size-cinema-scaled-21); }

  .library-canvas.is-narrow .lc-roll{ width:calc(290px*var(--k)); }
  .library-canvas.is-narrow .lc-roll h1{ font-size:var(--font-size-cinema-scaled-22); }
  .library-canvas.is-narrow .lc-cut{ width:calc(290px*var(--k)); }
  .library-canvas.is-narrow .lc-cut-num{ font-size:var(--font-size-cinema-scaled-23); }
  .library-canvas.is-narrow .lc-made{ width:calc(270px*var(--k)); }
  .library-canvas.is-narrow .lc-ing-pic{ width:calc(80px*var(--k)); height:calc(60px*var(--k)); }
  .library-canvas.is-narrow .lc-ing.is-person .lc-ing-pic{ width:calc(60px*var(--k)); margin:0 calc(10px*var(--k)); }
  .library-canvas.is-narrow .lc-foot span:not(.lc-grow){ display:none; }
  @media (prefers-reduced-motion:reduce){.lc-wires path{ stroke-dashoffset:0; }.lc-wires circle{ opacity:.95; }.lc-poster{ opacity:1; transform:none; }}
  @media (prefers-reduced-motion:no-preference){
    .lc-glow { transition:background-image 1.2s ease; }
    .lc-word { transition:color .15s; }
    .lc-go { transition:filter .15s; }
    .lc-near { transition:color .15s; }
    .lc-roll.is-swap h1,.lc-roll.is-swap .lc-facts { animation:lc-rise .55s var(--ease); }
    .lc-cut.is-tick .lc-cut-num,.lc-cut.is-tick .lc-cut-name { animation:lc-tick .45s var(--ease); }
    .lc-film { transition:width .6s var(--ease),height .6s var(--ease); }
    .lc-fade { transition:opacity .5s ease; }
    .lc-sound { transition:opacity .2s; }
    .lc-big { transition:opacity .2s; }
    .lc-wires path { animation:lc-draw .7s .1s ease forwards; }
    .lc-wires circle { animation:lc-dot .3s .6s ease forwards; }
    .lc-ing { animation:lc-slide .5s var(--ease) backwards; animation-delay:calc(var(--i)*70ms); }
    .lc-ing-pic { transition:transform .25s var(--ease); }
    .lc-seg { transition:opacity .25s,transform .25s var(--ease); }
    .lc-tip { transition:opacity .15s; }
    .lc-foot button { transition:color .15s; }
    .library-canvas.is-under>:is(.lc-top,.lc-roll,.lc-cut,.lc-film,.lc-made,.lc-wires,.lc-line,.lc-foot) { transition:filter .3s,opacity .3s; }
    .lc-layer { transition:opacity .3s; }
    .lc-words button { transition:color .15s; }
    .lc-layer.is-open .lc-poster { animation:lc-pop .5s var(--ease) forwards; animation-delay:calc(var(--i)*16ms); }
    .lc-poster-pic { transition:transform .25s var(--ease); }
    .lc-other button { transition:color .15s; }
    .lc-kind { animation:lc-rise .5s var(--ease) backwards; animation-delay:calc(var(--i)*60ms); }
    .lc-brick img,.lc-brick video { transition:transform .3s var(--ease); }
    .lc-brick span { transition:opacity .2s; }
    .lc-view { transition:opacity .25s; }
    .lc-view-top :is(a,button) { transition:color .15s; }
    .lc-view-nav { transition:color .15s,background .15s; }
  }
`;var st=a=>a instanceof Error&&a.message||n("failed"),B=class extends vt{static styles=[ht,Ht,wt];context;events=new AbortController;stage;cache=new Map;sort=Q();list=[];at=0;sections={};work;turn=0;layer="";seen=new Set;q="";take="used";origin="";total=0;items;error="";request=0;view=[];pos=-1;get current(){return this.list[this.at]}from=t=>M(t,this.current?.id||"",this.work?.environmentId);get scene(){return this.renderRoot.querySelector(".library-canvas")}node(t){return this.scene.querySelector(`[data-lc="${t}"]`)}firstUpdated(){let{signal:t}=this.events,i=this.scene;this.stage=_t(this,i,this.from,t),i.addEventListener("click",e=>this.hit(e.target),{signal:t}),i.addEventListener("error",e=>{let r=e.target;if(!(r instanceof HTMLImageElement)||r.dataset.lc||r.closest(".lc-mark"))return;let l=r.closest(".lc-poster-pic");if(r.hidden=!0,l){let d=document.createElement("i");d.className="lc-mark",$(T(this.context.iconPath("director-board")),d),l.append(d)}},{signal:t,capture:!0}),this.node("search").addEventListener("input",e=>{this.q=e.target.value.slice(0,120),this.requestUpdate()},{signal:t});let s=0;i.addEventListener("wheel",e=>{if(this.layer||this.pos>=0||Math.abs(e.deltaY)<8)return;e.preventDefault();let r=performance.now();r-s<520||(s=r,this.show(this.at+Math.sign(e.deltaY)))},{signal:t,passive:!1}),document.addEventListener("keydown",e=>this.key(e),{signal:t}),this.start()}disconnectedCallback(){this.turn++,this.request++,this.events.abort(),this.scene?.querySelectorAll("audio,video").forEach(t=>t.pause()),super.disconnectedCallback()}async start(){let{signal:t}=this.events;try{let i=await xt(t);if(t.aborted)return;if(this.list=i.list.sort(A[this.sort]),this.sections=i.sections,this.list.length){let s=new URLSearchParams(location.hash.split("?")[1]).get("canvas");return this.show(Math.max(0,this.list.findIndex(e=>e.id===s)),!1)}this.node("tag").textContent=n("noCanvases")}catch(i){if(t.aborted)return;this.node("tag").textContent=st(i)}this.scene.classList.add("is-empty"),this.requestUpdate()}async show(t,i=!0){let s=this.list.length;if(!s)return;this.at=(t+s)%s;let e=this.current,r=++this.turn;if(this.work=this.cache.get(e.id),this.requestUpdate(),i){let l=this.node("roll");l.classList.remove("is-swap"),l.offsetWidth,l.classList.add("is-swap")}this.stage.show(e,this.work);try{history.replaceState(history.state,"","#assets/film?canvas="+encodeURIComponent(e.id))}catch{}if(!this.work)try{let l=await Z(e.id,"used",this.events.signal);if(this.events.signal.aborted||((r===this.turn||!this.cache.has(e.id))&&this.cache.set(e.id,l),r!==this.turn))return;this.work=l,this.stage.show(e,l)}catch(l){r===this.turn&&this.stage.show(e,void 0,st(l))}}open(t,i="used"){this.request++,this.layer=t,this.seen.add(t),this.scene.classList.toggle("is-under",!!t),this.stage.cover(!!t),t||this.shadowRoot?.activeElement?.blur(),t==="far"&&this.node("search").focus({preventScroll:!0}),this.take=i,this.requestUpdate(),(t==="all"||t==="section")&&this.read()}async read(t=!1){let i=++this.request,{signal:s}=this.events,e=t&&this.items||[];this.error="",t||(this.items=void 0,this.total=0),this.requestUpdate();try{if(this.layer==="all"){if(!this.current)return;let r=this.take==="used"&&this.work||await Z(this.current.id,this.take,s);i===this.request&&(this.items=r.items||[])}else{let r=await $t(this.origin,e.length,s);if(i!==this.request)return;this.items=e.concat(r.items),this.total=r.total}}catch(r){i===this.request&&(this.error=st(r))}i===this.request&&this.requestUpdate()}display(t=[],i=-1){this.view=t,this.pos=i,this.stage.cover(i>=0||!!this.layer),this.requestUpdate()}step(t){let i=this.view.length;i>1&&this.display(this.view,(this.pos+t+i)%i)}hit(t){let i=t.closest("button"),s=i?.dataset||{},e=this.stage;if(s.lcStep)return this.step(Number(s.lcStep));if("lcClose"in s||t.matches(".lc-view-stage,.lc-view"))return this.display();if(!t.closest(".lc-view")){if("lcBack"in s)return this.open("");if(s.lcTurn)return void this.show(this.at+Number(s.lcTurn));if(s.lcSeg)return e.seek(Number(s.lcSeg));if(s.lc==="sound")return e.sound();if(s.lcLayer)return this.open(s.lcLayer,"lcTakes"in s?"discarded":"used");if(s.lcCanvas)return this.open(""),void this.show(this.list.findIndex(r=>r.id===s.lcCanvas));if(s.lcOrder){let r=this.current;return this.sort=Q(s.lcOrder),this.list.sort(A[this.sort]),this.at=Math.max(0,this.list.indexOf(r)),this.requestUpdate()}if(s.lcSection)return this.origin=s.lcSection,this.open("section");if(s.lcState&&s.lcState!==this.take)return this.take=s.lcState,void this.read();if("lcMore"in s)return void this.read(!0);if(s.lcAsset)return this.display([{assetId:s.lcAsset,media:"image",role:"person",title:i?.querySelector("strong")?.textContent||""}],0);if(s.lcOpen){let r=this.layer==="section"?this.items||[]:this.layer?P(this.items||[]).flatMap(l=>l.rows):e.ingredients();return this.display(r,r.findIndex(l=>W(l)===s.lcOpen))}t.closest('[data-lc="film"]')&&e.toggle()}}key(t){let i=t.key;if(!(t.composedPath()[0]?.matches?.("input,textarea,select")&&i!=="Escape")){if(this.pos>=0){i==="Escape"&&this.display(),(i==="ArrowRight"||i==="ArrowLeft")&&this.step(i==="ArrowRight"?1:-1);return}if(this.layer){i==="Escape"&&this.open(this.layer==="section"?"far":"");return}i==="ArrowDown"||i==="ArrowUp"?(t.preventDefault(),this.show(this.at+(i==="ArrowDown"?1:-1))):i==="ArrowRight"||i==="ArrowLeft"?this.stage.move(i==="ArrowRight"?1:-1):i===" "?(t.preventDefault(),this.stage.toggle()):i.toLowerCase()==="m"&&this.stage.sound()}}render(){let t=this.current,i=this.list.length,s=this.pos>=0,e=d=>i>1?(d<0?"↑ ":"↓ ")+(this.list[(this.at+d+i)%i].name||n("untitled")):"",r=d=>T(this.context.iconPath(d)),l=this.context.iconPath("music");return p`<section class="library-canvas is-waiting">
      <div class="lc-glow" data-lc="glow">
      </div>
      <div class="lc-veil">
      </div>
      <header class="lc-top">${yt(n("crumb"),n("far"),()=>this.open("far"),i?String(i):"","lc-crumb")}<span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc="far" data-lc-layer="far">${t?p`${n("far")} <b>${i}</b>`:v}</button>
      <button type="button" class="lc-word" data-lc="all" data-lc-layer="all">${t?p`${n("everything")} <b>${t.used}</b>`:v}</button>
      <a class="lc-go" data-lc="open" href=${t?"#director/film?board="+encodeURIComponent(t.id):"#director/film"}>${Ft}${n("open")}</a>
      </header>
      <div class="lc-roll" data-lc="roll">
      <button type="button" class="lc-near" data-lc="prev" data-lc-turn="-1">${e(-1)}</button>
      <h1 data-lc="title">${t?t.name||n("untitled"):""}</h1>
      <p class="lc-facts" data-lc="facts">${t?At(t):v}</p>
      <button type="button" class="lc-near" data-lc="next" data-lc-turn="1">${e(1)}</button>
      </div>
      <div class="lc-cut" data-lc="cut" hidden>
      <div class="lc-cut-num" data-lc="cutNum">
      </div>
      <div class="lc-cut-name" data-lc="cutName">
      </div>
      <div class="lc-cut-of" data-lc="cutOf">
      </div>
      </div>
      <svg class="lc-wires" data-lc="wires" aria-hidden="true">
      </svg>
      <div class="lc-film" data-lc="film">
      <span class="lc-tag" data-lc="tag">${n("loading")}</span>
      <button type="button" class="lc-sound" data-lc="sound" aria-label="${n("sound")}" aria-pressed="false">
      </button>
      <img class="lc-fade" data-lc="poster" alt="" draggable="false">
      <video class="lc-fade" data-lc="video" muted playsinline>
      </video>
      <span class="lc-big" aria-hidden="true">
      <i>${Rt}</i>
      </span>
      </div>
      <div class="lc-made" data-lc="made">
      </div>
      <div class="lc-line" data-lc="line" hidden>
      <div class="lc-line-head" data-lc="lineHead">
      </div>
      <div class="lc-clock" data-lc="clock">
      </div>
      <div class="lc-track" data-lc="track">
      </div>
      <div class="lc-play" data-lc="play" hidden>
      </div>
      <div class="lc-tip" data-lc="tip">
      </div>
      </div>
      <footer class="lc-foot">
      <span>${n("hint_canvas")}</span>
      <span>${n("hint_cut")}</span>
      <span>${n("hint_pause")}</span>
      <span class="lc-grow">
      </span>
      <button type="button" data-lc="takes" data-lc-layer="all" data-lc-takes>${t?.discarded?n("takes",{n:t.discarded}):v}</button>
      </footer>
      <div class="lc-layer${this.layer==="far"?" is-open":""}" data-lc="farLayer" aria-hidden=${this.layer==="far"?v:"true"}>
      <div class="lc-layer-top">
      <h2>${n("title")}</h2>
      <label class="lc-find">${r("search")}<input type="search" data-lc="search" placeholder="${n("search")}" aria-label="${n("search")}">
      </label>
      <div class="lc-words" data-lc="orders">${Et(this.sort)}</div>
      <span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc-back>${n("back")} ${r("x")}</button>
      </div>
      <p class="lc-layer-say">${n("farSay")}</p>
      <div data-lc="farBody">${this.seen.has("far")?Bt(this.list,t,this.q,this.sections,this.context.iconPath("director-board")):v}</div>
      </div>
      <div class="lc-layer${this.layer==="all"?" is-open":""}" data-lc="allLayer" aria-hidden=${this.layer==="all"?v:"true"}>
      <div class="lc-layer-top">
      <h2 data-lc="allTitle">${t?.name||n("untitled")}</h2>
      <div class="lc-words" data-lc="states">${t?Ot(t,this.take):v}</div>
      <span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc-back>${n("back")} ${r("x")}</button>
      </div>
      <div data-lc="allBody">${this.layer==="all"?rt(this.items,this.error,this.from,l):v}</div>
      </div>
      <div class="lc-layer${this.layer==="section"?" is-open":""}" data-lc="sectionLayer" aria-hidden=${this.layer==="section"?v:"true"}>
      <div class="lc-layer-top">
      <h2 data-lc="sectionTitle">${n(j.find(([d])=>d===this.origin)?.[1]||"other")}</h2>
      <span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc-layer="far">${n("toCanvases")}</button>
      <button type="button" class="lc-word" data-lc-back>${n("back")} ${r("x")}</button>
      </div>
      <div data-lc="sectionBody">${this.layer==="section"?rt(this.items,this.error,this.from,l,this.total):v}</div>
      </div>
      <div class="lc-view${s?" is-open":""}" data-lc="view" aria-hidden=${s?v:"true"}>${Ut(this.view,this.pos,this.from,r)}</div>
      </section>`}};customElements.define("awiw-library-film",B);var{mount:Ce,unmount:Fe}=kt(B);export{Ce as mount,Fe as unmount};
