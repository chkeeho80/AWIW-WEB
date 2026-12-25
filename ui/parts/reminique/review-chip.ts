import {LitElement,css,html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {memoryData} from '../../data/reminique.js';
import {base} from '../base.ts';

type Preview={idea:string;shown:string[]};
type Option={id:string;model:string;kind:string};
type Reply={status?:string;prior:string;current:string;options:Option[];ticket:string;reviewer?:string};
class ReviewChip extends LitElement {
  private life?:AbortController;
  private reply?:Reply;
  private busy=false;
  private reviewer='';
  private preview:Preview;
  constructor(preview:Preview){super();this.preview=preview}
  override connectedCallback(){
    super.connectedCallback();
    if(!this.life){
      this.life=new AbortController();
      const timer=setTimeout(()=>{
        if(!document.hidden&&this.getClientRects().length)void this.check('start');
      },1000);
      this.life.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    }
  }
  override disconnectedCallback(){this.life?.abort();super.disconnectedCallback()}
  private async check(action:string,option?:Option){
    const signal=this.life!.signal;
    if(this.busy||signal.aborted)return;
    this.busy=true;this.requestUpdate();
    try{
      const extra=option?{ticket:this.reply!.ticket,reviewer:option.id}:{};
      const result:Reply=await memoryData.model({action:'review',request:{action,...this.preview,...extra}},{signal});
      if(!signal.aborted){
        this.reply=action==='start'&&result.status==='unavailable'?undefined:result;
        this.reviewer=option?.id||result.reviewer||'';
      }
    }catch{this.reply=undefined}
    finally{this.busy=false;this.requestUpdate()}
  }
  protected override render(){
    const r=this.reply;
    if(!r)return nothing;
    const label=r.status==='match'?L('뜻이 맞아요','Matches'):r.status==='different'?L('뜻이 달라요','Differs'):
      r.status==='uncertain'?L('판단 보류','Unsure'):r.status==='unavailable'?L('검토 불가','Unavailable'):L('AI 검토','AI review');
    if(r.status&&r.status!=='manual')return html`<span role="status" title=${this.reviewer}>${label}</span>`;
    return html`<button type="button" ?disabled=${this.busy} @click=${async()=>{
      await this.check('inspect');await this.updateComplete;
      this.renderRoot.querySelector('dialog')?.showModal();
    }}>${label}</button>
    ${r.ticket?html`<dialog aria-label=${label} @click=${(e:Event)=>e.stopPropagation()} @keydown=${(e:Event)=>e.stopPropagation()}>
      <strong>${L('지금 요청','Current request')}</strong><p>${r.current}</p>
      <strong>${L('비교할 예문','Reference example')}</strong><p>${r.prior}</p>
      <p>${L('아래 AI를 누르면 위 두 문장으로 한 번 검토해요. 구독 AI는 외부로 전송하며 사용량이 들어요.','Choose one AI to review both texts once. Subscription services receive the texts and use quota.')}</p>
      ${r.options.map(o=>html`<button type="button" ?disabled=${this.busy} @click=${()=>this.check('ask',o)}>
        ${o.kind==='device'?L('이 기기','Device'):o.id} · ${o.model}</button>`)}
      <button type="button" @click=${()=>this.renderRoot.querySelector('dialog')?.close()}>${L('닫기','Close')}</button>
    </dialog>`:nothing}`;
  }
  static override styles=[base,css`
    :host{flex:none;font-size:var(--font-size-13);color:var(--color-accent)}
    button,span{padding:6px 10px;border-radius:var(--radius-pill);font:inherit;color:inherit;white-space:nowrap}
    button{background:var(--color-raised-3);border:1px solid var(--color-line-strong);cursor:pointer}
    button:hover{color:var(--color-accent)}
    dialog{max-width:min(440px,92vw);border:1px solid var(--color-line-strong);border-radius:var(--radius-16);background:var(--color-raised-1);color:var(--color-ink);padding:24px;overflow-wrap:anywhere}
    dialog button{margin:4px;white-space:normal;max-width:100%}
    dialog::backdrop{background:color-mix(in srgb,var(--color-base) 65%,transparent)}
  `];
}
customElements.define('awiw-review-chip',ReviewChip);
export function reviewChip(idea:string,token:unknown){
  if(typeof token==='string')return new ReviewChip({idea,shown:[token]});
  return;
}
