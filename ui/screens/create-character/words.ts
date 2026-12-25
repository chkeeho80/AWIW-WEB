import {html,nothing} from 'lit';
import {koEn as k,t} from '../../../shared/i18n.js';
import {APPEARANCE_GROUPS,CHARACTER_RECIPE_IDS} from '../../../shared/character-studio-state.js';
import {CHARACTER_STAGE_WORDS as MAIN,CHARACTER_STAGE_MORE_WORDS as MORE,NUMBER_WORDS,describeWord,st} from '../../../shared/character-words.js';
import {stageIcon} from '../../parts/create/stage.ts';
import {wordDial} from '../../parts/create/word-dial.ts';
import {slider} from '../../parts/create/slider.ts';
import {choices} from '../../parts/choices.ts';
import type {CharacterSession as Session,Picture} from '../../data/create-character.ts';
import {Figure,PART} from './figure.ts';

/** What unfolds above the words of the composer, one thing at a time. */
export type Box={open:string;toggle:(id:string)=>void;shut:()=>void;repaint:()=>void;preview:(row:Picture)=>void};
export const tray=(title:string,shut:()=>void,body:unknown)=>html`<section class="tray"><header><strong>${title}</strong><i></i>
  <button class="shut" aria-label=${st('close')} @click=${shut}>×</button></header>${body}</section>`;

const FIELDS:Record<string,string[]>=Object.fromEntries(APPEARANCE_GROUPS.flatMap(group=>group.fields).map(field=>[field.key,field.options.map((o:{value:string})=>o.value)]));
const option=(key:string,value:string)=>t('characterStudio.option.'+key+'.'+value);
const named=(key:string)=>t('characterStudio.appearance.'+key);
export const lookLine=(look:Record<string,string>)=>['age','heritage','gender','bodyType','hairStyle'].map(key=>option(key,look[key])).join(' · ');
export const recipeName=(s:Session,id:string)=>s.cs.catalog?.recipes?.find(r=>r.id===id)?.name||s.p.tr('model_'+id);
/** Who draws the faces: one model as many times as asked, or several, a face each. */
export const drawers=(s:Session)=>s.cs.faceWay.spread?s.cs.faceWay.models:[s.draft.candidateRecipeId];
const MODEL_WORDS=[['빠르고 사진 같아요','Quick, and like a photograph'],['피부와 빛이 섬세해요','Fine in skin and light'],['또렷하고 말을 잘 따라요','Clear, and follows the words']];

