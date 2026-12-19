import{a as y,b as c,c as Pe,e as Ie,f as se,g as x,h as k,i as Y,j as C,k as Te,l as $,m as Oe,n as He}from"./chunk-2S4MHXOA.js";import{a as M,b as P,c as j,d as K}from"./chunk-XSY4XXCS.js";import{d as w}from"./chunk-AKVZXU7F.js";import{a as Se,d as Ee,e as Re}from"./chunk-FY77MIBH.js";var L=(o,e)=>`/api/comfy/environments/${encodeURIComponent(o)}/${e}`;function Mt(o){let e=o?.capabilities;return e?.dependencyCheck==="sage-managed-receipt"&&["queued","running","unverified"].includes(e.accelerators?.sage?.status??"")}var F=K(o=>j({initial:{options:null,error:null},async read(e,t){try{return{options:await w(L(o,"launch-options"),{signal:t}),error:null}}catch(n){if(P(n))throw n;return{...e,error:M(n)}}},delay:e=>Mt(e.options)?5e3:null})),Q=(o,e)=>w(L(o,"launch-options/preview"),{body:{config:e}});async function z(o,e){let t=await w(L(o,"launch-options/presets"),{body:e});return F(o).set({options:t,error:null}),t}var De=(o,e)=>w(L(o,"launch-options/model-paths"),{body:{folder:e}}),Ue=(o,e)=>w(L(o,"launch-options/import-script"),{body:{path:e}});var _e=o=>`/api/comfy/environments/${encodeURIComponent(o)}`,J=o=>w(`${_e(o)}/check`,{body:{}}),Ne=o=>w("/api/execution/environments/default",{method:"PUT",body:{adapterId:"comfy",environmentId:o}}),Fe=o=>w(_e(o),{method:"DELETE"}),ze=(o,e)=>w("/api/comfy/migration/review",{body:{sourceEnvironmentId:o,targetEnvironmentId:e}}),Ve=(o,e)=>w("/api/comfy/migration/apply",{body:{reviewId:o,items:e}});var St=1200,le={runId:"",entries:[],cursor:null,complete:!1,truncated:!1},Et=["starting","starting-slow","stopping"];function Rt(o,e){let t=[...o];for(let n of e){let r=t.at(-1);r?.seq===n.seq?t[t.length-1]={...r,text:r.text+n.text}:t.push(n)}return t.slice(-St)}async function Pt(o,e,t,n,r){if(!e)return le;let a=t.runId===e,d=t.entries.at(-1)?.seq??0;if(a&&(t.complete||e===n.id&&d>=(n.logSequence??0)))return t;let s=a?t.entries:[],l=a?t.cursor:null;for(;;){let h=new URLSearchParams({view:"summary",runId:e,limit:"16000",...l?{after:l}:{}}),p;try{p=await w(`${L(o,"runtime/logs")}?${h}`,{signal:r})}catch(u){if(l&&M(u).status===409){s=[],l=null;continue}throw u}if(s=Rt(s,p.entries),l=p.nextCursor,!p.hasMore)return{runId:e,entries:s,cursor:l,complete:p.complete,truncated:p.retainedTruncated}}}async function It(o,e,t){try{let n=new URLSearchParams({view:"summary",detail:"run",...e.viewRunId?{runId:e.viewRunId}:{}}),r=await w(`${L(o,"runtime")}?${n}`,{signal:t}),a=r.detail,d=await Pt(o,e.viewRunId||r.runtime.id||"",e.logs,r.runtime,t);return{...e,loaded:!0,runtime:r.runtime,history:r.history,detail:a,logs:d,error:null}}catch(n){if(P(n))throw n;return{...e,error:M(n)}}}var H=K(o=>j({initial:{loaded:!1,runtime:{state:"stopped",owned:!1,hasError:!1},detail:null,history:[],viewRunId:"",logs:le,error:null},read:(e,t)=>It(o,e,t),delay:e=>Et.includes(e.runtime.state)?500:1200,pauseWhenHidden:!0}));function qe(o,e){let t=H(o);t.set({...t.get(),runtime:{...e.runtime,hasError:!!e.runtime.error},detail:e.runtime,history:e.history,viewRunId:"",error:null})}async function We(o,e,t="start"){let n=await Q(o,e.config);qe(o,await w(L(o,`runtime/${t}`),{body:{config:n.config,presetId:e.presetId}}))}async function Be(o){qe(o,await w(L(o,"runtime/stop"),{body:{}}))}function de(o,e){let t=H(o);t.set({...t.get(),viewRunId:e,logs:le}),t.nudge()}var Ge=(o,e)=>`${L(o,"runtime/log-file")}?runId=${encodeURIComponent(e)}`;async function je(o,e){let t=await J(o);return e||(H(o).nudge(),F(o).nudge()),t}var I=null;function Ke(o){for(let e of o.querySelectorAll("*")){if(e.hasAttribute("autofocus"))return e;let t=e.shadowRoot&&Ke(e.shadowRoot);if(t)return t}return null}var ce=class extends x{static properties={open:{type:Boolean,reflect:!0},heading:{},closeLabel:{attribute:"close-label"},size:{reflect:!0},busy:{type:Boolean},actionLabel:{attribute:"action-label"}};#e=null;constructor(){super(),this.open=!1,this.heading="",this.closeLabel="",this.size="normal",this.busy=!1,this.actionLabel=""}static styles=[k,$,y`
    :host { display: contents; }
    dialog {
      /* The shell keeps --sidebar-width; the window and its dim backdrop start right of the menu. */
      position: fixed; inset: 0 0 0 var(--sidebar-width, 0px); margin: auto; height: fit-content;
      width: min(720px, calc(100vw - var(--sidebar-width, 0px) - 72px)); max-width: none; max-height: min(88dvh, 980px);
      padding: 50px 56px 46px; border: 0; border-radius: var(--radius-24); overflow: auto; scrollbar-width: none;
      background: var(--color-raised-1); color: var(--color-ink); box-shadow: var(--shadow-window);
    }
    :host([size=small]) dialog { width: min(600px, calc(100vw - var(--sidebar-width, 0px) - 72px)); }
    :host([size=large]) dialog { width: min(820px, calc(100vw - var(--sidebar-width, 0px) - 72px)); }
    dialog[open] { animation: arrive var(--duration-slow) var(--ease-out); }
    /* On a large screen the app's windows are a quarter larger again on top of the page zoom (the old windows' rule);
       zoom also scales the left offset, so it is divided back. */
    @media (min-height: 1300px) and (min-width: 2200px) { dialog { zoom: 1.25; inset: 0 0 0 calc(var(--sidebar-width, 0px) / 1.25); } }
    dialog::backdrop { left: var(--sidebar-width, 0px); background: color-mix(in srgb, var(--color-stage) 72%, transparent); backdrop-filter: var(--backdrop-scrim); }
    header { display: flex; align-items: baseline; gap: var(--spacing-24); margin-bottom: var(--spacing-24); }
    h2 {
      flex: 1; min-width: 0; margin: 0; font-size: var(--font-size-36); font-weight: var(--weight-bold);
      line-height: var(--line-height-tight); letter-spacing: var(--tracking-display); overflow-wrap: anywhere; word-break: keep-all;
    }
    /* The close word and the screen's word beside it, in the same faint look. */
    header .quiet { font-size: var(--font-size-14); font-weight: var(--weight-regular); }
    @keyframes arrive { from { opacity: 0; transform: translateY(26px) scale(.965); } }
  `];render(){return c`<dialog aria-labelledby="heading" aria-busy=${this.busy?"true":"false"} @cancel=${this.#t}>
      <header><h2 id="heading">${this.heading}</h2>
        ${this.actionLabel?c`<button type="button" class="quiet" @click=${()=>C(this,"awiw-action",{})}>${this.actionLabel}</button>`:""}
        <button type="button" class="quiet close" @click=${()=>this.close("button")}>${this.closeLabel}</button></header>
      <slot></slot>
      <slot name="notices"></slot>
    </dialog>`}close(e="button"){this.open&&(this.open=!1,C(this,"awiw-close",{reason:e}))}async#o(e){await Promise.all([...this.children].map(t=>t.updateComplete)),e.open&&(Ke(this)??this.renderRoot.querySelector(".close"))?.focus()}#t(e){e.preventDefault(),this.close("escape")}updated(){let e=this.renderRoot.querySelector("dialog");this.open&&!e.open?(I&&I!==this&&I.close("replaced"),I=this,this.#e=Te(),e.showModal(),this.#o(e)):!this.open&&e.open&&(e.close(),I===this&&(I=null),this.#e?.isConnected&&this.#e.focus(),this.#e=null)}disconnectedCallback(){super.disconnectedCallback(),I===this&&(I=null)}};customElements.define("awiw-dialog",ce);var Ye={ATTRIBUTE:1,CHILD:2,PROPERTY:3,BOOLEAN_ATTRIBUTE:4,EVENT:5,ELEMENT:6},Qe=o=>(...e)=>({_$litDirective$:o,values:e}),X=class{constructor(e){}get _$AU(){return this._$AM._$AU}_$AT(e,t,n){this._$Ct=e,this._$AM=t,this._$Ci=n}_$AS(e,t){return this.update(e,t)}update(e,t){return this.render(...t)}};var{I:Tt}=Ie,Je=o=>o;var Xe=()=>document.createComment(""),D=(o,e,t)=>{let n=o._$AA.parentNode,r=e===void 0?o._$AB:e._$AA;if(t===void 0){let a=n.insertBefore(Xe(),r),d=n.insertBefore(Xe(),r);t=new Tt(a,d,o,o.options)}else{let a=t._$AB.nextSibling,d=t._$AM,s=d!==o;if(s){let l;t._$AQ?.(o),t._$AM=o,t._$AP!==void 0&&(l=o._$AU)!==d._$AU&&t._$AP(l)}if(a!==r||s){let l=t._$AA;for(;l!==a;){let h=Je(l).nextSibling;Je(n).insertBefore(l,r),l=h}}}return t},T=(o,e,t=o)=>(o._$AI(e,t),o),Ot={},Ze=(o,e=Ot)=>o._$AH=e,et=o=>o._$AH,Z=o=>{o._$AR(),o._$AA.remove()};var tt=(o,e,t)=>{let n=new Map;for(let r=e;r<=t;r++)n.set(o[r],r);return n},pe=Qe(class extends X{constructor(o){if(super(o),o.type!==Ye.CHILD)throw Error("repeat() can only be used in text expressions")}dt(o,e,t){let n;t===void 0?t=e:e!==void 0&&(n=e);let r=[],a=[],d=0;for(let s of o)r[d]=n?n(s,d):d,a[d]=t(s,d),d++;return{values:a,keys:r}}render(o,e,t){return this.dt(o,e,t).values}update(o,[e,t,n]){let r=et(o),{values:a,keys:d}=this.dt(e,t,n);if(!Array.isArray(r))return this.ut=d,a;let s=this.ut??=[],l=[],h,p,u=0,g=r.length-1,m=0,f=a.length-1;for(;u<=g&&m<=f;)if(r[u]===null)u++;else if(r[g]===null)g--;else if(s[u]===d[m])l[m]=T(r[u],a[m]),u++,m++;else if(s[g]===d[f])l[f]=T(r[g],a[f]),g--,f--;else if(s[u]===d[f])l[f]=T(r[u],a[f]),D(o,l[f+1],r[u]),u++,f--;else if(s[g]===d[m])l[m]=T(r[g],a[m]),D(o,r[u],r[g]),g--,m++;else if(h===void 0&&(h=tt(d,m,f),p=tt(s,u,g)),h.has(s[u]))if(h.has(s[g])){let v=p.get(d[m]),S=v!==void 0?r[v]:null;if(S===null){let E=D(o,r[u]);T(E,a[m]),l[m]=E}else l[m]=T(S,a[m]),D(o,r[u],S),r[v]=null;m++}else Z(r[g]),g--;else Z(r[u]),u++;for(;m<=f;){let v=D(o,l[f+1]);T(v,a[m]),l[m++]=v}for(;u<=g;){let v=r[u++];v!==null&&Z(v)}return this.ut=d,Ze(o,l),Pe}});var ue=class extends x{static properties={value:{},label:{},options:{attribute:!1},changed:{type:Boolean},disabled:{type:Boolean},quiet:{type:Boolean},open:{state:!0}};#e=!1;constructor(){super(),this.value="",this.label="",this.options=[],this.changed=!1,this.disabled=!1,this.quiet=!1,this.open=!1}static styles=[k,$,y`
    /* The word takes the size of the sentence it stands in. */
    :host { display: inline; font-size: inherit; line-height: inherit; }
    .trigger { anchor-name: --word; }
    .trigger.word { color: var(--color-ink); }
    .trigger.quiet { font-weight: var(--weight-regular); }
    .trigger.changed { color: var(--color-accent); }
    .menu {
      position-anchor: --word; position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
      inset: auto; top: anchor(bottom); left: anchor(left); margin: var(--spacing-8) 0 0 calc(-1 * var(--spacing-8));
      min-width: 270px; max-width: 440px; max-height: min(480px, 70vh); overflow: auto; scrollbar-width: none;
      padding: var(--spacing-8); border: 0; border-radius: var(--radius-16); color: var(--color-ink); font-size: var(--font-size-14); font-weight: var(--weight-regular); line-height: 1.45; white-space: normal;
      background: color-mix(in srgb, var(--color-raised-2) 92%, transparent); backdrop-filter: var(--backdrop-scrim); box-shadow: var(--shadow-popover);
    }
    .menu:popover-open { animation: open var(--duration-base) var(--ease-out); }
    [role=listbox] { display: grid; gap: 2px; }
    [role=option] {
      display: flex; align-items: baseline; gap: var(--spacing-12); width: 100%; padding: var(--spacing-8) var(--spacing-12);
      border-radius: var(--radius-8); text-align: start; color: var(--color-ink-muted); transition: background var(--duration-fast), color var(--duration-fast);
    }
    [role=option]::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; transform: translateY(-1px); }
    [role=option]:is(:hover, :focus-visible):not([aria-disabled=true]) { background: var(--color-line); color: var(--color-ink); }
    [role=option][aria-selected=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
    [role=option][aria-selected=true]::before { background: var(--color-accent); }
    [role=option][aria-disabled=true] { color: var(--color-ink-faint); cursor: default; }
    .text { display: grid; gap: 2px; min-width: 0; }
    .detail { font-size: var(--font-size-12); color: var(--color-ink-subtle); overflow-wrap: anywhere; }
    .note { margin-left: auto; font-size: var(--font-size-12); color: var(--color-ink-subtle); white-space: nowrap; }
    ::slotted(*) { display: block; margin: var(--spacing-8) var(--spacing-12) 6px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-ink-muted); }
    ::slotted(hr) { margin: var(--spacing-8) 4px; border: 0; border-top: 1px solid var(--color-line); }
    @keyframes open { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
  `];render(){return c`<button type="button" class=${`${this.quiet?"quiet":"word"} trigger${this.changed?" changed":""}`} popovertarget="menu"
        aria-haspopup="listbox" aria-expanded=${this.open?"true":"false"} ?disabled=${this.disabled}>${this.label}</button><div id="menu" class="menu" popover="auto" @beforetoggle=${this.#r} @toggle=${this.#i} @keydown=${this.#s}>
        <div role="listbox" aria-label=${this.label}>${this.options.map(e=>c`
          <button type="button" role="option" tabindex="-1" aria-selected=${e.id===this.value?"true":"false"}
            aria-disabled=${e.disabled?"true":"false"} @click=${()=>this.#n(e)}>
            <span class="text"><span>${e.label}</span>${e.detail?c`<span class="detail">${e.detail}</span>`:""}</span>
            ${e.note?c`<span class="note">${e.note}</span>`:""}</button>`)}</div>
        <slot name="help"></slot><slot name="footer"></slot>
      </div>`}get#o(){return this.renderRoot.querySelector(".menu")}get#t(){return[...this.renderRoot.querySelectorAll("[role=option]")]}close(){this.open&&this.#o.hidePopover()}#n(e){e.disabled||(this.close(),e.id!==this.value&&C(this,"awiw-pick",{value:e.id}))}#r(e){e.newState==="closed"&&(this.#e=this.#o.matches(":focus-within"))}async#i(e){this.open=e.newState==="open",C(this,"awiw-toggle",{open:this.open}),await this.updateComplete,this.open?(this.#t.find(t=>t.getAttribute("aria-selected")==="true")??this.#t[0])?.focus():this.#e&&this.renderRoot.querySelector(".trigger")?.focus()}#s(e){let t=this.#t,n=t.indexOf(this.renderRoot.querySelector("[role=option]:focus")),r=e.key==="ArrowDown"?n+1:e.key==="ArrowUp"?n-1:e.key==="Home"?0:e.key==="End"?t.length-1:null;r===null||!t.length||(e.preventDefault(),t[(r+t.length)%t.length].focus())}};customElements.define("awiw-word-menu",ue);var ot=2400,Ht=6,Dt=300,Ut=9,_t={error:"error",warning:"warning",success:"success"},nt=o=>_t[o.level]??(o.stream==="system"?"system":""),Nt=o=>(o.color?`c-${o.color}`:"")+(o.bold?" bold":""),he=class extends x{static properties={log:{attribute:!1},filter:{attribute:!1},streams:{attribute:!1},labels:{attribute:!1},say:{attribute:!1},nodeHref:{attribute:"node-href"},dim:{type:Boolean,reflect:!0},running:{type:Boolean,reflect:!0},revealed:{state:!0}};#e=new Set;#o=new Set;#t=new Map;#n=[];#r;#i;#s=!0;#l=void 0;constructor(){super(),this.log={groups:[],follow:!1,showExpandAll:!1,allOpen:!1,empty:null,counts:{warning:0,error:0},copy:"",canCopy:!1,download:null},this.filter={level:"all",stream:"all",query:""},this.streams=[],this.nodeHref="",this.dim=!1,this.running=!1,this.revealed=0,this.labels={all:"",warnings:"",errors:"",find:"",copy:"",download:"",expandAll:"",collapseAll:"",nodeLink:"",output:"",seconds:String,lines:String,older:String},this.say=e=>e.key}static styles=[k,$,y`
    :host { display: flex; flex-direction: column; min-height: 0; --row: var(--log-row, 40px); }
    .scroll {
      flex: 0 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: none;
      mask-image: linear-gradient(var(--color-ink) 0, var(--color-ink) calc(100% - 36px), transparent);
      transition: opacity var(--duration-slow);
    }
    .scroll:focus-visible { outline: 0; }
    :host([dim]) .scroll { opacity: .4; }
    .inner { position: relative; display: grid; grid-template-columns: 56px 40px max-content minmax(0, 1fr) auto; align-content: start; padding: 6px 0 56px; }
    .thread { position: absolute; left: 75px; top: calc(6px + var(--row) / 2); width: 1px; height: var(--thread, 0px); background: linear-gradient(var(--color-line-strong), var(--color-line)); }
    .thread::after { content: ''; position: absolute; left: -2px; top: 0; width: 5px; height: 38px; border-radius: var(--radius-4); opacity: 0; background: linear-gradient(transparent, var(--color-accent)); }
    :host([running]) .thread::after { animation: run 7s linear infinite; }
    section, .row { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; }
    .row { align-items: center; height: var(--row); width: 100%; text-align: start; white-space: nowrap; }
    .offset { font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-faint); text-align: right; }
    .dot { position: relative; justify-self: start; margin-left: 15px; width: 9px; height: 9px; border-radius: 50%; background: var(--color-accent); transition: background var(--duration-slow), outline-color var(--duration-slow); }
    section[data-state=live] .dot { outline: 5px solid color-mix(in srgb, var(--color-accent) 18%, transparent); animation: beat 1s ease-in-out infinite; }
    section[data-state=bad] .dot { background: var(--color-danger); }
    :host([dim]) .dot { background: var(--color-raised-3); outline: 0; animation: none; }
    .title { padding-right: 28px; font-size: var(--font-size-16); font-weight: var(--weight-medium); color: var(--color-ink); transition: color var(--duration-fast); }
    section[data-state=bad] .title { color: var(--color-danger); }
    .row:hover .title { color: var(--color-accent); }
    .count { padding: 0 8px 0 16px; font-size: var(--font-size-12); color: var(--color-ink-faint); opacity: 0; transition: opacity var(--duration-fast); }
    .row:is(:hover, [aria-expanded=true]) .count { opacity: 1; }
    /* Newest marks at the right; when they do not fit, the oldest go off the left edge. Marks stand on 74% of the row. */
    .marks { display: flex; flex-direction: row-reverse; justify-content: safe flex-end; align-items: flex-end; gap: 2px; align-self: start;
      height: calc(var(--row) * .74); overflow: hidden; min-width: 0; }
    .marks i { flex: none; width: 4px; height: calc(5px + var(--long) * (var(--row) * .5 - 5px)); background: var(--color-ink-subtle); }
    .marks i.warning { background: var(--color-progress); }
    .marks i.error { background: var(--color-danger); }
    .marks i.success { background: var(--color-accent); }
    .marks i.system { background: var(--color-ink-muted); }
    .lines { grid-column: 3 / -1; min-width: 0; padding: 0 12px 8px 0; }
    .line { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font: var(--font-size-12) var(--font-family-mono); line-height: 21px; color: var(--color-ink-muted); user-select: text; }
    .line.pinned { margin-bottom: 3px; }
    .line.in { animation: arrive .35s ease-out; }
    .line.warning { color: var(--color-progress); }
    .line.error { color: var(--color-danger); }
    .line.success { color: var(--color-accent); }
    .line.system { color: var(--color-ink); }
    .line a { color: var(--color-ink); text-decoration: underline; text-underline-offset: 3px; margin-left: var(--spacing-8); }
    .c-red { color: var(--color-danger); } .c-green { color: var(--color-accent); } .c-yellow { color: var(--color-progress); }
    .c-blue, .c-magenta, .c-cyan { color: var(--color-info); } .c-muted { color: var(--color-ink-faint); } .bold { font-weight: var(--weight-bold); }
    .all { position: absolute; left: 96px; bottom: 24px; font-size: var(--font-size-13); }
    .empty { grid-column: 3 / -1; margin: 8px 0 0; font-size: var(--font-size-14); color: var(--color-ink-muted); }

    .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 26px; min-height: 40px; padding: 4px 0 0 96px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    .tools > span { display: flex; align-items: center; gap: 22px; }
    .tools .word { font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    .tools .word[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
    .find {
      width: 170px; height: 32px; padding: 0 var(--spacing-12); border: 0; border-radius: var(--radius-8); outline: 0;
      background: var(--color-line); color: var(--color-ink); font: var(--font-size-13) var(--font-family-mono);
      transition: width var(--duration-base) var(--ease-out), background var(--duration-fast);
    }
    .find:is(:focus, :not(:placeholder-shown)) { width: 240px; background: var(--color-line-strong); box-shadow: var(--shadow-ring-accent); }
    .find::placeholder { color: var(--color-ink-faint); font-family: var(--font-family-ui); }
    a.word { text-decoration: none; }
    a.word[aria-disabled=true] { opacity: .45; pointer-events: none; }
    @media (max-width: 1400px) {
      .tools { gap: 4px 16px; padding-left: 0; }
      .tools > span { gap: 14px; }
      .find { width: 112px; }
      .find:is(:focus, :not(:placeholder-shown)) { width: 150px; }
    }
    @keyframes beat { 50% { outline-width: 9px; outline-color: transparent; } }
    @keyframes run { 0% { top: 0; opacity: 0; } 6% { opacity: .9; } 38% { opacity: .9; } 46%, 100% { top: calc(100% - 38px); opacity: 0; } }
    @keyframes arrive { from { opacity: 0; filter: blur(3px); } }
  `];render(){let{log:e,filter:t,labels:n}=this,r=(a,d)=>c`<button type="button" class="word" aria-pressed=${t.level===a?"true":"false"}
      @click=${()=>this.#c({level:a})}>${d}</button>`;return c`<div class="scroll" tabindex="0" role="log" aria-live="off" aria-label=${n.output} @scroll=${this.#p}>
        <div class="inner">
          ${e.groups.length>1?c`<i class="thread" aria-hidden="true"></i>`:""}
          ${pe(e.groups,a=>a.kind,a=>this.#d(a))}
          ${e.empty?c`<p class="empty">${this.say(e.empty)}</p>`:""}
          ${e.showExpandAll?c`<button type="button" class="quiet all" @click=${()=>C(this,"awiw-toggle-all",{})}>${e.allOpen?n.collapseAll:n.expandAll}</button>`:""}
        </div>
      </div>
      <div class="tools">
        <span>${r("all",n.all)}${r("warning",`${n.warnings} ${e.counts.warning}`)}${r("error",`${n.errors} ${e.counts.error}`)}</span>
        <span><input class="find" .value=${t.query} placeholder=${n.find} aria-label=${n.find} spellcheck="false"
            @input=${a=>this.#c({query:a.target.value})}>
          <awiw-word-menu quiet .value=${t.stream} .label=${this.streams.find(a=>a.id===t.stream)?.label??""} .options=${this.streams}
            @awiw-pick=${a=>{a.stopPropagation(),this.#c({stream:a.detail.value})}}></awiw-word-menu></span>
        <span><button type="button" class="word" ?disabled=${!e.canCopy} @click=${()=>C(this,"awiw-copy",{text:e.copy})}>${n.copy}</button>
          <a class="word" href=${e.download?.href??""} download=${e.download?.name??""} title=${e.download?.path||n.download}
            aria-disabled=${e.download?"false":"true"}>${n.download}</a></span>
      </div>`}#d(e){let t=e.lines.filter(l=>this.#e.has(l.line.key)),n=e.state==="live"?new Set(t.slice(-Ut).map(l=>l.line.key)):null,r=new Set(e.pinned),a=l=>e.open||r.has(l)||this.#t.has(l)||!!n?.has(l),d=t.filter(l=>a(l.line.key)),s=e.open?[]:t.filter(l=>!a(l.line.key)).slice(-Dt).reverse();return c`<section data-state=${e.state}>
      <button type="button" class="row" aria-expanded=${e.open?"true":"false"} @click=${()=>C(this,"awiw-toggle-group",{id:e.kind})}>
        <span class="offset">${e.kind==="after"?"":this.labels.seconds(e.offset)}</span><i class="dot" aria-hidden="true"></i>
        <span class="title">${this.say(e.title)}</span>
        <span class="marks" aria-hidden="true">${s.map(({line:l})=>c`<i class=${nt(l)} style="--long:${Math.min(1,l.text.length/110).toFixed(3)}"></i>`)}</span>
        <span class="count">${e.hidden?this.labels.older(e.hidden):this.labels.lines(e.count)}</span>
      </button>
      ${d.length?c`<div class="lines">${pe(d,l=>l.line.key,l=>this.#a(l,r.has(l.line.key)))}</div>`:""}
    </section>`}#a({line:e,nodeLink:t},n){return c`<div class="line ${nt(e)}${n?" pinned":""}${this.#o.has(e.key)?" in":""}" title=${e.text}>${e.segments.map(r=>c`<span class=${Nt(r)}>${r.text}</span>`)}${t&&this.nodeHref?c`<a href=${this.nodeHref}>${this.labels.nodeLink}</a>`:""}</div>`}#c(e){C(this,"awiw-filter",{...this.filter,...e})}#p(e){let t=e.target;this.#s=t.scrollHeight-t.scrollTop-t.clientHeight<24}willUpdate(e){if(!e.has("log"))return;let t=this.log.download?.href??"";t!==this.#l&&(this.#l=t,this.#e.clear(),this.#t.clear(),this.#o.clear(),this.#n=[]);let n=this.#e.size===0,r=Date.now(),a=this.log.follow&&!Y();this.#o.clear();for(let d of this.log.groups)for(let{line:s}of d.lines)this.#e.has(s.key)||this.#n.includes(s.key)||(a?this.#n.push(s.key):(this.#e.add(s.key),n||(this.#o.add(s.key),this.log.follow||this.#t.set(s.key,r+ot))));if(!a&&this.#n.length){for(let d of this.#n)this.#e.add(d);this.#n=[]}for(let[d,s]of this.#t)s<=r&&this.#t.delete(d);for(;this.#t.size>Ht;)this.#t.delete(this.#t.keys().next().value);this.#t.size&&!this.#i&&(this.#i=setTimeout(()=>{this.#i=void 0,this.requestUpdate("log")},ot+50)),this.#n.length&&!this.#r&&(this.#r=setInterval(()=>this.#h(),100))}#h(){for(let e of this.#n.splice(0,Math.ceil(this.#n.length/6)))this.#e.add(e),this.#o.add(e);this.#n.length||(clearInterval(this.#r),this.#r=void 0),this.revealed++}updated(){let e=this.renderRoot.querySelector(".scroll"),t=e?.firstElementChild,n=t?.querySelectorAll("section");n?.length&&t.style.setProperty("--thread",`${n[n.length-1].offsetTop-n[0].offsetTop}px`),e&&this.log.follow&&this.#s&&(e.scrollTop=e.scrollHeight)}disconnectedCallback(){super.disconnectedCallback(),clearInterval(this.#r),this.#r=void 0,clearTimeout(this.#i),this.#i=void 0}};customElements.define("awiw-log-view",he);var me=class extends x{static properties={text:{},yesLabel:{attribute:"yes-label"},noLabel:{attribute:"no-label"},danger:{type:Boolean},asking:{type:Boolean,reflect:!0}};#e=null;constructor(){super(),this.text="",this.yesLabel="",this.noLabel="",this.danger=!1,this.asking=!1}static styles=[k,$,y`
    :host(:not([asking])) { display: none; }
    div {
      display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-12) var(--spacing-24); padding: var(--spacing-12) var(--spacing-24);
      border-radius: var(--radius-16); background: color-mix(in srgb, var(--color-progress) 8%, var(--color-raised-2));
      font-size: var(--font-size-14); animation: arrive var(--duration-base) var(--ease-out);
    }
    p { flex: 1 1 240px; margin: 0; }
    span { display: flex; align-items: center; gap: var(--spacing-24); }
    .primary { height: 40px; }
    @keyframes arrive { from { opacity: 0; transform: translateY(-4px); } }
  `];render(){return c`<div role="group" aria-live="polite"><p>${this.text}</p><span>
      <button type="button" class=${this.danger?"primary danger":"primary"} @click=${()=>this.#o(!0)}>${this.yesLabel}</button>
      <button type="button" class="quiet" @click=${()=>this.#o(!1)}>${this.noLabel}</button></span></div>`}ask(){this.#e?.(!1),this.asking=!0;let e=new Promise(t=>{this.#e=t});return this.updateComplete.then(()=>this.renderRoot.querySelector(".primary")?.focus()),e}#o(e){let t=this.#e;this.#e=null,this.asking=!1,t?.(e),C(this,"awiw-answer",{yes:e})}#t=e=>{this.#e&&e.composedPath()[0].contains(this)&&this.#o(!1)};connectedCallback(){super.connectedCallback(),window.addEventListener("awiw-close",this.#t)}disconnectedCallback(){super.disconnectedCallback(),window.removeEventListener("awiw-close",this.#t),this.#e&&this.#o(!1)}};customElements.define("awiw-question",me);var rt=Object.freeze({memory:Object.freeze(["automatic","normal_vram","high_vram","conserve_vram","no_vram","cpu","gpu_only","dynamic_off"]),manager:Object.freeze(["disabled","enabled","background","legacy"]),attention:Object.freeze(["automatic","sage","flash","pytorch","split","quad","ck"]),previewMethod:Object.freeze(["default","auto","taesd","latent2rgb","none"])});var at=["memory","attention","previewMethod","manager"],st=()=>({memory:"automatic",manager:"disabled",attention:"automatic",previewMethod:"default",disableSmartMemory:!1,outputDirectory:"",modelsDirectory:"",extraModelPathsConfigs:[],advancedArguments:""}),Ft=Object.keys(st()),zt=(o,e)=>JSON.stringify(o)===JSON.stringify(e),U=o=>({...st(),...structuredClone(o)}),R=o=>o?.presets.find(e=>e.id===o.selectedPresetId);function ge(o,e,t){if(!e)return[];let n=U(t??R(e)?.config);return Ft.filter(r=>!(t&&r==="outputDirectory"&&!o.outputDirectory)&&!zt(o[r],n[r]))}var te=(o,e)=>ge(o,e).length>0,lt=(o,e)=>U(e??R(o)?.config),dt=(o,e)=>e?.capabilities?.[o]??rt[o].map((t,n)=>({id:t,available:n===0})),oe=o=>o?.capabilities?.dependencyCheck==="sage-managed-receipt",it=o=>{let e=String(o||"").trim().replaceAll("\\","/").replace(/\/+$/,"");return/^(?:[a-z]:|\/\/)/i.test(e)?e.toLowerCase():e},V=(o,e)=>it(o)===it(e),ee=o=>o.folders?.length?o.folders:o.folder?[o.folder]:[],ne=(o,e)=>o.extraModelPathsConfigs.map(t=>e?.modelPaths.configs?.find(n=>V(n.path,t))??{path:t,folders:[],categories:[]}),fe=(o,e="")=>o?.modelPaths.defaultModelsDirectory||(e?`${e.replace(/[\\/]+$/,"")}/models`:"");function ct(o,e,t=""){let n=e?.modelPaths.automaticConfigs??[];return[{path:fe(e,t),automatic:!0},...n.flatMap(r=>ee(r).map(a=>({path:a,automatic:!0}))),...ne(o,e).flatMap(r=>(ee(r).length?ee(r):[r.path]).map(a=>({path:a,automatic:!1})))].filter(r=>r.path)}var pt=(o,e,t)=>[...t?.modelPaths.automaticConfigs??[],...ne(e,t)].find(n=>n.exists!==!1&&n.completeRootMapping===!0&&ee(n).some(r=>V(r,o)));Ee("comfyLauncher",{en:{recheck:"Check again",workspace:"Open workspace",title:"ComfyUI runtime",status_loading:"Loading…",loading:"Reading launch settings…",headOn:"ComfyUI is on",headJustOn:"It’s on",headStarting:"Starting",headOff:"ComfyUI is off",headStopping:"Stopping",headFailed:"Stopped with an error",headInterrupted:"The last run was cut short",headElsewhere:"On, but not started here",seconds:"{seconds} s",sinceOn:"Since {clock} · up {duration}",tookReady:"ready in {seconds} s",sinceOff:"Last started {at}",neverStarted:"Not started here yet",exitLine:"exit code {code}",unowned:"AWIW can stop or restart only sessions it starts.",slowHelp:"The process is alive, but ComfyUI is not ready yet. Check the live output below.",logError:"Could not save part of the output: {message}",durH:"{h} h {m} min",durM:"{m} min",durS:"{s} s",today:"Today",remoteLine:"{state} · {url}",engine_ready:"Ready",engine_starting:"Starting",engine_offline:"Not reachable",engine_failed:"Stopped with an error",remoteTitle:"Remote connection",remoteHelp:"This environment has no local installation folder. Connect and edit its address or access token here; process settings are managed on the remote host.",remoteTokenSaved:"Access token saved",remoteNoToken:"No access token saved",remoteEdit:"Edit connection",say:"Starts with the {preset} preset. Memory: {memory}, attention: {attention}, preview while generating: {previewMethod}, Manager: {manager}. {folders}, extra arguments {advanced}. {auto}.",defaults:"ComfyUI defaults",foldersWord:"{count} model folders",noArgs:"none",autoOn:"Starts together with AWIW",autoOff:"Does not start with AWIW",automatic:"Automatic",normal_vram:"Normal VRAM",high_vram:"High VRAM",conserve_vram:"Conserve VRAM",no_vram:"No VRAM",cpu:"CPU",gpu_only:"GPU only",dynamic_off:"Classic loading (dynamic VRAM off)",disabled:"Disabled",enabled:"Enabled",background:"Background only",legacy:"Legacy UI",sage:"Sage Attention",flash:"Flash Attention",pytorch:"PyTorch",split:"Split cross attention",quad:"Sub-quadratic attention",ck:"Comfy Kitchen",sage2:"SageAttention 2",preview_default:"ComfyUI default",preview_none:"Off",preview_auto:"Automatic · fast preview",preview_latent2rgb:"Latent RGB · fast preview",preview_taesd:"Tiny VAE · detailed preview",unsupported:"Not declared by this installation",sageSetupRequired:"Installation / GPU check required",memoryCpuHelp:"CPU mode runs without GPU acceleration. It is considerably slower for image and video generation.",memoryConserveHelp:"Dynamic VRAM is disabled in this configuration. ComfyUI uses its older memory-estimation loader; VRAM-saving mode also moves text encoders to CPU.",memoryVideoHelp:'In this mode ComfyUI may manage VRAM dynamically (dynamic VRAM). A large video model (FastH3 and others) that does not fit with its text encoder can then be paged in and out at every step and run several times slower. For videos, choose "Classic loading (dynamic VRAM off)" or "Conserve VRAM".',memoryResidentHelp:"This mode keeps more model data in VRAM. It can avoid reloading between generations while leaving less memory for other applications.",previewAdvancedHelp:"A preview method is already set in Additional arguments. Keep ComfyUI default here to preserve it, or remove --preview-method there before choosing another method.",previewTinyHelp:"Tiny VAE uses an installed preview decoder matching the model. ComfyUI falls back to a fast RGB preview when that decoder is missing. The final image VAE is unchanged.",previewDefaultHelp:"The installation’s preview default applies. Choose Automatic to enable lightweight generation previews. This setting does not change the final image VAE.",previewHelp:"Generation previews are approximate. They do not change the final image VAE and apply after the next start or restart.",sageReadyHelp:"SageAttention {version} · GPU kernel check passed.",sagePreparingHelp:"SageAttention 2 is being installed and checked on your GPU. Standard attention will be available when setup finishes.",sageFailedHelp:"SageAttention 2 installation or GPU verification did not pass. Check the setup output; standard attention remains available.",sageUnsupportedHelp:"SageAttention 2 is unavailable for this runtime or GPU. Standard attention remains available.",sageSetupHelp:"SageAttention 2 needs installation and GPU verification for this built-in environment. Standard attention remains available.",unknownCatalog:"The option catalog is unavailable. Default startup remains available; extra options cannot be verified.",managedCapabilityHelp:"SageAttention is checked against its installed packages and GPU verification. ComfyUI checks other optional Python packages when it starts.",capabilityHelp:"Options are checked against this installation. Optional Python packages are verified by ComfyUI when it starts.",presetActions:"Preset actions",presetSheetHelp:"Choosing a preset loads its settings here. Nothing restarts until you say so.",default:"Default",discardQuestion:"Discard unsaved launch options and switch presets?",discardYes:"Discard and switch",keep:"Keep",startWithAppOn:"ComfyUI will start with AWIW.",startWithAppOff:"ComfyUI will no longer start with AWIW.",start:"Start",startOnce:"Start with these settings",restart:"Restart",applyRestart:"Apply & restart",stop:"Stop",resetDraft:"Revert changes",saveAs:"Save as new",changeNote:"{count} changed · applies from the next start",unsaved:"Unsaved changes · used for this launch only",levelAll:"All",warnings:"Warnings",errors:"Errors",findOutput:"Find in output",allStreams:"All streams",stdout:"Standard output",stderr:"Error stream",system:"AWIW events",stream:"Stream",copyShort:"Copy",copy:"Copy visible output",downloadShort:"Download",download:"Download full log",unfoldAll:"Unfold all output",foldAll:"Fold again",viewNodeWarnings:"View custom nodes",lineCount:"{count} lines",olderHidden:"{count} earlier lines are in the full log",noLogs:"Start ComfyUI to see its live output here.",noMatches:"No lines match this filter.",starting:"Starting · waiting for ComfyUI",logs:"Live process output",gCommand:"Start command",gPaths:"{count} model paths",gPathsPlain:"Model paths",gPython:"Python {version}",gDevice:"GPU {name}",gDevicePlain:"GPU",gComfy:"ComfyUI {version}",gNodes:"{count} node packs",gNodesPlain:"Custom nodes",gServer:"Server open · {port}",gServerPlain:"Server",gAfter:"Since then",copied:"Output copied",error:"Launcher action failed",runsInfo:"Last {count} runs · height shows how long each stayed on",noHistory:"No recorded runs",runOf:"Output of the {at} run",backToCurrent:"Back to this run",activityHistory:"Activity history",onNow:"on now",ranFor:"on for {duration}",neverReady:"never became ready",interrupted:"Previous session interrupted",failed:"Exited with an error",manageFolders:"Manage model folders",advancedShort:"Advanced",close:"Close",defaultModelsDirectory:"Installation model folder",installationDefault:"ComfyUI installation default",overrideModelsDirectory:"Replace the default folder · advanced",modelsOverrideHelp:"This replaces the installation model folder; it does not add another location. Leave empty to keep the default. To use both folders, add an additional model folder below.",modelsDirectory:"Replacement model folder",browse:"Browse",modelsOverrideActive:"The replacement folder is used instead of the installation model folder.",useDefaultModels:"Use installation default",convertToAdditional:"Use as an additional folder",additionalModels:"Additional model folders",additionalModelsHelp:"Add a folder to search alongside the default models. AWIW detects its model subfolders using this ComfyUI installation’s structure and creates the path configuration for you.",automaticModelConfig:"From ComfyUI",managedModelConfig:"Added in AWIW",externalModelConfig:"Path configuration",modelCategoryCount:"{count} model categories",missingModelConfig:"The path configuration file was not found.",unreadModelConfig:"This existing configuration is preserved; its folder details could not be read.",unlinkModelFolder:"Unlink",noAdditionalModels:"No additional folders connected.",automaticModelConfigHelp:"ComfyUI already loads these paths from its own settings.",addModelFolder:"Add folder",modelPathsPending:"Save the preset to keep changes. They apply when ComfyUI next starts.",advancedModelYaml:"Specify YAML files · advanced",extraModelPathsConfigs:"Extra model path YAML files",yamlHelp:"One full YAML file path per line.",modelFolderFailed:"The folder could not be connected.",modelFolderAdded:"Folder connected. Save the preset to keep it. Model files were not moved.",modelFolderAlreadyLinked:"This folder is already connected.",modelFolderConverted:"The installation default is restored, with this folder connected as an additional location. Save the preset to keep this change.",defaultModelsRestored:"The installation model folder will be used on the next start. Save the preset to keep this change.",modelFolderUnlinked:"Connection removed from these launch options. Model files and the configuration file were not deleted.",modelRoot:"Choose an additional model folder",outputDirectory:"Output folder",advancedArguments:"Additional ComfyUI arguments",advancedHelp:"ComfyUI -- options only. No shell commands. Address, memory and folder options use the controls above.",headroomHelp:"With dynamic VRAM, --vram-headroom N requests N GB of extra free GPU memory, including memory used by other applications. More headroom can reduce generation speed.",smartMemory:"Disable smart memory",scriptPath:"Existing launch script path",importScript:"Read launch arguments",scriptHelp:"Imports one literal Python main.py command into these options for review. Variables and shell expressions are not run or imported.",imported:"Review the imported options before saving or starting.",preview:"Check start command",review:"Start command",warnNoCatalog:"The option list of this ComfyUI could not be read. Only the default launch settings can be used.",warnOptionalPackages:"This ComfyUI accepts these options. Whether the extra Python packages they need are installed is checked by ComfyUI when it starts.",warnImportedLiteral:"Only the launch arguments written in the script were read. The script, its environment variables and its Python were not run or changed.",warnAddressKept:"The registered address is kept; {flag} in the script was not read.",presetName:"Preset name",overwritePreset:"Overwrite this preset",setDefault:"Use by default",delete:"Delete preset",deleteQuestion:"Delete this preset? The ComfyUI installation is unchanged.",builtinHint:"Built-in defaults are read-only. Save a new preset to keep your changes.",defaultHint:"Your last selected preset is remembered for this environment. The default is used only if that preset is unavailable.",saved:"Preset saved",elsewhereHelp:"This ComfyUI was started outside AWIW, so it cannot be stopped or restarted here.",runError:"{message}",readError:"{message}",runAt:"{at}",runPreset:"{name}",engine_unknown:"Not checked yet",presetRemoved:"Preset removed.",presetDefaultSet:"Default preset set.",environments:"Environments",chooseEnvironment:"Select an environment",builtIn:"Built-in",localEnvironment:"Local",remoteEnvironment:"Remote",connected:"Connected",disconnected:"Disconnected",unchecked:"Not checked",newInstallation:"Install a new ComfyUI",newInstallationHelp:"Install the official runtime in a new folder.",addEnvironment:"Add environment",importTitle:"Import from another installation",environmentDetails:"Registered installations & folders",defaultEnvironmentHelp:"New executions use this environment. Running jobs keep their original environment.",checkConnection:"Check connection",factRoot:"Installation folder",factPython:"Python executable",factAddress:"ComfyUI address",editRegistration:"Edit registration",removeQuestion:"Remove this connection? The ComfyUI installation is not deleted.",removeConnection:"Remove connection",cancel:"Cancel",useDefaultEnvironment:"Use for generation",viewBuiltIn:"View setup",importMaterials:"Import from another installation",importMaterialsHelp:"Choose materials to bring into AWIW. Original files stay in place. Python environments and third-party nodes are excluded.",importSource:"Source installation",reviewImport:"Review materials",importMode:"Model import mode",linkModels:"Keep folder link",copyModels:"Copy into AWIW",applyImport:"Import selected",importComplete:"Import complete",importPartial:"Some items need attention",importRestartNeeded:"Model folders connected. Restart this environment when your current work finishes.",importModelsConnected:"Model folders connected to the launch preset.","builtin_not-prepared":"Not installed",builtin_queued:"Preparing",builtin_running:"Installing",builtin_complete:"Installed",builtin_failed:"Needs attention",builtin_canceled:"Paused","builtin_registration-missing":"Reconnect required",builtin_unsupported:"Unsupported platform",importKind_models:"Models",importKind_workflow:"Workflow","importKind_node-data":"Node presets","importKind_prompt-file":"System prompt","importKind_launch-preset":"Launch preset"},ko:{recheck:"다시 확인",workspace:"작업 공간 열기",title:"ComfyUI 실행",status_loading:"불러오는 중…",loading:"실행 설정을 읽는 중…",headOn:"켜져 있어요",headJustOn:"켜졌어요",headStarting:"켜는 중",headOff:"꺼져 있어요",headStopping:"끄는 중",headFailed:"오류로 꺼졌어요",headInterrupted:"지난 실행이 끊겼어요",headElsewhere:"다른 곳에서 켜져 있어요",seconds:"{seconds}초",sinceOn:"{clock}부터 · {duration}째",tookReady:"{seconds}초 만에 켜짐",sinceOff:"마지막으로 켠 것은 {at}",neverStarted:"아직 여기서 켠 적이 없어요",exitLine:"종료 코드 {code}",unowned:"AWIW에서 시작한 실행만 중지하거나 다시 시작할 수 있어요.",slowHelp:"프로세스는 실행 중이지만 ComfyUI가 아직 응답하지 않아요. 아래 실시간 출력을 확인하세요.",logError:"일부 출력을 저장하지 못했어요: {message}",durH:"{h}시간 {m}분",durM:"{m}분",durS:"{s}초",today:"오늘",remoteLine:"{state} · {url}",engine_ready:"준비됨",engine_starting:"시작하는 중",engine_offline:"연결 안 됨",engine_failed:"오류로 멈춤",remoteTitle:"원격 연결",remoteHelp:"로컬 설치 폴더가 없는 환경입니다. 주소와 접근 토큰을 관리할 수 있으며 실행 설정은 원격 컴퓨터에서 관리합니다.",remoteTokenSaved:"접근 토큰 저장됨",remoteNoToken:"저장된 접근 토큰 없음",remoteEdit:"연결 수정",say:"{preset} 프리셋으로 켜요. 메모리는 {memory}, 어텐션은 {attention}, 만드는 중 미리보기는 {previewMethod}, 매니저는 {manager}. {folders}, 추가 인자 {advanced}. AWIW를 켤 때 {auto}.",defaults:"ComfyUI 기본값",foldersWord:"모델 폴더 {count}곳",noArgs:"없음",autoOn:"같이 켜요",autoOff:"같이 켜지 않아요",automatic:"자동",normal_vram:"일반 VRAM",high_vram:"높은 VRAM",conserve_vram:"VRAM 절약",no_vram:"VRAM 사용 안 함",cpu:"CPU",gpu_only:"GPU 전용",dynamic_off:"기본 적재 (동적 VRAM 끔)",disabled:"사용 안 함",enabled:"사용",background:"백그라운드만",legacy:"기존 UI",sage:"Sage Attention",flash:"Flash Attention",pytorch:"PyTorch",split:"Split cross attention",quad:"Sub-quadratic attention",ck:"Comfy Kitchen",sage2:"SageAttention 2",preview_default:"ComfyUI 기본값",preview_none:"사용 안 함",preview_auto:"자동 · 빠른 미리보기",preview_latent2rgb:"Latent RGB · 빠른 미리보기",preview_taesd:"Tiny VAE · 자세한 미리보기",unsupported:"이 설치 버전에서 지원되지 않음",sageSetupRequired:"설치 / GPU 확인 필요",memoryCpuHelp:"CPU 모드는 GPU 가속을 사용하지 않아요. 이미지와 영상 생성이 훨씬 느려져요.",memoryConserveHelp:"이 설정에서는 동적 VRAM 관리가 꺼져요. ComfyUI가 메모리 용량을 추정하는 이전 로딩 방식을 사용하며, VRAM 절약 모드는 텍스트 인코더도 CPU에서 실행해요.",memoryVideoHelp:"이 모드에서는 동적 VRAM이 켜져요. 큰 영상 모델(FastH3 등)이 텍스트 인코더와 함께 그래픽 메모리에 다 들어가지 않으면, 매 단계 데이터를 주고받느라 몇 배 느려질 수 있어요. 영상을 만들 때는 '기본 적재 (동적 VRAM 끔)'나 'VRAM 절약'을 권장해요.",memoryResidentHelp:"이 모드는 모델 데이터를 VRAM에 더 많이 유지해요. 다음 생성의 재로딩을 줄일 수 있지만 다른 프로그램이 쓸 메모리는 줄어들어요.",previewAdvancedHelp:"추가 실행 인자에 미리보기 방식이 지정되어 있어요. 그대로 쓰려면 여기서 ComfyUI 기본값을 유지하세요. 다른 방식을 선택하려면 추가 인자의 --preview-method를 먼저 지우세요.",previewTinyHelp:"모델에 맞는 미리보기 디코더가 설치되어 있으면 Tiny VAE로 보여줘요. 없으면 ComfyUI가 빠른 RGB 미리보기를 사용해요. 최종 이미지의 VAE는 바뀌지 않아요.",previewDefaultHelp:"설치 버전의 미리보기 기본값을 사용해요. 생성 과정을 보려면 자동을 선택하세요. 최종 이미지의 VAE는 바뀌지 않아요.",previewHelp:"생성 중 미리보기는 대략적인 모습이에요. 최종 이미지의 VAE는 바뀌지 않으며 다음 시작이나 재시작부터 적용돼요.",sageReadyHelp:"SageAttention {version} · GPU 커널 검증 완료.",sagePreparingHelp:"SageAttention 2를 설치하고 GPU 동작을 확인하고 있어요. 설치가 끝나면 기본 어텐션으로 실행할 수 있어요.",sageFailedHelp:"SageAttention 2 설치 또는 GPU 검증이 완료되지 않았어요. 설치 출력을 확인하세요. 기본 어텐션으로 실행할 수 있어요.",sageUnsupportedHelp:"이 실행 환경 또는 GPU에서는 SageAttention 2를 사용할 수 없어요. 기본 어텐션으로 실행할 수 있어요.",sageSetupHelp:"이 내장 환경에서 SageAttention 2 설치와 GPU 동작 확인이 필요해요. 기본 어텐션으로 실행할 수 있어요.",unknownCatalog:"실행 옵션 목록을 읽을 수 없어요. 기본 시작은 가능하지만 추가 옵션은 검증할 수 없어요.",managedCapabilityHelp:"SageAttention은 설치된 패키지와 GPU 검증 결과를 확인해요. 다른 추가 Python 패키지는 ComfyUI 시작 시 확인돼요.",capabilityHelp:"이 설치 버전이 제공하는 실행 옵션을 확인했어요. 추가 Python 패키지의 사용 가능 여부는 ComfyUI 시작 시 확인돼요.",presetActions:"프리셋 관리",presetSheetHelp:"프리셋을 고르면 그 설정이 여기에 들어와요. 다시 시작하기 전에는 아무것도 바뀌지 않아요.",default:"기본",discardQuestion:"저장하지 않은 실행 옵션을 버리고 프리셋을 바꿀까요?",discardYes:"버리고 바꾸기",keep:"그대로 두기",startWithAppOn:"이제 AWIW를 켤 때 ComfyUI도 같이 켜져요.",startWithAppOff:"이제 AWIW를 켤 때 ComfyUI를 켜지 않아요.",start:"켜기",startOnce:"이 설정으로 켜기",restart:"다시 시작",applyRestart:"적용하고 다시 시작",stop:"중지",resetDraft:"되돌리기",saveAs:"새 프리셋으로 저장",changeNote:"바꾼 {count}개는 다음에 켤 때부터 적용돼요",unsaved:"저장하지 않은 변경 · 이번 실행에만 적용",levelAll:"전체",warnings:"경고",errors:"오류",findOutput:"글에서 찾기",allStreams:"전체 스트림",stdout:"표준 출력",stderr:"오류 출력",system:"AWIW 기록",stream:"출력 스트림",copyShort:"복사",copy:"표시된 출력 복사",downloadShort:"내려받기",download:"전체 로그 다운로드",unfoldAll:"글 전부 펼치기",foldAll:"다시 접기",viewNodeWarnings:"커스텀 노드에서 보기",lineCount:"{count}줄",olderHidden:"앞의 {count}줄은 전체 로그에 있어요",noLogs:"ComfyUI를 시작하면 이곳에 실행 출력이 표시돼요.",noMatches:"필터에 맞는 출력이 없어요.",starting:"시작 중 · ComfyUI 응답 대기",logs:"실시간 실행 출력",gCommand:"시작 명령",gPaths:"모델 경로 {count}개",gPathsPlain:"모델 경로",gPython:"파이썬 {version}",gDevice:"그래픽카드 {name}",gDevicePlain:"그래픽카드",gComfy:"ComfyUI {version}",gNodes:"노드 {count}개",gNodesPlain:"커스텀 노드",gServer:"서버 열림 · {port}",gServerPlain:"서버",gAfter:"켜진 뒤",copied:"출력을 복사했어요",error:"런처 작업에 실패했어요",runsInfo:"지난 실행 {count}번 · 눈금 높이는 켜져 있던 시간",noHistory:"기록된 실행 없음",runOf:"{at} 실행의 글",backToCurrent:"지금 실행으로",activityHistory:"활동 기록",onNow:"지금 켜져 있음",ranFor:"{duration} 켜져 있었음",neverReady:"켜지지 못함",interrupted:"이전 실행이 중단됨",failed:"오류로 종료됨",manageFolders:"모델 폴더 관리",advancedShort:"고급 설정",close:"닫기",defaultModelsDirectory:"설치 기본 모델 폴더",installationDefault:"ComfyUI 설치 기본값",overrideModelsDirectory:"기본 폴더 대체 · 고급",modelsOverrideHelp:"이 설정은 설치 기본 모델 폴더를 대체해요. 비워 두면 기본 경로를 사용해요. 두 폴더를 함께 사용하려면 아래에서 추가 모델 폴더로 연결하세요.",modelsDirectory:"대신 사용할 기본 모델 폴더",browse:"찾아보기",modelsOverrideActive:"현재 입력한 폴더로 설치 기본 모델 폴더를 대체해요.",useDefaultModels:"설치 기본값 사용",convertToAdditional:"추가 폴더로 사용",additionalModels:"추가 모델 폴더",additionalModelsHelp:"기본 모델 폴더와 함께 사용할 폴더를 추가하세요. 설치된 ComfyUI의 폴더 구조를 참고해 모델 하위 폴더를 찾아 자동으로 연결해요.",automaticModelConfig:"ComfyUI 기존 설정",managedModelConfig:"AWIW에서 추가",externalModelConfig:"경로 설정",modelCategoryCount:"모델 종류 {count}개",missingModelConfig:"경로 설정 파일을 찾을 수 없어요.",unreadModelConfig:"기존 설정은 유지되지만 폴더 정보를 읽지 못했어요.",unlinkModelFolder:"연결 해제",noAdditionalModels:"연결된 추가 폴더가 없어요.",automaticModelConfigHelp:"ComfyUI가 기존 설정에서 이 경로들을 자동으로 연결해요.",addModelFolder:"폴더 추가",modelPathsPending:"변경 내용을 유지하려면 프리셋을 저장하세요. ComfyUI를 다음에 시작할 때 적용돼요.",advancedModelYaml:"YAML 파일 직접 지정 · 고급",extraModelPathsConfigs:"추가 모델 경로 YAML 파일",yamlHelp:"한 줄에 YAML 파일의 전체 경로를 하나씩 입력하세요.",modelFolderFailed:"폴더를 연결하지 못했어요.",modelFolderAdded:"폴더를 연결했어요. 유지하려면 프리셋을 저장하세요. 모델 파일은 이동하지 않아요.",modelFolderAlreadyLinked:"이미 연결된 폴더예요.",modelFolderConverted:"설치 기본 모델 폴더를 복원하고 이 폴더를 추가 경로로 연결했어요. 유지하려면 프리셋을 저장하세요.",defaultModelsRestored:"다음 시작부터 설치 기본 모델 폴더를 사용해요. 유지하려면 프리셋을 저장하세요.",modelFolderUnlinked:"현재 실행 옵션에서 연결을 해제했어요. 모델과 설정 파일은 삭제하지 않았어요.",modelRoot:"추가 모델 폴더 선택",outputDirectory:"출력 폴더",advancedArguments:"추가 ComfyUI 실행 인자",advancedHelp:"ComfyUI의 -- 옵션만 입력하세요. 셸 명령은 사용하지 않아요. 주소·메모리·폴더 옵션은 전용 설정을 사용하세요.",headroomHelp:"동적 VRAM 관리에서 --vram-headroom N은 다른 프로그램의 사용량까지 고려하여 GPU 메모리 N GB를 추가로 비워 두도록 요청해요. 여유 공간을 늘리면 생성 속도가 느려질 수 있어요.",smartMemory:"스마트 메모리 끄기",scriptPath:"기존 실행 스크립트 경로",importScript:"실행 인자 읽기",scriptHelp:"단순한 Python main.py 명령의 옵션을 검토용으로 가져와요. 변수나 셸 표현식은 실행하거나 가져오지 않아요.",imported:"가져온 옵션을 확인한 뒤 저장하거나 시작하세요.",preview:"실행 명령 확인",review:"실행 명령",warnNoCatalog:"이 ComfyUI의 옵션 목록을 읽지 못했어요. 기본 실행 설정으로만 켤 수 있어요.",warnOptionalPackages:"이 ComfyUI가 받는 옵션이에요. 옵션에 필요한 추가 Python 패키지가 깔려 있는지는 ComfyUI가 켜질 때 확인해요.",warnImportedLiteral:"스크립트에 적힌 실행 인자만 읽어 왔어요. 스크립트와 환경 변수, Python은 실행하거나 바꾸지 않았어요.",warnAddressKept:"등록된 주소를 그대로 써요. 스크립트의 {flag}는 읽어 오지 않았어요.",presetName:"프리셋 이름",overwritePreset:"이 프리셋에 덮어쓰기",setDefault:"기본으로 사용",delete:"프리셋 삭제",deleteQuestion:"이 프리셋을 삭제할까요? ComfyUI 설치 파일은 바뀌지 않아요.",builtinHint:"내장 기본값은 수정할 수 없어요. 변경 사항은 새 프리셋으로 저장하세요.",defaultHint:"이 환경에서 마지막으로 선택한 프리셋을 기억해요. 해당 프리셋이 없을 때만 기본 프리셋을 사용해요.",saved:"프리셋을 저장했어요",elsewhereHelp:"AWIW 밖에서 켠 ComfyUI라 여기서 끄거나 다시 켤 수 없어요.",runError:"{message}",readError:"{message}",runAt:"{at}",runPreset:"{name}",engine_unknown:"아직 확인 전",presetRemoved:"프리셋을 제거했습니다.",presetDefaultSet:"기본 프리셋을 설정했습니다.",environments:"실행 환경",chooseEnvironment:"환경 선택",builtIn:"내장",localEnvironment:"로컬",remoteEnvironment:"원격",connected:"연결됨",disconnected:"연결 끊김",unchecked:"확인 전",newInstallation:"새 ComfyUI 설치",newInstallationHelp:"새 폴더에 공식 실행 환경을 설치해요.",addEnvironment:"환경 추가",importTitle:"다른 설치에서 자료 가져오기",environmentDetails:"등록된 설치 환경 및 폴더",defaultEnvironmentHelp:"새 실행에 적용됩니다. 실행 중인 작업은 원래 환경을 유지합니다.",checkConnection:"연결 확인",factRoot:"설치 폴더",factPython:"Python 실행 파일",factAddress:"ComfyUI 주소",editRegistration:"등록 정보 수정",removeQuestion:"이 연결을 제거할까요? ComfyUI 설치 파일은 삭제하지 않습니다.",removeConnection:"연결 제거",cancel:"취소",useDefaultEnvironment:"생성 환경으로 사용",viewBuiltIn:"내장 환경 보기",importMaterials:"다른 설치 환경에서 자료 가져오기",importMaterialsHelp:"AWIW로 가져올 자료를 선택하세요. 원본은 보존합니다. 파이썬 환경과 외부 커스텀 노드는 복사하지 않습니다.",importSource:"가져올 설치 환경",reviewImport:"자료 확인",importMode:"모델 가져오기 방식",linkModels:"기존 폴더 연결",copyModels:"AWIW에 복사",applyImport:"선택한 자료 가져오기",importComplete:"자료를 가져왔습니다",importPartial:"일부 항목을 확인해 주세요",importRestartNeeded:"모델 폴더를 연결했습니다. 현재 작업이 끝나면 이 환경을 재시작해 주세요.",importModelsConnected:"모델 폴더를 실행 프리셋에 연결했습니다.","builtin_not-prepared":"설치 전",builtin_queued:"준비 중",builtin_running:"설치 중",builtin_complete:"설치됨",builtin_failed:"확인 필요",builtin_canceled:"일시 중단","builtin_registration-missing":"등록 복구 필요",builtin_unsupported:"지원하지 않는 플랫폼",importKind_models:"모델",importKind_workflow:"워크플로","importKind_node-data":"노드 프리셋","importKind_prompt-file":"시스템 프롬프트","importKind_launch-preset":"실행 프리셋"}});var i=(o,e={})=>Re(`comfyLauncher.${o}`,e),ve=()=>Se()==="ko"?"ko-KR":"en-US",re=o=>new Date(o).toLocaleTimeString(ve(),{hour:"numeric",minute:"2-digit"});function Vt(o){let e=new Date(o);return`${e.toDateString()===new Date().toDateString()?i("today"):e.toLocaleDateString(ve(),{month:"short",day:"numeric"})} ${re(o)}`}var ut=o=>{let e=new Date(o);return e.toDateString()===new Date().toDateString()?i("today"):e.toLocaleDateString(ve(),{month:"short",day:"numeric"})};function qt(o){let e=Math.floor(o/3600),t=Math.floor(o%3600/60);return e?i("durH",{h:e,m:t}):t?i("durM",{m:t}):i("durS",{s:Math.round(o)})}function O({key:o,values:e={}}){let t={};for(let[n,r]of Object.entries(e))t[n]=n==="at"?r?Vt(String(r)):"":n==="clock"?re(String(r)):n==="duration"?qt(Number(r)):r;return i(o,t)}function ht(o){if(o.startsWith("The option catalog is unavailable."))return i("warnNoCatalog");if(o.startsWith("The installed command-line option is supported;"))return i("warnOptionalPackages");if(o.startsWith("Only literal launch arguments were imported."))return i("warnImportedLiteral");let e=/^The registered local address is retained; script (--[a-z-]+) was not imported\.$/.exec(o);return e?i("warnAddressKept",{flag:e[1]}):o}var Wt=o=>"text"in o?o.text:i(o.key),mt=y`
  .envs { display: grid; gap: 12px; padding-bottom: 10px; margin-bottom: 12px; border-bottom: 1px solid var(--color-line); }
  .card, .act {
    display: flex; gap: 10px; align-items: baseline; width: 100%; padding: 9px 14px; border-radius: var(--radius-12);
    font-size: var(--font-size-14); line-height: 1.45; color: var(--color-ink-muted); text-align: start;
    transition: background var(--duration-fast), color var(--duration-fast);
  }
  .card:hover, .act:hover { background: var(--color-line); color: var(--color-ink); }
  .card::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; transform: translateY(-1px); }
  .card[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .card[aria-pressed=true]::before { background: var(--color-accent); }
  .card > span { display: block; min-width: 0; }
  .card b { font-weight: var(--weight-bold); }
  .card small {
    display: block; max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-subtle);
  }
  .envs hr { margin: 6px 0; border: 0; }
  .envs p { margin: 6px 14px 8px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-ink-subtle); }
`;function gt(o,e){return c`<section class="envs" aria-label=${i("environments")}>
    <nav aria-label=${i("chooseEnvironment")}>${o.cards.map(t=>c`<button type="button" class="card" aria-pressed=${t.current?"true":"false"}
        @click=${()=>e.select(t.id)}><span><b>${t.name}</b><small title=${t.where}>${[i(t.kind),...t.isDefault?[i("default")]:[],i(t.connection),t.where].join(" · ")}</small></span></button>`)}</nav>
    <hr>
    <button type="button" class="act" title=${i("newInstallationHelp")} @click=${e.newInstallation}>${i("newInstallation")}</button>
    <button type="button" class="act" @click=${e.addEnvironment}>${i("addEnvironment")}</button>
    <button type="button" class="act" @click=${()=>e.details(!0)}>${i("importTitle")}</button>
    <button type="button" class="act" @click=${()=>e.details(!1)}>${i("environmentDetails")}</button>
    <p>${i("defaultEnvironmentHelp")}</p></section>`}var we=class extends x{static properties={view:{attribute:!1},screen:{attribute:!1},busy:{type:Boolean}};constructor(){super(),this.busy=!1}static styles=[k,$,Oe,y`
    :host { font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-muted); }
    p { margin: 0; }
    .where { margin-bottom: 26px; }
    .actions { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px 30px; margin-bottom: 26px; }
    .word { color: var(--color-ink); }
    .word.danger { color: var(--color-danger); }
    awiw-question { margin-bottom: 26px; }
    .default { margin-bottom: 10px; }
    .builtin { display: flex; align-items: baseline; gap: 30px; }

    /* importing from another installation */
    .fold { margin-top: 26px; }
    .fold > summary { font-weight: var(--weight-medium); }
    .fold > div { padding-top: 10px; }
    .fold p { margin: 8px 0; max-width: 680px; }
    .sources-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px 30px; margin: 16px 0; }
    .sources { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 22px; }
    .sources > span { color: var(--color-ink-subtle); }
    .items { display: grid; gap: 4px; margin: 14px 0; }
    .item { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; align-items: baseline; gap: 12px; padding: 7px 0; color: var(--color-ink); cursor: pointer; }
    .item input { align-self: center; width: 16px; height: 16px; margin: 0; accent-color: var(--color-accent); }
    .item small { margin-left: 12px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    .apply { margin-top: 14px; }
    .result b { color: var(--color-ink); font-weight: var(--weight-medium); }
  `];render(){let e=this.view,t=this.busy;return c`<div class="where">${He(e.facts.map(n=>({label:i(n.key),value:n.value})),"",!0)}</div>
      <div class="actions">
        <button type="button" class="word" ?disabled=${t} @click=${()=>this.screen.leave(()=>this.screen.context.editRegistration())}>${i("editRegistration")}</button>
        <button type="button" class="word" @click=${()=>this.screen.context.navigate("comfy","workspace")}>${i("workspace")}</button>
        <button type="button" class="word danger" ?disabled=${t} @click=${this.#t}>${i("removeConnection")}</button></div>
      <awiw-question danger yes-label=${i("removeConnection")} no-label=${i("cancel")} text=${i("removeQuestion")}></awiw-question>
      <div class="default">${e.setDefault?c`<button type="button" class="word" ?disabled=${t} @click=${this.#n}>${i("useDefaultEnvironment")}</button>`:c`<p>${i("defaultEnvironmentHelp")}</p>`}</div>
      ${e.builtin?c`<div class="builtin"><span>${i("builtIn")} · ${i(e.builtin)}</span>
        <button type="button" class="word" @click=${()=>this.screen.leave(()=>this.screen.context.showBuiltin())}>${i("viewBuiltIn")}</button></div>`:""}
      ${this.#e()}`}#e(){let e=this.view.migration;if(!e)return"";let t=e.busy;return c`<details class="fold" ?open=${e.open} @toggle=${n=>this.screen.setMigration({open:n.target.open})}>
      <summary>${i("importMaterials")}</summary><div>
        <p>${i("importMaterialsHelp")}</p>
        <div class="sources-row"><div class="sources" role="group" aria-label=${i("importSource")}><span>${i("importSource")}</span>
            ${e.sources.map(n=>c`<button type="button" class="word" aria-pressed=${n.chosen?"true":"false"} ?disabled=${t}
              @click=${()=>this.screen.setMigration({source:n.id,review:null,result:null,selected:new Set,copy:new Set})}>${n.name}</button>`)}</div>
          <button type="button" class="word" ?disabled=${t} @click=${this.#s}>${i("reviewImport")}</button></div>
        ${e.items?c`${e.warnings.length?c`<p>${e.warnings.map((n,r)=>c`${r?c`<br>`:""}${n}`)}</p>`:""}
          <div class="items">${e.items.map(n=>c`<label class="item"><input type="checkbox" .checked=${n.checked} ?disabled=${t}
              @change=${r=>this.#r(n.id,r.target.checked)}><span>${n.name}<small>${i(n.kind)}</small></span>
            ${n.mode?c`<button type="button" class="word" aria-label=${i("importMode")} ?disabled=${t}
              @click=${r=>{r.preventDefault(),this.#i(n.id)}}>${i(n.mode==="copy"?"copyModels":"linkModels")}</button>`:""}</label>`)}</div>
          <div class="apply"><button type="button" class="word" ?disabled=${!e.canApply} @click=${this.#l}>${i("applyImport")}</button></div>`:""}
        ${e.result?c`<div class="result" role="status"><b>${i(e.result.title)}</b>${e.result.lines.map(n=>c`<p>${Wt(n)}</p>`)}</div>`:""}
      </div></details>`}get#o(){return this.renderRoot.querySelector("awiw-question")}#t=async()=>{let e=this.view.id;await this.screen.ask(i("removeQuestion"),i("removeConnection"),this.#o)&&await this.screen.act(async()=>{await Fe(e),await this.screen.context.environmentRemoved(e)},!0)};#n=()=>this.screen.act(async()=>{await Ne(this.view.id),await this.screen.context.environmentsChanged()},!0);#r(e,t){let n=new Set(this.screen.migration.selected);t?n.add(e):n.delete(e),this.screen.setMigration({selected:n})}#i(e){let t=new Set(this.screen.migration.copy);t.has(e)?t.delete(e):t.add(e),this.screen.setMigration({copy:t})}#s=()=>this.#d(async()=>{let e=this.view.migration.source,t=await ze(e,this.view.id);this.screen.setMigration({source:e,review:t,result:null,selected:new Set,copy:new Set})});#l=()=>this.#d(async()=>{let e=this.screen.migration,t=e.review,n=t.items.filter(r=>e.selected.has(r.id)).map(r=>r.kind==="models"?{id:r.id,mode:e.copy.has(r.id)?"copy":"link"}:{id:r.id});this.screen.setMigration({result:await Ve(t.id,n)})});async#d(e){if(!this.screen.migration.busy){this.screen.setMigration({busy:!0});try{await this.screen.act(e,!0)}finally{this.screen.setMigration({busy:!1})}}}};customElements.define("awiw-environment-window",we);var ft=y`
  :host {
    position: relative; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; isolation: isolate;
    display: block; container-type: size; background: var(--color-stage); word-break: keep-all;
    --pad-left: max(64px, calc((100% - 1960px) / 2)); --pad-right: max(56px, calc((100% - 1960px) / 2)); --gap: 64px;
    /* The output's row height follows the page height: 50 px on a full-height page, about 40 px at 720 px. */
    --log-row: clamp(30px, (100cqh - 400px) / 8, 50px);
    --state: var(--color-ink-faint); --state-ink: var(--color-ink-muted);
    --glow-1: color-mix(in srgb, var(--color-info) 11%, transparent); --glow-2: color-mix(in srgb, var(--color-info) 8%, transparent); --glow-3: transparent;
    transition: --glow-1 1.8s ease, --glow-2 1.8s ease, --glow-3 1.8s ease, --state 1.2s ease, --state-ink 1.2s ease;
  }
  /* The app's floating side menu: what stood at a page's left edge stands clear of it. */
  @media (min-width: 721px) and (min-height: 860px) { :host { --pad-left: 84px; } }
  @media (max-width: 1400px) { :host { --gap: 40px; --pad-left: 44px; --pad-right: 36px; } }
  :host([power=on]), :host([power=justOn]) {
    --state: var(--color-accent); --state-ink: var(--color-accent);
    --glow-1: color-mix(in srgb, var(--color-accent) 19%, transparent); --glow-2: color-mix(in srgb, var(--color-success) 15%, transparent); --glow-3: color-mix(in srgb, var(--color-accent) 7%, transparent);
  }
  :host(:is([power=starting], [power=slow])) {
    --state: var(--color-progress); --state-ink: var(--color-progress);
    --glow-1: color-mix(in srgb, var(--color-progress) 18%, transparent); --glow-2: color-mix(in srgb, var(--color-danger) 11%, transparent); --glow-3: color-mix(in srgb, var(--color-progress) 6%, transparent);
  }
  :host([power=stopping]) {
    --state: color-mix(in srgb, var(--color-progress) 80%, var(--color-ink-faint)); --state-ink: color-mix(in srgb, var(--color-progress) 80%, var(--color-ink-muted));
    --glow-1: color-mix(in srgb, var(--color-progress) 11%, transparent);
  }
  :host([power=failed]) {
    --state: var(--color-danger); --state-ink: var(--color-danger);
    --glow-1: color-mix(in srgb, var(--color-danger) 15%, transparent); --glow-2: color-mix(in srgb, var(--color-danger) 11%, transparent);
  }

  /* the room: lit and slowly breathing while ComfyUI is on, cold and still while it is off */
  .room, .grain { position: absolute; pointer-events: none; }
  .room {
    inset: -12%;
    background: radial-gradient(46% 52% at 22% 22%, var(--glow-1) 0, transparent 70%), radial-gradient(44% 56% at 88% 86%, var(--glow-2) 0, transparent 72%),
      radial-gradient(30% 34% at 58% 40%, var(--glow-3) 0, transparent 75%);
    opacity: calc(.35 + .65 * var(--heat, 1));
  }
  :host(:is([power=on], [power=justOn])) .room { animation: room 28s ease-in-out infinite alternate; }
  :host(:is([power=starting], [power=slow])) .room { animation: room 9s ease-in-out infinite alternate; }
  .grain {
    inset: 0; opacity: .07; mix-blend-mode: overlay;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)'/%3E%3C/svg%3E");
  }

  h1, h3, p { margin: 0; }
  .word, .quiet { color: var(--color-ink-muted); font-weight: var(--weight-regular); }
  .word:disabled { opacity: .45; }

  /* top line */
  .top {
    position: absolute; left: var(--pad-left); right: var(--pad-right); top: 24px; display: flex; justify-content: space-between; align-items: center;
    gap: 20px; height: 36px; font-size: var(--font-size-14); color: var(--color-ink-muted);
  }
  .top-side { display: flex; gap: 26px; align-items: center; }
  .env { color: var(--color-ink); font-weight: var(--weight-medium); anchor-name: --env; }
  .env::after {
    content: ''; display: inline-block; width: 6px; height: 6px; margin-left: 11px;
    border-right: 1.5px solid var(--color-ink-muted); border-bottom: 1.5px solid var(--color-ink-muted); transform: rotate(45deg) translateY(-3px);
  }
  .return {
    padding: 6px var(--spacing-16); border-radius: var(--radius-pill); background: var(--color-line); color: var(--color-ink);
    font-weight: var(--weight-medium); text-decoration: none; white-space: nowrap; transition: background var(--duration-fast);
  }
  .return:hover { background: var(--color-line-strong); }
  .board {
    position-anchor: --env; position-try-fallbacks: flip-block; inset: auto; top: anchor(bottom); left: anchor(left);
    margin: var(--spacing-8) 0 0 calc(-1 * var(--spacing-8)); min-width: 340px; max-width: 440px; max-height: min(560px, 80vh); overflow: auto; scrollbar-width: none;
    padding: var(--spacing-12); border: 0; border-radius: var(--radius-24); color: var(--color-ink);
    background: color-mix(in srgb, var(--color-raised-2) 92%, transparent); backdrop-filter: var(--backdrop-scrim); box-shadow: var(--shadow-popover);
  }
  .board:popover-open { animation: open var(--duration-base) var(--ease-out); }

  /* the page: the left and right columns, past runs under both; at least 78px above and 16px below, as the old page measured */
  .page {
    position: relative; height: 100%; display: grid; grid-template-columns: minmax(340px, 36%) minmax(0, 1fr);
    grid-template-rows: minmax(78px, 1fr) minmax(0, auto) auto minmax(16px, 1fr); column-gap: var(--gap);
    padding: 0 var(--pad-right) 0 var(--pad-left);
  }
  .left { grid-area: 2 / 1; min-width: 0; }
  .right { grid-area: 2 / 2; min-width: 0; min-height: 0; display: flex; flex-direction: column; }

  /* the state */
  /* the old app's h1 rule made the line a centred row with 12px between the lamp and the words */
  h1 {
    display: flex; align-items: center; gap: 12px;
    font-size: var(--font-size-display); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.08; white-space: nowrap;
    color: var(--state-ink); transition: color 1.2s ease;
  }
  h1::before {
    content: ''; flex: none; width: .2em; height: .2em; margin-right: .3em; border-radius: 50%;
    background: var(--state); outline: .07em solid color-mix(in srgb, var(--state) 22%, transparent);
    filter: drop-shadow(0 0 .25em color-mix(in srgb, var(--state) 70%, transparent));
  }
  :host(:is([power=off], [power=loading], [power=interrupted])) h1::before { background: transparent; outline: 0; filter: none; border: .035em solid var(--state); }
  :host(:is([power=on], [power=justOn])) h1::before { animation: lamp 3.6s ease-in-out infinite; }
  :host(:is([power=starting], [power=slow], [power=stopping])) h1::before { animation: lamp 1s ease-in-out infinite; }
  .sec { margin-left: 14px; font-family: var(--font-family-mono); font-weight: var(--weight-regular); font-size: var(--font-size-28); letter-spacing: 0; color: var(--state); }
  .since { margin-top: 14px; min-height: 25px; font-size: var(--font-size-16); line-height: 1.5; color: var(--color-ink-muted); }
  .facts { margin-top: 6px; min-height: 20px; font: var(--font-size-12) var(--font-family-mono); line-height: 1.6; color: var(--color-ink-faint); text-wrap: balance; }
  .notice, .error { margin-top: 12px; max-width: 520px; font-size: var(--font-size-14); line-height: 1.6; overflow-wrap: anywhere; }
  .notice { color: var(--color-accent); }
  .error { padding-left: 14px; border-left: 2px solid var(--color-danger); color: var(--color-danger); }

  /* the settings as one sentence */
  .say {
    margin-top: min(5.5vh, 56px); max-width: 520px; min-height: 1px; font-size: var(--font-size-22); line-height: 1.68; color: var(--color-ink-muted);
    text-wrap: pretty; transition: opacity .4s;
  }
  :host(:is([power=starting], [power=slow], [power=stopping])) .say { opacity: .45; pointer-events: none; }
  .say .word { color: var(--color-ink); font-weight: var(--weight-medium); }
  .say .word.changed { color: var(--color-accent); }
  .say code { font: var(--weight-medium) var(--font-size-18) var(--font-family-mono); }
  .nb { white-space: nowrap; }
  [slot=help] { display: block; }
  .manage { display: block; width: 100%; padding: var(--spacing-8) var(--spacing-12); border-radius: var(--radius-8); text-align: start; color: var(--color-ink-muted); }
  .manage:hover { background: var(--color-line); color: var(--color-ink); }

  /* the buttons */
  .acts { margin-top: min(4.5vh, 46px); display: flex; flex-wrap: wrap; align-items: center; gap: 10px 26px; min-height: 48px; font-size: var(--font-size-16); }
  .acts .primary { height: auto; padding: 12px 26px; }
  .acts .word { color: var(--color-ink); font-weight: var(--weight-medium); }
  .acts .quiet { font-weight: var(--weight-medium); }
  .note { flex-basis: 100%; font-size: var(--font-size-13); line-height: 1.5; color: var(--color-ink-muted); }
  .note.changed { color: var(--color-accent); opacity: .85; }

  /* the output of the run on show */
  .runline { display: flex; gap: 18px; align-items: center; height: 0; overflow: hidden; opacity: 0; font-size: var(--font-size-13); color: var(--color-ink-muted);
    transition: opacity .3s, height .3s var(--ease-out); }
  .runline.on { height: 30px; opacity: 1; }
  .runline .word { color: var(--color-ink); font-weight: var(--weight-medium); }
  awiw-log-view { flex: 0 1 auto; min-height: 0; }

  /* past runs */
  .runs { grid-area: 3 / 1 / 4 / 3; min-width: 0; padding: 40px 0 30px; }
  .rhead { display: flex; justify-content: space-between; align-items: center; gap: 24px; font-size: var(--font-size-13); }
  .rinfo { flex: 1; min-width: 0; height: 22px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--color-ink-muted); }
  .rinfo b { color: var(--color-ink); font-weight: var(--weight-medium); }
  .rhead a { text-decoration: none; }
  .ticks { display: flex; align-items: flex-end; gap: 5px; height: 62px; margin-top: 6px; padding-bottom: 22px; box-sizing: content-box; }
  .tick { position: relative; flex: 1 1 7px; max-width: 13px; min-width: 3px; height: 100%; display: flex; align-items: flex-end; }
  .tick i { display: block; width: 100%; min-height: 6px; border-radius: var(--radius-4); background: var(--color-raised-3); transition: background var(--duration-fast), height .5s var(--ease-out); }
  .tick:hover i { background: var(--color-ink-muted); }
  .tick.selected i { background: var(--color-ink); }
  .tick.interrupted i { background: var(--color-progress); }
  .tick.failed i { background: var(--color-danger); }
  .tick.not-ready i { background: transparent; border: 1.5px solid var(--color-ink-faint); }
  .tick.current i { background: var(--color-accent); }
  :host(:is([power=off], [power=failed])) .tick.current i { background: var(--color-ink-subtle); }
  .tick.day-start { margin-left: 26px; }
  .tick[data-day]::before {
    content: attr(data-day); position: absolute; left: 0; top: 100%; margin-top: 5px; white-space: nowrap;
    font-size: var(--font-size-11); color: var(--color-ink-faint);
  }

  /* a question asked on the page */
  .ask { position: absolute; left: 50%; top: 22px; transform: translateX(-50%); width: max-content; max-width: min(720px, 90%); }

  /* a remote ComfyUI: the state, what can be done, no settings */
  .plain { position: relative; padding: max(16vh, 110px) var(--pad-right) 0 var(--pad-left); max-width: calc(640px + var(--pad-left)); }
  .plain .since { margin-top: 14px; }
  .remote { margin-top: 34px; font-size: var(--font-size-14); line-height: 1.7; color: var(--color-ink-muted); }
  .remote h3 { margin-bottom: 8px; font-size: var(--font-size-18); color: var(--color-ink); }
  .plain .acts .primary { padding: 12px 26px; }

  @media (max-width: 1400px) {
    h1 { font-size: var(--font-size-44); }
    .sec { font-size: var(--font-size-18); }
    .say code { font-size: var(--font-size-14); }
    .say { font-size: var(--font-size-18); line-height: 1.8; }
    .acts { font-size: var(--font-size-14); }
  }
  @media (max-height: 780px) {
    .top { top: 14px; }
    .runs { padding: 18px 0; }
    .say, .acts { margin-top: 3vh; }
    .ticks { height: 44px; }
  }
  @keyframes room { from { transform: translate3d(-2%, -1.5%, 0) scale(1); } to { transform: translate3d(2.5%, 2%, 0) scale(1.08); } }
  @keyframes lamp { 50% { opacity: .55; } }
  @keyframes open { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
`;var Bt=/(?:\u001b\]|\u009d)[\s\S]*?(?:\u0007|\u001b\\|\u009c|$)|(?:\u001b[PX^_]|\u0090|\u0098|\u009e|\u009f)[\s\S]*?(?:\u001b\\|\u009c|$)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[@-~]?/g,Gt=/^(?:\u001b\[|\u009b)[\d;]*m$/,jt=/[\u0000-\u0008\u000b\u000c\u000e-\u001a\u001c-\u001f\u007f-\u009a\u009c-\u009f]/g;function vt(o,e){return String(o??"").replace(/(?:\u001b\[|\u009b)[0-?]*[ -/]*$/,"").replace(Bt,t=>e&&Gt.test(t)?t:"").replace(/\r\n?/g,`
`).replace(jt,"")}var Kt=o=>vt(o,!1),Yt={error:"error",critical:"error",fatal:"error",warning:"warning",warn:"warning",info:"info",information:"info",debug:"debug",trace:"debug",success:"success",done:"success",ok:"success"},Qt=/\[(error|critical|fatal|warning|warn|info|information|debug|trace|success|done|ok)\]|(?:^|\s)(ERROR|CRITICAL|FATAL|WARNING|WARN|INFO|DEBUG|TRACE)\s*[:：]|^(ERROR|CRITICAL|FATAL|WARNING|WARN|INFO|DEBUG|TRACE)\b/i,Jt=/(?:^|\s|\])ℹ(?:️)?/,Xt=/\[(?:error|critical|fatal)\]|^(?:error|critical|fatal)\b|\b(?:error|critical|fatal)\s*[:：]|\b(?:[A-Z][A-Za-z]*(?:Error|Exception)|Traceback)\s*[:(]|\(IMPORT FAILED\)|\b(?:failed to|cannot|could not)\s+(?:import|load|start|initialize|connect)\b|\bexited with code\s+[1-9]\d*\b|^(?:오류|실패)\s*[:：]/i,Zt=/\[(?:warn|warning)\]|\b(?:warning|warn)\s*[:：]|^(?:warning|warn)\b|\b(?:\w*DeprecationWarning|\w*FutureWarning)\b|\b(?:is|are|has been|will be)\s+deprecated\b|^(?:경고)\s*[:：]/i,eo=/\[(?:debug|trace)\]|^(?:DEBUG|TRACE)\s*[:：]/i,to=/\[(?:info|information)\]|^INFO\b|(?:^|\s|\])ℹ(?:️)?/i,oo=/\[(?:done|success|ok)\]|\bsuccessfully\b|\b(?:startup tasks|security scan|installation|download)\b.*\bcompleted\b|\b(?:server (?:is )?ready|prompt executed in|to see the gui go to|exited with code 0)\b|^(?:완료|성공)\s*[:：]/i;function no(o,e=""){let t=Kt(o).trim();if(!t)return"";let n=t.match(Qt);return n?Yt[(n[1]||n[2]||n[3]).toLowerCase()]??"":Jt.test(t)?"info":Xt.test(t)?"error":Zt.test(t)?"warning":eo.test(t)?"debug":to.test(t)?"info":oo.test(t)?"success":e==="system"?"info":""}var ye=["","red","green","yellow","blue","magenta","cyan",""];function ro(o){let e=vt(o,!0),t=[{text:"",segments:[]}],n="",r=!1,a=0,d=s=>s.split(`
`).forEach((l,h)=>{h&&t.push({text:"",segments:[]});let p=t[t.length-1];p.text+=l,l&&p.segments.push({text:l,color:n,bold:r})});for(let s of e.matchAll(/(?:\u001b\[|\u009b)([\d;]*)m/g)){d(e.slice(a,s.index)),a=s.index+s[0].length;let l=s[1]?s[1].split(";").map(Number):[0];for(let h=0;h<l.length;h++){let p=l[h];if(p===0)n="",r=!1;else if(p===1)r=!0;else if(p===22)r=!1;else if(p===39)n="";else if(p>=30&&p<=37)n=ye[p-30];else if(p>=90&&p<=97)n=p===90?"muted":ye[p-90];else if(p===38||p===48){let u=l[++h];if(u===5){let g=l[++h];p===38&&(n=g===8?"muted":g>=0&&g<16?ye[g%8]:"")}else u===2&&(h+=3,p===38&&(n=""))}}}return d(e.slice(a)),t}function wt(o){let e=[],t=new Map;o.forEach((a,d)=>{let s=t.get(a.stream);(!s||a.stream==="system")&&(e.push(s={stream:a.stream,text:"",parts:[]}),a.stream!=="system"&&t.set(a.stream,s)),s.parts.push({entry:a,index:d,start:s.text.length}),s.text+=a.text});let n=e.flatMap(a=>{let d=[0,...Array.from(a.text.matchAll(/\r\n?|\n/g),l=>l.index+l[0].length)],s=0;return ro(a.text).flatMap((l,h,p)=>{if(h===p.length-1&&!l.text&&h>0)return[];for(;s+1<a.parts.length&&a.parts[s+1].start<=(d[h]||0);)s++;return[{entry:a.parts[s].entry,order:a.parts[s].index,line:l}]})}).sort((a,d)=>a.order-d.order),r=new Map;return n.map(({entry:a,line:d})=>{let s=r.get(a.seq)??0;return r.set(a.seq,s+1),{...a,text:d.text,segments:d.segments,level:no(d.text,a.stream),key:`${a.seq}:${s}`}})}var be=(o,{level:e,stream:t,query:n})=>(t==="all"||o.stream===t)&&(e==="all"||o.level===e)&&(!n||o.text.toLowerCase().includes(n.toLowerCase())),yt=({level:o,stream:e,query:t})=>o!=="all"||e!=="all"||!!t,xe=(o,e)=>o.filter(t=>t.level===e).length,bt=o=>o.map(e=>`[${e.at}] [${e.stream}] ${e.text}`).join(`
`);var $e=[["paths",/Adding extra search path/i,0],["python",/Security scan|^\*\* /,0],["device",/comfy_kitchen backend|Total VRAM|pytorch version/i,0],["comfy",/^(?:\[\w+\]\s*)?Python version|ComfyUI version/i,2],["nodes",/\[START\] ComfyUI-Manager|Import times for custom nodes|custom_nodes[\\/]/i,4],["server",/RAM pressure cache|Starting server|To see the GUI go to/i,1]],ie=["command",...$e.map(([o])=>o),"after"],ke=ie.length-1,q=o=>new Date(o).getTime();function xt(o,e){let t=new Map(ie.map(p=>[p,{kind:p,lines:[],offset:0,facts:{}}])),n=e?.readyAt?q(e.readyAt)+500:1/0,r=e?.startedAt?q(e.startedAt):o[0]?q(o[0].at):0,a=0;for(let p of o){if(a<ke&&q(p.at)>n&&(a=ke),a<ke)for(let g=a;g<$e.length;g++){let[,m,f]=$e[g];if(a>=f&&m.test(p.text)){a=g+1;break}}let u=t.get(ie[a]);u.lines.length||(u.offset=Math.max(0,(q(p.at)-r)/1e3)),u.lines.push(p)}let d=(p,u)=>{for(let g of p){let m=g.text.match(u);if(m)return m}return null},s=p=>t.get(p);s("paths").facts.count=s("paths").lines.filter(p=>/Adding extra search path/i.test(p.text)).length,s("python").facts.version=d(o,/Python version:\s*([\d.]+)/i)?.[1]||"";let l=d(o,/Total VRAM\s+(\d+)\s*MB/i),h=d(o,/Device:\s*\S+\s+(.+?)\s*(?::|$)/i);return s("device").facts={name:(h?.[1]||"").replace(/^NVIDIA\s+(?:GeForce\s+)?/i,""),gb:l?(Number(l[1])/1024).toFixed(1):""},s("comfy").facts.version=d(s("comfy").lines,/ComfyUI version:\s*([\w.+-]+)/i)?.[1]||"",s("nodes").facts.count=s("nodes").lines.filter(p=>/^\s*(?:\[\w+\]\s*)?\d+(?:\.\d+)?\s+seconds\b/i.test(p.text)).length,s("server").facts.port=d(o,/To see the GUI go to:\s*\S*?:(\d+)/i)?.[1]||"",s("server").facts.ready=!!e?.readyAt,ie.map(s).filter(p=>p.lines.length)}function kt({kind:o,facts:e}){return o==="command"?{key:"gCommand"}:o==="paths"?e.count?{key:"gPaths",values:{count:Number(e.count)}}:{key:"gPathsPlain"}:o==="python"?{key:"gPython",values:{version:String(e.version)}}:o==="device"?e.name?{key:"gDevice",values:{name:String(e.name)+(e.gb?` · ${String(e.gb)}GB`:"")}}:{key:"gDevicePlain"}:o==="comfy"?{key:"gComfy",values:{version:String(e.version)}}:o==="nodes"?e.count?{key:"gNodes",values:{count:Number(e.count)}}:{key:"gNodesPlain"}:o==="server"?e.ready&&e.port?{key:"gServer",values:{port:String(e.port)}}:{key:"gServerPlain"}:{key:"gAfter"}}var io=2600,ao=400,so=3,_=(o,e)=>o?Math.max(0,(new Date(e??o).getTime()-new Date(o).getTime())/1e3):0,W=o=>!!(o.url&&!o.root);function lo(o){let e=o.filter(t=>t.readyAt&&t.startedAt).slice(0,9).map(t=>_(t.startedAt,t.readyAt)).sort((t,n)=>t-n);return e.length?Math.max(3,e[Math.floor(e.length/2)]):12}function ae({runtime:o,options:e,engine:t,onAt:n,now:r}){if(!o.loaded||!e.options)return"loading";let{state:a,owned:d}=o.runtime;return a==="stopping"?"stopping":t==="ready"?d?n!==null&&r-n<io?"justOn":"on":"elsewhere":t==="starting"||["starting","starting-slow","running"].includes(a)?d?a==="starting-slow"?"slow":"starting":"startingElsewhere":t==="failed"?"failed":a==="interrupted"?"interrupted":"off"}var co={loading:"status_loading",off:"headOff",interrupted:"headInterrupted",elsewhere:"headElsewhere",starting:"headStarting",startingElsewhere:"headStarting",slow:"headStarting",justOn:"headJustOn",on:"headOn",stopping:"headStopping",failed:"headFailed"};function po(o,e,t,n,r,a){let d=(l,h=!1,p=!1)=>({id:l,primary:h,disabled:r||p}),s=d("saveAs",!1,!a);return e&&(o==="on"||o==="justOn")?t?[d("applyRestart",!0),d("revert"),s]:[d("restart"),d("stop"),...n?[s]:[]]:e&&(o==="starting"||o==="slow")?[d("stop")]:o==="stopping"||o==="elsewhere"||o==="startingElsewhere"?[]:[d(n?"startOnce":"start",!0,!a),...n?[d("revert"),s]:[]]}function uo(o,e,t){let n=e.options.options,r=e.draft[o],a=oe(n),d=s=>o==="attention"&&s==="sage"&&a?"sage2":o==="previewMethod"?`preview_${s}`:s;return{value:r,label:d(r),changed:t,options:dt(o,n).map(s=>({id:s.id,label:d(s.id),disabled:!s.available,note:s.available?"":a&&o==="attention"&&s.id==="sage"&&s.flagSupported===!0&&s.dependencyReady===!1?"sageSetupRequired":"unsupported"})),help:ho(o,e.draft,n)}}function ho(o,e,t){let n=e.advancedArguments||"",r=t?.capabilities,a=[];if(o==="memory"){let d=["conserve_vram","dynamic_off"].includes(e.memory)||/(?:^|\s)--disable-dynamic-vram(?:\s|=|$)/.test(n),s=e.memory==="cpu"?"memoryCpuHelp":d?"memoryConserveHelp":["automatic","normal_vram"].includes(e.memory)?"memoryVideoHelp":["high_vram","gpu_only"].includes(e.memory)?"memoryResidentHelp":"";s&&a.push({key:s})}if(o==="previewMethod"&&a.push({key:/(?:^|\s)--preview-method(?:\s|=|$)/.test(n)?"previewAdvancedHelp":e.previewMethod==="taesd"?"previewTinyHelp":e.previewMethod==="default"?"previewDefaultHelp":"previewHelp"}),o==="attention"&&oe(t)&&r?.attention?.find(d=>d.id==="sage")?.flagSupported===!0){let d=r.attention.find(h=>h.id==="sage"),s=r.accelerators?.sage,l=d?.dependencyReady===!0&&s?.status==="ready"?"sageReadyHelp":["queued","running"].includes(s?.status??"")?"sagePreparingHelp":s?.status==="failed"?"sageFailedHelp":s?.status==="unsupported"?"sageUnsupportedHelp":"sageSetupHelp";a.push({key:l,values:{version:s?.version||"2"}})}return(o==="attention"||o==="manager"||r?.known===!1)&&a.push({key:r?.known===!1?"unknownCatalog":oe(t)?"managedCapabilityHelp":"capabilityHelp"}),a}function mo(o,e){let t=e.runtime.runtime,n=e.runtime.history.find(a=>a.startedAt),r=n?.startedAt?[{key:"sinceOff",values:{at:n.startedAt}}]:[];return(o==="on"||o==="justOn")&&t.startedAt?[{key:"sinceOn",values:{clock:t.startedAt,duration:_(t.startedAt,e.now)}},...t.readyAt?[{key:"tookReady",values:{seconds:_(t.startedAt,t.readyAt).toFixed(1)}}]:[]]:o==="failed"?[...t.exitCode!=null?[{key:"exitLine",values:{code:t.exitCode}}]:[],...r]:o==="elsewhere"?[{key:"unowned"}]:o==="off"||o==="interrupted"?r.length?r:[{key:"neverStarted"}]:o==="loading"?[{key:"loading"}]:[]}function go(o,e){let t=o.system?.system??{},n="";try{n=new URL(o.url??"").port}catch{}return{comfy:t.comfyui_version||"",python:(t.python_version||"").split(/\s+/)[0],torch:t.pytorch_version||"",pid:e??null,port:n}}function fo(o,e){let{runtime:t,log:n}=e,r=t.viewRunId,a=t.logs.runId,d=a?t.history.find(m=>m.id===a)??(t.runtime.id===a?t.runtime:null):null,s=(o==="starting"||o==="slow")&&!r,l=wt(t.logs.entries),h=yt(n),p=l.filter(m=>be(m,n)),u=xt(l,d),g=u.map((m,f)=>{let v=h?m.lines.filter(A=>be(A,n)):m.lines,S=n.allOpen||n.open.has(m.kind),E=h||S,b=E?Math.max(0,v.length-ao):0,G=f===u.length-1;return{kind:m.kind,title:kt(m),offset:m.offset,count:m.lines.length,state:s&&G?"live":o==="failed"&&!r&&G?"bad":"",open:E,hidden:E?b:0,lines:v.slice(b).map(A=>({line:A,nodeLink:(A.level==="warning"||A.level==="error")&&/custom.nodes?|IMPORT FAILED|No module named/i.test(A.text)})),pinned:E?[]:v.filter(A=>A.level==="warning"||A.level==="error").slice(-so).map(A=>A.key)}}).filter(m=>m.count&&(!h||m.lines.length));return{groups:g,follow:s,showExpandAll:!h&&g.length>0&&!["starting","slow","stopping"].includes(o),allOpen:n.allOpen,empty:g.length?null:{key:l.length?"noMatches":s?"starting":"noLogs"},counts:{warning:xe(l,"warning"),error:xe(l,"error")},copy:bt(p),canCopy:!!a,download:a?{href:Ge(e.environment.id,a),name:`comfy-${a}.log`,path:t.detail?.logPath??""}:null}}var $t=(o,e,t)=>_(o.startedAt,e?t:o.finishedAt||o.readyAt||o.startedAt),Ct=(o,e)=>o.id===e.id&&e.owned&&["running","starting","starting-slow","stopping"].includes(e.state);function Ce(o,e,t){let n=Ct(o,e);return[{key:"runAt",values:{at:o.startedAt??""}},n?{key:"onNow"}:{key:"ranFor",values:{duration:$t(o,!1,t)}},o.readyAt?{key:"tookReady",values:{seconds:_(o.startedAt,o.readyAt).toFixed(1)}}:{key:n?"headStarting":"neverReady"},...["interrupted","failed"].includes(o.state)?[{key:o.state}]:[],...o.exitCode?[{key:"exitLine",values:{code:o.exitCode}}]:[],...o.presetName?[{key:"runPreset",values:{name:o.presetName}}]:[]]}function vo(o){let{runtime:e,now:t}=o,n=o.runtime.history.filter(s=>s.startedAt).reverse(),r="",a=n.map(s=>{let l=new Date(s.startedAt).toDateString(),h=r!==""&&l!==r;r=l;let p=Ct(s,e.runtime),u=$t(s,p,t);return{id:s.id??"",startedAt:s.startedAt,current:p,dayStart:h,interrupted:s.state==="interrupted",failed:s.state==="failed",notReady:!s.readyAt,selected:e.viewRunId===s.id,height:.14+.86*Math.min(1,Math.log10(u+1)/4.6)}}),d=e.viewRunId?n.find(s=>s.id===e.viewRunId):void 0;return{marks:a,info:d?Ce(d,e.runtime,t):e.history.length?[{key:"runsInfo",values:{count:e.history.length}}]:e.loaded?[{key:"noHistory"}]:[],viewing:d?.startedAt?{key:"runOf",values:{at:d.startedAt}}:e.viewRunId?{key:"runOf",values:{at:""}}:null}}function At(o){let{environment:e,runtime:t,options:n,draft:r,busy:a,engine:d}=o;if(W(e))return{mode:"remote",returnTo:o.returnTo||null,name:e.name?{text:e.name}:{key:"title"},engine:d,url:e.url??"",tokenSaved:!!e.hasToken};let s=n.options,l=ae(o),h=t.runtime,p=l!=="loading",u=h.owned?t.detail?.config:void 0,g=ge(r,s,u),m=te(r,s),f=h.owned&&(l==="starting"||l==="slow")?_(h.startedAt,o.now):null,v=R(s),S=(...b)=>b.some(G=>g.includes(G)),E=[...l==="elsewhere"||l==="startingElsewhere"?[{tone:"info",phrase:{key:"elsewhereHelp"}}]:[],...h.state==="starting-slow"?[{tone:"info",phrase:{key:"slowHelp"}}]:[],...t.detail?.error?[{tone:"error",phrase:{key:"runError",values:{message:t.detail.error}}}]:[],...t.detail?.logError?[{tone:"error",phrase:{key:"logError",values:{message:t.detail.logError}}}]:[],...t.error?[{tone:"error",phrase:{key:"readError",values:{message:t.error.message}}}]:[],...n.error?[{tone:"error",phrase:{key:"readError",values:{message:n.error.message}}}]:[]];return{mode:"local",power:l,returnTo:o.returnTo||null,headline:{key:co[l],...f!==null?{values:{seconds:f.toFixed(1)}}:{}},heat:f!==null?Math.min(1,f/lo(t.history)):0,subline:mo(l,o),versions:l==="on"||l==="justOn"?go(e,h.pid):null,notices:E,buttons:po(l,h.owned,g.length,m,a,p),note:h.owned&&g.length?{key:"changeNote",values:{count:g.length}}:m?{key:"unsaved"}:null,sentence:p&&s?{preset:v&&!v.builtin?{text:v.name}:{key:"defaults"},choices:Object.fromEntries(at.map(b=>[b,uo(b,o,S(b))])),folders:{count:ct(r,s,e.root).length,changed:S("extraModelPathsConfigs","modelsDirectory")},advanced:{text:r.advancedArguments,changed:S("advancedArguments","disableSmartMemory","outputDirectory")},startWithApp:s.startWithApp,presets:s.presets.map(b=>({id:b.id,label:b.builtin?{key:"defaults"}:{text:b.name},current:b.id===s.selectedPresetId,isDefault:b.id===s.defaultPresetId}))}:null,log:fo(l,o),runs:vo(o)}}var wo=(o,e)=>e==="ready"?"connected":e==="unknown"?o.connection||"unchecked":"disconnected";function yo(o){let e=o.migration,t=o.environments.filter(d=>d.id!==o.currentId&&d.root);if(!t.length)return null;let n=t.some(d=>d.id===e.source)?e.source:t[0].id,r=e.result,a=r?.modelPaths;return{open:e.open,busy:e.busy,source:n,sources:t.map(d=>({id:d.id,name:d.name,chosen:d.id===n})),warnings:e.review?.warnings??[],items:e.review?e.review.items.map(d=>({id:d.id,name:d.name,kind:`importKind_${d.kind}`,checked:e.selected.has(d.id),mode:d.kind==="models"?e.copy.has(d.id)?"copy":"link":null})):null,canApply:!e.busy&&e.selected.size>0,result:r?{title:r.status==="complete"?"importComplete":"importPartial",lines:[...a?.status==="complete"?[{key:a.restartRequired?"importRestartNeeded":"importModelsConnected"}]:[],...a?.error?[{text:a.error}]:[],...(a?.skipped??[]).map(d=>({text:`${d.path??""}: ${d.reason??""}`})),...r.items.filter(d=>d.error||d.setupNeeded).map(d=>({text:d.error||d.setupNeeded}))]}:null}}function Lt(o){let e=o.environments.find(t=>t.id===o.currentId)??null;return{cards:o.environments.map(t=>({id:t.id,name:t.name,current:t.id===o.currentId,kind:t.ownership==="internal"?"builtIn":t.root?"localEnvironment":"remoteEnvironment",isDefault:!!t.defaultForNewWork,connection:wo(t,o.heard(t.id)),where:t.root||t.url||""})),details:e?{id:e.id,name:e.name,facts:[["factRoot",e.root],["factPython",e.python],["factAddress",e.url]].filter(([,t])=>t).map(([t,n])=>({key:t,value:n})),setDefault:!e.defaultForNewWork,builtin:o.builtinStatus?`builtin_${o.builtinStatus}`:null,migration:yo(o)}:null}}var bo=o=>o.map(e=>/\s|"/.test(e)?JSON.stringify(e):e).join(" "),xo=o=>o.folders?.length?o.folders:o.folder?[o.folder]:[];function ko(o){let e=new Map;for(let t of o){let n=t.replace(/[\\/]+$/,""),r=Math.max(n.lastIndexOf("\\"),n.lastIndexOf("/")),a=r>2?n.slice(0,r):"",d=r>2?n.slice(r+1):n;e.set(a,[...e.get(a)??[],[d,t]])}return[...e].map(([t,n])=>c`<div class="shelf">${t?c`<span class="shelf-root">${t}</span>`:""}
    <span class="kinds">${n.map(([r,a])=>c`<code title=${a}>${r}</code>`)}</span></div>`)}var Ae=class extends x{static properties={panel:{},screen:{attribute:!1},tick:{attribute:!1},draft:{attribute:!1},options:{attribute:!1},busy:{type:Boolean},notice:{},error:{},presetName:{state:!0},scriptPath:{state:!0},preview:{state:!0},picking:{state:!0}};#e=void 0;constructor(){super(),this.panel="paths",this.tick=0,this.options=null,this.busy=!1,this.notice="",this.error="",this.presetName="",this.scriptPath="",this.preview=null,this.picking=!1}static styles=[k,$,y`
    :host { font-size: var(--font-size-14); line-height: 1.7; color: var(--color-ink-muted); }
    p { margin: var(--spacing-8) 0; overflow-wrap: break-word; word-break: keep-all; }
    h3 { margin: 0 0 var(--spacing-8); font-size: var(--font-size-13); font-weight: var(--weight-regular); color: var(--color-ink-subtle); }
    code, pre { font: var(--font-size-13) var(--font-family-mono); line-height: 1.7; color: var(--color-ink); overflow-wrap: anywhere; white-space: pre-wrap; }
    small { font-size: var(--font-size-12); color: var(--color-ink-subtle); }
    .notice { margin: var(--spacing-8) 0 20px; color: var(--color-success); }
    .error { margin: 0 0 18px; color: var(--color-danger); }
    .warning { color: var(--color-progress); font-weight: var(--weight-medium); }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 30px; margin: 22px 0 6px; }
    .word { color: var(--color-ink); }
    .word.danger { color: var(--color-danger); }

    /* model folders: sections one under another */
    section.folders { padding-top: 26px; }
    section.folders:first-child { padding-top: 0; }
    .default-path { display: block; font-size: var(--font-size-16); line-height: 1.5; }
    ul { list-style: none; margin: 18px 0 6px; padding: 0; display: grid; gap: 22px; }
    li { display: flex; justify-content: space-between; align-items: baseline; gap: 30px; }
    .link { display: grid; gap: 6px; min-width: 0; flex: 1; }
    .shelf { display: grid; gap: 2px; }
    .shelf + .shelf { margin-top: 10px; }
    .shelf-root { font: var(--font-size-14) var(--font-family-mono); line-height: 1.5; color: var(--color-ink); overflow-wrap: anywhere; }
    .kinds { display: flex; flex-wrap: wrap; gap: 2px 14px; }
    .kinds code { color: var(--color-info); opacity: .8; }
    details.fold { margin-top: 14px; }
    details.fold > summary { font-size: var(--font-size-13); }
    details.fold > :not(summary) { margin-top: var(--spacing-12); }

    /* advanced */
    section.box { display: grid; gap: var(--spacing-12); padding-top: 26px; }
    section.box:first-child { padding-top: 0; }
    .switch { color: var(--color-ink); }
    .review { margin-top: 18px; }
    .review pre { margin: 0; font-size: var(--font-size-14); line-height: 1.75; }
    .review p { margin: 12px 0 0; }

    /* presets: names, not tiles */
    .presets { margin: 0 0 26px; }
    .preset { display: flex; align-items: baseline; gap: 14px; padding: 9px 0; text-align: start; }
    .preset::before { content: ''; flex: none; align-self: center; width: 8px; height: 8px; border-radius: 50%; background: var(--color-line-strong); }
    .preset b { font-size: var(--font-size-22); font-weight: var(--weight-medium); letter-spacing: -.02em; color: var(--color-ink-muted); overflow-wrap: anywhere; transition: color var(--duration-fast); }
    .preset:hover b, .preset[aria-pressed=true] b { color: var(--color-ink); }
    .preset[aria-pressed=true]::before { background: var(--color-accent); filter: drop-shadow(0 0 6px var(--color-accent)); }
    awiw-question { margin: 14px 0; }
  `];willUpdate(e){let t=R(this.options);(e.has("panel")||t?.id!==this.#e)&&(this.#e=t?.id,this.presetName=t&&!t.builtin?t.name:"",this.preview=null),e.has("draft")&&e.get("draft")&&(this.preview=null)}render(){return c`${this.notice?c`<p class="notice" role="status">${this.notice}</p>`:""}${this.error?c`<p class="error" role="alert">${this.error}</p>`:""}
      ${this.panel==="paths"?this.#t():this.panel==="advanced"?this.#l():this.#c()}`}get#o(){let e=this.screen.environmentRoot.replace(/[\\/]+$/,"");return t=>this.screen.folderChooser({...t,initialPath:t.initialPath||(e?`${e}/${t.title===i("outputDirectory")?"output":"models"}`:"")})}#t(){let e=this.draft,t=this.options,n=this.screen.environmentRoot,r=fe(t,n),a=t?.modelPaths.automaticConfigs??[],d=ne(e,t),s=(l,h)=>{let p=xo(l),u=l.categories??[],g=[i(h?"automaticModelConfig":l.managed?"managedModelConfig":"externalModelConfig"),...u.length?[i("modelCategoryCount",{count:u.length})]:[]].join(" · ");return c`<li><div class="link">${ko(p.length?p:[l.path])}
          <small>${g}${l.exists===!1?c` · <b class="warning">${i("missingModelConfig")}</b>`:l.readable===!1?` · ${i("unreadModelConfig")}`:""}</small></div>
        ${h?"":c`<button type="button" class="word danger" ?disabled=${this.busy} aria-label=${`${i("unlinkModelFolder")}: ${p.join(", ")||l.path}`}
          @click=${()=>this.#n(l.path)}>${i("unlinkModelFolder")}</button>`}</li>`};return c`<section class="folders"><h3>${i("defaultModelsDirectory")}</h3><code class="default-path">${r||i("installationDefault")}</code>
        <details class="fold" ?open=${!!e.modelsDirectory}><summary>${i("overrideModelsDirectory")}</summary><p>${i("modelsOverrideHelp")}</p>
          <awiw-folder-field .value=${e.modelsDirectory} label=${i("modelsDirectory")} placeholder=${r} browse-label=${i("browse")}
            pick-title=${i("modelsDirectory")} .choose=${this.#o} @awiw-input=${l=>this.screen.setDraft({modelsDirectory:l.detail.value})}></awiw-folder-field>
          ${e.modelsDirectory?c`<p class="warning">${i("modelsOverrideActive")}</p><div class="actions">
            <button type="button" class="word" ?disabled=${this.busy} @click=${this.#r}>${i("useDefaultModels")}</button>
            <button type="button" class="word" ?disabled=${this.busy} @click=${()=>this.#s(e.modelsDirectory,!0)}>${i("convertToAdditional")}</button></div>`:""}
        </details></section>
      <section class="folders"><h3>${i("additionalModels")}</h3><p>${i("additionalModelsHelp")}</p>
        ${a.length||d.length?c`<ul>${a.map(l=>s(l,!0))}${d.map(l=>s(l,!1))}</ul>`:c`<p>${i("noAdditionalModels")}</p>`}
        ${a.length?c`<p>${i("automaticModelConfigHelp")}</p>`:""}
        <div class="actions"><button type="button" class="primary" ?disabled=${this.busy||this.picking} @click=${this.#i}>${i("addModelFolder")}</button></div>
        <p>${i("modelPathsPending")}</p>
        <details class="fold"><summary>${i("advancedModelYaml")}</summary><label class="field"><span>${i("extraModelPathsConfigs")}</span>
          <textarea rows="3" spellcheck="false" .value=${e.extraModelPathsConfigs.join(`
`)}
            @change=${l=>this.screen.setDraft({extraModelPathsConfigs:l.target.value.split(/\r?\n/).map(h=>h.trim()).filter(Boolean)})}></textarea>
          <small>${i("yamlHelp")}</small></label></details></section>`}#n(e){this.screen.setDraft({extraModelPathsConfigs:this.draft.extraModelPathsConfigs.filter(t=>!V(t,e))}),this.screen.setNotice(i("modelFolderUnlinked"))}#r(){this.screen.setDraft({modelsDirectory:""}),this.screen.setNotice(i("defaultModelsRestored"))}async#i(){if(!this.picking){this.picking=!0;try{let e=await this.#o({title:i("modelRoot"),initialPath:"",signal:this.screen.signal});e&&await this.#s(e,!1)}catch(e){this.screen.act(()=>Promise.reject(e))}finally{this.picking=!1}}}#s(e,t){return this.screen.act(async()=>{let n=this.screen.environmentId,r=pt(e,this.draft,this.options);if(!r){let a=await De(n,e);if(!a?.path)throw new Error(i("modelFolderFailed"));let d=this.options;d.modelPaths={...d.modelPaths,configs:[...(d.modelPaths.configs??[]).filter(s=>!V(s.path,a.path)),{managed:!0,folder:e,folders:[e],...a}]},this.screen.setDraft({extraModelPathsConfigs:[...new Set([...this.draft.extraModelPathsConfigs,a.path])]})}t&&this.screen.setDraft({modelsDirectory:""}),this.screen.setNotice(i(t?"modelFolderConverted":r?"modelFolderAlreadyLinked":"modelFolderAdded"))})}#l(){let e=this.draft,t=this.options?.capabilities.flags.includes("--disable-smart-memory");return c`<section class="box"><label class="field"><span>${i("advancedArguments")}</span>
          <input .value=${e.advancedArguments} placeholder="--reserve-vram 2" spellcheck="false"
            @input=${n=>this.screen.setDraft({advancedArguments:n.target.value})}></label>
        <p>${i("advancedHelp")}</p><p>${i("headroomHelp")}</p>
        <label class="switch"><input type="checkbox" .checked=${e.disableSmartMemory} ?disabled=${!t}
          @change=${n=>this.screen.setDraft({disableSmartMemory:n.target.checked})}><span>${i("smartMemory")}</span></label></section>
      <section class="box">
        <awiw-folder-field .value=${e.outputDirectory} label=${i("outputDirectory")} browse-label=${i("browse")} pick-title=${i("outputDirectory")}
          .choose=${this.#o} @awiw-input=${n=>this.screen.setDraft({outputDirectory:n.detail.value})}></awiw-folder-field>
        <awiw-folder-field .value=${this.scriptPath} label=${i("scriptPath")} @awiw-input=${n=>{this.scriptPath=n.detail.value}}
          @awiw-submit=${this.#a}></awiw-folder-field>
        <div class="actions"><button type="button" class="word" ?disabled=${this.busy||!this.scriptPath} @click=${this.#a}>${i("importScript")}</button></div>
        <p>${i("scriptHelp")}</p></section>
      <section class="box"><div class="actions"><button type="button" class="word" ?disabled=${this.busy} @click=${this.#d}>${i("preview")}</button></div>
        ${this.preview?c`<div class="review" aria-label=${i("review")}><h3>${i("review")}</h3><pre>${bo(this.preview.command)}</pre>
          ${this.preview.warnings.map(n=>c`<p>${ht(n)}</p>`)}
          <div class="actions"><button type="button" class="quiet" @click=${()=>{this.preview=null}}>${i("close")}</button></div></div>`:""}</section>`}#d=()=>this.screen.act(async()=>{let e=structuredClone(this.draft),t=await Q(this.screen.environmentId,e);JSON.stringify(e)===JSON.stringify(this.draft)&&(this.preview=t)});#a=()=>this.screen.act(async()=>{let e=await Ue(this.screen.environmentId,this.scriptPath);this.screen.setDraft(e.config),await this.updateComplete,this.preview=e,this.screen.setNotice(i("imported"))});#c(){let e=this.options;if(!e)return"";let t=R(e),n=!!t?.builtin,r=t?.id===e.defaultPresetId;return c`<div class="presets">${e.presets.map(a=>c`<button type="button" class="preset" aria-pressed=${a.id===e.selectedPresetId?"true":"false"}
        @click=${()=>{this.screen.choosePreset(a.id,this.#p)}}><b>${a.builtin?i("defaults"):a.name}</b>
        ${a.id===e.defaultPresetId?c`<small>${i("default")}</small>`:""}</button>`)}</div>
      <label class="field"><span>${i("presetName")}</span><input .value=${this.presetName} spellcheck="false" autofocus
        @input=${a=>{this.presetName=a.target.value}}></label>
      <div class="actions">
        <button type="button" class="primary" ?disabled=${this.busy} @click=${()=>this.#u("save-as")}>${i("saveAs")}</button>
        <button type="button" class="word" ?disabled=${this.busy||n} @click=${()=>this.#u("update")}>${i("overwritePreset")}</button>
        <button type="button" class="word" ?disabled=${this.busy||r} @click=${()=>this.#u("default")}>${i("setDefault")}</button>
        <button type="button" class="word danger" ?disabled=${this.busy||n} @click=${this.#h}>${i("delete")}</button></div>
      <awiw-question no-label=${i("keep")}></awiw-question>
      <p>${i(n?"builtinHint":"defaultHint")}</p>`}get#p(){return this.renderRoot.querySelector("awiw-question")}#h=async()=>{await this.screen.ask(i("deleteQuestion"),i("delete"),this.#p)&&await this.#u("delete")};#u(e){return this.screen.act(async()=>{let t=this.options.selectedPresetId,n=await z(this.screen.environmentId,e==="default"||e==="delete"?{action:e,id:t}:{action:"save",...e==="update"?{id:t}:{},name:this.presetName,config:this.draft});this.screen.useOptions(n),this.screen.context.toast(i(e==="delete"?"presetRemoved":e==="default"?"presetDefaultSet":"saved"),{kind:"success"})},!0)}};customElements.define("awiw-launcher-window",Ae);var $o=["all","stdout","stderr","system"],Le=o=>"text"in o?o.text:i(o.key),Me=o=>o.map(O).join(" · ");for(let o of["--glow-1","--glow-2","--glow-3","--state","--state-ink"])try{CSS.registerProperty({name:o,syntax:"<color>",inherits:!0,initialValue:"transparent"})}catch{}var B=class extends x{static properties={context:{attribute:!1},power:{reflect:!0},runtime:{state:!0},launch:{state:!0},draft:{state:!0},busy:{state:!0},filter:{state:!0},openGroups:{state:!0},allOpen:{state:!0},onAt:{state:!0},now:{state:!0},panel:{state:!0},notice:{state:!0},error:{state:!0},pointed:{state:!0},shellTick:{state:!0},migration:{state:!0},boardOpen:{state:!0}};#e="";#o=[];#t;#n;#r="";#i="";#s=!1;#l=document.createElement("div");#d=new AbortController;constructor(){super(),this.power="none",this.busy=!1,this.allOpen=!1,this.onAt=null,this.now=Date.now(),this.panel="",this.notice="",this.error="",this.pointed="",this.shellTick=0,this.boardOpen=!1,this.openGroups=new Set,this.migration={open:!1,source:"",review:null,selected:new Set,copy:new Set,result:null,busy:!1},this.filter={level:"all",stream:"all",query:""},this.draft=U(),this.runtime=H("").get(),this.launch={options:null,error:null},this.#l.slot="windows"}static styles=[k,$,ft,mt];get#a(){return this.context.environment()}connectedCallback(){super.connectedCallback(),this.append(this.#l);let e=this.#a;if(this.#e=e?.id??"",this.#d=new AbortController,!e||W(e))return;let t=H(this.#e),n=F(this.#e);this.#o=[t.subscribe(r=>this.#c(r)),n.subscribe(r=>this.#p(r))],this.runtime=t.get(),this.#p(n.get())}disconnectedCallback(){super.disconnectedCallback();for(let e of this.#o)e();this.#o=[],this.#d.abort(),clearInterval(this.#t),this.#t=void 0,clearTimeout(this.#n),this.#n=void 0,se("",this.#l)}refreshEnvironment(){this.shellTick++}#c(e){this.now=Date.now(),this.runtime=e;let t=e.runtime.state;e.loaded&&t!==this.#i&&(this.#i=t,this.context.runtimeChanged(t))}#p(e){this.launch=e,e.options&&!this.#s&&(this.#s=!0,this.draft=U(e.options.config))}willUpdate(){let e=this.#a;if(!e){this.power="none";return}if(W(e)){this.power="remote";return}let t=ae({runtime:this.runtime,options:this.launch,engine:this.context.engine(),onAt:this.onAt,now:this.now});(this.#r==="starting"||this.#r==="slow")&&(t==="on"||t==="justOn")&&this.onAt===null&&(this.onAt=this.now,clearTimeout(this.#n),this.#n=setTimeout(()=>{this.now=Date.now()},2700)),(t==="starting"||t==="slow")&&this.#r!=="starting"&&this.#r!=="slow"&&(this.onAt=null,this.allOpen=!1,this.openGroups=new Set);let n=t==="starting"||t==="slow";n&&!this.#t&&(this.#t=setInterval(()=>{document.hidden||(this.now=Date.now())},100)),!n&&this.#t&&(clearInterval(this.#t),this.#t=void 0),this.power=ae({runtime:this.runtime,options:this.launch,engine:this.context.engine(),onAt:this.onAt,now:this.now})}#h(){return At({environment:this.#a,engine:this.context.engine(),runtime:this.runtime,options:this.launch,draft:this.draft,busy:this.busy,log:{...this.filter,open:this.openGroups,allOpen:this.allOpen},onAt:this.onAt,now:this.now,returnTo:this.context.returnTo?.href??""})}render(){let e=this.#a,t=c`<div class="ask"><awiw-question no-label=${i("keep")}></awiw-question></div><slot name="windows"></slot>`;if(!e)return"";let n=this.#h();return n.mode==="remote"?c`<div class="room"></div><div class="grain"></div>${this.#u()}<div class="plain">
        <h1>${Le(n.name)}</h1>
        <p class="since">${i("remoteLine",{state:i(`engine_${n.engine}`),url:n.url})}</p>
        <div class="remote"><h3>${i("remoteTitle")}</h3><p>${i("remoteHelp")}</p><p>${i(n.tokenSaved?"remoteTokenSaved":"remoteNoToken")}</p></div>
        <div class="acts"><button type="button" class="primary" @click=${()=>this.context.editRegistration()}>${i("remoteEdit")}</button></div>
      </div>${t}`:c`<div class="room" style="--heat:${n.heat||1}"></div><div class="grain"></div>
      <div class="page">
        <div class="left">${this.#v(n)}${this.#w(n)}${this.#b(n)}</div>
        <div class="right">${this.#x(n)}</div>
        ${this.#C(n)}
      </div>
      ${this.#u()}${t}`}#u(){let e=this.#a,t=this.context.returnTo;return c`<div class="top">
      <button type="button" class="word env" popovertarget="board" aria-expanded=${this.boardOpen?"true":"false"} title=${e.root||e.url||""}>${e.name||i("title")}</button>
      <div id="board" class="board" popover="auto" @toggle=${n=>{this.boardOpen=n.newState==="open"}}>${gt(this.#f(),{select:n=>this.context.select(n),newInstallation:()=>this.leave(()=>this.context.newInstallation()),addEnvironment:()=>this.leave(()=>this.context.addEnvironment()),details:n=>this.openWindow("environment",n)})}</div>
      <span class="top-side">
        ${t?c`<a class="return" href=${t.href}>${t.label}</a>`:""}
        <button type="button" class="word" ?disabled=${this.busy} @click=${this.#S}>${i("recheck")}</button>
        <button type="button" class="word" @click=${()=>this.context.navigate("comfy","workspace")}>${i("workspace")} ↗</button>
      </span></div>`}#f(){let e=this.context;return Lt({environments:e.environments(),heard:t=>e.engineHeard(t),currentId:this.#e,builtinStatus:e.builtinStatus(),migration:this.migration})}#v(e){let t=e.headline.values?.seconds,n=e.versions?[e.versions.comfy&&`ComfyUI ${e.versions.comfy}`,e.versions.python&&`Python ${e.versions.python}`,e.versions.torch&&`PyTorch ${e.versions.torch}`,e.versions.pid&&`PID ${e.versions.pid}`,e.versions.port].filter(Boolean).join(" · "):"",r=[...e.notices,...this.error&&!this.panel?[{tone:"error",phrase:{key:"runError",values:{message:this.error}}}]:[]];return c`<h1 role="status" title=${i(e.power==="loading"?"status_loading":this.runtime.runtime.state||"stopped")}>${i(e.headline.key)}${t!==void 0?c`<span class="sec">${i("seconds",{seconds:t})}</span>`:""}</h1>
      <p class="since">${Me(e.subline)}</p>
      <p class="facts" title=${this.#a?.root||""}>${n}</p>
      ${r.map(a=>c`<p class=${a.tone==="error"?"error":"notice"} role=${a.tone==="error"?"alert":"status"}>${O(a.phrase)}</p>`)}`}#w(e){let t=e.sentence;if(!t)return c`<p class="say"></p>`;let n=u=>{let g=t.choices[u];return c`<awiw-word-menu .value=${g.value} .label=${i(g.label)} ?changed=${g.changed} ?disabled=${this.busy}
          .options=${g.options.map(m=>({id:m.id,label:i(m.label),disabled:m.disabled,note:m.note?i(m.note):""}))}
          @awiw-pick=${m=>this.#g({[u]:m.detail.value})}>
        ${g.help.length?c`<hr slot="help">${g.help.map(m=>c`<p slot="help">${O(m)}</p>`)}`:""}</awiw-word-menu>`},r=c`<awiw-word-menu .value=${this.launch.options?.selectedPresetId??""} .label=${Le(t.preset)} ?disabled=${this.busy}
        .options=${t.presets.map(u=>({id:u.id,label:Le(u.label),note:u.isDefault?i("default"):""}))}
        @awiw-pick=${u=>{this.choosePreset(u.detail.value)}}>
      <hr slot="footer"><button slot="footer" type="button" class="manage" @click=${u=>this.#y(u)}>${i("presetActions")}</button>
      <p slot="footer">${i("presetSheetHelp")}</p></awiw-word-menu>`,a=(u,g,m)=>c`<button type="button" class=${g?"word changed":"word"} ?disabled=${this.busy} @click=${m}>${u}</button>`,d={preset:r,memory:n("memory"),attention:n("attention"),previewMethod:n("previewMethod"),manager:n("manager"),folders:a(i("foldersWord",{count:t.folders.count}),t.folders.changed,()=>this.openWindow("paths")),advanced:a(c`<code>${t.advanced.text||i("noArgs")}</code>`,t.advanced.changed,()=>this.openWindow("advanced")),auto:a(i(t.startWithApp?"autoOn":"autoOff"),!1,()=>{this.#m(async()=>{await z(this.#e,{action:"startWithApp",value:!t.startWithApp}),this.context.toast(i(t.startWithApp?"startWithAppOff":"startWithAppOn"),{kind:"success"})})})},s=[],l=i("say"),h=/\{(\w+)\}([,.!?…]?)/g,p=0;for(let u of l.matchAll(h)){s.push(l.slice(p,u.index));let g=d[u[1]]??u[0];s.push(u[2]?c`<span class="nb">${g}${u[2]}</span>`:g),p=u.index+u[0].length}return s.push(l.slice(p)),c`<p class="say">${s}</p>`}#y(e){e.target.closest("awiw-word-menu")?.close(),this.openWindow("presets")}#b(e){let t={start:"start",startOnce:"startOnce",restart:"restart",applyRestart:"applyRestart",stop:"stop",revert:"resetDraft",saveAs:"saveAs"},n=new Set(["start","startOnce","restart","applyRestart"]);return c`<div class="acts">${e.buttons.map(r=>c`<button type="button" data-action=${r.id}
        class=${r.primary?"primary":n.has(r.id)?"word":"quiet"} ?disabled=${r.disabled} @click=${()=>this.#L(r.id)}>${i(t[r.id])}</button>`)}
      ${e.note?c`<span class=${e.note.key==="changeNote"?"note changed":"note"}>${O(e.note)}</span>`:""}</div>`}#x(e){let t=e.runs.viewing,n={all:i("levelAll"),warnings:i("warnings"),errors:i("errors"),find:i("findOutput"),copy:i("copyShort"),download:i("downloadShort"),expandAll:i("unfoldAll"),collapseAll:i("foldAll"),nodeLink:i("viewNodeWarnings"),output:i("logs"),seconds:r=>i("seconds",{seconds:r.toFixed(1)}),lines:r=>i("lineCount",{count:r}),older:r=>i("olderHidden",{count:r})};return c`<div class=${t?"runline on":"runline"}>${t?c`<span>${O(t)}</span>
        <button type="button" class="word" @click=${()=>de(this.#e,"")}>${i("backToCurrent")}</button>`:""}</div>
      <awiw-log-view .log=${e.log} .filter=${this.filter} .labels=${n} .say=${O} node-href="#comfy/custom-nodes"
        ?dim=${e.power==="off"||e.power==="loading"||e.power==="interrupted"} ?running=${e.power==="on"||e.power==="justOn"}
        .streams=${$o.map(r=>({id:r,label:i(r==="all"?"allStreams":r)}))}
        @awiw-filter=${r=>{this.filter=r.detail}}
        @awiw-toggle-group=${r=>this.#k(r.detail.id)}
        @awiw-toggle-all=${()=>{this.allOpen=!this.allOpen,this.openGroups=new Set}}
        @awiw-copy=${r=>{this.#$(r.detail.text)}}></awiw-log-view>`}#k(e){if(this.allOpen){this.allOpen=!1,this.openGroups=new Set;return}let t=new Set(this.openGroups);t.has(e)?t.delete(e):t.add(e),this.openGroups=t}async#$(e){try{await navigator.clipboard.writeText(e),this.context.toast(i("copied"),{kind:"success"})}catch(t){this.context.toast(M(t).message||i("error"),{kind:"error"})}}#C(e){let t=this.pointed?this.runtime.history.find(l=>l.id===this.pointed):void 0,n=t?Ce(t,this.runtime.runtime,this.now):e.runs.info,[r,...a]=n,d=r&&(t||this.runtime.viewRunId),s="";return c`<div class="runs">
      <div class="rhead"><p class="rinfo">${d?c`<b>${O(r)}</b>${a.length?` · ${Me(a)}`:""}`:Me(n)}</p>
        <a class="word" href="#activity/all?domain=comfy&scope=comfy-runtime">${i("activityHistory")}</a></div>
      <div class="ticks" @mouseleave=${()=>{this.pointed=""}}>${e.runs.marks.map(l=>{let h=ut(l.startedAt),p=h!==s;s=h;let u=["tick",l.dayStart&&"day-start",l.current&&"current",l.interrupted&&"interrupted",l.failed&&"failed",l.notReady&&"not-ready",l.selected&&"selected"].filter(Boolean).join(" ");return c`<button type="button" class=${u} data-day=${p?h:""} aria-label=${`${h} ${re(l.startedAt)}`} ?disabled=${this.busy}
          aria-pressed=${l.selected?"true":"false"} @mouseenter=${()=>{this.pointed=l.id}} @focus=${()=>{this.pointed=l.id}}
          @click=${()=>de(this.#e,l.current?"":l.id)}><i style="height:${Math.round(l.height*100)}%"></i></button>`})}</div></div>`}updated(e){let t=this.power==="remote"||this.power==="none"?"":this.power;t&&this.#r&&t!==this.#r&&!Y()&&this.renderRoot.querySelector("h1")?.animate([{opacity:0,transform:"translateY(14px)",filter:"blur(6px)"},{opacity:1,transform:"none",filter:"none"}],{duration:520,easing:"cubic-bezier(.2,.85,.2,1)"}),this.#r=t,e.size&&se(this.#A(),this.#l)}#A(){let e=this.panel,t=e==="environment"?this.#f().details:null,n=e==="environment"?t?.name??"":e?i({paths:"manageFolders",advanced:"advancedShort",presets:"presetActions"}[e]):"",r=e==="environment"?t&&c`<awiw-environment-window .view=${t} .screen=${this} ?busy=${this.busy}></awiw-environment-window>`:e?c`<awiw-launcher-window .panel=${e} .screen=${this} .tick=${this.now+this.shellTick}
          .draft=${this.draft} .options=${this.launch.options} .busy=${this.busy} .notice=${this.notice} .error=${this.error}></awiw-launcher-window>`:"";return c`<awiw-dialog ?open=${!!e} heading=${n} close-label=${i("close")} size=${e==="paths"?"large":e==="presets"?"small":"normal"} ?busy=${this.busy}
        action-label=${e==="environment"?i("checkConnection"):""} @awiw-action=${this.#M} @awiw-close=${()=>this.closeWindow()}>${r}<!-- the app's notices (src/notifications.js) are placed after this, so closing a window keeps them --></awiw-dialog>`}async#m(e,t=!1){if(this.busy)return;this.busy=!0,this.error="";let n=this.#d.signal;try{await e()}catch(r){if(n.aborted||P(r))return;this.error=M(r).message||i("error"),t&&this.context.toast(this.error,{kind:"error"})}finally{n.aborted||(this.busy=!1)}}act(e,t=!1){return this.#m(e,t)}#L(e){let t=this.launch.options,n=this.runtime.runtime;if(e==="revert"){this.#g(lt(t,n.owned?this.runtime.detail?.config:void 0));return}if(e==="saveAs"){this.openWindow("presets");return}this.#m(async()=>{e==="stop"?await Be(this.#e):t&&n.state!=="stopping"&&await We(this.#e,{config:structuredClone(this.draft),presetId:t.selectedPresetId},e==="restart"||e==="applyRestart"?"restart":"start")})}#g(e){this.draft={...this.draft,...e}}setDraft(e){this.#g(e)}async choosePreset(e,t){let n=this.launch.options;!n||e===n.selectedPresetId||te(this.draft,n)&&!await this.ask(i("discardQuestion"),i("discardYes"),t)||await this.#m(async()=>{this.useOptions(await z(this.#e,{action:"select",id:e}))})}useOptions(e){this.launch={options:e,error:null},this.draft=U(R(e)?.config??e.config)}ask(e,t,n){let r=n??this.renderRoot.querySelector(".ask awiw-question");return r?(r.text=e,r.yesLabel=t,r.noLabel=i("keep"),r.ask()):Promise.resolve(!1)}#M=async()=>{try{let e=await J(this.#e);this.context.connectionChecked(e),e.error&&this.context.toast(e.error,{kind:"error"})}catch(e){P(e)||this.context.toast(M(e).message,{kind:"error"})}};async#S(){let e=this.#a;if(e)try{let t=await je(e.id,W(e));this.context.connectionChecked(t),t.error&&this.context.toast(t.error,{kind:"error"})}catch(t){P(t)||this.context.toast(M(t).message,{kind:"error"})}}openWindow(e,t=!1){this.renderRoot.querySelector("#board")?.hidePopover(),this.notice="",this.error="",this.panel=e,t&&this.setMigration({open:!0})}leave(e){this.renderRoot.querySelector("#board")?.hidePopover(),this.closeWindow(),e()}setMigration(e){this.migration={...this.migration,...e}}closeWindow(){this.panel="",this.notice=""}setNotice(e){this.notice=e}get environmentId(){return this.#e}get environmentRoot(){return this.#a?.root??""}get runConfig(){return this.runtime.runtime.owned?this.runtime.detail?.config:void 0}get folderChooser(){return this.context.chooseFolder}get signal(){return this.#d.signal}};customElements.define("awiw-comfy-launcher",B);var N=null;function ar(o,e){Co(),N=new B,N.context=e,o.replaceChildren(N)}function Co(){N?.remove(),N=null}function sr(){N?.refreshEnvironment()}export{ar as mount,sr as refreshEnvironment,Co as unmount};
/*! Bundled license information:

lit-html/directive.js:
lit-html/directives/repeat.js:
  (**
   * @license
   * Copyright 2017 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)

lit-html/directive-helpers.js:
  (**
   * @license
   * Copyright 2020 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)
*/
