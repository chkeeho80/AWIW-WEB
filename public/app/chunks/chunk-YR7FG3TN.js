import{a as p}from"./chunk-XCVAO3TC.js";import{b as s,c as o,f as a,i as d,j as c,l as i}from"./chunk-5JIVI2PG.js";var r=class extends d{static properties={value:{},label:{},name:{},options:{attribute:!1},changed:{type:Boolean},disabled:{type:Boolean},quiet:{type:Boolean},open:{state:!0}};#t=!1;constructor(){super(),this.value="",this.label="",this.name="",this.options=[],this.changed=!1,this.disabled=!1,this.quiet=!1,this.open=!1}static styles=[c,p,s`
    /* The word takes the size of the sentence it stands in. */
    :host { display: inline; font-size: inherit; line-height: inherit; }
    .trigger { anchor-name: --word; }
    .trigger.word { color: var(--color-ink); }
    .trigger.quiet { font-weight: var(--weight-regular); }
    .trigger.changed { color: var(--color-accent); }
    .menu {
      position-anchor: --word; position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
      inset: auto; top: anchor(bottom); left: anchor(left); margin: var(--spacing-8) 0 0 calc(-1 * var(--spacing-8));
      min-width: 270px; max-width: 440px; max-height: min(480px, 70vh); overflow: auto; scrollbar-width: none;
      padding: var(--spacing-8); border: 0; border-radius: var(--radius-16); color: var(--color-ink); font-size: var(--font-size-14); font-weight: var(--weight-regular); line-height: 1.45; white-space: normal;
      background: color-mix(in srgb, var(--color-raised-2) 92%, transparent); backdrop-filter: var(--backdrop-scrim); box-shadow: var(--shadow-popover);
    }
    .menu:popover-open { animation: open var(--duration-base) var(--ease-out); }
    [role=listbox] { display: grid; gap: 2px; }
    [role=option] {
      display: flex; align-items: baseline; gap: var(--spacing-12); width: 100%; padding: var(--spacing-8) var(--spacing-12);
      border-radius: var(--radius-8); text-align: start; color: var(--color-ink-muted); transition: background var(--duration-fast), color var(--duration-fast);
    }
    [role=option]::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; transform: translateY(-1px); }
    [role=option]:is(:hover, :focus-visible):not([aria-disabled=true]) { background: var(--color-line); color: var(--color-ink); }
    [role=option][aria-selected=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
    [role=option][aria-selected=true]::before { background: var(--color-accent); }
    [role=option][aria-disabled=true] { color: var(--color-ink-faint); cursor: default; }
    .text { display: grid; gap: 2px; min-width: 0; }
    .detail { font-size: var(--font-size-12); color: var(--color-ink-subtle); overflow-wrap: anywhere; }
    .note { margin-left: auto; font-size: var(--font-size-12); color: var(--color-ink-subtle); white-space: nowrap; }
    ::slotted(*) { display: block; margin: var(--spacing-8) var(--spacing-12) 6px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-ink-muted); }
    ::slotted(hr) { margin: var(--spacing-8) 4px; border: 0; border-top: 1px solid var(--color-line); }
    @keyframes open { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
  `];render(){return o`<button type="button" class=${`${this.quiet?"quiet":"word"} trigger${this.changed?" changed":""}`} popovertarget="menu"
        aria-label=${this.name||a} title=${this.name||a} aria-haspopup="listbox" aria-expanded=${this.open?"true":"false"} ?disabled=${this.disabled}>${this.label}</button><div id="menu" class="menu" popover="auto" @beforetoggle=${this.#i} @toggle=${this.#r} @keydown=${this.#n}>
        <div role="listbox" aria-label=${this.label}>${this.options.map(e=>o`
          <button type="button" role="option" tabindex="-1" aria-selected=${e.id===this.value?"true":"false"}
            aria-disabled=${e.disabled?"true":"false"} @click=${()=>this.#a(e)}>
            <span class="text"><span>${e.label}</span>${e.detail?o`<span class="detail">${e.detail}</span>`:""}</span>
            ${e.note?o`<span class="note">${e.note}</span>`:""}</button>`)}</div>
        <slot name="help"></slot><slot name="footer"></slot>
      </div>`}get#o(){return this.renderRoot.querySelector(".menu")}get#e(){return[...this.renderRoot.querySelectorAll("[role=option]")]}close(){this.open&&this.#o.hidePopover()}#a(e){e.disabled||(this.close(),e.id!==this.value&&i(this,"awiw-pick",{value:e.id}))}#i(e){e.newState==="closed"&&(this.#t=this.#o.matches(":focus-within"))}async#r(e){this.open=e.newState==="open",i(this,"awiw-toggle",{open:this.open}),await this.updateComplete,this.open?(this.#e.find(t=>t.getAttribute("aria-selected")==="true")??this.#e[0])?.focus():this.#t&&this.renderRoot.querySelector(".trigger")?.focus()}#n(e){let t=this.#e,n=t.indexOf(this.renderRoot.querySelector("[role=option]:focus")),l=e.key==="ArrowDown"?n+1:e.key==="ArrowUp"?n-1:e.key==="Home"?0:e.key==="End"?t.length-1:null;l===null||!t.length||(e.preventDefault(),t[(l+t.length)%t.length].focus())}};customElements.define("awiw-word-menu",r);
