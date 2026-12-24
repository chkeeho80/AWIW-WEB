import{a as y}from"./chunk-6WK3TBDB.js";import{a as v}from"./chunk-7OQ4WVBQ.js";import{a as m,b as c,e as f}from"./chunk-GWIM5YYE.js";var h=2,b=40,g=0,r,u=!1;function L({key:s,words:n,now:e,open:o,turn:$,press:E,label:M,disabled:p}){let l=(t,a)=>{t!==e&&n[t]!==void 0&&!p&&$(t,a)},d=n.length>b?Math.max(0,e-h):0,w=n.length>b?n.slice(d,e+h+1):n;return c`<div class="dial" data-dial=${s} role="group" aria-label=${M||f} ?data-open=${o}
    @wheel=${{passive:!1,handleEvent:t=>{t.preventDefault(),!(t.timeStamp-g<90)&&(g=t.timeStamp,l(e+Math.sign(t.deltaY),t))}}}
    @keydown=${t=>{let a={ArrowUp:-1,ArrowDown:1}[t.key];if(!a)return;t.preventDefault();let i=t.currentTarget;l(e+a,t),requestAnimationFrame(()=>i.querySelector('[data-away="0"]')?.focus())}}
    @pointerdown=${t=>{r=t.clientY,u=!1}}
    @pointermove=${t=>{if(r===void 0||!t.buttons){r=void 0;return}let a=t.clientY-r;Math.abs(a)>t.currentTarget.offsetHeight*.8&&(u=!0,r=t.clientY,l(e-Math.sign(a),t))}}>
    ${y(w,(t,a)=>d+a,(t,a)=>{let i=d+a;return c`<button type="button" data-away=${Math.min(3,Math.abs(i-e))} style=${v({"--away":String(i-e)})}
      tabindex=${i===e?0:-1} aria-expanded=${i===e?String(o):f} ?disabled=${p}
      @click=${x=>{u||(i!==e?l(i,x):E())}}>${t}</button>`})}
  </div>`}function T(s){for(let n of s.querySelectorAll(".dial")){let e=n.querySelector('[data-away="0"]');if(e){for(let o of n.querySelectorAll('[data-away="1"]'))o.toggleAttribute("data-wide",o.offsetWidth*.72>e.offsetWidth+8);n.style.width=e.offsetWidth+"px"}}}var W=m`
  .dial {position:relative;height:1.3em;touch-action:none}
  .dial button {position:absolute;left:var(--dial-from,50%);top:0;translate:calc(-1 * var(--dial-from,50%)) calc(var(--away) * 1.02em);transform-origin:var(--dial-from,50%) 50%;scale:.72;opacity:0;pointer-events:none;white-space:nowrap;line-height:1.3;color:var(--create-paper)}
  .dial [data-away="0"] {scale:1;opacity:1;color:var(--dial-tint);pointer-events:auto}
  .dial:is(:hover,:focus-within) [data-away="1"] {opacity:.6;pointer-events:auto}
  .dial[data-open] [data-away="0"] {text-decoration:underline 2px;text-underline-offset:.24em}
  @container style(--motion:full){
    .dial {transition:width .4s var(--ease-motion)}
    .dial button {transition:translate .45s var(--ease-motion),opacity .35s,color .3s,scale .45s var(--ease-motion)}
  }
`;export{L as a,T as b,W as c};
