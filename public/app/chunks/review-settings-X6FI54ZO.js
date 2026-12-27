import{z as m}from"./chunk-Z55BQMZU.js";import{c as e}from"./chunk-63V3DLIJ.js";import{a as f,b as o,e as r,h as b,i as y}from"./chunk-GWIM5YYE.js";import"./chunk-VC46IEJQ.js";var x={image:["이미지","Image"],video:["영상","Video"],music:["음악","Music"],voice:["음성","Voice"],sfx:["효과음","Sound effects"]},w=n=>n.kind==="device"?e("내 컴퓨터","On device"):n.id==="claude"?"Claude":"Codex",c=class extends b{policy;saved;choices=[];agreed=!1;notice="";busy=!1;life=new AbortController;connectedCallback(){super.connectedCallback(),this.load()}disconnectedCallback(){this.life.abort(),super.disconnectedCallback()}async load(){this.busy=!0,this.notice="",this.requestUpdate();try{let t=await m.model({action:"reviewSettings"},{signal:this.life.signal});this.saved=this.policy=t.policy,this.choices=t.options,this.agreed=!1}catch{this.notice=e("설정을 불러오지 못했어요.","Could not load settings.")}finally{this.busy=!1,this.requestUpdate()}}change(t){this.policy={...this.policy,...t},this.agreed=!1,this.notice="",this.requestUpdate()}async save(){if(!this.policy||this.busy)return;let{mode:t,domains:s,selected:d,revision:a}=this.policy;this.busy=!0,this.notice="",this.requestUpdate();try{let l=await m.model({action:"reviewSave",mode:t,domains:t==="off"?[]:s,key:d?.key,revision:a,allowExternal:this.agreed},{signal:this.life.signal});this.saved=this.policy=l.policy,this.agreed=!1,this.notice=e("저장했어요. 다음 추천부터 적용해요.","Saved for future suggestions.")}catch{this.notice=e("저장하지 못했어요. 새로고침 후 다시 선택해 주세요.","Could not save. Refresh and choose again.")}finally{this.busy=!1,this.requestUpdate()}}render(){let t=this.policy,s=t?.selected,d=t?.mode==="auto",a=this.saved,l=d&&s?.kind==="subscription",g=d&&!this.choices.some(i=>i.key===s?.key),v=[["off",e("기본 판단","Basic"),e("레미가 기억을 고르고 추가 AI를 부르지 않아요.","Use memory without an extra AI call.")],["manual",e("직접 검토","On request"),e("추천에서 전송 내용을 확인하고 매번 AI를 골라요.","Preview the text and choose an AI each time.")],["auto",e("자동 검토","Automatic"),e("추천이 표시되면 선택한 AI가 검토해요.","One chosen AI reviews suggestions as they appear.")]];return o`<main>
      <header><i aria-hidden="true"></i><div><h1>${e("기억 추천 AI 검토","Memory review")}</h1>
        <p>${e("레미가 표현이 비슷한 기억을 찾았을 때, 지금 요청과 뜻이 맞는지 확인해요. 적용은 직접 결정해요.","Check whether a semantic memory suggestion fits the request. You decide what to apply.")}</p></div></header>
      ${a?o`<p class="live">${e("적용 중","Active")} · ${v.find(i=>i[0]===a.mode)?.[1]}
        ${a.selected?" · "+w(a.selected)+" / "+a.selected.model:""}
        ${a.domains.length?" · "+a.domains.map(i=>e(...x[i])).join(", "):""}</p>`:r}
      ${t?o`<fieldset ?disabled=${this.busy}><legend>${e("검토 방식","Review mode")}</legend>
        <div class="modes">${v.map(([i,h,u])=>o`<button aria-pressed=${i===t.mode} @click=${()=>i!==t.mode&&this.change({mode:i,selected:void 0})}>
          <strong>${h}</strong><small>${u}</small></button>`)}</div>
        ${t.mode==="off"?r:o`<h2>${e("검토할 영역","Review in")}</h2>
          <div class="areas">${Object.entries(x).map(([i,h])=>o`<button aria-pressed=${t.domains.includes(i)}
            @click=${()=>this.change({domains:t.domains.includes(i)?t.domains.filter(u=>u!==i):[...t.domains,i]})}>${e(...h)}</button>`)}</div>
          <p>${e("이미지·영상·음악은 만들기 화면, 음성·효과음은 홈의 초안 조정에서 검토해요.","Images, video and music in Create. Speech and sound effects in Adjust draft on Home.")}</p>
          <h2>${e("검토 AI","Reviewer")}</h2>
          ${this.choices.map(i=>o`<button class="model" ?disabled=${!d} aria-pressed=${s?.key===i.key}
            @click=${()=>this.change({selected:i})}>${w(i)} · ${i.model}</button>`)}
          ${!this.choices.length||g&&s?o`<p>${e("사용 가능한 모델을 확인할 수 없어요. 연결 상태와 시나비크 기본 모델을 확인해 주세요.","Check your connection and Synavique model settings.")} ${s?.model}</p>`:r}
          <p>${e("검토할 때 현재 요청에서 추린 문장과 고정 예문 하나를 사용해요. 연결이 끊겨도 다른 AI로 넘기지 않아요.","Reviews use text from this request and one fixed example. No fallback to another AI.")}</p>
          ${l?o`<label><input type="checkbox" .checked=${this.agreed} @change=${i=>{this.agreed=i.target.checked,this.requestUpdate()}}>
            ${e("저장 시 선택한 영역의 문장과 예문을 위 구독 서비스에 매번 자동 전송하고 구독 사용량을 쓰는 데 동의해요.","Allow automatic transmission of this text and example to the selected service, using subscription quota for each review.")}</label>`:r}`}
      </fieldset>`:r}
      <footer><span role="status">${this.notice}</span>
        <button ?disabled=${this.busy} @click=${this.load}>${e("새로고침","Refresh")}</button>
        <button class="save" ?disabled=${!t||this.busy||g||l&&!this.agreed||t.mode!=="off"&&!t.domains.length} @click=${this.save}>${e("저장","Save")}</button></footer>
    </main>`}static styles=[y,f`
    :host{height:100%;overflow:auto;background:radial-gradient(ellipse at top left,color-mix(in srgb,var(--color-accent) 6%,transparent),transparent 58%)}
    main{max-width:900px;padding:clamp(20px,5vw,64px);margin:auto}
    header,footer,.areas{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
    header{gap:28px;flex-wrap:nowrap;margin-bottom:32px}
    i{width:54px;aspect-ratio:1;flex:none;border-radius:50%;border:1px solid var(--color-line-strong);background:radial-gradient(circle,var(--color-accent) 6%,transparent 66%)}
    i::before{content:'';display:block;width:9px;height:9px;border-radius:50%;background:var(--color-accent);margin:4px}
    .live{color:var(--color-accent);margin-bottom:22px;overflow-wrap:anywhere}
    h1{font-size:var(--font-size-28);margin:0}
    h2,legend{font-size:var(--font-size-16);font-weight:var(--weight-medium);margin:26px 0 10px}
    p,small{display:block;word-break:keep-all;overflow-wrap:anywhere;color:var(--color-ink-muted);margin:8px 0 0;font-size:var(--font-size-14)}
    fieldset{border:none;padding:0;margin:0;min-width:0}
    .modes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:10px}
    button{color:inherit;cursor:pointer;font:inherit;background:var(--color-raised-1);border:1px solid var(--color-line-strong);border-radius:var(--radius-pill);padding:10px 16px}
    .modes button{text-align:start;padding:20px;border-radius:var(--radius-16)}
    .model{margin:0 8px 8px 0;overflow-wrap:anywhere;max-width:100%}
    button:enabled:hover,button[aria-pressed=true]{color:var(--color-accent);border-color:currentColor;background:color-mix(in srgb,var(--color-accent) 8%,transparent)}
    button:disabled{cursor:default;opacity:.6}
    label{display:flex;gap:10px;align-items:start;margin-top:14px}
    input{accent-color:var(--color-accent)}
    footer{margin-top:28px;border-top:1px solid var(--color-line);padding-top:18px}
    span{flex:1;color:var(--color-ink-muted)}
    .save{color:var(--color-base);background:var(--color-accent)}
    @keyframes orbit{to{rotate:1turn}}
    @container style(--motion:full){i{animation:orbit 14s linear infinite}button{transition:color var(--duration-fast),background var(--duration-fast)}}
  `]};customElements.define("awiw-review-settings",c);var p;function I(n){p=new c,n.replaceChildren(p)}function q(){p?.remove(),p=void 0}export{I as mount,q as unmount};
