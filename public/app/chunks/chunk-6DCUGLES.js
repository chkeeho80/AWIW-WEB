import{a as w,k as y,m as L,n as A,o as T,p as D}from"./chunk-LGDUGIWU.js";import{b as C}from"./chunk-UA7ODN6B.js";import{d as S,f as E}from"./chunk-TD6GKSC2.js";import{a as b}from"./chunk-PBMMDD2N.js";import{a as M}from"./chunk-6WK3TBDB.js";import{a as z}from"./chunk-7OQ4WVBQ.js";import{a as d,b as m,e as f}from"./chunk-GWIM5YYE.js";var H=class{list=null;key="";again=0;refresh;constructor(e){this.refresh=e}read(e){let{kind:t,environmentId:r,fetcher:i,signal:o}=e,n=r;this.key=n,new w(i).list(r,t,!0).then(l=>{!o.aborted&&n===this.key&&(this.list=l,this.refresh())},()=>{this.again=Date.now()+1e4})}title(e){let t=this.list&&e.now(this.list);return t?y(t):e.name}names(e){let t=i=>i.replaceAll("\\","/").toLowerCase(),r=e.map(i=>{let o=this.list?.items.find(n=>t(n.file)===t(i));return{name:o&&y(o).split(" | ")[0].trim()||S(i),version:o?.version}});return r.map(({name:i,version:o})=>o&&r.filter(n=>n.name===i).length>1?i+" "+o:i)}view(e,t=!1){let{environmentId:r,fetcher:i,loras:o}=e;r&&(r!==this.key||!this.list&&this.again&&Date.now()>this.again)&&(this.list=null,this.again=0,this.read(e));let n=this.list&&e.now(this.list),l=this.title(e),c=u=>{D({choices:new w(i),list:this.list,environmentId:r,kind:e.kind,signal:e.signal,create:!0,now:e.now,values:e.values,use:e.use,kept:()=>{this.read(e),e.kept?.()},from:{element:u.currentTarget,title:e.title,ratio:e.ratio},...o?{loras:{source:v=>E(o.source,v),files:async()=>o.files,rows:o.rows}}:{}})};return m`<button type="button" class="model-button" data-model-chooser ?disabled=${t||!r} aria-label=${T(l)} title=${l} @click=${c}>${L(n,l)}</button>`}},j=[A,d`
  button.model-button{display:inline-flex;justify-self:start;align-items:center;gap:9px;width:auto;max-width:min(100%,340px);height:36px;padding:0 15px 0 7px;border:0;border-radius:var(--radius-pill);background:var(--create-line);color:inherit;font-size:var(--font-size-13);font-weight:var(--weight-medium);cursor:pointer}
  button.model-button:hover{background:color-mix(in srgb,var(--color-ink) 16%,transparent)}
  .model-button .cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`];function U({label:h,value:e,min:t,max:r,step:i,change:o,from:n=t,to:l=r,field:c,editing:u,note:v,disabled:a}){let s=x=>{let k=x.target;k.validity.valid&&o(k.valueAsNumber,x)},p=Math.min(1,Math.max(0,(e-n)/(l-n)));return m`<div class="slider"><label><span>${h}</span><input type="number" required data-ci-field=${c??f} data-work-editing=${u??f}
      min=${t} max=${r} step=${i} ?disabled=${a} .value=${b(String(e))} @input=${s}></label>
    <input type="range" aria-label=${h} min=${n} max=${l} step=${i} ?disabled=${a} style="--at:${p}" .value=${b(String(e))} @input=${s}>
    ${v?m`<small>${v}</small>`:f}</div>`}var W=d`
  .slider {display:grid;gap:4px;width:150px}
  .slider label {display:flex;align-items:baseline;justify-content:space-between;gap:10px}
  .slider input[type=number] {width:6ch;height:26px;padding:0;border:0;border-radius:var(--radius-6);background:transparent;color:var(--create-paper);font-size:var(--font-size-16);font-weight:700;text-align:right;font-variant-numeric:tabular-nums;appearance:textfield}
  .slider input[type=number]::-webkit-inner-spin-button {appearance:none}
  .slider input[type=range] {appearance:none;width:100%;height:18px;margin:0;padding:0;border:0;border-radius:var(--radius-pill);background:linear-gradient(90deg,var(--color-accent) calc(var(--at) * 100%),var(--create-line) 0) center/100% 3px no-repeat;cursor:pointer}
  .slider input[type=range]::-webkit-slider-thumb {appearance:none;width:14px;height:14px;border-radius:var(--radius-pill);background:var(--create-paper);transition:scale var(--duration-fast)}
  .slider input[type=range]:is(:hover,:active)::-webkit-slider-thumb {scale:1.2}
  .slider small {color:var(--create-muted)}
`;var Z=[...j,C,W,d`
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
`];var q=2,I=40,Y=0,g,$=!1;function ie({key:h,words:e,now:t,open:r,turn:i,press:o,label:n,disabled:l}){let c=(a,s)=>{a!==t&&e[a]!==void 0&&!l&&i(a,s)},u=e.length>I?Math.max(0,t-q):0,v=e.length>I?e.slice(u,t+q+1):e;return m`<div class="dial" data-dial=${h} role="group" aria-label=${n||f} ?data-open=${r}
    @wheel=${{passive:!1,handleEvent:a=>{a.preventDefault(),!(a.timeStamp-Y<90)&&(Y=a.timeStamp,c(t+Math.sign(a.deltaY),a))}}}
    @keydown=${a=>{let s={ArrowUp:-1,ArrowDown:1}[a.key];if(!s)return;a.preventDefault();let p=a.currentTarget;c(t+s,a),requestAnimationFrame(()=>p.querySelector('[data-away="0"]')?.focus())}}
    @pointerdown=${a=>{g=a.clientY,$=!1}}
    @pointermove=${a=>{if(g===void 0||!a.buttons){g=void 0;return}let s=a.clientY-g;Math.abs(s)>a.currentTarget.offsetHeight*.8&&($=!0,g=a.clientY,c(t-Math.sign(s),a))}}>
    ${M(v,(a,s)=>u+s,(a,s)=>{let p=u+s;return m`<button type="button" data-away=${Math.min(3,Math.abs(p-t))} style=${z({"--away":String(p-t)})}
      tabindex=${p===t?0:-1} aria-expanded=${p===t?String(r):f} ?disabled=${l}
      @click=${x=>{$||(p!==t?c(p,x):o())}}>${a}</button>`})}
  </div>`}function oe(h){for(let e of h.querySelectorAll(".dial")){let t=e.querySelector('[data-away="0"]');if(t){for(let r of e.querySelectorAll('[data-away="1"]'))r.toggleAttribute("data-wide",r.offsetWidth*.72>t.offsetWidth+8);e.style.width=t.offsetWidth+"px"}}}var ne=d`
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
`;var pe=d`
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
`;export{H as a,U as b,Z as c,ie as d,oe as e,ne as f,pe as g};
