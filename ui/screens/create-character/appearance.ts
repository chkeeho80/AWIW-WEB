import {stageIcon} from '../../parts/create/stage.ts';
import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {t} from '../../../shared/i18n.js';
import type {LoraPicker} from '../../parts/create/lora-picker.ts';
import {characterCandidatePrompt,APPEARANCE_GROUPS,CHARACTER_RECIPE_IDS} from '../../../shared/character-studio-state.js';
import {CHARACTER_STAGE_WORDS,CHARACTER_STAGE_MORE_WORDS,describeWord,wordChoices,NUMBER_WORDS,st} from '../../../shared/character-words.js';
import {sizeControl,loraButton} from './settings.ts';
import {rr} from '../../../shared/character-camera.js';
import type {CharacterSession as Session,Picture} from '../../data/create-character.ts';

const fields=APPEARANCE_GROUPS.flatMap(group=>group.fields);
const optionLabel=(key:string,value:string)=>t('characterStudio.option.'+key+'.'+value);
export const scene=html`<div class="scene" data-cs-scene aria-hidden="true"><canvas></canvas></div>`;
export const raw=(row:Picture)=>'/api/gallery/images/'+encodeURIComponent(row.assetId)+'/file';

export class Appearance{
  word='';
  more=false;
  sent=false;
  reset(){this.word='';this.more=this.sent=false}
  private phrase(s:Session,more:boolean){
    const keys=more?CHARACTER_STAGE_MORE_WORDS:CHARACTER_STAGE_WORDS;
    const appearance=s.draft.appearance;
    const sentence=st(more?'sentenceMore':'sentence',Object.fromEntries(keys.map(key=>[key,'|'+key+'|'])));
    return sentence.split('|').map((token:string,i:number)=>i%2===0?token:html`<button data-word=${token}
      ?disabled=${s.blocked} aria-pressed=${this.word===token} @click=${()=>{this.word=this.word===token?'':token;s.redraw()}}>${describeWord(token,appearance,optionLabel)}</button>`);
  }
  private tray(s:Session){
    const field=fields.find(f=>f.key===this.word);if(!field)return nothing;
    const {key,options}=field,value=s.draft.appearance[key];
    const select=(v:string)=>{if(options.some((o:{value:string})=>o.value===v)){s.draft.appearance[key]=v;s.save()}};
    const choice=(v:string)=>html`<button aria-pressed=${v===value} @click=${()=>select(v)}>${optionLabel(key,v)}</button>`;
    const low=Number(options[0].value),high=Number(options.at(-1).value);
    return keyed(key,html`<fieldset class="tray" ?disabled=${s.blocked} aria-label=${t(field.labelKey)}>
      ${NUMBER_WORDS.has(key)?html`<label>${t(field.labelKey)} <input type="number" min=${low} max=${high} .value=${live(value)}
        @change=${(e:Event)=>{const input=e.target as HTMLInputElement;
          if(input.value)select(String(Math.max(low,Math.min(high,Math.round(input.valueAsNumber)))));
          input.value=s.draft.appearance[key]}}></label>${wordChoices(key).map(v=>choice(String(v)))}`:
        options.map((o:{value:string})=>choice(o.value))}
    </fieldset>`);
  }
  stage(s:Session,faces:boolean,details:unknown,preview:(image:Picture)=>void){
    const d=s.draft,front=this.front(s),rows=d.candidates;
    const at=rows.indexOf(front);
    if(faces)return keyed(JSON.stringify([d.id,at,rows.map(r=>r.assetId)]),html`<section class="stage pick" data-cr-pick data-character=${d.id}>
      ${scene}<div class="cs-stage-spot"></div>
      <div class="people" aria-label=${rr('pickPeople')}>${rows.map((row,i)=>{
        const pos=(i-at+rows.length)%rows.length;
        return html`<button class="cr-cand" tabindex="-1" data-p=${pos} data-id=${row.assetId} aria-pressed=${pos===0}
          aria-label=${s.p.tr('candidateNumber',{number:i+1})} @click=${()=>{if(!pos)preview(row);else{s.cs.candidateLook=row.assetId;s.redraw()}}}>
          <img src=${s.p.cutUrl(row)} data-raw=${raw(row)} alt=""></button>`
      })}</div>${s.cs.candidateRun?html`<i class="scan"></i>`:nothing}<div class="pick-note"><small>${rr('pickKicker')}</small><h2>${rr('pickTitle')}</h2><p>${rows.length?rr('pickHelp'):rr('pickWaiting')}</p>
        <div class="candidate-list">${rows.map((r,i)=>html`<button aria-pressed=${r===front} @click=${()=>{s.cs.candidateLook=r.assetId;s.redraw()}}>${s.p.tr('candidateNumber',{number:i+1})}${r.recipeName?html`<small>${r.recipeName}</small>`:nothing}</button>`)}</div>
        <div class="notes">
          ${s.cs.candidateRun?nothing:this.make(s,true)}
          <button ?disabled=${s.blocked} @click=${()=>{s.cs.viewStep=0;s.redraw()}}>${stageIcon('pencil')} ${rr('pickSentence')}</button>
        </div>
        ${this.more?html`<div class="sentence"><span>${this.phrase(s,true)}</span></div>${this.tray(s)}`:nothing}
      </div></section>`);
    return html`<section class="stage who">${scene}<div class="cs-stage-spot"></div>
      <div class="words"><small>${st('kicker')}</small><h2>${st('whoTitle')}</h2><p>${st('whoHelp')}</p>
        <div class="sentence">${this.phrase(s,false)}${this.more?html`<br><span>${this.phrase(s,true)}</span>`:nothing}</div>
        ${this.tray(s)}${this.sent?details:nothing}
      </div></section>`;
  }
  private front(s:Session){return s.draft.candidates.find(r=>r.assetId===s.cs.candidateLook)||s.draft.candidates[0]}
  controls(s:Session,faces:boolean,settings:()=>void,picker:LoraPicker){
    const {p,cs,draft:d}=s,{spread,models}=cs.faceWay;
    const model=(id:string)=>cs.catalog?.recipes?.find(r=>r.id===id);
    const name=(id:string)=>model(id)?.name||p.tr('model_'+id);
    return html`<fieldset class="chips" ?disabled=${s.blocked}>
      ${spread?CHARACTER_RECIPE_IDS.map(id=>html`<button aria-pressed=${models.includes(id)} @click=${()=>{
        if(models.includes(id)&&models.length===1)return;
        cs.faceWay.models=models.includes(id)?models.filter(x=>x!==id):[...models,id];s.redraw()
      }}>${name(id)}</button>`):html`<select class="model" aria-label=${p.tr('model')} .value=${d.candidateRecipeId}
        @change=${(e:Event)=>{d.candidateRecipeId=(e.target as HTMLSelectElement).value;s.save()}}>
        ${CHARACTER_RECIPE_IDS.map(id=>html`<option value=${id} ?selected=${id===d.candidateRecipeId} ?disabled=${model(id)?.available===false}>${name(id)}</option>`)}
      </select>`}
      <span class="pair">${[false,true].map(many=>html`<button aria-pressed=${spread===many} @click=${()=>{cs.faceWay.spread=many;s.redraw()}}>${st(many?'wayMany':'wayOne')}</button>`)}</span>
      ${sizeControl(s)}${loraButton(s,picker)}<button data-more @click=${settings}>${stageIcon('sliders-horizontal')} ${st('settings')}</button>
      <span class="space"></span><button ?disabled=${!s.ctx.chooseAsset} @click=${()=>s.run(()=>s.choose())}>${stageIcon('folder-open')} ${st('fromAssets')}</button>
      <button aria-pressed=${this.more} @click=${()=>{
        this.more=!this.more;if(!this.more&&CHARACTER_STAGE_MORE_WORDS.includes(this.word))this.word='';s.redraw()}}>${stageIcon('layers')} ${st('details')}</button>
      ${faces?nothing:html`<button aria-pressed=${this.sent} @click=${()=>{this.sent=!this.sent;s.redraw()}}>${stageIcon('file')} ${st('sent')}</button>`}
    </fieldset>`;
  }
  private make(s:Session,faces:boolean){
    const {cs,p,draft:d}=s;
    const ready=p.effectiveEnvironment(d)&&!cs.loading&&(cs.faceWay.spread?
      cs.catalog?.recipes?.some(r=>r.available&&cs.faceWay.models.includes(r.id)):p.recipe()?.available);
    return html`<button class=${faces?'':'run'} data-make ?disabled=${s.blocked||!ready}
      @click=${()=>s.run(()=>{cs.viewStep=1;return p.runCandidates()})}>
      ${stageIcon(faces?'plus':'sparkles')} ${faces?rr('pickMore',{count:this.count(s)}):st('makeFaces')}</button>`;
  }
  private count(s:Session){return s.cs.faceWay.spread?s.cs.faceWay.models.length:3}
  actions(s:Session,faces:boolean){
    const run=s.cs.candidateRun,front=this.front(s);
    return run?html`<span role="status">${st('making',run)}</span><button ?disabled=${run.stopped} @click=${()=>{run.stopped=true;s.redraw()}}>${st('stop')}</button>`:
      html`<span>${faces?rr('pickNote'):st('plan',{count:this.count(s)})}</span>
        ${faces?html`<button class="run" ?disabled=${s.blocked||!front} @click=${()=>s.p.chooseFace(front)}>${stageIcon('check')} ${rr('pickChoose')}</button>`:this.make(s,false)}`;
  }
}
export function archive(s:Session,preview:(image:Picture)=>void){
  const {draft:d,p}=s;
  return html`<section class="archive"><h2>${p.tr(s.cs.viewStep===0?'stepAppearance':'candidateList')}</h2>
    ${s.cs.viewStep===0?html`<p>${p.tr('appearanceLocked')}</p>
      <details><summary>${p.tr('originalGenerationSettings')}</summary>
        <p>${p.recipe()?.name||d.candidateRecipeId} · ${d.generation.width} × ${d.generation.height}</p>
        ${d.generation.loras.map(row=>html`<p>${row.name} · ${p.tr('loraModelWeight')} ${row.strengthModel} · ${p.tr('loraClipWeight')} ${row.strengthClip}</p>`)}
      </details>
      <h3>${p.tr('candidatePromptLabel')}</h3><p class="sent">${characterCandidatePrompt(d)}</p>`:nothing}
    ${s.cs.viewStep===0?APPEARANCE_GROUPS.map(group=>html`<h3>${t(group.labelKey)}</h3>
      <p>${group.fields.map(field=>optionLabel(field.key,s.draft.appearance[field.key])).join(' · ')}</p>`):
      s.draft.candidates.map(row=>html`<button aria-pressed=${row.assetId===s.draft.canonicalId} @click=${()=>preview(row)}>
      <img src=${s.p.thumbUrl(row)} alt=${row.name||row.assetId}>${row.recipeName}</button>`)}
    </section>`
}
