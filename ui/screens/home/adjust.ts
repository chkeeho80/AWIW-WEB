import {LitElement,css,html} from 'lit';
import type {EditField,EditValue,Plan} from '../../data/home.ts';
import {base,emit} from '../../parts/base.ts';
import {L,modelName} from './text.ts';

export type Adjusted={changes:Record<string,EditValue>};
const FIELDS:Record<Plan['kind'],EditField[]>={image:['shape'],video:['shape','seconds','generateAudio'],music:['seconds','bpm'],sfx:['seconds'],voice:['instruction']};
const TITLES:Record<EditField,[string,string]>={shape:['화면 비율','Framing'],seconds:['길이','Duration'],generateAudio:['소리','Sound'],bpm:['빠르기','Tempo'],instruction:['누가 어떻게 말하는지','Who speaks and how']};
const SHAPES:Record<string,[string,string]>={landscape:['가로','Landscape'],portrait:['세로','Portrait'],square:['정사각','Square']};
function valueLabel(field:EditField,value:EditValue){
  if(field==='shape')return L(...SHAPES[value as string]!);
  if(field==='instruction')return String(value);
  if(field==='generateAudio')return value?L('소리 포함','Sound on'):L('무음','Silent');
  return value+(field==='bpm'?' BPM':L('초',' s'));
}
const lengths=(plan:Plan)=>({video:[plan.model==='minimax-h3'?5:3,15],music:[10,240],sfx:[1,30]} as Record<string,[number,number]>)[plan.kind]!;

/**
 * The draft before it is made, opened by "Adjust draft"; Enter in the sentence still goes straight through. Only
 * differences from the values shown here travel with the request. "adjusted" carries them, or null for going back.
 */
class HomeAdjust extends LitElement {
  static override properties={plan:{attribute:false},values:{state:true}};
  declare plan:Plan;
  declare private values:Partial<Record<EditField,EditValue>>;
  constructor(){super();this.values={}}

  protected override willUpdate(){
    if(!this.hasUpdated)this.values=Object.fromEntries(FIELDS[this.plan.kind].map(field=>[field,this.plan[field]]));
  }
  protected override firstUpdated(){
    this.renderRoot.querySelector<HTMLElement>('input:checked,input[type=number],textarea')?.focus({preventScroll:true});
  }
  private put(field:EditField,value:EditValue){this.values={...this.values,[field]:value}}
  private finish(result:Adjusted|null){emit(this,'adjusted',result)}
  private submit(event:Event){
    event.preventDefault();
    const {plan,values}=this;
    this.finish({changes:Object.fromEntries(Object.entries(values).filter(([field,value])=>value!==plan[field as EditField]))});
  }

