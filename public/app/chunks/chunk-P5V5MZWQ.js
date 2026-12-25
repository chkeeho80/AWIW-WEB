import{a as s,b as t}from"./chunk-GWIM5YYE.js";var o=s`
  .facts { display: grid; gap: var(--spacing-8); margin: 0; }
  .facts > div { display: grid; grid-template-columns: var(--facts-label, 140px) minmax(0, 1fr); gap: var(--spacing-16); align-items: baseline; }
  .facts dt { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .facts dd { margin: 0; font-size: var(--font-size-14); color: var(--color-ink); overflow-wrap: anywhere; }
  .facts.mono dd { font-family: var(--font-family-mono); }
  .facts.large { gap: 0; }
  .facts.large > div { padding: 5px 0; }
  .facts.large dt { font-size: var(--font-size-credit-note); }
  .facts.large dd { font-size: var(--font-size-credit-act); line-height: var(--line-height-body); }
  .facts dd.unknown { color: var(--color-ink-subtle); }
`,r=(e,i,n="")=>t`<dl class="facts ${n}">${e.map(a=>t`
  <div><dt>${a.label}</dt><dd class=${a.value?"":"unknown"}>${a.value||i}</dd></div>`)}</dl>`;export{o as a,r as b};
