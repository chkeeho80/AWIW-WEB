import{b as r,c as a,f as i}from"./chunk-5JIVI2PG.js";var s=t=>t??i;function f(t){return a`<button class="rail-result" data-result=${t.id} title=${t.title} aria-label=${s(t.name?void 0:t.title)}
    aria-pressed=${!!t.pressed} ?disabled=${!!t.disabled} @click=${t.open}>
    ${t.art}${t.name?a`<span><b>${t.name}</b>${t.detail?a`<small>${t.detail}</small>`:i}</span>`:i}</button>`}var g=r`
  .rail-result {--focus-gap:-2px}
  .rail-result {position:relative;flex:none;display:flex;align-items:center;gap:10px;width:100%;padding:8px;border-radius:var(--radius-12);text-align:start;transition:background var(--duration-fast)}
  .rail-result:hover {background:var(--create-line)}
  .rail-result[aria-pressed=true] {background:color-mix(in srgb,var(--color-accent) 10%,transparent);outline:1px solid var(--color-accent);outline-offset:-1px}
  .rail-result>span {flex:1;min-width:0}
  .rail-result :is(b,small) {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .rail-result b {font-size:var(--font-size-13);font-weight:500;color:var(--create-paper)}
  .rail-result small {margin-top:2px;font-size:var(--font-size-11);color:var(--create-muted)}
  .rail-result>:is(img,video) {flex:none;width:40px;height:40px;object-fit:cover;border-radius:var(--radius-8)}
  .rail-result:has(>:is(img,video):only-child) {padding:0;overflow:hidden;border-radius:var(--radius-10)}
  .rail-result>:is(img,video):only-child {width:100%;height:auto;aspect-ratio:1;border-radius:inherit}
  .rail-result:has(>:is(img,video):only-child)[aria-pressed=true] {outline:2px solid var(--color-accent);outline-offset:-2px}
`;var l=class{writing=!1;repaint;constructor(e){this.repaint=e}wake=()=>{this.writing||(this.writing=!0,this.repaint())};settle(e){let o=e.querySelector(".prompt");o?.blur(),o&&(o.scrollTop=0),this.writing&&(this.writing=!1,this.repaint())}resting(e){return e&&!this.writing}},x=r`
  .prompt {transition:max-height var(--duration-slow) var(--ease-motion)}
  .dock[data-resting] .prompt {max-height:var(--prompt-line,32px);overflow:hidden;cursor:pointer;mask-image:linear-gradient(90deg,var(--create-paper) 88%,transparent)}
  :host-context([data-motion=reduced]) .prompt {transition:none}
`;export{f as a,g as b,l as c,x as d};
/*! Bundled license information:

lit-html/directives/if-defined.js:
  (**
   * @license
   * Copyright 2018 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)
*/
