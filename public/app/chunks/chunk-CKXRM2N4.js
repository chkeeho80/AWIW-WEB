import{a as w,i as $,k as E,l as S,m as M,n as I}from"./chunk-ZIZO4PMM.js";import{d as T}from"./chunk-UVMN4HHQ.js";import{d as z}from"./chunk-QUAU4ZOD.js";import{f as j}from"./chunk-TD6GKSC2.js";import{a as b}from"./chunk-PBMMDD2N.js";import{a as d,b as f,e as v}from"./chunk-GWIM5YYE.js";function D(t,e=[],a=""){let r=t&&typeof t=="object"&&!Array.isArray(t)?t:{};return Object.fromEntries(e.filter(i=>typeof i=="string"&&i.length<=100).map(i=>[i,typeof r[i]=="string"&&r[i].length<=100?r[i]:a]).filter(([,i])=>typeof i=="string"&&i))}function q(t,e,a=t.environmentId){!e||!a||(t.jobEnvironments={...t.jobEnvironments,[e]:a})}function u(t,e){return t.jobEnvironments&&Object.hasOwn(t.jobEnvironments,e)?t.jobEnvironments[e]:t.environmentId}function C(t){return[...new Set([t.environmentId,...t.jobIds.map(e=>u(t,e))].filter(Boolean))]}var y=new WeakMap;function J(t,e){let a=new URLSearchParams;for(let{file:r,finished:i}of e)a.append("f",(r.subfolder?r.subfolder.replace(/\\/g,"/")+"/":"")+r.filename),a.append("t",i?String(i):"");return Promise.resolve().then(()=>t("/api/gallery/results-present?"+a)).then(r=>r?.ok?r.json():null,()=>null).then(r=>{let i=Array.isArray(r?.present)?r.present:[];for(let[n,o]of e.entries())o.resolve(i[n]===!0)})}function B(t,e,a){if(!e?.filename||e.type&&e.type!=="output")return Promise.resolve(!1);let r=typeof a=="number"?a:Date.parse(a||"");return new Promise(i=>{let n=y.get(t);n||(n=[],y.set(t,n),queueMicrotask(()=>{y.delete(t);for(let o=0;o<n.length;o+=48)J(t,n.slice(o,o+48))})),n.push({file:e,finished:Number.isFinite(r)&&r>0?r:0,resolve:i})})}function L(t,e=new Set){let a=[];for(let r of t||[])r?.outputsDeleted?e.add(r.promptId):r&&a.push(r);return a}function U(t){let e=t.statusCode;return!!e&&e>=400&&e<500}function G(t,e,a){return t.find(({snapshot:r})=>r?.jobIds?.includes(e)&&u(r,e)===a)}async function K(t,e,a,r,i){let n=new Map,o=new Set,p=[],h=new Set(t.jobIds);for(let c of C(t)){let m=t.jobIds.filter(s=>u(t,s)===c).slice(-200),l=await e(c,m.length?"?own="+m.map(encodeURIComponent).join(","):"");if(!i())return;let g=l?.items??l?.jobs;if(l?.error||l?.connectionError||!Array.isArray(g))throw Error((typeof l?.error=="string"?l.error:l?.error?.message)||l?.connectionError||r);let x=new Set;for(let s of L(g,x))h.has(s.promptId)?u(t,s.promptId)===c&&n.set(s.promptId,s):c===t.environmentId&&s.status==="complete"&&p.length<24&&a(s)&&p.push(s);for(let s of x)h.has(s)&&u(t,s)===c&&o.add(s)}return{list:n,deleted:o,others:p}}var R=class{list=null;key="";again=0;refresh;constructor(e){this.refresh=e}read(e){let{kind:a,environmentId:r,fetcher:i,signal:n}=e,o=r;this.key=o,new w(i).list(r,a,!0).then(p=>{!n.aborted&&o===this.key&&(this.list=p,this.refresh())},()=>{this.again=Date.now()+1e4})}title(e){let a=this.list&&e.now(this.list);return a?$(a):e.name}view(e,a=!1){let{environmentId:r,fetcher:i,loras:n}=e;r&&(r!==this.key||!this.list&&this.again&&Date.now()>this.again)&&(this.list=null,this.again=0,this.read(e));let o=this.list&&e.now(this.list),p=this.title(e),h=c=>{I({choices:new w(i),list:this.list,environmentId:r,kind:e.kind,signal:e.signal,create:!0,now:e.now,values:e.values,use:e.use,kept:()=>{this.read(e),e.kept?.()},from:{element:c.currentTarget,title:e.title,ratio:e.ratio},...n?{loras:{source:m=>j(n.source,m),files:async()=>n.files,rows:n.rows}}:{}})};return f`<button type="button" class="model-button" data-model-chooser ?disabled=${a||!r} aria-label=${M(p)} title=${p} @click=${h}>${E(o,p)}</button>`}},P=[S,d`
  button.model-button{display:inline-flex;justify-self:start;align-items:center;gap:9px;width:auto;max-width:min(100%,340px);height:36px;padding:0 15px 0 7px;border:0;border-radius:var(--radius-pill);background:var(--create-line);color:inherit;font-size:var(--font-size-13);font-weight:var(--weight-medium);cursor:pointer}
  button.model-button:hover{background:color-mix(in srgb,var(--color-ink) 16%,transparent)}
  .model-button .cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`];function te({label:t,value:e,min:a,max:r,step:i,change:n,from:o=a,to:p=r,field:h,editing:c,note:m,disabled:l}){let g=s=>{let k=s.target;k.validity.valid&&n(k.valueAsNumber,s)},x=Math.min(1,Math.max(0,(e-o)/(p-o)));return f`<div class="slider"><label><span>${t}</span><input type="number" required data-ci-field=${h??v} data-work-editing=${c??v}
      min=${a} max=${r} step=${i} ?disabled=${l} .value=${b(String(e))} @input=${g}></label>
    <input type="range" aria-label=${t} min=${o} max=${p} step=${i} ?disabled=${l} style="--at:${x}" .value=${b(String(e))} @input=${g}>
    ${m?f`<small>${m}</small>`:v}</div>`}var A=d`
  .slider {display:grid;gap:4px;width:150px}
  .slider label {display:flex;align-items:baseline;justify-content:space-between;gap:10px}
  .slider input[type=number] {width:6ch;height:26px;padding:0;border:0;border-radius:var(--radius-6);background:transparent;color:var(--create-paper);font-size:var(--font-size-16);font-weight:700;text-align:right;font-variant-numeric:tabular-nums;appearance:textfield}
  .slider input[type=number]::-webkit-inner-spin-button {appearance:none}
  .slider input[type=range] {appearance:none;width:100%;height:18px;margin:0;padding:0;border:0;border-radius:var(--radius-pill);background:linear-gradient(90deg,var(--color-accent) calc(var(--at) * 100%),var(--create-line) 0) center/100% 3px no-repeat;cursor:pointer}
  .slider input[type=range]::-webkit-slider-thumb {appearance:none;width:14px;height:14px;border-radius:var(--radius-pill);background:var(--create-paper);transition:scale var(--duration-fast)}
  .slider input[type=range]:is(:hover,:active)::-webkit-slider-thumb {scale:1.2}
  .slider small {color:var(--create-muted)}
`;var se=[...P,T,A,d`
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
`];var ce=d`
  ${z}
  .dock {--prompt-line:36px;position:relative;width:min(1060px,100% - 56px);margin:0 auto 50px;container-type:inline-size;border-radius:var(--radius-create-box);background:color-mix(in srgb,var(--create-panel) 88%,transparent);box-shadow:var(--shadow-create-dock);backdrop-filter:blur(24px) saturate(1.2)}
  .dock[data-resting] {width:min(760px,100% - 56px);margin-bottom:22px}
  /* No frame: a line of light along the edge that follows the hand. */
  .dock::before {content:'';position:absolute;inset:0;border-radius:inherit;padding:1px;pointer-events:none;background:radial-gradient(260px 120px at var(--at-x,50%) var(--at-y,0%),color-mix(in srgb,var(--box-light,var(--create-paper)) 62%,transparent),transparent 75%),var(--create-line);mask:linear-gradient(var(--create-paper) 0 0) content-box exclude,linear-gradient(var(--create-paper) 0 0)}
  .ask {display:flex;align-items:center;gap:12px;padding:16px 16px 0 28px}
  .dock[data-resting] .ask {padding-bottom:16px}
  .ask .prompt {flex:1;min-width:0;margin:0;padding:0;min-height:var(--prompt-line);font-size:var(--font-size-create-ask);font-weight:600;letter-spacing:-.02em;transition:max-height var(--duration-slow) var(--ease-motion),opacity var(--duration-base)}
  .ask .run {flex:none;width:auto;min-width:116px;height:48px;padding:0 26px;margin:0;font-size:var(--font-size-create-add);font-weight:700}
  .ask .run:disabled {background:color-mix(in srgb,var(--create-paper) 9%,transparent);color:color-mix(in srgb,var(--create-paper) 38%,transparent);opacity:1}
  .ask .stop {flex:none;padding:0 10px;color:var(--create-muted);font-size:var(--font-size-create-add)}
  .ask .stop:hover:enabled {color:var(--create-paper)}
  .fold {display:grid;grid-template-rows:0fr;visibility:hidden;opacity:0}
  .fold>div {overflow:hidden;min-height:0}
  .fold[data-open] {grid-template-rows:1fr;visibility:visible;opacity:1}
  .settings-pane {margin:1px 1px 0;border-radius:var(--radius-create-box) var(--radius-create-box) 0 0;max-height:calc(100cqh - 330px);overflow:auto;scrollbar-width:none;padding:8px 20px 24px;mask:linear-gradient(var(--create-paper) calc(100% - 32px),transparent)}
  .settings-pane:focus {outline:none}
  .settings-pane>header {position:sticky;top:-8px;z-index:var(--layer-create-settings);display:flex;height:44px;align-items:center;justify-content:space-between;margin:-8px 0 0;padding:0 8px;background:var(--create-panel)}
  .settings-pane>header button {font-size:var(--font-size-20);color:var(--create-muted)}
  .how {position:absolute;top:100%;left:0;right:0;display:flex;justify-content:center;gap:20px;height:44px;font-size:var(--font-size-create-how);color:var(--create-muted)}
  .how .chips {display:flex;align-items:center;gap:inherit;min-width:0;padding-inline:8px;margin-inline:-8px;overflow-x:auto;scrollbar-width:none}
  .how button {display:flex;align-items:center;align-self:center;gap:7px;height:28px;flex:none;white-space:nowrap;transition:color var(--duration-fast)}
  .how strong {font-weight:inherit;max-width:240px;overflow:hidden;text-overflow:ellipsis}
  .how button:is(:hover,[aria-expanded=true]) {color:var(--create-paper)}
  .dock[data-resting] .how {display:none}
  @container style(--motion:full){
    .dock {transition:width .75s var(--ease-motion)}
    .fold {transition:grid-template-rows .55s var(--ease-motion),opacity .35s,visibility .55s}
    .ask .run {transition:scale .35s var(--ease-motion)}
    .ask .run:hover:enabled {scale:1.04}
  }
`;function me(t){let e=t.currentTarget,a=e.getBoundingClientRect();e.style.setProperty("--at-x",t.clientX-a.left+"px"),e.style.setProperty("--at-y",t.clientY-a.top+"px")}var ge=d`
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
`;export{D as a,q as b,u as c,B as d,U as e,G as f,K as g,R as h,te as i,se as j,ce as k,me as l,ge as m};