/** The sentence that says who this is, and the person of light who follows it. */
export class LookWords{
  readonly figure=new Figure();
  more=false;
  private drawn='';
  private back=0;
  private hit='';
  private box:Box;
  constructor(box:Box){this.box=box}
  reset(){this.more=false;this.drawn='';this.let()}
  let(){clearTimeout(this.back);this.figure.hold='';this.figure.step(false)}
  /** The figure takes the looks of the character on the stage. */
  follow(look:Record<string,string>){
    const key=JSON.stringify(look);if(key===this.drawn)return;
    this.drawn=key;this.figure.set(look).catch(()=>{if(this.drawn===key)this.drawn=''});
  }
  private turn(s:Session,key:string,value:string){
    s.draft.appearance[key]=value;this.watch(key);s.save();
    this.back=window.setTimeout(()=>{if(!PART[this.box.open])this.figure.hold=''},1500);
  }
  private watch(key:string){clearTimeout(this.back);this.figure.hold=key}
  leave(key:string){
    clearTimeout(this.back);
    this.back=window.setTimeout(()=>{this.figure.hold=PART[this.box.open]?this.box.open:'';if(!this.figure.hold&&PART[key])this.figure.step(false)},700);
  }
  private show(key:string){if(MORE.includes(key))this.more=true;this.box.toggle(key);if(this.box.open)this.watch(key);else this.leave(key)}
  private word(s:Session,key:string,after:string){
    const all=FIELDS[key],now=all.indexOf(s.draft.appearance[key]);
    return html`<span class="phrase" @pointerenter=${()=>this.watch(key)} @pointerleave=${()=>this.leave(key)}>${wordDial({key,label:named(key),
      words:all.map(value=>describeWord(key,{[key]:value},option)),now,open:this.box.open===key,disabled:s.blocked,
      turn:to=>this.turn(s,key,all[to]),press:()=>this.show(key)})}<span>${after}</span></span>`;
  }
  /** The translated sentence as it stands: what follows a word stays with it, so a line never breaks between them. */
  private phrases(s:Session,keys:string[],which:string){
    const parts:string[]=st(which,Object.fromEntries(keys.map(key=>[key,'|'+key+'|']))).split('|'),out:unknown[]=[];
    const plain=(text:string)=>{if(text.trim())out.push(html`<span class="phrase">${text.trim()}</span>`)};
    plain(parts[0]);
    for(let i=1;i<parts.length;i+=2){
      const after=parts[i+1]||'',cut=after.search(/[.,] /);
      out.push(this.word(s,parts[i],(cut<0?after:after.slice(0,cut+1)).trimEnd()));
      if(cut>=0)plain(after.slice(cut+1));
    }
    return out;
  }
  private mix(s:Session){
    const look=s.draft.appearance,any=(list:string[])=>list[Math.floor(Math.random()*list.length)],between=(low:number,high:number)=>String(low+Math.floor(Math.random()*(high-low+1)));
    for(const key of [...MAIN,...this.more?MORE:[]]){
      if(key==='gender'||key==='outfit'||key==='style'||key==='facialHair')continue;
      look[key]=key==='age'?between(20,29):key==='height'?look.gender==='female'?between(158,174):between(170,188):any(FIELDS[key]);
    }
    s.save();
  }
  /** The choices of one word, or who draws. */
  tray(s:Session,id:string){
    if(id==='models')return this.models(s);
    const all=FIELDS[id],value=s.draft.appearance[id];
    return tray(named(id),()=>{this.box.shut();this.leave(id)},html`<fieldset ?disabled=${s.blocked}>${NUMBER_WORDS.has(id)?slider({label:id==='age'?k('살','years'):'cm',value:Number(value),
      min:Number(all[0]),max:Number(all.at(-1)),step:1,change:v=>this.turn(s,id,String(Math.round(v)))}):
      choices({label:named(id),value,options:all.map(o=>({id:o,label:option(id,o)})),onPick:o=>this.turn(s,id,o)})}</fieldset>`);
  }
  private models(s:Session){
    const {cs}=s,now=drawers(s);
    const press=(id:string)=>{
      const next=CHARACTER_RECIPE_IDS.filter(one=>one===id?!now.includes(id):now.includes(one));if(!next.length)return;
      if(cs.faceWay.spread=next.length>1)cs.faceWay.models=next;else s.draft.candidateRecipeId=next[0];
      s.save();
    };
    return tray(k('누가 얼굴을 그릴까요?','Who draws the faces?'),this.box.shut,html`<fieldset class="models" ?disabled=${s.blocked}>${CHARACTER_RECIPE_IDS.map((id,i)=>{
      const off=cs.catalog?.recipes?.find(r=>r.id===id)?.available===false;
      return html`<button data-model=${id} aria-pressed=${now.includes(id)} ?disabled=${off&&!now.includes(id)} @click=${()=>press(id)}><b>${recipeName(s,id)}</b>
        <span>${off?st('notReady'):k(MODEL_WORDS[i][0],MODEL_WORDS[i][1])}</span></button>`})}</fieldset>
      <p>${now.length>1?k(`고른 모델마다 한 명씩, 모두 ${now.length}명이 나와요`,`One face from each, ${now.length} in all`):
        k('여럿을 고르면 모델마다 한 명씩 그려서 비교할 수 있어요','Choose several and each draws one face, to compare')}</p>`);
  }
  // ---- the box while the person is put into words
  private make(s:Session){this.let();this.box.shut();void s.run(()=>{s.cs.viewStep=1;return s.p.runCandidates()})}
  private ready(s:Session){
    const {cs,p,draft}=s;
    return !!p.effectiveEnvironment(draft)&&!cs.loading&&!!cs.catalog?.recipes?.some(r=>r.available&&drawers(s).includes(r.id));
  }
  faceCount(s:Session){return s.cs.faceWay.spread?s.cs.faceWay.models.length:s.cs.faceWay.count}
  ask(s:Session){
    const met=s.draft.candidates.length;
    return html`<div class="ask"><div class="story">${this.phrases(s,MAIN,'sentence')}${this.more?html`<span class="rest"></span>${this.phrases(s,MORE,'sentenceMore')}`:nothing}</div>
        <button class="run" data-make ?disabled=${s.blocked||!this.ready(s)} @click=${()=>this.make(s)}>${k('얼굴 만나기','Meet the faces')}</button></div>
      <div class="under"><div class="tools">
        <button data-more-words aria-expanded=${this.more} @click=${()=>{this.more=!this.more;if(MORE.includes(this.box.open))this.box.shut();this.box.repaint()}}>${this.more?k('− 이목구비 접기','− Less of the face'):k('+ 이목구비까지','+ More of the face')}</button>
        <button data-mix ?disabled=${s.blocked} @click=${()=>this.mix(s)}>${stageIcon('shuffle')}${k('마음대로 섞기','Surprise me')}</button>
        <button data-from-assets ?disabled=${s.blocked||!s.ctx.chooseAsset} @click=${()=>s.run(()=>s.choose())}>${k('가진 얼굴로 시작','Start from a face you have')}</button>
        ${met?html`<button data-back-to-faces @click=${()=>{s.cs.viewStep=1;this.box.shut();s.redraw()}}>${k(`만난 얼굴 ${met}명 보기`,`Back to the ${met} faces`)}</button>`:nothing}</div></div>`;
  }
  // ---- the box while one of the faces is chosen
  front(s:Session){return s.draft.candidates.find(r=>r.assetId===s.cs.candidateLook)||s.draft.candidates[0]}
  choose(s:Session){
    const run=s.cs.candidateRun,rows=s.draft.candidates,front=this.front(s),at=rows.indexOf(front),more=this.faceCount(s);
    const which=['첫','두','세','네','다섯','여섯','일곱','여덟','아홉','열'][at],edit=()=>{s.cs.viewStep=0;s.redraw()};
    const said=!run?k(`${which||at+1}${which?' ':''}번째 사람으로 할까요?`,`Is this the one? (${at+1} of ${rows.length})`):
      run.stopped?k('지금 얼굴까지만 만들고 멈춰요','Stopping after this face'):run.done?k(`${run.done}명이 나왔어요. 다음 사람이 오고 있어요`,`${run.done} here. The next one is on the way`):
        rows.length?k('새로운 사람이 오고 있어요','Someone new is on the way'):k('빛이 모여 첫 번째 얼굴이 되고 있어요','The light is gathering into the first face');
    return html`<div class="ask"><h2 role="status">${said}</h2>${run?html`<button class="stop" ?disabled=${run.stopped} @click=${()=>{run.stopped=true;s.redraw()}}>${st('stop')}</button>`:
        html`<button class="run" data-choose-face ?disabled=${s.blocked||!front} @click=${()=>s.p.chooseFace(front)}>${k('이 얼굴로','This face')}</button>`}</div>
      <div class="under"><button class="sum" title=${k('문장으로 돌아가 고치기','Back to the sentence')} ?disabled=${!!run} @click=${edit}>${lookLine(s.draft.appearance)}</button>
        <div class="tools"><i></i>${run?nothing:html`<button data-more-faces ?disabled=${s.blocked||!this.ready(s)} @click=${()=>this.make(s)}>${k(`+ ${more}명 더 만나기`,`+ Meet ${more} more`)}</button>
          <button data-edit-look @click=${edit}>${k('모습 고치기','Change the look')}</button>`}</div></div>`;
  }
  // ---- touching the person on the stage
  touch(s:Session,e:PointerEvent|MouseEvent,x:number,y:number,label:HTMLElement){
    const key=this.figure.at(x,y),stage=e.currentTarget as HTMLElement;
    if(key!==this.hit){
      this.hit=key;stage.toggleAttribute('data-hit',!!key);this.figure.hover=PART[this.box.open]?'':key;
      if(key)[label.children[0].textContent,label.children[1].textContent]=[named(key),option(key,s.draft.appearance[key])];
    }
    label.style.transform=`translate(${x}px,${y-12}px)`;
  }
  away(stage:HTMLElement){this.hit=this.figure.hover='';stage.removeAttribute('data-hit')}
  press(){
    if(this.hit){this.show(this.hit);return true}
    this.box.shut();this.let();return false;
  }
}
