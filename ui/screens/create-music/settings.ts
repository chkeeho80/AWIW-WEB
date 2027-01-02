import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {musicText as tr,musicClock,musicWritingBrief,generationStyleFor} from '../../../shared/music-authoring.js';
import {musicSoundChoices,musicMaterialChoices} from '../../../shared/music-writing-materials.js';
import {ACE_MUSIC,ACE_REPAINT,musicRecipeName} from '../../../shared/music-engine-drafts.js';
import {datedOutputFolder} from '../../../shared/generation-output-folders.js';
import {modelHubTarget} from '../../../shared/model-hub-address.js';
import {choiceOf} from '../../../shared/model-choice.js';
import {outputSubfolder} from '../../data/creation-context.ts';
import type {MusicSession} from '../../data/create-music.ts';
import {choices} from '../../parts/choices.ts';
import {slider} from '../../parts/create/slider.ts';
import type {ModelPicker} from '../../parts/create/model-picker.ts';
import {modelChip,stageText as st,type LineChip} from '../../parts/create/settings-deck.ts';
import {sungLines} from './plan.ts';

const input=(e:Event)=>e.currentTarget as HTMLInputElement;
const menu=(key:string,label:string,items:string[],current:string,set:(v:string)=>void,name:(v:string)=>string=v=>v)=>html`<label>${label}
  <select data-cm-field=${key} @change=${(e:Event)=>set(input(e).value)}>
    ${items.includes(current)?nothing:html`<option disabled selected value=${current}>${current||tr('chooseModel')}</option>`}
    ${items.map(id=>html`<option value=${id} ?selected=${id===current}>${name(id)}</option>`)}
  </select></label>`;
const toggle=(label:string,on:boolean,set:(v:boolean)=>void)=>html`<label class="switch soft"><input type="checkbox" role="switch" .checked=${live(on)} @change=${(e:Event)=>set(input(e).checked)}>${label}</label>`;

