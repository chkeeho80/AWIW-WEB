import{a as X,b as Z}from"./chunk-LE7CUFO6.js";import{a as U,b as ee,c as ie,d as te,e as re,f as se,g as ae}from"./chunk-77PMWK4H.js";import{l as oe}from"./chunk-ZFNS6DMH.js";import{c as V}from"./chunk-EKDTIQ3P.js";import{f as W}from"./chunk-NQ2OD2AA.js";import{b as G,c as o,f,i as L,j as H,m as Q}from"./chunk-5JIVI2PG.js";var q=i=>i.film?.title||i.mediaType==="audio"&&oe(i)||i.file||i.name||i.id,ne=i=>`${i.getFullYear()}-${String(i.getMonth()+1).padStart(2,"0")}-${String(i.getDate()).padStart(2,"0")}`,fe=i=>{let e=new Date(i||0);return i&&Number.isFinite(e.getTime())?ne(e):""};function me(i,e){if(!i)return e("dayUnknown");let r=new Date,s=new Date(i+"T00:00:00"),a=Math.round((new Date(ne(r)+"T00:00:00").getTime()-s.getTime())/864e5),l=s.toLocaleDateString(document.documentElement.lang||void 0,{month:"long",day:"numeric",...s.getFullYear()!==r.getFullYear()?{year:"numeric"}:{}});return a===0?e("today")+" · "+l:a===1?e("yesterday")+" · "+l:l}var ve=(i,e)=>i.kind===e.kind&&(i.sourceId||"")===(e.sourceId||"")&&(i.folder||"")===(e.folder||"")&&(i.family||"")===(e.family||"")&&(i.characterId||"")===(e.characterId||"")&&(i.value||"")===(e.value||"");function B({film:i},e,r,s){return i?[[e("filmKind_"+i.kind),i.id===s?e("filmHere"):r?.find(a=>a.id===i.id)?.name].filter(Boolean).join(" · "),...i.also.length?[e("filmAlso",{names:i.also.join(", ")})]:[]]:[]}function le(i,e,r,s,a,l,u){function p(t,b,n,x,y=0,S=f){return o`<div class="ies-row-wrap" style="--ies-depth:${y}">${S}<button type="button"
      class="ies-row${ve(e,t)?" is-on":""}" data-ies-scope=${JSON.stringify(t)}>
      <span class="ies-mark is-${x}"></span><span class="ies-row-label" title=${b}>${b}</span>
      ${n===void 0?f:o`<small>${Number(n||0).toLocaleString()}</small>`}</button></div>`}function c(t,b){let n=JSON.stringify([t.sourceId,t.path]),x=a.has(n),y=t.children.length?o`<button type="button" class="ies-caret" data-ies-expand=${n}
      aria-expanded=${x} aria-label=${i(x?"collapse":"expand")}>${x?"▾":"▸"}</button>`:o`<span class="ies-caret"></span>`;return o`${p({kind:"folder",sourceId:t.sourceId,folder:t.path,label:t.name},t.name,t.count,"folder",b,y)}
      ${x?t.children.map(S=>c(S,b+1)):f}`}let v=[...r.films||[]].sort((t,b)=>+(b.id===u)-+(t.id===u)),g=r.families?.filter(t=>t.count>0&&t.value!=="OTHER");return o`<section><h4>${i("quick")}</h4>
      ${p({kind:"all"},i("all"),r.total,"all")}
      ${p({kind:"favorite"},i("favorites"),r.favorites,"star")}
      ${p({kind:"recent"},i("recent"),l,"recent")}</section>
    ${r.sounds?.some(t=>t.count)?o`<section><h4>${i("sounds")}</h4>${r.sounds.filter(t=>t.count).map(t=>p({kind:"sound",value:t.value,label:i("sound_"+t.value)},i("sound_"+t.value),t.count,"all"))}</section>`:f}
    ${v.length?o`<section><h4>${i("films")}</h4>${p({kind:"film",label:i("filmsAll")},i("filmsAll"),void 0,"all")}${v.map(t=>{let b=t.id===u?i("filmHere"):t.name||t.id;return p({kind:"film",value:t.id,label:b},b,t.used,"folder")})}</section>`:f}
    ${r.characters?.length?o`<section><h4>${i("characters")}</h4>${r.characters.map(t=>p({kind:"character",characterId:t.id,label:t.name},t.name,t.ids.length,"person"))}</section>`:f}
    ${s.length?o`<section><h4>${i("folders")}</h4>${s.map(t=>c(t,0))}</section>`:f}
    ${g?.length?o`<section><h4>${i("models")}</h4>${g.map(t=>p({kind:"model",family:t.value,label:t.label},t.label,t.count,"model"))}</section>`:f}`}function de(i,e,r){if(e.kind!=="folder")return o`<span>${i("all")}</span>${e.kind==="all"?f:o` › <b>${e.kind==="favorite"?i("favorites"):e.kind==="recent"?i("recent"):e.label}</b>`}`;let s=r.find(p=>p.sourceId===e.sourceId),a=e.folder?.includes("\\")?"\\":"/",l=(e.folder||"").split(a).filter(Boolean),u=(p,c)=>o`<button type="button" data-ies-scope=${JSON.stringify(p)}>${c}</button>`;return o`${u({kind:"all"},i("all"))} › ${u({...e,folder:"",label:s?.name},s?.name||"")}
    ${l.map((p,c)=>o` › ${c===l.length-1?o`<b>${p}</b>`:u({...e,folder:l.slice(0,c+1).join(a),label:p},p)}`)}`}function ce(i,e,r,s){let a=[];for(let l of e){let u=r||fe(l.modified);a.at(-1)?.day!==u&&a.push({day:u,rows:[]}),a.at(-1).rows.push(l)}return a.map(l=>o`${r?f:o`<p class="ies-day">${me(l.day,i)}</p>`}<div class="ies-tiles">${l.rows.map(s)}</div>`)}function pe(i,e,r,s,a){if(!e)return o`<div class="ies-detail-empty">${r(s)}<p>${i("pickHint")}</p></div>`;let l=q(e),u=e.mediaType==="image"&&typeof e.previewUrl=="string"&&/^\/api\/gallery\/images\/[\w-]+\/file$/.test(e.previewUrl)?e.previewUrl:U(e.thumbnailUrl),p=e.modified?new Date(e.modified).toLocaleString(document.documentElement.lang||void 0,{dateStyle:"medium",timeStyle:"short"}):"",c=[[i("detailFolder"),[e.sourceName,e.folder].filter(Boolean).join(" › ")],[i("detailDate"),p],[i("detailSize"),[e.width&&e.height?`${e.width} × ${e.height}`:"",String(e.format||"").toUpperCase()].filter(Boolean).join(" · ")],[i("detailModel"),e.summary?.baseModel||e.summary?.modelName||""]].filter(([,v])=>v);return o`<div class="ies-detail-image">${u?o`<img src=${u} alt="">`:r("image")}</div>
    <h3 title=${l}>${l}</h3>${a.map(v=>o`<p class="ies-line">${v}</p>`)}<dl>${c.map(([v,g])=>o`<dt>${v}</dt><dd>${g}</dd>`)}</dl>
    ${e.film&&!e.film.assetId?f:o`<div class="ies-detail-tools"><button type="button" class="button" data-ies-action="favorite">${i(e.favorite?"favoriteRemove":"favoriteAdd")}</button></div>`}`}var O=G`
  ${X}
  :host{ line-height:1.5; color:var(--color-library-dialog-ink); }
  :host(awiw-source-landing){ width:100%; min-width:0; }
  .button{ display:inline-flex; align-items:center; justify-content:center; padding:8px 12px; min-height:34px; gap:8px; cursor:pointer; color:var(--color-library-dialog-ink); background:var(--color-raised-2); font:inherit; font-size:var(--font-size-13); font-weight:520; line-height:1.4; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-search-picture); }
  .button:not(.primary):hover:not(:disabled){ background:var(--color-raised-3); }
  .button:disabled,.ies-quick:disabled,.ies-tools input:disabled{ cursor:default; opacity:.48; }
  .button.primary{ border-radius:var(--radius-8); font-weight:600; background:var(--color-accent); color:var(--color-base); border-color:transparent; }
  .button.primary:hover:not(:disabled){ background:var(--color-library-action-hover); }
  .ies-tools input::placeholder{ color:var(--color-picker-6); }
  .ies-landing{ display:grid; align-content:center; gap:22px; max-width:900px; width:100%; margin:auto; padding:34px 24px; min-height:380px; }
  .ies-intro h2{ margin:0 0 10px; font-size:var(--font-size-22); font-weight:650; letter-spacing:-.02em; }
  .ies-intro p,.ies-original{ margin:0; color:var(--color-library-muted); line-height:1.7; }
  .ies-intro p{ font-size:var(--font-size-13); }
  .ies-choices{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
  .ies-choice{ display:flex; align-items:flex-start; gap:15px; padding:22px; text-align:left; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-10); background:var(--color-letter-image-ground); color:var(--color-library-dialog-ink); font:inherit; cursor:pointer; }
  .ies-choice:hover:not(:disabled){ border-color:var(--color-accent); background:var(--color-postcard-blank); }
  .ies-choice:disabled{ opacity:.55; cursor:wait; }
  .ies-choice-icon{ width:34px; height:34px; display:grid; place-items:center; flex-shrink:0; border-radius:var(--radius-8); color:var(--color-accent); background:var(--color-letter-image-reset); }
  .ies-choice-icon .icon{ width:19px; height:19px; }
  .ies-choice-copy{ display:grid; gap:7px; min-width:0; }
  .ies-choice-copy strong{ font-size:var(--font-size-14); font-weight:600; }
  .ies-choice-copy small{ font-size:var(--font-size-12); line-height:1.6; color:var(--color-library-muted); }
  .ies-drop{ display:grid; place-items:center; gap:7px; padding:24px 16px; border:1px dashed var(--color-letter-image-line); border-radius:var(--radius-10); color:var(--color-library-muted); font-size:var(--font-size-12); text-align:center; background:var(--color-base); }
  .ies-drop strong{ color:var(--color-library-dialog-ink); font-size:var(--font-size-13); font-weight:500; }
  .ies-drop.is-dragging{ border-color:var(--color-accent); background:var(--color-letter-image-reset); }
  .ies-original{ font-size:var(--font-size-11); text-align:center; }
  .ies-status{ min-height:18px; margin:0; font-size:var(--font-size-12); color:var(--color-library-muted); line-height:1.6; }
  .ies-error{ margin:0; font-size:var(--font-size-12); color:var(--color-picker-9); line-height:1.6; overflow-wrap:anywhere; }
  .ies-dialog{ display:flex; flex-direction:column; width:min(1480px,calc(100vw - 40px)); height:min(900px,calc(100dvh - 48px)); max-height:calc(var(--awiw-viewport-height,100dvh) - 32px); max-width:calc(var(--awiw-viewport-width,100vw) - 32px); gap:14px; font-family:inherit; box-shadow:var(--shadow-picker-10); padding:22px; color:var(--color-library-dialog-ink); background:var(--color-letter-image-ground); border:1px solid var(--color-letter-image-line); border-radius:var(--radius-12); overflow:hidden; }
  .ies-dialog:not([open]){ display:none; }
  .ies-dialog::backdrop{ background:var(--color-file-backdrop); backdrop-filter:blur(4px); }
  .ies-dialog header{ display:flex; align-items:flex-start; justify-content:space-between; gap:12px; min-width:0; background:var(--color-letter-image-ground); flex-shrink:0; }
  .ies-dialog h2{ margin:0 0 7px; font-size:var(--font-size-20); line-height:1.3; font-weight:640; letter-spacing:-.025em; }
  .ies-dialog header p{ margin:0; font-size:var(--font-size-12); color:var(--color-library-muted); line-height:1.6; }
  .ies-dialog header .button{ flex-shrink:0; }
  .ies-tools input[type=search]{ flex:1 1 0; width:auto; min-width:160px; padding:10px 12px; background:var(--color-postcard-blank); color:var(--color-library-dialog-ink); border:1px solid var(--color-letter-image-line); border-radius:var(--radius-7); font:inherit; font-size:var(--font-size-13); }
  .ies-grid{ display:block; gap:12px; flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:0 4px 14px 0; scrollbar-gutter:stable; }

  .ies-thumb{ display:grid; place-items:center; aspect-ratio:1; overflow:hidden; border-radius:var(--radius-envelope); background:var(--color-postcard-blank); color:var(--color-library-muted); }
  .ies-thumb img{ width:100%; height:100%; object-fit:cover; }
  .ies-thumb .icon{ width:22px; height:22px; }

  .ies-empty{ grid-column:1/-1; align-self:center; padding:40px 12px; text-align:center; color:var(--color-library-muted); font-size:var(--font-size-12); line-height: 1.6; }
  .ies-dialog footer{ display:flex; align-items:center; justify-content:space-between; gap:14px; flex-shrink:0; font-size:var(--font-size-11); color:var(--color-library-muted); }
  .ies-dialog .ies-error-row{ display:flex; align-items:center; justify-content:space-between; gap:12px; }

  @media(max-width:1080px){.ies-landing{ padding:24px 18px; gap:18px; min-height:340px; }.ies-choice{ padding:18px; }.ies-dialog{ padding:18px; }}
  @media(max-width:600px){.ies-landing{ padding:18px 0; min-height:300px; }.ies-intro h2{ font-size:var(--font-size-20); }.ies-choices{ grid-template-columns:1fr; gap:12px; }.ies-choice{ padding:16px; }.ies-drop{ padding:20px 12px; }.ies-dialog{ padding:16px; }.ies-dialog footer{ flex-wrap:wrap; }}

  .ies-body{ display:grid; grid-template-columns:250px minmax(0,1fr) 320px; gap:0; flex:1; min-height:0; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-10); overflow:hidden; }
  .ies-rail{ overflow:auto; overscroll-behavior:contain; padding:12px 8px; background:var(--color-postcard-blank); border-right:1px solid var(--color-letter-image-line); }
  .ies-rail section+section{ margin-top:14px; }
  .ies-rail h4{ margin:0 0 6px; padding:0 8px; font-size:var(--font-size-10); font-weight:650; letter-spacing:.06em; text-transform:uppercase; color:var(--color-library-muted); }
  .ies-row-wrap{ display:flex; align-items:center; padding-left:calc(var(--ies-depth,0) * 14px); }
  .ies-caret{ line-height:inherit; flex:0 0 18px; width:18px; height:24px; display:grid; place-items:center; padding:0; border:0; background:none; color:var(--color-library-muted); font-size:var(--font-size-11); cursor:pointer; }
  span.ies-caret{ cursor:default; }
  .ies-row{ flex:1; min-width:0; display:flex; align-items:center; gap:8px; padding:6px 8px; border:0; border-radius:var(--radius-search-picture); background:none; color:var(--color-library-dialog-ink); font:inherit; font-size:var(--font-size-12); text-align:left; cursor:pointer; }
  .ies-row:hover{ background:var(--color-letter-image-ground); }
  .ies-row.is-on{ background:color-mix(in srgb,var(--color-accent) 22%,transparent); color:var(--color-library-dialog-ink); font-weight:600; }
  .ies-row-label{ flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ies-row small{ flex-shrink:0; line-height:1.6; font-size:var(--font-size-10); color:var(--color-library-muted); font-variant-numeric:tabular-nums; }
  .ies-mark{ flex:0 0 auto; width:8px; height:8px; border-radius:var(--radius-2); background:var(--color-library-muted); }
  .ies-mark.is-all{ background:var(--color-picker-11); }.ies-mark.is-star{ background:var(--color-picker-12); border-radius:var(--radius-50pct); }.ies-mark.is-recent{ background:var(--color-picker-13); border-radius:var(--radius-50pct); }
  .ies-mark.is-person{ background:var(--color-picker-14); border-radius:var(--radius-50pct); }.ies-mark.is-folder{ background:var(--color-picker-15); }.ies-mark.is-model{ background:var(--color-picker-16); transform:rotate(45deg); }
  .ies-center{ display:flex; flex-direction:column; min-width:0; min-height:0; padding:12px 14px 0; }
  .ies-tools{ display:flex; align-items:center; gap:8px; flex-shrink:0; }

  .ies-tools select{ flex:none; min-width:0; width:auto; padding:9px 10px; background:var(--color-postcard-blank); color:var(--color-library-dialog-ink); border:1px solid var(--color-letter-image-line); border-radius:var(--radius-7); font:inherit; font-size:var(--font-size-13); }
  .ies-sizes{ --focus-gap:-2px; display:flex; border:1px solid var(--color-letter-image-line); border-radius:var(--radius-7); overflow:hidden; flex-shrink:0; }
  .ies-sizes button{ padding:8px 11px; border:0; background:var(--color-base); color:var(--color-library-muted); font:inherit; font-size:var(--font-size-12); cursor:pointer; }
  .ies-sizes button+button{ border-left:1px solid var(--color-letter-image-line); }
  .ies-sizes button[aria-pressed=true]{ background:var(--color-postcard-blank); color:var(--color-library-dialog-ink); font-weight:600; }
  .ies-crumb{ display:flex; flex-wrap:wrap; align-items:center; gap:4px; padding:10px 2px 6px; font-size:var(--font-size-12); color:var(--color-library-muted); flex-shrink:0; }
  .ies-crumb button{ padding:2px 4px; border:0; background:none; color:var(--color-library-muted); font:inherit; cursor:pointer; border-radius:var(--radius-4); }
  .ies-crumb button:hover{ color:var(--color-library-dialog-ink); background:var(--color-postcard-blank); }
  .ies-crumb b{ color:var(--color-library-dialog-ink); font-weight:600; }

  .ies-day{ line-height:1.6; position:sticky; top:0; z-index:var(--layer-envelope-1); margin:0; padding:8px 2px 6px; font-size:var(--font-size-11); font-weight:650; color:var(--color-library-muted); background:var(--color-letter-image-ground); }
  .ies-tiles{ display:grid; grid-template-columns:repeat(var(--ies-columns,6),minmax(0,1fr)); gap:8px; margin-bottom:8px; }
  .ies-tile{ position:relative; display:flex; flex-direction:column; gap:5px; min-width:0; padding:5px; border:2px solid transparent; border-radius:var(--radius-8); cursor:pointer; outline:none; }
  .ies-tile:hover{ background:var(--color-postcard-blank); }
  .ies-tile.is-selected{ border-color:var(--color-accent); background:var(--color-postcard-blank); }
  .ies-tile.is-picked{ border-color:var(--color-accent); box-shadow:var(--shadow-picker-17); }
  .ies-check{ position:absolute; z-index:var(--layer-envelope-1); top:9px; left:9px; display:grid; place-items:center; width:22px; height:22px; border-radius:var(--radius-50pct); border:1.5px solid var(--color-picker-18); background:var(--color-picker-19); color:var(--color-picker-20); font-size:var(--font-size-11); font-weight:700; }
  .ies-tile.is-picked .ies-check{ background:var(--color-accent); border-color:var(--color-accent); transform:scale(1.06); }
  .ies-tile-name{ font-size:var(--font-size-10-5); color:var(--color-library-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ies-tile-star{ position:absolute; top:10px; left:10px; width:10px; height:10px; box-shadow:var(--shadow-picker-21); }
  .ies-quick{ position:absolute; right:10px; bottom:28px; padding:5px 9px; border:0; border-radius:var(--radius-search-picture); background:var(--color-accent); color:var(--color-on-accent); font:inherit; font-size:var(--font-size-11); font-weight:600; cursor:pointer; opacity:0; transition:opacity .12s; }
  /* Over the picture, not over what is written under it (a film's things have a second line). */
  .ies-tile:has(.ies-line) .ies-quick{ bottom:46px; }
  .ies-tile:hover .ies-quick,.ies-tile.is-selected .ies-quick,.ies-quick:focus-visible{ opacity:1; }
  .ies-more{ display:flex; justify-content:center; padding:10px 0 4px; }

  .ies-detail{ display:flex; flex-direction:column; gap:12px; min-height:0; overflow:auto; padding:14px; border-left:1px solid var(--color-letter-image-line); background:var(--color-postcard-blank); }
  .ies-detail-empty{ line-height:1.6; flex:1; display:grid; place-content:center; justify-items:center; gap:10px; text-align:center; color:var(--color-library-muted); font-size:var(--font-size-12); }
  .ies-detail-empty .icon{ width:28px; height:28px; opacity:.6; }
  .ies-detail-image{ display:grid; place-items:center; aspect-ratio:1; border-radius:var(--radius-8); overflow:hidden; background:var(--color-base); }
  .ies-detail-image img{ width:100%; height:100%; object-fit:contain; }
  .ies-detail h3{ margin:0; font-size:var(--font-size-13); font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ies-detail dl{ color:var(--color-library-muted); display:grid; grid-template-columns:auto minmax(0,1fr); gap:6px 12px; margin:0; font-size:var(--font-size-studio-hint); }
  .ies-detail dd{ margin:0; overflow-wrap:anywhere; }
  .ies-detail-tools{ display:flex; gap:8px; margin-top:auto; }
  .ies-detail-tools .button{ flex:1; }

  .ies-keys{ line-height:1.6; flex:1; margin:0; text-align:right; font-size:var(--font-size-11); color:var(--color-library-muted); }
  @media(max-width:1300px){.ies-body{ grid-template-columns:210px minmax(0,1fr) 260px; }}
  @media(max-width:900px){.ies-body{ grid-template-columns:minmax(0,1fr); }.ies-rail,.ies-detail{ display:none; }.ies-keys{ display:none; }}
`;var j={s:8,m:6,l:4},he=["all","present","absent"],ue="awiw.assetPicker.size",F=class extends L{static styles=[H,O];setup;busy=!1;choosing=!1;query;data;shelf;timer=0;frame=0;q="";sort="recent";flow="all";size="m";nav={};tree=[];scope={kind:"all"};expanded=new Set;picks=new Map;items=[];selected="";next=0;total=0;loading=!1;error="";recents=0;get isOpen(){return this.isConnected&&this.dialog.open}get dialog(){return this.renderRoot.querySelector("dialog")}get grid(){return this.renderRoot.querySelector("[data-ies-list]")}get current(){return this.items.find(e=>e.id===this.selected)}get mark(){return this.setup.media==="audio"?"music":this.setup.media}firstUpdated(){let{media:e,flow:r}=this.setup;e==="image"&&r&&he.includes(r)&&(this.flow=r);try{let s=localStorage.getItem(ue);s&&Object.hasOwn(j,s)&&(this.size=s)}catch{}this.dialog.showModal(),this.dialog.querySelector("input")?.focus(),this.open(e)}open(e){this.shelf?.abort();let{signal:r}=this.shelf=new AbortController;this.setup.media=e,this.data=this.setup.catalogue(e),this.nav={},this.tree=[],this.scope={kind:"all"},this.flow=e==="image"?this.flow:"all",this.recents=re(e).length,this.load(),this.data.rail(r,this.setup.tr("unnamed")).then(s=>{r.aborted||(this.navigation(s),this.requestUpdate())})}disconnectedCallback(){this.shelf?.abort(),this.query?.abort(),clearTimeout(this.timer),cancelAnimationFrame(this.frame),this.renderRoot&&this.renderRoot.querySelector("dialog")?.close(),super.disconnectedCallback()}navigation(e){Object.assign(this.nav,e),this.nav.sources&&this.nav.folders&&(e.sources||e.folders)&&(this.tree=te(this.nav,document.documentElement.lang))}async load(e=!1){clearTimeout(this.timer),this.query?.abort(),this.query=new AbortController;let{signal:r}=this.query;e||(this.next=0,this.items=[],this.selected="",this.grid.scrollTop=0),this.loading=!0,this.error="",this.requestUpdate();try{let s=await this.data.page(this.scope,this.q,this.flow,this.sort,this.next,this.nav,r,this.setup.tr("loadFailed"));if(r.aborted)return;this.navigation(s.counts),this.next=s.next,this.total=s.total,this.items=e?[...new Map([...this.items,...s.items].map(a=>[a.id,a])).values()]:s.items,this.selected||(this.selected=this.items[0]?.id||"")}catch(s){if(r.aborted)return;this.error=s instanceof Error?s.message:this.setup.tr("loadFailed"),e||(this.total=0)}finally{r.aborted||(this.loading=!1,this.requestUpdate())}}updated(){cancelAnimationFrame(this.frame),this.next&&!this.error&&!this.loading&&(this.frame=requestAnimationFrame(()=>this.more()))}more(){if(!this.next||this.busy||this.loading||this.error)return;let e=this.grid;e.clientHeight&&e.scrollTop+e.clientHeight>=e.scrollHeight-400&&this.load(!0)}search(e){this.busy||(this.q=e.target.value,clearTimeout(this.timer),this.query?.abort(),this.loading=!0,this.error="",this.requestUpdate(),this.timer=window.setTimeout(()=>{this.load()},180))}async use(e){this.busy||!e.length||(this.error="",this.error=await this.setup.use(e),this.isConnected&&this.requestUpdate())}pick(e){if(!(this.busy||!ee(e,this.setup.media))){if(!this.setup.multiple)return void this.use([e]);this.picks.has(e.id)?this.picks.delete(e.id):this.picks.set(e.id,e),this.selected=e.id,this.requestUpdate()}}changing=new Set;async favorite(){let e=this.current;if(!e||this.changing.has(e.id))return;this.changing.add(e.id);let r=!e.favorite;try{if(await this.data.favorite(e.film?.assetId||e.id,r),!this.isConnected)return;e.favorite=r,this.nav.favorites=Math.max(0,(this.nav.favorites||0)+(r?1:-1)),this.requestUpdate()}catch{}finally{this.changing.delete(e.id)}}hit(e){let r=e.target,s=r.closest("button"),a=s?.dataset||{};if(a.iesAction==="close")return this.setup.close();if(!(this.busy||s?.disabled)){if(a.iesChoose){this.loading||this.pick(this.items.find(l=>l.id===a.iesChoose));return}if("iesUse"in a)return this.setup.multiple?void this.use([...this.picks.values()]):this.pick(this.current);if(a.iesExpand)this.expanded.has(a.iesExpand)?this.expanded.delete(a.iesExpand):this.expanded.add(a.iesExpand);else{if(a.iesScope)return this.scope=JSON.parse(a.iesScope),this.scope.kind==="folder"&&this.expanded.add(JSON.stringify([this.scope.sourceId,this.scope.folder||""])),void this.load();if(a.iesFlow&&this.flow!==a.iesFlow)return this.flow=a.iesFlow,void this.load();if(a.iesMedia)a.iesMedia!==this.setup.media&&this.open(a.iesMedia);else if(a.iesSize){this.size=a.iesSize;try{V(localStorage,ue,this.size)}catch{}}else{if(a.iesAction==="favorite")return void this.favorite();if(a.iesAction==="retry")return void this.load();if(a.iesAction==="next")return void this.load(!0);{let l=r.closest("[data-ies-pick]")?.dataset.iesPick;if(!l)return;if(this.selected=l,this.setup.multiple)return this.pick(this.current)}}}this.requestUpdate()}}async keys(e){if(e.target.matches("input,select,textarea")||!this.items.length||this.busy)return;let r=j[this.size],s=this.items.findIndex(l=>l.id===this.selected),a={ArrowRight:1,ArrowLeft:-1,ArrowDown:r,ArrowUp:-r};e.key==="Enter"&&s>=0?(e.preventDefault(),this.pick(this.items[s])):a[e.key]&&(e.preventDefault(),this.selected=this.items[Math.min(this.items.length-1,Math.max(0,Math.max(0,s)+a[e.key]))].id,this.requestUpdate(),await this.updateComplete,this.grid.querySelector(".is-selected")?.scrollIntoView({block:"nearest"}))}tile(e,r){let{multiple:s,icon:a,tr:l}=this.setup,u=U(e.thumbnailUrl),p=q(e),c=B(e,l,this.nav.films,this.setup.here);return o`<div class="ies-tile${this.selected===e.id?" is-selected":""}${r?" is-picked":""}"
      data-ies-pick=${e.id} title=${[p,...c].join(`
`)} aria-pressed=${s?!!r:f}
      @dblclick=${()=>{!s&&!this.loading&&this.pick(e)}}>
      ${s?o`<span class="ies-check" aria-hidden="true">${r||""}</span>`:f}
      <div class="ies-thumb" aria-hidden="true">${u?o`<img src=${u} alt="" loading="lazy" @error=${v=>{v.target.hidden=!0}} @load=${v=>{v.target.hidden=!1}}>`:a(this.mark)}</div>
      ${e.favorite?o`<span class="ies-mark is-star ies-tile-star"></span>`:f}
      <span class="ies-tile-name">${p}</span>${c.length?o`<span class="ies-tile-name ies-line">${c[0]}</span>`:f}
      ${s?f:o`<button type="button" class="ies-quick" data-ies-choose=${e.id} ?disabled=${this.busy}>${l(this.choosing?"choosing":"choose")}</button>`}
    </div>`}render(){let{tr:e,media:r,medias:s,here:a,multiple:l,close:u,icon:p}=this.setup,c=this.scope.kind==="film",v=l?this.picks.size?e("useMany",{count:this.picks.size}):e("pickMany"):e(r==="image"?"useThis":"choose"),g=(n,x,y=!1)=>o`<button type="button" class="button" data-ies-action=${n} ?disabled=${y}>${e(x)}</button>`,t=new Map([...this.picks.keys()].map((n,x)=>[n,x+1])),b=this.scope.kind==="recent"?"recent":c||this.sort==="name"?"all":"";return o`<dialog class="ies-dialog ies-browser" aria-labelledby="picker-title" @click=${this.hit} @keydown=${this.keys}
      @cancel=${n=>{n.preventDefault(),u()}} @close=${()=>{this.isConnected&&u()}}>
      <header><div><h2 id="picker-title">${e("assetsTitle")}</h2><p>${e("assetsDescription")}</p></div>${g("close","close")}</header>
      <div class="ies-body">
        <aside class="ies-rail" data-ies-rail>${le(e,this.scope,this.nav,this.tree,this.expanded,this.recents,a)}</aside>
        <main class="ies-center">
          <div class="ies-tools">
            ${s?o`<div class="ies-sizes" role="group" aria-label=${e("media")}>${s.map(n=>o`<button type="button" data-ies-media=${n} aria-pressed=${n===r}>${e("media_"+n)}</button>`)}</div>`:f}
            <input type="search" data-ies-search placeholder=${e(r==="image"?"searchWide":"search")} aria-label=${e("search")} ?disabled=${this.busy} @input=${this.search}>
            ${c?f:o`<select data-ies-sort aria-label=${e("sort")} @change=${n=>{this.busy||(this.sort=n.target.value,this.load())}}>
              ${["recent","oldest","name"].map(n=>o`<option value=${n}>${e("sort_"+n)}</option>`)}
            </select>`}
            ${r==="image"&&!c?o`<div class="ies-sizes" role="group" aria-label=${e("flowFilter")}>${he.map(n=>o`<button type="button" data-ies-flow=${n} aria-pressed=${n===this.flow}>${e("flow_"+n)}</button>`)}</div>`:f}
            <div class="ies-sizes" role="group" aria-label=${e("tileSize")}>${Object.keys(j).map(n=>o`<button type="button" data-ies-size=${n} aria-pressed=${n===this.size}>${e("size_"+n)}</button>`)}</div>
          </div>
          <nav class="ies-crumb" data-ies-crumb aria-label=${e("where")}>${de(e,this.scope,this.tree)}</nav>
          <div class="ies-error-row" data-ies-asset-error ?hidden=${!this.error}><p class="ies-error" role="alert">${this.error}</p>${g("retry","retry",this.loading||this.busy)}</div>
          <div class="ies-grid" data-ies-list style="--ies-columns:${j[this.size]}" aria-busy=${this.loading||this.choosing} @scroll=${this.more}>
            ${ce(e,this.items,b,n=>this.tile(n,t.get(n.id)))}
            ${this.loading?o`<p class="ies-empty" role="status">${e("loading")}</p>`:!this.items.length&&!this.next?o`<p class="ies-empty">${e(this.error?"loadFailed":this.total?"pageEmpty":this.q.trim()||this.flow!=="all"||this.scope.kind!=="all"?"noMatches":"empty")}</p>`:this.next?o`<div class="ies-more" data-ies-more>${g("next","loadMore",this.busy)}</div>`:f}
          </div>
        </main>
        <aside class="ies-detail" data-ies-detail>${pe(e,this.current,p,this.mark,this.current?B(this.current,e,this.nav.films,a):[])}</aside>
      </div>
      <footer><span data-ies-pages><span>${e("range",{first:this.items.length?1:0,last:this.items.length,total:this.total})}</span></span>
        <p class="ies-keys">${e("keysHelp")}</p>${g("close","close")}
        <button type="button" class="button primary" data-ies-use ?disabled=${this.busy||(l?!this.picks.size:!this.current)}>${this.choosing?e("choosing"):v}</button>
      </footer>
    </dialog>`}};customElements.define("awiw-asset-browser",F);var D=class extends L{static styles=[H,O];tr;icon;act;receive;busy=!1;drag=!1;status="";error="";open(){let e=this.renderRoot.querySelector("input");return e?(e.value="",e.click(),!0):!1}render(){let e=this.tr,r=(s,a)=>o`<button type="button" class="ies-choice" data-ies-action=${s}
      aria-label=${e(s)} title=${e(s)} ?disabled=${this.busy} @click=${()=>this.act(s)}>
      <span class="ies-choice-icon" aria-hidden="true">${this.icon(a)}</span>
      <span class="ies-choice-copy"><strong>${e(s)}</strong><small>${e(s==="assets"?"assetsHelp":"fileHelp")}</small></span></button>`;return o`<section class="ies-landing" data-ies-landing aria-busy=${this.busy}>
      <div class="ies-intro"><h2>${e("title")}</h2><p>${e("help")}</p></div>
      <div class="ies-choices">${r("assets","grid-2x2")}${r("file","folder")}</div>
      <div class="ies-drop${this.drag&&!this.busy?" is-dragging":""}" data-ies-drop title=${e("formats")}>
        <strong>${e("drop")}</strong><span>${e("formats")}</span></div>
      <input type="file" data-ies-file accept="image/png,image/jpeg,image/webp,image/avif,.png,.jpg,.jpeg,.webp,.avif" hidden ?disabled=${this.busy}
        @change=${s=>{let a=s.target;this.receive(a.files?.[0]),a.value=""}}>
      <p class="ies-status" data-ies-status role="status" aria-live="polite">${this.status}</p>
      <p class="ies-error" data-ies-error role="alert" ?hidden=${!this.error}>${this.error}</p>
      <p class="ies-original">${e("original")}</p></section>`}};customElements.define("awiw-source-landing",D);function Ne(i={}){let{assetsOnly:e,multiple:r,dialogContainer:s,assetMediaTypes:a,film:l,assetMediaType:u=a?.[0]||"image",workflowFilter:p}=i;if(!["image","video","audio"].includes(u)||u!=="image"&&!e)throw new Error("Choose a supported asset media type.");let c=(h,d)=>i.getMessage?.(h,d,n?.setup?.media)??W("imageEditSource."+h,d),v=h=>i.iconPath?Z(i.iconPath(h)):o``,g,t,b,n,x=null,y,S=!1,T=!1,I=0,M="",E=0,z=()=>S||T||!!y;function k(){t&&(t.busy=z(),t.error=M,t.drag=I>0,t.status=y?c("reading"):T?c("choosing"):"",t.requestUpdate()),n&&(n.busy=z(),n.choosing=T,n.requestUpdate())}function R(h){M=h,k(),i.onError?.(h)}function A({restoreFocus:h=!0}={}){let d=x,m=n;m&&(n=void 0,x=null,m.remove(),i.onAssetsClose?.(),h&&d?.isConnected&&d.focus({preventScroll:!0}))}async function N(h,d,m){if(z()||!g?.isConnected)return"";let w=E,$=()=>E===w&&!!g?.isConnected&&(!d||n===d&&d.isOpen);T=!0,M="",k();try{let C=await i.onChoose?.(h,$);return!$()||C===null?"":C===!1?c("openFailed"):(d&&(m&&se(d.setup.media,m),A({restoreFocus:!1})),"")}catch(C){return $()?C instanceof Error&&C.message||c("openFailed"):""}finally{E===w&&(T=!1,k())}}function P(){if(!g?.isConnected||z())return!1;A({restoreFocus:!1}),R(""),x=Q();let h=new F;n=h,h.setup={media:u,medias:a,here:l?.()||"",flow:p,catalogue:m=>ae(m,i.fetcher,!!l),tr:c,icon:v,multiple:!!r,close:A,use:m=>{let w=$=>({assetId:$.id,name:q($)});return N(r?{assets:m.map(w)}:{...w(m[0]),...u==="image"&&!a?{}:{asset:m[0]}},h,m)}};let d=typeof s=="function"?s(g):s;return(d?.ownerDocument===g.ownerDocument&&d.isConnected?d:g).append(h),!0}function _(){return z()||!t?.isConnected?!1:(R(""),t.open())}async function J(h){if(!h||!g?.isConnected||z())return;let d=new FileReader;y=d,M="",k();try{let m=await ie(h,d,c);if(y!==d||!g?.isConnected)return;y=void 0;let w=E,$=await N(m);E===w&&$&&(M=$,k())}catch(m){y===d&&R(m instanceof Error&&m.message||c("fileRead"))}finally{y===d&&(y=void 0,k())}}function K(){if(!y)return!1;let h=y;return y=void 0,h.abort(),k(),!0}function Y(){E++,b?.abort(),b=void 0,t?.remove(),t=g=void 0,M="",T=!1,I=0,K(),A({restoreFocus:!1})}function ge(h){if(Y(),!!h&&(g=h,!e)){b=new AbortController,t=new D,t.tr=c,t.icon=v,t.act=d=>d==="assets"?P():_(),t.receive=J,g.replaceChildren(t);for(let d of["dragenter","dragover","dragleave","drop"])g.addEventListener(d,m=>{let w=m.dataTransfer;if(!(!w?.types.includes("Files")||n&&m.composedPath().includes(n))){if(m.preventDefault(),d==="dragover"){w.dropEffect=z()?"none":"copy";return}I=d==="drop"?0:Math.max(0,I+(d==="dragenter"?1:-1)),k(),d==="drop"&&!z()&&(w.files.length!==1?R(c("singleFile")):J(w.files[0]))}},{signal:b.signal});k()}}return{mount:ge,unmount:Y,openAssets:P,closeAssets:A,openFile:_,cancelPendingRead:K,setBusy(h){S=!!h,k()}}}export{Ne as a};
