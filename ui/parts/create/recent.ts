// Finished results in the rail at the left of a Create screen: how one stands there, and "Recent", the ones made in the
// person's other works — four at first, the rest on request. A screen only says what a result is called and what opens it.
import {css,html,nothing} from 'lit';
import type {TemplateResult} from 'lit';
import {ifDefined} from 'lit/directives/if-defined.js';
import {stageText} from './settings-deck.ts';

type RailResult={id:string;title:string;open:()=>unknown;
  // Without a name the picture stands alone and the title is only its tooltip.
  name?:string;detail?:string;art?:TemplateResult;pressed?:boolean;disabled?:boolean};
const SHOWN=4;

export function railResult(r:RailResult){
  return html`<button class="rail-result" data-result=${r.id} title=${r.title} aria-label=${ifDefined(r.name?undefined:r.title)}
    aria-pressed=${!!r.pressed} ?disabled=${!!r.disabled} @click=${r.open}>
    ${r.art}${r.name?html`<span><b>${r.name}</b>${r.detail?html`<small>${r.detail}</small>`:nothing}</span>`:nothing}</button>`;
}
export class Recent{
  private all=false;
  private repaint:()=>void;
  constructor(repaint:()=>void){this.repaint=repaint}
  fold(){this.all=false}
  view(rows:RailResult[]){
    return rows.length?html`<p class="rail-title" title=${stageText('otherRecentHelp')}>${stageText('otherRecent')}</p>
      ${(this.all?rows:rows.slice(0,SHOWN)).map(railResult)}
      ${rows.length>SHOWN?html`<button class="rail-more" aria-expanded=${this.all} @click=${()=>{this.all=!this.all;this.repaint()}}>
        ${stageText(this.all?'railLess':'railMore',{count:rows.length})}</button>`:nothing}`:nothing;
  }
}
export const railStyles=css`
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
`;
