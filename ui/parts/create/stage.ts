import {css,html} from 'lit';
import type {LitElement} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {motionReduced} from '../base.ts';

export function stageIcon(name:string){
  return html`<i aria-hidden="true" class="stage-icon" style=${styleMap({maskImage:'url(/public/icons/'+name+'.svg)'})}></i>`;
}
// The object on the stage (the sheet, the viewfinder, the record) leans toward the pointer anywhere on the stage, and the
// light on it follows. Listen on the area; the object in it carries data-lean.
export function tiltStage(e:PointerEvent){
  const area=e.currentTarget as HTMLElement,el=area.matches('[data-lean]')?area:area.querySelector<HTMLElement>('[data-lean]');
  if(!el)return;
  const set=(values:Record<string,string>)=>{for(const name in values)el.style.setProperty(name,values[name])};
  if(e.type==='pointerleave'||motionReduced()){
    set({'--tilt-x':'','--tilt-y':'','--sheen-x':'','--sheen-y':''});delete el.dataset.lit;return;
  }
  const rect=el.getBoundingClientRect(),near=(v:number)=>Math.max(-.6,Math.min(.6,v-.5));
  const x=near((e.clientX-rect.left)/rect.width),y=near((e.clientY-rect.top)/rect.height);
  set({'--tilt-x':-y*7+'deg','--tilt-y':x*9+'deg','--sheen-x':(x+.5)*100+'%','--sheen-y':(y+.5)*100+'%'});
  el.dataset.lit='';
}

export const createStyles=css`
  :host {width:100%;height:100%;min-height:0;flex:1;color:var(--create-paper)}
  @media (min-width:721px) and (min-height:860px){
    :host {--stage-offset:62px}
  }
  main {height:100%;display:grid;grid-template-rows:minmax(0,1fr) auto;position:relative;isolation:isolate;overflow:hidden;background:var(--stage-wash,var(--create-wash)),var(--color-on-accent)}
  /* ComfyUI off (ui/parts/create/comfy-off.ts): one line under the composer, which steps up to make room. */
  main>awiw-comfy-off {position:absolute;left:50%;bottom:20px;translate:-50%}
  main>:is(.dock,.composer,.console) {transition:translate var(--duration-slow) var(--ease-motion)}
  main:has(>awiw-comfy-off[data-on])>:is(.dock,.composer,.console) {translate:0 -42px}
  /* Three lights drifting under the empty object, and the shine that follows the pointer (tiltStage). */
  .lights {position:absolute;inset:-20%;filter:blur(54px);opacity:.5;pointer-events:none;transition:opacity .7s var(--ease-motion),filter .9s}
  .lights i {position:absolute;width:55%;height:55%;border-radius:var(--radius-pill);transition:background-color 1s var(--ease-motion)}
  .lights i:first-child {background-color:var(--light-1);left:8%;top:6%}
  .lights i:nth-child(2) {background-color:var(--light-2);right:4%;top:30%}
  .lights i:last-child {background-color:var(--light-3);left:30%;bottom:0;opacity:.6}
  .sheen {position:absolute;inset:0;pointer-events:none;opacity:.5;transition:opacity .4s;background:radial-gradient(42% 44% at var(--sheen-x,30%) var(--sheen-y,20%),color-mix(in srgb,var(--create-paper) 12%,transparent),transparent 70%)}
  [data-lit] .sheen {opacity:1}
  @keyframes drift {50% {transform:translate(12%,8%) scale(1.15)} to {transform:translate(-8%,14%) scale(.95)}}
  @keyframes glowing {50% {transform:scale(1.5);opacity:.55}}
  @keyframes rise {from {opacity:0;translate:0 14px}}
  @keyframes settle {from {filter:blur(18px) brightness(1.3);opacity:.4;transform:scale(1.015)}}
  @container style(--motion:full) {
    .lights i {animation:drift 16s ease-in-out infinite alternate}
    .lights i:nth-child(2) {animation-duration:19s;animation-delay:-6s}
    .lights i:last-child {animation-duration:23s;animation-delay:-11s}
    /* a finished picture or video comes into focus */
    .result-frame>:is(.result,video) {animation:settle 1s var(--ease-motion)}
  }
  .ideas {display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
  .ideas button,.ideas a {border-radius:var(--radius-pill);border:1px solid var(--create-line);height:32px;display:flex;align-items:center;gap:7px;padding:0 14px;font-size:var(--font-size-create-compact);color:var(--create-muted);background:color-mix(in srgb,var(--create-paper) 3%,transparent);transition:color .2s,border-color .2s,transform var(--duration-base) var(--ease-motion)}
  .ideas button:hover:enabled {transform:translateY(-1px)}
  .prompt {display:block;width:calc(100% - 32px);margin:6px 16px 0;padding:4px 0;min-height:32px;max-height:min(18vh,152px);line-height:1.5;scrollbar-width:thin;field-sizing:content;resize:none;border:none;outline:none;font-size:var(--font-size-create-prompt);background:transparent}
  .prompt::placeholder {color:var(--create-muted)}
  .launcher {height:36px;padding:0 12px;border:1px solid var(--create-line);background:var(--create-surface);border-radius:var(--radius-8);font-size:var(--font-size-13);font-weight:520}
  .save,.run {display:flex;align-items:center;justify-content:center;height:36px}
  .save {width:36px;color:var(--create-muted)}
  .run {gap:7px;width:150px;margin-left:2px;border-radius:var(--radius-pill);background:var(--color-accent);color:var(--color-on-accent);font-size:var(--font-size-create-body);font-weight:600}
  fieldset {margin:0;padding:0;border:none;min-width:0}
  input,select,textarea {max-width:100%;padding:6px 9px;border-radius:var(--radius-8);border:1px solid var(--create-line);color:var(--create-paper);font:inherit;background:var(--create-surface);accent-color:var(--color-accent)}
  .stage-icon {display:inline-block;vertical-align:middle;flex:none;width:1.15em;height:1.15em;mask:center/contain no-repeat;background:currentColor}
  select:not([multiple]) {appearance:none;padding-right:30px;background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);background-position:right 14px center,right 9px center;background-size:5px 5px;background-repeat:no-repeat}
  input:invalid {outline:1px solid var(--color-danger)}
  input[type=number]{width:82px;appearance:textfield;text-align:center}
  input::-webkit-inner-spin-button {appearance:none}
`;

// Moving straight from one Create page to another hands the light over: the new page starts in the colours of the one
// before and fades to its own, while the stage rises in.
let left={background:'',at:0};
export function leaveLight(screen:Element|null){
  const main=screen?.shadowRoot?.querySelector('main');
  if(main)left={background:getComputedStyle(main).background,at:performance.now()};
}
export function carryLight(screen:LitElement){
  const {background,at}=left;
  left={background:'',at:0};
  if(!background||motionReduced()||performance.now()-at>1500)return;
  void screen.updateComplete.then(()=>{
    const main=screen.shadowRoot?.querySelector('main');
    if(!main)return;
    const from=document.createElement('i');
    from.ariaHidden='true';
    Object.assign(from.style,{position:'absolute',inset:'0',zIndex:'-1',pointerEvents:'none',background});
    main.append(from);
    for(const part of main.children)if(!part.matches('i,.dock,.composer,.console,awiw-comfy-off'))
      part.animate([{opacity:0,transform:'translateY(14px)'},{}],{duration:700,easing:'cubic-bezier(.2,.8,.2,1)'});
    from.animate({opacity:[1,0]},{duration:900,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'}).finished.finally(()=>from.remove());
  });
}
