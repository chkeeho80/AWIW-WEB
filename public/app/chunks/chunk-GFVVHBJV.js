import{c as x}from"./chunk-42HT5PU2.js";import{a as y,b as f}from"./chunk-HN7MFEIB.js";import{c as b}from"./chunk-EKDTIQ3P.js";import{c as i,k as h}from"./chunk-NQ2OD2AA.js";import{b as p,c as l,f as c,k as w}from"./chunk-5JIVI2PG.js";function m(a){a instanceof HTMLDialogElement&&queueMicrotask(()=>{if(!(!a.isConnected||a.open)&&(a.showModal(),a.hasAttribute("data-neutral-focus"))){let e=a.getRootNode().activeElement;e instanceof HTMLElement&&a.contains(e)&&e.blur()}})}function U(a,e,r,t,n=!1,o){return l`<dialog class=${"library-dialog "+a} aria-label=${e} ?data-neutral-focus=${a==="link-search"} ${f(m)}
    @cancel=${s=>{s.preventDefault(),n||r()}}>
    <header><div><h2>${e}</h2>${o?l`<p>${o}</p>`:null}</div><button type="button" ?disabled=${n} @click=${r}>${i("닫기","Close")}</button></header>
    ${t}
  </dialog>`}var u=p`
  min-width:0; width:100%; font-family:inherit; font-size:var(--font-size-13);
  border-radius:var(--radius-7); background:var(--color-curate-picture); color:var(--color-library-dialog-ink);
`,j=p`
  .library-dialog {
    margin:auto; max-width:none; max-height:calc(var(--awiw-viewport-height) - 32px);
    border:1px solid var(--color-letter-image-line); border-radius:var(--radius-12);
    background:var(--dialog-surface,var(--color-letter-image-ground)); color:var(--color-library-dialog-ink); overflow:auto;
    font-size:var(--font-size-14); line-height:1.5; box-shadow:var(--shadow-library-dialog);
  }
  .library-dialog[open] { display:flex; flex-direction:column; gap:var(--dialog-gap,12px); }
  .library-dialog::backdrop { background:var(--color-chain-scrim); backdrop-filter:blur(3px); }
  .library-dialog header { display:flex; flex:none; align-items:var(--header-align,center); justify-content:space-between; gap:10px; }
  .library-dialog h2 { letter-spacing:var(--tracking-library-heading); font-size:var(--dialog-heading,var(--font-size-20)); font-weight:640; margin:var(--heading-space,0) 0 0; line-height:1.3; }
  .library-dialog header p { margin:6px 0 0; line-height:1.6; font-size:var(--dialog-note,var(--font-size-12)); color:var(--color-library-muted); overflow-wrap:anywhere; }
  .link-content :is(input,select) { ${u} border:1px solid var(--color-letter-image-line); }
  .library-dialog header button,.link-content form button {
    flex:none; font-size:var(--font-size-13); font-weight:var(--button-weight,520); line-height:1.4; padding:8px 12px;
    background:var(--button-fill,var(--color-raised-2));
  }
  .library-dialog header button { border:1px solid var(--color-letter-image-line); border-radius:var(--radius-search-picture); }
  .link-content form button { border:1px solid transparent; border-radius:var(--radius-8); }
  .compare footer { display:flex; align-items:center; flex:none; gap:var(--footer-gap,10px); justify-content:end; }
  .library-dialog button:disabled { opacity:.48; cursor:default; }
  .library-dialog button:not(:disabled):hover { filter:brightness(1.12); }
  .library-dialog ul { list-style:none; margin:0; padding:0; max-height:calc(var(--awiw-viewport-height)*.45); overflow:auto; }
  .library-dialog li { display:grid; gap:4px; padding:7px 0; overflow-wrap:anywhere; }
  .library-dialog .main-action { --button-fill:var(--color-accent); --button-weight:600; color:var(--color-on-accent); }
`;var N=p`
  .file-action {
    margin:auto; pointer-events:auto; font-size:var(--font-size-14); line-height:1.5; max-height:calc(var(--awiw-viewport-height) - 32px); max-width:none; overflow:auto;
    border:none; border-radius:var(--radius-24); color:var(--color-table-ink);
    background:var(--color-file-dialog); backdrop-filter:blur(30px) saturate(1.3); box-shadow:var(--shadow-file-dialog);
  }
  .file-action[data-move] { width:min(560px,calc(var(--awiw-viewport-width) - 32px)); padding:26px 26px 20px; gap:18px; }
  .file-action:not([data-move]) { width:min(480px,calc(var(--awiw-viewport-width) - 48px)); padding:24px 24px 20px; gap:16px; }
  .file-action[open] { display:flex; flex-direction:column; }
  @container style(--motion:full) { .file-action[open] { animation:file-in .38s cubic-bezier(.2,.9,.2,1) both; } }
  @keyframes file-in { from { opacity:0; transform:translateY(14px) scale(.98); } }
  .file-action::backdrop { background:var(--color-file-backdrop); backdrop-filter:blur(8px); }
  .file-action header,.file-action footer { display:flex; gap:8px; align-items:start; flex:none; }
  .file-action header { justify-content:space-between; }
  .file-action footer { justify-content:flex-end; padding-top:6px; flex-wrap:wrap; }
  .file-action header span { display:block; margin-bottom:6px; font-size:var(--font-size-12); font-weight:500; color:var(--color-table-dim); }
  .file-action:not([data-move]) header span { color:var(--color-file-step); }
  .file-action h2 { margin:0; font-size:var(--font-size-20); overflow-wrap:anywhere; font-weight:640; letter-spacing:var(--tracking-library-heading); line-height:1.3; color:var(--color-library-dialog-ink); }
  .file-action section { min-height:0; overflow:auto; overscroll-behavior:contain; }
  .file-action:not([data-move]) section { display:grid; gap:14px; }
  .file-action[data-move] section { padding-right:4px; }
  :where(.file-action) p { margin:0 0 12px; font-size:var(--font-size-13); line-height:1.6; color:var(--color-table-folder); }
  .file-empty { margin:0 0 12px; font-size:var(--font-size-13-5); color:var(--color-table-dim); }
  .file-action [role=alert],.file-target { border-left:2px solid var(--file-stripe,var(--color-table-candidate)); padding-left:12px; }
  .file-location + .file-empty { padding:0 10px; margin-bottom:24px; }
  .file-warnings { display:grid; }
  .file-warnings p { margin:0 0 4px; color:var(--color-table-candidate); font-size:var(--font-size-search-file); }
  .file-action small.file-used { color:var(--color-table-candidate); }
  div.file-target { --file-stripe:var(--color-line-strong); display:grid; gap:5px; margin-bottom:12px; }
  .file-target strong { font-weight:700; }
  .file-target small { font-size:var(--font-size-file-caption); color:var(--color-library-muted); }
  .file-action section>small { display:block; }
  .delete-preview + small { text-align:center; margin-top:-6px; }
  .file-notice { margin-bottom:-12px; padding-right:4px; }
  .file-notice [role=alert] { color:var(--color-file-step); margin:6px 0 0; padding-block:0; line-height:1.4; }
  .file-action[data-move] .file-report ul { margin-bottom:10px; }
  .file-count { line-height:1.6; font-weight:500; font-size:var(--font-size-search-file); color:var(--color-table-dim); }
  .file-action label { display:grid; line-height:1.6; gap:8px; font-size:var(--font-size-search-file); color:var(--color-table-dim); }
  .file-action select { ${u} min-height:42px; padding:0 14px; border:0; }
  .file-children { display:grid; grid-template-columns:minmax(0,1fr); gap:2px; max-height:200px; overflow:auto; margin-bottom:12px; scrollbar-width:thin; }
  .file-child { display:block; height:36px; padding:0 12px; border:0; border-radius:var(--radius-12); background:none; text-align:left; font-weight:400; line-height:1.4; color:var(--color-table-ink); font-size:var(--font-size-13-5); overflow-wrap:anywhere; }
  .file-child:hover:not(:disabled) { background:var(--color-reel-5); }
  .file-location { display:flex; align-items:center; gap:10px; margin:12px 0; }
  .file-location code { font-size:var(--font-size-12); color:var(--color-table-skip); overflow-wrap:anywhere; }
  .file-action ul { margin:0; padding:0; max-height:132px; overflow:auto; scrollbar-width:thin; list-style:none; }
  .file-action[data-move] ul { max-height:200px; margin-bottom:16px; }
  .file-action li { padding:9px 0; border-top:1px solid var(--color-table-source-line); overflow-wrap:anywhere; }
  .file-action .file-report { padding-bottom:16px; }
  .file-action li strong { font-size:var(--font-size-14); font-weight:600; }
  .file-action :where(small) { line-height:1.6; font-size:var(--font-size-12); color:var(--color-table-quiet); overflow-wrap:anywhere; }
  .file-action li small { display:block; margin-top:3px; font-size:var(--font-size-studio-hint); }
  .file-action button:disabled { opacity:.4; cursor:default; }
  .file-action :where(button:not(.risk,.recycle,.cancel)):enabled:hover { filter:brightness(1.12); }
  :is(.risk,.recycle,.cancel):enabled:hover { background:var(--hover-bg,var(--color-table-pick-hover)); color:var(--hover-ink,var(--color-table-white)); }
  .file-action button:not(:disabled):active { transform:scale(.97); }
  .file-action :where(button:not([role=switch],[role=checkbox],.rr-all,.file-child)) {
    line-height:1.4; height:38px; padding:0 18px; border-radius:var(--radius-pill);
    font-size:var(--font-size-13-5); transition:background .15s,color .15s,transform .2s;
  }
  .file-action :where(button:not([role=switch],[role=checkbox],.rr-all,.record-confirm,.file-child)) {
    background:var(--color-table-source-line); color:var(--color-table-ink); font-weight:500;
  }
  .file-location button { height:32px; padding:0 13px; }
  .file-action header button { height:32px; padding:0 14px; background:none; color:var(--color-table-dim); }
  .file-action .main-action { background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; }
  .file-action .risk { --hover-bg:var(--color-file-risk-hover); --hover-ink:var(--color-records-9); margin-right:auto; padding:0 12px; background:none; color:var(--color-file-permanent); }
  .file-action .risk[aria-pressed=true] { --hover-bg:var(--color-file-risk-pressed); --hover-ink:var(--color-file-risk-confirm); color:var(--hover-ink); background:var(--hover-bg); font-weight:600; }
  .file-action .recycle { --hover-bg:var(--color-file-remove-hover); background:var(--color-file-remove); color:var(--color-table-white); font-weight:600; }
  .delete-preview { height:200px; display:grid; place-items:center; margin-top:2px; }
  .delete-preview figure { grid-area:1/1; position:relative; margin:0; width:200px; height:200px; overflow:hidden; border-radius:var(--radius-16);
    display:grid; place-items:center; background:var(--color-file-stack); box-shadow:var(--shadow-file-stack);
    transform:translateX(calc(var(--offset)*34px)) rotate(calc(var(--offset)*7deg)); }
  @container style(--motion:full) {
    /* Stagger the entrance only. The resting card must paint its image without a retained animation. */
    .delete-preview figure { animation:file-deal .42s cubic-bezier(.2,.9,.2,1) backwards;
      transition:transform .26s cubic-bezier(.4,0,.6,1),opacity .26s,filter .26s; }
  }
  .file-action[data-leaving] { transition:opacity .26s; opacity:0; }
  .file-action[data-leaving] figure { transform:translateY(26px) scale(.82) rotate(calc(var(--offset)*7deg)); opacity:0; filter:blur(2px); }
  @keyframes file-deal { from { opacity:0; transform:translateY(10px) scale(.94) rotate(0deg); } }
  .delete-preview figure:not(:has(img)) { width:150px; height:150px; }
  .delete-preview span { position:absolute; font-size:var(--font-size-12); font-weight:600; letter-spacing:.08em; color:var(--color-table-dim); }
  .delete-preview img { position:relative; display:block; width:100%; height:100%; object-fit:cover; }
  .delete-preview figure:only-child:has(img) { width:auto; max-width:100%; background:none; }
  .delete-preview figure:only-child img { width:auto; max-width:100%; height:200px; object-fit:contain; }
  .file-action [role=switch] { display:flex; text-align:left; align-items:start; gap:14px; padding:14px 16px; border-radius:var(--radius-16); background:var(--color-file-stack); }
  .file-action [role=switch] i { flex:none; width:38px; height:22px; margin-top:1px; border-radius:var(--radius-pill); background:color-mix(in srgb,var(--color-table-white) 16%,transparent); transition:background .2s; }
  .file-action [role=switch] i:after { content:""; display:block; margin:3px; width:16px; height:16px; border-radius:50%; background:var(--color-table-white); transition:transform .24s cubic-bezier(.3,1.4,.5,1); }
  .file-action [aria-checked=true] i { background:var(--color-file-remove); }
  .file-action [aria-checked=true] i:after { transform:translateX(16px); }
  .file-action [role=switch] span { display:grid; gap:3px; font-size:var(--font-size-14); }
  .file-action [role=switch] b { font-weight:600; }
  .file-action [role=switch] small { color:var(--color-table-dim); }

  .rr-head{ display:flex; align-items:center; justify-content:space-between; gap:12px; margin:0 0 8px; }.rr-head .file-count{ margin:0; }
  .rr-all{ padding:5px 12px; border:0; border-radius:var(--radius-pill); background:var(--color-table-source-line); color:var(--color-records-1); font:inherit; font-size:var(--font-size-12); cursor:pointer; transition:background .16s; }.rr-all:hover{ background:var(--color-records-2); }
  .rr-list{ box-sizing:border-box; grid-template-columns:minmax(0,1fr); max-height:min(380px,calc(var(--awiw-viewport-height) - 340px)); overflow:auto; padding:2px 4px 2px 0; display:grid; gap:10px; }
  .rr-group{ display:grid; grid-template-columns:minmax(0,1fr); gap:2px; }
  .rr-row,.rr-folder{ box-sizing:border-box; min-width:0; display:flex; align-items:center; gap:10px; width:100%; min-height:32px; border:0; border-radius:var(--radius-9); font:inherit; text-align:left; cursor:pointer; transition:background .16s,opacity .2s; }
  .rr-row span,.rr-folder span{ min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .rr-row{ background:none; color:var(--color-records-1); font-size:var(--font-size-13); padding:5px 10px 5px 34px; opacity:.42; }.rr-row.is-on{ opacity:1; }
  .rr-row:hover,.rr-folder:hover{ background:var(--color-records-3); }
  .rr-folder{ padding:5px 10px; font-size:var(--font-size-12); color:var(--color-table-loading); background:var(--color-records-4); }.rr-folder em{ margin-left:auto; flex:none; font-style:normal; font-variant-numeric:tabular-nums; color:var(--color-records-5); }
  .rr-tick{ flex:none; display:grid; place-items:center; width:16px; height:16px; border-radius:var(--radius-50pct); box-shadow:var(--shadow-records-6); transition:background .16s,box-shadow .16s; }
  .rr-tick svg{ width:12px; height:12px; fill:none; stroke:var(--color-table-dark); stroke-width:2.2; stroke-linecap:round; stroke-linejoin:round; opacity:0; transition:opacity .16s; }
  :is(.rr-row,.rr-folder).is-on .rr-tick{ background:var(--color-records-7); box-shadow:none; }:is(.rr-row,.rr-folder).is-on .rr-tick svg{ opacity:1; }
  .rr-folder.is-some .rr-tick{ box-shadow:var(--shadow-records-8); background:radial-gradient(circle,var(--color-records-7) 0 3px,transparent 3.5px); }
  :is(.rr-row,.rr-folder,.rr-all,.file-child){ --focus-gap:-2px; }
  .record-confirm{ background:var(--color-table-risk); color:var(--color-records-9); font-weight:600; }
  .record-confirm:hover:not(:disabled){ background:var(--color-records-10); color:var(--color-table-white); }
  .file-summary{ font-size:var(--font-size-13-5); }
  p.file-count{ margin-bottom:6px; }
`;function k(a){let e=new Set;return a.filter(r=>{let t=r.kind+":"+r.assetId;return!r.assetId||e.has(t)?!1:(e.add(t),!0)})}async function z(a,e,r){let t=new URLSearchParams({kind:a,...e.sourceId?e:{}});return h("/api/asset-moves/destinations?"+t,{signal:r,cache:"no-store"})}var I=a=>a==="move"?"/api/asset-moves/":"/api/asset-deletions/";async function S(a,e,r,t){let o={items:e.map(({kind:d,assetId:M})=>({kind:d,assetId:M})),...a==="move"?{destination:r}:{deleteMetadata:t}},{review:s}=await h(I(a)+"review",{body:o,cache:"no-store"});if(!s?.id||!s.nonce)throw new Error("Invalid review");return s}async function R(a,e){let r={reviewId:e.id,nonce:e.nonce,...a==="move"?{}:{mode:a}},t=await h(I(a)+"apply",{body:r,cache:"no-store"}),n=(t.assets||[t.asset]).filter(Boolean).map(o=>o.id||o.assetId).filter(Boolean);return{outcome:t.operation,ids:n}}var $="awiw.assetDelete.records";function v(a){try{if(a===void 0)return localStorage.getItem($)!=="0";b(localStorage,$,a?"1":"0")}catch{}return a??!0}var P=a=>{let e=a.name||i("이름 없음","Untitled");return a.kind==="canvas"?i(`캔버스 ‘${e}’`,`canvas ‘${e}’`):a.kind==="post"?i(`스튜디오 초안 ‘${e}’`,`Studio draft ‘${e}’`):a.kind==="character"?i(`캐릭터 ‘${e}’`,`character ‘${e}’`):a.kind==="video"?i(`영상 작품 ‘${e}’`,`video work ‘${e}’`):i(`음악 작품 ‘${e}’`,`music work ‘${e}’`)},g=a=>{let e=[...new Map(a.map(t=>[t.kind+t.id,t])).values()],r=e.length-4;return e.slice(0,4).map(P).join(", ")+(r>0?i(` 외 ${r}곳`,` and ${r} more`):"")};function D({uses:a=[],usesComplete:e=!0},r){let t=new Set(a.map(n=>n.assetId)).size;return[...t?[r===1?i(`${g(a)}에서 쓰고 있어요. 지우면 거기서도 사라져요.`,`Used in ${g(a)}. It will be gone there too.`):i(`${t}개는 ${g(a)}에서 쓰고 있어요. 지우면 거기서도 사라져요.`,`${t} of these are used in ${g(a)}. They will be gone there too.`)]:[],...e?[]:[i("쓰는 곳을 다 확인하지는 못했어요.","Not every place that may use it could be checked.")]]}var A=a=>!!(a.items||a.results)?.some(e=>e.error),E=class{state;timer=0;toast;cancel=y();signal;update;applied;constructor(e,r,t,n){this.toast=n,this.update=r,this.signal=e,this.applied=t,e.addEventListener("abort",()=>{clearTimeout(this.timer),this.state=void 0},{once:!0})}open(e,r){let t=k(r);!t.length||this.state||this.signal.aborted||(this.state={items:t,move:e,place:{sourceId:"",relativePath:""},sources:[],folders:[],busy:!1,records:v(),sure:!1,error:""},e?this.browse(""):this.update())}close=()=>{clearTimeout(this.timer),this.state=void 0,this.update()};async busy(e){let r=this.state;if(!(!r||r.busy||r.result)){r.busy=!0,r.error="",this.update();try{await e(r)}catch(t){r.error=t.message,r.review=void 0}finally{this.state===r&&(r.busy=!1,r.sure=!1,this.update())}}}browse(e,r=""){return this.busy(async t=>{t.place={sourceId:e,relativePath:r},t.folders=[],t.review=void 0;let n=await z(t.items[0].kind,t.place,this.signal);t.sources=n.sources||t.sources,t.folders=n.folders||[],t.place={sourceId:n.sourceId||e,relativePath:n.relativePath??r}})}act(e){let r=this.state;if(!(!r||r.busy)){if(clearTimeout(this.timer),e==="permanent"&&!r.sure){r.sure=!0,this.update(),this.timer=window.setTimeout(()=>{r.sure=!1,this.update()},4e3);return}this.busy(async t=>{if(e==="move"&&!t.place.sourceId||(t.mode=e,!t.review&&(t.review=await S(e,t.items,t.place,t.records),this.state!==t||t.move||D(t.review,t.items.length).length)))return;let{outcome:n,ids:o}=await R(e,t.review);if(this.state===t){if(this.applied(o,!t.move),n.status==="completed"){if(!t.move&&!w()&&(t.leaving=!0,this.update(),await new Promise(s=>window.setTimeout(s,260)),this.state!==t))return;this.toast(t.move?i("파일을 이동했습니다.","Files moved."):e==="permanent"?i("영구 삭제했어요.","Deleted for good."):t.records?i("기록과 함께 휴지통으로 보냈어요.","Sent to the Recycle Bin with its record."):i("휴지통으로 보냈어요.","Sent to the Recycle Bin.")),this.close();return}t.result=n,t.move&&(t.error=!A(n)&&n.error||i("일부 파일을 이동하지 못했습니다.","Some files could not be moved."))}}).then(()=>{e==="move"&&this.state===r&&this.cancel.value?.focus()})}}path(e){let{sourceId:r,relativePath:t}=e.place,n=e.sources?.find(o=>o.id===r)?.path||"";return t?n+"/"+t:n}destination(e){let{sourceId:r,relativePath:t}=e.place,n=t.split(/[\\/]/).slice(0,-1).join("/");return l`<label>${i("등록된 폴더","Registered folder")}
      <select ?disabled=${e.busy} @change=${o=>this.browse(o.target.value)}>
        <option value="">${i("폴더 선택","Choose a folder")}</option>
        ${e.sources?.map(o=>l`<option value=${o.id} .selected=${r===o.id}>${o.name&&o.name!==o.path?o.name+" · "+o.path:o.path}</option>`)}
      </select></label>
      ${r?l`<div class="file-location">${n!==t?l`<button ?disabled=${e.busy} @click=${()=>this.browse(r,n)}>↑ ${i("상위 폴더","Parent folder")}</button>`:c}
        <code>${this.path(e)}</code></div>
        ${e.folders?.length?l`<div class="file-children">${e.folders.map(o=>l`<button class="file-child" ?disabled=${e.busy} @click=${()=>this.browse(r,o.relativePath)}>▸ ${o.name}</button>`)}</div>`:l`<p class="file-empty">${e.busy?i("폴더 불러오는 중…","Loading folders…"):i("하위 폴더가 없습니다. 현재 폴더를 선택할 수 있습니다.","No subfolders. You can use this folder.")}</p>`}`:l`<p class="file-empty">${i("등록된 폴더를 선택한 뒤 필요한 하위 폴더로 들어가세요.","Choose a registered folder, then open a subfolder if needed.")}</p>`}
      <small>${i("파일명은 유지합니다. 이동 전에 같은 이름의 파일이 있는지 확인합니다.","Files keep their names. Name conflicts are checked before moving.")}</small>`}moving(e){let{review:r,busy:t}=e;return l`<section>${r?l`
      <div class="file-target"><small>${i("대상 폴더","Destination")}</small><strong>${this.path(e)}</strong></div>
      <ul>${r.items?.map(n=>l`<li><strong>${n.name||n.file||n.assetId}</strong>
        ${n.files?.map(o=>l`<small>${o.from||o.path} → ${o.to||o.destination}</small>`)}</li>`)}</ul>
      <p class="file-target">${i("메타데이터·즐겨찾기·자산 연결을 유지합니다. 같은 이름의 기존 파일은 덮어쓰지 않습니다.","Metadata, favorites and library links are preserved. Existing files will never be overwritten.")}</p>
      ${r.warnings?.map(n=>l`<small>${n}</small>`)}`:this.destination(e)}</section>
      <footer>${r?l`<button ?disabled=${t} @click=${()=>{e.review=void 0,this.update()}}>${i("폴더 변경","Change folder")}</button>`:c}
        <button class="main-action" ?disabled=${t||!e.place.sourceId} @click=${()=>this.act("move")}>
        ${r?t?i("이동 중…","Moving…"):i("파일 이동","Move files"):t?i("확인 중…","Checking…"):i("이동 확인","Review move")}</button></footer>`}removing(e){let r=e.items.slice(0,4),t=e.review?D(e.review,e.items.length):[],n=e.review?.uses||[];return l`<section>
      <div class="delete-preview" aria-hidden="true">${r.map((o,s)=>l`
        <figure style=${"--offset:"+(s-(r.length-1)/2)+";animation-delay:"+s*45+"ms"}>
          <span>${((o.file||o.name||"").match(/\.([a-z0-9]{1,5})$/i)?.[1]||(o.kind==="model"?"model":"")).toUpperCase()}</span>
          ${o.kind==="image"?l`<img src=${o.thumbnailUrl||x(o.assetId)} alt="" @error=${d=>d.target.remove()}>`:c}

        </figure>`)}</div>
      ${e.items.length===1?l`<small>${e.items[0].path}</small>`:l`<ul>${e.items.map(o=>{let s=n.filter(d=>d.assetId===o.assetId);return l`<li><strong>${o.name||o.file}</strong><small>${o.path}</small>${s.length?l`<small class="file-used">${g(s)}</small>`:c}</li>`})}</ul>`}
      <button role="switch" aria-checked=${e.records} ?disabled=${e.busy}
        @click=${()=>{e.records=v(!e.records),e.review=void 0,e.error="",e.sure=!1,this.update()}}>
        <i></i><span><b>${i("기록도 함께 지우기","Delete the library record too")}</b>
        <small>${e.records?i("메타데이터·즐겨찾기·컬렉션 연결까지 지워요. 기록은 휴지통에서 되살릴 수 없어요.","Metadata, favourite and collection links go too. Records cannot be restored from the Recycle Bin."):i("라이브러리에 ‘파일 없음’ 기록이 남아요. 나중에 따로 지울 수 있어요.","A missing record stays in the library. You can remove it later.")}</small></span></button>
      ${t.length?l`<div class="file-warnings" role="alert">${t.map(o=>l`<p>${o}</p>`)}</div>`:c}</section>
      <footer><button class="risk" aria-pressed=${e.sure} ?disabled=${e.busy} @click=${()=>this.act("permanent")}>
        ${e.busy&&e.mode==="permanent"?i("지우는 중…","Deleting…"):e.sure?i("한 번 더 누르면 영구 삭제","Press again to delete for good"):i("영구 삭제","Delete permanently")}</button>
        <button class="cancel" ?disabled=${e.busy} @click=${this.close}>${i("취소","Cancel")}</button>
        <button class="recycle" autofocus ?disabled=${e.busy} @click=${()=>this.act("recycle")}>${e.busy&&e.mode==="recycle"?i("보내는 중…","Sending…"):t.length?i("그래도 휴지통으로","Send anyway"):i("휴지통으로 보내기","Move to Recycle Bin")}</button></footer>`}results(e,r){return l`<section class="file-report">
      <ul>${(r.items||r.results)?.map(t=>l`<li><strong>${t.name||!e.move&&e.items.find(n=>n.assetId===(t.assetId||t.id))?.file||t.assetId||t.id}</strong><small>${t.error||(t.status==="completed"?e.move?i("옮겼어요","Moved"):i("지웠어요","Deleted"):t.status==="partial"?i("일부만 됐어요","Only partly done"):i("하지 못했어요","Not done"))}</small></li>`)}</ul>
      ${e.move?l`<p>${i("결과는 활동 기록에 저장됩니다. 이동하지 못한 파일은 선택을 유지합니다.","Results are saved in Activity. Files that could not be moved remain selected.")}</p>`:l`<small>${i("지우지 못한 파일은 그대로 있어요.","Files that were not deleted stay where they were.")}</small>`}
    </section><footer><button class="main-action" @click=${this.close}>${i("닫기","Close")}</button></footer>`}view(){let e=this.state;if(!e)return c;let r=e.result,t=e.items.length,n=e.error||(r&&!A(r)?r.error:""),o=e.move?r?i("이동 결과","Move results"):e.review?i("이 파일들을 이동할까요?","Move these files?"):i("폴더로 이동","Move to folder"):r?i("일부 파일을 지우지 못했어요","Some files were not deleted"):t===1?i(`‘${e.items[0].name||e.items[0].file}’ 지울까요?`,`Delete ‘${e.items[0].name}’?`):i(t+"개를 지울까요?","Delete "+t+" files?");return l`<dialog class="file-action" aria-label=${o} ?data-move=${e.move} ?data-leaving=${e.leaving} ?data-neutral-focus=${e.move} ${f(m)}
      @cancel=${s=>{s.preventDefault(),e.busy||this.close()}}>
      <header><div>${e.move?c:l`<span>${i("삭제","Delete")}</span>`}<h2>${o}</h2></div>
        ${e.move?l`<button ${f(this.cancel)} ?disabled=${e.busy} @click=${this.close}>${i("취소","Cancel")}</button>`:c}
      </header>
      ${e.move||n?l`<div class="file-notice">${e.move?l`<div class="file-count">${t} ${i("개 파일 선택됨","selected files")}</div>`:c}
        ${n?l`<p role="alert">${n}</p>`:c}
      </div>`:c}
      ${r?this.results(e,r):e.move?this.moving(e):this.removing(e)}
    </dialog>`}};export{m as a,U as b,j as c,N as d,E as e};
