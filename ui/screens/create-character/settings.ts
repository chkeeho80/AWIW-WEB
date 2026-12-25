import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {characterCandidatePrompt,characterReferencePrompt,CHARACTER_BODY_REFERENCE_ROLES,CHARACTER_GENERATION_DIMENSIONS} from '../../../shared/character-studio-state.js';
import {st,SIZE_PRESETS} from '../../../shared/character-words.js';
import type {LoraPicker} from '../../parts/create/lora-picker.ts';
import {modelChip,type LineChip} from '../../parts/create/settings-deck.ts';
import {slider} from '../../parts/create/slider.ts';
import {choices} from '../../parts/choices.ts';
import {drawers,recipeName,type Box} from './words.ts';
import type {CharacterSession as Session} from '../../data/create-character.ts';

const VIEW_MODEL='FLUX.3 Image Klein';
const times=(size:string)=>size.replace('x',' × ');
/** How it is made, in one line under the box. */
export function chips(s:Session,box:Box):LineChip[]{
  const {cs,p,draft:d,role,generation:g}=s,env=p.effectiveEnvironment(d),size=g.width+'x'+g.height,way=cs.faceWay,now=drawers(s);
  const known=cs.loading||!cs.catalog?undefined:role?s.referenceReady:now.every(id=>cs.catalog?.recipes?.find(r=>r.id===id)?.available);
  return [role?{section:'where',body:modelChip(VIEW_MODEL,known,env)}:
      {section:'models',press:()=>box.toggle('models'),body:modelChip(now.length>1?k(`모델 ${now.length}개`,`${now.length} models`):recipeName(s,now[0]),known,env)},
    ...role?[]:[{section:'count',body:k(`얼굴 ${way.spread?now.length:way.count}명`,`${way.spread?now.length:way.count} faces`),
      wheel:(step:number)=>{if(!s.blocked&&!way.spread){way.count=Math.max(1,Math.min(6,way.count-step));s.redraw()}}}],
    {section:'size',body:times(size),wheel:step=>{
      const to=SIZE_PRESETS[SIZE_PRESETS.indexOf(size)+step];
      if(to&&!s.blocked){const [width,height]=to.split('x').map(Number);void s.run(()=>s.changeGeneration({width,height}))}
    }},
    ...g.loras.length?[{section:'lora',body:html`LoRA <strong>${g.loras.length}</strong>`}]:[]];
}
export function settings(s:Session,picker:LoraPicker){
  const {p,cs,draft:d,role,generation:g}=s,env=p.effectiveEnvironment(d);
  const {min,max,step}=CHARACTER_GENERATION_DIMENSIONS,size=g.width+'x'+g.height,way=cs.faceWay;
  const files=Object.values((p.recipe()?.modelFields||{}) as Record<string,{selected?:string}>).flatMap(field=>field?.selected?[String(field.selected).split(/[\\/]/).pop()?.replace(/\.[a-z0-9]+$/i,'')]:[]);
  const status=(ready:boolean)=>st(ready?'ready':'notReady'),resize=(next:Partial<{width:number;height:number}>)=>void s.run(()=>s.changeGeneration(next));
  return html`<fieldset ?disabled=${s.blocked}>
    <section class="parameters">
      ${role?nothing:html`<div data-section="count">${slider({label:k('얼굴 수','Faces'),value:way.spread?way.models.length:way.count,min:1,max:6,step:1,disabled:way.spread,
        note:way.spread?k('모델마다 한 명씩이에요','One from each model'):'',change:count=>{way.count=count;s.redraw()}})}</div>`}
      ${(['width','height'] as const).map(key=>slider({label:key==='width'?k('가로','Width'):k('세로','Height'),value:g[key],min,max,step,change:value=>resize({[key]:value})}))}
    </section>
    <section data-section="size"><div class="line"><small>${st('size')}</small>${choices({label:st('size'),value:size,options:SIZE_PRESETS.map(id=>({id,label:times(id)})),
      onPick:id=>{const [width,height]=id.split('x').map(Number);resize({width,height})}})}</div></section>
    ${words(s)}
    <section data-section="lora"><div class="line loras"><small>LoRA</small>${g.loras.length?html`<b>${g.loras.length}</b>`:nothing}${addLora(s,picker)}
        ${CHARACTER_BODY_REFERENCE_ROLES.includes(role)?html`<span class="hint">${p.tr('rgLoraNudeNote')}</span>`:nothing}</div>
      ${g.loras.map((_,i)=>weights(s,picker,i))}</section>
    <section data-section="where"><div class="line"><small>${st('factsRuns')}</small>
        <select aria-label=${st('factsRuns')} @change=${(e:Event)=>{d.environmentId=(e.target as HTMLSelectElement).value;s.save();void p.refresh()}}>
          ${cs.environments.map(row=>html`<option value=${row.id} ?selected=${row.id===env}>${row.name||row.id}</option>`)}
          ${!cs.environments.length?html`<option value="">${p.tr('noEnvironment')}</option>`:nothing}</select>
        <span>${role?VIEW_MODEL:recipeName(s,d.candidateRecipeId)} · ${status(!cs.loading&&(role?s.referenceReady:!!p.recipe()?.available))}</span>
        <button class="word" ?disabled=${cs.loading} @click=${()=>s.run(()=>s.reload())}>${p.tr('refresh')}</button>
        ${!role&&files.length?html`<span class="hint">${files.join(' · ')}</span>`:nothing}</div></section>
  </fieldset>`;
}
/** The words that are sent, as they are sent, and what is added for every character. */
function words(s:Session){
  const {p,cs,draft:d,role}=s,body=CHARACTER_BODY_REFERENCE_ROLES.includes(role);
  const sent=role?characterReferencePrompt(d,role,{added:cs.referenceDefaults}):characterCandidatePrompt(d),own=role?d.referencePrompts[role]?.trim():d.candidatePrompt;
  const set=(value:string)=>{if(role)d.referencePrompts[role]=value;else d.candidatePrompt=value;s.save()};
  const last=role?[...d.jobs].reverse().find(j=>j.kind==='reference'&&j.role===role&&(j.nativeId||j.promptId)):undefined;
  return html`<section data-section="words"><div class="line written"><small>${st('sent')}</small><div>
        <textarea data-sent spellcheck="false" maxlength="8000" aria-label=${st('sent')} .value=${live(own||sent)} @input=${(e:Event)=>set((e.target as HTMLTextAreaElement).value)}></textarea>
        <nav><span>${st(own?'promptOwn':'promptSuggested')}</span>${own?html`<button @click=${()=>set('')}>${st('sentReset')}</button>`:nothing}
          <button @click=${()=>s.run(()=>navigator.clipboard.writeText(sent))}>${st('copySent')}</button></nav></div></div>
    ${role?html`<div class="line written"><small>${st('factsAdded')}</small><div><textarea maxlength="2000" aria-label=${st('factsAdded')} placeholder=${p.tr(body?'rgAddedPlaceholderBody':'rgAddedPlaceholder')} .value=${live(cs.referenceDefaults[role]||'')}
        @input=${(e:Event)=>{p.setReferenceDefault(role,(e.target as HTMLTextAreaElement).value);s.redraw()}}></textarea>${body?html`<nav><span>${p.tr('rgAddedNudeNote')}</span></nav>`:nothing}</div></div>`:nothing}
    ${last?html`<details><summary><small>${st('factsLast')}</small><span>${last.settings?.replacementPrompt||last.replacementPrompt}</span></summary><p class="inset">${last.settings?.replacementPrompt||last.replacementPrompt}</p></details>`:nothing}</section>`;
}
function addLora(s:Session,picker:LoraPicker){
  const {role,draft:d,p,cs}=s,env=p.effectiveEnvironment(d);
  if(!env||role&&!cs.editCatalog?.editing?.flux3ReferenceEdit?.loraSupport?.available)return html`<span class="hint">${p.tr(env?'referenceLoraUnavailable':'noEnvironment')}</span>`;
  return html`<span @click=${(e:Event)=>{if((e.target as Element).closest('[data-find-lora]'))void s.run(()=>s.listLoras())}}>${picker.view(s.loras,s.files,s.generation.loras,(name,details)=>{
    if(s.blocked||role!==s.role||d!==s.draft)return false;
    try{s.changeGeneration({loras:[...s.generation.loras,{name,strengthModel:1,strengthClip:1}]});picker.remember(env,name,details);return true}catch(e){s.fail(e);return false}
  })}</span>`;
}
function weights(s:Session,picker:LoraPicker,index:number){
  const {p,generation:g}=s,row=g.loras[index],details=picker.details(p.effectiveEnvironment(s.draft),row.name),mixed=row.strengthModel!==row.strengthClip;
  const change=(next:object)=>void s.run(()=>s.changeGeneration({loras:g.loras.map((item,i)=>i===index?{...item,...next}:item)}));
  const weight=(label:string,keys:('strengthModel'|'strengthClip')[])=>slider({label:p.tr(label),value:row[keys[0]],min:-20,max:20,step:.05,from:-2,to:2,
    change:value=>change(Object.fromEntries(keys.map(key=>[key,value])))});
  const apart=mixed||s.apart.has(row.name);
  return html`<div class="line lora">${details?.previewUrl?html`<img src=${details.previewUrl} alt="" width="48" height="48">`:nothing}
    <button title=${row.name} @click=${()=>picker.lookup(s.loras,row.name)}>${details?.displayName||row.name}</button>
    ${apart?html`${weight('loraModelWeight',['strengthModel'])}${weight('loraClipWeight',['strengthClip'])}`:weight('loraWeight',['strengthModel','strengthClip'])}
    ${mixed?nothing:html`<button class="word" aria-pressed=${apart} @click=${()=>{if(!s.apart.delete(row.name))s.apart.add(row.name);s.redraw()}}>${k('개별 조절','Separate weights')}</button>`}
    <button class="away" aria-label=${p.tr('removeLora')} @click=${()=>s.run(()=>s.changeGeneration({loras:g.loras.filter((_,i)=>i!==index)}))}>×</button></div>`;
}
