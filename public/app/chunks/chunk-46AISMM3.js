import{a as x,b as M,c as $,d as R,e as E,f as b,g as T,i as C}from"./chunk-PSYKIMMJ.js";import{a as A}from"./chunk-AL7KUEWP.js";import{a as S}from"./chunk-HF2CDFQJ.js";import{a as L,b as p,e as u}from"./chunk-OLNI66LD.js";import{c as f,j as k}from"./chunk-5X7LX6OG.js";var D=class{model;assets=new Map;looking=!1;reset(){this.close(),this.assets=new Map,this.looking=!1}details(t,a){return this.assets.get(b(t,a))}remember(t,a,r){r&&this.assets.set(b(t,a),r)}hydrate(t,a){let r=t.environment();if(!r||this.looking||t.signal.aborted)return;let n=a.find(s=>!this.assets.has(b(r,s.name)));n&&this.lookup(t,n.name)}async lookup(t,a){if(this.looking)return;let r=this.assets,n=t.environment(),s=b(n,a);this.looking=!0;try{r.set(s,await t.resolve(a))}catch{r.set(s,null)}finally{this.assets===r&&(this.looking=!1,t.signal.aborted||this.update())}}dialog;index=0;page;query="";filter="";timer;serial=0;pending;error="";adding=!1;update;constructor(t){this.update=t}close(){this.serial++,clearTimeout(this.timer),this.pending?.abort(),this.dialog?.close(),this.dialog=void 0,this.page=void 0,this.model=void 0,this.adding=!1}async load(t,a=0){let r=++this.serial;this.pending?.abort(),clearTimeout(this.timer);let{signal:n}=this.pending=new AbortController;a||(this.page=void 0,this.index=0),this.error="",this.update();try{let s=await t.loraPage(this.query.trim(),this.filter,a,n);if(r!==this.serial||t.signal.aborted)return;a&&this.page&&s.items.unshift(...this.page.items),this.page=s}catch(s){r===this.serial&&(this.error=String(s),this.page??={items:[],next:0})}finally{r===this.serial&&(this.pending=void 0,this.update())}}async open(t,a){this.close(),this.error="",this.query="",this.filter="",this.dialog=a,a.showModal(),this.update();let r=this.serial,n=await t.baseModel().catch(()=>{});r!==this.serial||t.signal.aborted||(this.model=n,this.filter=n?.base||"",await this.load(t))}async choose(t,a,r){if(this.adding||!this.page?.items.includes(a))return;let n=this.serial;this.adding=!0,this.error="",this.update();try{let{name:s,details:m}=await t.transferLora(a.asset);if(n!==this.serial||t.signal.aborted)return;r(s,m)?this.close():this.error=f("선택한 파일과 현재 작업을 확인하세요","Check the selected file and current work")}catch(s){n===this.serial&&(this.error=String(s))}finally{n===this.serial&&(this.adding=!1),this.update()}}view(t,a,r,n="＋"){let s=f("LoRA 찾기","Find LoRAs"),m=new Set(this.page?.items.map(e=>x(e.asset.file))),l=!this.page||this.filter?[]:a.filter(e=>M(e)&&!m.has(x(e))&&e.toLowerCase().includes(this.query.trim().toLowerCase())),o=[...this.page?.items||[],...l],i=Math.min(this.index,o.length-1),c=e=>{this.adding||!o.length||(this.index=Math.max(0,Math.min(i+e,o.length-1)),this.update())},v=e=>{if(e!==i){c(e-i);return}let d=o[i];typeof d=="string"?r(d,void 0)&&this.close():d&&this.choose(t,d,r)},h=Math.max(0,i-4);return p`<button data-find-lora aria-label=${s} title=${s} @click=${e=>this.open(t,e.currentTarget.nextElementSibling)}>${n}</button>
      <dialog class="lora-picker" aria-label=${s} @close=${()=>{this.dialog?.open||this.close()}}>
        <div class="picker-search">
          ${this.model?.previewUrl?p`<img src=${this.model.previewUrl} width="44" height="44" alt="">`:u}
          <strong>${this.model?.displayName||s}</strong>
          ${this.model?.base?[this.model.base,""].map(e=>p`<button ?disabled=${this.adding} aria-pressed=${this.filter===e}
            @click=${()=>{e!==this.filter&&(this.filter=e,this.load(t))}}>${e||f("전체","All")}</button>`):u}
          <input autofocus type="search" placeholder=${s} aria-label=${s} .value=${this.query} ?disabled=${this.adding}
            @input=${e=>{this.query=e.target.value,this.serial++,this.pending?.abort(),clearTimeout(this.timer),this.page=void 0,this.update(),this.timer=window.setTimeout(()=>this.load(t),220)}}>
          <button aria-label=${f("닫기","Close")} @click=${()=>this.close()}>×</button>
        </div>
        ${this.error?p`<p role="alert">${this.error}</p>`:u}
        ${!this.page&&!this.error?p`<progress></progress>`:u}
        <div class="picker-list" tabindex="0" aria-label=${s}
          @keydown=${e=>{if(e.key==="ArrowLeft")c(-1);else if(e.key==="ArrowRight")c(1);else if(e.key==="Enter"&&!e.repeat)v(i);else return;e.preventDefault()}}
          @wheel=${e=>{e.ctrlKey||(e.preventDefault(),c(Math.sign(e.deltaY||e.deltaX)))}}>
          ${A(o.slice(h,i+5),e=>typeof e=="string"?"file:"+e:e.asset.id,(e,d)=>{let y=h+d-i,w=typeof e=="string"?e:e.asset.file;return p`<button title=${w} aria-current=${y===0} tabindex=${y===0?0:-1} ?disabled=${this.adding}
              style=${S({"--offset":String(y),"--drop":y**2+"%"})} @click=${()=>v(h+d)}>
              ${typeof e=="string"?w:p`
                ${e.previewUrl?p`<img loading="lazy" alt="" src=${e.previewUrl}>`:u}
                <strong>${e.displayName}</strong><small>${[e.base,e.version].filter(Boolean).join(" · ")}</small>`}
            </button>`})}
        </div>
        <div class="picker-actions">
          <button ?disabled=${i<=0} @click=${()=>c(-1)}>‹</button>
          <span aria-live="polite">${i+1} / ${o.length}</span>
          <button ?disabled=${i+1>=o.length} @click=${()=>c(1)}>›</button>
          ${this.page?.next?p`<button ?disabled=${!!this.pending||this.adding} @click=${()=>this.load(t,this.page?.next)}>${f("더 보기","More")}</button>`:u}
        </div>
        ${this.page&&!this.page.items.length&&!l.length?f("조건에 맞는 파일이 없어요","No matching files"):u}
      </dialog>`}},z=L`
  .lora-picker {padding:22px;background:var(--create-panel);border:1px solid var(--create-line);border-radius:var(--radius-create-dock);color:var(--create-paper);width:min(880px,90vw)}
  .lora-picker::backdrop {background:color-mix(in srgb,var(--color-on-accent) 70%,transparent);backdrop-filter:blur(8px)}
  .picker-search {display:flex;align-items:center;flex-wrap:wrap;gap:12px}
  .picker-search strong {max-width:36%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .picker-search input {flex:1;min-width:100px}
  .picker-search button {padding:6px 9px;font-size:var(--font-size-14)}
  .picker-search [aria-pressed=true] {color:var(--color-accent)}
  .picker-list {position:relative;overflow:clip;height:clamp(240px,42vh,390px)}
  .picker-list button {position:absolute;top:12%;left:50%;width:clamp(126px,20%,200px);height:74%;display:flex;flex-direction:column;justify-content:center;gap:6px;overflow-wrap:anywhere;overflow:hidden;text-align:left;background:var(--create-surface);padding:10px;border:1px solid var(--create-line);border-radius:var(--radius-12);transform:translate(calc(-50% + var(--offset)*116%),calc(var(--drop)*5)) rotate(calc(var(--offset)*7deg))}
  .picker-list button[aria-current=true] {scale:1.09;transform-origin:left;border-color:var(--color-accent)}
  .picker-list img {width:100%;min-height:0;object-fit:cover;flex:1;border-radius:var(--radius-8)}
  .picker-actions {display:flex;justify-content:center;align-items:center;gap:14px}
  .picker-actions button {min-width:32px;min-height:32px;border:1px solid var(--create-line);border-radius:var(--radius-pill)}
  @media(prefers-reduced-motion:no-preference){.picker-list button {transition:transform .22s,scale .22s}}
`;function F(g,t,a,r,n,s){function m(l,o){let i=g();return k(l,{body:o,signal:n,fetcher:r,isCurrent:()=>!n.aborted&&i===g()})}return{signal:n,environment:t,async resolve(l){let o=g(),i=t(),c=await R({name:l,environmentId:i,fetcher:r,signal:n});return g()===o&&t()===i&&!n.aborted?c:null},async baseModel(){let l=a(),o=await C(l,i=>m(i));return o?$(o):void 0},async loraPage(l,o,i,c){let v=g(),h=await k(T(l,o,i,36),{signal:c,fetcher:r,isCurrent:()=>v===g()&&!c.aborted});return{items:h.items.filter(d=>d.id&&d.fileRevision).map(d=>({asset:d,...$(d)})),next:i+h.items.length<Number(h.total)&&h.items.length?i+h.items.length:0}},async transferLora(l){let o=t(),i=await m("/api/comfy/environments/"+encodeURIComponent(o)+"/lora-transfer",{modelId:l.id,fileRevision:l.fileRevision});if(t()!==o||!E(i,l,o))throw new Error(s);return{name:String(i.lora.name),details:$(l,{trainedWords:i.lora.trainedWords})}}}}export{F as a,D as b,z as c};
