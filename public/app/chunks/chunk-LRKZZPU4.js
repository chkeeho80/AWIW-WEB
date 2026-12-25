import{a as t,b as o}from"./chunk-GWIM5YYE.js";var d=({options:a,value:i,label:s,onPick:c,disabled:n=!1,size:r})=>o`
  <span class="choices ${r??""}" role="group" aria-label=${s}>${a.map(e=>o`
    <button type="button" class=${r?"pick":"word"} aria-pressed=${String(e.id===i)} ?disabled=${n||e.disabled}
      @click=${()=>{e.id!==i&&c(e.id)}}>${e.label}</button>`)}</span>`,p=t`
  .choices { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: var(--spacing-4) var(--spacing-24); }
  /* the dot stands in the word's own left room, so choosing a word never moves it (the old settings words: dot at the
     left edge, the word 16px in) */
  .choices .word { position: relative; margin: 0; padding-left: var(--spacing-16); }
  .choices .word[aria-pressed=true] { color: var(--choices-on, var(--color-accent)); }
  .choices .word[aria-pressed=true]::before {
    content: ''; position: absolute; left: 0; top: 50%; width: 7px; height: 7px; margin-top: -3px; border-radius: 50%; background: currentcolor;
  }
  .choices.large { gap: 0 .85em; font-size: var(--font-size-credit-choice); letter-spacing: -.025em; }
  .pick { font-weight: var(--weight-light); color: color-mix(in srgb, var(--color-ink) 36%, transparent); white-space: nowrap; }
  .pick[aria-pressed=true] { font-weight: var(--weight-credit); color: var(--color-ink); }
  .pick:hover:not(:disabled) { color: var(--color-accent); }
  .pick:disabled:not([aria-pressed=true]) { opacity: .5; cursor: default; }
  @container style(--motion:full) { .pick { transition: color var(--duration-fast), font-weight var(--duration-base) var(--ease-out); } }
`;export{d as a,p as b};
