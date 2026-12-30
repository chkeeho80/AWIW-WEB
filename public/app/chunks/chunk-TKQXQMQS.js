import{z as u}from"./chunk-UAHCIXZD.js";import{c as r}from"./chunk-YDMSWY5K.js";import{a as c,b as o,e as a,h as d,i as p}from"./chunk-GWIM5YYE.js";var s=class extends d{life;reply;busy=!1;reviewer="";preview;constructor(e){super(),this.preview=e}connectedCallback(){if(super.connectedCallback(),!this.life){this.life=new AbortController;let e=setTimeout(()=>{!document.hidden&&this.getClientRects().length&&this.check("start")},1e3);this.life.signal.addEventListener("abort",()=>clearTimeout(e),{once:!0})}}disconnectedCallback(){this.life?.abort(),super.disconnectedCallback()}async check(e,i){let t=this.life.signal;if(!(this.busy||t.aborted)){this.busy=!0,this.requestUpdate();try{let h=i?{ticket:this.reply.ticket,reviewer:i.id}:{},n=await u.model({action:"review",request:{action:e,...this.preview,...h}},{signal:t});t.aborted||(this.reply=e==="start"&&n.status==="unavailable"?void 0:n,this.reviewer=i?.id||n.reviewer||"")}catch{this.reply=void 0}finally{this.busy=!1,this.requestUpdate()}}}render(){let e=this.reply;if(!e)return a;let i=e.status==="match"?r("뜻이 맞아요","Matches"):e.status==="different"?r("뜻이 달라요","Differs"):e.status==="uncertain"?r("판단 보류","Unsure"):e.status==="unavailable"?r("검토 불가","Unavailable"):r("AI 검토","AI review");return e.status&&e.status!=="manual"?o`<span role="status" title=${this.reviewer}>${i}</span>`:o`<button type="button" ?disabled=${this.busy} @click=${async()=>{await this.check("inspect"),await this.updateComplete,this.renderRoot.querySelector("dialog")?.showModal()}}>${i}</button>
    ${e.ticket?o`<dialog aria-label=${i} @click=${t=>t.stopPropagation()} @keydown=${t=>t.stopPropagation()}>
      <strong>${r("지금 요청","Current request")}</strong><p>${e.current}</p>
      <strong>${r("비교할 예문","Reference example")}</strong><p>${e.prior}</p>
      <p>${r("아래 AI를 누르면 위 두 문장으로 한 번 검토해요. 구독 AI는 외부로 전송하며 사용량이 들어요.","Choose one AI to review both texts once. Subscription services receive the texts and use quota.")}</p>
      ${e.options.map(t=>o`<button type="button" ?disabled=${this.busy} @click=${()=>this.check("ask",t)}>
        ${t.kind==="device"?r("이 기기","Device"):t.id} · ${t.model}</button>`)}
      <button type="button" @click=${()=>this.renderRoot.querySelector("dialog")?.close()}>${r("닫기","Close")}</button>
    </dialog>`:a}`}static styles=[p,c`
    :host{flex:none;font-size:var(--font-size-13);color:var(--color-accent)}
    button,span{padding:6px 10px;border-radius:var(--radius-pill);font:inherit;color:inherit;white-space:nowrap}
    button{background:var(--color-raised-3);border:1px solid var(--color-line-strong);cursor:pointer}
    button:hover{color:var(--color-accent)}
    dialog{max-width:min(440px,92vw);border:1px solid var(--color-line-strong);border-radius:var(--radius-16);background:var(--color-raised-1);color:var(--color-ink);padding:24px;overflow-wrap:anywhere}
    dialog button{margin:4px;white-space:normal;max-width:100%}
    dialog::backdrop{background:color-mix(in srgb,var(--color-base) 65%,transparent)}
  `]};customElements.define("awiw-review-chip",s);function f(l,e){if(typeof e=="string")return new s({idea:l,shown:[e]})}export{f as a};
