import{a,b as t,h as n,i as c,k as l,t as d}from"./chunk-4G4FHROU.js";var r=class extends n{static properties={value:{},label:{},placeholder:{},browseLabel:{attribute:"browse-label"},clearLabel:{attribute:"clear-label"},pickTitle:{attribute:"pick-title"},disabled:{type:Boolean},box:{type:Boolean,reflect:!0},choose:{attribute:!1},shortcuts:{attribute:!1},picking:{state:!0}};#e=null;constructor(){super(),this.value="",this.label="",this.placeholder="",this.browseLabel="",this.clearLabel="",this.pickTitle="",this.disabled=!1,this.box=!1,this.shortcuts=[],this.choose=null,this.picking=!1}static styles=[c,d,a`
    div { display: flex; align-items: flex-end; gap: var(--spacing-12); }
    label { flex: 1; }
    .browse, .clear { display: inline-flex; align-items: center; height: 52px; margin: 0; }
    :host([box]) div { align-items: center; gap: var(--spacing-8); }
    :host([box]) :is(.browse, .clear) { height: 36px; font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    :host([box]) :is(.browse, .clear):disabled { color: var(--color-ink-faint); }
  `];render(){return t`<div><label class=${this.box?"field box compact":"field"}>${this.label?t`<span>${this.label}</span>`:""}
        <input .value=${this.value} placeholder=${this.placeholder} aria-label=${this.label||this.pickTitle} spellcheck="false" autocomplete="off" ?disabled=${this.disabled}
          @input=${this.#t} @keydown=${this.#l}></label>
      ${this.choose?t`<button type="button" class="word browse" ?disabled=${this.disabled||this.picking} @click=${this.#a}>${this.browseLabel}</button>`:""}
      ${this.clearLabel?t`<button type="button" class="quiet clear" ?disabled=${this.disabled||this.picking||!this.value} @click=${this.#i}>${this.clearLabel}</button>`:""}</div>`}#t(e){this.value=e.target.value,l(this,"awiw-input",{value:this.value})}#i(){this.value="",l(this,"awiw-input",{value:""}),this.renderRoot.querySelector("input")?.focus()}#l(e){e.key==="Enter"&&!e.isComposing&&(e.preventDefault(),l(this,"awiw-submit",{value:this.value}))}async#a(){if(!this.choose||this.picking)return;let e=this.#e=new AbortController;this.picking=!0;try{let i=await this.choose({title:this.pickTitle,initialPath:this.value,signal:e.signal,shortcuts:this.shortcuts});i&&!e.signal.aborted&&(this.value=i,l(this,"awiw-input",{value:i}))}finally{this.#e===e&&(this.#e=null,this.picking=!1,await this.updateComplete,this.renderRoot.querySelector(".browse")?.focus())}}disconnectedCallback(){super.disconnectedCallback(),this.#e?.abort(),this.#e=null,this.picking=!1}};customElements.define("awiw-folder-field",r);var f=a`
  .facts { display: grid; gap: var(--spacing-8); margin: 0; }
  .facts > div { display: grid; grid-template-columns: var(--facts-label, 140px) minmax(0, 1fr); gap: var(--spacing-16); align-items: baseline; }
  .facts dt { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .facts dd { margin: 0; font-size: var(--font-size-14); color: var(--color-ink); overflow-wrap: anywhere; }
  .facts.mono dd { font-family: var(--font-family-mono); }
  .facts.large { gap: 0; }
  .facts.large > div { padding: 7px 0; }
  .facts.large dt { font-size: var(--font-size-14); }
  .facts.large dd { font-size: var(--font-size-16); line-height: var(--line-height-body); }
  .facts dd.unknown { color: var(--color-ink-subtle); }
`,v=(o,e,i="")=>t`<dl class="facts ${i}">${o.map(s=>t`
  <div><dt>${s.label}</dt><dd class=${s.value?"":"unknown"}>${s.value||e}</dd></div>`)}</dl>`;export{f as a,v as b};
