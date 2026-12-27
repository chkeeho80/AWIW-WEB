// A result of the open work in the strip at the left of a Create screen (work-menu.ts). A screen only says what it is called
// and what opens it.
import {css,html,nothing} from 'lit';
import type {TemplateResult} from 'lit';
import {ifDefined} from 'lit/directives/if-defined.js';

type RailResult={id:string;title:string;open:()=>unknown;
  // Without a name the picture stands alone and the title is only its tooltip.
  name?:string;detail?:string;art?:TemplateResult;pressed?:boolean;disabled?:boolean};

export function railResult(r:RailResult){
  return html`<button class="rail-result" data-result=${r.id} title=${r.title} aria-label=${ifDefined(r.name?undefined:r.title)}
    aria-pressed=${!!r.pressed} ?disabled=${!!r.disabled} @click=${r.open}>
    ${r.art}${r.name?html`<span><b>${r.name}</b>${r.detail?html`<small>${r.detail}</small>`:nothing}</span>`:nothing}</button>`;
}
export const railStyles=css`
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
`;
