import{a as b,b as v}from"./chunk-DSTV67L3.js";import{a as m}from"./chunk-3D4TNQSZ.js";import{b as f}from"./chunk-WW3FRFBH.js";import{c as r,k as g}from"./chunk-NQ2OD2AA.js";import{a as h,b as s,e as d,i as u}from"./chunk-GWIM5YYE.js";import"./chunk-VC46IEJQ.js";var c=(l,e)=>g("/api/directories?path="+encodeURIComponent(l),{signal:e});var x=l=>l.map(({name:e,path:t})=>({path:t,name:l.filter(o=>o.name===e).length>1?t.split(/[\\/]/).filter(Boolean).slice(-2).join(" › "):e||t})),p=class extends b{static properties={heading:{},shortcuts:{attribute:!1},typed:{state:!0},folder:{state:!0},roots:{state:!0},loading:{state:!0},error:{state:!0}};none=null;#e=new AbortController;constructor(){super(),this.heading="",this.shortcuts=[],this.typed="",this.folder=null,this.roots=[],this.loading=!0,this.error=""}static styles=[u,m,v,h`
    dialog { --ask-width: 820px; display: grid; grid-template-rows: auto auto auto minmax(0, 1fr) auto; height: min(750px, 88dvh); padding: 36px 40px 30px; overflow: hidden; }
    header { display: flex; align-items: baseline; gap: var(--spacing-24); margin-bottom: var(--spacing-24); }
    h2 { flex: 1; font-size: var(--font-size-28); }
    form { display: flex; align-items: flex-end; gap: var(--spacing-16); }
    label { flex: 1; }
    form .word { height: var(--spacing-48); }
    .places { display: flex; flex-wrap: wrap; gap: var(--spacing-8) var(--spacing-24); margin: var(--spacing-16) 0; font-size: var(--font-size-14); }
    .folders { display: grid; grid-template-columns: 190px minmax(0, 1fr); min-height: 0; border-top: 1px solid var(--color-line); border-bottom: 1px solid var(--color-line); }
    .folders:not(:has(aside)) { grid-template-columns: minmax(0, 1fr); }
    aside { border-right: 1px solid var(--color-line); }
    aside, .list { --focus-gap: -2px; min-height: 0; padding: var(--spacing-8) 0; overflow: auto; scrollbar-width: thin; outline: 0; }
    aside { padding-right: var(--spacing-8); }
    .list { padding-left: var(--spacing-8); }
    .row { display: flex; align-items: center; gap: var(--spacing-12); width: 100%; min-height: 42px; padding: 0 var(--spacing-12); border-radius: var(--radius-10); text-align: left; transition: background var(--duration-fast); }
    .row:hover:not(:disabled) { background: var(--color-line); }
    .row span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    svg { flex: none; width: 17px; height: 17px; fill: none; stroke: var(--color-ink-subtle); stroke-width: 1.5; }
    .list p { margin: var(--spacing-16) var(--spacing-12); color: var(--color-ink-muted); }
    .error { margin: 0 0 var(--spacing-12); color: var(--color-danger); overflow-wrap: anywhere; }
    footer { display: flex; align-items: center; gap: var(--spacing-24); margin-top: var(--spacing-24); }
    footer p { flex: 1; min-width: 0; margin: 0; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    footer b { display: block; color: var(--color-ink); font-weight: var(--weight-regular); overflow-wrap: anywhere; }
    .primary { height: 44px; }
  `];render(){let{folder:e,loading:t}=this,o=e?.path?e.items??[]:this.roots,i=(a,n,w=!1)=>s`<button type="button" class="word" title=${n||d} ?disabled=${t||w} @click=${()=>this.browse(n)}>${a}</button>`;return s`<dialog aria-labelledby="heading">
      <header><h2 id="heading">${this.heading}</h2><button type="button" class="quiet" @click=${this.leave}>${r("취소","Cancel")}</button></header>
      <form @submit=${a=>{a.preventDefault(),this.browse(this.typed)}}>
        <label class="field box"><span>${r("폴더 경로","Folder path")}</span><input .value=${this.typed} placeholder=${r("폴더의 전체 경로 입력","Enter a full folder path")} autocomplete="off" spellcheck="false"
          @input=${a=>{this.typed=a.target.value}}></label>
        <button class="word" ?disabled=${t}>${r("이동","Go")}</button></form>
      <div><div class="places">${i(r("내 PC / 홈","Locations"),"")}${i(r("상위 폴더","Up one folder"),e?.parent??"",!e?.parent)}
        ${this.shortcuts.map(({name:a,path:n})=>i(a,n))}</div>
        ${this.error?s`<p class="error" role="alert">${this.error}</p>`:d}</div>
      <div class="folders" aria-busy=${t}>
        ${e?.path&&this.roots.length?s`<aside aria-label=${r("내 PC / 홈","Locations")}>${this.roots.map(this.#t)}</aside>`:d}
        <div class="list" tabindex="-1" aria-label=${r("현재 폴더","Current folder")}>${t?s`<p role="status">${r("폴더 불러오는 중…","Loading folders…")}</p>`:o.length?o.map(this.#t):this.error?d:s`<p>${r("하위 폴더가 없습니다.","This folder has no subfolders.")}</p>`}</div></div>
      <footer><p>${r("선택할 폴더","Folder to select")}<b>${e?.path||r("위치를 선택하세요","Choose a location")}</b></p>
        <button type="button" class="primary" ?disabled=${t||!!this.error||!e?.path} @click=${()=>this.answer(e.path)}>${r("현재 폴더 선택","Select this folder")}</button></footer>
    </dialog>`}#t=({name:e,path:t})=>s`<button type="button" class="row" title=${t} ?disabled=${this.loading} @click=${()=>this.browse(t)}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5h6l2 2h10v12H3Z"/></svg><span>${e==="Home"?r("홈","Home"):e||t}</span></button>`;async browse(e){this.#e.abort();let{signal:t}=this.#e=new AbortController;this.loading=!0,this.error="",this.typed=e,e&&!this.roots.length&&c("",t).then(({roots:o})=>{this.roots=o??[]}).catch(()=>{});try{let o=await c(e,t);this.folder=o,this.typed=o.path||"",o.roots?.length&&(this.roots=o.roots)}catch(o){if(f(o))return;this.error=o.message||r("폴더를 불러오지 못했습니다.","The folders could not be loaded.")}t.aborted||(this.loading=!1,await this.updateComplete,this.renderRoot.querySelector(this.error?"input":".list")?.focus())}disconnectedCallback(){super.disconnectedCallback(),this.#e.abort()}};customElements.define("awiw-folder-window",p);function A({initialPath:l="",title:e=r("폴더 선택","Choose a folder"),signal:t,shortcuts:o=[]}={}){let i=new p;i.heading=e,i.shortcuts=x(o.filter(n=>n?.path));let a=i.ask(t);return i.isConnected&&i.browse(String(l||"")),a}export{A as chooseFolder,x as namedShortcuts};
