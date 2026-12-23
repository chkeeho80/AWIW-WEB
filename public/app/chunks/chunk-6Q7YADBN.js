import{a as l}from"./chunk-5TGOS2FF.js";import{a as s,b as i,h as n,i as r,k as o}from"./chunk-DC4J6RBV.js";var t=class extends n{static properties={text:{},yesLabel:{attribute:"yes-label"},noLabel:{attribute:"no-label"},danger:{type:Boolean},asking:{type:Boolean,reflect:!0}};#e=null;constructor(){super(),this.text="",this.yesLabel="",this.noLabel="",this.danger=!1,this.asking=!1}static styles=[r,l,s`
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
  `];render(){return i`<div role="group" aria-live="polite" @keydown=${e=>{e.key==="Escape"&&(e.preventDefault(),e.stopPropagation(),this.#a(!1))}}><p>${this.text}</p><span>
      <button type="button" class=${this.danger?"primary danger":"primary"} @click=${()=>this.#a(!0)}>${this.yesLabel}</button>
      <button type="button" class="quiet" @click=${()=>this.#a(!1)}>${this.noLabel}</button></span></div>`}ask(e="yes"){this.#e?.(!1),this.asking=!0;let a=new Promise(c=>{this.#e=c});return this.updateComplete.then(()=>this.renderRoot.querySelector(e==="no"?".quiet":".primary")?.focus()),a}#a(e){let a=this.#e;this.#e=null,this.asking=!1,a?.(e),o(this,"awiw-answer",{yes:e})}#t=e=>{this.#e&&e.composedPath()[0].contains(this)&&this.#a(!1)};connectedCallback(){super.connectedCallback(),window.addEventListener("awiw-close",this.#t)}disconnectedCallback(){super.disconnectedCallback(),window.removeEventListener("awiw-close",this.#t),this.#e&&this.#a(!1)}};customElements.define("awiw-question",t);
