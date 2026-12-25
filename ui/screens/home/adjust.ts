import {LitElement,css,html,nothing} from 'lit';
import {reviewChip} from '../../parts/reminique/review-chip.ts';
import {getLocale} from '../../../shared/i18n.js';
import {expressionLabel,varyExpression,withExpression} from '../../../shared/reminique-expression-fields.js';
import type {EditField,EditValue,Expression,Plan} from '../../data/home.ts';
import {base,emit} from '../../parts/base.ts';
import type {HomeContext} from './context.ts';
import {L,modelName} from './text.ts';

export type Adjusted={changes:Record<string,EditValue>;picked:string[]};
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
  static override properties={idea:{attribute:false},plan:{attribute:false},picker:{attribute:false},values:{state:true},picked:{state:true},chosen:{state:true},varied:{state:true}};
  declare plan:Plan;
  declare idea:string;
  private review?:HTMLElement;
  declare picker:HomeContext['variationPicker'];
  declare private values:Partial<Record<EditField,EditValue>>;
  /** Suggested values the person took. */
  declare private picked:string[];
  /** Expressions of reused works to add. */
  declare private chosen:string[];
  /** The one expression to change for this draft. */
  declare private varied:string;
  private variation:HTMLSelectElement|null=null;
  constructor(){super();this.values={};this.picked=[];this.chosen=[];this.varied=''}

  protected override willUpdate(){
    if(this.hasUpdated)return;
    const receipt=this.plan[`${this.plan.kind}Receipt`];
    if(typeof receipt==='string'&&receipt.startsWith('meaning:'))this.review=reviewChip(this.idea,receipt);
    this.values=Object.fromEntries(FIELDS[this.plan.kind].map(field=>[field,this.plan[field]]));
    if(this.hints.length)this.variation=this.picker(document,this.hints,getLocale()==='en',()=>{this.varied=this.variation!.value});
  }
  protected override firstUpdated(){
    this.renderRoot.querySelector<HTMLElement>('input:checked,input[type=number],textarea')?.focus({preventScroll:true});
  }
  private get hints(){return this.plan.expressionSuggestions||[]}
  private put(field:EditField,value:EditValue){this.values={...this.values,[field]:value}}
  private finish(result:Adjusted|null){emit(this,'adjusted',result)}
  private submit(event:Event){
    event.preventDefault();
    const {plan,values,varied,chosen}=this;
    const changes:Adjusted['changes']=Object.fromEntries(Object.entries(values).filter(([field,value])=>value!==plan[field as EditField]));
    if(chosen.length||varied){
      const field=plan.kind==='voice'?'instruction':'prompt';
      changes[field]=withExpression(plan.kind,String(changes[field]??plan[field]??''),this.cues.filter(cue=>cue.varied||chosen.includes(cue.field)));
    }
    this.finish({changes,picked:this.picked});
  }
  private get cues():Expression[]{return varyExpression(this.hints,this.varied)}
  private choose(field:string,on:boolean){
    this.chosen=on?[...this.chosen,field]:this.chosen.filter(name=>name!==field);
    if(this.varied===field){
      this.variation!.value='';
      this.variation!.dispatchEvent(new Event('change'));
    }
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
    const {plan,values}=this,suggested=plan.editSuggestions?.[field],label=suggested===undefined?'':valueLabel(field,suggested);
    const act=!this.picked.includes(field)?L('내 수정값 사용','Use my edit'):values[field]===suggested?L('제안 선택됨','Selected'):L('다시 적용','Apply again');
    return html`<div class="row"><span>${L(...TITLES[field])}${plan.editDefaults?.includes(field)&&values[field]===plan[field]?html`<small>${L('내 수정 반영','From edits')}</small>`:nothing}</span>
      <div class="inputs" role="group" aria-label=${L(...TITLES[field])}>${this.input(field)}</div>
      ${label?html`<button type="button" class="suggested" @click=${()=>{this.picked=[...new Set([...this.picked,field])];this.put(field,suggested)}}>${act} · ${label}</button>`:nothing}</div>`;
  }
  private reused(){
    const english=getLocale()==='en';
    return html`<div class="row"><span>${L('다시 쓴 작품에서','From reused works')}<small>${L('고른 연출만 추가해요','Only add what you select')}</small></span>
      <div class="inputs">${this.cues.map(cue=>{
        const on=!!cue.varied||this.chosen.includes(cue.field);
        return html`<label><input type="checkbox" .checked=${on} @change=${({target}:{target:HTMLInputElement})=>this.choose(cue.field,target.checked)}>
          <span>${on?'✓':'+'} ${expressionLabel(cue,english)}</span></label>`;
      })}</div></div>
      ${this.variation?html`<div class="row"><span>${L('한 가지만 다르게','Change one thing')}<small>${this.varied?this.variation.title:L('이번 초안에만 적용해요','For this draft only')}</small></span>
        <div class="inputs">${this.variation}</div></div>`:nothing}`;
  }
  protected override render(){
    return html`<form aria-label=${L('초안 조정','Adjust draft')} @submit=${this.submit}
      @keydown=${(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.finish(null)}}}>
      <header><strong>${L('초안 조정','Adjust draft')}</strong><span>${modelName(this.plan.model)}</span></header>
      ${FIELDS[this.plan.kind].map(field=>this.row(field))}
      ${this.review??nothing}
      ${this.hints.length?this.reused():nothing}
      <footer><button type="button" @click=${()=>this.finish(null)}>${L('돌아가기','Back')}</button><button class="make">${L('이대로 만들기','Make this')}</button></footer>
    </form>`;
  }
  static override styles=[base,css`
    :host{container:adjust / inline-size;overflow:auto;overscroll-behavior:contain;border-radius:var(--radius-24);color:var(--color-home-adjust-ink);
      background:var(--backdrop-home-adjust);border:1px solid var(--color-home-adjust-edge);box-shadow:var(--shadow-home-adjust);backdrop-filter:blur(18px);
      line-height:1.45;animation:open .32s var(--ease-home)}
    @keyframes open{from{opacity:.2;translate:0 8px}}
    form{padding:20px 24px}
    header,.row,footer,.inputs{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    header{padding-bottom:14px;color:var(--color-home-adjust-quiet);font-size:var(--font-size-13)}
    strong{font-size:var(--font-size-18);font-weight:600;color:var(--color-home-adjust-ink)}
    .row{border-top:1px solid var(--color-home-adjust-line);padding:13px 0;color:var(--color-home-adjust-soft)}
    small{display:block;color:var(--color-home-adjust-note)}
    .inputs{gap:3px;color:var(--color-home-adjust-ink)}
    label{cursor:pointer;position:relative}
    label input{position:absolute;opacity:0;width:1px}
    label span{display:block;border-radius:var(--radius-10);padding:8px 12px;color:var(--color-home-adjust-soft);transition:background .2s,color .2s}
    label :checked+span{color:var(--color-accent);background:color-mix(in srgb,var(--color-accent) 9%,transparent)}
    input[type=number],select{max-width:156px;font:inherit;font-variant-numeric:tabular-nums;border:1px solid var(--color-home-adjust-field-edge);border-radius:var(--radius-8);
      background:var(--color-home-adjust-field);color:inherit;padding:8px;color-scheme:dark}
    input[type=number]{width:95px;text-align:right}
    .inputs:has(textarea){flex:1 1 100%}
    textarea{width:100%;field-sizing:content;min-height:4lh;max-height:12lh;resize:none;scrollbar-width:thin;font:inherit;border:1px solid var(--color-home-adjust-field-edge);border-radius:var(--radius-8);background:var(--color-home-adjust-field);color:inherit;padding:10px 12px}
    input+span{margin-left:4px}
    label input+span{margin-left:0}
    footer{padding-top:16px;border-top:1px solid var(--color-home-adjust-line)}
    button{border:0;background:none;padding:9px 0;color:var(--color-home-adjust-soft);font:inherit;cursor:pointer}
    button:hover{color:var(--color-home-adjust-ink)}
    .suggested{flex-basis:100%;text-align:right;padding:0;color:var(--color-home-adjust-note);font-size:var(--font-size-13)}
    .make{font-weight:600;padding:10px 20px;border-radius:var(--radius-24);background:var(--color-accent);color:var(--color-on-accent)}
    .make:hover{color:var(--color-on-accent);filter:brightness(1.08)}
    label :focus-visible+span{outline:var(--focus-outline);outline-offset:var(--focus-gap)}
    @container adjust (max-width:420px){form{padding:16px}label span{padding:8px}.row{padding:9px 0}}
    :host-context([data-motion=reduced]){animation:none}
  `];
}
customElements.define('awiw-home-adjust',HomeAdjust);
declare global{interface HTMLElementTagNameMap{'awiw-home-adjust':HomeAdjust}}
