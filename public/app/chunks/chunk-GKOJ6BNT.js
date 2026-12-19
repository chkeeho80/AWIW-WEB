import{a as r,b as o,g as n,h as l,j as s,k as p,l as c}from"./chunk-LUWTSJRC.js";var d=class extends n{static properties={text:{},yesLabel:{attribute:"yes-label"},noLabel:{attribute:"no-label"},danger:{type:Boolean},asking:{type:Boolean,reflect:!0}};#e=null;constructor(){super(),this.text="",this.yesLabel="",this.noLabel="",this.danger=!1,this.asking=!1}static styles=[l,c,r`
    :host(:not([asking])) { display: none; }
    div {
      display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-12) var(--spacing-24); padding: var(--spacing-12) var(--spacing-24);
      border-radius: var(--radius-16); background: color-mix(in srgb, var(--color-progress) 8%, var(--color-raised-2));
      font-size: var(--font-size-14); animation: arrive var(--duration-base) var(--ease-out);
    }
    p { flex: 1 1 240px; margin: 0; }
    span { display: flex; align-items: center; gap: var(--spacing-24); }
    .primary { height: 40px; }
    @keyframes arrive { from { opacity: 0; transform: translateY(-4px); } }
  `];render(){return o`<div role="group" aria-live="polite" @keydown=${e=>{e.key==="Escape"&&(e.stopPropagation(),this.#t(!1))}}><p>${this.text}</p><span>
      <button type="button" class=${this.danger?"primary danger":"primary"} @click=${()=>this.#t(!0)}>${this.yesLabel}</button>
      <button type="button" class="quiet" @click=${()=>this.#t(!1)}>${this.noLabel}</button></span></div>`}ask(){this.#e?.(!1),this.asking=!0;let e=new Promise(t=>{this.#e=t});return this.updateComplete.then(()=>this.renderRoot.querySelector(".primary")?.focus()),e}#t(e){let t=this.#e;this.#e=null,this.asking=!1,t?.(e),s(this,"awiw-answer",{yes:e})}#a=e=>{this.#e&&e.composedPath()[0].contains(this)&&this.#t(!1)};connectedCallback(){super.connectedCallback(),window.addEventListener("awiw-close",this.#a)}disconnectedCallback(){super.disconnectedCallback(),window.removeEventListener("awiw-close",this.#a),this.#e&&this.#t(!1)}};customElements.define("awiw-question",d);var a=null;function u(i){for(let e of i.querySelectorAll("*")){if(e.hasAttribute("autofocus"))return e;let t=e.shadowRoot&&u(e.shadowRoot);if(t)return t}return null}var h=class extends n{static properties={open:{type:Boolean,reflect:!0},heading:{},closeLabel:{attribute:"close-label"},size:{reflect:!0},busy:{type:Boolean},actionLabel:{attribute:"action-label"}};#e=null;constructor(){super(),this.open=!1,this.heading="",this.closeLabel="",this.size="normal",this.busy=!1,this.actionLabel=""}static styles=[l,c,r`
    :host { display: contents; }
    dialog {
      /* The shell keeps --sidebar-width; the window and its dim backdrop start right of the menu. */
      position: fixed; inset: 0 0 0 var(--sidebar-width, 0px); margin: auto; height: fit-content;
      width: min(720px, calc(100vw - var(--sidebar-width, 0px) - 72px)); max-width: none; max-height: min(88dvh, 980px);
      padding: 50px 56px 46px; border: 0; border-radius: var(--radius-24); overflow: auto; scrollbar-width: none;
      background: var(--color-raised-1); color: var(--color-ink); box-shadow: var(--shadow-window);
    }
    :host([size=small]) dialog { width: min(600px, calc(100vw - var(--sidebar-width, 0px) - 72px)); }
    :host([size=large]) dialog { width: min(820px, calc(100vw - var(--sidebar-width, 0px) - 72px)); }
    dialog[open] { animation: arrive var(--duration-slow) var(--ease-out); }
    /* On a large screen the app's windows are a quarter larger again on top of the page zoom (the old windows' rule);
       zoom also scales the left offset, so it is divided back. */
    @media (min-height: 1300px) and (min-width: 2200px) { dialog { zoom: 1.25; inset: 0 0 0 calc(var(--sidebar-width, 0px) / 1.25); } }
    dialog::backdrop { left: var(--sidebar-width, 0px); background: color-mix(in srgb, var(--color-stage) 72%, transparent); backdrop-filter: var(--backdrop-scrim); }
    header { display: flex; align-items: baseline; gap: var(--spacing-24); margin-bottom: var(--spacing-24); }
    h2 {
      flex: 1; min-width: 0; margin: 0; font-size: var(--font-size-36); font-weight: var(--weight-bold);
      line-height: var(--line-height-tight); letter-spacing: var(--tracking-display); overflow-wrap: anywhere; word-break: keep-all;
    }
    /* The close word and the screen's word beside it, in the same faint look. */
    header .quiet { font-size: var(--font-size-14); font-weight: var(--weight-regular); }
    @keyframes arrive { from { opacity: 0; transform: translateY(26px) scale(.965); } }
  `];render(){return o`<dialog aria-labelledby="heading" aria-busy=${this.busy?"true":"false"} @cancel=${this.#a}>
      <header><h2 id="heading">${this.heading}</h2>
        ${this.actionLabel?o`<button type="button" class="quiet" @click=${()=>s(this,"awiw-action",{})}>${this.actionLabel}</button>`:""}
        <button type="button" class="quiet close" @click=${()=>this.close("button")}>${this.closeLabel}</button></header>
      <slot></slot>
      <slot name="notices"></slot>
    </dialog>`}close(e="button"){this.open&&(this.open=!1,s(this,"awiw-close",{reason:e}))}async#t(e){await Promise.all([...this.children].map(t=>t.updateComplete)),e.open&&(u(this)??this.renderRoot.querySelector(".close"))?.focus()}#a(e){e.preventDefault(),this.close("escape")}updated(){let e=this.renderRoot.querySelector("dialog");this.open&&!e.open?(a&&a!==this&&a.close("replaced"),a=this,this.#e=p(),e.showModal(),this.#t(e)):!this.open&&e.open&&(e.close(),a===this&&(a=null),this.#e?.isConnected&&this.#e.focus(),this.#e=null)}disconnectedCallback(){super.disconnectedCallback(),a===this&&(a=null)}};customElements.define("awiw-dialog",h);async function k(i){try{return await navigator.clipboard.writeText(i),!0}catch{return!1}}export{k as a};
