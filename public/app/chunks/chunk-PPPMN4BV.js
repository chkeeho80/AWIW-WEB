import{a as E,b as F}from"./chunk-7GIRDIN3.js";import{c as M,d as R,e as W}from"./chunk-U3NBVQH5.js";import{c as t,i as B}from"./chunk-O57KXFUW.js";import{a as C,b as a,e as n,i as S}from"./chunk-DC4J6RBV.js";var v=r=>["preparing","downloading","verifying","extracting","installing"].includes(r?.runtime?.status??""),w=r=>["queued","running"].includes(r?.activeRun?.status??""),x=r=>r?.preferences?.modelIds??r?.runtime?.selectedModelIds??r?.runtime?.defaultModelIds??[],U=r=>(r?.family||r?.id||"").trim().toLowerCase(),j=(r,o)=>{let[i,e]=r.map(l=>o.find(d=>d.id===l));return!!(r.length===2&&i&&e&&U(i)!==U(e))},c=W({initial:M(),read:R("/api/prompts/ai/status"),delay:({data:r})=>v(r)||w(r)?1800:7e3,pauseWhenHidden:!0});async function y(r,o={}){let i=await B("/api/prompts/ai/"+r,{body:o}),{data:e}=c.get();c.set({data:{...e,runtime:i.runtime,preferences:i.preferences??e?.preferences},error:null})}var q=r=>y("preferences",{modelIds:r}),D=()=>y("runtime/prepare"),H=()=>y("runtime/cancel");var b=r=>r>=1024**3?(r/1024**3).toFixed(1)+" GiB":(r/1024**2).toFixed(1)+" MiB",A=r=>r.bytes||r.sizeBytes||0,O=(r="")=>{let o=URL.parse(r);return o?.protocol==="https:"&&!o.username&&!o.password?o.href:""},$=class extends E{static properties={picked:{state:!0},pending:{state:!0},error:{state:!0},saved:{state:!0}};none=void 0;#r=()=>{};constructor(){super(),this.picked=null,this.pending=!1,this.error="",this.saved=!1}connectedCallback(){super.connectedCallback(),this.#r=c.subscribe(()=>this.requestUpdate()),c.refresh()}disconnectedCallback(){super.disconnectedCallback(),this.#r()}static styles=[S,F,C`
    dialog {
      --ask-width: 780px; --glow: var(--color-progress); --line: 46px; padding: 46px 54px 42px 84px; border-radius: var(--radius-30);
      background: color-mix(in srgb, var(--color-stage) 90%, transparent); box-shadow: var(--shadow-ai-window); backdrop-filter: blur(26px); word-break: keep-all; font-size: var(--font-size-16);
    }
    dialog::before { content: ''; position: absolute; left: var(--line); top: 66px; bottom: 42px; width: 1px; background: linear-gradient(var(--glow), color-mix(in srgb, var(--glow) 30%, transparent) 26%, color-mix(in srgb, var(--glow) 12%, transparent) 84%, transparent); }
    dialog::after { content: ''; position: absolute; left: calc(var(--line) - 6px); top: 58px; width: 13px; height: 13px; border-radius: var(--radius-50pct); background: var(--color-glow-warm); box-shadow: var(--shadow-ai-light); }
    header { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; }
    h2 { font-size: var(--font-size-36); }
    h3 { position: relative; margin: 26px 0 10px; color: var(--color-ink-subtle); font-size: var(--font-size-14); font-weight: var(--weight-regular); }
    h3::before { content: ''; position: absolute; left: calc(var(--line) - 88px); top: 50%; width: 9px; height: 9px; margin-top: -4px; border-radius: var(--radius-50pct); background: var(--glow); }
    p { margin: 10px 0; color: var(--color-ink-muted); font-size: var(--font-size-15); }
    p.faint { color: var(--color-ink-subtle); }
    p.now { color: var(--color-accent); font-size: var(--font-size-24); font-weight: var(--weight-medium); }
    p.warn { color: var(--glow); }
    p.error { color: var(--color-danger); overflow-wrap: anywhere; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin: 14px 0; }
    label { min-width: 0; color: var(--color-ink-subtle); font-size: var(--font-size-14); }
    select { display: block; width: 100%; height: 46px; margin-top: 8px; padding: 0 16px; border: 0; border-radius: var(--radius-14); outline: 0; background: color-mix(in srgb, var(--color-ink) 6%, transparent); color: var(--color-ink); color-scheme: dark; font: inherit; font-size: var(--font-size-16); transition: background var(--duration-fast), box-shadow var(--duration-fast); }
    select:focus { background: color-mix(in srgb, var(--color-ink) 10%, transparent); box-shadow: var(--shadow-ai-field); }
    option { background: var(--color-raised-2); }
    .actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 14px; }
    button { height: 42px; padding: 0 20px; border: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 8%, transparent); color: inherit; font: inherit; font-size: var(--font-size-15); white-space: nowrap; cursor: pointer; transition: background var(--duration-fast), transform var(--duration-fast); }
    button:hover:enabled { background: color-mix(in srgb, var(--color-ink) 16%, transparent); }
    button:active:enabled { transform: scale(.97); }
    button:disabled { opacity: .38; cursor: default; }
    .main:enabled { background: var(--glow); color: var(--color-stage); font-weight: var(--weight-medium); }
    .main:hover:enabled { background: color-mix(in srgb, var(--glow) 85%, var(--color-ink)); }
    ul { margin: 14px 0; padding: 0; list-style: none; }
    li { padding: 6px 0; }
    a { color: var(--glow); text-decoration: none; }
    a:hover { color: var(--color-ink); }
    progress { width: 100%; height: 7px; accent-color: var(--glow); }
    @media (max-width: 1400px) { dialog { --ask-width: 700px; --line: 38px; padding: 38px 40px 36px 72px; } dialog::before { top: 56px; } dialog::after { top: 48px; } h2 { font-size: var(--font-size-30); } h3::before { left: -38px; } }
    @media (max-width: 650px) { .pair { grid-template-columns: 1fr; } }
  `];render(){let{error:o}=c.get(),i=o?t(`요청을 처리하지 못했습니다: ${o.message}`,`Request could not be completed: ${o.message}`):this.error;return a`<dialog aria-labelledby="heading"><header><h2 id="heading">${t("AI 설정","AI settings")}</h2><button type="button" @click=${this.leave}>${t("닫기","Close")}</button></header>
      ${this.#t()}${this.#o()}${i?a`<p class="error" role="alert">${i}</p>`:n}</dialog>`}#t(){let{data:o}=c.get(),i=o?.runtime?.models??[],e=this.picked??x(o),l=j(e,i),d=this.pending||w(o)||v(o),u=(g,f)=>a`<label>${f}<select ?disabled=${d} @change=${p=>this.#a(g,p.target.value)}><option value="">—</option>
      ${i.map(p=>a`<option value=${p.id} .selected=${p.id===e[g]}>${p.name||p.id} · ${p.installed?t("설치됨","Installed"):t("다운로드 필요","Download needed")}</option>`)}</select></label>`;return a`<h3>${t("작성과 검토에 사용할 모델","Models for writing and review")}</h3>
      <p class="faint">${t("서로 다른 계열의 모델 두 개를 선택하세요. 두 모델 모두 후보 작성과 상대 모델 검토에 참여합니다.","Choose two model families. Both write candidates and review the other model’s work.")}</p>
      <div class="pair">${u(0,t("첫 번째 모델","First model"))}${u(1,t("두 번째 모델","Second model"))}</div>
      ${i.length&&!l?a`<p class="warn">${t("서로 다른 계열의 모델 두 개를 선택하세요.","Choose two different model families.")}</p>`:n}
      ${d?a`<p class="faint">${t("현재 AI 작업이 끝난 후 모델을 변경할 수 있습니다.","Wait for the current AI task before changing models.")}</p>`:n}
      <div class="actions"><button type="button" class="main" ?disabled=${d||!this.picked||!l} @click=${()=>this.#i(e)}>${t("모델 선택 저장","Save model selection")}</button></div>
      ${this.picked?a`<p class="faint">${t("선택한 모델을 준비하려면 먼저 모델 선택을 저장하세요.","Save this selection before preparing its models.")}</p>`:this.saved?a`<p class="faint" role="status">${t("모델 선택을 저장했습니다.","Model selection saved.")}</p>`:n}`}#o(){let{data:o,error:i}=c.get(),e=o?.runtime,l=a`<h3>${t("AI 준비","AI setup")}</h3>`;if(!e)return a`${l}<p>${t("로컬 AI 확인 중…","Checking local AI…")}</p>`;let d=v(o),u=!i&&(e.ready||e.status==="ready"),g=!!(e.vision&&!e.vision.ready),f=!u||g,p=x(o),I=(e.models??[]).filter(s=>!p.length||p.includes(s.id)),L=(e.downloadBytes||I.filter(s=>!s.installed).reduce((s,G)=>s+A(G),e.runtime?.installed?0:e.runtime?.bytes??0))+(g?e.vision?.bytes??0:0),m=e.preparation??e.progress??{},k=m.downloadedBytes??m.completedBytes??0,h=m.totalBytes??0,z=typeof e.error=="string"?e.error:e.error?.message,P=[e.runtime?.platform,e.runtime?.backend].filter(Boolean).join(" · ");return a`${l}<p class="now">${u&&!g?t("이 PC에서 사용 가능","Ready on this PC"):d?t("로컬 AI 준비 중","Preparing local AI"):u?t("글쓰기는 준비됐어요. 사진 읽기(이미지 리믹스)는 한 번 더 내려받아야 해요.","Writing is ready. Reading pictures (image remix) needs one more download."):t("로컬 AI를 준비하면 시작할 수 있습니다","Prepare local AI to start")}</p>
      ${P?a`<p class="faint">${t("로컬 AI","Local AI")} · ${P}</p>`:n}
      <p>${t("AWIW가 실행기와 모델을 다운로드하고 이 PC에서 실행합니다. Ollama나 Comfy 연결 없이 사용할 수 있습니다.","AWIW downloads the runtime and models, then runs them on this PC. No Ollama or Comfy connection is needed.")}</p>
      <ul>${I.map(s=>a`<li>${s.name||s.label||s.id}${A(s)?" · "+b(A(s)):n}${O(s.licenseUrl)?a` · <a href=${O(s.licenseUrl)} target="_blank" rel="noopener noreferrer">${s.license||t("라이선스","License")}</a>`:n}</li>`)}</ul>
      ${f&&L?a`<p>${t("다운로드","Download")}: ${b(L)}</p>`:n}
      ${d?a`<p role="status">${m.label||m.current||m.file}${h?" · "+t(`${b(h)} 중 ${b(k)}`,`${b(k)} of ${b(h)}`):n}</p>
        <progress max=${h||n} value=${h?Math.min(k,h):n} aria-label=${t("로컬 AI 준비 중","Preparing local AI")}></progress>`:n}
      ${e.supported===!1?a`<p>${e.unsupportedReason||t("이 플랫폼에서는 자동 준비를 아직 지원하지 않습니다.","Automatic setup is not available on this platform yet.")}</p>`:n}
      ${z?a`<p class="error">${z}</p>`:n}
      <div class="actions">${f&&!d?a`<button type="button" ?disabled=${e.supported===!1||this.pending||w(o)||!!this.picked} @click=${()=>this.#e(D)}>${t("로컬 AI 다운로드 및 준비","Download & prepare local AI")}</button>`:n}
        ${d?a`<button type="button" ?disabled=${this.pending} @click=${()=>this.#e(H)}>${t("준비 취소","Cancel preparation")}</button>`:n}
        <button type="button" ?disabled=${this.pending} @click=${()=>this.#e(()=>c.fresh())}>${t("상태 다시 확인","Refresh status")}</button></div>`}#a(o,i){let e=x(c.get().data),l=[...this.picked??e];l[o]=i,this.error="",this.saved=!1,this.picked=l.join(`
`)===e.join(`
`)?null:l}async#i(o){await this.#e(()=>q(o)),this.error||(this.picked=null,this.saved=!0)}async#e(o){if(!this.pending){this.pending=!0,this.error="";try{await o()}catch(i){this.error=i.message}finally{this.pending=!1}}}};customElements.define("awiw-local-ai",$);var Y=()=>t("이 PC의 AI 준비","Set up AI on this PC"),Z=r=>new $().ask(r);export{Y as a,Z as b};
