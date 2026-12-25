import {LitElement,css,html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {memoryData} from '../../data/reminique.js';
import {base} from '../../parts/base.ts';

const domains={image:['이미지','Image'],video:['영상','Video'],music:['음악','Music'],voice:['음성','Voice'],sfx:['효과음','Sound effects']} as const;
type Option={key:string;id:string;model:string;kind:'device'|'subscription'};
type Policy={mode:'off'|'manual'|'auto';domains:string[];selected?:Option;revision:number};
const provider=(o:Option)=>o.kind==='device'?L('내 컴퓨터','On device'):o.id==='claude'?'Claude':'Codex';

class ReviewSettings extends LitElement {
  private policy?:Policy;
  private saved?:Policy;
  private choices:Option[]=[];
  private agreed=false;
  private notice='';
  private busy=false;
  private life=new AbortController();
  override connectedCallback(){super.connectedCallback();void this.load()}
  override disconnectedCallback(){this.life.abort();super.disconnectedCallback()}
  private async load(){
    this.busy=true;this.notice='';this.requestUpdate();
    try{
      const result=await memoryData.model({action:'reviewSettings'},{signal:this.life.signal});
      this.saved=this.policy=result.policy;this.choices=result.options;this.agreed=false;
    }catch{this.notice=L('설정을 불러오지 못했어요.','Could not load settings.')}
    finally{this.busy=false;this.requestUpdate()}
  }
  private change(patch:Partial<Policy>){
    this.policy={...this.policy!,...patch};this.agreed=false;this.notice='';this.requestUpdate();
  }
  private async save(){
    if(!this.policy||this.busy)return;
    const {mode,domains,selected,revision}=this.policy;
    this.busy=true;this.notice='';this.requestUpdate();
    try{
      const result=await memoryData.model({action:'reviewSave',mode,domains:mode==='off'?[]:domains,
        key:selected?.key,revision,allowExternal:this.agreed},{signal:this.life.signal});
      this.saved=this.policy=result.policy;this.agreed=false;
      this.notice=L('저장했어요. 다음 추천부터 적용해요.','Saved for future suggestions.');
    }catch{this.notice=L('저장하지 못했어요. 새로고침 후 다시 선택해 주세요.','Could not save. Refresh and choose again.')}
    finally{this.busy=false;this.requestUpdate()}
  }
  protected override render(){
    const p=this.policy,selected=p?.selected,auto=p?.mode==='auto';
    const live=this.saved;
    const paid=auto&&selected?.kind==='subscription';
    const missing=auto&&!this.choices.some(o=>o.key===selected?.key);
    const modes=[
      ['off',L('기본 판단','Basic'),L('레미가 기억을 고르고 추가 AI를 부르지 않아요.','Use memory without an extra AI call.')],
      ['manual',L('직접 검토','On request'),L('추천에서 전송 내용을 확인하고 매번 AI를 골라요.','Preview the text and choose an AI each time.')],
      ['auto',L('자동 검토','Automatic'),L('추천이 표시되면 선택한 AI가 검토해요.','One chosen AI reviews suggestions as they appear.')]
    ] as const;
    return html`<main>
      <header><i aria-hidden="true"></i><div><h1>${L('기억 추천 AI 검토','Memory review')}</h1>
        <p>${L('레미가 표현이 비슷한 기억을 찾았을 때, 지금 요청과 뜻이 맞는지 확인해요. 적용은 직접 결정해요.','Check whether a semantic memory suggestion fits the request. You decide what to apply.')}</p></div></header>
      ${live?html`<p class="live">${L('적용 중','Active')} · ${modes.find(m=>m[0]===live.mode)?.[1]}
        ${live.selected?' · '+provider(live.selected)+' / '+live.selected.model:''}
        ${live.domains.length?' · '+live.domains.map(k=>L(...domains[k as keyof typeof domains])).join(', '):''}</p>`:nothing}
      ${p?html`<fieldset ?disabled=${this.busy}><legend>${L('검토 방식','Review mode')}</legend>
        <div class="modes">${modes.map(([mode,title,note])=>html`<button aria-pressed=${mode===p.mode} @click=${()=>mode!==p.mode&&this.change({mode,selected:undefined})}>
          <strong>${title}</strong><small>${note}</small></button>`)}</div>
        ${p.mode==='off'?nothing:html`<h2>${L('검토할 영역','Review in')}</h2>
          <div class="areas">${Object.entries(domains).map(([key,name])=>html`<button aria-pressed=${p.domains.includes(key)}
            @click=${()=>this.change({domains:p.domains.includes(key)?p.domains.filter(k=>k!==key):[...p.domains,key]})}>${L(...name)}</button>`)}</div>
          <p>${L('이미지·영상·음악은 만들기 화면, 음성·효과음은 홈의 초안 조정에서 검토해요.','Images, video and music in Create. Speech and sound effects in Adjust draft on Home.')}</p>
          <h2>${L('검토 AI','Reviewer')}</h2>
          ${this.choices.map(o=>html`<button class="model" ?disabled=${!auto} aria-pressed=${selected?.key===o.key}
            @click=${()=>this.change({selected:o})}>${provider(o)} · ${o.model}</button>`)}
          ${!this.choices.length||missing&&selected?html`<p>${L('사용 가능한 모델을 확인할 수 없어요. 연결 상태와 시나비크 기본 모델을 확인해 주세요.','Check your connection and Synavique model settings.')} ${selected?.model}</p>`:nothing}
          <p>${L('검토할 때 현재 요청에서 추린 문장과 고정 예문 하나를 사용해요. 연결이 끊겨도 다른 AI로 넘기지 않아요.','Reviews use text from this request and one fixed example. No fallback to another AI.')}</p>
          ${paid?html`<label><input type="checkbox" .checked=${this.agreed} @change=${(e:Event)=>{this.agreed=(e.target as HTMLInputElement).checked;this.requestUpdate()}}>
            ${L('저장 시 선택한 영역의 문장과 예문을 위 구독 서비스에 매번 자동 전송하고 구독 사용량을 쓰는 데 동의해요.','Allow automatic transmission of this text and example to the selected service, using subscription quota for each review.')}</label>`:nothing}`}
      </fieldset>`:nothing}
      <footer><span role="status">${this.notice}</span>
        <button ?disabled=${this.busy} @click=${this.load}>${L('새로고침','Refresh')}</button>
        <button class="save" ?disabled=${!p||this.busy||missing||paid&&!this.agreed||p.mode!=='off'&&!p.domains.length} @click=${this.save}>${L('저장','Save')}</button></footer>
    </main>`;
  }
  static override styles=[base,css`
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
  `];
}
customElements.define('awiw-review-settings',ReviewSettings);
let page:ReviewSettings|undefined;
export function mount(root:HTMLElement){page=new ReviewSettings();root.replaceChildren(page)}
export function unmount(){page?.remove();page=undefined}
