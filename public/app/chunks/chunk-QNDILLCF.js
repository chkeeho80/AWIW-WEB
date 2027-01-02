import{b as k}from"./chunk-FEWORUEH.js";import{b as S}from"./chunk-XKHB5RJ4.js";import{a as b}from"./chunk-DPQ4IBEN.js";import{a as z}from"./chunk-QQQ6SQ7K.js";import{a as $}from"./chunk-AMV3P6XP.js";import{b as o,c as d,f as s}from"./chunk-5JIVI2PG.js";function H({label:l,value:r,min:a,max:n,step:f,change:x,from:c=a,to:m=n,field:p,editing:h,note:v,disabled:e}){let t=g=>{let w=g.target;w.validity.valid&&x(w.valueAsNumber,g)},i=Math.min(1,Math.max(0,(r-c)/(m-c)));return d`<div class="slider"><label><span>${l}</span><input type="number" required data-ci-field=${p??s} data-work-editing=${h??s}
      min=${a} max=${n} step=${f} ?disabled=${e} .value=${b(String(r))} @input=${t}></label>
    <input type="range" aria-label=${l} min=${c} max=${m} step=${f} ?disabled=${e} style="--at:${i}" .value=${b(String(r))} @input=${t}>
    ${v?d`<small>${v}</small>`:s}</div>`}var E=o`
  .slider {display:grid;gap:4px;width:150px}
  .slider label {display:flex;align-items:baseline;justify-content:space-between;gap:10px}
  .slider input[type=number] {width:6ch;height:26px;padding:0;border:0;border-radius:var(--radius-6);background:transparent;color:var(--create-paper);font-size:var(--font-size-16);font-weight:700;text-align:right;font-variant-numeric:tabular-nums;appearance:textfield}
  .slider input[type=number]::-webkit-inner-spin-button {appearance:none}
  .slider input[type=range] {appearance:none;width:100%;height:18px;margin:0;padding:0;border:0;border-radius:var(--radius-pill);background:linear-gradient(90deg,var(--color-accent) calc(var(--at) * 100%),var(--create-line) 0) center/100% 3px no-repeat;cursor:pointer}
  .slider input[type=range]::-webkit-slider-thumb {appearance:none;width:14px;height:14px;border-radius:var(--radius-pill);background:var(--create-paper);transition:scale var(--duration-fast)}
  .slider input[type=range]:is(:hover,:active)::-webkit-slider-thumb {scale:1.2}
  .slider small {color:var(--create-muted)}
`;var P=[...k,S,E,o`
  .settings-pane fieldset {--name:84px;padding:0 8px 8px}
  .settings-pane label,.settings-pane small {color:var(--create-muted);font-weight:600;font-size:var(--font-size-12)}
  .settings-pane .word {color:var(--create-paper);font-size:var(--font-size-13)}
  .parameters,.pair,.shapes,.line {display:flex;align-items:center}
  .parameters {justify-content:space-between;align-items:start;flex-wrap:wrap;gap:22px 28px;padding:4px 0 20px}
  .parameters>div {display:grid;justify-items:start;gap:5px;min-width:120px}
  .parameters>div>strong,.parameters label.switch {font-size:var(--font-size-20);font-weight:700;color:var(--create-paper)}
  .parameters .pair {display:flex;align-items:start;gap:26px}
  .settings-pane :is(select,.folder,.seed) {height:36px;padding-block:0;padding-left:12px;border:0;border-radius:var(--radius-8);background-color:var(--create-line);color:var(--create-paper);font-size:var(--font-size-13)}
  .parameters .seed {width:170px;text-align:left}
  .parameters small {display:flex;align-items:center;height:26px}
  .parameters .slider {width:118px}
  .parameters .slider label {align-items:center}
  .shapes {gap:4px;margin-left:-6px}
  .shapes button {width:56px;display:grid;justify-items:center;align-items:center;grid-template-rows:26px 18px;gap:1px;font-size:var(--font-size-11);color:var(--create-muted);padding:6px 0;border-radius:var(--radius-12);border:1px solid transparent}
  .shapes i {display:block;border:1px solid currentColor;border-radius:var(--radius-4);width:20px;height:20px}
  [data-value=portrait] i {width:15px;height:24px}
  [data-value=landscape] i {width:24px;height:15px}
  .shapes [aria-pressed=true] {color:var(--color-accent);background:color-mix(in srgb,var(--color-accent) 10%,transparent);border-color:color-mix(in srgb,var(--color-accent) 52%,transparent)}
  .line {flex-wrap:wrap;gap:12px 22px;padding:13px 0;font-size:var(--font-size-13)}
  .line>small:first-child,summary>small {flex:none;width:var(--name)}
  .line label:not(.switch) {display:flex;align-items:center;gap:10px}
  .line label.switch {font-size:var(--font-size-14);color:var(--create-paper)}
  .line select {max-width:260px}
  option {background:var(--create-panel)}
  .settings-pane fieldset>:is(section,details):not(.parameters) {border-top:1px solid var(--create-line)}
  .models .line {padding-bottom:7px}
  .models .line:last-child {padding-bottom:13px}
  .models p {margin:0 0 10px var(--name);padding-left:22px;font-size:var(--font-size-12);color:var(--create-muted)}
  .pick {display:flex;flex-wrap:wrap;gap:12px 22px;padding:6px 0 12px calc(var(--name) + 22px)}
  .pick label {display:grid;gap:7px;width:min(46%,340px)}
  .pick select {width:100%}
  [data-find-lora] {border-radius:var(--radius-pill);background:var(--create-line);height:32px;width:32px}
  [data-find-lora]:hover {background:color-mix(in srgb,var(--create-paper) 16%,transparent)}
  :is(.lora,.inset) {padding-left:calc(var(--name) + 22px)}
  p.inset {margin:4px 0;color:var(--create-muted);font-size:var(--font-size-13)}
  .line:has(+.inset) {padding-bottom:0}
  .lora>button {max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .lora>button[title] {width:180px;text-align:left}
  .line.lora .slider {width:150px}
  .lora .away {width:28px;height:28px;font-size:var(--font-size-16);color:var(--create-muted)}
  .lora .away:hover {color:var(--create-paper)}
  [data-section] {scroll-margin-top:44px}
  .lora img {border-radius:var(--radius-8);object-fit:cover}
  summary {display:flex;align-items:center;gap:22px;min-height:46px;cursor:pointer;list-style:none;font-size:var(--font-size-13);color:var(--create-paper)}
  .files summary {min-height:34px;color:var(--create-muted)}
  summary span {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  summary:hover {color:var(--create-paper)}
  summary::after {content:'›';color:var(--create-muted);font-size:var(--font-size-16);transition:rotate var(--duration-fast)}
  details[open]>summary::after {rotate:90deg}
  .folder {flex:1;min-width:200px;max-width:420px}
  [data-ci-output-path] {flex-basis:100%;margin:-4px 0 0 calc(var(--name) + 22px);font-size:var(--font-size-12);color:var(--create-muted);overflow-wrap:anywhere}
  details textarea {display:block;width:calc(100% - var(--name) - 22px);min-height:88px;margin:0 0 16px calc(var(--name) + 22px);padding:12px 14px;border:0;background:var(--create-line)}
  .line .slider {width:240px}
`];var M=2,T=40,A=0,u,y=!1;function F({key:l,words:r,now:a,open:n,turn:f,press:x,label:c,disabled:m}){let p=(e,t)=>{e!==a&&r[e]!==void 0&&!m&&f(e,t)},h=r.length>T?Math.max(0,a-M):0,v=r.length>T?r.slice(h,a+M+1):r;return d`<div class="dial" data-dial=${l} role="group" aria-label=${c||s} ?data-open=${n}
    @wheel=${{passive:!1,handleEvent:e=>{e.preventDefault(),!(e.timeStamp-A<90)&&(A=e.timeStamp,p(a+Math.sign(e.deltaY),e))}}}
    @keydown=${e=>{let t={ArrowUp:-1,ArrowDown:1}[e.key];if(!t)return;e.preventDefault();let i=e.currentTarget;p(a+t,e),requestAnimationFrame(()=>i.querySelector('[data-away="0"]')?.focus())}}
    @pointerdown=${e=>{u=e.clientY,y=!1}}
    @pointermove=${e=>{if(u===void 0||!e.buttons){u=void 0;return}let t=e.clientY-u;Math.abs(t)>e.currentTarget.offsetHeight*.8&&(y=!0,u=e.clientY,p(a-Math.sign(t),e))}}>
    ${z(v,(e,t)=>h+t,(e,t)=>{let i=h+t;return d`<button type="button" data-away=${Math.min(3,Math.abs(i-a))} style=${$({"--away":String(i-a)})}
      tabindex=${i===a?0:-1} aria-expanded=${i===a?String(n):s} ?disabled=${m}
      @click=${g=>{y||(i!==a?p(i,g):x())}}>${e}</button>`})}
  </div>`}function K(l){for(let r of l.querySelectorAll(".dial")){let a=r.querySelector('[data-away="0"]');if(a){for(let n of r.querySelectorAll('[data-away="1"]'))n.toggleAttribute("data-wide",n.offsetWidth*.72>a.offsetWidth+8);r.style.width=a.offsetWidth+"px"}}}var R=o`
  /* Only the words that show take the pointer: Chrome gives a press on an unseen word below to its dial, which kept it from what lies there. */
  .dial {position:relative;height:1.3em;touch-action:none;pointer-events:none}
  .dial button {position:absolute;left:var(--dial-from,50%);top:0;translate:calc(-1 * var(--dial-from,50%)) calc(var(--away) * 1.02em);transform-origin:var(--dial-from,50%) 50%;scale:.72;opacity:0;white-space:nowrap;line-height:1.3;color:var(--create-paper)}
  .dial [data-away="0"] {scale:1;opacity:1;color:var(--dial-tint);pointer-events:auto}
  .dial:is(:hover,:focus-within) [data-away="1"] {opacity:.6;pointer-events:auto}
  .dial[data-open] [data-away="0"] {text-decoration:underline 2px;text-underline-offset:.24em}
  @container style(--motion:full){
    .dial {transition:width .4s var(--ease-motion)}
    .dial button {transition:translate .45s var(--ease-motion),opacity .35s,color .3s,scale .45s var(--ease-motion)}
  }
`;var G=o`
  .sentence {--dial-from:0%;--dial-tint:var(--create-word);display:flex;flex-wrap:wrap;align-items:center;gap:0 9px;padding:3px 28px 24px;font-size:var(--font-size-create-phrase);letter-spacing:-.015em;color:var(--create-muted)}
  .phrase {display:flex;align-items:center;height:35px;white-space:pre;transition:opacity var(--duration-base)}
  .phrase .dial button {font-weight:620}
  /* The words above and below lie over the lines around them on a piece of the box, and the rest steps back. */
  .phrase .dial [data-away="1"] {padding-inline:.4em;margin-inline:-.4em;border-radius:var(--radius-8);background:var(--create-panel);color:var(--create-muted)}
  .phrase .dial:not(:hover,:has(:focus-visible)) [data-away="1"] {opacity:0;pointer-events:none}
  .phrase .dial:is(:hover,:has(:focus-visible)) {z-index:var(--layer-create-settings)}
  .phrase .dial:is(:hover,:has(:focus-visible)) [data-away="1"] {opacity:1}
  .phrase .dial [data-away="1"]:hover {color:var(--create-paper)}
  .sentence:has(.dial:is(:hover,:has(:focus-visible))) :is(.phrase:not(:has(.dial:is(:hover,:has(:focus-visible)))),.add,.mix),
  .dock:has(.dial:is(:hover,:has(:focus-visible))) .prompt {opacity:.22}
  .add,.mix {height:35px;font-size:var(--font-size-create-add);color:var(--create-muted);transition:color var(--duration-fast),opacity var(--duration-base)}
  .add::before {content:'+';margin-right:7px}
  :is(.add,.mix):hover:enabled {color:var(--create-paper)}
  .mix {padding-inline:6px}
  .mix svg {display:block;width:18px}
  .dock[data-resting] .sentence {display:none}
  @keyframes join {from {opacity:0;translate:-12px 0}}
  @container style(--motion:full){
    .phrase {animation:join .6s var(--ease-motion)}
  }
`;export{H as a,P as b,F as c,K as d,R as e,G as f};
