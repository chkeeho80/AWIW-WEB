import{b as a,c as e,i as s,j as t}from"./chunk-5JIVI2PG.js";var r=class extends s{static properties={heading:{},count:{},value:{type:Number},max:{type:Number},barLabel:{attribute:"bar-label"}};constructor(){super(),this.heading="",this.count="",this.value=0,this.max=0,this.barLabel=""}static styles=[t,a`
    header { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--spacing-4) var(--spacing-12); }
    strong { font-weight: var(--weight-medium); }
    small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    progress { display: block; width: 100%; height: 4px; margin: var(--spacing-12) 0; border: 0; border-radius: var(--radius-pill); overflow: hidden; background: var(--color-line); appearance: none; }
    progress::-webkit-progress-bar { background: var(--color-line); }
    progress::-webkit-progress-value { background: var(--color-accent); transition: width var(--duration-base) var(--ease-out); }
  `];render(){return e`<header><strong aria-live="polite">${this.heading}</strong><small>${this.count}</small></header>
      ${this.max?e`<progress max=${this.max} .value=${this.value} aria-label=${this.barLabel}></progress>`:""}`}};customElements.define("awiw-progress",r);
