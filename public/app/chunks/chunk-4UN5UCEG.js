import{a as l}from"./chunk-LECDRGXX.js";import{a as i,b as c,j as p}from"./chunk-WCJ3225F.js";function m(e){return c`<i aria-hidden="true" class="stage-icon" style=${l({maskImage:"url(/public/icons/"+e+".svg)"})}></i>`}function u(e){let t=e.currentTarget;if(e.type==="pointerleave"){t.style.removeProperty("--tilt-x"),t.style.removeProperty("--tilt-y");return}let r=t.getBoundingClientRect();t.style.setProperty("--tilt-x",(.5-(e.clientY-r.top)/r.height)*6+"deg"),t.style.setProperty("--tilt-y",((e.clientX-r.left)/r.width-.5)*6+"deg")}var f=i`
  :host {width:100%;height:100%;min-height:0;flex:1;color:var(--create-paper)}
  @media (min-width:721px) and (min-height:860px){
    :host {--stage-offset:62px}
  }
  main {height:100%;display:grid;grid-template-rows:minmax(0,1fr) auto;position:relative;isolation:isolate;overflow:hidden;background:var(--stage-wash,var(--create-wash)),var(--color-on-accent)}
  /* ComfyUI off (ui/parts/create/comfy-off.ts): one line under the composer, which steps up to make room. */
  main>awiw-comfy-off {position:absolute;left:50%;bottom:20px;translate:-50%}
  main>:is(.dock,.composer,.console) {transition:translate var(--duration-slow) var(--ease-motion)}
  main:has(>awiw-comfy-off[data-on])>:is(.dock,.composer,.console) {translate:0 -42px}
  .ideas {display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
  .ideas button,.ideas a {border-radius:var(--radius-pill);border:1px solid var(--create-line);height:32px;display:flex;align-items:center;gap:7px;padding:0 14px;font-size:var(--font-size-create-compact);color:var(--create-muted);background:color-mix(in srgb,var(--create-paper) 3%,transparent)}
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
`,n={background:"",at:0};function h(e){let t=e?.shadowRoot?.querySelector("main");t&&(n={background:getComputedStyle(t).background,at:performance.now()})}function x(e){let{background:t,at:r}=n;n={background:"",at:0},!(!t||p()||performance.now()-r>1500)&&e.updateComplete.then(()=>{let o=e.shadowRoot?.querySelector("main");if(!o)return;let a=document.createElement("i");a.ariaHidden="true",Object.assign(a.style,{position:"absolute",inset:"0",zIndex:"-1",pointerEvents:"none",background:t}),o.append(a),a.animate({opacity:[1,0]},{duration:900,easing:"cubic-bezier(.2,.8,.2,1)",fill:"forwards"}).finished.finally(()=>a.remove())})}export{m as a,u as b,f as c,h as d,x as e};
