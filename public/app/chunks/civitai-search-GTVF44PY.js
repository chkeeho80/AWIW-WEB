import{a as ve,b as V}from"./chunk-NDA7HBXY.js";import{a as ue}from"./chunk-2L4LBMCP.js";import{a as de,b as ce,c as he,d as pe}from"./chunk-J7BQIJI2.js";import{a as ae,b as ne,c as T}from"./chunk-6RFW7A2G.js";import{a as le,b as E}from"./chunk-EQC6ZNYK.js";import{b as g}from"./chunk-OT5YYAYP.js";import"./chunk-O7YUVYXT.js";import{b as re,c as oe}from"./chunk-CKQQMYYM.js";import{a as ie}from"./chunk-47UKKKKJ.js";import{c as se}from"./chunk-TKOMMIC5.js";import"./chunk-3546OTGZ.js";import{a as M,f as B,g as N}from"./chunk-QMWMIFDA.js";import"./chunk-SO6YKCJ5.js";import{a as Z,b as c,d as A,e as p,h as ee,i as te,m as H,n as F}from"./chunk-JZ32K6AF.js";import{a as G,e as X,f as _,l as R}from"./chunk-NWKQCS2Q.js";var Le={},fe=re(class extends oe{constructor(){super(...arguments),this.ot=Le}render(r,e){return e()}update(r,[e,t]){if(Array.isArray(e)){if(Array.isArray(this.ot)&&this.ot.length===e.length&&e.every((i,o)=>i===this.ot[o]))return A}else if(this.ot===e)return A;return this.ot=Array.isArray(e)?Array.from(e):e,this.render(e,t)}});async function me(r,e,t,i){let o=new URLSearchParams({...r,...e?{cursor:String(e)}:{}});return R("/api/civitai/search?"+o,{signal:t,fallback:i})}async function ge(r,e){let[t,i]=await Promise.all([se(r),R("/api/civitai/settings",{signal:r,fallback:e})]);return{sources:t,settings:i}}function be(r,{margin:e,onEnd:t}){let i=()=>{r.isConnected&&r.scrollTop+r.clientHeight>r.scrollHeight-e&&t()};return r.addEventListener("scroll",i,{passive:!0}),{check:i,stop:()=>r.removeEventListener("scroll",i)}}X("civitaiSearch",{en:{failed:"The request failed.",eyebrow:"Civitai search",search:"Search Civitai",placeholder:"What are you looking for?","type-all":"All","type-other":"Other",types:"Model type","sort-best":"Best match","sort-newest":"Newest","sort-downloads":"Most downloaded","sort-rated":"Highest rated",hideOwned:"Hide models I have",link:"Link",hash:"Hash",name:"Name",looksExact:"This looks like a model address, hash or ID.",enterOpens:"Press Enter and that model opens right away.",helpFirst:"Search by <b>name</b>, or paste a model <b>address · hash · AIR · ID</b> and that model opens right away.",helpEmpty:"Leave it empty and press <b>Enter</b> to look around newly uploaded models.",recent:"Searched before",contextFailed:"Download folders and settings could not be loaded.",tryAgain:"Try again",working:"Working…",searching:"Searching…",found:"{count} models found",newest:"{count} newly uploaded models",hidden:"{count} hidden because you have them",more:"more as you scroll",baseMore:"+{count} more",inLibrary:"In your library",inMyLibrary:"In your library",filtered:"Hidden by content ratings",unrated:"Content rating unavailable",noPreview:"No preview available",nothing:"Nothing matched.",loosen:"Try another name, or loosen the words above.",larger:"See it larger",metadataOnly:"These details came from the Civitai website. Its files have not been verified, so they cannot be downloaded here.",fileInLibrary:"in your library",verified:"verified by SHA256",noHash:"no verified SHA256 — cannot be downloaded",openMine:"Open mine",copyHash:"Copy SHA256",noFiles:"This version has no files to download.",checkAgain:"Check my library again",openOwned:"Open it in my library",noFile:"No file to download",notYet:"Cannot be downloaded yet",download:"Download",onCivitai:"See on Civitai",close:"Close",model:"Model",version:"Version",published:"Published",availability:"Availability",addCreator:"Add this creator to a feed",creatorPage:"Creator page",pictures:"Pictures made with this model",picture:"Picture",pictureBy:"This picture is by",addFeed:"Add to a feed",pictureOn:"Picture on Civitai",haveIt:"have it",triggers:"Trigger words · click one to copy it",makePicture:"Make a picture with these",fileTo:"File to download",whereTo:"Where it goes",about:"About this version",less:"Show less",readAll:"Read all of it",details:"Model details",preview:"Preview",gateTitle:"First choose which content ratings you want to see.",gateText:"The choice applies to Search, Curate and image collections alike.",chooseRatings:"Choose content ratings",showing:"Showing",ratingsTitle:"Choose which content ratings to show",baseModel:"Base model",anyBase:"Any base model",baseModels:"Base models",anyCreator:"Any creator",creator:"Creator",baseOf:"{count} of {all} base models",baseAll:"{all} base models · type to narrow them down",baseAny:"Any base model",baseNone:"No base model by that name. Press Enter to search with what you typed anyway.",copied:"Copied",copyHashFailed:"Could not copy the hash. Select it and copy it manually.",copyFailed:"Could not copy. Select the trigger words and copy manually."},ko:{failed:"요청을 처리하지 못했습니다.",eyebrow:"Civitai 검색",search:"Civitai 검색",placeholder:"무엇을 찾을까요","type-all":"전체","type-other":"그 밖에",types:"모델 종류","sort-best":"관련순","sort-newest":"최신순","sort-downloads":"많이 받은 순","sort-rated":"평점순",hideOwned:"가진 모델 숨기기",link:"링크",hash:"해시",name:"이름",looksExact:"모델 주소·해시·번호로 보입니다.",enterOpens:"Enter를 누르면 그 모델이 바로 열립니다.",helpFirst:"<b>이름</b>으로 찾거나, 모델 <b>주소 · 해시 · AIR · 번호</b>를 붙여 넣으면 그 모델이 바로 열립니다.",helpEmpty:"비운 채 <b>Enter</b>를 누르면 새로 올라온 모델을 둘러봅니다.",recent:"전에 찾은 것",contextFailed:"다운로드 폴더와 설정을 불러오지 못했습니다.",tryAgain:"다시 시도",working:"처리 중…",searching:"찾는 중…",found:"찾은 모델 {count}개",newest:"새로 올라온 모델 {count}개",hidden:"가진 모델 {count}개 숨김",more:"내리면 더 나옵니다",baseMore:"외 {count}개",inLibrary:"가지고 있음",inMyLibrary:"내 라이브러리에 있음",filtered:"콘텐츠 등급 설정으로 숨김",unrated:"콘텐츠 등급 정보 없음",noPreview:"미리보기 없음",nothing:"맞는 모델이 없습니다.",loosen:"다른 이름으로 찾거나 위의 조건을 풀어 보세요.",larger:"크게 보기",metadataOnly:"Civitai 웹사이트에서 불러온 정보입니다. 파일이 확인되지 않아 여기서는 받을 수 없습니다.",fileInLibrary:"라이브러리에 있음",verified:"SHA256 확인됨",noHash:"확인용 SHA256 없음 — 받을 수 없음",openMine:"내 것 열기",copyHash:"SHA256 복사",noFiles:"이 버전에는 받을 파일이 없습니다.",checkAgain:"내 라이브러리 다시 확인",openOwned:"내 라이브러리에서 열기",noFile:"받을 파일 없음",notYet:"아직 받을 수 없음",download:"받기",onCivitai:"Civitai에서 보기",close:"닫기",model:"모델",version:"버전",published:"게시",availability:"공개 상태",addCreator:"이 제작자를 피드에 추가",creatorPage:"제작자 페이지",pictures:"이 모델로 만든 그림",picture:"그림",pictureBy:"이 그림을 만든 사람",addFeed:"피드에 추가",pictureOn:"Civitai의 이 그림",haveIt:"보유",triggers:"부르는 낱말 · 누르면 복사",makePicture:"이 낱말로 그림 만들기",fileTo:"받을 파일",whereTo:"받을 곳",about:"이 버전 설명",less:"줄이기",readAll:"전부 읽기",details:"모델 상세",preview:"미리보기",gateTitle:"먼저 어떤 등급의 콘텐츠를 볼지 고르세요.",gateText:"고른 등급은 검색, 큐레이트, 이미지 컬렉션에 함께 적용됩니다.",chooseRatings:"콘텐츠 등급 고르기",showing:"보는 등급",ratingsTitle:"표시할 콘텐츠 등급 고르기",baseModel:"기반 모델",anyBase:"기반 모델 아무거나",baseModels:"기반 모델 목록",anyCreator:"만든 사람 아무나",creator:"제작자",baseOf:"기반 모델 {all}개 가운데 {count}개",baseAll:"기반 모델 {all}개 · 치면 추려집니다",baseAny:"아무거나",baseNone:"그 이름의 기반 모델이 없습니다. Enter를 누르면 친 글자 그대로 찾습니다.",copied:"복사됨",copyHashFailed:"해시를 복사하지 못했습니다. 텍스트를 선택해 직접 복사하세요.",copyFailed:"복사하지 못했습니다. 트리거 단어를 선택해 직접 복사하세요."}});var a=(r,e)=>_("civitaiSearch."+r,e);function P(r){let e=r.trim();return/^https?:\/\//i.test(e)?"link":/^urn:air:/i.test(e)?"air":/^model:\d+$/i.test(e)?"model":/^version:\d+$/i.test(e)?"version":/^[a-f0-9]{8,64}$/i.test(e)?"hash":"name"}var D="awiw.civitai.search.recent";function we(r,e){let t=String(e||"").trim();return!t||t.length>240||/[?&](?:token|key|auth|api_key)=/i.test(t)||/^[a-z]:[\\/]/i.test(t)?null:[t,...r.filter(i=>i!==t)].slice(0,6)}function ye(r){try{let e=JSON.parse(r||"[]");return Array.isArray(e)?e.filter(t=>typeof t=="string"&&t.length>0&&t.length<=240).slice(0,6):[]}catch{return[]}}var m=r=>r?.type==="video"?r.posterUrl||r.previewUrl:r?.previewUrl,y=r=>!!(r?.ownedIds?.length||r?.ownedCopies?.length),$=r=>(r?.files||[]).some(y),k=r=>r.versions?.length?r.versions:[r];function xe(r){let e=new Map;for(let t of r){let i=t.modelId||t.id;e.set(i,[...e.get(i)||[],t])}return[...e].map(([t,i])=>({id:t,versions:i}))}var W=r=>r?.ownedCopies||r?.ownedIds?.map(e=>({id:e,path:""}));function j(r,e){let t=r?.files||[];return t.find(i=>i.id===e)||t.find(i=>i.hashes?.SHA256&&!y(i))||t.find(y)||t[0]||null}function $e(r){let e=Number(r?.sizeKB)*1024;if(!Number.isFinite(e)||e<=0)return"";let t=e>=1024**3?"GB":e>=1024**2?"MB":"KB",i=e/(t==="GB"?1024**3:t==="MB"?1024**2:1024);return(i>=100?i.toFixed(0):i.toFixed(1).replace(/\.0$/,""))+" "+t}function I(r){let e=Number(r?.width)/Number(r?.height);return Number.isFinite(e)&&e>0?Math.min(1.8,Math.max(.56,e)):.72}var Q=r=>String(r||"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");function ke(r,e){let t=[...new Set(r.map(i=>i.baseModel).filter(Boolean))];return t.length>2?t.slice(0,2).join(" · ")+" "+e(t.length-2):t.join(" · ")}var U=18,Re=54,K=r=>r<=1100?28:56,Se=r=>Math.max(210,Math.min(520,r*.34));function Ce(r,e,t,i){let o=[],n=[],l=0;r.forEach((h,u)=>{n.push(u),l+=h*i+U,l>e&&(o.push(n),n=[],l=0)}),n.length&&o.push(n);let d=[],v=0;return o.forEach((h,u)=>{let f=h.reduce((q,z)=>q+r[z],0),b=(e-U*(h.length-1))/f,x=t;u===o.length-1&&b>i*1.15&&(b=i);for(let q of h){let z=r[q]*b;d[q]={x,y:v,w:z,h:b},x+=z+U}v+=b+Re+26}),{places:d,height:v}}function qe(r,e,t,i){let o=r.height-e-70,n=r.width*.5-t-30,l=o,d=l*i;return d>n&&(d=n,l=d/i),{x:t+(n-d)/2,y:e+(o-l)/2,w:d,h:l}}var ze=r=>r>13?Math.max(.36,13/r).toFixed(3):"";function Me(r,e){let t=e.trim().toLowerCase(),i=r.find(o=>o.toLowerCase()===t);return{chosen:i||"",narrowed:!!(t&&!i),list:!t||i?[...r]:r.filter(o=>o.toLowerCase().includes(t))}}var w=(r,e,t,i="",o={})=>c`<button type="button" class="sv-tool" ?disabled=${!!o.disabled} title=${o.title??p} @click=${()=>r.act(t,i,o.creator)}>${e}</button>`,Y=(r,e)=>c`<a class="sv-tool" href=${r} target="_blank" rel="noopener noreferrer">${e} ↗</a>`;function Ae(r){let{version:e}=r,t=j(e,r.fileId);if(e.metadataOnly===!0)return c`<p class="sv-note">${a("metadataOnly")}</p>`;let i=he(e.files);return c`${i.length?i.map(o=>c`<section data-file-group=${o.id}><h4>${o.label}<span>${o.files.length}</span></h4>${o.note?c`<p class="group-note">${o.note}</p>`:p}${o.files.map(n=>He(r,n,t))}</section>`):c`<p class="sv-note">${a("noFiles")}</p>`}<p class="sv-note">${w(r,a("checkAgain"),"presence","",{disabled:r.busy})}</p>`}function He(r,e,t){let i=W(e),o=e.hashes?.SHA256,n=y(e),l=!o&&!n,d=pe(e),v=[d.title,d.details,n?a("fileInLibrary"):o?a("verified"):a("noHash")].filter(Boolean).join(" · ");return c`<div class="sv-file${t?.id===e.id?" is-on":""}${l?" is-locked":""}"><label><input type="radio" name="file" value=${e.id} .checked=${t?.id===e.id}
      ?disabled=${r.busy||l} @change=${()=>r.act("file",e.id)}><span><strong title=${e.name??""}>${e.name}</strong><small>${v}</small></span></label>
    <span class="sv-file-tools">${i?.length?i.map((h,u)=>w(r,a("openMine")+(i.length>1?" "+(u+1):"")+" ↗","owned",h.id,{title:h.path||""})):p}${o?w(r,a("copyHash"),"copy-hash",e.id,{disabled:r.busy}):p}</span></div>`}function Fe(r){let{version:e}=r,t=j(e,r.fileId),i=W(t),o=y(t),n=e.metadataOnly===!0,l=!!(t?.hashes?.SHA256&&r.contextReady&&!n),d=$e(t),v=o?a("openOwned"):n||!t?a("noFile"):t.hashes?.SHA256?`${a("download")}${d?" · "+d:""}`:a("notYet");return c`<footer class="sv-go"><button type="button" class="sv-pill" ?disabled=${r.busy||!o&&!l}
      @click=${()=>r.act(o?"owned":"download",o?i?.[0]?.id||"":t?.id||"")}>${v}</button>${Y(M(`https://civitai.com/models/${e.modelId}?modelVersionId=${e.id}`,r.domain),a("onCivitai"))}${w(r,c`${a("close")}<kbd>Esc</kbd>`,"back")}</footer>`}function Te(r){let{version:e}=r,t=e.images||[],i=t[r.mediaIndex]||t[0],o=String(e.creator||"").trim(),n=String(i?.username||"").trim(),l=[[a("model"),e.modelId],[a("version"),e.id],[a("published"),e.publishedAt?.slice(0,10)],["AIR",e.air],[a("availability"),e.availability]].filter(h=>h[1]),d=String(e.description||"").trim(),v=Number(i?.id);return c`<div class="sv-model-scroll"><h2>${e.modelName||e.name}</h2>
    <p class="sv-who">${[o?"@"+o:"Civitai",e.type,e.baseModel].filter(Boolean).join(" · ")}${$(e)?c` · <b>${a("inMyLibrary")}</b>`:p}</p>
    ${o?c`<p class="sv-links">${w(r,"+ "+a("addCreator"),"creator-feed","",{creator:o})}${Y(M(`https://civitai.com/user/${encodeURIComponent(o)}`,r.domain),a("creatorPage"))}</p>`:p}
    <h3>${a("version")}</h3><div class="sv-vers">${r.versions.map(h=>c`<button type="button" aria-pressed=${String(h.id===e.id)} ?disabled=${r.busy}
      @click=${()=>r.act("version",h.id)}>${h.name}${h.baseModel&&!Q(h.name).includes(Q(h.baseModel))?c`<em>${h.baseModel}</em>`:p}${$(h)?c`<small>${a("haveIt")}</small>`:p}</button>`)}</div>
    ${t.length>1?c`<h3>${a("pictures")} · ${r.mediaIndex+1} / ${t.length}</h3><div class="sv-samples">${t.map((h,u)=>c`<button type="button"
      aria-pressed=${String(r.mediaIndex===u)} aria-label=${`${a("picture")} ${u+1}`} @click=${()=>r.act("media",u)}>${m(h)?c`<img src=${m(h)} alt="" loading="lazy">`:p}${h.type==="video"?c`<i>▶</i>`:p}</button>`)}</div>`:p}
    ${n||i?.id?c`<p class="sv-links sv-by">${n?c`<span>${a("pictureBy")} @${n}</span>${w(r,"+ "+a("addFeed"),"creator-feed","",{creator:n})}`:p}${Number.isSafeInteger(v)&&v>0?Y(M(`https://civitai.com/images/${v}`,r.domain),a("pictureOn")):p}</p>`:p}
    ${e.triggerWords?.length?c`<h3>${a("triggers")}</h3><div class="sv-trig">${e.triggerWords.map((h,u)=>c`<button type="button" @click=${()=>r.act("copy-trigger",u)}>${h}</button>`)}</div>
      <p class="sv-links">${w(r,a("makePicture"),"triggers")}</p>`:p}
    <h3>${a("fileTo")}</h3><div class="sv-files">${Ae(r)}</div>
    ${e.metadataOnly?p:c`<h3>${a("whereTo")}</h3><div class="sv-dest"><awiw-folder-field .value=${r.destination} .choose=${r.chooseFolder} .shortcuts=${r.sources}
      placeholder=${g("automatic")} pick-title=${g("chooseFolder")} browse-label=${g("browse")} clear-label=${g("useDefault")}
      ?disabled=${!r.contextReady||r.busy} @awiw-input=${h=>r.act("destination",h.detail.value)}></awiw-folder-field>
      <small>${g("destinationHelp")}</small>${w(r,g("folderSettings"),"download-settings","",{disabled:r.busy})}</div>`}
    ${d?c`<h3>${a("about")}</h3><p class="sv-about${r.descOpen?" is-open":""}">${d}</p>${d.length>260?c`<p class="sv-links">${w(r,r.descOpen?a("less"):a("readAll"),"desc")}</p>`:p}`:p}
    <p class="sv-facts">${l.map(([h,u])=>c`<span>${h} <b>${u}</b></span>`)}</p></div>${Fe(r)}`}var Ee=Z`
  :host { display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; }
  button, input { margin: 0; font: inherit; color: inherit; }
  .sv {
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-civitai-page); color: var(--color-ink); container-type: size; isolation: isolate;
    --sv-pad: 56px; --sv-q: var(--font-size-44); --sv-ease: cubic-bezier(.2, .8, .2, 1); font-size: var(--font-size-14); line-height: 1.5;
  }
  .sv[data-idle=true] { --sv-q: var(--font-size-search-query); }
  b { font-weight: var(--weight-regular); }
  kbd { margin-left: 8px; font: inherit; font-size: var(--font-size-11); opacity: .5; }

  /* The lamp: a beam from above and a pool of light on the floor. Gradients only, never a blur filter. */
  .sv-lamp { position: absolute; inset: 0; opacity: 0; pointer-events: none; transition: opacity .6s; }
  .sv-lamp i { position: absolute; display: block; }
  .sv-beam {
    left: 50%; top: -6cqh; width: min(1700px, 150cqw); height: 62cqh; transform: translateX(-50%); transform-origin: 50% 0;
    background: var(--beam-search); animation: sv-sway 9s ease-in-out infinite alternate;
  }
  .sv-pool {
    left: 50%; top: calc(38cqh + 46px); width: min(1700px, 150cqw); height: 230px; margin-left: calc(min(1700px, 150cqw) / -2);
    border-radius: 50%; background: var(--pool-search); transition: opacity .5s;
  }
  .sv-pool::after {
    content: ''; position: absolute; inset: 0; border-radius: 50%; opacity: 0; transition: opacity .5s;
    background: radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 24%, transparent), color-mix(in srgb, var(--color-accent) 7%, transparent) 55%, transparent);
  }
  @keyframes sv-sway { from { transform: translateX(-50%) rotate(-1.6deg); } to { transform: translateX(-50%) rotate(1.6deg); } }
  .sv[data-idle=true] .sv-lamp { opacity: .85; }
  .sv[data-idle=true]:focus-within .sv-lamp { opacity: 1; }
  .sv[data-idle=true][data-typing=true] .sv-pool::after { opacity: 1; }
  .sv:not([data-idle=true]) .sv-beam, .sv[data-dialog=true] .sv-beam { animation-play-state: paused; }

  /* The search line and the words under it. */
  .sv-head {
    position: relative; order: -1; flex: none; margin: 0; padding: 36px var(--sv-pad) 0 var(--sv-left, var(--sv-pad));
    transition: transform .75s var(--sv-ease); pointer-events: none;
  }
  .sv-head > * { pointer-events: auto; }
  .sv[data-idle=true] .sv-head {
    transform: translate(max(0px, calc(50cqw - var(--sv-left, var(--sv-pad)) - min(620px, 44cqw))), calc(38cqh - 36px - 20px - var(--sv-q)));
  }
  .sv-eyebrow { display: block; margin-bottom: 6px; font-size: var(--font-size-13); color: var(--color-ink-muted); letter-spacing: .02em; }
  .sv-q {
    display: block; width: min(62%, 1100px); height: calc(var(--sv-q) * 1.22); padding: 0; border: 0; border-radius: 0; background: none;
    outline: 0; box-shadow: none; color: var(--color-ink); font-size: var(--sv-q); font-weight: var(--weight-bold); letter-spacing: -.025em;
    line-height: 1.2; caret-color: var(--color-accent);
    transition: font-size .75s var(--sv-ease), height .75s var(--sv-ease), width .75s var(--sv-ease);
  }
  .sv-q::placeholder { color: color-mix(in srgb, var(--color-ink) 34%, transparent); opacity: 1; }
  .sv[data-idle=true] .sv-q { width: min(1240px, 88cqw); letter-spacing: -.035em; -webkit-box-reflect: var(--reflect-search-query); }
  .sv-words { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 34px; margin-top: 14px; transition: margin .75s var(--sv-ease); }
  .sv[data-idle=true] .sv-words { margin-top: calc(var(--sv-q) * .9); }
  .sv-group { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px 20px; }
  .sv[data-idle=true] .sv-more { display: none; }
  .sv-tool, .sv-word, .sv-tile, .sv-veil, .sv-vers button, .sv-samples button, .sv-trig button, .sv-big > button {
    min-width: 0; min-height: 0; height: auto; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; font-weight: var(--weight-regular);
  }
  .sv-word { color: var(--color-ink-muted); font-size: var(--font-size-14); cursor: pointer; transition: color .15s; }
  .sv[data-idle=true] .sv-word { font-size: var(--font-size-16); }
  .sv-word:hover { color: var(--color-ink); }
  .sv-word[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .sv-field {
    width: 178px; height: 34px; padding: 0 14px; border: 0; border-radius: var(--radius-12); outline: 0; box-shadow: none;
    background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font-size: var(--font-size-13); transition: background .15s;
  }
  .sv-field:is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
  .sv-field::placeholder { color: var(--color-ink-muted); opacity: 1; }
  .sv-help { display: none; margin: 26px 0 0; font-size: var(--font-size-search-text); line-height: 1.9; color: color-mix(in srgb, var(--color-ink-muted) 86%, transparent); }
  .sv[data-idle=true] .sv-help { display: block; }
  .sv-help > span { display: block; }
  .sv-help b { color: color-mix(in srgb, var(--color-ink) 78%, transparent); }
  .sv-seen { color: var(--color-accent); }
  .sv-help .sv-recent { display: flex; flex-wrap: wrap; align-items: center; gap: 0 20px; margin-top: 14px; }
  .sv-recent .sv-tool { display: inline-block; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 32px; }
  .sv-tool {
    display: inline-flex; align-items: center; min-height: 32px; color: var(--color-ink-muted); font-size: var(--font-size-14);
    text-decoration: none; cursor: pointer; transition: color .15s;
  }
  .sv-tool:hover:not(:disabled) { color: var(--color-accent); }
  .sv-tool:disabled { opacity: .4; cursor: default; }
  .sv-ratings { position: absolute; right: var(--sv-pad); top: 30px; }
  .sv-state {
    position: absolute; right: var(--sv-pad); top: 70px; display: flex; align-items: center; gap: 16px; max-width: 36%; margin: 0;
    font-size: var(--font-size-14); color: var(--color-ink-muted); text-align: right; transition: opacity .4s;
  }
  .sv[data-idle=true] .sv-state { opacity: 0; pointer-events: none; }
  .sv-warn { color: var(--color-progress); }

  .sv-base { position: relative; display: inline-flex; }
  .sv-bases {
    position: absolute; left: -18px; top: calc(100% + 12px); width: min(900px, calc(100cqw - var(--sv-pad) * 2)); max-height: min(430px, 52cqh);
    padding: 18px 22px 20px; border-radius: var(--radius-16); background: var(--color-raised-1); box-shadow: var(--shadow-search-board);
    overflow: hidden auto; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
    animation: sv-bases-in .28s var(--sv-ease);
  }
  @keyframes sv-bases-in { from { opacity: 0; transform: translateY(-10px); } }
  .sv-bases > small { display: block; margin-bottom: 10px; font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .sv-bases > em { display: block; font-style: normal; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-ink-muted); }
  .sv-bases-words { display: flex; flex-wrap: wrap; gap: 2px 22px; }
  .sv-bases .sv-word { font-size: var(--font-size-search-text); line-height: 30px; color: color-mix(in srgb, var(--color-ink) 66%, transparent); white-space: nowrap; }
  .sv-bases .sv-word:hover { color: var(--color-accent); }
  .sv-bases .sv-word[aria-pressed=true] { color: var(--color-ink); }
  @media (max-width: 1100px) { .sv-bases { left: 0; width: min(760px, calc(100cqw - var(--sv-pad) * 2 - 320px)); } }

  /* The wall: every result at once, in rows that fill the width. */
  .sv-wall {
    position: relative; flex: 1 1 0; min-height: 0; margin-top: 26px; overflow: hidden auto; overscroll-behavior: contain;
    scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
    transition: opacity .5s .1s, transform .75s var(--sv-ease);
  }
  .sv[data-idle=true] .sv-wall { opacity: 0; transform: translateY(70px); pointer-events: none; transition-delay: 0s; }
  .sv-inner { position: relative; min-height: 100%; }
  .sv-tile {
    position: absolute; left: 0; top: 0; color: var(--color-ink); text-align: left; cursor: pointer;
    transition: transform .55s var(--sv-ease), width .55s var(--sv-ease), height .55s var(--sv-ease), opacity .35s;
    animation: sv-rise .6s var(--sv-ease) both;
  }
  @keyframes sv-rise { from { opacity: 0; translate: 0 26px; } }
  .sv-ph {
    position: absolute; inset: 0 0 54px; display: block; overflow: hidden; border-radius: var(--radius-search-picture);
    background: var(--color-raised-1); box-shadow: var(--shadow-search-tile); transition: box-shadow .25s;
  }
  .sv-tile:hover .sv-ph { box-shadow: var(--shadow-search-tile-hover); }
  .sv-ph > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .5s; -webkit-user-drag: none; }
  .sv-ph > img.on { opacity: 1; }
  .sv-nopic {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 14px; text-align: center;
    font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-muted);
  }
  .sv-bars { position: absolute; left: 10px; right: 10px; bottom: 10px; display: flex; gap: 4px; }
  .sv-bars i { flex: 1; height: 2px; border-radius: var(--radius-4); background: var(--color-search-bar); }
  .sv-bars i.on { background: var(--color-search-light); }
  .sv-tile > strong {
    position: absolute; left: 0; right: 0; bottom: 22px; font-size: var(--font-size-search-text); font-weight: var(--weight-medium); line-height: 1.3;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sv-tile > small {
    position: absolute; left: 0; right: 0; bottom: 2px; font-size: var(--font-size-12); line-height: 1.3; color: var(--color-ink-muted);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .sv-tile > small b { color: var(--color-accent); }
  .sv-none { margin: 8cqh var(--sv-pad) 0 var(--sv-left, var(--sv-pad)); font-size: var(--font-size-16); line-height: 1.7; color: var(--color-ink-muted); }
  .sv-none strong { display: block; font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.015em; color: var(--color-ink); }

  /* A model opens where it stands: its picture grows, the wall falls back into the dark, its details stand beside it. */
  .sv[data-open=true] .sv-wall { overflow: hidden; }
  .sv[data-open=true] .sv-tile { opacity: .06; pointer-events: none; }
  .sv[data-open=true] .sv-tile.is-sel { opacity: 0; }
  .sv-veil { position: absolute; inset: 0; display: none; cursor: default; }
  .sv[data-open=true] .sv-veil { display: block; }
  .sv-big {
    position: absolute; left: 0; top: 0; margin: 0; overflow: hidden; border-radius: var(--radius-search-picture); background: var(--color-raised-1);
    box-shadow: var(--shadow-search-big); will-change: transform;
    transition: transform .55s var(--sv-ease), width .55s var(--sv-ease), height .55s var(--sv-ease), opacity .3s;
  }
  .sv-big.is-leaving { opacity: 0; transition-delay: 0s, 0s, 0s, .2s; }
  .sv-big > button { display: block; width: 100%; height: 100%; cursor: zoom-in; }
  .sv-big :is(img, video) { display: block; width: 100%; height: 100%; object-fit: cover; }
  .sv-big video { object-fit: contain; background: var(--color-search-video); }
  .sv-model {
    position: absolute; left: 52%; right: var(--sv-pad); top: var(--sv-top, 200px); bottom: 0; display: flex; flex-direction: column;
    max-width: 660px; opacity: 0; transform: translateX(30px); pointer-events: none; transition: opacity .35s, transform .5s var(--sv-ease);
  }
  .sv[data-open=true] .sv-model { opacity: 1; transform: none; pointer-events: auto; transition-delay: .12s; }
  .sv-model-scroll {
    flex: 1 1 0; min-height: 0; overflow: hidden auto; padding: 0 18px 30px 0; scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
  }
  h2 { margin: 0; font-size: var(--font-size-36); font-weight: var(--weight-bold); letter-spacing: -.015em; line-height: 1.15; overflow-wrap: anywhere; }
  h3 { margin: 28px 0 8px; font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
  .sv-who { margin: 8px 0 0; font-size: var(--font-size-search-text); color: color-mix(in srgb, var(--color-ink) 72%, transparent); }
  .sv-who b, .sv-vers small { color: var(--color-accent); }
  .sv-links { display: flex; flex-wrap: wrap; align-items: center; gap: 0 22px; margin: 4px 0 0; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .sv-links .sv-tool { color: var(--color-accent); }
  .sv-links .sv-tool:hover:not(:disabled) { color: var(--color-ink); }
  .sv-vers { display: flex; flex-wrap: wrap; gap: 4px 22px; max-height: 112px; overflow: hidden auto; scrollbar-width: thin; }
  .sv-vers button {
    color: color-mix(in srgb, var(--color-ink) 42%, transparent); font-size: var(--font-size-18); line-height: 1.5; cursor: pointer; transition: color .15s;
  }
  .sv-vers button:hover:not(:disabled) { color: var(--color-ink); }
  .sv-vers button[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .sv-vers small { margin-left: 6px; font-size: var(--font-size-11); font-weight: var(--weight-regular); }
  .sv-vers em { margin-left: 7px; font-style: normal; font-size: var(--font-size-12); font-weight: var(--weight-regular); color: color-mix(in srgb, var(--color-ink) 46%, transparent); }
  .sv-vers button[aria-pressed=true] em { color: var(--color-accent); }
  .sv-samples { display: flex; flex-wrap: wrap; gap: 8px; max-height: 184px; overflow: hidden auto; scrollbar-width: thin; }
  .sv-samples button {
    position: relative; width: 64px; height: 84px; border-radius: var(--radius-4); overflow: hidden; background: var(--color-raised-1);
    opacity: .45; cursor: pointer; transition: opacity .2s;
  }
  .sv-samples button:hover, .sv-samples button[aria-pressed=true] { opacity: 1; }
  .sv-samples img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .sv-samples i { position: absolute; right: 5px; bottom: 4px; font-style: normal; font-size: var(--font-size-10); color: var(--color-search-light); text-shadow: 0 1px 4px var(--color-search-video); }
  .sv-by { margin-top: 10px; }
  .sv-trig { display: flex; flex-wrap: wrap; gap: 2px 18px; max-height: 132px; overflow: hidden auto; scrollbar-width: thin; }
  .sv-trig button {
    color: color-mix(in srgb, var(--color-ink) 82%, transparent); font-size: var(--font-size-search-text); line-height: 1.7; text-align: left; cursor: copy; transition: color .15s;
  }
  .sv-trig button:hover { color: var(--color-accent); }
  .sv-note { margin: 6px 0 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
  .sv-files section { margin: 0; }
  .sv-files section + section { margin-top: 20px; }
  .sv-files h4 {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 10px 0 2px;
    font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-muted);
  }
  .sv-files section:only-of-type h4 { display: none; }
  .sv-files h4 span { margin-left: 6px; font-size: var(--font-size-11); opacity: .6; }
  .sv-files .group-note { margin: 0 0 4px; font-size: var(--font-size-12); line-height: 1.6; color: var(--color-ink-muted); }
  .sv-file { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 5px 0; }
  .sv-file label { display: flex; align-items: flex-start; gap: 12px; min-width: 0; cursor: pointer; }
  .sv-file input { flex: none; width: 16px; height: 16px; margin: 4px 0 0; accent-color: var(--color-accent); }
  .sv-file label > span { min-width: 0; }
  .sv-file strong { display: block; font-size: var(--font-size-search-text); font-weight: var(--weight-regular); color: color-mix(in srgb, var(--color-ink) 62%, transparent); overflow-wrap: anywhere; }
  .sv-file.is-on strong { color: var(--color-ink); font-weight: var(--weight-medium); }
  .sv-file small { display: block; font-size: var(--font-size-search-file); line-height: 1.5; color: var(--color-ink-muted); }
  .sv-file.is-locked label { cursor: default; opacity: .55; }
  .sv-file-tools { display: flex; flex: none; gap: 16px; }
  .sv-file-tools .sv-tool { font-size: var(--font-size-13); white-space: nowrap; }
  .sv-dest { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 20px; }
  .sv-dest awiw-folder-field { flex: 1 1 100%; display: block; }
  .sv-dest small { order: 9; flex: 1 1 0; min-width: 0; font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-muted); }
  .sv-dest .sv-tool { min-height: 30px; color: var(--color-accent); }
  .sv-dest .sv-tool:hover:not(:disabled) { color: var(--color-ink); }
  .sv-about {
    margin: 0; font-size: var(--font-size-14); line-height: 1.7; color: color-mix(in srgb, var(--color-ink) 62%, transparent); white-space: pre-line;
    overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden;
  }
  .sv-about.is-open { display: block; }
  .sv-facts { display: flex; flex-wrap: wrap; gap: 2px 20px; margin: 30px 0 0; font-size: var(--font-size-12); color: color-mix(in srgb, var(--color-ink-muted) 80%, transparent); }
  .sv-facts span { overflow-wrap: anywhere; min-width: 0; }
  .sv-facts b { color: var(--color-ink-muted); user-select: text; }
  .sv-go { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 26px; padding: 18px 0 30px; }
  .sv-go .sv-tool:last-child { margin-left: auto; }
  .sv-pill {
    display: inline-flex; align-items: center; justify-content: center; height: 46px; min-height: 46px; padding: 0 30px; border: 0; border-radius: var(--radius-pill);
    background: var(--color-accent); color: var(--color-on-accent); font-size: var(--font-size-search-text); font-weight: var(--weight-medium); cursor: pointer;
    transition: background .15s, opacity .15s;
  }
  .sv-pill:hover:not(:disabled) { background: color-mix(in srgb, var(--color-accent) 86%, var(--color-search-light)); }
  .sv-pill:disabled { opacity: .4; cursor: default; }
  .sv :is(.sv-tool, .sv-word, .sv-tile, .sv-pill, .sv-field, .sv-vers button, .sv-samples button, .sv-trig button, .sv-big > button):focus-visible {
    outline: 2px solid var(--color-accent); outline-offset: 4px; border-radius: var(--radius-4);
  }

  /* Before ratings are chosen. */
  .sv-gate { align-items: flex-start; justify-content: center; padding: 0 var(--sv-pad); }
  .sv-gate > div { max-width: 760px; }
  .sv-gate h2 { font-size: var(--font-size-44); letter-spacing: -.02em; }
  .sv-gate p { margin: 14px 0 10px; font-size: var(--font-size-16); line-height: 1.7; color: var(--color-ink-muted); }
  .sv-gate .sv-tool { color: var(--color-accent); font-size: var(--font-size-16); }

  /* The picture at full size: the whole screen, click anywhere to leave. */
  .sv-preview { position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: none; overflow: hidden; }
  .sv-preview::backdrop { background: transparent; }
  .sv-preview > button { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; padding: 3vh 3vw; border: 0; background: none; cursor: zoom-out; }
  .sv-preview img { max-width: 94vw; max-height: 94dvh; border-radius: var(--radius-search-picture); object-fit: contain; }

  /* The download review on the full-screen sheet the Civitai screens open over the page. */
  .sv-sheet {
    position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0 0 56px; border: 0; border-radius: 0;
    background: var(--color-civitai-sheet); -webkit-backdrop-filter: blur(34px) saturate(1.15); backdrop-filter: blur(34px) saturate(1.15); box-shadow: none;
    color: var(--color-ink); overflow: hidden auto; scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
  }
  .sv-sheet[open] { display: block; animation: sv-sheet-in .32s ease; }
  .sv-sheet::backdrop { background: transparent; }
  @keyframes sv-sheet-in { from { opacity: 0; } }
  .sv-sheet > awiw-civitai-download-review { width: min(820px, calc(100% - 64px)); margin: 0 auto; padding: 11vh 0 0; animation: sv-sheet-rise .45s var(--sv-ease); }
  @keyframes sv-sheet-rise { from { opacity: 0; transform: translateY(18px); } }

  @media (max-width: 1100px) { .sv { --sv-pad: 28px; } .sv-model { left: 50%; } .sv-model h2 { font-size: var(--font-size-28); } .sv-state { max-width: 44%; } }
  @media (max-height: 760px) { .sv-head { padding-top: 24px; } .sv-ratings { top: 18px; } .sv-state { top: 54px; } .sv-wall { margin-top: 18px; } }

  /* The app's "reduce motion": nothing moves or fades (the old page-wide rule, src/styles.css:173-174). */
  :host-context([data-motion=reduced]) *, :host-context([data-motion=reduced]) *::before, :host-context([data-motion=reduced]) *::after { animation: none; transition: none; }
`;var O=(r,e)=>{r.style.width=e.w+"px",r.style.height=e.h+"px",r.style.transform=`translate(${e.x}px,${e.y}px)`},Ie=r=>r.currentCSSZoom||1,L=class{#i;#s=null;#r;root;host;find;closed;constructor(e,t,i,o){this.root=e,this.host=t,this.find=i,this.closed=o}#e=e=>this.root.querySelector(e);left(){let e=this.#e(".sv"),t=this.host.ownerDocument.querySelector("#sidebar .sidebar-dock"),i=e?Ie(e):1,o=K(e?.clientWidth||1920);if(!e||!t)return o;let n=t.getBoundingClientRect(),l=e.getBoundingClientRect();return Math.max(o,n.width?Math.ceil((n.right-l.left)/i+10):0)}layout(e){let t=this.#e(".sv-wall"),i=this.#e(".sv-inner"),o=this.#e(".sv");if(!t||!i||!o)return;let n=[...i.querySelectorAll(".sv-tile")],l=this.left(),d=t.clientWidth-l-K(o.clientWidth);if(d<=0)return;let{places:v,height:h}=Ce(n.map(f=>Number(f.dataset.r)||.72),d,l,Se(t.clientHeight)),u=[];if(n.forEach((f,b)=>{f.dataset.placed||(f.dataset.placed="1",f.style.transition="none",u.push(f));let x=v[b];f.style.width=x.w+"px",f.style.height=x.h+54+"px",f.style.transform=`translate(${x.x}px,${x.y}px)`}),u.length){i.offsetWidth;for(let f of u)f.style.transition=""}i.style.height=n.length?h+140+"px":"",o.style.setProperty("--sv-left",l+"px"),o.style.setProperty("--sv-top",t.offsetTop+"px"),this.placeBig(e)}#o(e,t){let i=this.#e(".sv"),o=this.#e(".sv-wall"),n=e.images||[];return qe({width:i.clientWidth,height:i.clientHeight},o.offsetTop+6,this.left(),I(n[t]||n[0]))}#a(){let e=this.#e(".sv"),t=this.#e(".sv-tile.is-sel .sv-ph");if(!e||!t)return null;let i=t.getBoundingClientRect(),o=e.getBoundingClientRect(),n=Ie(e);return{x:(i.left-o.left)/n,y:(i.top-o.top)/n,w:i.width/n,h:i.height/n}}#t=null;placeBig(e){let t=this.#e(".sv-big");t&&!t.hidden&&e&&this.#t&&O(t,this.#o(this.#t.version,this.#t.mediaIndex))}paintBig(e){let t=this.#e(".sv-big");if(!t)return;if(clearTimeout(this.#r),!e){if(this.#t=null,t.hidden)return;let o=this.#a();t.classList.add("is-leaving"),o&&O(t,o),this.#r=setTimeout(()=>{t.hidden=!0,t.classList.remove("is-leaving"),this.closed()},o?460:200);return}this.#t=e;let i=t.hidden;if(t.classList.remove("is-leaving"),i){let o=this.#a();t.hidden=!1,o&&(t.style.transition="none",O(t,o),t.offsetWidth,t.style.transition="")}O(t,this.#o(e.version,e.mediaIndex))}#n(e,t){let i=[...e.querySelectorAll(".sv-ph>img")];if(i.length<2)return;let o=i.find(l=>l.classList.contains("on"))||i[0],n=i.find(l=>l!==o);o.getAttribute("src")!==t&&(n.onload=()=>{n.classList.add("on"),o.classList.remove("on")},n.src=t)}get hovered(){return this.#s}stopHover(){clearInterval(this.#i),this.#i=void 0;let e=this.#s;if(e?.isConnected){let t=this.find(e.dataset.value||"")?.images?.find(i=>m(i));t&&this.#n(e,m(t)),e.querySelector(".sv-bars")?.remove()}this.#s=null}startHover(e,t){if(this.stopHover(),!e||t)return;this.#s=e;let i=(this.find(e.dataset.value||"")?.images||[]).map(m).filter(l=>!!l).slice(0,6);if(i.length<2)return;let o=e.ownerDocument.createElement("span");o.className="sv-bars";for(let l of i.keys())o.append(Object.assign(e.ownerDocument.createElement("i"),{className:l?"":"on"}));e.querySelector(".sv-ph").append(o);let n=0;this.#i=setInterval(()=>{n=(n+1)%i.length,this.#n(e,i[n]),[...o.children].forEach((l,d)=>l.classList.toggle("on",d===n))},1100)}stop(){this.stopHover(),clearTimeout(this.#r)}};var Be=[["","type-all"],["Checkpoint","Checkpoint"],["LORA","LoRA"],["LoCon","LyCORIS"],["TextualInversion","Embedding"],["VAE","VAE"],["Controlnet","ControlNet"],["Upscaler","Upscaler"],["Other","type-other"]],Oe=[["Newest","sort-newest"],["Most Downloaded","sort-downloads"],["Highest Rated","sort-rated"]],s={q:"",type:"",creator:"",sort:"",baseModel:"",hideOwned:!1,submitted:null,searched:!1,started:!1,detail:!1,descOpen:!1,items:[],versions:[],version:null,cursor:null,mediaIndex:0,fileId:0,error:"",pendingSearch:!1,pendingResubmit:!1,ratingKey:"",ratings:null,download:new ce},S=class extends ee{static styles=[te,Ee];busy=!1;contextLoading=!1;contextReady=!1;contextError="";queued=!1;recent=[];catalog=[];baseOpen=!1;domain=B.get();previewUrl="";generation=0;abort=new AbortController;searchQuery=null;typeTimer;stops=[];wall=null;end=null;sizeWatch=null;wallKey=0;wallIds=[];bigShown=null;resetResults=!1;resetDetail=!1;readied=!1;onKey=e=>{if(!(e.key!=="Escape"||e.defaultPrevented||!this.isConnected)&&!(e.composedPath().some(t=>t instanceof HTMLDialogElement)||document.querySelector("dialog[open]"))){if(this.baseOpen){e.preventDefault(),this.baseOpen=!1,this.requestUpdate();return}if(s.detail){e.preventDefault(),this.closeModel();return}if(s.started||s.q){e.preventDefault(),s.q="";let t=this.query();t&&(t.value="",t.focus({preventScroll:!0})),this.clearSearch()}}};connectedCallback(){super.connectedCallback(),this.generation++,this.abort=new AbortController,T(),this.recent=ye((()=>{try{return localStorage.getItem(D)}catch{return null}})()),document.addEventListener("keydown",this.onKey),this.stops=[N.subscribe(({data:e})=>{e&&this.ratingsChanged(e)}),B.subscribe(e=>{this.domain=e,this.requestUpdate()}),ae.subscribe(e=>{this.catalog=e,this.requestUpdate()}),s.download.watch(()=>this.requestUpdate())],N.refresh(),this.hydrate()}disconnectedCallback(){super.disconnectedCallback(),T();for(let e of this.stops)e();this.stops=[],this.wall?.stop(),this.end?.stop(),this.sizeWatch?.disconnect(),this.end=null,this.sizeWatch=null,clearTimeout(this.typeTimer),this.queued=!1,document.removeEventListener("keydown",this.onKey),this.generation++,this.abort.abort(),this.searchQuery=null,this.busy=!1,this.contextLoading=!1,s.download.invalidate(),s.download.folder=""}get configured(){return s.ratings?.configured===!0}query(){return this.renderRoot.querySelector(".sv-q")}async hydrate(){let e=this.generation;this.contextLoading=!0,this.contextReady=!1,this.contextError="",this.requestUpdate();try{let{sources:t}=await ge(this.abort.signal,a("failed"));if(e!==this.generation)return;let i=s.download;i.sources=t,this.contextLoading=!1,this.contextReady=!0,i.sourceId&&!t.some(o=>o.id===i.sourceId)&&(i.sourceId=""),this.requestUpdate(),await this.startPending()}catch(t){e===this.generation&&!F(t)&&(this.contextError=H(t).message,this.contextLoading=!1,this.requestUpdate())}}ratingsChanged(e){let t=JSON.stringify([e.configured,e.mask,e.revision,e.levels]),i=s.ratingKey;if(s.ratings=e,s.ratingKey=t,!i||t===i){this.requestUpdate(),i||this.startPending();return}let o=s.searched||this.busy||s.detail||!!s.submitted;this.searchQuery&&(s.submitted={...this.searchQuery}),this.searchQuery=null,this.generation++,this.abort.abort(),this.abort=new AbortController,T(),this.previewUrl="",s.download.invalidate(),s.download.folder="",Object.assign(s,{items:[],versions:[],version:null,cursor:null,detail:!1,mediaIndex:0,error:""}),this.busy=!1,o&&s.started&&s.submitted&&this.configured&&(s.pendingResubmit=!0),this.requestUpdate(),this.hydrate().then(()=>this.resubmit())}async startPending(){!this.configured||!this.contextReady||!s.pendingSearch||(s.pendingSearch=!1,s.started=!0,await this.task(()=>this.search()))}resubmit(){if(!s.pendingResubmit||!this.isConnected)return;s.pendingResubmit=!1;let e=s.submitted;e&&this.configured&&(s.started=!0,this.task(()=>this.search(!1,e)))}sortNow(){return s.sort||(s.q.trim()?"":"Newest")}wanted(){return{q:s.q,type:s.type,username:s.creator,sort:this.sortNow(),...s.baseModel?{base:s.baseModel}:{}}}same(e){return!!e&&JSON.stringify(e)===JSON.stringify(this.wanted())}async task(e){if(this.busy||this.contextLoading||!this.configured)return;let t=this.generation;this.busy=!0,s.error="",this.requestUpdate();try{await e()}catch(i){t===this.generation&&!F(i)&&(s.error=H(i).message)}finally{t===this.generation&&(this.busy=!1,this.requestUpdate(),this.queued?(this.queued=!1,s.started&&this.task(()=>this.search())):this.updateComplete.then(()=>this.end?.check()))}}launch(e=!0){if(clearTimeout(this.typeTimer),!this.configured){s.ratings||(s.started=!0,s.pendingSearch=!0);return}if(!(!e&&s.started&&(s.searched&&!this.busy&&this.same(s.submitted)||this.busy&&this.same(this.searchQuery)))){if(s.started=!0,s.detail=!1,s.descOpen=!1,this.contextLoading){s.pendingSearch=!0,this.requestUpdate();return}if(this.busy){this.same(this.searchQuery)||(this.queued=!0),this.requestUpdate();return}this.queued=!1,this.task(()=>this.search())}}async search(e=!1,t=null){if(!this.configured)return;let i=this.generation,o=t||(e?s.submitted:this.wanted());if(!o)return;let n={...o};this.searchQuery=n;try{let l=await me(o,e?s.cursor:null,this.abort.signal,a("failed"));if(i!==this.generation||!s.started)return;let d=l.versions?xe(l.versions):l.items||[];s.items=e?[...new Map([...s.items,...d].map(h=>[h.id,h])).values()]:d,s.submitted={...o},s.searched=!0,s.cursor=l.nextCursor||null;let v=we(this.recent,o.q);if(v){this.recent=v;try{localStorage.setItem(D,JSON.stringify(v))}catch{}}e||(this.resetResults=!0,s.versions=l.versions||[],s.version=s.versions[0]||null,s.download.invalidate(),s.download.folder="",s.detail=!!s.version,s.descOpen=!1,s.mediaIndex=0,this.resetDetail=!0,s.fileId=s.version?.files?.some(h=>h.id===Number(l.fileId))?Number(l.fileId):0)}finally{this.searchQuery===n&&(this.searchQuery=null)}}clearSearch(){clearTimeout(this.typeTimer),this.queued=!1,s.pendingSearch=!1,Object.assign(s,{started:!1,searched:!1,submitted:null,items:[],versions:[],version:null,cursor:null,detail:!1,error:"",descOpen:!1}),this.resetResults=!0,this.requestUpdate()}more(){!s.started||!s.searched||!s.cursor||this.busy||this.contextLoading||s.detail||s.error||this.queued||this.task(()=>this.search(!0))}visibleItems(){return s.items.filter(e=>!s.hideOwned||k(e).some(t=>!$(t)))}findVersion(e){let t=Number(e);return s.items.flatMap(k).find(i=>i.id===t)||s.versions.find(i=>i.id===t)}selectVersion(e){let t=this.findVersion(e);if(!t)return;let i=s.items.find(o=>o.versions?.some(n=>n.id===t.id));i?.versions&&(s.versions=i.versions),s.version=t,s.download.invalidate(),s.download.folder="",Object.assign(s,{detail:!0,descOpen:!1,mediaIndex:0,fileId:0}),this.resetDetail=!0,this.requestUpdate()}closeModel(){s.detail=!1,s.error="",s.descOpen=!1,this.requestUpdate()}async refreshPresence(){let e=s.version.id,t=this.generation,i=await de(e,this.abort.signal,"civitai");t!==this.generation||s.version?.id!==e||(s.version=i,s.versions=s.versions.map(o=>o.id===e?i:o),s.items=s.items.map(o=>({...o,versions:o.versions?.map(n=>n.id===e?i:n)})))}closeReview=()=>{let e=s.download;e.committing||(e.busy&&e.invalidate(),e.plan=null,e.hideNotice=!1,e.error="",this.requestUpdate())};act=(e,t="",i="")=>{let o=this.context,n=s.version;if(e==="content-ratings"){E();return}if(e==="back"){this.closeModel();return}if(e==="desc"){s.descOpen=!s.descOpen,this.requestUpdate();return}if(e==="destination"){s.download.choose(String(t));return}if(!(this.busy||this.contextLoading||!this.configured)){if(e==="version"){this.selectVersion(t);return}if(n){if(e==="file"){let l=n.files?.find(d=>d.id===Number(t));l&&(l.hashes?.SHA256||y(l))&&(s.fileId=l.id,this.requestUpdate());return}if(e==="creator-feed"){ne(i,{toast:l=>o.toast(l)});return}if(e==="download-settings"){this.closeReview(),o.navigate("settings","downloads");return}if(e==="preview"){this.previewUrl=String(t),this.requestUpdate();return}if(e==="media"){s.mediaIndex=Number(t),this.requestUpdate();return}if(e==="triggers"){o.openPrompt({positive:n.triggerWords.join(", "),source:n.modelName,sourceReference:{type:"civitai",id:String(n.id)}});return}if(e==="owned"){n.files?.some(l=>l.ownedIds?.includes(String(t))||l.ownedCopies?.some(d=>d.id===t))&&o.openModel(String(t));return}e==="download"&&!this.contextReady||this.task(async()=>{if(e==="copy-hash"||e==="copy-trigger"){let l=e==="copy-hash"?n.files?.find(d=>d.id===Number(t))?.hashes?.SHA256:n.triggerWords?.[Number(t)];if(!l)return;if(!await ie(l))throw o.toast(a(e==="copy-hash"?"copyHashFailed":"copyFailed"),{kind:"error"}),new Error(a(e==="copy-hash"?"copyHashFailed":"copyFailed"));o.toast(a("copied"),{kind:"success"})}e==="presence"&&await this.refreshPresence(),e==="download"&&n.files?.some(l=>l.id===Number(t)&&l.hashes?.SHA256)&&(s.download.version=n,await s.download.request(Number(t))&&o.toast(g("started")))})}}};typed(e){let t=e.target;s.q=t.value,this.fitQuery(),this.requestUpdate(),clearTimeout(this.typeTimer);let i=s.q.trim();if(!i){s.started&&this.clearSearch();return}i.length>=2&&P(i)==="name"&&(this.typeTimer=setTimeout(()=>this.launch(!1),700))}fitQuery(){let e=this.query();if(!e)return;let t=s.started?"":ze(e.value.length);e.style.fontSize=t?`calc(var(--sv-q) * ${t})`:""}submit(e){e.preventDefault(),this.baseOpen=!1,this.launch()}field(e,t){if(s[e]=t.target.value,t.type==="input"){e==="baseModel"&&(this.baseOpen=!0,this.requestUpdate());return}s.started&&this.launch(!1)}pickWord(e,t){s[e]=t,s.started?this.launch(!1):this.requestUpdate()}pickBase(e){s.baseModel=e,this.baseOpen=!1;let t=this.renderRoot.querySelector(".sv-base input");t&&(t.value=e,t.blur()),s.started&&this.launch(!1),this.requestUpdate()}baseBlur(){setTimeout(()=>{this.isConnected&&this.renderRoot.activeElement?.matches(".sv-base input")!==!0&&this.baseOpen&&(this.baseOpen=!1,this.requestUpdate())},120)}tool(e,t,i={}){return c`<button type="button" class="sv-tool${i.className?" "+i.className:""}" ?disabled=${!!i.disabled} title=${i.title??p} @click=${t}>${e}</button>`}word(e,t,i){return c`<button type="button" class="sv-word" aria-pressed=${String(t)} @click=${i}>${e}</button>`}help(){let t=s.q.trim()&&P(s.q)!=="name"?c`<span class="sv-seen">${a("looksExact")}</span> ${a("enterOpens")}`:V(a("helpFirst"));return c`<span>${t}</span><span>${V(a("helpEmpty"))}</span>${this.recent.length?c`<span class="sv-recent">${a("recent")}${this.recent.slice(0,4).map(i=>this.tool(i,()=>{s.q=i;let o=this.query();o&&(o.value=i),this.launch()},{title:i}))}</span>`:p}`}stateLine(){if(this.contextError)return c`<span class="sv-warn" role="alert">${a("contextFailed")} ${this.contextError}</span>${this.tool(a("tryAgain"),()=>{this.hydrate()},{disabled:this.busy||this.contextLoading})}`;if(s.error&&!s.download.plan)return c`<span class="sv-warn" role="alert">${s.error}</span>`;if(this.busy||this.contextLoading||this.queued)return c`<span>${s.searched&&!this.queued?a("working"):a("searching")}</span>`;if(!s.searched)return p;let e=this.visibleItems().length,t=s.items.length-e;return c`<span>${s.submitted?.q?a("found",{count:e}):a("newest",{count:e})}${t?` · ${a("hidden",{count:t})}`:""}${s.cursor?` · ${a("more")}`:""}</span>`}bases(){let e=this.catalog.length?this.catalog:[...new Set(s.items.flatMap(k).map(l=>l.baseModel).filter(l=>!!l))].sort(),{chosen:t,narrowed:i,list:o}=Me(e,s.baseModel),n=(l,d)=>c`<button type="button" class="sv-word" role="option" aria-selected=${String(t===l)} aria-pressed=${String(t===l)}
      @click=${()=>this.pickBase(l)}>${d}</button>`;return c`<small>${i?a("baseOf",{count:o.length,all:e.length}):a("baseAll",{all:e.length})}</small><span class="sv-bases-words">${i?p:n("",a("baseAny"))}${o.map(l=>n(l,l))}</span>${o.length?p:c`<em>${a("baseNone")}</em>`}`}tile(e,t){let i=e.images?.find(l=>m(l)),o=$(e),n=e.previewStatus==="filtered"?a("filtered"):e.previewStatus==="unrated"?a("unrated"):a("noPreview");return c`<button type="button" class="sv-tile" data-value=${e.id} data-model-id=${String(e.modelId||e.id)} data-r=${I(i)} @click=${()=>this.act("version",e.id)}><span class="sv-ph">${i?c`<img class="on" src=${m(i)} alt="" loading="lazy" decoding="async"><img alt="" decoding="async">`:c`<span class="sv-nopic">${n}</span>`}</span><strong>${e.modelName||e.name}</strong><small>${[e.creator||"Civitai",e.type,ke(t,l=>a("baseMore",{count:l}))||e.baseModel].filter(Boolean).join(" · ")}${o?c` · <b>${a("inLibrary")}</b>`:p}</small></button>`}wallView(){let e=this.visibleItems();if(!e.length)return s.searched&&!this.busy?c`<p class="sv-none"><strong>${a("nothing")}</strong>${a("loosen")}</p>`:p;let t=e.map(o=>String(k(o)[0].modelId||o.id));return!(this.wallIds.length>0&&t.length>=this.wallIds.length&&this.wallIds.every((o,n)=>o===t[n]))&&t.join()!==this.wallIds.join()&&this.wallKey++,this.wallIds=t,ve(this.wallKey,c`${ue(e,o=>String(o.id),o=>{let n=k(o);return fe([o,s.hideOwned,G()],()=>this.tile(n.find(l=>!s.hideOwned||!$(l))||n[0],n))})}`)}bigView(){let e=this.bigShown;if(!e)return p;let t=e.version.images||[],i=t[e.mediaIndex]||t[0];if(!i||!(m(i)||i.videoUrl||i.url)){let o=e.version.previewStatus;return c`<span class="sv-nopic">${o==="filtered"?a("filtered"):o==="unrated"?a("unrated"):a("noPreview")}</span>`}return i.type==="video"?c`<video controls playsinline loop preload="metadata" poster=${m(i)||p} src=${i.videoUrl||i.url||""}></video>`:c`<button type="button" aria-label=${a("larger")} @click=${()=>this.act("preview",i.url||i.previewUrl||"")}><img src=${i.previewUrl||""} alt=${e.version.modelName||""}></button>`}willUpdate(){s.detail&&s.version&&(this.bigShown={version:s.version,mediaIndex:s.mediaIndex})}render(){let e=s.ratings;if(e&&!e.configured)return c`<div class="sv sv-gate"><div><small class="sv-eyebrow">${a("eyebrow")}</small><h2>${a("gateTitle")}</h2><p>${a("gateText")}</p>${this.tool(a("chooseRatings"),()=>E())}</div></div>`;let t=!!(s.detail&&s.version),i=s.download,o=this.busy||this.contextLoading,n=!!(this.previewUrl||i.plan),l=s.q.trim()?[["","sort-best"],...Oe]:Oe;return c`<div class="sv" data-idle=${String(!s.started)} data-open=${String(t)} data-typing=${String(!!s.q.trim())} data-dialog=${String(n)}
        @mouseover=${d=>{let v=d.target.closest?.(".sv-tile")||null;v!==this.wall?.hovered&&this.wall?.startHover(v,!!s.detail)}}
        @mouseleave=${()=>this.wall?.stopHover()}>
      <div class="sv-lamp" aria-hidden="true"><i class="sv-beam"></i><i class="sv-pool"></i></div>
      <div class="sv-wall"><div class="sv-inner">${this.wallView()}</div></div>
      <button type="button" class="sv-veil" tabindex="-1" aria-label=${a("close")} @click=${()=>this.closeModel()}></button>
      <form class="sv-head" autocomplete="off" @submit=${this.submit}><small class="sv-eyebrow">${a("eyebrow")}</small>
        <input class="sv-q" aria-label=${a("search")} placeholder=${a("placeholder")} .value=${s.q} spellcheck="false" autocomplete="off" @input=${this.typed}>
        <div class="sv-words"><span class="sv-group" role="group" aria-label=${a("types")}>${Be.map(([d,v])=>this.word(v.startsWith("type-")?a(v):v,s.type===d,()=>this.pickWord("type",d)))}</span>
          <span class="sv-group sv-more"><span class="sv-base"><input class="sv-field" .value=${s.baseModel} placeholder=${a("anyBase")} aria-label=${a("baseModel")} aria-haspopup="listbox"
              @focus=${()=>{this.baseOpen||(this.baseOpen=!0,this.requestUpdate())}} @blur=${()=>this.baseBlur()} @input=${d=>this.field("baseModel",d)} @change=${d=>this.field("baseModel",d)}>
            <span class="sv-bases" role="listbox" aria-label=${a("baseModels")} ?hidden=${!(this.baseOpen&&s.started&&!s.detail)} @mousedown=${d=>d.preventDefault()}>${this.baseOpen&&s.started&&!s.detail?this.bases():p}</span></span>
            <input class="sv-field" .value=${s.creator} placeholder=${a("anyCreator")} aria-label=${a("creator")} @input=${d=>this.field("creator",d)} @change=${d=>this.field("creator",d)}></span>
          <span class="sv-group sv-more">${l.map(([d,v])=>this.word(a(v),this.sortNow()===d,()=>this.pickWord("sort",d)))}${this.word(a("hideOwned"),s.hideOwned,()=>{s.hideOwned=!s.hideOwned,this.requestUpdate(),this.updateComplete.then(()=>this.end?.check())})}</span></div>
        <p class="sv-help">${this.help()}</p></form>
      <p class="sv-state" role="status">${this.stateLine()}</p>
      ${this.tool(`${a("showing")} · ${le(e)}`,()=>E(),{title:a("ratingsTitle"),className:"sv-ratings"})}
      <figure class="sv-big" hidden>${this.bigView()}</figure>
      <aside class="sv-model" aria-label=${a("details")}>${t?Te({version:s.version,versions:s.versions,mediaIndex:s.mediaIndex,fileId:s.fileId,descOpen:s.descOpen,busy:o,contextReady:this.contextReady,domain:this.domain,destination:i.destinationText,sources:i.sources.map(({name:d,path:v})=>({name:d,path:v})),chooseFolder:this.context?.chooseFolder??null,act:this.act}):p}</aside>
      ${this.previewUrl?c`<dialog class="sv-preview" aria-label=${a("preview")} @close=${()=>{this.previewUrl="",this.requestUpdate()}}><button type="button" aria-label=${a("close")}
        @click=${d=>d.currentTarget.closest("dialog").close()}><img src=${this.previewUrl} alt=""></button></dialog>`:p}
      ${i.plan?c`<dialog class="sv-sheet" @cancel=${d=>{d.preventDefault(),this.closeReview()}} @awiw-cancel=${this.closeReview}
        @awiw-started=${()=>{this.context.toast(g("started")),this.closeReview()}} @awiw-settings=${()=>{this.closeReview(),this.context.navigate("settings","downloads")}}>
        <awiw-civitai-download-review heading .flow=${i} .chooseFolder=${this.context?.chooseFolder??null}></awiw-civitai-download-review></dialog>`:p}</div>`}firstUpdated(){this.readied||(this.readied=!0,this.context?.ready())}updated(e){super.updated(e);let t=this.renderRoot,i=t.querySelector(".sv-wall");if(!i){this.wall?.stop(),this.wall=null,this.end?.stop(),this.end=null,this.sizeWatch?.disconnect(),this.sizeWatch=null;return}let o=!!(s.detail&&s.version);if(!this.wall){this.wall=new L(t,this,b=>this.findVersion(b),()=>{this.bigShown=null,this.requestUpdate()}),this.end=be(i,{margin:700,onEnd:()=>this.more()}),this.sizeWatch=new ResizeObserver(()=>this.wall?.layout(!!(s.detail&&s.version))),this.sizeWatch.observe(i);let u=this.query(),f=document.activeElement;u&&(!f||f===document.body)&&u.focus({preventScroll:!0})}this.resetResults&&(this.resetResults=!1,i.scrollTop=0);let n=o?String(s.version.modelId||s.version.id):"";for(let u of t.querySelectorAll(".sv-tile"))u.classList.toggle("is-sel",u.dataset.modelId===n);let l=this.query();l&&l.value!==s.q&&t.activeElement!==l&&(l.value=s.q),this.fitQuery();let d=this.wallKey+":"+this.wallIds.join()+":"+s.hideOwned;if(d!==this.laidOut&&(this.laidOut=d,this.wall.stopHover(),this.wall.layout(o)),this.resetDetail){this.resetDetail=!1;let u=t.querySelector(".sv-model-scroll");u&&(u.scrollTop=0)}this.wall.paintBig(o?this.bigShown:null);let v=t.querySelector(".sv-preview");v&&!v.open&&v.showModal();let h=t.querySelector(".sv-sheet");h&&!h.open&&h.showModal()}laidOut=""};customElements.define("awiw-civitai-search",S);var C=null,J=null;function Ht(r,e){Ne(),J=e,e.pageClass("civitai-category-page",!0),C=new S,C.context=e,r.replaceChildren(C)}function Ne(){C?.remove(),C=null,J?.pageClass("civitai-category-page",!1),J=null}function Ft(r){Object.assign(s,{q:r,type:"",creator:"",baseModel:"",detail:!1,started:!0,pendingSearch:!0})}export{Ht as mount,Ft as openSearch,Ne as unmount};
/*! Bundled license information:

lit-html/directives/guard.js:
  (**
   * @license
   * Copyright 2018 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)
*/
