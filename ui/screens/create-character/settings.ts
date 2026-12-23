import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';

import {characterCandidatePrompt,characterReferencePrompt,CHARACTER_BODY_REFERENCE_ROLES,CHARACTER_GENERATION_DIMENSIONS} from '../../../shared/character-studio-state.js';
import {st,SIZE_PRESETS} from '../../../shared/character-words.js';
import {LoraPicker} from '../../parts/create/lora-picker.ts';
import type {CharacterSession as Session} from '../../data/create-character.ts';

export function sizeControl(s:Session){
  const size=s.generation.width+'x'+s.generation.height;
  return html`<select aria-label=${st('size')} @change=${(e:Event)=>{
    const [width,height]=(e.target as HTMLSelectElement).value.split('x').map(Number);
    void s.run(()=>s.changeGeneration({width,height}))
  }}>${[...new Set([...SIZE_PRESETS,size])].map(v=>html`<option ?selected=${v===size} value=${v}>${v.replace('x',' × ')}</option>`)}</select>`
}

export function loraButton(s:Session,picker:LoraPicker,chip=true){
  const {role,draft:d,p,cs}=s;
  if(!p.effectiveEnvironment(d)||role&&!cs.editCatalog?.editing?.flux3ReferenceEdit?.loraSupport?.available){
    const title=p.tr(p.effectiveEnvironment(d)?'referenceLoraUnavailable':'noEnvironment');
    return chip?html`<button disabled title=${title}>LoRA ${s.generation.loras.length}</button>`:title;
  }
  return html`<span @click=${(e:Event)=>{if((e.target as Element).closest("[data-find-lora]"))void s.run(()=>s.listLoras())}}>${picker.view(s.loras,s.files,s.generation.loras,(name,details)=>{
      if(s.blocked||role!==s.role||d!==s.draft)return false;
      try{s.changeGeneration({loras:[...s.generation.loras,{name,strengthModel:1,strengthClip:1}]});picker.remember(s.p.effectiveEnvironment(d),name,details);return true}catch(e){s.fail(e);return false}
    },chip?'LoRA '+s.generation.loras.length:'＋')}</span>`;
}
export function settings(s:Session,picker:LoraPicker){
  const {p,cs,draft:d,role,generation:g}=s;
  const prompt=role?characterReferencePrompt(d,role,{added:cs.referenceDefaults}):characterCandidatePrompt(d);
  const body=CHARACTER_BODY_REFERENCE_ROLES.includes(role),recipe=p.recipe();
  const fields:Record<string,{selected?:string}>=recipe?.modelFields||{};
  const files=Object.values(fields).flatMap(field=>field?.selected?
    [String(field.selected).split(/[\\/]/).pop()?.replace(/\.[a-z0-9]+$/i,'')]:[]);
  const status=(ready:boolean)=>st(ready?'ready':'notReady');
  const setPrompt=(value:string)=>{if(role)d.referencePrompts[role]=value;else d.candidatePrompt=value;s.save()};
  const {min,max,step}=CHARACTER_GENERATION_DIMENSIONS;
  const last=role?[...d.jobs].reverse().find(j=>j.kind==='reference'&&j.role===role&&(j.nativeId||j.promptId)):undefined;
  return html`<fieldset class="settings" ?disabled=${s.blocked}>
    ${role?html`<div>${st('factsMade')} · ${p.recipe()?.name||d.candidateRecipeId} · ${d.generation.width} × ${d.generation.height} · LoRA ${d.generation.loras.length}
      <button @click=${()=>s.run(()=>navigator.clipboard.writeText(characterCandidatePrompt(d)))}>${st('copySent')}</button></div>
      ${last?html`<details><summary>${st('factsLast')}</summary><p>${last.settings?.replacementPrompt||last.replacementPrompt}</p></details>`:nothing}`:nothing}
    <label>${st('factsRuns')} <select @change=${(e:Event)=>{d.environmentId=(e.target as HTMLSelectElement).value;s.save();void p.refresh()}}>
      ${cs.environments.map(row=>html`<option value=${row.id} ?selected=${row.id===p.effectiveEnvironment(d)}>${row.name||row.id}</option>`)}
      ${!cs.environments.length?html`<option value="">${p.tr('noEnvironment')}</option>`:nothing}
    </select> · ${st('factsFace')} ${status(!cs.loading&&!!recipe?.available)} · ${st('factsViews')} ${status(!cs.loading&&s.referenceReady)}
    <button ?disabled=${cs.loading} @click=${()=>s.run(()=>s.reload())}>${p.tr('refresh')}</button></label>
    ${files.length?html`<div>${st('factsFiles')} · ${files.join(' · ')}</div>`:nothing}
    ${cs.connectionError?html`<div role="alert">${cs.connectionError}</div>`:nothing}
    <label>${role?st('promptLabel',{view:p.tr('role_'+role)}):st('sentTitle')}
      <textarea rows="5" maxlength="8000" .value=${live(role?prompt:d.candidatePrompt||prompt)} @input=${(e:Event)=>setPrompt((e.target as HTMLTextAreaElement).value)}></textarea>
    </label>
    <button @click=${()=>setPrompt('')}>${st('sentReset')}</button>
    <button @click=${()=>s.run(()=>navigator.clipboard.writeText(prompt))}>${st('copySent')}</button>
    <div>${st('sizeOwn')} ${(['width','height'] as const).map(key=>html`<input type="number" aria-label=${key} min=${min} max=${max} step=${step}
      .value=${live(String(g[key]))} @change=${(e:Event)=>s.run(()=>s.changeGeneration({[key]:(e.target as HTMLInputElement).valueAsNumber}))}>`)}</div>
    ${role?html`<label>${st('factsAdded')}<textarea maxlength="2000" rows="2" placeholder=${p.tr(body?'rgAddedPlaceholderBody':'rgAddedPlaceholder')} .value=${live(cs.referenceDefaults[role]||'')}
      @input=${(e:Event)=>{p.setReferenceDefault(role,(e.target as HTMLTextAreaElement).value);s.redraw()}}></textarea>${body?p.tr('rgAddedNudeNote'):nothing}</label>`:nothing}
    <div>${st('factsWeights')} ${loraButton(s,picker,false)}</div>
    ${body?html`<small>${p.tr('rgLoraNudeNote')}</small>`:nothing}
    ${g.loras.length?g.loras.map((row,i)=>{
      const details=picker.details(p.effectiveEnvironment(d),row.name);
      const mixed=row.strengthModel!==row.strengthClip;
      const weight=(key?:'strengthModel'|'strengthClip')=>html`<label>${p.tr(!key?'loraWeight':key==='strengthModel'?'loraModelWeight':'loraClipWeight')}
        <input type="number" min="-20" max="20" step="0.05" .value=${live(String(row[key||'strengthModel']))}
          @change=${(e:Event)=>s.run(()=>{
            const value=(e.target as HTMLInputElement).valueAsNumber;
            const next=key?{[key]:value}:{strengthModel:value,strengthClip:value};
            s.changeGeneration({loras:g.loras.map(item=>item===row?{...row,...next}:item)});
          })}></label>`;
      return html`<div class="weight">
        ${details?.previewUrl?html`<img src=${details.previewUrl} alt="" width="40" height="40">`:nothing}
        <span title=${row.name}>${details?.displayName||row.name}</span>
        ${mixed?html`${weight('strengthModel')}${weight('strengthClip')}<small>${p.tr('loraMixedWeights')}</small>`:
          html`${weight()}<details><summary>${p.tr('loraAdvanced')}</summary>${weight('strengthModel')}${weight('strengthClip')}</details>`}
        <button aria-label=${p.tr('removeLora')} @click=${()=>s.run(()=>s.changeGeneration({loras:g.loras.filter((_,index)=>index!==i)}))}>×</button>
      </div>`
    }):st('noLora')}
  </fieldset>`
}
