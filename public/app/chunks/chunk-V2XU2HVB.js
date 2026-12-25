import{b as $}from"./chunk-UA7ODN6B.js";import{i as z}from"./chunk-RSXQTSUC.js";import{e as k}from"./chunk-UNCPP7YX.js";import{a as b}from"./chunk-PBMMDD2N.js";import{c as f,i as v}from"./chunk-O57KXFUW.js";import{a as c,b as u,e as h}from"./chunk-GWIM5YYE.js";var R=e=>typeof e=="string"&&e.length>0&&e.length<=1024&&!/[\\/\u0000-\u001f]/.test(e),L=e=>R(e?.runId)&&R(e?.candidateId)?{runId:e.runId,candidateId:e.candidateId}:null,M=["subject","composition","style","background","lighting","color","mood"],P={subject:"keep",composition:"keep",style:"keep",background:"change",lighting:"change",color:"change",mood:"keep"};function A(e,t,a){let i=e.models||e.groups?.flatMap(n=>n.models||[])||[],s=i.find(n=>n.id===e[t+"ModelId"]);if(!s||s.available===!1||s[t==="analysis"?"canAnalyze":"canRemix"]===!1||e[t+"Ready"]===!1)throw Object.assign(new Error(a(t==="analysis"?"needReader":"needWriter")),{needsAi:!0});return s.id}var T={composition:"composition",style:"styles",background:"environment",lighting:"lighting",color:"colors",mood:"mood"},x=e=>typeof e=="string"&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$/.test(e),E=(e,t)=>{let a=String(e||"").trim();if(a.length<=t)return a;let i=a.slice(0,t),s=i.lastIndexOf(". ");return(s>t/2?i.slice(0,s+1):i).trim()},U=[["flux3-reference-edit","flux3ReferenceEdit","FLUX.3"],["reference-edit","referenceEdit","Qwen"]],O={subject:"the subject (the same person or thing: face, body, hair and clothing)",composition:"the framing, pose and camera angle",style:"the visual style",background:"the place and background",lighting:"the lighting",color:"the colors",mood:"the mood"},j={subject:"the subject",composition:"the framing",style:"the visual style",background:"the place and background",lighting:"the lighting",color:"the colors",mood:"the mood"};function q({keep:e,change:t,direction:a,idea:i,prompt:s}){let n=[],r=t.filter(o=>a?.[o]);e.length&&n.push(`Keep ${e.map(o=>O[o]).join("; ")} of this picture exactly as they are.`);for(let o of r)n.push(`Change ${j[o]} to: ${String(a[o]).replace(/[.\s]+$/,"")}.`);return(r.length<t.length||i)&&n.push(`Change only ${t.map(o=>j[o]).join(", ")}. The new picture: ${E(s,5200)}`),n.join(" ").slice(0,7900)}var S=e=>E(e?.text||e?.strengths?.blend?.natural?.[0]||e?.natural?.[0]||e?.name,880);function F(e,t=null){let a={};for(let r of M)a[r]=Array.isArray(e?.seen?.[r])?e.seen[r].filter(x).slice(-400):[];let i=Array.isArray(e?.titles)?e.titles.filter(r=>typeof r=="string"&&r.trim()).map(r=>r.slice(0,200)).slice(-60):[],s={};for(let[r,o]of Object.entries(e?.parents||{}).slice(-256))x(r)&&x(o)&&(!t||t.includes(r))&&(s[r]=o);let n=Array.isArray(e?.refs)?e.refs.filter(r=>x(r)&&(!t||t.includes(r))).slice(-256):[];return{seen:a,titles:i,parents:s,refs:n}}var N=(e,t)=>!!e&&(t.includes("subject")||t.includes("composition"));function B(e,t,a){let i=[{},{},{}],s;if(e){for(let n of t){let r=(e[T[n]]||[]).filter(l=>l?.id&&S(l));if(!r.length)continue;let o=new Set(a.seen[n]);for(let l of i){let p=r.filter(g=>!o.has(g.id));p.length||(o.clear(),a.seen[n]=[],p=r);let d=p[Math.floor(Math.random()*p.length)];o.add(d.id),l[n]=d}}i.some(n=>Object.keys(n).length)&&(s=i.map(n=>Object.fromEntries(Object.entries(n).map(([r,o])=>[r,S(o)]))))}return{picks:i,directions:s}}function D(e,t,a,i,s,n){i&&(e.refs=[...e.refs,t].slice(-256));for(let[r,o]of Object.entries(s))e.seen[r].includes(o.id)||e.seen[r].push(o.id);n&&(e.titles=[...e.titles,String(n).slice(0,200)].slice(-60)),a&&(e.parents[t]=a)}function H(e,t){let a=document.createElement("canvas");a.width=e,a.height=t;let i=a.getContext("2d");return i.fillStyle="white",i.fillRect(0,0,e,t),a.toDataURL("image/png")}function Y({label:e,value:t,min:a,max:i,step:s,change:n,from:r=a,to:o=i,field:l,editing:p,note:d,disabled:g}){let m=w=>{let y=w.target;y.validity.valid&&n(y.valueAsNumber,w)},C=Math.min(1,Math.max(0,(t-r)/(o-r)));return u`<div class="slider"><label><span>${e}</span><input type="number" required data-ci-field=${l??h} data-work-editing=${p??h}
      min=${a} max=${i} step=${s} ?disabled=${g} .value=${b(String(t))} @input=${m}></label>
    <input type="range" aria-label=${e} min=${r} max=${o} step=${s} ?disabled=${g} style="--at:${C}" .value=${b(String(t))} @input=${m}>
    ${d?u`<small>${d}</small>`:h}</div>`}var I=c`
  .slider {display:grid;gap:4px;width:150px}
  .slider label {display:flex;align-items:baseline;justify-content:space-between;gap:10px}
  .slider input[type=number] {width:6ch;height:26px;padding:0;border:0;border-radius:var(--radius-6);background:transparent;color:var(--create-paper);font-size:var(--font-size-16);font-weight:700;text-align:right;font-variant-numeric:tabular-nums;appearance:textfield}
  .slider input[type=number]::-webkit-inner-spin-button {appearance:none}
  .slider input[type=range] {appearance:none;width:100%;height:18px;margin:0;padding:0;border:0;border-radius:var(--radius-pill);background:linear-gradient(90deg,var(--color-accent) calc(var(--at) * 100%),var(--create-line) 0) center/100% 3px no-repeat;cursor:pointer}
  .slider input[type=range]::-webkit-slider-thumb {appearance:none;width:14px;height:14px;border-radius:var(--radius-pill);background:var(--create-paper);transition:scale var(--duration-fast)}
  .slider input[type=range]:is(:hover,:active)::-webkit-slider-thumb {scale:1.2}
  .slider small {color:var(--create-muted)}
`;var V=[...z,$,I,c`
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
`];var ae=c`
  ${k}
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
`;function ie(e){let t=e.currentTarget,a=t.getBoundingClientRect();t.style.setProperty("--at-x",e.clientX-a.left+"px"),t.style.setProperty("--at-y",e.clientY-a.top+"px")}var se=c`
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
`;var de=c`
  .result-frame {position:relative;display:grid;place-items:center;min-height:0;grid-template-rows:minmax(0,1fr)}
  .result-actions {position:absolute;left:calc(100% + 12px);top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:6px;max-height:min(65vh,520px);overflow:auto;scrollbar-width:thin}
  .result-actions>:is(button,a) {width:34px;height:34px;flex:none;display:grid;place-items:center;border-radius:var(--radius-pill);color:var(--create-paper);background:var(--create-surface)}
  .result-actions>:is(button,a):hover {color:var(--color-accent);background:var(--create-line)}
  .run-info {background:var(--create-panel);color:var(--create-paper);border:1px solid var(--create-line);padding:18px;border-radius:var(--radius-12);width:min(640px,88vw);max-height:78vh;overflow-wrap:anywhere}
  .run-info::backdrop {background:color-mix(in srgb,var(--color-on-accent) 68%,transparent)}
  .run-info p {white-space:pre-line}
  .run-info button {float:right;margin-left:12px}
`;function fe(e,t,a){let i=(l,p)=>v(l,{body:p,signal:t,fetcher:e,isCurrent:()=>!t.aborted}),s=async l=>{let p="run"in l?l.run:l;for(a(p.id);["running","queued","canceling"].includes(p.status);){await new Promise(m=>setTimeout(m,900)),t.throwIfAborted();let d=await i("/api/image/remix/runs/"+encodeURIComponent(p.id)),g=d.run||d;if(g.id!==p.id)throw Error(f("다른 작업의 응답이에요","Unexpected image analysis"));p=g}if(a(""),p.status!=="complete")throw new Error(p.error||f("리믹스에 실패했어요","Remix failed"));return p},n=l=>i("/api/image/remix/status?environmentId="+encodeURIComponent(l));function r(l){return A(l,"analysis",()=>f("이미지 분석 모델을 확인하세요","Check the image model"))}async function o(l,p,d,g){let m=await s(await i("/api/image/remix/analyze",{environmentId:l,sourceId:p,modelId:g,locale:d}));return t.throwIfAborted(),m}return{request:i,finish:s,status:n,analysisModel:r,analyze:o}}function xe(e,t){t&&v("/api/image/remix/runs/"+encodeURIComponent(t)+"/cancel",{body:{},fetcher:e}).catch(()=>{})}export{L as a,M as b,P as c,A as d,U as e,q as f,F as g,N as h,B as i,D as j,H as k,Y as l,V as m,fe as n,xe as o,ae as p,ie as q,se as r,de as s};
