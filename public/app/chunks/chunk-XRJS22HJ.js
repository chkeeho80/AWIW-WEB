import{a as v}from"./chunk-6WK3TBDB.js";import{a as h}from"./chunk-7OQ4WVBQ.js";import{a as d,b as c,e as f}from"./chunk-GWIM5YYE.js";var g=class{writing=!1;repaint;constructor(a){this.repaint=a}wake=()=>{this.writing||(this.writing=!0,this.repaint())};settle(a){let e=a.querySelector(".prompt");e?.blur(),e&&(e.scrollTop=0),this.writing&&(this.writing=!1,this.repaint())}resting(a){return a&&!this.writing}},A=d`
  .prompt {transition:max-height var(--duration-slow) var(--ease-motion)}
  .dock[data-resting] .prompt {max-height:var(--prompt-line,32px);overflow:hidden;cursor:pointer;mask-image:linear-gradient(90deg,var(--create-paper) 88%,transparent)}
  :host-context([data-motion=reduced]) .prompt {transition:none}
`;var y=2,b=40,w=0,o,u=!1;function k({key:l,words:a,now:e,open:n,turn:x,press:E,label:$,disabled:m}){let s=(t,i)=>{t!==e&&a[t]!==void 0&&!m&&x(t,i)},p=a.length>b?Math.max(0,e-y):0,M=a.length>b?a.slice(p,e+y+1):a;return c`<div class="dial" data-dial=${l} role="group" aria-label=${$||f} ?data-open=${n}
    @wheel=${{passive:!1,handleEvent:t=>{t.preventDefault(),!(t.timeStamp-w<90)&&(w=t.timeStamp,s(e+Math.sign(t.deltaY),t))}}}
    @keydown=${t=>{let i={ArrowUp:-1,ArrowDown:1}[t.key];if(!i)return;t.preventDefault();let r=t.currentTarget;s(e+i,t),requestAnimationFrame(()=>r.querySelector('[data-away="0"]')?.focus())}}
    @pointerdown=${t=>{o=t.clientY,u=!1}}
    @pointermove=${t=>{if(o===void 0||!t.buttons){o=void 0;return}let i=t.clientY-o;Math.abs(i)>t.currentTarget.offsetHeight*.8&&(u=!0,o=t.clientY,s(e-Math.sign(i),t))}}>
    ${v(M,(t,i)=>p+i,(t,i)=>{let r=p+i;return c`<button type="button" data-away=${Math.min(3,Math.abs(r-e))} style=${h({"--away":String(r-e)})}
      tabindex=${r===e?0:-1} aria-expanded=${r===e?String(n):f} ?disabled=${m}
      @click=${S=>{u||(r!==e?s(r,S):E())}}>${t}</button>`})}
  </div>`}function q(l){for(let a of l.querySelectorAll(".dial")){let e=a.querySelector('[data-away="0"]');if(e){for(let n of a.querySelectorAll('[data-away="1"]'))n.toggleAttribute("data-wide",n.offsetWidth*.72>e.offsetWidth+8);a.style.width=e.offsetWidth+"px"}}}var Y=d`
  .dial {position:relative;height:1.3em;touch-action:none}
  .dial button {position:absolute;left:var(--dial-from,50%);top:0;translate:calc(-1 * var(--dial-from,50%)) calc(var(--away) * 1.02em);transform-origin:var(--dial-from,50%) 50%;scale:.72;opacity:0;pointer-events:none;white-space:nowrap;line-height:1.3;color:var(--create-paper)}
  .dial [data-away="0"] {scale:1;opacity:1;color:var(--dial-tint);pointer-events:auto}
  .dial:is(:hover,:focus-within) [data-away="1"] {opacity:.6;pointer-events:auto}
  .dial[data-open] [data-away="0"] {text-decoration:underline 2px;text-underline-offset:.24em}
  @container style(--motion:full){
    .dial {transition:width .4s var(--ease-motion)}
    .dial button {transition:translate .45s var(--ease-motion),opacity .35s,color .3s,scale .45s var(--ease-motion)}
  }
`;export{g as a,A as b,k as c,q as d,Y as e};
