import{a as C,b as a}from"./chunk-OT5YYAYP.js";import{a as c}from"./chunk-O7YUVYXT.js";import{a as g,b as o,h as b,i as v,m as w,n as u,o as y,p as $,q as p,t as x}from"./chunk-JZ32K6AF.js";import{l as d}from"./chunk-NWKQCS2Q.js";var f="/api/civitai/curate/feeds",O=p({initial:[],delay:()=>null,async read(r,e){if(r.length)return r;try{let s=await d("/api/civitai/curate/catalog",{signal:e});return Array.isArray(s?.baseModels)?s.baseModels.filter(t=>typeof t=="string"&&t):[]}catch(s){if(u(s))throw s;return r}}}),l=p({initial:y(),read:$(f),delay:()=>null});async function F(r,e){let s=await d(f,{body:r,signal:e});return l.nudge(),s}async function k(r,e,s){let t=await d(`${f}/${encodeURIComponent(r)}/creators`,{body:{username:e},signal:s});return l.nudge(),t}var A=r=>String(r||"").normalize("NFKC").toLowerCase().replaceAll("ß","ss").replaceAll("ς","σ");function L(r){let e=typeof r=="string"?r.normalize("NFKC").trim().replace(/^@/,""):"";return e&&e.length<=96&&!/\s|[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(e)&&![".",".."].includes(e)?e:""}var m=null;function j(r,e){let s=L(r);s&&(m??=document.body.appendChild(document.createElement("awiw-civitai-creator-feed"))).show(s,e)}function D(){m?.hide()}var G=()=>!!m?.open,h=class extends b{static properties={open:{state:!0},username:{state:!0},feeds:{state:!0},fresh:{state:!0},busy:{state:!0},failure:{state:!0},creating:{state:!0},name:{state:!0}};#a={toast:()=>{}};#s=null;#e=null;constructor(){super(),this.open=!1,this.username="",this.feeds=[],this.fresh=!1,this.busy=!1,this.failure=null,this.creating=!1,this.name=""}static styles=[v,x,C,g`
    :host { display: contents; }
    .who { margin: -24px 0 0; }
    .intro { margin: 34px 0 14px; }
    .list { display: grid; margin: 14px 0 0; }
    .row {
      display: flex; align-items: baseline; justify-content: space-between; gap: 20px; width: 100%; padding: 12px 0; text-align: left;
      transition: color var(--duration-fast), padding var(--duration-base) var(--ease-out);
    }
    .row strong { font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.01em; overflow-wrap: anywhere; }
    .row small { margin-left: 14px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    .row > span:last-child { font-size: var(--font-size-22); color: var(--color-ink-muted); }
    .row:not(:disabled):hover, .row:not(:disabled):hover > span:last-child { padding-left: 12px; color: var(--color-accent); }
    .row:not(:disabled):hover > span:last-child { padding-left: 0; }
    .row:disabled { opacity: .45; }
    .star { color: var(--color-progress); }
    [role=status], .warn { margin: 14px 0 0; }
    .new { display: block; padding-top: 26px; }
    form { display: flex; align-items: flex-end; gap: 24px; }
    form label { display: flex; flex: 1 1 0; flex-direction: column; gap: 10px; min-width: 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    input {
      width: 100%; height: 46px; padding: 0 16px; border: 0; border-radius: var(--radius-12); outline: 0;
      background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: var(--color-ink); font: inherit; font-size: var(--font-size-14);
      transition: background var(--duration-fast);
    }
    input:is(:hover, :focus) { background: color-mix(in srgb, var(--color-ink) 11%, transparent); }
    .new p { margin: 14px 0 0; }
  `];show(e,s){this.#t(),this.#a=s,this.username=e,this.name="@"+e,this.feeds=[],this.fresh=!1,this.busy=!1,this.failure=null,this.creating=!1,this.#s=l.subscribe(({data:t,error:i})=>{this.fresh=!0,this.feeds=i?[]:t?.items??[],this.failure=i?{message:i.message,loadFailed:!0}:null}),l.refresh(),this.open=!0}hide(){this.busy||this.#t()}#t(){this.#e?.abort(),this.#e=null,this.#s?.(),this.#s=null,this.busy=!1,this.open=!1}#i(){this.fresh=!1,this.failure=null,l.refresh()}async#r(e,s=""){if(this.busy)return;let t=this.#e=new AbortController,i=this.username,{toast:z,onSaved:N}=this.#a;this.busy=!0,this.failure=null;try{let n=e?await k(e,i,t.signal):{feed:await F({name:s,rules:{creators:[{username:i}],sort:"Newest",period:"AllTime"}},t.signal),added:!0};if(t!==this.#e)return;this.#t(),N?.(n.feed,n.added),z(n.added?a("feedSaved",{name:n.feed.name}):a("feedAlreadyIn"))}catch(n){if(t!==this.#e||u(n))return;this.failure={message:w(n).message||a("feedSaveFailed"),loadFailed:!1},this.busy=!1}}async#o(){this.creating=!0,await this.updateComplete,this.renderRoot.querySelector("input")?.focus()}#n(e){let s=e.rules?.creators??[],t=s.some(i=>A(i.username)===A(this.username));return o`<button type="button" class="row" ?disabled=${this.busy||t} @click=${()=>{this.#r(e.id)}}>
      <span>${e.favorite?o`<span class="star" aria-label=${a("favorite")}>★</span> `:""}<strong>${e.name}</strong><small>${t?a("feedAlready"):a("feedCreators",{count:s.length})}</small></span>
      <span aria-hidden="true">${t?"✓":"+"}</span></button>`}render(){let e=this.busy&&this.fresh,s=[...this.feeds].sort((t,i)=>+!!i.favorite-+!!t.favorite);return o`<awiw-dialog .open=${c(this.open)} size="large" heading=${a("feedTitle")} close-label=${a("close")} ?busy=${e}
      @awiw-close=${t=>{t.stopPropagation(),e?this.requestUpdate():this.#t()}}>
      <p class="who">@${this.username}</p>
      <p class="intro">${a("feedIntro")}</p>
      ${this.failure?o`<p class="warn" role="alert">${this.failure.message}</p>${this.failure.loadFailed?o`<button type="button" class="word go" @click=${()=>this.#i()}>${a("retry")}</button>`:""}`:""}
      ${this.fresh?o`<div class="list">${s.length?s.map(t=>this.#n(t)):o`<p>${a("feedNone")}</p>`}</div>`:o`<p role="status">${a("feedLoading")}</p>`}
      ${e?o`<p role="status">${a("saving")}</p>`:""}
      <div class="new">${this.creating?o`<form @submit=${t=>{t.preventDefault();let i=this.name.trim();i&&this.#r(null,i)}}>
          <label><span>${a("feedNewName")}</span><input name="name" maxlength="160" required .value=${c(this.name)} ?disabled=${this.busy}
            @input=${t=>{this.name=t.target.value}}></label>
          <button class="primary" ?disabled=${this.busy||!this.fresh}>${a("feedCreate")}</button></form>
        <p class="small">${a("feedNewNote")}</p>`:o`<button type="button" class="word go" ?disabled=${this.busy||!this.fresh||this.feeds.length>=100} @click=${()=>{this.#o()}}>${a("feedNew")}</button>`}</div>
    </awiw-dialog>`}};customElements.define("awiw-civitai-creator-feed",h);export{O as a,j as b,D as c,G as d};
