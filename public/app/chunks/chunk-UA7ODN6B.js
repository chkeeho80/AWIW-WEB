import{a as s,b as o}from"./chunk-GWIM5YYE.js";var n=({options:r,value:i,label:a,onPick:t,disabled:c=!1,size:l})=>o`
  <span class="choices ${l??""}" role="group" aria-label=${a}>${r.map(e=>o`
    <button type="button" class="word" aria-pressed=${String(e.id===i)} ?disabled=${c||e.disabled}
      @click=${()=>{e.id!==i&&t(e.id)}}>${e.label}</button>`)}</span>`,p=s`
  .choices { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: var(--spacing-4) var(--spacing-24); }
  /* the dot stands in the word's own left room, so choosing a word never moves it (the old settings words: dot at the
     left edge, the word 16px in) */
  .choices .word { position: relative; margin: 0; padding-left: var(--spacing-16); }
  .choices .word[aria-pressed=false] { color: var(--choices-off, var(--color-ink-muted)); }
  .choices .word[aria-pressed=true] { color: var(--choices-on, var(--color-accent)); }
  .choices.large .word { font-size: var(--font-size-22); }
  .choices .word[aria-pressed=true]::before {
    content: ''; position: absolute; left: 0; top: 50%; width: 7px; height: 7px; margin-top: -3px; border-radius: 50%; background: currentcolor;
  }
`;export{n as a,p as b};
