import{c as re,d as oe}from"./chunk-ZG63ZTS6.js";import{a as ne}from"./chunk-NHKO5KAI.js";import{a as te,b as L,c as A,g as ie}from"./chunk-RQVU4IBA.js";import{a as ee,f as I,g as q}from"./chunk-Z3BHB7C2.js";import"./chunk-XEW7GXHD.js";import{a as J,b as s,d as Y,e as c,h as G,i as Q,m as w,n as k,q as X,s as Z}from"./chunk-4G4FHROU.js";import{a as V,e as _,f as F,l as y}from"./chunk-NWKQCS2Q.js";var R=L(class extends A{constructor(){super(...arguments),this.key=c}render(r,e){return this.key=r,e}update(r,[e,t]){return e!==this.key&&(ie(r),this.key=e),t}});var M="/api/civitai/updates",ae=1800,ze=3;function Ce({data:r,error:e,failures:t}){return t>ze||!r?.sources.some(i=>i.archivePending||i.status==="refreshing")?null:e?ae*2**t:ae}var H=({source:r,q:e,type:t,tag:i})=>new URLSearchParams({source:r,q:e,type:t,tag:i}).toString(),E=Z(r=>X({initial:{data:null,error:null,failures:0},async read(e,t){try{return{data:await y(`${M}?${r}`,{signal:t}),error:null,failures:0}}catch(i){if(k(i))throw i;return{...e,error:w(i),failures:e.failures+1}}},delay:Ce}));function se(r){let e=E(r);e.set({...e.get(),failures:0}),e.nudge()}var le=(r,e,t)=>y(`${M}/refresh`,{body:{source:r,force:e},signal:t}),ce=(r,e)=>`${M}/${encodeURIComponent(r)}/${encodeURIComponent(e)}`,de=(r,e,t)=>y(ce(r,e),{signal:t}),pe=(r,e,t)=>y(`${ce(r,e)}/refresh`,{body:{},signal:t});var $=class extends A{constructor(e){if(super(e),this.it=c,e.type!==te.CHILD)throw Error(this.constructor.directiveName+"() can only be used in child bindings")}render(e){if(e===c||e==null)return this._t=void 0,this.it=e;if(e===Y)return e;if(typeof e!="string")throw Error(this.constructor.directiveName+"() called with a non-string value");if(e===this.it)return this._t;this.it=e;let t=[e];return t.raw=t,this._t={_$litType$:this.constructor.resultType,strings:t,values:[]}}};$.directiveName="unsafeHTML",$.resultType=1;var ue=L($);_("civitaiUpdates",{en:{"source-all":"All","source-changelog":"Changelog","source-announcement":"Announcements","source-justmaier":"JustMaier","source-civitaiofficial":"CivitaiOfficial","source-articles":"Official article",eyebrow:"Civitai news",reading:"Reading the news…",newCount:"{count} new",found:"{count} found",nothingNew:"Nothing new",since:"since you were last here before today, on {date}",lastWeek:"in the last 7 days",showingOnly:"Showing only",showEverything:"Show everything",allHere:"Everything posted {window} is on this one page.",noneHere:"Nothing was posted {window}. What you have seen before is below.",new:"New",pinned:"Pinned",notSaved:"Not saved yet",topic:"Topic",topics:"Topics",topicsCount:"{count} topics · pick one to see only its news",anyTopic:"Any topic",readAgain:"Read the saved list again",unreachable:"Could not be reached. The {count} saved posts can still be read.",tryAgain:"Try again",readingCivitai:"Reading Civitai…",noMatch:"No saved news matches this.",noneSaved:"No news saved yet. Fetch it once.",fetchNews:"Fetch the news",seenBefore:"From here on, what you have seen before",lastChecked:"Last checked {time}",archived:"Article text saved on this PC {archived} / {count}",archiving:" · saving {count} more",offline:"Saved news can be read without the internet.",readingSaved:"Reading saved news…",checking:"Checking Civitai…",fetching:"Fetching…",fetchNew:"Fetch new posts",bringing:"Bringing the text…",notSavedText:"The text has not been saved yet. Use “Fetch this post again”.",changed:"This post changed on Civitai. You are reading the text saved earlier.",readLatest:"Read the latest text",edited:"Edited {date}",showingSaved:"Showing the saved text.",mediaHidden:"Some pictures in this post are hidden by your content rating choice.",noText:"This post has no text.",truncated:"This long post was shortened when it was saved on this PC.",textSaved:"Text saved {time}",savedBelow:"The saved text is still below.",next:"Next",nextNew:"new",inThisPost:"In this post",contents:"Contents of this post",back:"Back to the front page",fetchPost:"Fetch this post again",openCivitai:"Open on Civitai",showing:"Showing",ratingsTitle:"Choose which content ratings to show",sources:"Where the news comes from",find:"Find in titles and saved text",findPlaceholder:"Find in titles and saved text",post:"Post"},ko:{"source-all":"전체","source-changelog":"변경 기록","source-announcement":"공지","source-justmaier":"JustMaier 글","source-civitaiofficial":"CivitaiOfficial 글","source-articles":"공식 글",eyebrow:"Civitai 소식",reading:"소식을 불러오는 중…",newCount:"새 소식 {count}개",found:"찾은 글 {count}개",nothingNew:"새 소식 없음",since:"오늘 이전에 마지막으로 들른 {date} 뒤로",lastWeek:"최근 7일 동안",showingOnly:"이것만 보는 중",showEverything:"전부 보기",allHere:"{window} 올라온 글이 이 한 장에 다 있습니다.",noneHere:"{window} 올라온 글이 없습니다. 전에 보신 글은 아래에 있습니다.",new:"새 글",pinned:"고정",notSaved:"아직 저장 안 됨",topic:"주제",topics:"주제",topicsCount:"주제 {count}개 · 고르면 그 주제의 글만 봅니다",anyTopic:"아무 주제나",readAgain:"저장된 목록 다시 읽기",unreachable:"연결하지 못했습니다. 저장된 {count}개는 계속 읽을 수 있습니다.",tryAgain:"다시 시도",readingCivitai:"Civitai에서 읽어오는 중…",noMatch:"여기에 맞는 저장된 소식이 없습니다.",noneSaved:"저장된 소식이 아직 없습니다. 한 번 받아오세요.",fetchNews:"소식 받아오기",seenBefore:"여기부터는 전에 보신 글",lastChecked:"마지막 확인 {time}",archived:"이 PC에 저장된 글 본문 {archived} / {count}",archiving:" · {count}개 저장 중",offline:"저장된 글은 인터넷 없이도 읽을 수 있습니다.",readingSaved:"저장된 소식을 읽는 중…",checking:"Civitai 확인 중…",fetching:"받아오는 중…",fetchNew:"새 글 받아오기",bringing:"본문을 불러오는 중…",notSavedText:"아직 저장되지 않은 본문입니다. “이 글 다시 받기”를 눌러 보세요.",changed:"Civitai에서 글이 바뀌었습니다. 전에 저장한 본문을 보고 있습니다.",readLatest:"새 본문 읽기",edited:"수정 {date}",showingSaved:"저장한 본문을 보여 드립니다.",mediaHidden:"콘텐츠 등급 설정에 따라 일부 그림을 숨겼습니다.",noText:"본문 글이 없는 소식입니다.",truncated:"긴 글이라 이 PC에는 일부만 저장했습니다.",textSaved:"본문 저장 {time}",savedBelow:"저장된 본문은 아래에 그대로 있습니다.",next:"다음 글",nextNew:"새 글",inThisPost:"이 글의 차례",contents:"글 차례",back:"첫 장으로",fetchPost:"이 글 다시 받기",openCivitai:"Civitai에서 열기",showing:"보는 등급",ratingsTitle:"표시할 콘텐츠 등급 고르기",sources:"소식 출처",find:"제목과 저장된 본문에서 찾기",findPlaceholder:"제목 · 저장된 본문에서 찾기",post:"글 본문"}});var a=(r,e)=>F("civitaiUpdates."+r,e),S=r=>{let e="civitaiUpdates.source-"+r,t=F(e);return t===e?r:t},W=()=>V()==="ko"?"ko-KR":"en-US",B=r=>!!r&&Number.isFinite(Date.parse(r)),U=r=>B(r)?new Date(r).toLocaleDateString(W(),{month:"short",day:"numeric"}):"—",D=r=>B(r)?new Date(r).toLocaleString(W(),{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}):"",he=r=>B(r)?new Date(r).toLocaleDateString(W(),{year:"numeric",month:"long"}):"—";var g=r=>`${r.source}:${r.id}`;function ge(r,e,t){let i=Date.parse(r?.publishedAt??"");return Number.isFinite(i)&&i<=e&&i>(t||e-6048e5)}function fe(r,e){let t=new Date(e).toDateString(),i=Number(r?.last),o=Number(r?.since),l=r?.day===t?Number.isFinite(o)&&o>0&&o<=e?o:0:Number.isFinite(i)&&i>0&&i<=e?i:0;return{since:l,store:{day:t,since:l,last:e}}}function me(r,e){let t=r.flatMap(i=>[Date.parse(i.publishedAt),Date.parse(i.publishedAt)+6048e5]).filter(i=>Number.isFinite(i)&&i>e);return t.length?Math.min(2147483647,Math.max(1,Math.min(...t)-e)):null}var ve=new Set(["civitai","announcement","announcements","changelog","change log","article","articles","update","updates"]),z=r=>String(r||"").trim().toLowerCase().replace(/[\s_-]+/g," "),N=r=>!!z(r)&&!ve.has(z(r));function be(r){let e=new Set([...ve,z(r.source),z(r.author)]);return[r.type,...r.tags||[]].filter(t=>{let i=z(t);return!i||e.has(i)?!1:(e.add(i),!0)})}function xe(r,e){let t=String(r.bodyExcerpt||"").replace(/\s+/g," ").trim(),i=e?420:220,o=t.length>i?t.slice(0,i):t;return o&&(o!==t||!/[.!?…。)\]"'”’]$/.test(o))?o.replace(/\s+\S*$/,"")+"…":o}function ye(r,e){let t=[];for(let i of r){let o=e(i);t.at(-1)?.key!==o&&t.push({key:o,items:[]}),t.at(-1).items.push(i)}return t}var we=["all","announcement","justmaier","civitaiofficial","changelog"],ke=(r,e)=>e==="all"?Object.values(r.counts).reduce((t,i)=>t+(Number(i)||0),0):r.counts[e]||0;function j(r){return{...r,previewUrl:null,bodyHtml:r.bodyHtml?.replace(/<img\b[^>]*>/gi,"")}}var P=(r,e,t=!1)=>s`<button class="un-tool" type="button" ?disabled=${t} @click=${e}>${r}</button>`;function Te({host:r,detail:e,items:t,selected:i,reading:o,onTopic:l,onRefetch:p}){let d=e?.item,f=t.find(h=>g(h)===i);if(!d)return s`<h2>${f?.title??""}</h2><p class="un-note">${o?a("bringing"):a("notSavedText")}</p>`;let v=be(d);return s`${d.bodyCached&&d.bodyUpdatedAt!==d.updatedAt?s`<p class="un-warn">${a("changed")} ${P(a("readLatest"),p,o)}</p>`:c}${r.meta(d)}<h2>${d.title}</h2>${d.updatedAt!==d.publishedAt?s`<p class="un-note">${a("edited",{date:U(d.updatedAt)})}</p>`:c}${e.warning?s`<p class="un-warn" role="status">${e.warning} ${a("showingSaved")}</p>`:c}${d.previewUrl?s`<img class="un-cover" src=${d.previewUrl} alt="">`:c}${d.mediaHidden?s`<p class="un-note">${a("mediaHidden")}</p>`:c}<div class="un-prose">${d.bodyHtml?ue(d.bodyHtml):s`<p>${d.body||a("noText")}</p>`}</div>${v.length?s`<p class="un-tags">${v.map(h=>P(h,()=>l(h,d.tags.includes(h))))}</p>`:c}${d.bodyTruncated?s`<p class="un-note">${a("truncated")}</p>`:c}${d.bodyFetchedAt?s`<p class="un-note">${a("textSaved",{time:D(d.bodyFetchedAt)})}</p>`:c}`}function $e(r){let{detail:e,items:t,selected:i,reading:o,detailError:l,fresh:p,headings:d,active:f,domain:v}=r,h=t.findIndex(x=>g(x)===i),b=h>=0?t[h+1]:null,u=e?.item.pagePath||t[h]?.pagePath,m=R(`${i}|${o}|${e?.item.bodyFetchedAt??""}|${e?1:0}|${l}`,s`<div class="un-col">${l?s`<p class="un-warn" role="alert">${l}${e?.item?` ${a("savedBelow")}`:""}</p>`:c}${Te(r)}${b?s`<button type="button" class="un-next" @click=${()=>r.onSelect(g(b))}><small>${a("next")}${p(b)?` · ${a("nextNew")}`:""}</small><strong>${b.title}</strong></button>`:c}</div>`);return s`<article class="un-reader" aria-label=${a("post")}><div class="un-reader-scroll" aria-busy=${String(o)} @scroll=${r.onScroll}>
      <aside class="un-outline" ?hidden=${!d.length}><h3>${a("inThisPost")}</h3><nav aria-label=${a("contents")}>${d.map((x,O)=>s`<button type="button"
        data-level=${x.level} class=${O===f?"is-active":""} aria-current=${O===f?"location":c} @click=${()=>r.onSection(O)}>${x.text}</button>`)}</nav></aside>
      ${m}</div>
    <div class="un-reader-tools">${P(s`${a("back")}<kbd>Esc</kbd>`,r.onClose)}${P(o?a("fetching"):a("fetchPost"),r.onRefetch,o)}${u?s`<a class="un-tool" href=${ee(`https://civitai.com${u}`,v)} target="_blank" rel="noopener noreferrer">${a("openCivitai")} ↗</a>`:c}</div></article>`}var Se=J`
  :host { display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; }
  button { margin: 0; font: inherit; }
  .un {
    position: relative; display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden;
    background: var(--color-news-page); color: var(--color-ink); container-type: size; isolation: isolate;
    --un-pad: 56px; --un-ease: cubic-bezier(.2, .8, .2, 1); font-size: var(--font-size-14); line-height: 1.5; word-break: keep-all;
  }
  kbd {
    display: block; width: 18px; height: 18px; margin-left: 8px; border: 1px solid var(--color-line); border-radius: var(--radius-4);
    font: inherit; font-size: var(--font-size-11); line-height: 1.5; text-align: center; color: var(--color-ink-muted); opacity: .5;
  }
  .un-page {
    flex: 1 1 0; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent; transition: opacity var(--duration-base);
  }
  .un[data-read=true] .un-page { opacity: 0; pointer-events: none; }
  .un-sheet { width: min(1680px, 100%); margin: 0 auto; padding: 36px var(--un-pad) 70px; }

  /* Masthead: what is new on the left, where to look on the right. */
  .un-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px 60px; }
  .un-headline { min-width: 0; }
  .un-eyebrow { display: block; margin-bottom: 6px; font-size: var(--font-size-13); color: var(--color-ink-muted); letter-spacing: .02em; }
  h1 { margin: 0; font-size: var(--font-size-44); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: var(--line-height-tight); }
  .un-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 0 18px; margin: 8px 0 0; font-size: var(--font-size-14); line-height: var(--line-height-body); color: var(--color-ink-muted); }
  .un-sub .un-tool { color: var(--color-accent); }
  .un-side { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; flex: 0 1 auto; min-width: 0; max-width: 58%; }
  .un-words { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 2px 22px; }
  .un-tool, .un-word {
    display: inline-flex; align-items: center; min-height: 32px; padding: 0; border: 0; background: none; color: var(--color-ink-muted);
    font-size: var(--font-size-14); font-weight: var(--weight-regular); text-decoration: none; cursor: pointer; transition: color var(--duration-fast);
  }
  .un-tool:hover:not(:disabled) { color: var(--color-accent); }
  .un-word:hover { color: var(--color-ink); }
  .un-word[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .un-word small { margin-left: 6px; font-size: var(--font-size-11); font-weight: var(--weight-regular); color: color-mix(in srgb, var(--color-ink-muted) 70%, transparent); }
  .un-tool:disabled { opacity: .4; cursor: default; }
  .un-find { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px 22px; margin: 0; }
  .un-field {
    width: 290px; height: 36px; padding: 0 14px; border: 0; border-radius: var(--radius-12); outline: 0;
    background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font: inherit; font-size: var(--font-size-13);
    transition: background var(--duration-fast);
  }
  .un-field:is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
  .un-field::placeholder { color: var(--color-ink-muted); opacity: 1; }
  .un-busy { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .un-busy:empty { display: none; }
  .un-topics {
    margin: 18px 0 0; padding: 18px 22px 20px; border-radius: var(--radius-16); background: var(--color-raised-1);
    box-shadow: var(--shadow-news-board); animation: un-rise var(--duration-base) var(--un-ease);
  }
  .un-topics > small { display: block; margin-bottom: 8px; font-size: var(--font-size-12); color: var(--color-ink-muted); }
  .un-topic-words { display: flex; flex-wrap: wrap; gap: 0 22px; }
  .un-topic-words .un-tool { font-size: var(--font-size-14); color: color-mix(in srgb, var(--color-ink) 66%, transparent); }
  .un-topic-words .un-tool[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .un-warn { margin: 14px 0 0; font-size: var(--font-size-14); line-height: var(--line-height-body); color: var(--color-progress); }
  .un-warn .un-tool { margin-left: 12px; color: var(--color-accent); }

  /* The front page: the newest post large, the rest beside and under it. */
  .un-front { display: grid; grid-template-columns: 1.3fr 1fr 1fr; gap: 44px 60px; margin-top: 44px; align-items: start; }
  .un-a {
    display: block; align-self: start; min-width: 0; padding: 0; border: 0; background: none; color: var(--color-ink); text-align: left;
    cursor: pointer; animation: un-rise .6s var(--un-ease) both;
  }
  @keyframes un-rise { from { opacity: 0; transform: translateY(20px); } }
  .un-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0 10px; font-size: var(--font-size-13); line-height: 1.5; color: var(--color-ink-muted); }
  .un-meta b { font-weight: var(--weight-medium); color: var(--color-accent); }
  .un-meta i { font-style: normal; color: color-mix(in srgb, var(--color-ink-muted) 75%, transparent); }
  .un-pic { display: block; margin-bottom: 14px; overflow: hidden; border-radius: var(--radius-8); background: var(--color-raised-1); aspect-ratio: 16 / 9; }
  .un-pic img { display: block; width: 100%; height: 100%; object-fit: cover; transition: transform .8s var(--un-ease); }
  .un-a:hover .un-pic img { transform: scale(1.035); }
  .un-a > strong {
    display: block; margin-top: 8px; font-size: var(--font-size-news-title); font-weight: var(--weight-bold); line-height: 1.24;
    letter-spacing: -.015em; text-wrap: balance; transition: color var(--duration-fast);
  }
  .un-a:hover > strong { color: var(--color-accent); }
  .un-excerpt {
    display: -webkit-box; margin-top: 10px; font-size: var(--font-size-16); line-height: var(--line-height-body);
    color: color-mix(in srgb, var(--color-ink) 64%, transparent); -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
  }
  .un-a:not(.is-hero).has-pic { display: grid; grid-template-columns: minmax(0, 1fr) 132px; grid-auto-rows: min-content; column-gap: 24px; }
  .un-a:not(.is-hero).has-pic > * { grid-column: 1; }
  .un-a:not(.is-hero).has-pic > .un-pic { grid-column: 2; grid-row: 1 / span 3; align-self: start; aspect-ratio: 1; margin: 4px 0 0; }
  .un-a.is-hero { grid-row: span 3; }
  .un-a.is-hero .un-pic { aspect-ratio: 16 / 8; margin-bottom: 20px; }
  .un-a.is-hero > strong { font-size: var(--font-size-news-lead); line-height: 1.08; letter-spacing: -.03em; }
  .un-a.is-hero .un-excerpt { margin-top: 18px; font-size: var(--font-size-18); -webkit-line-clamp: 6; }

  /* What was seen before: by month, titles only. */
  .un-cut { display: flex; align-items: center; gap: 18px; margin: 70px 0 6px; font-size: var(--font-size-14); color: color-mix(in srgb, var(--color-ink-muted) 80%, transparent); }
  .un-cut::after { content: ''; flex: 1; height: 1px; background: color-mix(in srgb, var(--color-ink) 10%, transparent); }
  .un-seen section { display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: 0 30px; margin-top: 38px; }
  .un-seen h2 { margin: 6px 0 0; font-size: var(--font-size-14); font-weight: var(--weight-regular); line-height: 1.5; color: var(--color-ink-muted); }
  .un-seen ul { list-style: none; margin: 0; padding: 0; columns: 3; column-gap: 60px; }
  .un-seen li { break-inside: avoid; padding: 6px 0 8px; }
  .un-seen li > button { display: block; width: 100%; padding: 0; border: 0; background: none; color: inherit; text-align: left; cursor: pointer; }
  .un-seen li strong {
    display: block; font-size: var(--font-size-news-list); font-weight: var(--weight-medium); line-height: 1.35;
    color: color-mix(in srgb, var(--color-ink) 70%, transparent); transition: color var(--duration-fast);
  }
  .un-seen li > button:hover strong { color: var(--color-ink); }
  .un-seen .un-meta { font-size: var(--font-size-12); color: color-mix(in srgb, var(--color-ink-muted) 78%, transparent); }
  .un-empty { margin: 9cqh 0 0; font-size: var(--font-size-18); line-height: 1.7; color: var(--color-ink-muted); }
  .un-empty .un-tool { color: var(--color-accent); font-size: var(--font-size-18); }
  .un-foot { display: flex; flex-wrap: wrap; gap: 4px 26px; margin-top: 70px; font-size: var(--font-size-12); color: color-mix(in srgb, var(--color-ink-muted) 78%, transparent); }

  /* Reading: one column, the post's own contents at the side. Painted in page order (no z-index): the reader after the
     page, the bottom words after the column. */
  .un-reader { position: absolute; inset: 0; display: flex; flex-direction: column; animation: un-fade var(--duration-base) ease; }
  @keyframes un-fade { from { opacity: 0; } }
  .un-reader-scroll {
    flex: 1 1 0; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--color-ink) 18%, transparent) transparent;
  }
  .un-col { width: min(780px, calc(100% - var(--un-pad) * 2)); margin: 0 auto; padding: 11cqh 0 130px; animation: un-rise .5s var(--un-ease); }
  .un-col > h2 { margin: 10px 0 22px; font-size: var(--font-size-news-post); font-weight: var(--weight-bold); line-height: 1.1; letter-spacing: -.025em; text-wrap: balance; }
  .un-col > .un-meta { font-size: var(--font-size-14); }
  .un-note { margin: 0 0 14px; font-size: var(--font-size-13); line-height: var(--line-height-body); color: var(--color-ink-muted); }
  .un-cover { display: block; width: 100%; max-height: 440px; margin: 0 0 26px; object-fit: cover; border-radius: var(--radius-12); background: var(--color-raised-1); }
  .un-prose { font-size: var(--font-size-18); line-height: 1.78; color: color-mix(in srgb, var(--color-ink) 86%, transparent); overflow-wrap: anywhere; user-select: text; }
  .un-prose :is(h1, h2, h3, h4, h5, h6) { margin: 1.7em 0 .5em; color: var(--color-ink); font-weight: var(--weight-medium); letter-spacing: -.01em; line-height: 1.3; scroll-margin-top: 30px; }
  .un-prose h1 { font-size: var(--font-size-28); }
  .un-prose h2 { font-size: var(--font-size-news-title); }
  .un-prose h3 { font-size: var(--font-size-22); }
  .un-prose :is(h4, h5, h6) { font-size: var(--font-size-18); }
  .un-prose p { margin: 0 0 16px; }
  .un-prose :is(ul, ol) { padding-left: 20px; }
  .un-prose li { margin: 8px 0; }
  .un-prose a { color: var(--color-accent); text-decoration: none; }
  .un-prose a:hover { color: var(--color-ink); }
  .un-prose img { max-width: 100%; height: auto; border-radius: var(--radius-8); }
  .un-prose blockquote {
    margin: 20px 0; padding: 2px 0 2px 22px; border: 0; border-left: 2px solid color-mix(in srgb, var(--color-ink) 22%, transparent);
    color: color-mix(in srgb, var(--color-ink) 70%, transparent);
  }
  .un-prose pre {
    max-width: 100%; padding: 16px 18px; border-radius: var(--radius-12); background: color-mix(in srgb, var(--color-ink) 6%, transparent);
    font-size: var(--font-size-14); line-height: var(--line-height-body); white-space: pre-wrap; overflow-wrap: anywhere;
  }
  /* Code at .86 of its line (old): 18 px text → 16, 14 px blocks and tables → 12. */
  .un-prose code { font-size: var(--font-size-16); }
  .un-prose :is(pre, table) code { font-size: var(--font-size-12); }
  .un-prose table { display: block; max-width: 100%; overflow: auto; border-collapse: collapse; border-radius: var(--radius-8); font-size: var(--font-size-14); }
  .un-prose :is(th, td) { padding: 9px 14px; border: 0; border-bottom: 1px solid color-mix(in srgb, var(--color-ink) 10%, transparent); text-align: left; }
  .un-tags { display: flex; flex-wrap: wrap; gap: 0 20px; margin: 30px 0 8px; }
  .un-tags .un-tool { color: var(--color-accent); }
  .un-next {
    display: block; width: 100%; margin-top: 56px; padding: 26px 0 0; border: 0; border-top: 1px solid color-mix(in srgb, var(--color-ink) 10%, transparent);
    background: none; color: var(--color-ink); text-align: left; cursor: pointer;
  }
  .un-next small { display: block; font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .un-next strong { display: block; margin-top: 6px; font-size: var(--font-size-news-title); font-weight: var(--weight-bold); line-height: 1.25; letter-spacing: -.015em; transition: color var(--duration-fast); }
  .un-next:hover strong { color: var(--color-accent); }
  .un-outline {
    position: absolute; left: var(--un-pad); top: calc(11cqh + 6px); width: calc((100cqw - 780px) / 2 - var(--un-pad) - 50px); max-width: 250px;
    max-height: calc(100cqh - 11cqh - 120px); overflow: hidden auto; scrollbar-width: none;
  }
  .un-outline h3 { margin: 0 0 8px; font-size: var(--font-size-12); font-weight: var(--weight-regular); line-height: 1.5; color: var(--color-ink-muted); }
  .un-outline nav { display: flex; flex-direction: column; gap: 2px; }
  .un-outline nav button {
    padding: 4px 0; border: 0; background: none; color: color-mix(in srgb, var(--color-ink) 40%, transparent); font-size: var(--font-size-13);
    line-height: 1.45; text-align: left; overflow-wrap: anywhere; cursor: pointer; transition: color var(--duration-fast);
  }
  .un-outline nav button:is([data-level="3"], [data-level="4"]) { padding-left: 14px; }
  .un-outline nav button:is(:hover, .is-active) { color: var(--color-ink); }
  .un-reader-tools { position: absolute; right: var(--un-pad); bottom: 30px; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 26px; }
  :is(.un-tool, .un-word, .un-a, .un-next, .un-field, .un-seen li > button, .un-outline nav button):focus-visible { outline: 2px solid var(--color-accent); outline-offset: 4px; border-radius: var(--radius-4); }

  @container (max-width: 1380px) {
    .un-front { grid-template-columns: 1.1fr 1fr; gap: 36px 48px; }
    .un-a.is-hero { grid-row: span 6; }
    .un-a.is-hero > strong { font-size: var(--font-size-news-lead-narrow); }
    .un-a > strong { font-size: var(--font-size-22); }
    .un-a:not(.is-hero).has-pic { grid-template-columns: minmax(0, 1fr) 104px; column-gap: 20px; }
    .un-excerpt { -webkit-line-clamp: 2; }
    .un-seen ul { columns: 2; }
  }
  @container (max-width: 900px) {
    h1 { font-size: var(--font-size-36); }
    .un-head { flex-direction: column; }
    .un-side { align-items: flex-start; max-width: none; }
    .un-words, .un-find { justify-content: flex-start; }
    .un-front { grid-template-columns: 1fr; }
    .un-a.is-hero { grid-row: auto; }
    .un-seen section { grid-template-columns: 1fr; gap: 6px; }
    .un-seen ul { columns: 1; }
  }
  @container (max-width: 1240px) { .un-outline { display: none; } }
  @media (max-width: 1100px) { .un { --un-pad: 28px; } }
  /* What the old screen drew under 1600 px: the contents keep their words, without the "In this post" line. */
  @media (max-width: 1600px) { .un-outline h3 { display: none; } }
  /* The app's "reduce motion" (src/styles.css .reduce-motion stopped every animation and transition of the old screen). */
  :host-context([data-motion=reduced]) * { animation: none; transition: none; }
`;var Ue="awiw.civitai.updates.visit",qe={items:[],sources:[],counts:{},facets:{tags:[],types:[]}},n={source:"all",query:"",type:"",tag:"",topicsOpen:!1,selected:"",detail:null,catalog:qe,loading:!0,since:null,ratingKey:"",cache:new Map},C=class extends G{static styles=[Q,Se];error="";detailError="";refreshing=!1;reading=!1;ratings=null;domain=I.get();headings=[];activeSection=0;stops=[];stopList=null;listWaiters=[];generation=0;detailSequence=0;detailRequest=null;searchTimer;freshTimer;autoRefresh=!1;resetList=!1;resetReader=!1;rereadAfterList="";readied=!1;onKey=e=>{e.key!=="Escape"||e.defaultPrevented||!this.isConnected||e.composedPath().some(t=>t instanceof HTMLDialogElement)||document.querySelector("dialog[open]")||(n.selected?(e.preventDefault(),this.closeDetail(),this.requestUpdate()):n.topicsOpen&&(e.preventDefault(),n.topicsOpen=!1,this.requestUpdate()))};connectedCallback(){if(super.connectedCallback(),this.generation++,n.since===null){n.since=0;try{let t=fe(JSON.parse(localStorage.getItem(Ue)||"null"),Date.now());n.since=t.since,localStorage.setItem(Ue,JSON.stringify(t.store))}catch{}}document.addEventListener("keydown",this.onKey),this.stops=[q.subscribe(({data:t})=>{t&&this.ratingsChanged(t)}),I.subscribe(t=>{this.domain=t,this.requestUpdate()})];let e=q.get().data;e&&(this.ratings={configured:e.configured===!0,levels:[...e.levels]}),this.autoRefresh=!0,this.watchList(),q.refresh()}disconnectedCallback(){super.disconnectedCallback(),this.generation++,this.detailSequence++,this.detailRequest?.abort(),this.detailRequest=null,this.stopList?.(),this.stopList=null;for(let e of this.stops)e();this.stops=[],clearTimeout(this.searchTimer),clearTimeout(this.freshTimer),document.removeEventListener("keydown",this.onKey),this.refreshing=!1,this.reading=!1,this.headings=[];for(let e of this.listWaiters.splice(0))e()}watchList(){this.stopList?.();let e=H({source:n.source,q:n.query,type:n.type,tag:n.tag});this.stopList=E(e).subscribe(t=>this.listRead(t))}stopWatchingList(){this.stopList?.(),this.stopList=null,clearTimeout(this.freshTimer)}listRead({data:e,error:t}){if(t)this.error=t.message,n.loading=!1;else if(e){n.catalog=e,n.loading=!1,this.error="";let i=e.items.find(p=>g(p)===n.selected);n.selected&&!i&&this.closeDetail();let o=n.detail?.item,l=i&&o&&(o.updatedAt!==i.updatedAt||o.bodyFetchedAt!==i.bodyFetchedAt);this.scheduleFresh(),this.rereadAfterList&&this.rereadAfterList===n.selected?this.read(n.selected,!1,!0):l&&!this.reading&&this.read(n.selected,!1,!0),this.rereadAfterList="",this.autoRefresh&&e.sources.some(p=>p.stale)&&!this.refreshing&&this.refresh("all",!1),this.autoRefresh=!1}this.requestUpdate();for(let i of this.listWaiters.splice(0))i()}nextList(){return new Promise(e=>{this.stopList?this.listWaiters.push(e):e()})}scheduleFresh(){clearTimeout(this.freshTimer);let e=me(n.catalog.items,Date.now());e!==null&&(this.freshTimer=setTimeout(()=>{this.requestUpdate(),this.scheduleFresh()},e))}applyFilters(){clearTimeout(this.searchTimer),this.resetList=!0,this.watchList()}async refresh(e="all",t=!0){if(this.refreshing)return;let i=this.generation;this.refreshing=!0,this.error="",this.requestUpdate();try{if(await le(e,t),i!==this.generation)return;let o=this.nextList();E(this.listKey()).nudge(),await o}catch(o){i===this.generation&&!k(o)&&(this.error=w(o).message)}finally{i===this.generation&&(this.refreshing=!1,this.requestUpdate())}}listKey(){return H({source:n.source,q:n.query,type:n.type,tag:n.tag})}closeDetail(){this.detailSequence++,this.detailRequest?.abort(),n.selected="",n.detail=null,this.reading=!1,this.detailError=""}async read(e,t=!1,i=!1){this.detailRequest?.abort();let o=this.generation,l=++this.detailSequence,p=n.selected!==e,d=n.cache.get(e),f=n.catalog.items.find(u=>g(u)===e);if(p&&(n.detail=d||null),n.selected=e,this.detailError="",p&&(this.resetReader=!0),!t&&!i&&d&&f&&d.item.updatedAt===f.updatedAt&&d.item.bodyFetchedAt===f.bodyFetchedAt&&!f.bodyStale){n.detail=d,this.reading=!1,this.requestUpdate();return}let v=this.detailRequest=new AbortController;this.reading=!0,this.requestUpdate();let[h,b]=e.split(":");try{let u=await(t?pe:de)(h,b,v.signal);if(o!==this.generation||l!==this.detailSequence)return;n.cache.set(e,u),n.detail=u,this.reading=!1;let m=n.catalog.items.find(x=>g(x)===e);m&&m.updatedAt===u.item.updatedAt&&(m.bodyFetchedAt=u.item.bodyFetchedAt,m.bodyStale=u.item.bodyUpdatedAt!==u.item.updatedAt,!m.bodyExcerpt&&typeof u.item.body=="string"&&(m.bodyExcerpt=u.item.body.replace(/\s+/g," ").trim().slice(0,280))),this.requestUpdate()}catch(u){o===this.generation&&l===this.detailSequence&&!k(u)&&(this.detailError=w(u).message,this.reading=!1,this.requestUpdate())}}refreshDetail(){let e=n.selected;if(!e.startsWith("changelog:")){this.read(e,!0);return}let t=this.generation;this.refresh("changelog").then(()=>{this.isConnected&&t===this.generation&&n.selected===e&&this.read(e,!1,!0)})}ratingsChanged(e){this.ratings={configured:e.configured===!0,levels:Array.isArray(e.levels)?[...e.levels]:[]};let t=JSON.stringify([e.configured,e.mask,e.revision]),i=n.ratingKey;if(n.ratingKey=t,!i||t===i){this.requestUpdate();return}this.generation++,this.detailSequence++,this.detailRequest?.abort(),clearTimeout(this.searchTimer),n.cache.clear(),this.refreshing=!1,this.reading=!1,n.catalog={...n.catalog,items:n.catalog.items.map(j)},n.detail&&(n.detail={...n.detail,item:j(n.detail.item)}),this.rereadAfterList=n.selected,this.watchList(),this.requestUpdate()}firstUpdated(){this.readied||(this.readied=!0,this.context?.ready())}updated(e){super.updated(e);let t=this.renderRoot;if(this.resetList){this.resetList=!1;let o=t.querySelector(".un-page");o&&(o.scrollTop=0)}if(this.resetReader){this.resetReader=!1;let o=t.querySelector(".un-reader-scroll");o&&(o.scrollTop=0)}let i=t.querySelector(".un-field");i&&i.value!==n.query&&t.activeElement!==i&&(i.value=n.query),this.syncOutline()}syncOutline(){let i=[...this.renderRoot.querySelectorAll(".un-prose :is(h1,h2,h3,h4)")].filter(l=>l.textContent.trim()).slice(0,64).map(l=>({level:l.tagName.slice(1),text:l.textContent.trim(),element:l}));i.length===this.headings.length&&i.every((l,p)=>l.level===this.headings[p].level&&l.text===this.headings[p].text&&l.element===this.headings[p].element)||(this.headings=i,this.outlineActive(),this.requestUpdate())}outlineActive(){let e=this.renderRoot.querySelector(".un-reader-scroll");if(!e||!this.headings.length)return;let t=e.getBoundingClientRect().top+48,i=0;for(let[o,l]of this.headings.entries())l.element.getBoundingClientRect().top<=t&&(i=o);i!==this.activeSection&&(this.activeSection=i,this.requestUpdate())}scrollSection(e){let t=this.headings[e]?.element,i=this.renderRoot.querySelector(".un-reader-scroll");!t||!i||i.scrollTo({top:Math.max(0,i.scrollTop+t.getBoundingClientRect().top-i.getBoundingClientRect().top-16),behavior:"smooth"})}get since(){return n.since||0}fresh=e=>ge(e,Date.now(),this.since);filtered(){return!!(n.query||n.type||n.tag||n.source!=="all")}tool(e,t,i=!1,o){return s`<button class="un-tool" type="button" ?disabled=${i} aria-pressed=${o?.pressed===void 0?c:String(o.pressed)} @click=${t}>${e}</button>`}pick(e,t=!1){Object.assign(n,e),n.topicsOpen=!1,t&&this.closeDetail(),this.applyFilters(),this.requestUpdate()}meta(e){let t=S(["justmaier","civitaiofficial"].includes(e.source)?"articles":e.source);return s`<span class="un-meta">${e.author&&e.author!=="Civitai"?`${t} · ${e.author}`:t} · ${U(e.publishedAt)}${this.fresh(e)?s`<b>${a("new")}</b>`:c}${e.sticky?s`<i>${a("pinned")}</i>`:c}${e.bodyCached?c:s`<i>${a("notSaved")}</i>`}</span>`}headline(){let e=n.catalog.items,t=e.filter(this.fresh).length,i=this.since,o=n.loading&&!e.length?a("reading"):t?a("newCount",{count:t}):this.filtered()?a("found",{count:e.length}):a("nothingNew"),l=i?a("since",{date:U(new Date(i).toISOString())}):a("lastWeek"),p=[n.source!=="all"?S(n.source):"",n.type,n.tag,n.query?`“${n.query}”`:""].filter(Boolean),d=p.length?s`${a("showingOnly")} · ${p.join(" · ")} ${this.tool(a("showEverything"),()=>this.pick({query:"",type:"",tag:"",source:"all"}))}`:t?a("allHere",{window:l}):a("noneHere",{window:l});return s`<h1>${o}</h1><p class="un-sub">${d}</p>`}word(e,t,i,o){return s`<button type="button" class="un-word" aria-expanded=${o?.expanded===void 0?c:String(o.expanded)} aria-pressed=${String(t)} @click=${i}>${e}</button>`}head(){let e=n.catalog,t=e.facets.types.filter(N),i=e.facets.tags.filter(N);return s`<header class="un-head"><div class="un-headline"><small class="un-eyebrow">${a("eyebrow")}</small><div>${this.headline()}</div></div>
      <div class="un-side">
        <button type="button" class="un-tool un-ratings" title=${a("ratingsTitle")} @click=${()=>oe()}>${a("showing")} · ${re(this.ratings)}</button>
        <nav class="un-words" aria-label=${a("sources")}>${we.map(o=>s`<button type="button" class="un-word" aria-pressed=${String(n.source===o)}
          @click=${()=>this.pick({source:o,type:"",tag:""})}>${S(o)}<small>${ke(e,o)}</small></button>`)}</nav>
        <form class="un-find" @submit=${o=>{o.preventDefault(),n.query=String(new FormData(o.target).get("q")||""),this.applyFilters(),this.requestUpdate()}}>
          <input class="un-field" name="q" .value=${ne(n.query)} aria-label=${a("find")} placeholder=${a("findPlaceholder")} autocomplete="off" @input=${o=>this.typed(o.target.value)}>
          <span class="un-words">${t.map(o=>this.word(o,n.type===o,()=>this.pick({type:n.type===o?"":o},!0)))}${i.length?this.word(n.tag?`${a("topic")} · ${n.tag}`:a("topics"),!!n.tag,()=>{n.topicsOpen=!n.topicsOpen,this.requestUpdate()},{expanded:n.topicsOpen}):c}</span>
        </form>
        <div class="un-words"><span class="un-busy" role="status">${n.loading?a("readingSaved"):this.refreshing?a("checking"):""}</span>${this.tool(this.refreshing?a("fetching"):a("fetchNew"),()=>{this.refresh()},this.refreshing)}</div>
      </div></header>`}typed(e){n.query=e,this.stopWatchingList(),clearTimeout(this.searchTimer),this.searchTimer=setTimeout(()=>{this.applyFilters(),this.requestUpdate()},250)}topics(){if(!n.topicsOpen)return c;let e=n.catalog.facets.tags.filter(N);return s`<div class="un-topics"><small>${a("topicsCount",{count:e.length})}</small><span class="un-topic-words">${this.tool(a("anyTopic"),()=>this.pick({tag:""},!0),!1,{pressed:!n.tag})}${e.map(t=>this.tool(t,()=>this.pick({tag:t},!0),!1,{pressed:n.tag===t}))}</span></div>`}status(){let e=n.catalog.sources.filter(t=>t.error);return!this.error&&!e.length?c:s`<div class="un-status">${this.error?s`<p class="un-warn" role="alert">${this.error} ${this.tool(a("readAgain"),()=>se(this.listKey()))}</p>`:c}${e.map(t=>s`<p class="un-warn" role="alert">${S(t.id)} · ${t.count?a("unreachable",{count:t.count}):t.error} ${this.tool(a("tryAgain"),()=>{this.refresh(t.id)},this.refreshing)}</p>`)}</div>`}front(){let e=n.catalog.items.filter(this.fresh);if(!e.length)return c;let t=e.map(i=>[g(i),i.title,i.previewUrl,i.bodyExcerpt,i.sticky,i.bodyCached].join("|")).join(`
`);return R(t,s`<div class="un-front">${e.map((i,o)=>{let l=xe(i,!o);return s`<button type="button" class="un-a${o?"":" is-hero"}${i.previewUrl?" has-pic":""}" style=${`animation-delay:${Math.min(o,12)*60}ms`} @click=${()=>{this.read(g(i))}}>${i.previewUrl?s`<span class="un-pic"><img src=${i.previewUrl} alt="" loading="lazy" decoding="async" @error=${this.hidePicture}></span>`:c}${this.meta(i)}<strong>${i.title}</strong>${l?s`<span class="un-excerpt">${l}</span>`:c}</button>`})}</div>`)}hidePicture=e=>{let t=e.target;(t.closest(".un-pic")||t).hidden=!0};seen(){let e=n.catalog.items,t=e.filter(o=>!this.fresh(o));if(!e.length){let o=n.loading?a("reading"):this.refreshing?a("readingCivitai"):this.filtered()?a("noMatch"):a("noneSaved");return s`<div class="un-seen"><p class="un-empty">${o}${!n.loading&&!this.refreshing&&!this.filtered()?s` ${this.tool(a("fetchNews"),()=>{this.refresh()})}`:c}</p></div>`}let i=ye(t,o=>o.sticky?a("pinned"):he(o.publishedAt));return s`<div class="un-seen">${t.length&&t.length<e.length?s`<p class="un-cut">${a("seenBefore")}</p>`:c}${i.map(o=>s`<section><h2>${o.key}</h2><ul>${o.items.map(l=>s`<li><button type="button" @click=${()=>{this.read(g(l))}}><strong>${l.title}</strong>${this.meta(l)}</button></li>`)}</ul></section>`)}</div>`}foot(){let e=n.catalog,t=e.sources.find(o=>o.id==="articles"),i=[e.observedAt?a("lastChecked",{time:D(e.observedAt)}):"",t?a("archived",{archived:t.archived||0,count:t.count||0})+(t.archivePending?a("archiving",{count:t.archivePending}):""):"",a("offline")].filter(Boolean);return s`<footer class="un-foot">${i.map(o=>s`<span>${o}</span>`)}</footer>`}render(){let e=!!n.selected;return s`<div class="un" data-read=${String(e)}><div class="un-page"><div class="un-sheet">${this.head()}${this.topics()}${this.status()}${this.front()}${this.seen()}${this.foot()}</div></div>
      ${e?$e({host:this,selected:n.selected,detail:n.detail,items:n.catalog.items,reading:this.reading,detailError:this.detailError,fresh:this.fresh,headings:this.headings,active:this.activeSection,domain:this.domain,onScroll:()=>this.outlineActive(),onSection:t=>this.scrollSection(t),onSelect:t=>{this.read(t)},onTopic:(t,i)=>this.pick(i?{tag:t}:{type:t},!0),onClose:()=>{this.closeDetail(),this.requestUpdate()},onRefetch:()=>this.refreshDetail()}):c}</div>`}};customElements.define("awiw-civitai-updates",C);var T=null,K=null;function bt(r,e){Le(),K=e,e.pageClass("civitai-category-page",!0),T=new C,T.context=e,r.replaceChildren(T)}function Le(){T?.remove(),T=null,K?.pageClass("civitai-category-page",!1),K=null}export{bt as mount,Le as unmount};
/*! Bundled license information:

lit-html/directives/keyed.js:
  (**
   * @license
   * Copyright 2021 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

lit-html/directives/unsafe-html.js:
  (**
   * @license
   * Copyright 2017 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)
*/
