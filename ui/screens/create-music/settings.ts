import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {getLocale,koEn as k} from '../../../shared/i18n.js';
import {musicText as tr,musicClock,musicWritingBrief,generationStyleFor} from '../../../shared/music-authoring.js';
import {musicThemeIdeas,musicSoundChoices,musicMaterialChoices,musicStyles,musicStyleName,buildMusicStyle,randomMusicMaterials,randomMusicSound} from '../../../shared/music-writing-materials.js';
import {musicRecipeName} from '../../../shared/music-engine-drafts.js';
import {datedOutputFolder} from '../../../shared/generation-output-folders.js';
import {outputSubfolder} from '../../data/creation-context.ts';
import {modelHubTarget} from '../../../shared/model-hub-address.js';
import type {ModelPicker} from '../../parts/create/model-picker.ts';
import {choiceOf} from '../../../shared/model-choice.js';
import {modelChip,stageText as st} from '../../parts/create/settings-deck.ts';
import type {MusicSession} from '../../data/create-music.ts';

const input=(e:Event)=>e.currentTarget as HTMLInputElement;
const option=(value:string,current:string,label=value)=>html`<option value=${value} ?selected=${value===current}>${label}</option>`;
const select=(key:string,items:string[],current:string,set:(v:string)=>void,label:(v:string)=>string=v=>v)=>html`
  <select aria-label=${key} data-cm-field=${key} @change=${(e:Event)=>set(input(e).value)}>
    ${items.includes(current)?nothing:html`<option disabled selected value=${current}>${current||tr('chooseModel')}</option>`}
    ${items.map(id=>option(id,current,label(id)))}
  </select>`;
const tick=(text:string,on:boolean,set:(v:boolean)=>void)=>html`<label class="tick"><input type="checkbox" .checked=${on} @change=${(e:Event)=>set(input(e).checked)}>${text}</label>`;