  private input(field:EditField){
    const value=this.values[field],title=L(...TITLES[field]);
    if(field==='seconds'||field==='bpm'){
      const [min,max]=field==='bpm'?[10,300]:lengths(this.plan);
      return html`<input type="number" aria-label=${title} min=${min} max=${max} step=${field==='bpm'?1:'any'} placeholder=${L('자동','Auto')}
        ?required=${this.plan[field]!=null} .value=${String(value??'')}
        @input=${({target}:{target:HTMLInputElement})=>this.put(field,target.value===''?undefined:target.valueAsNumber)}><span>${field==='bpm'?'BPM':L('초','s')}</span>`;
    }
    if(field==='instruction')return html`<textarea aria-label=${title} rows="3" maxlength="1000" placeholder=${L('비워 두면 목소리도 말투도 알아서 정해요','Left empty, the voice and the manner are up to the model')}
      .value=${String(value??'')} @input=${({target}:{target:HTMLTextAreaElement})=>this.put(field,target.value)}></textarea>`;
    return (field==='shape'?Object.keys(SHAPES):[true,false]).map(option=>html`<label>
      <input type="radio" name=${field} .checked=${option===value} @change=${()=>this.put(field,option)}><span>${valueLabel(field,option)}</span></label>`);
  }
  private row(field:EditField){
    return html`<div class="row"><span>${L(...TITLES[field])}</span>
      <div class="inputs" role="group" aria-label=${L(...TITLES[field])}>${this.input(field)}</div></div>`;
  }
  protected override render(){
    return html`<form aria-label=${L('초안 조정','Adjust draft')} @submit=${this.submit}
      @keydown=${(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.finish(null)}}}>
      <header><strong>${L('초안 조정','Adjust draft')}</strong><span>${modelName(this.plan.model)}</span></header>
      ${FIELDS[this.plan.kind].map(field=>this.row(field))}
      <footer><button type="button" @click=${()=>this.finish(null)}>${L('돌아가기','Back')}</button><button class="make">${L('이대로 만들기','Make this')}</button></footer>
    </form>`;
  }
  static override styles=[base,css`
    :host{container:adjust / inline-size;overflow:auto;overscroll-behavior:contain;border-radius:var(--radius-24);color:var(--color-home-adjust-ink);
      background:var(--backdrop-home-adjust);border:1px solid var(--color-home-adjust-edge);box-shadow:var(--shadow-home-adjust);backdrop-filter:blur(18px);
      line-height:1.45;}
    @container style(--motion:full) { :host { animation:open .32s var(--ease-home); } }
    @keyframes open{from{opacity:.2;translate:0 8px}}
    form{padding:20px 24px}
    header,.row,footer,.inputs{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    header{padding-bottom:14px;color:var(--color-home-adjust-quiet);font-size:var(--font-size-13)}
    strong{font-size:var(--font-size-18);font-weight:600;color:var(--color-home-adjust-ink)}
    .row{border-top:1px solid var(--color-home-adjust-line);padding:13px 0;color:var(--color-home-adjust-soft)}
    .inputs{gap:3px;color:var(--color-home-adjust-ink)}
    label{cursor:pointer;position:relative}
    label input{position:absolute;opacity:0;width:1px}
    label span{display:block;border-radius:var(--radius-10);padding:8px 12px;color:var(--color-home-adjust-soft);transition:background .2s,color .2s}
    label :checked+span{color:var(--color-accent);background:color-mix(in srgb,var(--color-accent) 9%,transparent)}
    input[type=number]{max-width:156px;font:inherit;font-variant-numeric:tabular-nums;border:1px solid var(--color-home-adjust-field-edge);border-radius:var(--radius-8);
      background:var(--color-home-adjust-field);color:inherit;padding:8px;color-scheme:dark}
    input[type=number]{width:95px;text-align:right}
    .inputs:has(textarea){flex:1 1 100%}
    textarea{width:100%;field-sizing:content;min-height:4lh;max-height:12lh;resize:none;scrollbar-width:thin;font:inherit;border:1px solid var(--color-home-adjust-field-edge);border-radius:var(--radius-8);background:var(--color-home-adjust-field);color:inherit;padding:10px 12px}
    input+span{margin-left:4px}
    label input+span{margin-left:0}
    footer{padding-top:16px;border-top:1px solid var(--color-home-adjust-line)}
    button{border:0;background:none;padding:9px 0;color:var(--color-home-adjust-soft);font:inherit;cursor:pointer}
    button:hover{color:var(--color-home-adjust-ink)}
    .make{font-weight:600;padding:10px 20px;border-radius:var(--radius-24);background:var(--color-accent);color:var(--color-on-accent)}
    .make:hover{color:var(--color-on-accent);filter:brightness(1.08)}
    label :focus-visible+span{outline:var(--focus-outline);outline-offset:var(--focus-gap)}
    @container adjust (max-width:420px){form{padding:16px}label span{padding:8px}.row{padding:9px 0}}
  `];
}
customElements.define('awiw-home-adjust',HomeAdjust);
declare global{interface HTMLElementTagNameMap{'awiw-home-adjust':HomeAdjust}}
