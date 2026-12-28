import{a as p}from"./chunk-3D4TNQSZ.js";import{a as n,b as i,h as c,i as d,k as o,l as h}from"./chunk-GWIM5YYE.js";var t=null;function u(l){for(let e of l.querySelectorAll("*")){if(e.hasAttribute("autofocus"))return e;let a=e.shadowRoot&&u(e.shadowRoot);if(a)return a}return null}var s=class extends c{static properties={open:{type:Boolean,reflect:!0},heading:{},closeLabel:{attribute:"close-label"},size:{reflect:!0},busy:{type:Boolean},actionLabel:{attribute:"action-label"},finish:{type:Boolean}};#e=null;constructor(){super(),this.open=!1,this.heading="",this.closeLabel="",this.size="normal",this.busy=!1,this.actionLabel="",this.finish=!1}static styles=[d,p,n`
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
    :host([size=wide]) dialog { width: min(1180px, calc(100vw - var(--sidebar-width, 0px) - 64px)); }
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
    header .primary { height: 42px; font-size: var(--font-size-15); }
    @keyframes arrive { from { opacity: 0; transform: translateY(26px) scale(.965); } }
  `];render(){return i`<dialog aria-labelledby="heading" aria-busy=${this.busy?"true":"false"} @cancel=${this.#a}>
      <header><h2 id="heading">${this.heading}</h2>
        ${this.actionLabel?i`<button type="button" class="quiet" @click=${()=>o(this,"awiw-action",{})}>${this.actionLabel}</button>`:""}
        <button type="button" class="${this.finish?"primary":"quiet"} close" @click=${()=>this.close("button")}>${this.closeLabel}</button></header>
      <slot></slot>
    </dialog>`}close(e="button"){this.open&&(this.open=!1,o(this,"awiw-close",{reason:e}))}async#t(e){if(await Promise.all([...this.children].map(f=>f.updateComplete)),!e.open)return;let a=u(this);if(a){a.focus();return}let r=this.renderRoot.querySelector(".close");r?.blur(),r?.focus({focusVisible:!1})}#a(e){e.preventDefault(),this.close("escape")}updated(){let e=this.renderRoot.querySelector("dialog");this.open&&!e.open?(t&&t!==this&&t.close("replaced"),t=this,this.#e=h(),e.showModal(),this.#t(e)):!this.open&&e.open&&(e.close(),t===this&&(t=null),this.#e?.isConnected&&this.#e.focus(),this.#e=null)}disconnectedCallback(){super.disconnectedCallback(),t===this&&(t=null)}};customElements.define("awiw-dialog",s);