export function chips(s:MusicSession){
  const d=s.draft,w=s.work,time=musicClock(d.maxDuration);
  return [
    {section:'model',body:modelChip(musicRecipeName(d.recipeId),s.asked?!!s.recipe?.ready:undefined,w.environmentId)},
    {section:'length',body:(s.ace?time:st('upTo',{time}))+(w.durationAuto?' · '+st('fromLyrics'):'')},
    {section:'language',body:st('lyricsLanguage',{language:tr('language_'+w.materials.language)})},
    {section:'advanced',body:s.ace?d.bpm+' BPM':st('planning',{value:tr('planning_'+d.planning)})},
    {section:'advanced',body:w.random?st('randomSeed'):st('seed',{seed:d.seed})},
    {section:'output',body:d.format.toUpperCase()}
  ];
}
function lock(s:MusicSession,key:string,kind:'materials'|'sound'|'style'='materials'){
  const w=s.work,fixed=kind==='style'?w.styleLocked:w[kind].locks[key];
  return html`<button type="button" class="pin" aria-label=${tr('keep')} aria-pressed=${!!fixed}
    @click=${()=>{if(kind==='style')w.styleLocked=!fixed;else w[kind].locks[key]=!fixed;s.change()}}>
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m13 3 8 8-3 1-4 4-1 4-9-9 4-1 4-4zM9 15l-6 6"/></svg></button>`;
}
export function note(s:MusicSession,key:'theme'|'keyphrase'){
  const m=s.work.materials;
  return html`<div class="idea-field"><input data-work-writing data-cm-material=${key} maxlength="2000" aria-label=${tr(key)} placeholder=${tr(key+'Placeholder')}
    .value=${live(m[key])} @input=${(e:Event)=>{m[key]=input(e).value;m.themeIdea='';m.locks[key]=!!m[key].trim();s.change()}}>
    ${lock(s,key)}</div>`;
}
function material(s:MusicSession,key:keyof typeof musicMaterialChoices){
  const m=s.work.materials;
  return html`<div class="pick"><span>${tr(key)}</span>
    ${select(key,['',...musicMaterialChoices[key]],m[key],value=>{
      m[key]=value;m.locks[key]=!!value;s.change();
    },id=>id?tr(key+'_'+id):tr('choose'))}${lock(s,key)}</div>`;
}
function sound(s:MusicSession,key:keyof typeof musicSoundChoices){
  const w=s.work,v=w.sound;
  return html`<div class="pick"><span>${tr('sound_'+key)}</span>
    ${select(key,musicSoundChoices[key],v[key],value=>{
      v[key]=value;v.locks[key]=value!=='preset';s.draft.style=buildMusicStyle(v);s.change();
    },id=>tr('sound_'+key+'_'+id))}${lock(s,key,'sound')}</div>`;
}
export function shuffle(s:MusicSession,part:'both'|'sound'|'materials'){
  const w=s.work;
  if(part!=='sound')Object.assign(w.materials,randomMusicMaterials(w.materials));
  if(part!=='materials'&&!w.styleLocked){
    w.sound=randomMusicSound(w.sound);w.draft.style=buildMusicStyle(w.sound);
  }
  s.change();
}
async function folder(s:MusicSession){
  const root=s.output?.root,w=s.work,env=w.environmentId;
  if(!root||!s.ctx.chooseFolder)return;
  const chosen=await s.ctx.chooseFolder(root);
  if(s.signal.aborted||!chosen||w!==s.work||env!==w.environmentId||s.output?.root!==root)return;
  const relative=outputSubfolder('music',root,chosen);
  if(relative===null)throw Error(tr('invalidFolder'));
  s.draft.folder=relative;s.change();
}
export function musicSettings(s:MusicSession,pick:()=>void,models:ModelPicker){
  const d=s.draft,w=s.work,r=s.recipe,estimate=s.estimate;
  const raw=w.sound.preset==='custom'?w.sound.customStyle:d.style,generated=generationStyleFor(d);
  const number=(key:'seed'|'steps'|'maxDuration'|'bpm'|'repaintingStart'|'repaintingEnd',min=0,max=Number.MAX_SAFE_INTEGER)=>{
    const limits=key==='repaintingStart'||key==='repaintingEnd'?undefined:r?.limits?.[key];
    return html`<input aria-label=${tr(key)} data-cm-field=${key} data-work-editing=${key==='bpm'?'bpm':key==='maxDuration'?'seconds':nothing} type="number" required min=${limits?.min??min} max=${limits?.max??max}
      ?disabled=${key==='seed'&&w.random||key==='maxDuration'&&s.editing&&!r?.repaint?.extend}
      step=${key==='maxDuration'||key.startsWith('repainting')?'any':'1'} .value=${Number.isFinite(d[key])?String(d[key]):''}
      @change=${(e:Event)=>{
        const n=input(e).valueAsNumber;
        if(key==='bpm'||key==='maxDuration')s.setTiming(key,n,e);
        else{d[key]=n;s.change()}
      }}>`;
  };
  const reset=()=>{d.folder='';s.change()};
  return html`<fieldset class="settings" ?disabled=${s.sending||s.sourceLoading}>
    <div class="primary-choices">
      <div data-section="model"><small>${tr('musicEngine')}</small>
        ${models.view({kind:'music',environmentId:w.environmentId,signal:s.signal,fetcher:s.ctx.fetcher,title:k('새 노래','New song'),ratio:1,name:musicRecipeName(d.recipeId),values:{steps:d.steps},
          now:list=>choiceOf('music',{recipeId:d.recipeId,steps:d.steps},[...list.mine,...list.items]),
          use:({choice,values})=>{s.switchEngine(choice.recipe!);if(s.draft.recipeId===choice.recipe){s.draft.steps=values.steps??choice.steps??s.draft.steps;s.change()}}})}
        ${s.asked&&!r?.ready?html`<button class="missing" @click=${()=>s.ctx.navigate?.('comfy',modelHubTarget({environmentId:w.environmentId,bundleId:d.recipeId,returnTo:'composer/music'}))}>${tr('engineUnavailable')}</button>`:nothing}
      </div>
      <div data-section="length"><small>${s.ace?tr('durationAce'):k('최대 길이','Maximum length')}</small>
        <button @click=${(e:Event)=>{const el=(e.currentTarget as HTMLElement).closest('fieldset')!.querySelector<HTMLDetailsElement>('[data-timing]')!;el.open=true;el.querySelector('input')?.focus()}}>${musicClock(d.maxDuration)}</button></div>
      <div><small>${k('길이','Length')}</small>${s.editing?tr('taskRepaint'):tick(k('가사에 맞춰','Fit lyrics'),w.durationAuto,v=>{s.ctx.workControls.invalidate();w.durationAuto=v;s.change()})}</div>
      <div><small>${k('스텝','Steps')}</small>${number('steps',1,10000)}</div>
      <div><small>${tr('seed')}</small>${tick(k('매번 새로','Random'),w.random,v=>{w.random=v;s.change()})}${!w.random?number('seed'):nothing}</div>
    </div>
    <div class="row" data-section="language">${material(s,'language')}${material(s,'mood')}${sound(s,'vocalist')}${sound(s,'vocals')}</div>
    <div class="columns">
      <div>
        <header>${tr('songIdea')}<button title=${tr('randomMaterials')} @click=${()=>shuffle(s,'materials')}>⤨</button></header>
        ${note(s,'keyphrase')}
        <details><summary>${k('이야기·구성','Story & structure')}</summary>
          <label>${tr('themeExamples')}<select data-cm-theme-idea @change=${(e:Event)=>{if(!s.idea(input(e).value))input(e).value=w.materials.themeIdea}}>
            ${option('',w.materials.themeIdea,tr('chooseThemeExample'))}
            ${musicThemeIdeas.map(item=>option(item.id,w.materials.themeIdea,getLocale()==='ko'?item.ko:item.en))}
          </select></label>
          ${material(s,'viewpoint')}${material(s,'progression')}${material(s,'repetition')}
          <button @click=${async(e:Event)=>{
            const manual=(e.currentTarget as HTMLElement).nextElementSibling as HTMLTextAreaElement;
            const brief=musicWritingBrief(w.materials,d.style);
            manual.hidden=true;
            try{
              await navigator.clipboard.writeText(brief);
              if(manual.isConnected&&s.work===w)s.ctx.toast(tr('copied'));
            }catch{
              if(!manual.isConnected||s.work!==w)return;
              manual.value=brief;manual.hidden=false;manual.focus();manual.select();s.ctx.toast(tr('copyFailed'));
            }
          }}>${tr('copyBrief')}</button>
          <textarea data-cm-brief hidden readonly aria-label=${tr('copyBrief')}></textarea>
        </details>
      </div>
      <div data-section="style">
        <header>${tr('style')}<button title=${tr('randomStyle')} ?disabled=${w.styleLocked} @click=${()=>shuffle(s,'sound')}>⤨</button></header>
        ${select('preset',['custom',...musicStyles.map(x=>x.id)],w.sound.preset,id=>s.preset(id),
          id=>id==='custom'?tr('customStyle'):musicStyleName(musicStyles.find(x=>x.id===id)))}${lock(s,'preset','style')}
        <textarea data-work-writing data-cm-field="style" rows="3" maxlength=${r?.limits?.styleMaxLength||10000} aria-label=${tr('style')}
          placeholder=${tr('stylePlaceholder')} .value=${live(raw)} @input=${(e:Event)=>s.setStyle(input(e).value)}></textarea>
        ${generated!==raw?html`<p data-cm-style-preview>${k('생성 스타일','Generation style')} · ${generated}</p>`:nothing}
        ${w.sound.preset==='custom'?html`<p>${tr('customSoundHelp')}</p>`:html`<details><summary>${k('악기·템포','Instruments & tempo')}</summary>${sound(s,'instruments')}${sound(s,'tempo')}</details>`}
      </div>
    </div>
    <details data-section="advanced" ?open=${s.editing}><summary>${tr('advanced')}</summary>
      <label>${tr('engineCheckpoint',{engine:musicRecipeName(d.recipeId)})}${select('checkpoint',r?.models||[],d.checkpoint,id=>{s.ctx.workControls.invalidate();d.checkpoint=id;s.change()})}</label>
      ${s.ace?html`
        <label>${tr('musicTask')}${select('taskType',['text2music','repaint'],d.taskType,v=>{
          s.ctx.workControls.invalidate();d.taskType=v;if(s.editing)w.durationAuto=false;s.change();
          if(s.editing&&d.sourceAssetId)void s.resolve(d.sourceAssetId);
        },v=>tr(v==='repaint'?'taskRepaint':'taskNew'))}</label>
        <label>BPM ${number('bpm',10,300)}</label>
        ${(['keyscale','timesignature','language'] as const).map(key=>html`<label>${tr('ace_'+key)}
          ${select(key,r?.choices?.[key]||[],d[key],v=>{d[key]=v;if(key==='language')w.aceLanguageAuto=false;s.change()})}</label>`)}
        ${tick(tr('aceTempoAuto'),w.aceTempoAuto,v=>{s.ctx.workControls.invalidate();w.aceTempoAuto=v;s.change()})}
        ${tick(tr('aceLanguageAuto'),w.aceLanguageAuto,v=>{w.aceLanguageAuto=v;s.change()})}
        ${s.editing?html`<section class="repaint">
          <button data-cm-action="pick-source" @click=${pick}>${tr('chooseSource')}</button>
          ${s.source?.name||s.sourceError||tr('needsSource')}
          ${s.source?.url?html`<audio data-source controls src=${s.source.url} preload="metadata"></audio>`:nothing}
          <div data-wave="source"></div>
          <label>${tr('repaintStart') }${number('repaintingStart')}</label>
          <label>${tr('repaintEnd') }${number('repaintingEnd')}</label>
          <p>${tr(r?.repaint?.extend?'repaintHelpExtend':'repaintHelp')}</p>
        </section>`:nothing}`:html`<label>${tr('planning')}${select('planning',['full','melody','off'],d.planning,v=>{d.planning=v;s.change()},v=>tr('planning_'+v))}</label>`}
      <button ?disabled=${s.busy||!w.environmentId} @click=${()=>s.release().catch(s.fail)}>${tr('releaseMemory')}</button>
    </details>
    <details data-timing><summary>${tr('durationGuide')}</summary><label>${tr('lengthSeconds')}${number('maxDuration',1)}</label>
      ${estimate&&!s.editing?html`<button @click=${()=>{w.durationAuto=true;s.change()}}>${tr('durationUse')} · ${musicClock(estimate.recommendedSeconds)}</button>
        <p>${tr('durationRange',{from:musicClock(estimate.minSeconds),to:musicClock(estimate.maxSeconds)})} ·
          ${tr(s.ace?'durationBasisAce':estimate.explicitTempo?'durationBasis':'durationBasisAssumed',{lines:estimate.lineCount,bpm:estimate.bpm})}</p>
        ${estimate.capped?html`<p role="status">${tr('durationCapped',{limit:musicClock(estimate.recommendedSeconds)})}</p>`:
          d.maxDuration<(s.ace?estimate.minSeconds:estimate.maxSeconds)?html`<p role="status">${tr(s.ace?'durationShortAce':'durationShort')}</p>`:nothing}
        <details><summary>${tr('durationHow')}</summary>${tr(s.ace?'durationMethodAce':'durationMethod')}</details>`:nothing}
    </details>
    <details data-section="output"><summary>${tr('folder')} · ${d.format.toUpperCase()} · ${d.folder||k('자동 폴더','Automatic')}</summary>
      ${select('format',s.formats,d.format,v=>{d.format=v;s.change()})}
      <input data-cm-field="folder" maxlength=${s.output?.maxSubfolderLength||180} placeholder=${tr('folderPlaceholder')}
        .value=${live(d.folder)} @input=${(e:Event)=>{d.folder=input(e).value;s.change()}}>
      ${s.output?.browseable&&s.ctx.chooseFolder?html`<button @click=${()=>folder(s).catch(s.fail)}>${k('폴더 선택','Choose folder')}</button>`:nothing}
      <button @click=${reset}>${k('자동 폴더','Automatic')}</button><p>${s.output?.root} / ${d.folder||datedOutputFolder('music',d.recipeId)}</p>
    </details>
  </fieldset>`;
}
