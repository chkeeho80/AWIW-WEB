import{a as We}from"./chunk-AOAWREAM.js";import{d as Ve,e as Ye}from"./chunk-GNHGCNND.js";import{b as De,c as He}from"./chunk-BI47BADC.js";import{a as Ne,b as qe,c as Ue,e as Be}from"./chunk-D7BOX3H7.js";import{a as Pe}from"./chunk-6P5NE7T5.js";import"./chunk-GJSXV3GU.js";import{b as je}from"./chunk-2VTMSG7H.js";import{c as Oe}from"./chunk-XDPJGRIP.js";import"./chunk-UYLA23TM.js";import{a as $}from"./chunk-MJORZ4W3.js";import{a as Le}from"./chunk-D35U5AMF.js";import{e as Ie}from"./chunk-7SHLUM3V.js";import"./chunk-TWS3ZDZ5.js";import{c as Fe,m as Ae}from"./chunk-65A4CASJ.js";import"./chunk-DW4TBQ3M.js";import{a as Te}from"./chunk-WVHJVW3G.js";import{a as ve}from"./chunk-PBMMDD2N.js";import{j as Re}from"./chunk-IUEPQ7SO.js";import"./chunk-GT5XAACR.js";import"./chunk-ZUZV5KDR.js";import{a as Ee}from"./chunk-3D4TNQSZ.js";import"./chunk-U3NBVQH5.js";import{c as r,i as U}from"./chunk-O57KXFUW.js";import"./chunk-CM2AUCRV.js";import{a as ie,b as n,c as ge,d as Se,e as y,g as oe,h as re,i as ae}from"./chunk-GWIM5YYE.js";import"./chunk-VC46IEJQ.js";var V=o=>"/api/model-assets/"+encodeURIComponent(o),Ge=o=>"/api/models/"+encodeURIComponent(o),L=(o,e,t="GET",a)=>U(o,{signal:e,cache:"no-store",method:t,body:a});async function Xe(o){let e=i=>L("/api/model-assets?limit=120&offset="+i,o),t=await e(0),a=t.items;if(a.length===120){let i=120,s=[];for(;i<(t.total||0);i+=120)s.push(e(i));for(let d of await Promise.all(s))a.push(...d.items);for(;a.length>=i;){let d=await e(i);if(a.push(...d.items),i+=120,d.items.length<120)break}}return{items:a,refreshing:t.refreshing===!0}}var _e=(o,e)=>L(Ge(o)+"/related-images?limit=60",e),Ke=(o,e)=>L(V(o)+"/note",e),Je=(o,e)=>L(V(o)+"/note",void 0,"PUT",e),Qe=(o,e)=>L(V(o)+"/classification",e),Ze=(o,e)=>L(V(o)+"/classification",void 0,"PUT",e),et=(o,e)=>L("/api/components/works-with?"+new URLSearchParams({id:o}),e);async function se(o,e){let t=await L(V(o),e);return"item"in t?t.item:t}async function tt(o,e,t){let a=i=>new Promise(s=>setTimeout(s,i));if(e==="hash"){await L(Ge(o.id)+"/hash",t,"POST",{});for(let i=0;i<600&&!t.aborted&&(await a(2e3),Object.assign(o,await se(o.id,t)),!["ready","error","failed"].includes(o.hashStatus||""));i++);}else{let i=await L("/api/civitai/sync",t,"POST",{ids:[o.id]});for(let s=0;s<300&&!t.aborted;s++){await a(1500);let{status:d}=await L("/api/civitai/jobs/"+encodeURIComponent(i.id),t);if(!["queued","running"].includes(d))break}Object.assign(o,await se(o.id,t))}}var it=null;function ot(o){!Number.isSafeInteger(o.version?.id)||o.version.id<1||(it??=document.body.appendChild(document.createElement("awiw-civitai-download-window"))).show(o)}function rt(){it?.hide()}var me=class extends re{static properties={open:{state:!0},ready:{state:!0}};flow=new qe;#e=null;#i=()=>{};constructor(){super(),this.open=!1,this.ready=!1}static styles=[ae,Ee,Le,ie`
    :host { display: contents; }
    .model { display: grid; gap: 6px; margin: 0 0 14px; overflow-wrap: anywhere; }
    .model strong { font-size: var(--font-size-16); }
    .model span { font-size: var(--font-size-12); color: var(--color-ink-muted); }
    .warn { margin-top: 14px; }
    [role=status] { margin-top: 14px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    awiw-folder-field { margin-top: 18px; }
    .help { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin: 12px 0 6px; }
    .help small { max-width: 60ch; font-size: var(--font-size-12); line-height: var(--line-height-body); color: var(--color-ink-muted); }
    .help .go { flex-shrink: 0; }
    section { margin-top: 26px; }
    h3 { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0 0 10px; font-size: var(--font-size-13); font-weight: var(--weight-medium); }
    h3 span, .note { font-size: var(--font-size-11); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    .note { margin: 0 0 10px; line-height: var(--line-height-body); }
    article { display: grid; gap: 7px; padding: 14px 0; border-bottom: 1px solid var(--color-line); overflow-wrap: anywhere; }
    .file-title { font-size: var(--font-size-13); line-height: var(--line-height-body); }
    .file-name { display: block; font-size: var(--font-size-11); line-height: var(--line-height-body); color: var(--color-ink-muted); }
    .owned { justify-self: start; padding: 4px 8px; border-radius: var(--radius-4); background: color-mix(in srgb, var(--color-accent) 14%, transparent); color: var(--color-accent); font-size: var(--font-size-11); }
    article small { font-size: var(--font-size-11); color: var(--color-ink-muted); }
    article .go { justify-self: end; }
    .empty { margin-top: 18px; }
  `];connectedCallback(){super.connectedCallback(),this.#i=this.flow.watch(()=>this.requestUpdate())}disconnectedCallback(){super.disconnectedCallback(),this.#i(),this.flow.invalidate()}show(e){this.#e=e,this.flow.reset(e.version),this.ready=!1,this.open=!0,this.flow.run(async()=>{await this.flow.loadVersion(),this.ready=!0})}hide(){this.flow.invalidate(),this.flow.error="",this.open=!1}#r(){this.flow.committing?this.requestUpdate():this.hide()}#a(){let e=this.flow;if(!e.committing){if(e.busy){this.hide();return}e.plan=null,e.hideNotice=!1,e.error="",this.requestUpdate()}}#t(e){this.hide(),e()}#s(e){let t=this.flow,a=this.#e;!this.ready||e.ownedIds?.length||!e.hashes?.SHA256||t.run(async()=>{await t.request(e.id)&&this.#o(a)})}#o(e){this.hide(),e.toast($("started"))}#n(e){let t=this.flow,a=e.ownedIds?.[0],i=!!e.hashes?.SHA256;return n`<article>${Be(e)}
      ${a?n`<span class="owned">${$("inLibrary")}</span>`:i?"":n`<small>${$("needsHash")}</small>`}
      ${a?n`<button type="button" class="word go" ?disabled=${t.busy} @click=${()=>this.#t(()=>this.#e.openOwned(a))}>${$("openOwned")}</button>`:n`<button type="button" class="word go" ?disabled=${t.busy||!this.ready||!i} @click=${()=>this.#s(e)}>${$("downloadFile")}</button>`}</article>`}#l(){let e=this.flow,t=e.version,a=this.#e,i=t.files??[];return n`<p class="model"><strong>${t.modelName||t.name}</strong><span>${t.name}${t.baseModel?" · "+t.baseModel:""}</span></p>
      <p>${$("pickerIntro")}</p>
      ${e.error?n`<p class="warn" role="alert">${e.error}</p>${this.ready?"":n`<button type="button" class="word go" ?disabled=${e.busy}
        @click=${()=>{e.run(async()=>{await e.loadVersion(),this.ready=!0})}}>${$("retry")}</button>`}`:""}
      ${e.busy?n`<p role="status">${$("checking")}</p>`:""}
      <awiw-folder-field .value=${ve(e.destinationText)} label=${$("downloadFolder")} placeholder=${$("automatic")} browse-label=${$("browse")}
        clear-label=${$("useDefault")} pick-title=${$("chooseFolder")} .choose=${a.chooseFolder} .shortcuts=${e.sources.map(({name:s,path:d})=>({name:s,path:d}))}
        ?disabled=${e.busy} @awiw-input=${s=>e.choose(s.detail.value)}></awiw-folder-field>
      <div class="help"><small>${$("destinationHelp")}</small>
        <button type="button" class="word go" ?disabled=${e.busy} @click=${()=>this.#t(()=>a.navigate("settings","downloads"))}>${$("folderSettings")}</button></div>
      ${i.length?Ue(i).map(s=>n`<section><h3>${s.label}<span>${s.files.length}</span></h3>
          ${s.note?n`<p class="note">${s.note}</p>`:""}${s.files.map(d=>this.#n(d))}</section>`):n`<p class="empty">${$("noFiles")}</p>`}`}render(){let e=this.flow,t=this.#e,a=!!e.plan;return n`<awiw-dialog .open=${ve(this.open)} size="large" heading=${$(a?"reviewTitle":"pickerTitle")} close-label=${$("close")} ?busy=${e.committing}
      @awiw-close=${i=>{i.stopPropagation(),this.#r()}}>
      ${!t||!this.open?"":a?n`<awiw-civitai-download-review .flow=${e} .chooseFolder=${t.chooseFolder} @awiw-cancel=${()=>this.#a()}
            @awiw-settings=${()=>this.#t(()=>t.navigate("settings","downloads"))} @awiw-started=${()=>this.#o(t)}></awiw-civitai-download-review>`:this.#l()}
    </awiw-dialog>`}};customElements.define("awiw-civitai-download-window",me);function*ne(o,e){let t=typeof e=="function";if(o!==void 0){let a=-1;for(let i of o)a>-1&&(yield t?e(a):e),a++,yield i}}var A=(o,e,t)=>Math.max(e,Math.min(t,o)),Rt=o=>[...o].reduce((e,t)=>e*31+t.charCodeAt(0)>>>0,7),Tt=o=>typeof o=="string"&&o.length>0&&o.length<=60&&(o.match(/,/g)||[]).length<2,C=o=>o.civitai?.version?.modelName||(o.metadataSummary?.source==="civitai"||Tt(o.metadataSummary?.title)?o.metadataSummary?.title:"")||o.name,le=o=>o.civitai?.version?.name||o.metadataSummary?.version||"",Y=o=>o>=1e9?(o/1073741824).toFixed(o>=1e10?0:1)+" GB":Math.round(o/1048576)+" MB",B=o=>(String(o.file||"").match(/(?:^|[_.-])(bf16|fp16|fp8(?:_scaled)?|fp32|int8|q\d(?:_k_[ms])?|nvfp4)(?=[_.-])/i)||[])[1]?.toLowerCase()||"",j=o=>["auxiliary","other"].includes(o.browseGroup)||o.entryType==="package",I=o=>o.browseGroup!=="loras",G=o=>`hsl(${Rt(o.family+o.id)%360} 16% 22%)`,be=o=>o?.remoteMedia?.posterUrl||"",P=o=>{let e=be(o);return e.startsWith("/api/civitai/media/")?e+"/thumbnail?size=320":e||(o.hasPreview?Ae(o.id,null):"")},D=o=>o.entryType!=="package"&&!o.remoteOnly&&o.capabilities?.fileActions!==!1,ye=o=>D(o)&&o.availability==="available",we=o=>o==="OTHER"?r("그 밖","Other"):je[o]||o;function xe(o){let e=new Map,t=new Map,a=[];for(let s of o){if(e.set(s.id,s),j(s)){a.push(s);continue}let d=s.family;t.has(d)||t.set(d,{key:d,name:we(d),bases:[],loras:[]}),t.get(d)[I(s)?"bases":"loras"].push(s)}let i=[...t.values()].sort((s,d)=>+(s.key==="OTHER")-+(d.key==="OTHER")||d.loras.length+d.bases.length-s.loras.length-s.bases.length);for(let s of i)s.bases.sort((d,h)=>h.sizeBytes-d.sizeBytes),s.loras.sort((d,h)=>C(d).localeCompare(C(h)));return{byId:e,fams:t,groups:i,aux:a,items:o}}function X(o,e){let t=(j(e)?[e.name,e.file,e.kind]:[C(e),e.name,e.file,le(e),...e.triggerWords||[]]).join(" ").toLowerCase();return o.toLowerCase().split(/\s+/).every(a=>t.includes(a))}var Pt=[["auto","앱이 정하게","Let the app decide"],["creative","생성 모델","Generating model"],["auxiliary","보조 모델","Auxiliary model"],["unknown","모름","Unknown"]],nt=[["image","이미지","Image"],["video","영상","Video"],["music","음악","Music"],["voice","음성","Voice"],["local-ai","로컬 AI","Local AI"]];function at(o,e){if(e?.id!==o.id)return"";if(!e.data)return n`<div class="ld-class">
      <span class="ld-none">${e.error?e.error:r("분류를 읽는 중…","Reading its classification…")}</span>
      </div>`;let t=e.data.mode==="auto"?r(`지금은 앱이 정했어요 · ${e.data.browseGroup==="auxiliary"||e.data.browseGroup==="other"?"보조 모델":"생성 모델"}`,`Decided by the app now · ${e.data.browseGroup==="auxiliary"||e.data.browseGroup==="other"?"auxiliary":"generating"}`):r("지금은 내가 정해 둔 분류예요","Set by you now");return n`<div class="ld-class">
      <small>${t}</small>
      <div class="ld-class-row">${Pt.map(([a,i,s])=>n`<button type="button" data-ld-mode="${a}" data-id="${o.id}" class="${e.mode===a?"is-on":""}">${r(i,s)}</button>`)}</div>
      ${e.mode==="creative"?n`<div class="ld-class-row is-sub">
      <span>${r("무엇을 만드는 데 쓰나요","What is it for")}</span>${nt.map(([a,i,s])=>n`<button type="button" data-ld-purpose="${a}" data-id="${o.id}" class="${e.purposes.includes(a)?"is-on":""}">${r(i,s)}</button>`)}</div>`:""}
      ${e.error?n`<span class="ld-class-err">${e.error}</span>`:""}
      <div class="ld-foot">
      <button type="button" data-ld-act="class-save" data-id="${o.id}" ?disabled=${e.saving||e.mode==="creative"&&!e.purposes.length}>${e.saving?r("바꾸는 중…","Changing…"):r("이렇게 바꾸기","Change to this")}</button>
      <i>·</i>
      <button type="button" data-ld-act="class-close" data-id="${o.id}">${r("그만두기","Leave as is")}</button>
      </div>
      </div>`}function st(o,e){let a=o.availability==="missing"?[["record",r("남은 기록 지우기","Remove the leftover record")]]:[["move",r("옮기기","Move")],["delete",r("지우기","Delete")],o.hashStatus!=="ready"&&["hash",r("해시 계산","Work out hash")],!e&&["sync",r("Civitai와 맞추기","Sync with Civitai")],["class",r("분류 고치기","Fix classification")]].filter(i=>Array.isArray(i));return ne(a.map(([i,s])=>n`<button type="button" data-ld-act=${i} data-id=${e?o.id:y}>${s}</button>`),n`<i>·</i>`)}function Ot(o,e,t){if(!t||!o.componentKind)return y;let a=(t.models||[]).filter(i=>i.availability!=="missing"&&e.byId.has(i.id)).slice(0,6);return!a.length&&!t.families?.length?"":n`<div class="ld-works">
      <span>${r("함께 쓰는 모델","Goes with")}${t.families?.length?" · "+t.families.map(i=>we(i)).join(", "):""}</span>${a.map(i=>n`<button type="button" data-ld-open="${i.id}">${C(e.byId.get(i.id))}</button>`)}</div>`}var de=class{signal;redraw;reload;notify;busy=new Map;pairs=new Map;edit;record;timer=0;auxOpen="";q="";constructor(e,t,a,i){this.signal=e,this.redraw=t,this.reload=a,this.notify=i}error=e=>{this.signal.aborted||this.notify(e.message,{kind:"error"})};reset(){this.flush(),this.record=void 0,this.edit=void 0}open(e){this.reset();let t={m:e};this.record=t,I(e)||se(e.id,this.signal).then(a=>{t===this.record&&(t.hint=a.civitaiStrength,this.redraw())},()=>{}),Ke(e.id,this.signal).then(a=>{t===this.record&&(t.draft={memo:a.memo||"",strength:a.strength},this.redraw())},()=>{})}change=e=>{let t=e.target,a=this.record?.draft;if(a){if(t.hasAttribute("data-ld-memo"))a.memo=t.value.slice(0,2e3);else if(t.hasAttribute("data-ld-strength"))t.validity.badInput||Math.abs(+t.value)>10?delete a.strength:a.strength=t.value.trim()===""?null:Number(t.value);else return;this.schedule()}};schedule(){clearTimeout(this.timer),this.timer=window.setTimeout(this.flush,800),this.record?.saved&&(this.record.saved=!1,this.redraw())}flush=()=>{let e=this.record;if(!this.timer||!e?.draft)return;clearTimeout(this.timer),this.timer=0;let t={...e.draft};I(e.m)&&delete t.strength,Je(e.m.id,t).then(()=>{e===this.record&&!this.timer&&!this.signal.aborted&&(e.saved=!0,this.redraw())},this.error)};expand(e){this.auxOpen=this.auxOpen===e.id?"":e.id,this.auxOpen&&e.componentKind&&!this.pairs.has(e.id)&&(this.pairs.set(e.id,{}),et(e.id,this.signal).then(t=>{this.pairs.set(e.id,t),this.redraw()},()=>this.pairs.delete(e.id))),this.redraw()}choice(e){let t=this.edit;if(!t?.data||t.saving)return;let{ldMode:a,ldPurpose:i}=e.dataset;a&&(t.mode=a),i&&(t.purposes=t.purposes.includes(i)?t.purposes.filter(s=>s!==i):[...t.purposes,i]),t.error="",this.redraw()}async action(e,t){let a=t.id;if(e==="sync"||e==="hash"){if(this.busy.has(a))return;let i=e==="sync";this.busy.set(a,i?r("Civitai와 맞추는 중…","Syncing with Civitai…"):r("해시 계산 중…","Working out the hash…")),this.redraw();try{await tt(t,e,this.signal),this.signal.aborted||this.notify(i?t.civitai?.status==="matched"?r("Civitai 정보와 맞췄어요","Synced with Civitai"):r("Civitai에서 이 파일을 찾지 못했어요","Civitai does not know this file"):t.hashStatus==="ready"?r("해시를 계산했어요","Hash worked out"):r("해시를 계산하지 못했어요","The hash could not be worked out"))}catch(s){this.error(s)}this.busy.delete(a)}else if(e==="strength-civitai"){let i=this.record;if(!i?.draft||!i.hint)return;i.draft.strength=i.hint.value,this.schedule(),this.flush()}else if(e==="class"){let i={id:a,mode:"",purposes:[]};this.edit=i,this.redraw();try{let s=await Qe(a,this.signal);i.data=s,i.mode=s.mode,i.purposes=(s.selectedPurposes?.length?s.selectedPurposes:s.purposes||[]).filter(d=>nt.some(([h])=>h===d))}catch(s){i.error=s.message}}else if(e==="class-save"){let i=this.edit;if(!i?.data||i.id!==a||i.saving)return;i.saving=!0,i.error="",this.redraw();try{if(await Ze(a,{mode:i.mode,...i.mode==="creative"?{purposes:i.purposes}:{},revision:i.data.revision}),this.signal.aborted)return;this.edit===i&&(this.edit=void 0),this.notify(r("분류를 바꿨어요","Classification changed"),{kind:"success"}),await this.reload()}catch(s){i.saving=!1,i.error=s.message}}else e==="class-close"&&(this.edit=void 0);this.redraw()}aux(e){let{q:t,auxOpen:a,busy:i,pairs:s,edit:d}=this,h=e.aux.length,u=()=>{let p=new Map;for(let c of e.aux)if(X(t,c)){let v=c.kind||r("그 밖","Other");p.has(v)||p.set(v,[]),p.get(v).push(c)}let m=[...p].sort((c,v)=>v[1].length-c[1].length),l=c=>{let v=c.availability==="missing",w=a===c.id,z=i.get(c.id);return n`<button type="button" class="ld-aux${v?" is-gone":""}${w?" is-open":""}" data-ld-aux="${c.id}" aria-expanded="${w}">
      <b>${c.file||c.name}</b>
      <span>${[v?r("파일 없음","File gone"):"",B(c),c.sizeBytes?Y(c.sizeBytes):""].filter(Boolean).join(" · ")}</span>
      </button>${w?n`<div class="ld-aux-more">
      <small>${c.path||c.file||""}</small>${Ot(c,e,s.get(c.id))}<div class="ld-foot">${D(c)?z?n`<span class="ld-busy">${z}</span>`:st(c,!0):n`<span>${r("앱이 묶어서 관리하는 모델이에요","Managed by the app as a package")}</span>`}</div>${at(c,d)}</div>`:""}`};return m.length?m.map(([c,v])=>n`<h4>${c} <i>${v.length}</i>
      </h4>${v.sort((w,z)=>w.name.localeCompare(z.name)).map(l)}`):n`<p class="ld-none">${r("이 이름의 보조 모델은 없어요","No auxiliary model of this name")}</p>`};return n`<header>
      <div>
      <small>${r("생성에 직접 고르지 않는 파일","Files you do not pick for generating")}</small>
      <h3>${r("보조 모델","Auxiliary models")} <i>${h}</i>
      </h3>
      </div>
      <button type="button" data-ld-act="sheet-close" aria-label="${r("닫기","Close")}">
      <svg viewBox="0 0 24 24" width="18" height="18">
      <path d="M6 6l12 12M18 6 6 18"/>
      </svg>
      </button>
      </header>
      <label class="ld-sheet-find">
      <input type="search" value="${t}" placeholder="${r("이름으로 있는지 보기","See whether a name is here")}" autocomplete="off" spellcheck="false" data-ld-aux-find @input=${p=>{this.q=p.target.value,this.redraw()}}>
      </label>
      <div class="ld-sheet-list" data-ld-aux-list>${u()}</div>`}view(e){let{busy:t,change:a,flush:i,edit:s}=this,{draft:d,saved:h,hint:u}=this.record||{},p=Number.isFinite(u?.value)?String(u?.value):"",m=u?r(`Civitai 예시 그림 ${u.samples}장에 쓰인 강도의 가운데 값 · 누르면 이 강도로 적어 둬요`,`The middle strength of ${u.samples} Civitai example pictures · click to use it`):"",l=I(e),c=e.availability==="missing",v=D(e),w=t.get(e.id)||"",z=(e.triggerWords||[]).filter(k=>typeof k=="string").flatMap(k=>k.split(",")).map(k=>k.trim()).filter(Boolean),E=e.civitai?.version?`https://civitai.com/models/${e.civitai.version.modelId}?modelVersionId=${e.civitai.version.id}`:"",J=[[Y(e.sizeBytes),r("용량","Size")],B(e)&&[B(e),r("정밀도","Precision")],[e.civitai?.version?.baseModel||e.base!=="Unknown"&&e.base||"—",r("베이스","Base")],[e.civitai?.status==="matched"?"Civitai":r("내 파일만","My file only"),r("확인된 곳","Confirmed by")]].filter(k=>Array.isArray(k));return n`<div class="ld-have${c?" is-gone":""}" style="--k:0">
      <svg viewBox="0 0 24 24">${c?ge`<circle cx="12" cy="12" r="9"/>
      <path d="M12 8v5M12 16.5v.1"/>`:ge`<path d="m5 12.5 4.5 4.5L19 7.5"/>`}</svg>${c?r("기록만 남고 파일이 없어요","Only the record is left; the file is gone"):r("내 라이브러리에 있어요","In your library")}</div>
      <div class="ld-facts" style="--k:1">${J.map(([k,Q])=>n`<div>
      <b>${k}</b>${Q}</div>`)}</div>
      ${e.path||e.file?n`<button type="button" class="ld-file" style="--k:1" data-ld-path="${e.path||e.file}" title="${r("누르면 경로 복사","Click to copy the path")}">
      <small>${r("파일 · 저장된 곳","File · where it is kept")}</small>
      <b>${e.file||e.name||""}</b>${e.path?n`<span>${String(e.path).slice(0,Math.max(0,String(e.path).length-String(e.file||"").length)).replace(/[\\/]$/,"")}</span>`:""}</button>`:""}
      ${l?"":n`<div class="ld-h" style="--k:2">${r("트리거 단어 · 누르면 복사","Trigger words · click to copy")}</div>
      <div style="--k:2">${z.length?n`<div class="ld-words">${z.slice(0,12).map(k=>n`<button type="button" data-ld-word="${k}" title="${k}">${k}</button>`)}</div>`:n`<div class="ld-none">${r("적힌 단어가 없어요","No trigger words recorded")}</div>`}</div>`}
      <div class="ld-note" style="--k:3" @input=${a} @focusout=${i}>${l?"":n`<div class="ld-str">
      <label>
      <span>${r("내가 쓰는 강도","My strength")}</span>
      <input type="number" step="0.05" min="-10" max="10" inputmode="decimal" data-ld-strength placeholder=${p||"—"} .value=${String(d?.strength??"")}>
      </label>
      <button type="button" class="ld-str-hint" data-ld-act="strength-civitai" ?hidden=${!p} data-value=${p} title=${m} aria-label=${m}>${p?"Civitai "+p:""}
      </button>
      </div>`}<label class="ld-memo">
      <span>${r("메모","Memo")} <i data-ld-saved>${h?r("· 적어 뒀어요","· saved"):""}
      </i>
      </span>
      <textarea rows="1" maxlength="2000" spellcheck="false" placeholder="${r("어디에 잘 맞는지, 같이 쓰는 모델…","What it suits, what you pair it with…")}" data-ld-memo .value=${d?.memo||""}></textarea>
      </label>
      </div>
      <div class="ld-acts" style="--k:4">${z.length?n`<button type="button" class="is-main" data-ld-act="prompt">${r("만들기에서 쓰기","Use in Create")}</button>`:""}${l||c?"":n`<button type="button" data-ld-act="lora">${r("ComfyUI로 보내기","Send to ComfyUI")}</button>`}${E?n`<a href="${E}" target="_blank" rel="noreferrer">${r("Civitai에서 보기 ↗","View on Civitai ↗")}</a>`:""}</div>
      ${v?n`<div class="ld-foot" style="--k:5">${w?n`<span class="ld-busy">${w}</span>`:st(e,!1)}</div>${at(e,s)}`:""}`}};var ce=o=>"/api/model-sources/"+encodeURIComponent(o),H=(o,e,t="POST")=>U(o,{body:e,method:t,cache:"no-store"});async function lt(o){return(await Oe(o)).sort((t,a)=>(a.totalCount||0)-(t.totalCount||0)||t.name.localeCompare(a.name))}var dt=(o,e,t)=>U(ce(o)+"/folders?"+new URLSearchParams({under:e}),{signal:t}),ct=(o,e)=>H(ce(o)+"/excluded",{folders:e},"PUT");function ht(o,e){if(e==="remove-yes")return H(ce(o),{},"DELETE");if(e==="auto-on"||e==="auto-off")return H("/api/civitai/source-sync/"+encodeURIComponent(o),{action:e==="auto-on"?"enable":"disable"});if(!["scan","pause","resume"].includes(e))throw new Error("Invalid source action");return H(ce(o)+"/"+e,{})}var pt=o=>H("/api/model-sources/batch",{paths:[o],autoSync:!0}),ut=o=>H("/api/components/sources",{folders:[{path:o.path,...o.kind?{kind:o.kind}:{}}],environmentId:o.environmentId});async function ft(o){let e=(await Re(o)).items.map(a=>a.id),t=new Map;for(let a of e){o.throwIfAborted();let i=await U("/api/components/discovery?"+new URLSearchParams({environmentId:a}),{signal:o}).catch(()=>null);for(let s of i?.folders||[]){let d=s.path.toLowerCase();s.exists&&!s.registered&&!t.has(d)&&t.set(d,{...s,environmentId:a})}}return{connected:!!e.length,folders:[...t.values()]}}function gt(o){let e=o.progress;return o.userPaused||e?.status==="paused"?{kind:"paused",text:r("읽기를 멈춰 뒀어요","Reading is paused")}:["running","queued"].includes(e?.status||"")||o.status==="scanning"?{kind:"running",text:e?.total?r(`읽는 중 · ${e.indexed||0} / ${e.total}`,`Reading · ${e.indexed||0} / ${e.total}`):r("파일 찾는 중…","Finding files…"),ratio:e?.total?A((e.indexed||0)/e.total,0,1):0}:o.error||o.status==="error"?{kind:"error",text:o.error||r("읽지 못했어요","Could not be read")}:o.watchError?{kind:"error",text:r("새 파일을 지켜보지 못하고 있어요","Not watching for new files")}:{kind:"ok",text:o.watching?r("새 파일이 생기면 알아서 올라와요","New files come up on their own"):r("직접 다시 읽어야 새 파일이 올라와요","Read again by hand for new files")}}function Nt(o,e){let t=e.inner,a=t.under?t.under.split("/"):[],i=t.fresh,s=ne([n`<button type="button" data-ld-inner-go="">${o.name}</button>`,...a.map((h,u)=>n`<button type="button" data-ld-inner-go="${a.slice(0,u+1).join("/")}">${h}</button>`)],n`<i>›</i>`),d=t.loading&&!t.folders?n`<p class="ld-inner-note">${r("폴더를 살펴보는 중…","Looking inside…")}</p>`:t.error?n`<p class="ld-inner-note">${t.error}</p>`:t.folders?.length?t.folders.map((h,u)=>{let p=h.excluded&&!o.excluded?.includes(h.path);return n`<div class="ld-inner-row${h.excluded?" is-out":""}" style="--i:${Math.min(u,14)}">
      <button type="button" class="ld-inner-name" data-ld-inner-go="${h.path}" title="${r("안으로 들어가기","Step inside")}">${h.name}</button>
      <em>${h.excluded?r("빠짐","left out"):`${h.count.toLocaleString()}${r("개","")}`}</em>${p?"":n`<button type="button" class="ld-inner-flip" data-ld-inner-flip="${h.path}" ?disabled=${t.busy}>${h.excluded?r("다시 넣기","Take back"):r("빼기","Leave out")}</button>`}</div>`}):n`<p class="ld-inner-note">${r("이 안에는 폴더가 없어요.","No folders in here.")}</p>`;return n`<div class="ld-inner${t.loading?" is-loading":""}${i?" is-"+i:""}">
      <nav>${s}</nav>
      <div class="ld-inner-rows">${d}</div>
      <p class="ld-inner-hint">${r("빼면 그 폴더의 모델이 다이얼에서 빠지고 다시 읽지 않아요 · 파일은 그대로예요","Leaving a folder out takes its models off the dial and stops reading it · the files stay")}</p>
      </div>`}function qt(o,e){return o.sources?[e.length?n`<div class="ld-src-gone">
      <span>${r(`파일이 없어진 모델 ${e.length}개의 기록이 남아 있어요.`,`Records remain for ${e.length} models whose files are gone.`)}</span>
      <button type="button" data-ld-act="gone-records">${r("기록 지우기…","Remove records…")}</button>
      </div>`:"",o.sources.length?o.sources.map(t=>{let a=gt(t),i=o.busy.has(t.id),s=o.asking===t.id,d=t.totalCount??t.modelCount??0,h=!!(t.civitaiAutoSync??t.civitaiSync?.enabled),u=t.civitaiSync||{},p=h&&["running","queued"].includes(u.status||""),m=h?p?r(` · Civitai와 맞추는 중 ${u.completed||0} / ${u.total||0}`,` · syncing with Civitai ${u.completed||0} / ${u.total||0}`):u.status==="paused"?r(" · Civitai 맞추기 멈춤"," · Civitai sync paused"):u.error?r(" · Civitai 맞추기 실패"," · Civitai sync failed"):"":"",l=(c,v,w=!1)=>n`<button type="button" data-ld-shed-do="${c}" data-id="${t.id}" ?disabled=${i} class=${w?"is-risky":y}>${v}</button>`;return n`<article class="ld-src is-${a.kind}${s?" is-asking":""}">
      <div class="ld-src-head">
      <b>${t.name}</b>${h?n`<i title="${r("이 폴더의 모델은 Civitai 정보와 자동으로 맞춰요","Models here are synced with Civitai automatically")}">${r("Civitai 자동","Civitai auto")}</i>`:""}<em>${d.toLocaleString()}${r("개","")}</em>
      <button type="button" class="ld-src-open${o.inner?.id===t.id?" is-on":""}" data-ld-shed-do="inner" data-id="${t.id}" aria-expanded="${o.inner?.id===t.id}">${r("안쪽 폴더","Inside")}<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
      <path d="m9 6 6 6-6 6"/>
      </svg>
      </button>
      </div>
      <small title="${t.path}">${t.path}</small>${t.excluded?.length?n`<p class="ld-src-out">${r("빼 둔 폴더","Left out")} <b>${t.excluded.join(" · ")}</b>
      </p>`:""}<p title="${a.text}">${a.text}${m?n`<b>${m}</b>`:""}</p>${a.kind==="running"?n`<u>
      <s style="width:${((a.ratio||0)*100).toFixed(1)}%">
      </s>
      </u>`:""}
          <div class="ld-foot">${s?n`<span>${r("등록을 풀까요? 다이얼에서만 사라지고 파일은 그대로 있어요.","Unregister? It only leaves the dial; the files stay.")}</span>${l("remove-yes",r("등록 풀기","Unregister"),!0)}<i>·</i>${l("remove-no",r("그만두기","Keep"))}`:n`${a.kind==="running"?l("pause",r("멈추기","Pause")):a.kind==="paused"?l("resume",r("이어서 읽기","Resume")):l("scan",r("다시 읽기","Read again"))}<i>·</i>${l(h?"auto-off":"auto-on",h?r("Civitai 자동 끄기","Civitai auto off"):r("Civitai 자동 켜기","Civitai auto on"))}${a.kind==="running"?"":n`<i>·</i>${l("remove",r("등록 풀기…","Unregister…"),!0)}`}`}</div>${o.inner?.id===t.id?Nt(t,o):""}</article>`}):n`<p class="ld-none">${r("아직 등록한 폴더가 없어요. 모델이 든 폴더를 추가하면 다이얼에 놓여요.","No folders yet. Add a folder of models and they stand on the dial.")}</p>`]:n`<p class="ld-none">${o.error?o.error:r("폴더를 읽는 중…","Reading folders…")}</p>`}function Ut(o){return o.loading?n`<p>${r("ComfyUI의 모델 폴더를 살펴보는 중…","Looking through the ComfyUI model folders…")}</p>`:o.error?n`<p>${o.error}</p>`:o.folders.length?n`<p>${r(`아직 등록하지 않은 폴더 ${o.folders.length}개`,`${o.folders.length} folders not registered yet`)}</p>${o.folders.map((e,t)=>n`<div class="ld-found-row">
      <div>
      <b>${e.label||e.path}</b>
      <small title="${e.path}">${e.path}</small>
      </div>
      <button type="button" data-ld-found-add="${t}" ?disabled=${o.busy}>${r("등록","Register")}</button>
      </div>`)}`:n`<p>${r("ComfyUI의 모델 폴더는 이미 모두 등록돼 있어요.","Every ComfyUI model folder is already registered.")}</p>`}var he=class{data={busy:new Set,asking:""};found;task=0;timer=0;stale=!1;mark;signal;redraw;reload;toast;choose;shown=!1;constructor(e,t,a,i,s){this.signal=e,this.redraw=t,this.reload=a,this.toast=i,this.choose=s,e.addEventListener("abort",()=>clearTimeout(this.timer),{once:!0})}open(){this.shown=!0,this.redraw(),this.read()}close(){this.shown=!1,this.data.asking="",this.data.inner=void 0,this.found=void 0,this.redraw()}async read(){if(this.signal.aborted)return;clearTimeout(this.timer);let e=++this.task,t=this.data,a=!1;try{let i=await lt(this.signal);if(e!==this.task)return;t.sources=i,t.error="",a=i.some(d=>gt(d).kind==="running"||d.civitaiAutoSync&&["running","queued"].includes(d.civitaiSync?.status||""));let s=i.map(d=>d.id+":"+(d.totalCount||0)).join("|");this.mark!==void 0&&this.mark!==s&&(this.stale=!0),this.mark=s,this.stale&&!a&&(this.stale=!1,await this.reload())}catch(i){t.error=i.message}e!==this.task||this.signal.aborted||(this.redraw(),(this.shown||a)&&(this.timer=window.setTimeout(()=>{this.read()},a?1200:6e3)))}async drill(e,t=""){let a=this.data.inner,i={id:e,under:t,loading:!0,folders:a?.id===e?a.folders:void 0,fresh:a?.id===e?"":"open"};this.data.inner=i,this.redraw();try{i.folders=(await dt(e,t,this.signal)).folders||[],i.fresh="fresh"}catch(s){i.error=s.message}i.loading=!1,this.redraw()}async search(){if(this.found?.loading)return;if(this.found){this.found=void 0,this.redraw();return}let e={loading:!0,folders:[]};this.found=e,this.redraw();try{let t=await ft(this.signal);e.folders=t.folders,t.connected||(e.error=r("연결된 ComfyUI가 없어요.","No ComfyUI is connected."))}catch(t){e.error=t.message}e.loading=!1,this.redraw()}async action(e){let{ldAct:t,ldFoundAdd:a,ldShedDo:i,ldInnerGo:s,ldInnerFlip:d,id:h}=e.dataset,u=this.data,p=u.inner,m=this.found;if(t==="folder-find")return this.search();if(s!==void 0&&p)return this.drill(p.id,s);if(i==="remove"||i==="remove-no"){u.asking=i==="remove"&&h||"",this.redraw();return}if(i==="inner"&&h){if(p?.id!==h)return this.drill(h);u.inner=void 0,this.redraw();return}try{if(d&&p&&!p.busy){let l=u.sources?.find(z=>z.id===p.id);if(!l)return;let c=l.excluded||[],v=c.includes(d),w=v?c.filter(z=>z!==d):[...c,d];p.busy=!0,this.redraw(),Object.assign(l,await ct(l.id,w)),this.stale=!0,this.toast(v?r(`${d} 폴더를 다시 넣었어요 · 다시 읽는 중이에요`,`${d} is back · reading it again`):r(`${d} 폴더를 뺐어요 · 파일은 그대로예요`,`${d} is left out · the files stay`)),u.inner===p&&await this.drill(p.id,p.under)}else if(t==="folder-add"&&!u.adding){u.adding=!0,this.redraw();let l=await this.choose({title:r("모델이 든 폴더 고르기","Choose a folder of models"),initialPath:"",signal:this.signal});if(!l||this.signal.aborted||!this.shown)return;let c=(await pt(l)).items?.[0];if(c?.status==="error")throw new Error((typeof c.error=="string"?c.error:c.error?.message)||r("폴더를 등록하지 못했어요","The folder could not be registered"));this.stale=!0,this.toast(r("폴더를 등록했어요 · 모델을 읽고 Civitai와 자동으로 맞춰요","Folder registered · reading its models and syncing them with Civitai"),{kind:"success"})}else a!==void 0&&m&&!m.busy&&m.folders[+a]?(m.busy=!0,this.redraw(),await ut(m.folders[+a]),m.folders.splice(+a,1),this.stale=!0,this.toast(r("폴더를 등록했어요 · 파일을 읽는 중이에요","Folder registered · reading its files"),{kind:"success"})):i&&h&&u.sources?.some(l=>l.id===h)&&!u.busy.has(h)&&(u.busy.add(h),this.redraw(),await ht(h,i),i==="remove-yes"&&(this.stale=!0,u.asking=""),(i==="auto-on"||i==="auto-off")&&this.toast(i==="auto-on"?r("이 폴더의 모델을 Civitai와 자동으로 맞춰요","Models in this folder are synced with Civitai automatically"):r("이 폴더는 Civitai와 자동으로 맞추지 않아요","This folder is no longer synced automatically")))}catch(l){this.signal.aborted||this.toast(l.message,{kind:"error"})}finally{h&&u.busy.delete(h),p&&d&&(p.busy=!1),a!==void 0&&m&&(m.busy=!1),t==="folder-add"&&(u.adding=!1),this.redraw(),this.read()}}view(e){return n`<header>
      <div>
      <small>${r("여기 등록한 폴더의 모델이 다이얼에 놓여요 · 파일은 건드리지 않아요","Models in these folders stand on the dial · the files are never touched")}</small>
      <h3>${r("모델이 든 폴더","Folders of models")}</h3>
      </div>
      <button type="button" data-ld-act="sheet-close" aria-label="${r("닫기","Close")}">
      <svg viewBox="0 0 24 24" width="18" height="18">
      <path d="M6 6l12 12M18 6 6 18"/>
      </svg>
      </button>
      </header>
      <div class="ld-sheet-bar">
      <button type="button" class="ld-add" data-ld-act="folder-add" ?disabled=${this.data.adding}>
      <svg viewBox="0 0 24 24" width="16" height="16">
      <path d="M12 5v14M5 12h14"/>
      </svg>${r("폴더 추가","Add a folder")}</button>
      <button type="button" data-ld-act="folder-find">${r("ComfyUI 폴더에서 찾기","Find in ComfyUI folders")}</button>
      </div>
      <div class="ld-found" data-ld-found-folders ?hidden=${!this.found}>${this.found?Ut(this.found):y}
      </div>
      <div class="ld-sheet-list" data-ld-shed-list>${qt(this.data,e)}
      </div>`}};var Bt=1440,vt=1100,_=7.1*Math.PI/180,mt="cubic-bezier(.2,.9,.2,1)",pe={y:492,w:240,h:336};function ue(o,e=!1){return o?n`<img alt="" style=${e?"position:relative":y} src=${o}
    @load=${t=>t.target.classList.add("is-in")}
    @error=${t=>t.target.hidden=!0}>`:y}function bt(o,e,t){let a=f=>o.querySelector(".ld-"+f),i=a("stage"),s=a("ring"),d=a("strip"),h=a("hero"),u=a("tint"),p=a("scrub-bar").firstElementChild,m=a("scrub-n"),l={list:[],kind:"lora",rot:0,target:0,span:50,born:0,from:0,nodes:new Map,total:0},c=1920,v=1,w=0,z=0,E=null,J=null,k=null,Q=f=>{let g=i.getBoundingClientRect(),b=g.width/c;return{x:(f.left-g.left)/b,y:(f.top-g.top)/b,w:f.width/b,h:f.height/b}};function $e(){let f=o.clientWidth,g=o.clientHeight;!f||!g||(v=Math.min(g/1080,f/1400),c=Math.round(f/v),i.style.width=c+"px",i.style.transform=`translate(0,${Math.max(0,(g-1080*v)/2)}px) scale(${v})`,O())}function St(f,g,b=0,x=f.length){l.span=g==="lora"?50:24,l.nodes.clear(),s.replaceChildren(),Object.assign(l,{list:f,kind:g,rot:b,target:b,born:performance.now(),from:b,total:x}),O()}function Et(f){let g=l.list[f],b=document.createElement("button");if(b.type="button",b.dataset.i=String(f),"family"in g)b.className="ld-rc"+(g.availability==="missing"?" is-gone":""),oe(n`<span class="ld-rc-img" style=${"--c:"+G(g)}><b>${C(g)}</b>${ue(P(g),!0)}<u></u></span><span class="ld-rc-name">${C(g)}</span>`,b);else{let x=l.kind==="ghost";b.className=x?"ld-rc is-pic is-ghost":"ld-rc is-pic",x&&(b.tabIndex=-1),oe(n`<span class="ld-rc-img">${x?f===2?n`<b>${r("만들면 여기에 놓여요","Pictures you make will stand here")}</b>`:y:ue(Fe(g.id))}</span>`,b)}return s.append(b),b}function O(){e.aborted||(z||=requestAnimationFrame(Lt))}function Lt(f){if(z=0,e.aborted)return;let g=l.list.length,b=c/2,x=Math.min(l.span*Math.PI/180,Math.asin(Math.min(1,(b-70)/vt)));l.rot+=(l.target-l.rot)*.17,Math.abs(l.target-l.rot)<.002&&(l.rot=l.target);let S=Math.max(0,Math.floor(l.rot-x/_-1)),ee=Math.min(g-1,Math.ceil(l.rot+x/_+1)),R=new Set,W=Math.round(l.rot),te=l.kind==="lora"?J:null,q=!1;for(let M=S;M<=ee;M++){let T=(M-l.rot)*_,ze=A((x-Math.abs(T))/(_*.9),0,1);if(ze<=0)continue;R.add(M);let F=l.nodes.get(M);F||(F=Et(M),l.nodes.set(M,F));let Me=A((f-l.born-Math.abs(M-l.from)*45)/520,0,1),fe=1-Math.pow(1-Me,3);Me<1&&(q=!0);let Ft=Math.max(0,1-Math.abs(T)/_),Ce=vt*(.5+.5*fe),At=(1+.2*Ft)*(.6+.4*fe);F.style.transform=`translate(${(b+Ce*Math.sin(T)).toFixed(1)}px,${(Bt-Ce*Math.cos(T)).toFixed(1)}px) rotate(${T.toFixed(4)}rad) scale(${At.toFixed(3)})`,F.style.opacity=(ze*fe).toFixed(3),F.style.zIndex=String(20-Math.abs(M-W)),F.classList.toggle("is-front",M===W),F.classList.toggle("is-hit",!!te?.has(l.list[M].id)),l.kind==="lora"&&F.classList.toggle("is-picked",t.selected.has(l.list[M].id))}for(let[M,T]of l.nodes)R.has(M)||(T.remove(),l.nodes.delete(M));s.classList.toggle("is-finding",!!te),p.style.left=(g>1?l.rot/(g-1)*100:50)+"%",g&&l.kind!=="ghost"&&(m.textContent=`${W+1} / ${l.total.toLocaleString()}`),(l.rot!==l.target||q)&&O()}let N=f=>{l.target=A(f,0,Math.max(0,l.list.length-1)),O()};function It(f,g,b=""){let x=k,S=document.createElement("div");k=S,S.className="ld-hero-card",S.style.setProperty("--c",f?G(f):"var(--color-library-empty-base)");let ee=(R,W,te)=>{if(!R)return;let q=new Image;q.onload=()=>{!e.aborted&&S===k&&(W.style.backgroundImage="url("+JSON.stringify(q.src)+")",te())},q.src=R};if(u.classList.remove("is-in"),f?(S.classList.add("is-blank"),ee(be(f)||P(f),S,()=>S.classList.remove("is-blank")),ee(P(f),u,()=>u.classList.add("is-in"))):oe(n`<b>${b}</b>`,S),h.append(S),g){let R=c/2-pe.w/2;S.animate([{transform:`translate(${g.x-R}px,${g.y-pe.y}px) scale(${g.w/pe.w},${g.h/pe.h})`,transformOrigin:"0 0",opacity:.4},{transform:"none",transformOrigin:"0 0",opacity:1}],{duration:760,easing:mt})}else S.animate([{opacity:0,transform:"scale(.9) translateY(30px)"},{opacity:1,transform:"none"}],{duration:600,easing:mt});x&&(x.animate([{opacity:1,transform:"none"},{opacity:0,transform:"scale(.86) translateY(40px)"}],{duration:420,easing:"ease-in"}).onfinish=()=>x.remove())}let Z={signal:e};o.addEventListener("wheel",f=>{if(!f.target.closest(".ld-sheet,.ld-show,textarea")){if(f.target.closest(".ld-strip")){d.scrollLeft+=f.deltaY||f.deltaX,f.preventDefault();return}f.preventDefault(),N(l.target+A((Math.abs(f.deltaY)>Math.abs(f.deltaX)?f.deltaY:f.deltaX)/100,-3,3)),clearTimeout(w),w=window.setTimeout(()=>N(Math.round(l.target)),140)}},{signal:e,passive:!1}),s.addEventListener("pointerdown",f=>{f.button||(E={x:f.clientX,at:l.target,moved:!1},s.setPointerCapture(f.pointerId))},Z),s.addEventListener("pointermove",f=>{if(!E)return;let g=(f.clientX-E.x)/v;Math.abs(g)>5&&(E.moved=!0),E.moved&&N(E.at-g/136)},Z),s.addEventListener("pointercancel",()=>{E=null},Z),s.addEventListener("pointerup",f=>{let g=E;if(E=null,!g)return;if(g.moved)return N(Math.round(l.target));let b=o.getRootNode().elementFromPoint(f.clientX,f.clientY)?.closest(".ld-rc");if(!b)return;let x=Number(b.dataset.i);if(l.kind==="lora"&&(t.choosing()||f.ctrlKey||f.metaKey))return t.pick(l.list[x]);if(x!==Math.round(l.target))return N(x);l.kind==="lora"?t.activate(l.list[x],Q(b.querySelector(".ld-rc-img").getBoundingClientRect())):l.kind==="pic"&&t.image(l.list[x].id)},Z);let ke=new ResizeObserver($e);return ke.observe(o),$e(),e.addEventListener("abort",()=>{ke.disconnect(),clearTimeout(w),cancelAnimationFrame(z)},{once:!0}),{hero:It,local:Q,set:St,turn:N,kick:O,ring:l,strip:d,count:m,search:f=>{J=f.length?new Set(f.map(g=>g.id)):null,O()}}}function yt(o,e,t){let a=(i,s,d,h)=>n`<button type="button" class=${"ld-show-line"+(h&&e===h?" is-now":"")}
    data-ld-show-do=${i} data-f=${h?.key??y}><span>${s}</span>${d===void 0?y:n`<em>${d.toLocaleString()}</em>`}</button>`;return n`<div class="ld-show-in">
      <header>
      <small>${r("라이브러리 · 모델","Library · Models")}</small>
      <h2>${r("무엇을 볼까요","What to show")}</h2>
      </header>
      <div class="ld-show-cols">
      <section>
      <h4>${r("모델 계열","Model family")}</h4>
      <div class="ld-show-scroll">${o.length?o.map(i=>a("fam",i.name,i.loras.length+i.bases.length,i)):n`<p>${r("아직 모델이 없어요","No models yet")}</p>`}</div>
      </section>
      <section>
      <h4>${r("다이얼 밖","Off the dial")}</h4>${a("aux",r("보조 모델","Auxiliary models"),t)}${a("folders",r("폴더 관리","Folders"))}
        <h4 class="is-next">${r("한꺼번에","Several at once")}</h4>${a("pick",r("로라 여러 개 고르기","Pick several LoRAs"))}</section>
      </div>
      </div>
      <button type="button" class="ld-show-close" data-ld-show-do="close" aria-label="${r("닫기","Close")}">✕</button>`}function wt(o,e,t){let a=e.length>0&&e.every(i=>t.has(i.id));return n`<b>${o?r(`${o}개 골랐어요`,`${o} picked`):r("고를 로라를 누르세요","Click the LoRAs to pick")}</b>
      <button type="button" data-ld-act="pick-all">${a?r("이 계열 풀기","Unpick this family"):r(`이 계열 ${e.length}개 전부`,`All ${e.length} of this family`)}</button>
      <i>
      </i>
      <button type="button" data-ld-act="pick-move" ?disabled=${!o}>${r("옮기기","Move")}</button>
      <button type="button" data-ld-act="pick-delete" class="is-risky" ?disabled=${!o}>${r("지우기","Delete")}</button>
      <i>
      </i>
      <button type="button" data-ld-act="pick-end">${r("그만두기","Done")}</button>`}function xt(o,e){if(!e)return n`<div class="ld-vacant-slot">
      </div>
      <div>
      <h3>${r(`“${o}”은(는) 아직 없어요`,`“${o}” is not here yet`)}</h3>
      <p>${r("내 라이브러리에는 없는 모델이에요.","This model is not in your library.")}<br>${r("Civitai에서 같은 이름을 찾아 받을 수 있어요.","You can look for the same name on Civitai and get it.")}</p>
      <button type="button" data-ld-act="civitai">${r("Civitai에서 찾아보기","Look on Civitai")}</button>
      </div>`;let t=e.version;if(!t)return n`<div class="ld-vacant-slot"></div><div>${e.error?n`<h3>${r("이 모델을 알아보지 못했어요","This model could not be looked up")}</h3><p>${e.error}</p><div class="ld-vacant-acts"><button type="button" class="is-quiet" data-ld-act="remote-close">${r("닫기","Close")}</button></div>`:n`<h3>${r("Civitai에서 알아보는 중…","Asking Civitai…")}</h3>`}</div>`;let a=(t.images||[]).find(s=>s.posterUrl||s.previewUrl?.startsWith("/api/civitai/media/")),i=a?.posterUrl||a?.previewUrl||"";return n`<div class="ld-vacant-slot" style=${i?"background:url("+JSON.stringify(i.startsWith("/api/civitai/media/")?i+"/thumbnail?size=320":i)+") center/cover":y}>
      </div>
      <div>
      <small>${r("아직 내 라이브러리에 없는 모델","Not in your library yet")}</small>
      <h3>${t.modelName||t.name||""}</h3>
      <p>${[t.name,t.baseModel,t.type].filter(Boolean).join(" · ")}</p>
      <div class="ld-vacant-acts">
      <button type="button" data-ld-act="remote-get">${r("내려받기","Download")}</button>${t.modelId?n`<a href="https://civitai.com/models/${encodeURIComponent(t.modelId)}?modelVersionId=${encodeURIComponent(t.id)}" target="_blank" rel="noreferrer">${r("Civitai에서 보기 ↗","View on Civitai ↗")}</a>`:""}<button type="button" class="is-quiet" data-ld-act="remote-close">${r("닫기","Close")}</button>
      </div>
      </div>`}function $t(o,e,t){if(!o)return n`<small>${r("모델","Models")}</small><h1>${r("아직 모델이 없어요","No models yet")}</h1><p>${r("오른쪽 위 폴더 관리에서 모델이 든 폴더를 추가하면 여기에 놓여요","Add a folder of models in Folders, top right, and they will stand here")}</p>`;let a=t||e;return n`<small>${o.name} · ${t&&!I(t)?r("로라","LoRA"):r("베이스 모델","Base model")}</small>
    <h1>${a?C(a):r("이 계열의 베이스 모델은 없어요","No base model of this family")}</h1>
    <p>${t?le(t)||t.file:e?n`${[le(e),B(e),Y(e.sizeBytes)].filter(Boolean).join(" · ")} · <em>${r("눌러서 자세히","Click for details")}</em>`:r("로라만 있어요","LoRAs only")}</p>`}function kt(o,e,t){let a=I(t),i=a?void 0:e,s=i&&P(i);return n`${i?n`<span style=${"background-image:"+(s?"url("+JSON.stringify(s)+"),":"")+'url("/public/models/model-no-preview.svg")'}></span>`:y}
    <div><small>${a?r("이 계열","This family"):r("베이스","Base")}</small><b>${i?C(i):o.name}</b><em>${r(`← 로라 ${o.loras.length}개로 돌아가기`,`← Back to ${o.loras.length} LoRAs`)}</em></div>`}function zt(o,e,t){return o.map(a=>n`<div class=${"ld-sg"+(a===e?" is-on":"")} data-f=${a.key}><small>${a.name} · ${a.loras.length}</small>
    <div>${(a.bases.length?a.bases:[void 0]).map(i=>n`<button type="button" class=${"ld-sb"+(i?" is-model":"")+(e===a&&i===t?" is-on":"")}
      data-f=${a.key} data-id=${i?.id||""} style=${"--c:"+(i?G(i):"var(--color-library-empty-strip)")} title=${i?C(i):a.name}>${i?ue(P(i),!0):n`<i>${r("베이스 없음","No base")}</i>`}</button>`)}</div></div>`)}var Mt=ie`
  :host{ position:relative; height:100%; min-height:0; line-height:1.5; }

  .library-dial{ position:absolute; inset:0; overflow:clip; background:var(--color-table-stage); color:var(--color-table-ink); font-size:var(--font-size-13); isolation:isolate; user-select:none; }
  button { font:inherit; color:inherit; background:none; border:0; padding:0; margin:0; cursor:pointer; }
  .library-dial svg{ fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; flex:none; }
  .ld-stage{ position:absolute; left:0; top:0; height:1080px; transform-origin:0 0; overflow:clip; --ease:cubic-bezier(.2,.9,.2,1); }
  .ld-tint{ position:absolute; inset:-12%; background:center/cover; filter:blur(90px) saturate(1.25) brightness(.36); opacity:0; transition:opacity 1.2s; }
  .ld-tint.is-in{ opacity:.9; }
  .ld-glow{ position:absolute; inset:0; background:radial-gradient(900px 620px at 50% 86%,var(--color-dial-1),var(--color-dial-2) 78%),linear-gradient(var(--color-dial-3),var(--color-dial-1) 26%,var(--color-dial-1) 70%,var(--color-dial-4)); }
  .ld-arc{ position:absolute; left:50%; top:1440px; width:0; height:0; pointer-events:none; }
  .ld-arc::before,.ld-arc::after{ content:""; position:absolute; border-radius:var(--radius-50pct); }
  .ld-arc::before{ left:-1100px; top:-1100px; width:2200px; height:2200px; border:1px solid var(--color-table-source-line); }
  .ld-arc::after{ left:-1226px; top:-1226px; width:2452px; height:2452px; border:1px dotted var(--color-records-2); }
  .ld-loading{ position:absolute; left:0; right:0; top:46%; margin:0; text-align:center; color:var(--color-table-loading); font-size:var(--font-size-14); }

  .ld-top{ position:absolute; left:0; right:0; top:20px; display:flex; justify-content:center; z-index:var(--layer-studio-words); pointer-events:none; }
  .ld-top>*{ pointer-events:auto; }

  .ld-crumb{ position:absolute; left:var(--library-edge,28px); top:44px; z-index:var(--layer-table-pick); white-space:nowrap; transition:opacity .3s; }
  .library-dial:has(.ld-stage.is-detail) .ld-crumb{ opacity:0; pointer-events:none; }

  .ld-show{ position:absolute; inset:0; z-index:var(--layer-studio-notice); padding:96px 44px 60px var(--library-edge,44px); background:var(--color-dial-5); backdrop-filter:blur(12px); opacity:0; pointer-events:none; overflow-y:auto; transition:opacity .35s; }
  .ld-show.is-on{ opacity:1; pointer-events:auto; }
  .ld-show-in{ transform:translateY(-14px); opacity:0; transition:transform .55s cubic-bezier(.2,.9,.2,1) .06s,opacity .4s .06s; }
  .ld-show.is-on .ld-show-in{ transform:none; opacity:1; }
  .ld-show header small{ font-size:var(--font-size-12); font-weight:600; letter-spacing:.04em; color:var(--color-library-accent); }
  .ld-show h2{ margin:8px 0 34px; font-size:var(--font-size-30); font-weight:300; color:var(--color-library-title); }
  .ld-show-cols{ display:flex; flex-wrap:wrap; gap:34px 72px; }
  .ld-show-cols section{ min-width:220px; max-width:360px; }
  .ld-show-cols section:first-child{ max-width:none; }
  .ld-show-cols h4{ margin:0 0 10px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.05em; color:var(--color-table-faint); }
  .ld-show-cols h4.is-next{ margin-top:26px; }
  .ld-show-cols p{ margin:0; font-size:var(--font-size-13-5); color:var(--color-table-dim); }

  .ld-show-scroll{ columns:2 220px; column-gap:64px; }
  .ld-show-scroll .ld-show-line{ break-inside:avoid; }
  .ld-show-line{ display:flex; align-items:baseline; gap:12px; width:100%; padding:7px 0; text-align:left; font-size:var(--font-size-16); color:var(--color-reel-28); transition:color .2s,padding .35s cubic-bezier(.2,.9,.2,1); }
  .ld-show-line:hover{ color:var(--color-table-white); padding-left:6px; }
  .ld-show-line.is-now{ color:var(--color-library-accent); }
  .ld-show-line span{ min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-show-line em{ flex:none; font-style:normal; font-size:var(--font-size-search-file); color:var(--color-table-faint); font-variant-numeric:tabular-nums; }
  .ld-show-close{ position:absolute; right:20px; top:16px; width:40px; height:40px; border-radius:var(--radius-50pct); font-size:var(--font-size-search-text); color:var(--color-table-dim); transition:color .2s,background .2s; }
  .ld-show-close:hover{ color:var(--color-table-white); background:var(--color-reel-5); }
  .ld-find{ display:flex; align-items:center; gap:10px; width:460px; height:46px; padding:0 20px; border-radius:var(--radius-pill); background:var(--color-reel-3); backdrop-filter:blur(18px); box-shadow:var(--shadow-reel-4); color:var(--color-table-dim); transition:width .45s var(--ease),color .3s; }
  .ld-find svg{ width:16px; height:16px; }
  .ld-find:focus-within{ width:560px; color:var(--color-library-accent); }
  .ld-find input{ flex:1; min-width:0; height:44px; padding:0; background:none; border:0; border-radius:0; outline:0; box-shadow:none; font:inherit; color:var(--color-library-title); }
  .ld-find input::placeholder{ color:var(--color-table-faint); }
  .ld-find-n{ font-size:var(--font-size-search-file); color:var(--color-table-loading); white-space:nowrap; }
  .ld-side{ position:absolute; right:30px; top:26px; z-index:var(--layer-studio-words); display:flex; gap:4px; }
  .ld-side button{ height:34px; padding:0 14px; border-radius:var(--radius-pill); font-size:var(--font-size-search-file); color:var(--color-table-dim); white-space:nowrap; transition:color .2s,background .2s; }
  .ld-side button:hover{ color:var(--color-table-white); background:var(--color-reel-5); }
  .ld-side i{ font-style:normal; color:var(--color-library-accent); margin-left:3px; }
  .ld-find-n button{ color:var(--color-library-accent); text-decoration:underline; text-underline-offset:3px; }

  .ld-scrub{ position:absolute; left:50%; top:86px; z-index:var(--layer-letter-gutter); display:flex; align-items:center; gap:14px; transform:translateX(-50%); font-size:var(--font-size-search-file); color:var(--color-table-loading); white-space:nowrap; }
  .ld-scrub b{ font-weight:500; color:var(--color-library-title); }
  .ld-scrub-bar{ position:relative; width:300px; height:22px; cursor:pointer; }
  .ld-scrub-bar::before{ content:""; position:absolute; left:0; right:0; top:10px; height:2px; border-radius:var(--radius-2); background:var(--color-records-2); }
  .ld-scrub-bar i{ position:absolute; top:5px; left:0; width:12px; height:12px; margin-left:-6px; border-radius:var(--radius-50pct); background:var(--color-library-accent); box-shadow:var(--shadow-dial-6); }
  .ld-scrub-n{ font-variant-numeric:tabular-nums; color:var(--color-table-faint); min-width:52px; }

  .ld-ring{ position:absolute; inset:0; z-index:var(--layer-curate-veil); touch-action:none; }
  .ld-rc{ position:absolute; left:-60px; top:-84px; width:120px; transform-origin:60px 84px; will-change:transform,opacity; text-align:center; }
  .ld-rc-img{ position:relative; display:block; width:120px; height:168px; border-radius:var(--radius-envelope); overflow:hidden; background:var(--c,var(--color-library-empty-card)); box-shadow:var(--shadow-dial-7); transition:box-shadow .3s; }
  .ld-rc-img img{ display:block; width:100%; height:100%; object-fit:cover; opacity:0; transition:opacity .5s; pointer-events:none; }
  .ld-rc-img img.is-in{ opacity:1; }
  .ld-rc-img b{ position:absolute; left:11px; right:11px; top:84px; font-weight:500; font-size:var(--font-size-13); line-height:1.3; color:var(--color-dial-8); text-align:left; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:4; -webkit-box-orient:vertical; overflow:hidden; }
  .ld-rc-name{ display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; height:28px; margin-top:8px; font-size:var(--font-size-studio-hint); line-height:14px; color:var(--color-dial-9); overflow-wrap:anywhere; transition:color .3s; }
  .ld-rc:hover .ld-rc-img{ box-shadow:var(--shadow-dial-10); }
  .ld-rc.is-front .ld-rc-img{ box-shadow:var(--shadow-dial-11); }
  .ld-rc.is-front .ld-rc-name{ color:var(--color-table-white); }
  .ld-rc.is-gone .ld-rc-img{ opacity:.4; }
  .ld-ring.is-finding .ld-rc:not(.is-hit){ filter:brightness(.3); }
  .ld-ring.is-finding .ld-rc.is-hit .ld-rc-img{ box-shadow:var(--shadow-dial-12); }
  .ld-ring.is-finding .ld-rc.is-hit .ld-rc-name{ color:var(--color-library-accent); }
  .ld-rc.is-pic .ld-rc-img{ height:150px; border-radius:var(--radius-table-tile); }

  .ld-hero{ position:absolute; left:50%; top:492px; width:240px; height:336px; margin-left:-120px; z-index:var(--layer-curate-count); }
  .ld-hero-card{ position:absolute; inset:0; border-radius:var(--radius-7); overflow:hidden; background:var(--c,var(--color-library-empty-card)) center/cover; box-shadow:var(--shadow-dial-13); cursor:pointer; transition:box-shadow .3s; }
  .ld-hero-card:hover{ box-shadow:var(--shadow-dial-14); }
  .ld-hero-card b{ position:absolute; left:22px; right:20px; bottom:22px; font-size:var(--font-size-22); font-weight:300; line-height:1.25; overflow-wrap:anywhere; white-space:pre-line; }
  .ld-hero-text{ position:absolute; left:50%; width:800px; margin-left:-400px; top:842px; z-index:var(--layer-curate-count); text-align:center; pointer-events:none; }
  .ld-hero-text small{ display:block; font-size:var(--font-size-11); letter-spacing:.12em; color:var(--color-library-accent); }
  .ld-hero-text h1{ display:block; line-height:1.17; margin:5px 0 3px; font-size:var(--font-size-dial-title); font-weight:400; letter-spacing:-.015em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--color-library-title); }
  .ld-hero-text p{ margin:0; font-size:var(--font-size-search-file); color:var(--color-table-loading); white-space:nowrap; }
  .ld-hero-text p em{ font-style:normal; color:var(--color-library-accent); }
  .ld-hero-text>*{ animation:ld-up .6s var(--ease) backwards; }
  .ld-hero-text>:nth-child(2){ animation-delay:.06s; }.ld-hero-text>:nth-child(3){ animation-delay:.12s; }
  @keyframes ld-up{from{ opacity:0; transform:translateY(12px); }}

  .ld-back{ position:absolute; left:50%; margin-left:-490px; top:650px; z-index:var(--layer-4); display:flex; align-items:center; gap:16px; text-align:left; opacity:0; pointer-events:none; transform:translateX(30px); transition:opacity .5s,transform .7s var(--ease); }
  .ld-stage.is-detail .ld-back{ opacity:1; pointer-events:auto; transform:none; }
  .ld-back span{ flex:none; width:86px; height:120px; border-radius:var(--radius-envelope); background:var(--color-dial-15) center/cover; box-shadow:var(--shadow-dial-16); transition:transform .4s var(--ease); }
  .ld-back:hover span{ transform:scale(1.05); }
  .ld-back small{ display:block; font-size:var(--font-size-11); letter-spacing:.1em; color:var(--color-table-dim); }
  .ld-back b{ display:block; max-width:170px; margin:4px 0 8px; font-size:var(--font-size-search-text); font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-back em{ font-style:normal; font-size:var(--font-size-12); color:var(--color-library-accent); }

  .ld-panel{ position:absolute; left:50%; margin-left:210px; top:496px; width:430px; z-index:var(--layer-4); opacity:0; pointer-events:none; }
  .ld-stage.is-detail .ld-panel{ opacity:1; pointer-events:auto; }
  .ld-panel>*{ opacity:0; transform:translateX(-14px); transition:opacity .5s,transform .6s var(--ease); }
  .ld-stage.is-detail .ld-panel>*{ opacity:1; transform:none; transition-delay:calc(.25s + var(--k,0) * 60ms); }
  .ld-have{ display:flex; align-items:center; gap:7px; font-size:var(--font-size-search-file); color:var(--color-library-accent); }
  .ld-have svg{ width:14px; height:14px; }
  .ld-have.is-gone{ color:var(--color-dial-17); }
  .ld-facts{ display:flex; gap:24px; margin-top:12px; padding:11px 0; border-top:1px solid var(--color-reel-26); border-bottom:1px solid var(--color-reel-26); }
  .ld-facts div{ font-size:var(--font-size-studio-hint); color:var(--color-table-dim); line-height:1.6; white-space:nowrap; min-width:0; overflow:hidden; text-overflow:ellipsis; }
  .ld-facts b{ display:block; font-size:var(--font-size-14); font-weight:400; color:var(--color-library-title); overflow:hidden; text-overflow:ellipsis; }
  .ld-h{ margin:14px 0 8px; font-size:var(--font-size-studio-hint); letter-spacing:.04em; color:var(--color-table-dim); }
  .ld-file{ display:block; width:100%; margin-top:12px; padding:0; text-align:left; background:none; border:0; color:inherit; cursor:copy; min-width:0; }
  .ld-file small{ display:block; font-size:var(--font-size-studio-hint); letter-spacing:.04em; color:var(--color-table-dim); margin-bottom:3px; }
  .ld-file b{ display:block; font-size:var(--font-size-13); font-weight:400; color:var(--color-library-title); overflow-wrap:anywhere; transition:color .18s ease; }
  .ld-file span{ display:block; margin-top:2px; font-size:var(--font-size-studio-hint); color:var(--color-table-dim); overflow-wrap:anywhere; line-height:1.45; }
  .ld-file:hover b,.ld-file:focus-visible b{ color:var(--color-library-accent); }
  .ld-words{ display:flex; flex-wrap:wrap; gap:6px; max-height:62px; overflow:hidden; }
  .ld-words button{ max-width:200px; padding:5px 10px; border-radius:var(--radius-pill); font-size:var(--font-size-12); color:var(--color-dial-18); background:var(--color-reel-5); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:background .2s,color .2s; }
  .ld-words button:hover{ background:var(--color-library-accent); color:var(--color-table-dark); }
  .ld-none{ font-size:var(--font-size-12); color:var(--color-table-faint); }
  .ld-acts{ display:flex; flex-wrap:wrap; gap:8px; margin-top:18px; }
  .ld-acts button,.ld-acts a{ display:flex; align-items:center; height:38px; padding:0 16px; border-radius:var(--radius-pill); font-size:var(--font-size-13); color:var(--color-table-ink); text-decoration:none; white-space:nowrap; box-shadow:var(--shadow-dial-19); transition:background .2s; }
  .ld-acts button:hover,.ld-acts a:hover{ background:var(--color-reel-26); }
  .ld-acts .is-main{ background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; box-shadow:none; }
  .ld-acts .is-main:hover{ background:var(--color-dial-20); }
  .ld-note{ display:flex; align-items:flex-start; gap:10px; margin-top:14px; }
  .ld-note label{ display:block; min-width:0; }
  .ld-note span{ display:block; margin-bottom:6px; font-size:var(--font-size-studio-hint); letter-spacing:.04em; color:var(--color-table-dim); }
  .ld-note span i{ font-style:normal; color:var(--color-library-accent); letter-spacing:0; }
  .ld-str{ flex:none; width:96px; }
  .ld-memo{ flex:1; }

  .ld-note :is(input,textarea){ display:block; width:100%; height:38px; min-height:0; margin:0; padding:9px 12px; border:0; border-radius:var(--radius-9); outline:0; box-shadow:none; background:var(--color-dial-21); font:inherit; font-size:var(--font-size-13); line-height:20px; color:var(--color-library-title); resize:none; user-select:text; transition:background .2s; }
  .ld-note :is(input,textarea):hover{ background:var(--color-reel-5); }
  .ld-note :is(input,textarea):focus{ background:var(--color-reel-25); box-shadow:var(--shadow-table-input-active); }
  .ld-note input{ font-variant-numeric:tabular-nums; appearance:textfield; -moz-appearance:textfield; }
  .ld-note input::-webkit-inner-spin-button{ display:none; }
  .ld-note :is(input,textarea)::placeholder{ color:var(--color-dial-22); }
  .ld-memo textarea:focus{ height:78px; }
  .ld-memo textarea{ scrollbar-width:none; overflow:hidden; }
  .ld-memo textarea:focus{ overflow:auto; }
  .ld-foot{ display:flex; align-items:center; gap:9px; margin-top:14px; font-size:var(--font-size-12); color:var(--color-table-dim); }
  .ld-foot i{ font-style:normal; color:var(--color-table-dot); }
  .ld-foot button{ color:var(--color-table-loading); transition:color .2s; }
  .ld-foot button:hover{ color:var(--color-table-white); text-decoration:underline; text-underline-offset:3px; }
  .ld-foot button[data-ld-act=delete]:hover,.ld-foot button[data-ld-act=record]:hover{ color:var(--color-dial-23); }
  .ld-busy{ color:var(--color-library-accent); }
  .ld-busy::before{ content:""; display:inline-block; width:7px; height:7px; margin-right:8px; border-radius:var(--radius-50pct); background:var(--color-library-accent); animation:ld-pulse 1.1s ease-in-out infinite; }
  @keyframes ld-pulse{50%{ opacity:.25; }}
  .ld-rc.is-ghost{ cursor:default; }
  .ld-rc.is-ghost .ld-rc-img{ background:var(--color-dial-24); box-shadow:var(--shadow-dial-25); }
  .ld-rc.is-ghost.is-front .ld-rc-img{ box-shadow:var(--shadow-dial-26); animation:ld-breathe 2.6s ease-in-out infinite; }
  .ld-rc.is-ghost .ld-rc-img b{ top:52px; left:14px; right:14px; text-align:center; font-weight:400; font-size:var(--font-size-12); color:var(--color-table-loading); }

  .ld-sheet{ position:absolute; right:0; top:0; bottom:0; width:520px; z-index:var(--layer-9); display:flex; flex-direction:column; padding:26px 0 0; background:var(--color-dial-27); backdrop-filter:blur(26px); box-shadow:var(--shadow-dial-28); transform:translateX(104%); transition:transform .55s var(--ease); user-select:text; }
  .ld-sheet.is-on{ transform:none; }
  .ld-sheet header{ display:flex; align-items:flex-start; justify-content:space-between; padding:0 30px; }
  .ld-sheet small{ font-size:var(--font-size-studio-hint); color:var(--color-table-dim); }
  .ld-sheet h3{ margin:4px 0 0; font-size:var(--font-size-dial-title); font-weight:300; letter-spacing:-.02em; color:var(--color-library-title); }
  .ld-sheet h3 i{ font-style:normal; font-size:var(--font-size-14); color:var(--color-library-accent); }
  .ld-sheet header button{ width:36px; height:36px; border-radius:var(--radius-50pct); color:var(--color-table-loading); display:grid; place-items:center; }
  .ld-sheet header button:hover{ background:var(--color-reel-5); color:var(--color-table-white); }
  .ld-sheet-find{ display:block; margin:18px 30px 6px; }
  .ld-sheet-find input{ width:100%; height:40px; padding:0 14px; border:0; border-radius:var(--radius-10); outline:0; box-shadow:none; background:var(--color-dial-21); font:inherit; font-size:var(--font-size-13); color:var(--color-library-title); }
  .ld-sheet-find input:focus{ background:var(--color-reel-25); box-shadow:var(--shadow-table-input-active); }
  .ld-sheet-list{ flex:1; min-height:0; overflow-y:auto; padding:4px 18px 30px; scrollbar-width:thin; }
  .ld-sheet-list h4{ position:sticky; top:0; margin:0; padding:16px 12px 7px; font-size:var(--font-size-studio-hint); font-weight:500; letter-spacing:.06em; color:var(--color-table-dim); background:linear-gradient(var(--color-dial-29) 70%,transparent); }
  .ld-sheet-list h4 i{ font-style:normal; color:var(--color-dial-30); margin-left:4px; }
  .ld-sheet-list .ld-none{ padding:24px 12px; }
  .ld-aux{ display:flex; align-items:baseline; justify-content:space-between; gap:16px; width:100%; padding:8px 12px; border-radius:var(--radius-8); text-align:left; transition:background .15s; }
  .ld-aux:hover{ background:var(--color-records-3); }
  .ld-aux b{ min-width:0; font-weight:400; font-size:var(--font-size-13-5); color:var(--color-dial-18); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-aux span{ flex:none; font-size:var(--font-size-12); color:var(--color-table-faint); font-variant-numeric:tabular-nums; }
  .ld-aux.is-gone b{ color:var(--color-table-dim); }.ld-aux.is-gone span{ color:var(--color-dial-17); }
  .ld-stage.is-detail .ld-hero-text{ width:380px; margin-left:-190px; }
  .ld-stage.is-detail .ld-hero-text h1{ font-size:var(--font-size-studio-kind); line-height:1.25; white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }

  .ld-strip{ position:absolute; left:0; right:0; bottom:0; height:138px; z-index:var(--layer-letter-gutter); display:flex; align-items:flex-end; gap:7px; padding:0 60px 22px; overflow-x:auto; scrollbar-width:none; scroll-behavior:smooth; transition:opacity .5s; mask-image:linear-gradient(90deg,transparent,var(--color-search-video) 70px,var(--color-search-video) calc(100% - 70px),transparent); }
  .ld-strip::-webkit-scrollbar{ display:none; }
  .ld-stage.is-detail .ld-strip{ opacity:.25; pointer-events:none; }
  .ld-strip::before,.ld-strip::after{ content:""; flex:none; width:calc(50% - 90px); height:1px; }
  .ld-sg{ flex:none; display:flex; flex-direction:column; gap:14px; margin-right:13px; }
  .ld-sg small{ font-size:var(--font-size-11); color:var(--color-table-faint); white-space:nowrap; transition:color .3s; }
  .ld-sg.is-on small{ color:var(--color-library-accent); }
  .ld-sg div{ display:flex; gap:5px; align-items:flex-end; }
  .ld-sb{ position:relative; flex:none; width:54px; height:76px; border-radius:var(--radius-4); overflow:hidden; background:var(--c,var(--color-library-empty-card)); box-shadow:var(--shadow-dial-31); opacity:.55; transform-origin:50% 100%; transition:transform .45s var(--ease),opacity .3s,box-shadow .3s; }
  .ld-sb img{ display:block; width:100%; height:100%; object-fit:cover; opacity:0; transition:opacity .5s; }
  .ld-sb img.is-in{ opacity:1; }
  .ld-sb i{ position:absolute; inset:auto 5px 5px 5px; font-style:normal; font-size:var(--font-size-9-5); line-height:1.2; color:var(--color-dial-32); text-align:left; overflow-wrap:anywhere; max-height:46px; overflow:hidden; }
  .ld-sb:hover{ opacity:1; transform:translateY(-5px) scale(1.07); }
  .ld-sb.is-on{ opacity:1; transform:translateY(-6px) scale(1.1); box-shadow:var(--shadow-dial-33); }

  .ld-vacant{ position:absolute; left:50%; top:330px; z-index:var(--layer-table-pick); display:flex; align-items:flex-end; gap:28px; transform:translate(-50%,20px); opacity:0; pointer-events:none; transition:opacity .5s,transform .7s var(--ease); white-space:nowrap; }
  .ld-vacant.is-on{ opacity:1; pointer-events:auto; transform:translate(-50%,0); }
  .ld-vacant-slot{ width:120px; height:168px; border-radius:var(--radius-envelope); border:1px dashed var(--color-dial-34); animation:ld-breathe 2.6s ease-in-out infinite; }
  @keyframes ld-breathe{50%{ box-shadow:var(--shadow-dial-35); border-color:var(--color-library-accent); }}
  .ld-vacant h3{ margin:0 0 8px; font-size:var(--font-size-wall-min); font-weight:300; letter-spacing:-.02em; color:var(--color-library-title); max-width:640px; white-space:normal; }
  .ld-vacant p{ margin:0 0 18px; color:var(--color-table-loading); font-size:var(--font-size-14); line-height:1.6; }
  .ld-vacant button{ height:40px; padding:0 20px; border-radius:var(--radius-pill); background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; }
  .ld-stage.is-vacant :is(.ld-ring,.ld-hero,.ld-hero-text,.ld-scrub){ opacity:.12; transition:opacity .5s; }
  @container style(--motion:reduced){.ld-hero-text>*,.ld-vacant-slot{ animation:none; }}

  .ld-side button.is-on{ color:var(--color-table-dark); background:var(--color-library-accent); }
  .library-dial.is-picking .ld-stage.is-detail .ld-tray{ display:none; }
  .ld-rc-img u{ position:absolute; right:7px; top:7px; width:22px; height:22px; border-radius:var(--radius-50pct); background:var(--color-library-accent) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23141412' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 12.5 4 4 8-9'/%3E%3C/svg%3E") center/14px no-repeat; transform:scale(0); transition:transform .3s var(--ease); }
  .ld-rc.is-picked .ld-rc-img u{ transform:none; }
  .ld-rc.is-picked .ld-rc-img,.ld-rc.is-picked.is-front .ld-rc-img{ box-shadow:var(--shadow-dial-36); }
  .library-dial.is-picking .ld-rc:not(.is-picked) .ld-rc-img{ filter:brightness(.72); }
  .ld-tray{ position:absolute; left:50%; top:124px; z-index:var(--layer-studio-words); display:flex; align-items:center; gap:4px; height:44px; padding:0 8px 0 20px; border-radius:var(--radius-pill); background:var(--color-dial-37); backdrop-filter:blur(18px); box-shadow:var(--shadow-dial-38); white-space:nowrap; opacity:0; pointer-events:none; transform:translate(-50%,-10px); transition:opacity .3s,transform .5s var(--ease); }
  .ld-tray.is-on{ opacity:1; pointer-events:auto; transform:translate(-50%,0); }
  .ld-tray b{ margin-right:10px; font-weight:500; font-size:var(--font-size-13); color:var(--color-library-accent); }
  .ld-tray i{ width:1px; height:16px; margin:0 6px; background:var(--color-wave-14); }
  .ld-tray button{ height:30px; padding:0 12px; border-radius:var(--radius-pill); font-size:var(--font-size-search-file); color:var(--color-dial-18); transition:background .2s,color .2s; }
  .ld-tray button:hover{ background:var(--color-reel-25); }
  .ld-tray button.is-risky:hover{ color:var(--color-dial-23); }
  .ld-tray button:disabled{ opacity:.35; pointer-events:none; }
  .ld-aux.is-open{ background:var(--color-records-3); }
  .ld-aux-more{ padding:2px 12px 12px; }
  .ld-aux-more small{ display:block; font-size:var(--font-size-studio-hint); line-height:1.5; color:var(--color-table-faint); overflow-wrap:anywhere; }
  .ld-aux-more .ld-foot{ margin-top:8px; }
  .ld-sheet-bar{ display:flex; align-items:center; justify-content:space-between; margin:18px 30px 8px; }
  .ld-sheet-bar button{ font-size:var(--font-size-search-file); color:var(--color-table-dim); transition:color .2s; }
  .ld-sheet-bar button:hover{ color:var(--color-table-white); }
  .ld-sheet-bar .ld-add{ display:flex; align-items:center; gap:7px; height:36px; padding:0 16px 0 12px; border-radius:var(--radius-pill); background:var(--color-library-accent); color:var(--color-table-dark); font-size:var(--font-size-13); font-weight:600; }
  .ld-sheet-bar .ld-add:hover{ color:var(--color-table-dark); background:var(--color-dial-20); }
  .ld-sheet-bar .ld-add:disabled{ opacity:.5; }
  .ld-src{ padding:13px 12px 12px; border-top:1px solid var(--color-table-source-line); display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:14px; }
  .ld-src-head{ display:flex; align-items:baseline; gap:14px; justify-content:flex-start; }
  .ld-src-head b{ min-width:0; font-weight:500; font-size:var(--font-size-14); color:var(--color-library-title); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-src-head em{ flex:none; font-style:normal; font-size:var(--font-size-search-file); color:var(--color-table-loading); font-variant-numeric:tabular-nums; margin-left:auto; }
  .ld-src small{ display:block; margin-top:2px; font-size:var(--font-size-studio-hint); color:var(--color-table-faint); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; direction:rtl; text-align:left; }
  .ld-src p{ margin:6px 0 0; font-size:var(--font-size-12); color:var(--color-table-dim); grid-row:3; grid-column:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-src.is-running p{ color:var(--color-library-accent); }.ld-src.is-error p{ color:var(--color-dial-17); }.ld-src.is-paused p{ color:var(--color-dial-39); }
  .ld-src u{ display:block; height:2px; margin-top:8px; border-radius:var(--radius-2); background:var(--color-reel-25); overflow:hidden; text-decoration:none; grid-row:4; grid-column:1/-1; }
  .ld-src u s{ display:block; height:100%; background:var(--color-library-accent); transition:width .6s; }
  .ld-src .ld-foot{ grid-row:3; grid-column:2; margin-top:6px; flex-wrap:nowrap; opacity:0; transition:opacity .2s; }
  .ld-src:is(:hover,:focus-within,.is-asking,.is-running,.is-paused,.library-dial.is-error) .ld-foot{ opacity:1; }
  .ld-foot button.is-risky:hover{ color:var(--color-dial-23); }
  .ld-foot button:disabled{ opacity:.4; pointer-events:none; }
  .ld-src-gone{ display:flex; align-items:center; justify-content:space-between; gap:14px; margin:6px 12px 14px; font-size:var(--font-size-search-file); line-height:1.5; color:var(--color-dial-17); }
  .ld-src-gone button{ flex:none; height:30px; padding:0 12px; border-radius:var(--radius-pill); font-size:var(--font-size-search-file); color:var(--color-dial-17); box-shadow:var(--shadow-dial-40); }
  .ld-src-gone button:hover{ background:var(--color-dial-41); }
  .ld-src-head,.ld-src small{ grid-column:1/-1; }
  .ld-src.is-asking .ld-foot{ grid-row:4; grid-column:1/-1; flex-wrap:wrap; }
  .ld-class{ margin-top:10px; padding-top:10px; border-top:1px solid var(--color-reel-5); }
  .ld-class small{ display:block; margin-bottom:8px; font-size:var(--font-size-studio-hint); color:var(--color-table-dim); }
  .ld-class-row{ display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
  .ld-class-row.is-sub{ margin-top:8px; }
  .ld-class-row span{ margin-right:4px; font-size:var(--font-size-studio-hint); color:var(--color-table-dim); }
  .ld-class-row button{ height:28px; padding:0 12px; border-radius:var(--radius-pill); font-size:var(--font-size-12); color:var(--color-table-folder); box-shadow:var(--shadow-dial-42); transition:background .2s,color .2s; }
  .ld-class-row button:hover{ background:var(--color-reel-5); }
  .ld-class-row button.is-on{ background:var(--color-library-accent); color:var(--color-table-dark); font-weight:600; box-shadow:none; }
  .ld-class-err{ display:block; margin-top:8px; font-size:var(--font-size-12); color:var(--color-dial-17); }
  .ld-class .ld-foot{ margin-top:10px; }
  .ld-stage.is-detail:has(.ld-panel .ld-class) .ld-strip{ opacity:0; }
  .ld-src p b{ font-weight:400; color:var(--color-library-accent); }
  .ld-src-head i{ flex:none; font-style:normal; font-size:var(--font-size-11); color:var(--color-library-accent); white-space:nowrap; }
  .ld-vacant small{ display:block; margin-bottom:6px; font-size:var(--font-size-studio-hint); letter-spacing:.04em; color:var(--color-library-accent); }
  .ld-vacant-acts{ display:flex; align-items:center; gap:8px; }
  .ld-vacant-acts a{ display:flex; align-items:center; height:40px; padding:0 18px; border-radius:var(--radius-pill); color:var(--color-table-ink); text-decoration:none; box-shadow:var(--shadow-dial-19); }
  .ld-vacant-acts a:hover{ background:var(--color-reel-26); }
  .ld-vacant-acts button.is-quiet{ background:none; color:var(--color-table-loading); font-weight:400; }
  .ld-vacant-acts button.is-quiet:hover{ color:var(--color-table-white); }
  .ld-works{ display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:9px; }
  .ld-works span{ margin-right:4px; font-size:var(--font-size-studio-hint); color:var(--color-table-dim); }
  .ld-works button{ max-width:220px; height:26px; padding:0 11px; border-radius:var(--radius-pill); font-size:var(--font-size-12); color:var(--color-dial-18); background:var(--color-reel-5); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:background .2s,color .2s; }
  .ld-works button:hover{ background:var(--color-library-accent); color:var(--color-table-dark); }
  .ld-found{ margin:4px 30px 10px; padding:12px 14px; border-radius:var(--radius-12); background:var(--color-dial-43); }
  .ld-found p{ margin:0; font-size:var(--font-size-search-file); color:var(--color-table-loading); }
  .ld-found-row{ display:flex; align-items:center; justify-content:space-between; gap:14px; margin-top:10px; }
  .ld-found-row div{ min-width:0; }
  .ld-found-row b{ display:block; font-weight:500; font-size:var(--font-size-13); color:var(--color-library-title); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-found-row small{ display:block; font-size:var(--font-size-studio-hint); color:var(--color-table-faint); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .ld-found-row button{ flex:none; height:30px; padding:0 14px; border-radius:var(--radius-pill); font-size:var(--font-size-search-file); font-weight:600; color:var(--color-table-dark); background:var(--color-library-accent); }
  .ld-found-row button:disabled{ opacity:.5; }

  .ld-rc:not(.is-pic) .ld-rc-img,.ld-hero-card.is-blank,.ld-sb.is-model{ background:var(--c,var(--color-library-empty-card)) url("/public/models/model-no-preview.svg") center/cover; }
  .ld-rc:not(.is-pic) .ld-rc-img b{ display:none; }

  .ld-src p.ld-src-out{ grid-row:5; grid-column:1/-1; color:var(--color-table-dim); }
  .ld-src .ld-src-out b{ font-weight:400; color:var(--color-dial-39); }
  .ld-inner{ grid-row:6; grid-column:1/-1; margin:12px 0 2px; padding-left:12px; border-left:1px solid var(--color-dial-44); }
  .ld-inner.is-open{ animation:ld-inner-in .32s cubic-bezier(.2,.8,.2,1); }
  @keyframes ld-inner-in{from{ opacity:0; transform:translateY(-6px); }to{ opacity:1; transform:none; }}
  .ld-inner nav{ display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-bottom:6px; font-size:var(--font-size-12); }
  .ld-inner nav i{ font-style:normal; color:var(--color-table-dot); }
  .ld-inner nav button{ color:var(--color-table-loading); transition:color .2s; }
  .ld-inner nav button:last-child{ color:var(--color-library-title); }
  .ld-inner nav button:hover{ color:var(--color-library-accent); }
  .ld-inner-rows{ max-height:320px; overflow-y:auto; scrollbar-width:thin; }
  .ld-inner.is-loading .ld-inner-rows{ opacity:.55; transition:opacity .2s; }
  .ld-inner-row{ display:grid; grid-template-columns:minmax(0,1fr) auto 84px; align-items:center; gap:12px; height:34px; padding:0 4px 0 2px; border-radius:var(--radius-8); transition:background .18s; }
  .ld-inner.is-fresh .ld-inner-row{ animation:ld-inner-row .35s cubic-bezier(.2,.8,.2,1) both; animation-delay:calc(var(--i) * 22ms); }
  @keyframes ld-inner-row{from{ opacity:0; transform:translateX(-8px); }to{ opacity:1; transform:none; }}
  .ld-inner-row:hover{ background:var(--color-wave-8); }
  .ld-inner-name{ min-width:0; text-align:left; font-size:var(--font-size-13); color:var(--color-dial-45); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:color .2s; }
  .ld-inner-name:hover{ color:var(--color-library-accent); }
  .ld-inner-row em{ font-style:normal; font-size:var(--font-size-12); color:var(--color-table-dim); font-variant-numeric:tabular-nums; }
  .ld-inner-flip{ justify-self:end; height:26px; padding:0 11px; border-radius:var(--radius-pill); font-size:var(--font-size-12); color:var(--color-table-loading); background:var(--color-records-3); opacity:0; transition:opacity .18s,background .18s,color .18s; }
  .ld-inner-row:hover .ld-inner-flip,.ld-inner-row.is-out .ld-inner-flip,.ld-inner-flip:focus-visible{ opacity:1; }
  .ld-inner-flip:hover{ background:var(--color-dial-46); color:var(--color-dial-23); }
  .ld-inner-row.is-out .ld-inner-flip{ color:var(--color-library-accent); background:var(--color-dial-47); }
  .ld-inner-row.is-out .ld-inner-flip:hover{ background:var(--color-dial-48); }
  .ld-inner-flip:disabled{ opacity:.35; pointer-events:none; }
  .ld-inner-row.is-out .ld-inner-name{ color:var(--color-table-quiet); text-decoration:line-through; text-decoration-color:var(--color-dial-49); }
  .ld-inner-row.is-out em{ color:var(--color-dial-39); }
  .ld-inner-note{ margin:6px 0; font-size:var(--font-size-12); color:var(--color-table-dim); }
  .ld-src .ld-inner-hint{ margin:8px 0 0; font-size:var(--font-size-studio-hint); color:var(--color-table-quiet); }
  .ld-src-open{ flex:none; display:inline-flex; align-items:center; gap:3px; margin-left:-6px; font-size:var(--font-size-12); color:var(--color-table-dim); transition:color .2s; }
  .ld-src-open svg{ fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; transition:transform .25s cubic-bezier(.2,.8,.2,1); }
  .ld-src-open:hover,.ld-src-open.is-on{ color:var(--color-library-accent); }
  .ld-src-open.is-on svg{ transform:rotate(90deg); }

  .ld-str-hint{ margin-top:6px; padding:0; border:0; background:none; font:inherit; font-size:var(--font-size-13); line-height:1.5; color:var(--color-table-ink); white-space:nowrap; cursor:pointer; opacity:.8; transition:opacity .2s; }
  .ld-str-hint:hover{ opacity:1; text-decoration:underline; }
`;var Ct,K=class extends re{static styles=[ae,Mt,He,Ve];context;life=new AbortController;signal=this.life.signal;data=xe([]);loaded=!1;failed=!1;selected=new Set;choosing=!1;sheet=!1;menu=!1;family;baseModel;detail;panel;folders;arc;query="";hits=[];hit=0;aux=0;remote;revision=0;timer=0;records;refresh=()=>{this.signal.aborted||this.requestUpdate()};files=new Ye(this.signal,this.refresh,()=>{this.reload()},e=>this.context.toast(e));place(){if(this.family)return{family:this.family.key,base:this.baseModel?.id,at:this.detail?.at??Math.round(this.arc.ring.target),id:this.detail?.m.id}}firstUpdated(){let{door:e,toast:t,chooseFolder:a,openImage:i}=this.context;this.panel=new de(this.signal,this.refresh,this.reload,t),this.folders=new he(this.signal,this.refresh,this.reload,t,a),this.arc=bt(this.renderRoot.querySelector(".library-dial"),this.signal,{activate:(s,d)=>this.show(s,d),pick:s=>this.pick(s),image:i,choosing:()=>this.choosing,selected:this.selected}),e.open=s=>{this.loaded?this.open(s):e.want=s},e.close=()=>{this.dismissRemote(!0),this.leave()},window.addEventListener("keydown",this.keys,{signal:this.signal}),Ie(this,()=>this.leave(),s=>s.composedPath()[0].matches(".ld-ring,.ld-stage"),()=>!this.detail||this.menu||this.sheet||!!this.folders.shown||!!this.remote),this.reload()}disconnectedCallback(){this.family&&(Ct={...this.place(),id:void 0}),this.panel?.reset(),this.life.abort(),clearTimeout(this.timer);let{door:e}=this.context;e.open=e.close=null,rt(),super.disconnectedCallback()}reload=async()=>{let e=++this.revision;clearTimeout(this.timer);try{let{items:t,refreshing:a}=await Xe(this.signal);if(this.signal.aborted||e!==this.revision)return;let i=!this.loaded,s=i?Ct:this.place();this.panel.reset(),this.loaded=!0,this.failed=!1,this.selected.clear(),this.choosing=!1,this.data=xe(t),this.family=this.baseModel=this.detail=void 0;let{groups:d,fams:h,byId:u}=this.data,p=s&&h.get(s.family),m=p||d[0];if(m?this.browse(m,p&&s?.base?u.get(s.base):void 0,void 0,p?s?.at:void 0):(this.arc.set([],"lora"),this.arc.count.textContent=""),this.match(),s?.id){let v=u.get(s.id);v&&!j(v)?this.show(v,void 0,!0):this.context.onDetailChange?.(null)}let{door:l}=this.context,c=l.want;if(l.want="",l.aux&&(l.aux=!1,this.auxiliary()),c?this.open(c):i&&/[?&]civitai=sync\b/.test(location.hash)&&this.shed(),a){let v=()=>{this.timer=window.setTimeout(()=>{this.choosing?v():this.reload()},3e3)};v()}}catch(t){this.loaded?this.signal.aborted||this.context.toast(t.message,{kind:"error"}):this.failed=!0}this.refresh()};browse(e,t,a,i,s=!1){let d=t&&e.bases.includes(t)?t:e.bases[0],h=this.family!==e||this.baseModel!==d||!!this.detail;this.detail&&!s&&this.context.onDetailChange?.(null),this.panel.reset(),this.family=e,this.baseModel=d,this.detail=void 0,h&&this.arc.hero(d,a,e.name+`
`+r("베이스 없음","No base model")),this.arc.set(e.loras,"lora",A(i??Math.min(6,Math.floor((e.loras.length-1)/2)),0,Math.max(0,e.loras.length-1))),e.loras.length||(this.arc.count.textContent=r("로라 없음","No LoRAs")),this.refresh(),this.updateComplete.then(()=>{let u=this.arc.strip,p=u.querySelector(".ld-sb.is-on");p&&(u.scrollLeft=p.offsetLeft-u.clientWidth/2+27)})}show(e,t,a=!1){let i=this.data.fams.get(e.family);if(!i)return;let s=I(e),d=i.loras.indexOf(e);(this.family!==i||s&&this.baseModel!==e||this.detail)&&this.browse(i,s?e:this.baseModel,void 0,s?void 0:d,!0);let h=this.detail={m:e,at:s?Math.round(this.arc.ring.target):d};s||this.arc.hero(e,t),this.panel.open(e),this.arc.set([],"pic"),this.arc.count.textContent=r("찾는 중…","Looking…"),a||this.context.onDetailChange?.({type:"model",id:e.id}),this.refresh(),_e(e.id,this.signal).then(u=>{if(this.signal.aborted||h!==this.detail)return;let p=u.items||[];p.length?this.arc.set(p,"pic",Math.min(3,Math.floor(p.length/2)),u.total||p.length):(this.arc.set(Array.from({length:5},()=>({id:""})),"ghost",2,0),this.arc.count.textContent=r("아직 없어요","None yet"))},()=>{h===this.detail&&(this.arc.count.textContent="")})}leave(){this.detail&&this.family&&this.browse(this.family,this.baseModel,void 0,this.detail.at)}open=e=>{if(this.detail?.m.id===e)return;let t=this.data.byId.get(e);if(t){if(this.dismissRemote(!0),!j(t))return this.show(t,void 0,!0);this.auxiliary(),this.panel.expand(t),this.updateComplete.then(()=>this.renderRoot.querySelector('[data-ld-aux="'+CSS.escape(e)+'"]')?.scrollIntoView({block:"center"}))}else if(/^civitai:[1-9]\d*$/.test(e)){this.query="",this.match();let a={};this.remote=a,this.refresh(),Ne(Number(e.slice(8)),this.signal).then(i=>{a.version=i},i=>{a.error=i.message}).finally(this.refresh)}else this.context.toast(r("이 모델은 라이브러리에 없어요","This model is not in your library"))};dismissRemote(e=!1){this.remote&&(this.remote=void 0,this.refresh(),e||this.context.onDetailChange?.(null))}match(){let e=this.query.trim();this.hits=e?this.data.items.filter(t=>!j(t)&&X(e,t)):[],this.aux=e?this.data.aux.filter(t=>X(e,t)).length:0,this.hit=0,this.arc.search(this.hits)}go(e){let t=this.hits.length;if(!t)return;this.hit=(e+t)%t;let a=this.hits[this.hit],i=this.data.fams.get(a.family);I(a)?this.browse(i,a):i===this.family&&!this.detail?this.arc.turn(i.loras.indexOf(a)):this.browse(i,this.baseModel,void 0,i.loras.indexOf(a)),this.refresh()}search(e){this.dismissRemote(),this.query=e,this.match(),this.go(0),this.refresh()}closeSheet(){this.sheet=!1,this.panel.auxOpen="",this.folders.close()}auxiliary(e=""){this.closeSheet(),this.panel.q=e,this.sheet=!0,this.refresh()}shed(){this.sheet=!1,this.folders.open()}get available(){return this.family?.loras.filter(ye)||[]}picking(e){e?this.leave():this.selected.clear(),this.choosing=e,this.refresh(),this.arc.kick()}pick(e){if(!ye(e))return this.context.toast(r("파일이 없거나 앱이 관리하는 모델은 고를 수 없어요","A model with no file, or one the app manages, cannot be picked"));this.selected.has(e.id)?this.selected.delete(e.id):this.selected.add(e.id),this.picking(!0)}get gone(){return this.data.items.filter(e=>e.availability==="missing"&&D(e))}file(e,t){t.length&&(e==="record"?(this.records=new We(t,this.signal,this.refresh,(a,i)=>{i&&(this.records=void 0),a.size&&this.reload(),this.refresh()},"model"),this.refresh()):this.files.open(e==="move",t.map(a=>({kind:"model",assetId:a.id,name:a.name,file:a.file,path:a.path}))))}keys=e=>{if(e.defaultPrevented||this.renderRoot.querySelector("dialog[open]"))return;let t=e.composedPath()[0];if(e.key==="Escape"){if(this.menu)this.menu=!1;else if(this.sheet||this.folders.shown)this.closeSheet();else if(this.remote)this.dismissRemote();else if(this.choosing)this.picking(!1);else if(t.matches?.("[data-ld-memo],[data-ld-strength]"))t.blur();else if(this.detail)this.leave();else if(this.query)this.search("");else return;e.preventDefault(),this.refresh();return}if(e.key==="Enter"&&this.hits.length&&t.matches?.(".ld-find input")){this.go(this.hit+(e.shiftKey?-1:1)),e.preventDefault();return}t.closest?.("input,textarea,select,[contenteditable]")||(e.key==="ArrowRight"||e.key==="ArrowLeft")&&this.arc.turn(Math.round(this.arc.ring.target)+(e.key==="ArrowRight"?1:-1))};act(e){let t=e.target,a=t.closest("button"),i=a?.dataset||{},s=i.ldAct||"",d=i.id||"",{byId:h,fams:u}=this.data,p=d?h.get(d):this.detail?.m,m=this.context;if(t.closest(".ld-show")){let c=i.ldShowDo;if(!c&&!t.matches(".ld-show"))return;if(this.menu=!1,this.refresh(),c==="fam"){let v=u.get(i.f||"");v&&this.browse(v,this.baseModel)}else c==="aux"?this.auxiliary():c==="folders"?this.shed():c==="pick"&&this.picking(!0);return}if(t.closest(".ld-hero-card")&&!this.detail&&this.baseModel)return this.show(this.baseModel);if(t.closest(".ld-back"))return this.leave();if(a?.matches(".ld-sb")&&i.f)return this.browse(u.get(i.f),h.get(d),this.arc.local(a.getBoundingClientRect()));let l=t.closest(".ld-scrub-bar");if(l){let c=l.getBoundingClientRect();return this.arc.turn(Math.round((e.clientX-c.left)/c.width*(this.arc.ring.list.length-1)))}if(i.ldWord||i.ldPath){navigator.clipboard?.writeText(i.ldWord||i.ldPath).then(()=>m.toast(i.ldWord?r("복사했어요","Copied"):r("경로를 복사했어요","Path copied")),()=>m.toast(r("복사하지 못했어요","Could not copy"),{kind:"error"}));return}if(i.ldAux)return this.panel.expand(h.get(i.ldAux));if(i.ldOpen)return this.closeSheet(),this.open(i.ldOpen);if(a&&(i.ldMode||i.ldPurpose))return this.panel.choice(a);if(a&&a.matches('[data-ld-shed-do],[data-ld-found-add],[data-ld-inner-go],[data-ld-inner-flip],[data-ld-act^="folder-"]'))return void this.folders.action(a);switch(s){case"folders":return this.shed();case"gone-records":return this.file("record",this.gone);case"pick":return this.picking(!this.choosing);case"pick-end":return this.picking(!1);case"pick-all":{let c=this.available,v=c.every(w=>this.selected.has(w.id));for(let w of c)v?this.selected.delete(w.id):this.selected.add(w.id);return this.picking(!0)}case"pick-move":case"pick-delete":return this.file(s.slice(5),[...this.selected].map(c=>h.get(c)));case"sheet":return this.auxiliary();case"aux-found":return this.auxiliary(this.query.trim());case"sheet-close":return this.closeSheet();case"remote-get":this.remote?.version&&ot({version:this.remote.version,chooseFolder:m.chooseFolder,toast:m.toast,navigate:m.navigate,openOwned:this.open});return;case"remote-close":return this.dismissRemote();case"civitai":return m.openSearch(this.query.trim())}if(!(!p||!s)){if(s==="move"||s==="delete"||s==="record")return this.file(s,[p]);if(s==="prompt")return m.openPrompt({positive:(p.triggerWords||[]).filter(c=>typeof c=="string").join(", "),negative:"",source:C(p)+" · "+r("트리거 단어","Trigger words"),sourceReference:{type:"model",id:p.id}});if(s==="lora")return m.openLora({modelId:p.id,name:C(p),file:p.file});this.panel.action(s,p)}}found(){let e=this.hits.length,t=this.aux;if(!this.query.trim())return y;if(!e&&!t)return r("없어요","Not here");let a=e?r(`${this.hit+1} / ${e}개 있어요`,`${this.hit+1} of ${e} here`)+(e>1?r(" · Enter 다음"," · Enter for next"):""):"";return n`${a}${t?n`${e?" · ":""}<button type="button" data-ld-act="aux-found">${e?r(`보조 ${t}`,`${t} auxiliary`):r(`보조 모델에 ${t}개 있어요`,`${t} among auxiliary models`)}</button>`:y}`}render(){let{groups:e,aux:t,items:a}=this.data,i=this.detail?.m,s=this.family,d=this.baseModel,h=!!(this.remote||this.query.trim()&&!this.hits.length&&!this.aux),u=this.folders?.shown;return n`<div class=${"library-dial"+(this.choosing?" is-picking":"")} @click=${this.act}>
      <div class=${"ld-stage"+(i?" is-detail":"")+(h?" is-vacant":"")}>
      <div class="ld-tint"></div><div class="ld-glow"></div><div class="ld-arc"></div>
      ${this.loaded?y:n`<p class="ld-loading">${this.failed?r("모델을 불러오지 못했어요","Could not bring your models"):r("모델을 불러오는 중…","Bringing your models…")}</p>`}
      <div class="ld-ring"></div><div class="ld-hero"></div>
      <div class="ld-hero-text">${this.loaded?$t(s,d,i):y}</div>
      <button type="button" class="ld-back" ?inert=${!i}>${i&&s?kt(s,d,i):Se}</button>
      <aside class="ld-panel">${i?Te(i.id,this.panel.view(i)):y}</aside>
      <header class="ld-top"><label class="ld-find"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" .value=${this.query} @input=${p=>this.search(p.target.value)} placeholder="${r("있는지 찾아보기 — 이름, 트리거 단어","Is it here? — name, trigger word")}" autocomplete="off" spellcheck="false" aria-label="${r("모델 찾기","Find a model")}"><span class="ld-find-n" data-ld-found>${this.found()}</span></label></header>
      <div class="ld-side"><button type="button" class=${this.choosing?"is-on":""} data-ld-act="pick">${r("고르기","Pick")}</button><button type="button" data-ld-act="sheet">${r("보조 모델","Auxiliary models")} <i data-ld-aux-n>${this.loaded?t.length:""}</i></button><button type="button" data-ld-act="folders">${r("폴더 관리","Folders")}</button></div><div class=${this.choosing?"ld-tray is-on":"ld-tray"}>${this.choosing?wt(this.selected.size,this.available,this.selected):y}</div>
      <div class="ld-scrub"><span data-ld-what>${i?r("이 모델로 만든 그림","Pictures made with this model"):s?n`<b>${s.name}</b> ${r("로라","LoRAs")}`:y}</span><div class="ld-scrub-bar"><i data-ld-dot></i></div><span class="ld-scrub-n" data-ld-count></span></div>
      <nav class="ld-strip" aria-label=${r("베이스 모델","Base models")}>${zt(e,s,d)}</nav>
      <div class=${"ld-vacant"+(h?" is-on":"")}>${h?xt(this.query.trim(),this.remote):y}</div>
      <aside class=${"ld-sheet"+(this.sheet||u?" is-on":"")} aria-label=${r("보조 모델","Auxiliary models")}>
      ${u?this.folders.view(this.gone):this.sheet?this.panel.aux(this.data):y}</aside></div>
      ${De(r("라이브러리 · 모델","Library · Models"),r("무엇을 볼지 고르기","Choose what to show"),()=>{this.menu=!0,this.refresh()},this.loaded?(a.length-t.length).toLocaleString():"","ld-crumb")}
      <div class=${"ld-show"+(this.menu?" is-on":"")}>${this.menu?yt(e,s,t.length):y}</div>
    </div>${this.files.view()}${this.records?.view()}`}};customElements.define("awiw-library-models",K);var{mount:ro,unmount:ao}=Pe(K);export{ro as mount,ao as unmount};
/*! Bundled license information:

lit-html/directives/join.js:
  (**
   * @license
   * Copyright 2021 Google LLC
   * SPDX-License-Identifier: BSD-3-Clause
   *)
*/