/** A song of this length, not one of at most this length: only YuE 2 ends a song where it likes. */
const fills=(s:MusicSession)=>s.draft.recipeId!=='yue2';
/** The quiet line under the composer. The wheel turns the seed where it stands. */
export function chips(s:MusicSession,toLyrics:()=>void):LineChip[]{
  const d=s.draft,w=s.work,time=musicClock(d.maxDuration),lines=sungLines(d.lyrics).length;
  return [
    {section:'model',body:modelChip(musicRecipeName(d.recipeId),s.asked?!!s.recipe?.ready:undefined,w.environmentId)},
    {section:'length',body:fills(s)?time:st('upTo',{time})},
    {section:'lyrics',body:lines?k(`가사 ${lines}줄`,lines===1?'1 line of lyrics':lines+' lines of lyrics'):s.recipe?.supportsInstrumental?k('가사 없이 연주만','Instrumental'):k('가사 없음','No lyrics'),press:toLyrics},
    {section:'length',body:w.random?st('randomSeed'):st('seed',{seed:d.seed}),wheel:()=>{if(!s.sending){w.random=!w.random;s.change()}}}
  ];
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
async function copyBrief(s:MusicSession,e:Event){
  const w=s.work,manual=(e.currentTarget as HTMLElement).closest('details')!.querySelector<HTMLTextAreaElement>('[data-cm-brief]')!;
  const brief=musicWritingBrief(w.materials,s.draft.style);
  manual.hidden=true;
  try{
    await navigator.clipboard.writeText(brief);
    if(manual.isConnected&&s.work===w)s.ctx.toast(tr('copied'));
  }catch{
    if(!manual.isConnected||s.work!==w)return;
    manual.value=brief;manual.hidden=false;manual.focus();manual.select();s.ctx.toast(tr('copyFailed'));
  }
}
/** ACE Music's maker asks for its name, linked, in plain sight where music is made. */
export const maker=(recipeId?:string)=>recipeId===ACE_MUSIC.id?html`<span class="maker">${k('모델 만든 곳','Model by')} <a href=${ACE_MUSIC.site} target="_blank" rel="noopener noreferrer">${ACE_MUSIC.name}</a></span>`:nothing;
/** How long the lyrics take to sing, and what follows from it. */
function guide(s:MusicSession){
  const e=s.estimate,d=s.draft;
  if(!e||s.editing)return nothing;
  const short=d.maxDuration<(fills(s)?e.minSeconds:e.maxSeconds);
  return html`<details data-timing><summary><small>${k('가사 길이','Sung length')}</small><span>${e.capped?tr('durationCapped',{limit:musicClock(e.recommendedSeconds)}):short?tr(fills(s)?'durationShortAce':'durationShort'):
      tr('durationRange',{from:musicClock(e.minSeconds),to:musicClock(e.maxSeconds)})}</span></summary>
    <p class="inset">${tr('durationRange',{from:musicClock(e.minSeconds),to:musicClock(e.maxSeconds)})} · ${tr(e.explicitTempo?'durationBasis':'durationBasisAssumed',{lines:e.lineCount,bpm:e.bpm})}</p>
    <p class="inset">${tr(fills(s)?'durationMethodAce':'durationMethod')}</p></details>`;
}
/** One stretch of a song that is there is made again, by ACE-Step 1.5 whatever made the song. */
function repaint(s:MusicSession,pick:()=>void){
  const d=s.draft,w=s.work,r=s.recipe;
  const task=(v:string)=>{
    s.switchEngine(v==='repaint'?ACE_REPAINT.id:w.songEngine);
    if(s.editing){w.durationAuto=false;s.change()}
  };
  const end=(key:'repaintingStart'|'repaintingEnd',label:string)=>slider({label,value:d[key],min:0,max:Math.max(1,d.maxDuration),step:'any',field:key,change:v=>{d[key]=Math.round(v*100)/100;s.change()}});
  return html`<details data-section="repaint" ?open=${s.editing}><summary><small>${k('노래 고치기','Repaint')}</small><span>${s.editing?s.source?.name||s.sourceError||tr('needsSource'):k('있는 노래의 한 구간만 다시 만들기','Make one stretch of a song again')}</span></summary>
    <div class="line inset">${choices({label:tr('musicTask'),value:s.editing?'repaint':'text2music',options:[{id:'text2music',label:k('새 노래','New song')},{id:'repaint',label:k('한 구간 고치기','Repaint a stretch')}],onPick:task})}
      ${s.editing?html`<button class="word" data-cm-action="pick-source" @click=${pick}>${tr('chooseSource')}</button>`:nothing}</div>
    ${s.editing?html`<div class="repaint inset">${s.source?.url?html`<audio data-source controls src=${s.source.url} preload="metadata"></audio>`:nothing}
      <div data-wave="source"></div>
      <div class="pair">${end('repaintingStart',tr('repaintStart'))}${end('repaintingEnd',tr('repaintEnd'))}</div>
      <p>${tr(r?.repaint?.extend?'repaintHelpExtend':'repaintHelp')}</p></div>`:nothing}</details>`;
}
export function musicSettings(s:MusicSession,pick:()=>void,models:ModelPicker){
  const d=s.draft,w=s.work,r=s.recipe,L=r?.limits,m=w.materials;
  const custom=w.sound.preset==='custom',raw=custom?w.sound.customStyle:d.style,generated=generationStyleFor(d);
  const none=k('맡기기','Leave open');
  const material=(key:'viewpoint'|'progression'|'repetition',label:string)=>menu(key,label,['',...musicMaterialChoices[key]],m[key],v=>s.pickMaterial(key,v),id=>id?tr(key+'_'+id):none);
  const sound=(key:'vocals'|'instruments'|'tempo',label:string)=>menu(key,label,musicSoundChoices[key],w.sound[key],v=>s.pickSound(key,v),id=>tr('sound_'+key+'_'+id));
  const told=(['viewpoint','progression','repetition'] as const).filter(key=>m[key]).map(key=>tr(key+'_'+m[key])).join(' · ');
  const steps=L?.steps,length=L?.maxDuration,bpm=L?.bpm,most=length?.max??600;
  return html`<fieldset class="settings" ?disabled=${s.sending||s.sourceLoading}>
    <section class="parameters" data-section="length">
      <div><small>${k('길이','Length')}</small>${s.editing?html`<strong>${musicClock(d.maxDuration)}</strong>`:toggle(k('가사에 맞춰','Fit the lyrics'),w.durationAuto,v=>{w.durationAuto=v;s.change()})}</div>
      <div class="pair">${slider({label:fills(s)?k('길이 (초)','Length (s)'):k('최대 길이 (초)','Longest (s)'),value:d.maxDuration,min:length?.min??1,max:most,to:Math.min(most,300),step:'any',field:'maxDuration',editing:'seconds',
          disabled:s.editing&&!r?.repaint?.extend,change:v=>s.setTiming('maxDuration',Math.round(v))})}
        ${slider({label:k('단계','Steps'),value:d.steps,min:steps?.min??1,max:steps?.max??10000,to:Math.min(60,steps?.max??60),step:1,field:'steps',change:v=>{d.steps=v;s.change()}})}
        ${s.editing?slider({label:'BPM',value:d.bpm,min:bpm?.min??10,max:bpm?.max??300,from:Math.max(40,bpm?.min??40),to:Math.min(200,bpm?.max??200),step:1,field:'bpm',editing:'bpm',change:v=>s.setTiming('bpm',v)}):nothing}</div>
      <div><small>${tr('seed')}</small>${toggle(k('매번 새로','Random'),w.random,v=>{w.random=v;s.change()})}${w.random?nothing:html`<input class="seed" type="number" required min=${L?.seed?.min??0} max=${L?.seed?.max??Number.MAX_SAFE_INTEGER} step="1" aria-label=${tr('seed')} data-cm-field="seed"
        .value=${live(String(d.seed))} @input=${(e:Event)=>{if(input(e).validity.valid){d.seed=input(e).valueAsNumber;s.change()}}}>`}</div>
    </section>
    ${guide(s)}
    <section class="models" data-section="model"><div class="line"><small>${k('모델','Model')}</small>
        ${s.editing?html`<span>${ACE_REPAINT.name}</span>`:models.view({kind:'music',environmentId:w.environmentId,signal:s.signal,fetcher:s.ctx.fetcher,title:k('새 노래','New song'),ratio:1,name:musicRecipeName(d.recipeId),values:{steps:d.steps},
          now:list=>choiceOf('music',{recipeId:d.recipeId,steps:d.steps},[...list.mine,...list.items]),
          use:({choice,values})=>{s.switchEngine(choice.recipe!);if(s.draft.recipeId===choice.recipe){s.draft.steps=values.steps??choice.steps??s.draft.steps;s.change()}}})}
        ${s.asked&&!r?.ready?html`<button class="word" @click=${()=>s.ctx.navigate?.('comfy',modelHubTarget({environmentId:w.environmentId,bundleId:d.recipeId,returnTo:'composer/music'}))}>${tr('engineUnavailable')}</button>`:nothing}</div>
      <details class="files"><summary><small>${k('파일','File')}</small><span>${d.checkpoint||'—'}</span></summary>
        <div class="pick">${menu('checkpoint',tr('engineCheckpoint',{engine:musicRecipeName(d.recipeId)}),r?.models||[],d.checkpoint,id=>{d.checkpoint=id;s.change()})}</div></details></section>
    <section data-section="style"><div class="line"><small>${k('소리','Sound')}</small>${custom?nothing:html`${sound('instruments',tr('sound_instruments'))}${sound('tempo',k('빠르기','Pace'))}`}${sound('vocals',tr('sound_vocals'))}</div>
      <details><summary><small>${k('소리 설명','In words')}</small><span>${raw||k('문장에서 느낌을 고르면 채워져요','Filled in when you choose a sound in the sentence')}</span></summary>
        <textarea data-work-writing data-cm-field="style" maxlength=${L?.styleMaxLength||10000} aria-label=${tr('style')} placeholder=${tr('stylePlaceholder')}
          .value=${live(raw)} @input=${(e:Event)=>{w.styleLocked=!!input(e).value.trim();s.setStyle(input(e).value)}}></textarea>
        ${generated!==raw?html`<p class="inset" data-cm-style-preview>${k('보내는 글','What is sent')} · ${generated}</p>`:nothing}
        ${custom?html`<p class="inset">${k('악기와 빠르기도 이 글에 적으면 돼요. 목록에서 고르려면 채팅창에서 장르를 고르세요.','Instruments and pace go in these words too. To choose them from a list, choose a genre in the composer.')}</p>`:nothing}</details></section>
    <section data-section="story"><div class="line"><small>${k('꼭 넣을 말','Key phrase')}</small><input class="folder" data-work-writing data-cm-material="keyphrase" maxlength="2000" aria-label=${tr('keyphrase')} placeholder=${tr('keyphrasePlaceholder')}
        .value=${live(m.keyphrase)} @input=${(e:Event)=>s.note('keyphrase',input(e).value)}></div>
      <details><summary><small>${k('이야기 방식','Telling')}</small><span>${told||k('AI에게 맡기기','Left to the AI')}</span></summary>
        <div class="line inset">${material('viewpoint',tr('viewpoint'))}${material('progression',tr('progression'))}${material('repetition',tr('repetition'))}
          <button class="word" @click=${(e:Event)=>copyBrief(s,e)}>${tr('copyBrief')}</button></div>
        <textarea data-cm-brief hidden readonly aria-label=${tr('copyBrief')}></textarea></details></section>
    <section data-section="writer"><div class="line"><small>${k('글 쓰는 AI','Writing AI')}</small>${choices({label:k('글 쓰는 AI','Writing AI'),value:s.writing.writer,
      options:[...s.writing.writers.map(x=>({id:x.id,label:x.name})),{id:'local',label:k('이 PC의 AI','Local AI')}],onPick:id=>s.writing.chooseWriter(id)})}<span class="hint">${k('이야기와 가사를 맡아요','For the stories and the lyrics')}</span></div></section>
    ${repaint(s,pick)}
    <details data-section="advanced"><summary><small>${k('세부','Details')}</small><span>${s.editing?[d.keyscale,d.timesignature,d.language].filter(Boolean).join(' · '):d.recipeId==='yue2'?st('planning',{value:tr('planning_'+d.planning)}):tr('releaseMemory')}</span></summary>
      <div class="line inset">${s.editing?html`${(['keyscale','timesignature','language'] as const).map(key=>menu(key,tr('ace_'+key),r?.choices?.[key]||[],d[key],v=>{d[key]=v;if(key==='language')w.aceLanguageAuto=false;s.change()}))}
        ${toggle(tr('aceTempoAuto'),w.aceTempoAuto,v=>{w.aceTempoAuto=v;s.change()})}
        ${toggle(tr('aceLanguageAuto'),w.aceLanguageAuto,v=>{w.aceLanguageAuto=v;s.change()})}`:
        d.recipeId==='yue2'?menu('planning',tr('planning'),['full','melody','off'],d.planning,v=>{d.planning=v;s.change()},v=>tr('planning_'+v)):nothing}
        <button class="word" ?disabled=${s.busy||!w.environmentId} @click=${()=>s.release().catch(s.fail)}>${tr('releaseMemory')}</button></div></details>
    <details data-section="output"><summary><small>${k('저장','Save')}</small><span>${d.format.toUpperCase()} · ${d.folder||k('자동 폴더','Automatic folder')}</span></summary>
      <div class="line"><small>${k('형식','Format')}</small>${choices({label:k('형식','Format'),value:d.format,options:s.formats.map(id=>({id,label:id.toUpperCase()})),onPick:v=>{d.format=v;s.change()}})}</div>
      <div class="line"><small>${tr('folder')}</small><input class="folder" data-cm-field="folder" aria-label=${tr('folder')} maxlength=${s.output?.maxSubfolderLength||180} placeholder=${k('비워 두면 모델과 날짜로 나눠요','Empty: sorted by model and date')}
          .value=${live(d.folder)} @input=${(e:Event)=>{d.folder=input(e).value;s.change()}}>
        ${s.output?.browseable&&s.ctx.chooseFolder?html`<button class="word" @click=${()=>folder(s).catch(s.fail)}>${k('폴더 고르기','Choose a folder')}</button>`:nothing}
        ${s.output?.root?html`<span data-ci-output-path>${s.output.root} / ${d.folder||datedOutputFolder('music',d.recipeId)}</span>`:nothing}</div></details>
  </fieldset>`;
}
