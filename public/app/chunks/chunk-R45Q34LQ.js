import{a as l}from"./chunk-DNQJ4RKY.js";import{a,b as r,e as i}from"./chunk-GWIM5YYE.js";var s=t=>t??i;var n=4;function c(t){return r`<button class="rail-result" data-result=${t.id} title=${t.title} aria-label=${s(t.name?void 0:t.title)}
    aria-pressed=${!!t.pressed} ?disabled=${!!t.disabled} @click=${t.open}>
    ${t.art}${t.name?r`<span><b>${t.name}</b>${t.detail?r`<small>${t.detail}</small>`:i}</span>`:i}</button>`}var p=class{all=!1;repaint;constructor(e){this.repaint=e}fold(){this.all=!1}view(e){return e.length?r`<p class="rail-title" title=${l("otherRecentHelp")}>${l("otherRecent")}</p>
      ${(this.all?e:e.slice(0,n)).map(c)}
      ${e.length>n?r`<button class="rail-more" aria-expanded=${this.all} @click=${()=>{this.all=!this.all,this.repaint()}}>
        ${l(this.all?"railLess":"railMore",{count:e.length})}</button>`:i}`:i}},b=a`
  .rail-title {margin:0;padding:6px 8px 4px;font-size:var(--font-size-11);line-height:1.4;font-weight:600;text-align:start;color:var(--create-muted)}
  :is(.rail-result,.rail-more) {--focus-gap:-2px}
  .rail-result {position:relative;flex:none;display:flex;align-items:center;gap:10px;width:100%;padding:8px;border-radius:var(--radius-12);text-align:start;transition:background var(--duration-fast)}
  .rail-result:hover {background:var(--create-line)}
  .rail-result[aria-pressed=true] {background:color-mix(in srgb,var(--color-accent) 10%,transparent);outline:1px solid var(--color-accent);outline-offset:-1px}
  .rail-result>span {flex:1;min-width:0}
  .rail-result :is(b,small) {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .rail-result b {font-size:var(--font-size-13);font-weight:500;color:var(--create-paper)}
  .rail-result small {margin-top:2px;font-size:var(--font-size-11);color:var(--create-muted)}
  .rail-result>:is(img,video) {flex:none;width:40px;height:40px;object-fit:cover;border-radius:var(--radius-8)}
  .rail-result>:is(img,video):last-child {width:100%;height:auto;aspect-ratio:1}
  .rail-more {flex:none;padding:7px 8px;border-radius:var(--radius-8);text-align:start;text-wrap:balance;font-size:var(--font-size-11);line-height:1.4;color:var(--create-muted);transition:color var(--duration-fast)}
  .rail-more:hover {color:var(--create-paper)}
`;var d=class{writing=!1;repaint;constructor(e){this.repaint=e}wake=()=>{this.writing||(this.writing=!0,this.repaint())};settle(e){let o=e.querySelector(".prompt");o?.blur(),o&&(o.scrollTop=0),this.writing&&(this.writing=!1,this.repaint())}resting(e){return e&&!this.writing}},k=a`
  .prompt {transition:max-height var(--duration-slow) var(--ease-motion)}
  .dock[data-resting] .prompt {max-height:var(--prompt-line,32px);overflow:hidden;cursor:pointer;mask-image:linear-gradient(90deg,var(--create-paper) 88%,transparent)}
  :host-context([data-motion=reduced]) .prompt {transition:none}
`;export{c as a,p as b,b as c,d,k as e};
/*! Bundled license information:

lit-html/directives/if-defined.js:
  (**
   * @license
   * Copyright 2018 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)
*/
