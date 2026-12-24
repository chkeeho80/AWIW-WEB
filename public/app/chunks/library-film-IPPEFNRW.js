import{b as _t,c as zt}from"./chunk-BI47BADC.js";import{a as $t}from"./chunk-6P5NE7T5.js";import"./chunk-CQPVWCJ3.js";import{a as H}from"./chunk-PWNUPZGK.js";import{a as xt,b as T}from"./chunk-Q2PFFCBQ.js";import{c as yt,d as wt}from"./chunk-7U7WDWMA.js";import"./chunk-FUMR2A7L.js";import"./chunk-U3NBVQH5.js";import{a as vt,e as gt,f as P,i as bt}from"./chunk-O57KXFUW.js";import{a as ft,b as d,c as L,e as h,g as $,h as ht,i as kt}from"./chunk-GWIM5YYE.js";import"./chunk-VC46IEJQ.js";gt("libraryFilm",{en:{title:"Films",crumb:"Library · Film",open:"Open film",loading:"Loading…",none:"Nothing here.",noCanvases:"No film has made anything yet.",failed:"This could not be read. Try again.",more:"Show more",close:"Close",back:"Back to the film",toCanvases:"All films",openAsset:"Open in the library",untitled:"Untitled film",unnamed:"No name",far:"From far away",everything:"Everything it made",takes:"See {n} past tries",sound:"Sound",sec:"s",fact_film:"Finished film",fact_cut:"{n} cuts",fact_person:"{n} people",fact_place:"{n} places",fact_prop:"{n} props",fact_picture:"{n} pictures",fact_sound:"{n} sounds",things:"{n} things",fact_cut_1:"{n} cut",fact_person_1:"{n} person",fact_place_1:"{n} place",fact_prop_1:"{n} prop",fact_picture_1:"{n} picture",fact_sound_1:"{n} sound",things_1:"{n} thing",poster_film:"Finished film",tag_film:"Finished film",tag_cuts:"Not joined yet · cuts in their order",tag_stills:"Pictures only",tag_none:"No video made yet",line_film:"The {n} cuts this film is made of",line_cuts:"{n} cuts, played in their order",line_film_1:"The {n} cut this film is made of",line_cuts_1:"{n} cut",cutOf:"{at} / {n} · {s}s",madeFrom:"What made this cut",madeNone:"Made with nothing wired into it",role_place:"Place",role_person:"Person",role_prop:"Prop",role_picture:"Picture",hint_canvas:"Wheel · ↑↓ another film",hint_cut:"←→ cut",hint_pause:"Space pause",search:"Find a film",farSay:"Choose a film and it plays where it stands.",other:"Made while working outside the films",order_created:"Newest",order_updated:"Last changed",order_name:"Name",order_most:"Most things",used:"In use now",discarded:"Past tries",foldBack:"All cards",foldSay:"Tries are kept by the card they were made for. To clear them at once, open the film and press Tidy up.",kind_film:"Finished film",kind_person:"People",kind_place:"Places",kind_prop:"Props",kind_cut:"Cuts",kind_picture:"Pictures",kind_sound:"Sound",kind_take:"Passed-over takes",previous:"Previous",next:"Next",section_canvasLeft:"Left from deleted films",section_setStudio:"Set studio",section_film:"Film takes",section_legacy:"Earlier work",section_test:"Tests",section_internal:"Working files"},ko:{title:"필름",crumb:"라이브러리 · 필름",open:"영화 열기",loading:"불러오는 중…",none:"여기에는 아무것도 없습니다.",noCanvases:"아직 무언가를 만든 영화가 없습니다.",failed:"읽지 못했습니다. 다시 시도해 주세요.",more:"더 보기",close:"닫기",back:"영화로 돌아가기",toCanvases:"영화 전체",openAsset:"라이브러리에서 열기",untitled:"이름 없는 영화",unnamed:"이름 없음",far:"멀리서 보기",everything:"만든 것 전부",takes:"지난 시도 {n} 보기",sound:"소리",sec:"초",fact_film:"완성 영화",fact_cut:"컷 {n}",fact_person:"인물 {n}",fact_place:"장소 {n}",fact_prop:"소품 {n}",fact_picture:"그림 {n}",fact_sound:"소리 {n}",things:"{n}개",fact_cut_1:"컷 {n}",fact_person_1:"인물 {n}",fact_place_1:"장소 {n}",fact_prop_1:"소품 {n}",fact_picture_1:"그림 {n}",fact_sound_1:"소리 {n}",things_1:"{n}개",poster_film:"완성 영화",tag_film:"완성 영화",tag_cuts:"아직 잇지 않음 · 컷을 순서대로",tag_stills:"그림만 있는 영화",tag_none:"아직 만든 영상 없음",line_film:"이 영화를 이룬 컷 {n}",line_cuts:"컷 {n} · 순서대로 이어 봅니다",line_film_1:"이 영화를 이룬 컷 {n}",line_cuts_1:"컷 {n}",cutOf:"{at} / {n} · {s}초",madeFrom:"이 컷을 만든 것",madeNone:"이어진 재료 없이 만든 컷",role_place:"장소",role_person:"인물",role_prop:"소품",role_picture:"그림",hint_canvas:"휠 · ↑↓ 다른 영화",hint_cut:"←→ 컷",hint_pause:"Space 멈춤",search:"영화 찾기",farSay:"영화를 고르면 그 자리에서 상영됩니다.",other:"영화 밖에서 작업하며 나온 것",order_created:"최근 만든 순",order_updated:"최근 수정 순",order_name:"이름순",order_most:"많은 순",used:"지금 쓰는 것",discarded:"지난 시도",foldBack:"카드 전체",foldSay:"카드마다 모아 두었습니다. 한 번에 치우려면 영화를 열고 정리를 누르세요.",kind_film:"완성 영화",kind_person:"인물",kind_place:"장소",kind_prop:"소품",kind_cut:"컷",kind_picture:"그림",kind_sound:"소리",kind_take:"채택되지 않은 시도",previous:"이전",next:"다음",section_canvasLeft:"지운 영화에서 남은 것",section_setStudio:"세트 스튜디오",section_film:"영화 테이크",section_legacy:"이전 작업",section_test:"시험",section_internal:"작업 파일"}});var o=(e,t)=>P("libraryFilm."+e,t);async function W(e,t){let i=await bt(e,{signal:t,fallback:o("failed")});return i.data??i}async function It(e){let[t,i]=await Promise.all([W("/api/canvas/library",e),W("/api/gallery/origins?mediaType=all",e).catch(()=>null)]);return{list:t.canvases??[],sections:i?.sections??{}}}function tt(e,t,i){return W("/api/canvas/library/"+encodeURIComponent(e)+"?state="+t,i)}async function St(e,t,i){let s=new URLSearchParams({mediaType:"all",origin:e,sort:"recent",offset:String(t),limit:"60"}),a=await W("/api/gallery/images?"+s,i);return{items:(a.items??[]).map(l=>({assetId:l.id,media:l.mediaType||"image",title:l.name||l.file||"",seconds:l.duration})),total:a.total??0}}var M=(e,t,i="")=>e.assetId?{thumb:yt(e.assetId),file:wt(e.assetId)}:e?.fileId?{thumb:`/api/canvas/boards/${encodeURIComponent(t)}/files/${encodeURIComponent(e.fileId)}/thumbnail`,file:`/api/canvas/boards/${encodeURIComponent(t)}/files/${encodeURIComponent(e.fileId)}`}:e?.promptId?{thumb:`/api/canvas/boards/${encodeURIComponent(t)}/outputs/${encodeURIComponent(e.promptId)}/${encodeURIComponent(String(e.index))}/thumbnail`,file:`/api/comfy/environments/${encodeURIComponent(i)}/output?promptId=${encodeURIComponent(e.promptId)}&index=${encodeURIComponent(String(e.index))}`}:{thumb:"",file:""};var Qt=["film","cut","person","place","prop","picture","sound","take"],j=[["canvas-left","section_canvasLeft"],["set-studio","section_setStudio"],["film","section_film"],["legacy","section_legacy"],["test","section_test"],["internal","section_internal"]],R={created:(e,t)=>String(t.createdAt).localeCompare(String(e.createdAt)),updated:(e,t)=>String(t.updatedAt).localeCompare(String(e.updatedAt)),name:(e,t)=>String(e.name).localeCompare(String(t.name),void 0,{numeric:!0,sensitivity:"base"}),most:(e,t)=>t.used-e.used||String(t.createdAt).localeCompare(String(e.createdAt))},Lt="awiw.library-canvas.order",Ft=e=>{let t=/(?:^|[^A-Za-z])C(\d+)/.exec(String(e||""));return t?Number(t[1]):1/0},te=e=>/^\s*\((?:보류|held|hold)\)/i.test(String(e||"")),et=e=>{let t=/(?:^|[^A-Za-z])(C\d+[a-z]?)/i.exec(String(e||""));return t?t[1]:""},Tt=e=>String(e||"").replace(/^\s*C\d+[a-z]?(?:-\d+[a-z]?)?\s*/i,"").trim()||String(e||""),Mt=e=>String(e||"").replace(/^(?:장소|옷|소품|Place|Clothes|Prop)\s*·\s*/i,""),D=e=>e.nodeId?e.nodeId+(e.part?"/"+e.part:""):e.assetId||`${e.promptId}:${e.index}`;function at(e){try{e&&localStorage.setItem(Lt,e);let t=e||localStorage.getItem(Lt);if(t&&Object.hasOwn(R,t))return t}catch{}return e||"created"}var Rt=e=>e.sort((t,i)=>Ft(t.title)-Ft(i.title));function Y(e){return Qt.map(t=>{let i=e.filter(s=>s.kind===t);return{kind:t,rows:t==="cut"?Rt(i):i}}).filter(t=>t.rows.length)}var Ct=(e="")=>e.replace(/ · (?:이전|earlier) \d+$/,"");function K(e){let t=new Map;for(let i of e){let s=i.part&&i.nodeId||(i.title?"t:"+Ct(i.title):i.nodeId)||"";t.set(s,[...t.get(s)||[],i])}return[...t].map(([i,s])=>({key:i,title:Ct(s.find(a=>a.title)?.title),rows:s})).sort((i,s)=>+!i.key-+!s.key||s.rows.length-i.rows.length)}function it(e){let t=e?.items??[],i=e?.screening,s=new Map(t.filter(u=>u.nodeId&&!u.part).map(u=>[u.nodeId,u])),a=i?.film&&s.get(i.film.nodeId),r=a?.media==="video"?a:void 0,l=a?(i?.film?.parts??[]).map(u=>s.get(u)).filter(u=>u?.media==="video"):[];l.length||(l=Rt(t.filter(u=>u.kind==="cut"&&u.media==="video"&&!te(u.title))));function p(u){let _=[];for(let C of u.nodeId&&i?.made?.[u.nodeId]||[]){let B=s.get(C.nodeId);if(B?_.push({...B,role:C.role}):C.role==="person"&&_.push({media:"image",role:"person",title:C.title}),_.length===5)break}return _}let v=[],x=0,k=l.map(u=>{let _=Math.max(1,Number(u.seconds)||5);return v.push(x),x+=_,{item:u,seconds:_,made:p(u)}}),n=t.filter(u=>u.media==="image"&&["picture","place","prop","person"].includes(u.kind||""));return{film:r,parts:k,stills:n,starts:v,total:x,mode:r?"film":k.length?"cuts":"stills"}}var O=e=>d`<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${e}</svg>`,At=O(L`<path d="M7 17 17 7M8 7h9v9"/>`),Ot=O(L`<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>`),Et=O(L`<path d="m15 18-6-6 6-6"/>`),ee=O(L`<path d="m9 18 6-6-6-6"/>`),Nt=O(L`<path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12"/>`),st=O(L`<path d="M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6"/>`),G=e=>{let t=Math.max(0,Math.round(Number(e)||0));return`${Math.floor(t/60)}:${String(t%60).padStart(2,"0")}`},Bt=e=>{let t=new Date(e);if(Number.isNaN(t.getTime()))return"";try{return new Intl.DateTimeFormat(vt()==="ko"?"ko-KR":"en-US",{month:"long",day:"numeric"}).format(t)}catch{return t.toLocaleDateString()}},A=(e,t)=>t===1?e+"_1":e;function nt(e,t){let[i,s]=o(A(e,t),{n:"|"}).split("|");return d`${i}<b>${t}</b>${s}`}function Ut(e){let t=e.kinds||{},i=t.film?[o("fact_film")]:[],s=["cut","person","place","prop","picture","sound"].filter(a=>t[a]).map(a=>nt("fact_"+a,t[a]));return[Bt(e.createdAt),...[...i,...s].slice(0,3)].filter(Boolean).map((a,r)=>d`${r?d`<i>·</i>`:h}${a}`)}var qt=e=>Object.keys(R).map(t=>d`<button type="button" data-lc-order=${t} aria-pressed=${t===e}>${o("order_"+t)}</button>`),Pt=(e,t)=>["used","discarded"].map(i=>d`<button type="button" data-lc-state=${i} aria-pressed=${i===t}>${o(i)} <b>${e[i]}</b></button>`);function Ht(e,t,i,s,a){let r=e.filter(p=>(p.name||"").toLowerCase().includes(i.trim().toLowerCase())),l=j.filter(([p])=>s[p]>0);return d`<div class="lc-wall">${r.length?r.map((p,v)=>{let x=p.cover&&M(p.cover,p.id).thumb,k=p.kinds||{},n=k.film?d`<em>${o("poster_film")}</em>`:k.cut?o(A("fact_cut",k.cut),{n:k.cut}):k.picture?o(A("fact_picture",k.picture),{n:k.picture}):k.person?o(A("fact_person",k.person),{n:k.person}):o(A("things",p.used),{n:p.used});return d`<button type="button" class="lc-poster${p===t?" is-current":""}" data-lc-canvas=${p.id} style="--i:${Math.min(v,40)}">
      <span class="lc-poster-pic">${x?d`<img src=${x} alt="" loading="lazy" draggable="false">`:d`<i class="lc-mark">${T(a)}</i>`}</span>
      <strong>${p.name||o("untitled")}</strong><small>${Bt(p.createdAt)}<i>·</i>${n}</small></button>`}):X(o("none"))}</div>${l.length?d`<div class="lc-other"><span>${o("other")}</span>${l.map(([p,v])=>d`<button type="button" data-lc-section=${p}>${o(v)} <b>${s[p]}</b></button>`)}</div>`:h}`}var X=e=>d`<p class="lc-quiet">${e}</p>`,Wt=e=>e.title||e.name||o("unnamed"),jt=e=>e.alsoIn?.length?P("directorCanvas.pickerAlsoIn",{names:e.alsoIn.map(t=>t.name||o("unnamed")).join(", ")}):"";function rt(e,t,i){let{thumb:s,file:a}=t(e),r=e.media==="video",l=e.media==="audio"?d`<span class="lc-note-mark">${T(i)}</span>`:!s&&a&&r?d`<video src="${a}#t=0.5" muted preload="metadata" playsinline tabindex="-1"></video>`:s||a?d`<img src=${s||a} alt="" loading="lazy" draggable="false">`:h;return d`<button type="button" class="lc-brick is-${e.kind||"picture"}${r?" is-video":""}" data-lc-open=${D(e)} title=${jt(e)||h}>${l}${r&&e.seconds?d`<em>${G(e.seconds)}</em>`:h}${e.title?d`<span>${Wt(e)}</span>`:h}</button>`}function ot(e,t,i,s,a){return t||!e?X(t||o("loading")):a!==void 0?d`<div class="lc-bricks">${e.map(r=>rt(r,i,s))}</div>${e.length<a?d`<p class="lc-more"><button type="button" data-lc-more>${o("more")} · ${e.length} / ${a}</button></p>`:h}`:e.length?Y(e).map(({kind:r,rows:l},p)=>d`<section class="lc-kind" style="--i:${p}"><h3>${o("kind_"+r)} <b>${l.length}</b></h3><div class="lc-bricks is-${r}">${l.map(v=>rt(v,i,s))}</div></section>`):X(o("none"))}function Dt(e,t,i,s,a){if(t||!e?.length)return X(t||o(e?"none":"loading"));let r=K(e),l=v=>v.title||o(v.key?"unnamed":"kind_take"),p=r.find(v=>v.key===i);return p?d`<button type="button" class="lc-word" data-lc-fold>${Et} ${o("foldBack")}</button>
    <section class="lc-kind" style="--i:0"><h3>${l(p)} <b>${p.rows.length}</b></h3><div class="lc-bricks">${p.rows.map(v=>rt(v,s,a))}</div></section>`:d`<p class="lc-layer-say">${o("foldSay")}</p><div class="lc-wall">${r.map((v,x)=>{let k=v.rows.find(_=>_.media!=="audio"),n=k&&s(k),u=n&&(n.thumb||(k?.media==="video"?"":n.file));return d`<button type="button" class="lc-poster" data-lc-fold=${v.key||"none"} style="--i:${Math.min(x,40)}">
      <span class="lc-poster-pic">${u?d`<img src=${u} alt="" loading="lazy" draggable="false">`:d`<i class="lc-mark">${T(a)}</i>`}</span>
      <strong>${l(v)}</strong><small>${o(A("things",v.rows.length),{n:v.rows.length})}</small></button>`})}</div>`}function Yt(e,t,i,s){if(!e[t])return h;let a=e[t],r=i(a),l=a.media==="video"?d`<video src="${r.file}" controls autoplay loop playsinline>
      </video>`:a.media==="audio"?d`<div class="lc-view-sound">${s("music")}<audio src="${r.file}" controls autoplay>
      </audio>
      </div>`:d`<img src="${r.file||r.thumb||""}" alt="">`,p=a.assetId?d`<a href="#assets/${a.media==="video"?"videos":a.media==="audio"?"music":"images"}?asset=${encodeURIComponent(a.assetId)}">${o("openAsset")}</a>`:"",v=a.role?o("role_"+a.role):a.kind?o("kind_"+a.kind):"";return d`<div class="lc-view-top">
      <div>
      <strong>${Wt(a)}</strong>
      <span>${[v,e.length>1?`${t+1} / ${e.length}`:"",jt(a)].filter(Boolean).join(" · ")}</span>
      </div>${p}<button type="button" data-lc-close>${o("close")} ${s("x")}</button>
      </div>
      <div class="lc-view-stage">
      <button type="button" class="lc-view-nav" data-lc-step="-1" aria-label="${o("previous")}" ?hidden=${e.length<2}>${Et}</button>
      <div class="lc-view-media">${l}</div>
      <button type="button" class="lc-view-nav" data-lc-step="1" aria-label="${o("next")}" ?hidden=${e.length<2}>${ee}</button>
      </div>`}function Kt(e,t,i,s){let a=c=>t.querySelector(`[data-lc="${c}"]`),r=a("video"),l=a("poster"),p=0,v=0,x=0,k,n={...it(),one:void 0,part:-1,muted:!0,covered:!1},u=()=>{n.covered||r.play().catch(()=>{})},_=()=>{V(),J()},C=new ResizeObserver(_);C.observe(t),$(st,a("sound")),a("film").addEventListener("transitionend",J,{signal:s}),r.addEventListener("playing",()=>r.classList.add("is-on"),{signal:s}),r.addEventListener("ended",()=>{n.mode==="cuts"&&n.parts.length&&Z((Number(r.dataset.part)+1)%n.parts.length)},{signal:s}),s.addEventListener("abort",()=>{C.disconnect(),cancelAnimationFrame(p),cancelAnimationFrame(v),clearTimeout(x),l.onload=null,r.pause(),r.removeAttribute("src"),r.load()},{once:!0});function B(c){n.covered=c,c?r.pause():n.one&&n.mode!=="stills"&&!a("film").classList.contains("is-paused")&&u()}function V(){if(!t)return;let c=t.clientWidth,m=t.clientHeight;if(!c||!m)return;let f=Math.max(.72,Math.min(c/1660,m/1e3));e.style.setProperty("--k",f.toFixed(4)),t.classList.toggle("is-narrow",c<1250);let y=a("film");if(!y)return;let[g,w]=String(n.one?.screening?.ratio||k?.ratio||"9:16").split(":").map(Number),b=(g||9)/(w||16),z=(c<1250?330:500)*f,S=m-330*f,I=Math.max(220,c-2*z),E=S,F=E*b;F>I&&(F=I,E=F/b),y.style.width=Math.round(F)+"px",y.style.height=Math.round(E)+"px"}function Gt(c,m,f=""){k=c,n.one=m,Object.assign(n,it(m));let y=a("film");clearTimeout(x),l.onload=null,n.part=-1,r.pause(),r.removeAttribute("src"),r.load(),r.classList.remove("is-on"),l.classList.remove("is-on"),y.classList.remove("is-paused");let g=c.cover?M(c.cover,c.id,""):null;a("glow").style.backgroundImage=g?.thumb?`url("${g.thumb}")`:"none",g?.thumb?(l.src=g.thumb,l.classList.add("is-on")):l.removeAttribute("src"),$(h,a("made")),$(h,a("wires")),t.classList.toggle("is-waiting",!m),V();let{parts:w}=n;if($(w.map(({item:b,seconds:z},S)=>{let I=i(b).thumb;return d`<button type="button" class="lc-seg" data-lc-seg=${S} style="--w:${Math.max(z,2)}">${I?d`<img src=${I} alt="" loading="lazy" draggable="false">`:h}<b>${et(b.title)}</b><em>${Math.round(z)}${o("sec")}</em></button>`}),a("track")),a("line").hidden=a("cut").hidden=!w.length,!m){a("tag").textContent=f||o("loading");return}a("sound").hidden=n.mode==="stills",r.muted=n.muted,n.film||w.length?(a("tag").textContent=o("tag_"+n.mode),$(nt("line_"+n.mode,w.length),a("lineHead")),r.loop=!!n.film,n.film?(r.src=i(n.film).file,u()):Z(0)):(a("tag").textContent=o(n.stills.length?"tag_stills":"tag_none"),a("clock").textContent="",ct(0)),w.length&&dt(0,!0)}function Z(c){let m=n.parts[c];!m||!r||(r.dataset.part=String(c),r.muted=n.muted,r.src=i(m.item).file,u())}function ct(c){let m=n.stills;if(!m.length||s.aborted||c&&m.length===1&&l.classList.contains("is-on"))return;let f=i(m[c%m.length]);c&&l.classList.remove("is-on"),x=window.setTimeout(()=>{s.aborted||n.stills!==m||(l.onload=()=>{!s.aborted&&n.stills===m&&l.classList.add("is-on")},l.src=f.file||f.thumb,x=window.setTimeout(()=>ct(c+1),3800))},260)}function dt(c,m=!1){let f=n.parts[c];if(!f||c===n.part&&!m)return;n.part=c;let y=f.item.title;a("cutNum").textContent=et(y)||String(c+1),a("cutName").textContent=Tt(y)||o("unnamed"),a("cutOf").textContent=o("cutOf",{at:c+1,n:n.parts.length,s:Math.round(f.seconds)});let g=a("cut");g.classList.remove("is-tick"),g.offsetWidth,g.classList.add("is-tick");for(let b of a("track").children){let z=Number(b.getAttribute("data-lc-seg"));b.classList.toggle("is-now",z===c),b.classList.toggle("is-past",z<c)}$(d`<div class="lc-made-head">${o("madeFrom")}</div>${f.made.length?f.made.map((b,z)=>{let S=i(b),I=S.thumb||S.file;return d`<button type="button" class="lc-ing is-${b.role}" style="--i:${z}"
        data-lc-open=${b.nodeId||h} ?disabled=${!b.nodeId}>
        <span class="lc-ing-pic">${I?d`<img src=${I} alt="" draggable="false">`:h}</span>
        <span class="lc-ing-text"><small>${o("role_"+b.role)}</small><strong>${Mt(b.title)||o("unnamed")}</strong></span></button>`}):d`<div class="lc-made-none">${o("madeNone")}</div>`}`,a("made"));let w=i(f.item).thumb;w&&(a("glow").style.backgroundImage=`url("${w}")`),cancelAnimationFrame(v),v=requestAnimationFrame(J)}function J(){let c=a("wires"),m=a("film");if(!c||!m)return;let f=[...t.querySelectorAll(".lc-ing-pic")],y=t.getBoundingClientRect(),g=m.getBoundingClientRect();if(!f.length||t.classList.contains("is-narrow")){$(h,c);return}let w=H(t),b=(g.right-y.left)/w+2,z=(g.top-y.top+g.height/2)/w,S=f.length;$(f.map((I,E)=>{let F=I.getBoundingClientRect(),U=(F.left-y.left)/w-10,Q=(F.top-y.top+F.height/2)/w,q=z+(E-(S-1)/2)*Math.min(46,g.height/w/(S+1)),ut=(U-b)*.5,Jt=Math.hypot(U-b,Q-q)*1.25;return L`<path style="--len:${Jt.toFixed(0)}" d="M${U.toFixed(1)},${Q.toFixed(1)} C${(U-ut).toFixed(1)},${Q.toFixed(1)} ${(b+ut).toFixed(1)},${q.toFixed(1)} ${b.toFixed(1)},${q.toFixed(1)}"/><circle cx="${b.toFixed(1)}" cy="${q.toFixed(1)}" r="3.2"/>`}),c)}function pt(){if(!t)return;p=requestAnimationFrame(pt);let c=a("play");if(!r||!c)return;if(!n.parts.length||!n.total||!n.one||n.covered){c.hidden=!0;return}let m=0;if(n.mode==="film"){if(!r.duration){c.hidden=!0;return}m=r.currentTime/r.duration*n.total}else{let g=Number(r.dataset.part)||0;m=(n.starts[g]||0)+Math.min(r.currentTime||0,n.parts[g]?.seconds||0)}let f=n.starts.length-1;for(;f>0&&n.starts[f]>m+.01;)f--;dt(f);let y=a("track").children[f];if(y){let g=y.getBoundingClientRect(),w=a("line").getBoundingClientRect(),b=Math.min(1,Math.max(0,(m-n.starts[f])/n.parts[f].seconds));c.style.left=(g.left-w.left+g.width*b)/H(a("line"))+"px",c.hidden=!1}a("clock").textContent=`${G(m)} / ${G(n.mode==="film"&&r.duration?r.duration:n.total)}`}function mt(c){if(!(!n.parts[c]||!r)){if(n.mode==="film"){if(!r.duration)return;r.currentTime=n.starts[c]/n.total*r.duration+.02,u()}else n.mode==="cuts"&&Z(c);a("film").classList.remove("is-paused")}}function Vt(){!r||n.mode==="stills"||!n.one||(r.paused?(u(),a("film").classList.remove("is-paused")):(r.pause(),a("film").classList.add("is-paused")))}function Zt(){n.muted=!n.muted,r.muted=n.muted,$(n.muted?st:Nt,a("sound")),a("sound").setAttribute("aria-pressed",String(!n.muted))}return t.addEventListener("pointermove",c=>{let m=c.target.closest("[data-lc-seg]"),f=a("tip");if(!m){f.classList.remove("is-on");return}let y=m.getBoundingClientRect(),g=a("line");f.textContent=n.parts[Number(m.dataset.lcSeg)]?.item.title||"",f.style.left=(y.left-g.getBoundingClientRect().left+y.width/2)/H(g)+"px",f.classList.add("is-on")},{signal:s}),V(),p=requestAnimationFrame(pt),{show:Gt,cover:B,seek:mt,sound:Zt,toggle:Vt,move:c=>mt(Math.max(0,Math.min(n.part+c,n.parts.length-1))),ingredients:()=>n.parts[n.part]?.made.filter(c=>c.nodeId)??[]}}var Xt=ft`
  ${xt}
  .library-canvas{ --ink:var(--color-library-title); --dim:var(--color-cinema-1); --faint:var(--color-cinema-2); --lime:var(--color-accent); --ease:cubic-bezier(.2,.8,.2,1); position:absolute; inset:0; overflow:hidden; background:var(--color-cinema-4); color:var(--ink); font-size:var(--font-size-cinema-scaled-1); line-height:1.45; -webkit-font-smoothing:antialiased; user-select:none; }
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
  @container style(--motion:reduced){.lc-wires path{ stroke-dashoffset:0; }.lc-wires circle{ opacity:.95; }.lc-poster{ opacity:1; transform:none; }}
  @container style(--motion:full){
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
`;var lt=e=>e instanceof Error&&e.message||o("failed"),N=class extends ht{static styles=[kt,Xt,zt];context;events=new AbortController;stage;cache=new Map;sort=at();list=[];at=0;sections={};work;turn=0;layer="";seen=new Set;q="";take="used";fold=null;origin="";total=0;items;error="";request=0;view=[];pos=-1;get current(){return this.list[this.at]}from=t=>M(t,this.current?.id||"",this.work?.environmentId);get scene(){return this.renderRoot.querySelector(".library-canvas")}node(t){return this.scene.querySelector(`[data-lc="${t}"]`)}firstUpdated(){let{signal:t}=this.events,i=this.scene;this.stage=Kt(this,i,this.from,t),i.addEventListener("click",a=>this.hit(a.target),{signal:t}),i.addEventListener("error",a=>{let r=a.target;if(!(r instanceof HTMLImageElement)||r.dataset.lc||r.closest(".lc-mark"))return;let l=r.closest(".lc-poster-pic");if(r.hidden=!0,l){let p=document.createElement("i");p.className="lc-mark",$(T(this.context.iconPath("director-board")),p),l.append(p)}},{signal:t,capture:!0}),this.node("search").addEventListener("input",a=>{this.q=a.target.value.slice(0,120),this.requestUpdate()},{signal:t});let s=0;i.addEventListener("wheel",a=>{if(this.layer||this.pos>=0||Math.abs(a.deltaY)<8)return;a.preventDefault();let r=performance.now();r-s<520||(s=r,this.show(this.at+Math.sign(a.deltaY)))},{signal:t,passive:!1}),document.addEventListener("keydown",a=>this.key(a),{signal:t}),this.start()}disconnectedCallback(){this.turn++,this.request++,this.events.abort(),this.scene?.querySelectorAll("audio,video").forEach(t=>t.pause()),super.disconnectedCallback()}async start(){let{signal:t}=this.events;try{let i=await It(t);if(t.aborted)return;if(this.list=i.list.sort(R[this.sort]),this.sections=i.sections,this.list.length){let s=new URLSearchParams(location.hash.split("?")[1]).get("canvas");return this.show(Math.max(0,this.list.findIndex(a=>a.id===s)),!1)}this.node("tag").textContent=o("noCanvases")}catch(i){if(t.aborted)return;this.node("tag").textContent=lt(i)}this.scene.classList.add("is-empty"),this.requestUpdate()}async show(t,i=!0){let s=this.list.length;if(!s)return;this.at=(t+s)%s;let a=this.current,r=++this.turn;if(this.work=this.cache.get(a.id),this.requestUpdate(),i){let l=this.node("roll");l.classList.remove("is-swap"),l.offsetWidth,l.classList.add("is-swap")}this.stage.show(a,this.work);try{history.replaceState(history.state,"","#assets/film?canvas="+encodeURIComponent(a.id))}catch{}if(!this.work)try{let l=await tt(a.id,"used",this.events.signal);if(this.events.signal.aborted||((r===this.turn||!this.cache.has(a.id))&&this.cache.set(a.id,l),r!==this.turn))return;this.work=l,this.stage.show(a,l)}catch(l){r===this.turn&&this.stage.show(a,void 0,lt(l))}}open(t,i="used"){this.request++,this.layer=t,this.seen.add(t),this.scene.classList.toggle("is-under",!!t),this.stage.cover(!!t),t||this.shadowRoot?.activeElement?.blur(),t==="far"&&this.node("search").focus({preventScroll:!0}),this.take=i,this.fold=null,this.requestUpdate(),(t==="all"||t==="section")&&this.read()}async read(t=!1){let i=++this.request,{signal:s}=this.events,a=t&&this.items||[];this.error="",t||(this.items=void 0,this.total=0),this.requestUpdate();try{if(this.layer==="all"){if(!this.current)return;let r=this.take==="used"&&this.work||await tt(this.current.id,this.take,s);i===this.request&&(this.items=r.items||[])}else{let r=await St(this.origin,a.length,s);if(i!==this.request)return;this.items=a.concat(r.items),this.total=r.total}}catch(r){i===this.request&&(this.error=lt(r))}i===this.request&&this.requestUpdate()}display(t=[],i=-1){this.view=t,this.pos=i,this.stage.cover(i>=0||!!this.layer),this.requestUpdate()}step(t){let i=this.view.length;i>1&&this.display(this.view,(this.pos+t+i)%i)}hit(t){let i=t.closest("button"),s=i?.dataset||{},a=this.stage;if(s.lcStep)return this.step(Number(s.lcStep));if("lcClose"in s||t.matches(".lc-view-stage,.lc-view"))return this.display();if(!t.closest(".lc-view")){if("lcBack"in s)return this.open("");if(s.lcTurn)return void this.show(this.at+Number(s.lcTurn));if(s.lcSeg)return a.seek(Number(s.lcSeg));if(s.lc==="sound")return a.sound();if(s.lcLayer)return this.open(s.lcLayer,"lcTakes"in s?"discarded":"used");if(s.lcCanvas)return this.open(""),void this.show(this.list.findIndex(r=>r.id===s.lcCanvas));if(s.lcOrder){let r=this.current;return this.sort=at(s.lcOrder),this.list.sort(R[this.sort]),this.at=Math.max(0,this.list.indexOf(r)),this.requestUpdate()}if(s.lcSection)return this.origin=s.lcSection,this.open("section");if(s.lcState&&s.lcState!==this.take)return this.take=s.lcState,this.fold=null,void this.read();if("lcFold"in s)return this.fold=s.lcFold?s.lcFold==="none"?"":s.lcFold:null,this.requestUpdate();if("lcMore"in s)return void this.read(!0);if(s.lcOpen){let r=this.layer==="section"?this.items||[]:this.layer&&this.take==="discarded"?K(this.items||[]).find(l=>l.key===this.fold)?.rows||[]:this.layer?Y(this.items||[]).flatMap(l=>l.rows):a.ingredients();return this.display(r,r.findIndex(l=>D(l)===s.lcOpen))}t.closest('[data-lc="film"]')&&a.toggle()}}key(t){let i=t.key;if(!(t.composedPath()[0]?.matches?.("input,textarea,select")&&i!=="Escape")){if(this.pos>=0){i==="Escape"&&this.display(),(i==="ArrowRight"||i==="ArrowLeft")&&this.step(i==="ArrowRight"?1:-1);return}if(this.layer==="all"&&this.fold!==null&&i==="Escape")return this.fold=null,this.requestUpdate();if(this.layer){i==="Escape"&&this.open(this.layer==="section"?"far":"");return}i==="ArrowDown"||i==="ArrowUp"?(t.preventDefault(),this.show(this.at+(i==="ArrowDown"?1:-1))):i==="ArrowRight"||i==="ArrowLeft"?this.stage.move(i==="ArrowRight"?1:-1):i===" "?(t.preventDefault(),this.stage.toggle()):i.toLowerCase()==="m"&&this.stage.sound()}}render(){let t=this.current,i=this.list.length,s=this.pos>=0,a=p=>i>1?(p<0?"↑ ":"↓ ")+(this.list[(this.at+p+i)%i].name||o("untitled")):"",r=p=>T(this.context.iconPath(p)),l=this.context.iconPath("music");return d`<section class="library-canvas is-waiting">
      <div class="lc-glow" data-lc="glow">
      </div>
      <div class="lc-veil">
      </div>
      <header class="lc-top">${_t(o("crumb"),o("far"),()=>this.open("far"),i?String(i):"","lc-crumb")}<span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc="far" data-lc-layer="far">${t?d`${o("far")} <b>${i}</b>`:h}</button>
      <button type="button" class="lc-word" data-lc="all" data-lc-layer="all">${t?d`${o("everything")} <b>${t.used}</b>`:h}</button>
      <a class="lc-go" data-lc="open" href=${t?"#director/film?board="+encodeURIComponent(t.id):"#director/film"}>${At}${o("open")}</a>
      </header>
      <div class="lc-roll" data-lc="roll">
      <button type="button" class="lc-near" data-lc="prev" data-lc-turn="-1">${a(-1)}</button>
      <h1 data-lc="title">${t?t.name||o("untitled"):""}</h1>
      <p class="lc-facts" data-lc="facts">${t?Ut(t):h}</p>
      <button type="button" class="lc-near" data-lc="next" data-lc-turn="1">${a(1)}</button>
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
      <span class="lc-tag" data-lc="tag">${o("loading")}</span>
      <button type="button" class="lc-sound" data-lc="sound" aria-label="${o("sound")}" aria-pressed="false">
      </button>
      <img class="lc-fade" data-lc="poster" alt="" draggable="false">
      <video class="lc-fade" data-lc="video" muted playsinline>
      </video>
      <span class="lc-big" aria-hidden="true">
      <i>${Ot}</i>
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
      <span>${o("hint_canvas")}</span>
      <span>${o("hint_cut")}</span>
      <span>${o("hint_pause")}</span>
      <span class="lc-grow">
      </span>
      <button type="button" data-lc="takes" data-lc-layer="all" data-lc-takes>${t?.discarded?o("takes",{n:t.discarded}):h}</button>
      </footer>
      <div class="lc-layer${this.layer==="far"?" is-open":""}" data-lc="farLayer" aria-hidden=${this.layer==="far"?h:"true"}>
      <div class="lc-layer-top">
      <h2>${o("title")}</h2>
      <label class="lc-find">${r("search")}<input type="search" data-lc="search" placeholder="${o("search")}" aria-label="${o("search")}">
      </label>
      <div class="lc-words" data-lc="orders">${qt(this.sort)}</div>
      <span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc-back>${o("back")} ${r("x")}</button>
      </div>
      <p class="lc-layer-say">${o("farSay")}</p>
      <div data-lc="farBody">${this.seen.has("far")?Ht(this.list,t,this.q,this.sections,this.context.iconPath("director-board")):h}</div>
      </div>
      <div class="lc-layer${this.layer==="all"?" is-open":""}" data-lc="allLayer" aria-hidden=${this.layer==="all"?h:"true"}>
      <div class="lc-layer-top">
      <h2 data-lc="allTitle">${t?.name||o("untitled")}</h2>
      <div class="lc-words" data-lc="states">${t?Pt(t,this.take):h}</div>
      <span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc-back>${o("back")} ${r("x")}</button>
      </div>
      <div data-lc="allBody">${this.layer!=="all"?h:this.take==="discarded"?Dt(this.items,this.error,this.fold,this.from,l):ot(this.items,this.error,this.from,l)}</div>
      </div>
      <div class="lc-layer${this.layer==="section"?" is-open":""}" data-lc="sectionLayer" aria-hidden=${this.layer==="section"?h:"true"}>
      <div class="lc-layer-top">
      <h2 data-lc="sectionTitle">${o(j.find(([p])=>p===this.origin)?.[1]||"other")}</h2>
      <span class="lc-grow">
      </span>
      <button type="button" class="lc-word" data-lc-layer="far">${o("toCanvases")}</button>
      <button type="button" class="lc-word" data-lc-back>${o("back")} ${r("x")}</button>
      </div>
      <div data-lc="sectionBody">${this.layer==="section"?ot(this.items,this.error,this.from,l,this.total):h}</div>
      </div>
      <div class="lc-view${s?" is-open":""}" data-lc="view" aria-hidden=${s?h:"true"}>${Yt(this.view,this.pos,this.from,r)}</div>
      </section>`}};customElements.define("awiw-library-film",N);var{mount:Ne,unmount:Be}=$t(N);export{Ne as mount,Be as unmount};
