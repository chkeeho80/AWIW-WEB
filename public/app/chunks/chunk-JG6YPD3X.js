import{m as Q,n as _,o as J,p as N,r as U,s as V,t as j,u as W,v as q,w as I,x as X,y as Z,z as tt}from"./chunk-2DGEFK3F.js";import{a as G}from"./chunk-PBMMDD2N.js";import{c as u,e as K,f as Y}from"./chunk-3M3ZQQND.js";import{a as C}from"./chunk-7OQ4WVBQ.js";import{a as F,b as n,e as f}from"./chunk-GWIM5YYE.js";var st=F`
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
`;K("imageSignature",{en:{mine:"My signatures",empty:"No signature yet. Make one below — write it, bring a logo, or have AI draw it.",make:"+ New signature",light:"light colour",dark:"dark colour",size:"Size",angle:"Tilt",tabAi:"Draw with AI",tabLogo:"Logo file",words:"Words in the signature",lookPen:"Fountain pen",lookPenBold:"Bold pen",lookScript:"Copperplate",lookCallig:"Fine brush",lookBrush:"Bold brush",lookLogo:"Circle logo",lookChoice:"Look",font:"Font",logoMain:"Logo file",logoBright:"File for bright places"},ko:{mine:"내 서명",empty:"아직 서명이 없어요. 아래에서 만들어 보세요. 글자로 쓰거나, 로고를 넣거나, AI에게 그리게 할 수 있어요.",make:"+ 새 서명 만들기",light:"밝은 색",dark:"어두운 색",size:"크기",angle:"기울기",tabAi:"AI로 만들기",tabLogo:"로고 파일",words:"서명에 들어갈 글자",lookPen:"만년필 사인",lookPenBold:"굵은 펜 사인",lookScript:"펜촉 캘리그라피",lookCallig:"세필 캘리그라피",lookBrush:"굵은 붓글씨",lookLogo:"원 로고",lookChoice:"느낌",font:"글꼴",logoMain:"로고 파일",logoBright:"밝은 곳용 파일"}});var w=a=>Y("imageSignature."+a);function rt({state:a,items:d,update:s,add:c,logo:i,batch:g,remove:r,maker:e,paint:p,draw:o,colour:l,trouble:$,dismiss:h}){let b=(t,x)=>n`<div class="line">
    <button type="button" @click=${()=>i(t,!1)}>${x}</button>
    <button type="button" @click=${()=>i(t,!0)}>${u("자산","Assets")}</button>
    ${e[t]?n`<img src=${e[t].imageDataUrl} alt=${e[t].name}>`:f}</div>`,m={...U(),...a},k=t=>s({...m,...t}),v=d.find(t=>t.id===m.id),{way:z="text",font:A=X[0]}=e,y=t=>{Object.assign(e,t),p()},M=(t,x,L,T)=>n`<div class="line" role="group" aria-label=${t}>${x.map(([H,at,ot])=>n`<button type="button" aria-pressed=${L===H}
    style=${C({fontFamily:ot})} @click=${()=>T(H)}>${at}</button>`)}</div>`,E=(t,x)=>n`<form class="lettering" @submit=${L=>{L.preventDefault();let T=String(new FormData(L.target).get("name")).trim();T&&t(T),z==="text"&&L.target.reset()}}><input name="name" class="write" required maxlength="40" autocomplete="off" spellcheck="false" placeholder=${u("서명할 글자를 쓰세요","Write your signature")} aria-label=${w("words")}
    style=${C({fontFamily:z==="text"?A:null})}>${x}</form>`,B=n`${M(w("make"),[["text",u("글자로","Letters")],["logo",w("tabLogo")],["ai",w("tabAi")]],z,t=>y({way:t}))}
    ${z==="text"?E(t=>c({name:t,kind:"shape",origin:"text",dataUrl:Q(t,A).url}),n`
      ${M(w("font"),X.map((t,x)=>[t,["Aa","Georgia","Script"][x],t]),A,t=>y({font:t}))}
      <button class="do">${u("서명으로 저장","Save as a signature")}</button>`):z==="logo"?n`${b("logo",w("logoMain"))}
      ${e.logo?n`<label><input type="checkbox" .checked=${!e.mono} @change=${t=>y({mono:!t.target.checked})}>${u("원래 색 유지","Keep colours")}</label>
        ${e.mono?f:b("bright",w("logoBright"))}
        <button type="button" class="do" @click=${()=>c({name:e.logo.name,kind:e.mono?"shape":"image",origin:"file",dataUrl:e.logo.imageDataUrl,...!e.mono&&e.bright?{brightDataUrl:e.bright.imageDataUrl}:{}})}>${u("서명으로 저장","Save as a signature")}</button>`:f}`:n`${E(t=>{y({words:t,drafts:[]}),o({text:t,look:e.look||q[0],models:I[e.model||Object.keys(I)[0]],count:2})},n`
      ${M(w("lookChoice"),q.map(t=>[t,w("look"+t[0].toUpperCase()+t.slice(1))]),e.look||q[0],t=>y({look:t}))}
      ${M(u("모델","Model"),Object.keys(I).map((t,x)=>[t,["FLUX.3 + Qwen","FLUX.3","Qwen"][x]]),e.model||Object.keys(I)[0],t=>y({model:t}))}
      <button class="do">${u("시안 그리기","Draw drafts")}</button>`)}
      <div class="line">${e.drafts?.map(t=>n`<button type="button" class="thumb" @click=${()=>c({name:e.words,draftId:t.id})}>
        <img src=${t.url} alt=${t.recipeId}>${u("저장","Save")}</button>`)}</div>`}`,O=n`<div class="line">${d.map(t=>n`<button class="thumb" aria-pressed=${m.id===t.id} @click=${()=>k({id:t.id})}><img src=${t.url} alt="">${t.name}</button>`)}</div>`,S=v?.kind==="shape"?["light","dark"].map((t,x)=>n`<label>${w(t)}
    <input type="color" .value=${v[t]||(x?W:j)[0]} @change=${L=>l(v,t,L.target.value)}></label>`):f,D=()=>n`<button @click=${t=>r(v.id,t.target.closest(".panel").querySelector("awiw-question"))}>${u("서명 삭제","Delete signature")}</button>`,P=e.drawing?n`<div class="line" role="status">${u("시안을 그리고 있어요","Drawing the drafts")}
      <button type="button" @click=${()=>e.drawing.abort()}>${u("멈추기","Stop")}</button></div>`:$?n`<div class="line" role="alert" data-error>${$}<button type="button" aria-label=${u("닫기","Close")} @click=${h}>×</button></div>`:f;return n`<fieldset ?disabled=${!!e.drawing}><h3>${w("mine")}</h3>${d.length?O:n`<p>${w("empty")}</p>`}
    ${v?n`<div class="line">${S}${D()}${g?n`<button @click=${g}>${u("여러 그림에 찍기","Stamp several pictures")}</button>`:f}</div>`:f}
    <awiw-question></awiw-question></fieldset>${P}
    <fieldset ?disabled=${!!e.drawing}><h3>${w("make").replace(/^\+ /,"")}</h3>${B}</fieldset>`}function ft(a,d,s,c,i=J(s),g=r=>r){if(!a?.id)return;let r=d.find(m=>m.id===a.id);if(!i||!r)return;let e=i.width*a.size/100,p=e/(r.ratio||1),{cx:o,cy:l,bw:$,bh:h}=N(a,i.width,i.height,e,p),b=tt(s,i,c,(o-$/2)/i.width,(l-h/2)/i.height,$/i.width,h/i.height);return{s:a,item:r,rect:i,w:e,h:p,cx:o,cy:l,tone:Z(a,g(b))}}function wt(a,d){if(!a)return f;let{s,item:c,rect:i,w:g,h:r,cx:e,cy:p,tone:o}=a,l=o==="dark"&&c.brightUrl?c.brightUrl:c.url,$=c.kind==="shape";return n`<div class="stamp" style=${C({left:i.x+e+"px",top:i.y+p+"px",width:g+"px",height:r+"px",opacity:String(s.opacity/100),rotate:s.angle+"deg",filter:s.halo?"drop-shadow(0 0 2px "+(o==="dark"?j:W)[0]+")":null})}
    @pointerdown=${h=>{if(h.button!==0)return;let b=h.currentTarget,m=b.getBoundingClientRect();b.drag={x:h.clientX-m.left-m.width/2,y:h.clientY-m.top-m.height/2,turn:h.target.hasAttribute("data-turn")},b.setPointerCapture(h.pointerId)}}
    @pointermove=${h=>{let b=h.currentTarget;if(!b.hasPointerCapture(h.pointerId))return;let m=b.parentElement,k=m.getBoundingClientRect(),v=k.width/m.clientWidth,z=(h.clientX-k.left)/v-i.x,A=(h.clientY-k.top)/v-i.y;if(b.drag.turn){let S=Math.atan2(z-e,p-A)*180/Math.PI,D=Math.round(S/15)*15;d({...s,angle:Math.abs(D-S)<3?D:Math.round(S)});return}let y=z-b.drag.x/v,M=A-b.drag.y/v,E=null,B=V;_.forEach((S,D)=>{let P=N({...s,anchor:D},i.width,i.height,g,r),t=Math.hypot(P.cx-y,P.cy-M);t<B&&(E=D,B=t)});let O=S=>Math.max(0,Math.min(1,S));d({...s,anchor:E,x:O(y/i.width),y:O(M/i.height)})}}>
    ${$?n`<span role="img" aria-label=${c.name} style=${C({maskImage:'url("'+l+'")',backgroundColor:c[o]||(o==="light"?j:W)[0]})}></span>`:n`<img draggable="false" src=${l} alt=${c.name}>`}
    <button data-turn aria-label=${w("angle")}>↻</button></div>`}var xt=F`
.panel fieldset {display:contents}
.panel fieldset~fieldset h3 {margin-top:26px}
.panel [data-error] {color:var(--create-warning)}
.panel .write {display:block;width:100%;height:84px;padding:0 16px;border:none;outline:none;border-radius:var(--radius-12);background:color-mix(in srgb,var(--create-paper) 6%,transparent);text-align:center;font-size:var(--font-size-36);color:var(--create-paper)}
.panel .write:focus-visible {background:color-mix(in srgb,var(--create-paper) 10%,transparent)}
.panel .write::placeholder {line-height:2.6;font-size:var(--font-size-create-body);color:var(--color-ink-muted)}
.panel .thumb {width:84px;padding-bottom:6px;border-bottom:2px solid transparent;overflow:hidden;text-overflow:ellipsis}
.panel .thumb[aria-pressed=true] {border-color:currentColor}
.stamp {position:absolute;translate:-50% -50%;cursor:move;touch-action:none}
.stamp :is(img,span) {display:block;width:100%;height:100%;mask-size:100% 100%}
.stamp button {position:absolute;left:50%;bottom:100%;translate:-50% 0;opacity:0;cursor:grab;background:var(--create-panel);color:var(--create-paper);padding:6px;border-radius:var(--radius-pill)}
.stamp:is(:hover,:focus-within) button{opacity:1}
`;function vt(a,d,s,c,i,g){let r=a.w,e=a.maker;return rt({state:s,items:r.stamps,update:c,maker:e,batch:g,paint:()=>a.requestUpdate(),trouble:r.error,dismiss:()=>{r.error="",a.requestUpdate()},logo:(p,o)=>o?a.pick(p):a.file(p),add:p=>r.run(async()=>{let o=await d.signature("",p);await r.signatures(),a.maker===e&&(c({...U(),id:o.id}),a.maker={},a.closeSignatures?.())}),draw:p=>r.run(async()=>{let o=await i();if(!o)throw Error(u("실행 환경을 선택해 주세요.","Choose an environment."));let l=e.drawing=new AbortController;a.requestUpdate();try{e.drafts=(await d.signature("/drafts",{environmentId:o,...p},void 0,l.signal)).items||[]}finally{e.drawing=null,a.requestUpdate()}}),colour:(p,o,l)=>r.run(async()=>{await d.signature("/"+encodeURIComponent(p.id),{light:p.light,dark:p.dark,[o]:l},"PUT"),await r.signatures()}),remove:async(p,o)=>{Object.assign(o,{text:u("서명을 삭제할까요?","Delete signature?"),yesLabel:u("삭제","Delete"),noLabel:u("취소","Cancel"),danger:!0}),await o.ask("no")&&await r.run(async()=>{await d.signature("/"+encodeURIComponent(p),void 0,"DELETE"),a.maker===e&&c(null),await r.signatures()})}})}var nt=a=>a>0?"+"+a:a<0?"−"+-a:"0",R=(a,d,s,c=f)=>n`<button type="button" aria-pressed=${d} @click=${s}>${a}${c===f?f:n`<u>${c}</u>`}</button>`,it=n`<i class="gap"></i>`,Dt=(a,d,s)=>n`<label class="size">${a}<input type="color" .value=${G(d)} @input=${c=>s(c.target.value)}></label>`;function et({label:a,value:d,min:s,max:c,step:i=1,rest:g=0,show:r=String,change:e}){let p=o=>{let l=Math.round(Math.min(c,Math.max(s,o))/i)*i;l!==d&&e(Number(l.toFixed(2)))};return n`<span class="drag" role="slider" tabindex="0" aria-label=${a} aria-valuemin=${s} aria-valuemax=${c} aria-valuenow=${d} aria-valuetext=${r(d)}
    @pointerdown=${o=>{if(o.button)return;let l=o.currentTarget,$=o.clientX,h=d,b=new AbortController,{signal:m}=b;l.setPointerCapture(o.pointerId),l.addEventListener("pointermove",k=>p(h+(k.clientX-$)*(c-s)/420),{signal:m});for(let k of["pointerup","pointercancel","lostpointercapture"])l.addEventListener(k,()=>b.abort(),{signal:m})}}
    @wheel=${{passive:!1,handleEvent:o=>{o.preventDefault(),p(d-Math.sign(o.deltaY)*i*(c-s>50*i?2:1))}}}
    @dblclick=${()=>e(g)}
    @keydown=${o=>{let l=["ArrowRight","ArrowUp"].includes(o.key)?1:["ArrowLeft","ArrowDown"].includes(o.key)?-1:0;l&&(o.preventDefault(),p(d+l*i))}}>${a}<b>${r(d)}</b></span>`}var Lt=({key:a,label:d,value:s,on:c,pick:i,change:g})=>n`<button type="button" class="tone" data-key=${a} aria-pressed=${c} style=${C({"--v":String(s)})}
  @click=${i} @dblclick=${()=>g(0)}
  @wheel=${{passive:!1,handleEvent:r=>{r.preventDefault(),g(s-Math.sign(r.deltaY)*2)}}}
  @keydown=${r=>{let e=r.key==="ArrowRight"?1:r.key==="ArrowLeft"?-1:0;e&&(r.preventDefault(),g(s+e))}}>${d}${s?n`<u>${nt(s)}</u>`:f}</button>`;function Ct(a,d,s,c){let i=U(),g={...i,...d},r=l=>s({...g,...l}),e=a.find(l=>l.id===g.id),p=["auto","light","dark"],o=p.indexOf(g.tone);return n`${R(u("없음","None"),!e,()=>s(null))}
    ${a.map(l=>n`<button type="button" class="mark" data-kind=${l.kind} aria-pressed=${l.id===g.id} title=${l.name} @click=${()=>r({id:l.id})}><img src=${l.url} alt=${l.name}></button>`)}
    ${R(u("서명함","Signature box"),!1,c)}
    ${e?n`${it}${R(u(["색 자동","밝게","어둡게"][o],["Auto colour","Light","Dark"][o]),o>0,()=>r({tone:p[(o+1)%3]}))}
      ${R(u("외곽선","Outline"),!!g.halo,()=>r({halo:!g.halo}))}
      ${et({label:u("크기","Size"),value:g.size,min:4,max:40,rest:i.size,change:l=>r({size:l})})}
      ${et({label:u("진하기","Opacity"),value:g.opacity,min:10,max:100,rest:i.opacity,change:l=>r({opacity:l})})}`:f}`}export{st as a,ft as b,wt as c,xt as d,vt as e,nt as f,R as g,it as h,Dt as i,et as j,Lt as k,Ct as l};
