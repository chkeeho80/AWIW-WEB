import{m as Y,n as q,o as G,p as W,r as E,s as Q,t as T,u as F,v as O,w as A,x as R,y as _,z as J}from"./chunk-VGVX4HAB.js";import{a as K}from"./chunk-PBMMDD2N.js";import{c as g,e as X,f as H}from"./chunk-YDMSWY5K.js";import{a as D}from"./chunk-7OQ4WVBQ.js";import{a as P,b as i,e as x}from"./chunk-GWIM5YYE.js";var nt=P`
  .dock {--box-light:var(--create-word)}
  .row {display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:0 24px;min-height:62px;margin:0;border:none;padding:8px 28px 0;font-size:var(--font-size-create-add);font-weight:600;letter-spacing:-.015em;color:var(--create-muted)}
  .row :is(button,.drag) {position:relative;height:38px;white-space:nowrap;transition:color .2s,font-size .35s var(--ease-motion)}
  .row :is(button,.drag):hover {color:var(--create-paper)}
  .row [aria-pressed=true] {color:var(--create-word)}
  .row u {margin-left:6px;text-decoration:none;font-weight:500;color:var(--create-dim);font-variant-numeric:tabular-nums}
  .row [aria-pressed=true] u {color:inherit}
  .row .gap {width:1px;height:18px;background:var(--create-line)}
  .row .fine {color:var(--create-dim);font-weight:500}
  .tone[aria-pressed=true] {font-size:var(--font-size-create-choice)}
  /* How far a value is from the middle, as a line under its word. */
  .tone::after {content:'';position:absolute;bottom:0;height:2px;border-radius:var(--radius-pill);background:var(--create-word);left:min(50%,calc(50% + var(--v)*.5%));width:calc(max(var(--v),-1*var(--v))*.5%)}
  .drag {display:inline-flex;align-items:center;cursor:ew-resize;touch-action:none;user-select:none}
  .drag b {margin-left:8px;font-weight:600;color:var(--create-word);font-variant-numeric:tabular-nums}
  .size {display:flex;align-items:center;gap:7px}
  .size input {height:32px;padding:0 8px;border:none;background:color-mix(in srgb,var(--create-paper) 8%,transparent)}
  .size input[type=color] {width:40px;padding:4px}
  .mark {display:grid;place-items:center;padding:4px 6px}
  .mark img {height:26px;max-width:110px;object-fit:contain;opacity:.6;transition:opacity .2s}
  .mark[data-kind=shape] img {filter:brightness(0) invert(1)}
  .mark:is(:hover,[aria-pressed=true]) img {opacity:1}
  .mark[aria-pressed=true]::after {content:'';position:absolute;inset:auto 8px 0;height:2px;border-radius:var(--radius-pill);background:var(--create-word)}
  .dock .ask {padding:4px 16px 14px 28px;color:inherit}
  .kinds {flex:1;display:flex;align-items:center;gap:26px;height:48px;font-size:var(--font-size-create-choice);font-weight:600;letter-spacing:-.02em;color:var(--create-dim)}
  .kinds button {position:relative;white-space:nowrap;transition:color .25s,font-size .4s var(--ease-motion)}
  .kinds button:hover {color:var(--create-paper)}
  .kinds [aria-current] {color:var(--create-paper);font-size:var(--font-size-create-ask);font-weight:700}
  .how .hold {touch-action:none}
  .how [aria-pressed=true],.how .kept {color:var(--create-word)}
  .message {position:absolute;top:18px;left:50%;translate:-50% 0;z-index:var(--layer-edit-notice);background:var(--create-panel);border-radius:var(--radius-pill);padding:9px 18px;font-size:var(--font-size-create-body);box-shadow:var(--shadow-create-float)}
  .message[data-error] {color:var(--create-warning)}
  .message button {margin-inline-start:10px;color:var(--create-muted)}
  .message button:hover {color:var(--create-paper)}
  dialog {background:var(--create-panel);color:var(--create-paper);width:min(460px,85vw);max-height:80vh;border:none;border-radius:var(--radius-create-box);padding:0;box-shadow:var(--shadow-create-sheet);scrollbar-width:thin}
  dialog::backdrop {background:color-mix(in srgb,var(--color-on-accent) 65%,transparent)}
  .panel {padding:22px 26px;color:var(--create-muted);font-size:var(--font-size-create-body)}
  .panel h3 {margin:0 0 6px;font-size:var(--font-size-18);color:var(--create-paper)}
  .panel label {display:grid;gap:6px;margin-block:10px}
  .panel h3~h3 {margin-top:26px}
  .panel label:has([type=checkbox]) {display:flex;align-items:center}
  .panel .line button {transition:color .2s}
  .panel .line button:hover {color:var(--create-paper)}
  .panel .do {height:40px;padding:0 20px;border-radius:var(--radius-pill);background:var(--create-word);color:var(--color-on-accent);font-weight:650}
  .panel .line label {display:flex;align-items:center;gap:8px;margin:0}
  .panel form[method] {position:absolute;top:22px;right:26px}
  .panel img {max-width:100%;max-height:144px;object-fit:contain}
  .panel .line {display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:12px 0}
  .panel .line button {padding-block:5px}
  .panel .line [aria-pressed=true] {color:var(--create-word)}
  @container style(--motion:full){
    .row>* {animation:rise .45s var(--ease-motion) backwards;animation-delay:calc(sibling-index() * 24ms)}
  }
  @container (max-width:1180px){
    .row {gap:0 16px;font-size:var(--font-size-14)}
  }
`;X("imageSignature",{en:{mine:"My signatures",empty:"No signature yet. Make one below — write it, bring a logo, or have AI draw it.",make:"+ New signature",light:"light colour",dark:"dark colour",size:"Size",angle:"Tilt",tabAi:"Draw with AI",tabLogo:"Logo file",words:"Words in the signature",lookPen:"Fountain pen",lookPenBold:"Bold pen",lookScript:"Copperplate",lookCallig:"Fine brush",lookBrush:"Bold brush",lookLogo:"Circle logo",lookChoice:"Look",font:"Font",logoMain:"Logo file",logoBright:"File for bright places"},ko:{mine:"내 서명",empty:"아직 서명이 없어요. 아래에서 만들어 보세요. 글자로 쓰거나, 로고를 넣거나, AI에게 그리게 할 수 있어요.",make:"+ 새 서명 만들기",light:"밝은 색",dark:"어두운 색",size:"크기",angle:"기울기",tabAi:"AI로 만들기",tabLogo:"로고 파일",words:"서명에 들어갈 글자",lookPen:"만년필 사인",lookPenBold:"굵은 펜 사인",lookScript:"펜촉 캘리그라피",lookCallig:"세필 캘리그라피",lookBrush:"굵은 붓글씨",lookLogo:"원 로고",lookChoice:"느낌",font:"글꼴",logoMain:"로고 파일",logoBright:"밝은 곳용 파일"}});var v=e=>H("imageSignature."+e);function et({state:e,items:p,update:s,add:c,logo:r,batch:u,remove:n,maker:a,paint:d,draw:o,colour:l}){let k=(t,m)=>i`<div class="line">
    <button type="button" @click=${()=>r(t,!1)}>${m}</button>
    <button type="button" @click=${()=>r(t,!0)}>${g("자산","Assets")}</button>
    ${a[t]?i`<img src=${a[t].imageDataUrl} alt=${a[t].name}>`:x}</div>`,h={...E(),...e},f=t=>s({...h,...t}),b=p.find(t=>t.id===h.id),{way:w="text",font:z=R[0]}=a,y=t=>{Object.assign(a,t),d()},S=(t,m,$,M)=>i`<div class="line" role="group" aria-label=${t}>${m.map(([N,Z,tt])=>i`<button type="button" aria-pressed=${$===N}
    style=${D({fontFamily:tt})} @click=${()=>M(N)}>${Z}</button>`)}</div>`,L=(t,m)=>i`<form class="lettering" @submit=${$=>{$.preventDefault();let M=String(new FormData($.target).get("name")).trim();M&&t(M),w==="text"&&$.target.reset()}}><input name="name" class="write" required maxlength="40" autocomplete="off" spellcheck="false" placeholder=${g("서명할 글자를 쓰세요","Write your signature")} aria-label=${v("words")}
    style=${D({fontFamily:w==="text"?z:null})}>${m}</form>`,C=i`${S(v("make"),[["text",g("글자로","Letters")],["logo",v("tabLogo")],["ai",v("tabAi")]],w,t=>y({way:t}))}
    ${w==="text"?L(t=>c({name:t,kind:"shape",origin:"text",dataUrl:Y(t,z).url}),i`
      ${S(v("font"),R.map((t,m)=>[t,["Aa","Georgia","Script"][m],t]),z,t=>y({font:t}))}
      <button class="do">${g("서명으로 저장","Save as a signature")}</button>`):w==="logo"?i`${k("logo",v("logoMain"))}
      ${a.logo?i`<label><input type="checkbox" .checked=${!a.mono} @change=${t=>y({mono:!t.target.checked})}>${g("원래 색 유지","Keep colours")}</label>
        ${a.mono?x:k("bright",v("logoBright"))}
        <button type="button" class="do" @click=${()=>c({name:a.logo.name,kind:a.mono?"shape":"image",origin:"file",dataUrl:a.logo.imageDataUrl,...!a.mono&&a.bright?{brightDataUrl:a.bright.imageDataUrl}:{}})}>${g("서명으로 저장","Save as a signature")}</button>`:x}`:i`${L(t=>{y({words:t,drafts:[]}),o({text:t,look:a.look||O[0],models:A[a.model||Object.keys(A)[0]],count:2})},i`
      ${S(v("lookChoice"),O.map(t=>[t,v("look"+t[0].toUpperCase()+t.slice(1))]),a.look||O[0],t=>y({look:t}))}
      ${S(g("모델","Model"),Object.keys(A).map((t,m)=>[t,["FLUX.3 + Qwen","FLUX.3","Qwen"][m]]),a.model||Object.keys(A)[0],t=>y({model:t}))}
      <button class="do">${g("시안 그리기","Draw drafts")}</button>`)}
      <div class="line">${a.drafts?.map(t=>i`<button type="button" class="thumb" @click=${()=>c({name:a.words,draftId:t.id})}>
        <img src=${t.url} alt=${t.recipeId}>${g("저장","Save")}</button>`)}</div>`}`,U=i`<div class="line">${p.map(t=>i`<button class="thumb" aria-pressed=${h.id===t.id} @click=${()=>f({id:t.id})}><img src=${t.url} alt="">${t.name}</button>`)}</div>`,I=b?.kind==="shape"?["light","dark"].map((t,m)=>i`<label>${v(t)}
    <input type="color" .value=${b[t]||(m?F:T)[0]} @change=${$=>l(b,t,$.target.value)}></label>`):x,B=()=>i`<button @click=${()=>n(b.id)}>${g("서명 삭제","Delete signature")}</button>`;return i`<h3>${v("mine")}</h3>${p.length?U:i`<p>${v("empty")}</p>`}
    ${b?i`<div class="line">${I}${B()}${u?i`<button @click=${u}>${g("여러 그림에 찍기","Stamp several pictures")}</button>`:x}</div>`:x}
    <h3>${v("make").replace(/^\+ /,"")}</h3>${C}`}function gt(e,p,s,c,r=G(s),u=n=>n){if(!e?.id)return;let n=p.find(b=>b.id===e.id);if(!r||!n)return;let a=r.width*e.size/100,d=a/(n.ratio||1),{cx:o,cy:l,bw:k,bh:h}=W(e,r.width,r.height,a,d),f=J(s,r,c,(o-k/2)/r.width,(l-h/2)/r.height,k/r.width,h/r.height);return{s:e,item:n,rect:r,w:a,h:d,cx:o,cy:l,tone:_(e,u(f))}}function ht(e,p){if(!e)return x;let{s,item:c,rect:r,w:u,h:n,cx:a,cy:d,tone:o}=e,l=o==="dark"&&c.brightUrl?c.brightUrl:c.url,k=c.kind==="shape";return i`<div class="stamp" style=${D({left:r.x+a+"px",top:r.y+d+"px",width:u+"px",height:n+"px",opacity:String(s.opacity/100),rotate:s.angle+"deg",filter:s.halo?"drop-shadow(0 0 2px "+(o==="dark"?T:F)[0]+")":null})}
    @pointerdown=${h=>{if(h.button!==0)return;let f=h.currentTarget,b=f.getBoundingClientRect();f.drag={x:h.clientX-b.left-b.width/2,y:h.clientY-b.top-b.height/2,turn:h.target.hasAttribute("data-turn")},f.setPointerCapture(h.pointerId)}}
    @pointermove=${h=>{let f=h.currentTarget;if(!f.hasPointerCapture(h.pointerId))return;let b=f.parentElement,w=b.getBoundingClientRect(),z=w.width/b.clientWidth,y=(h.clientX-w.left)/z-r.x,S=(h.clientY-w.top)/z-r.y;if(f.drag.turn){let t=Math.atan2(y-a,d-S)*180/Math.PI,m=Math.round(t/15)*15;p({...s,angle:Math.abs(m-t)<3?m:Math.round(t)});return}let L=y-f.drag.x/z,C=S-f.drag.y/z,U=null,I=Q;q.forEach((t,m)=>{let $=W({...s,anchor:m},r.width,r.height,u,n),M=Math.hypot($.cx-L,$.cy-C);M<I&&(U=m,I=M)});let B=t=>Math.max(0,Math.min(1,t));p({...s,anchor:U,x:B(L/r.width),y:B(C/r.height)})}}>
    ${k?i`<span role="img" aria-label=${c.name} style=${D({maskImage:'url("'+l+'")',backgroundColor:c[o]||(o==="light"?T:F)[0]})}></span>`:i`<img draggable="false" src=${l} alt=${c.name}>`}
    <button data-turn aria-label=${v("angle")}>↻</button></div>`}var bt=P`
.panel .write {display:block;width:100%;height:84px;padding:0 16px;border:none;outline:none;border-radius:var(--radius-12);background:color-mix(in srgb,var(--create-paper) 6%,transparent);text-align:center;font-size:var(--font-size-36);color:var(--create-paper)}
.panel .write:focus-visible {background:color-mix(in srgb,var(--create-paper) 10%,transparent)}
.panel .write::placeholder {line-height:2.6;font-size:var(--font-size-create-body);color:var(--color-ink-muted)}
.panel .thumb {width:84px;padding-bottom:6px;border-bottom:2px solid transparent;overflow:hidden;text-overflow:ellipsis}
.panel .thumb[aria-pressed=true] {border-color:currentColor}
.stamp {position:absolute;translate:-50% -50%;cursor:move;touch-action:none}
.stamp :is(img,span) {display:block;width:100%;height:100%;mask-size:100% 100%}
.stamp button {position:absolute;left:50%;bottom:100%;translate:-50% 0;opacity:0;cursor:grab;background:var(--create-panel);color:var(--create-paper);padding:6px;border-radius:var(--radius-pill)}
.stamp:is(:hover,:focus-within) button{opacity:1}
`;function mt(e,p,s,c,r,u){let n=e.w,a=e.maker;return et({state:s,items:n.stamps,update:c,maker:a,batch:u,paint:()=>e.requestUpdate(),logo:(d,o)=>o?e.pick(d):e.file(d),add:d=>n.run(async()=>{let o=await p.signature("",d);await n.signatures(),e.maker===a&&(c({...E(),id:o.id}),e.maker={},e.closeSignatures?.())}),draw:d=>n.run(async()=>{let o=await r();if(!o)throw Error(g("실행 환경을 선택해 주세요.","Choose an environment."));a.drafts=(await p.signature("/drafts",{environmentId:o,...d})).items||[],e.requestUpdate()}),colour:(d,o,l)=>n.run(async()=>{await p.signature("/"+encodeURIComponent(d.id),{light:d.light,dark:d.dark,[o]:l},"PUT"),await n.signatures()}),remove:d=>n.run(async()=>{await e.ask(g("서명을 삭제할까요?","Delete signature?"),g("삭제","Delete"),!0)&&(await p.signature("/"+encodeURIComponent(d),void 0,"DELETE"),e.maker===a&&c(null),await n.signatures())})})}var at=e=>e>0?"+"+e:e<0?"−"+-e:"0",j=(e,p,s,c=x)=>i`<button type="button" aria-pressed=${p} @click=${s}>${e}${c===x?x:i`<u>${c}</u>`}</button>`,ot=i`<i class="gap"></i>`,yt=(e,p,s)=>i`<label class="size">${e}<input type="color" .value=${K(p)} @input=${c=>s(c.target.value)}></label>`;function V({label:e,value:p,min:s,max:c,step:r=1,rest:u=0,show:n=String,change:a}){let d=o=>{let l=Math.round(Math.min(c,Math.max(s,o))/r)*r;l!==p&&a(Number(l.toFixed(2)))};return i`<span class="drag" role="slider" tabindex="0" aria-label=${e} aria-valuemin=${s} aria-valuemax=${c} aria-valuenow=${p} aria-valuetext=${n(p)}
    @pointerdown=${o=>{if(o.button)return;let l=o.currentTarget,k=o.clientX,h=p,f=new AbortController,{signal:b}=f;l.setPointerCapture(o.pointerId),l.addEventListener("pointermove",w=>d(h+(w.clientX-k)*(c-s)/420),{signal:b});for(let w of["pointerup","pointercancel","lostpointercapture"])l.addEventListener(w,()=>f.abort(),{signal:b})}}
    @wheel=${{passive:!1,handleEvent:o=>{o.preventDefault(),d(p-Math.sign(o.deltaY)*r*(c-s>50*r?2:1))}}}
    @dblclick=${()=>a(u)}
    @keydown=${o=>{let l=["ArrowRight","ArrowUp"].includes(o.key)?1:["ArrowLeft","ArrowDown"].includes(o.key)?-1:0;l&&(o.preventDefault(),d(p+l*r))}}>${e}<b>${n(p)}</b></span>`}var zt=({key:e,label:p,value:s,on:c,pick:r,change:u})=>i`<button type="button" class="tone" data-key=${e} aria-pressed=${c} style=${D({"--v":String(s)})}
  @click=${r} @dblclick=${()=>u(0)}
  @wheel=${{passive:!1,handleEvent:n=>{n.preventDefault(),u(s-Math.sign(n.deltaY)*2)}}}
  @keydown=${n=>{let a=n.key==="ArrowRight"?1:n.key==="ArrowLeft"?-1:0;a&&(n.preventDefault(),u(s+a))}}>${p}${s?i`<u>${at(s)}</u>`:x}</button>`;function St(e,p,s,c){let r=E(),u={...r,...p},n=l=>s({...u,...l}),a=e.find(l=>l.id===u.id),d=["auto","light","dark"],o=d.indexOf(u.tone);return i`${j(g("없음","None"),!a,()=>s(null))}
    ${e.map(l=>i`<button type="button" class="mark" data-kind=${l.kind} aria-pressed=${l.id===u.id} title=${l.name} @click=${()=>n({id:l.id})}><img src=${l.url} alt=${l.name}></button>`)}
    ${j(g("서명함","Signature box"),!1,c)}
    ${a?i`${ot}${j(g(["색 자동","밝게","어둡게"][o],["Auto colour","Light","Dark"][o]),o>0,()=>n({tone:d[(o+1)%3]}))}
      ${j(g("외곽선","Outline"),!!u.halo,()=>n({halo:!u.halo}))}
      ${V({label:g("크기","Size"),value:u.size,min:4,max:40,rest:r.size,change:l=>n({size:l})})}
      ${V({label:g("진하기","Opacity"),value:u.opacity,min:10,max:100,rest:r.opacity,change:l=>n({opacity:l})})}`:x}`}export{nt as a,gt as b,ht as c,bt as d,mt as e,at as f,j as g,ot as h,yt as i,V as j,zt as k,St as l};
