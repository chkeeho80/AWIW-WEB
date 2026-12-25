import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as k} from '../../../shared/i18n.js';
import {ASR_MODEL,WHISPER_MODEL,TTS_MODEL,asrName,canPrepareRuntime,preparationReason,runtimePrerequisite,
  speechName,tr,voiceDirection,voiceRuntime,voiceTakes} from '../../../shared/voice-authoring.js';
import {outputSubfolder} from '../../data/creation-context.ts';
import type {VoiceSession,Purpose} from '../../data/create-voice.ts';
import {choices} from '../../parts/choices.ts';
import {slider} from '../../parts/create/slider.ts';
import {modelChip,stageText,type LineChip} from '../../parts/create/settings-deck.ts';
import type {MenuOption} from '../../parts/word-menu/word-menu.ts';

const input=(e:Event)=>e.currentTarget as HTMLInputElement;
const listener=(id:string)=>id===WHISPER_MODEL?'Whisper large-v3-turbo':'Qwen3-ASR 0.6B';

function setup(s:VoiceSession,reference=false){
  const id=reference?s.work.referenceAsr?.modelId||s.draft.sttModel:s.modelId;
  const model=voiceRuntime(s.catalog,id),required=runtimePrerequisite(model);
  if(s.loading||model?.ready)return nothing;
  return html`<div class="line inset" data-voice-setup><span class="warn">${preparationReason(model)}${model?.runtimeReady===false&&model.modelReady===false&&!required?' '+tr('modelFilesMissing'):''}</span>
    ${required?html`<button type="button" class="word" @click=${()=>s.ctx.navigate?.('comfy','launcher?returnTo=composer%2Fvoice')}>${tr('openLauncher')}</button>`:html`
      ${canPrepareRuntime(model)?html`<button type="button" class="word" data-voice-action="setup" ?disabled=${s.busy} @click=${()=>s.setup(reference)}>${tr('prepareRuntime')}</button>`:nothing}
      <button type="button" class="word" data-voice-action="hub" ?disabled=${s.installing} @click=${()=>s.hub(id)}>${tr('modelHub')}</button>`}
    ${s.installing&&typeof s.setupState?.progress==='number'?html`<progress max="1" value=${s.setupState.progress} aria-label=${tr('installing')}></progress>`:nothing}</div>`;
}

// The voice everything is said with: what it is called, the words in its recording, and whether it stays in the list.
function reference(s:VoiceSession){
  const w=s.work,r=w.reference,t=w.referenceAsr,refs=s.refs;
  if(!r)return nothing;
  const busy=refs.referenceActive(t),kept=s.voices.find(voice=>voice.id===r.id);
  return html`<section data-section="speaker">
    <div class="line"><small>${k('목소리','Voice')}</small><input class="text" data-voice-field="voiceName" maxlength="80" aria-label=${k('목소리 이름','Voice name')} .value=${live(r.name)} ?disabled=${s.busy}
        @change=${(e:Event)=>{const name=input(e).value.trim();if(!name)return s.paint();
          if(kept)void s.keep({sourceId:r.id,name,referenceText:s.draft.referenceText});else{r.name=name;s.change()}}}>
      ${kept?html`<button type="button" class="word" data-voice-action="let-go" ?disabled=${s.busy} @click=${()=>s.letGo(r.id)}>${k('목록에서 빼기','Take off the list')}</button>`:
        html`<button type="button" class="word" data-voice-action="keep" ?disabled=${s.busy} title=${k('다음 작업에서도 고를 수 있어요.','It can be chosen in other works too.')}
          @click=${()=>s.keep({sourceId:r.id,name:r.name,referenceText:s.draft.referenceText})}>${k('목소리 목록에 남기기','Keep in the voice list')}</button>`}</div>
    <div class="line heard"><small>${tr('referenceText')}</small>
      <textarea data-voice-field="referenceText" rows="2" maxlength="3000" aria-label=${tr('referenceText')} placeholder=${tr('referenceTextPlaceholder')}
        .value=${live(s.draft.referenceText)} @input=${(e:Event)=>{s.draft.referenceText=input(e).value;w.referenceTextVersion++;s.change()}}></textarea></div>
    <div class="line inset"><button type="button" class="word" data-voice-action="reference-asr" ?disabled=${s.busy}
        @click=${()=>busy?refs.cancel():refs.startReferenceAsr()}>${tr(busy?'cancel':'referenceAsrRetry')}</button>
      <span>${t?.fallback?tr('referenceAsrFallback',{model:asrName(t.modelId)})+' ':''}${busy?tr('referenceAsrRunning'):t?.error||tr(t?.applied?'referenceAsrApplied':t?.status==='cancelled'?'referenceAsrCancelled':'referenceAsrHelp')}</span></div>
    ${t?.status==='unavailable'?setup(s,true):nothing}
    ${t?.recognizedText&&!t.applied&&refs.referenceMatches(t)?html`<div class="line inset"><span>${t.recognizedText}</span>
      <button type="button" class="word" data-voice-action="reference-asr-apply" ?disabled=${t.recognizedText.length>3000} @click=${refs.applyReferenceText}>${tr('referenceAsrApply')}</button></div>`:nothing}
  </section>`;
}
export function chooseAudio(s:VoiceSession,e:Event,purpose:Purpose){
  const field=input(e),file=field.files?.[0];field.value='';
  if(file)void s.upload(file,purpose);
}
async function chooseFolder(s:VoiceSession){
  const root=s.root;if(!root||!s.ctx.chooseFolder)return;
  const chosen=await s.ctx.chooseFolder(root);
  if(!chosen||s.signal.aborted||!s.tts||root!==s.root)return;
  const relative=outputSubfolder('voice',root,chosen);
  if(relative===null)throw Error(tr('saveFolderHelp'));
  s.draft.folder=relative;s.change();
}
/** What goes to the model besides the line, word for word. */
function sent(s:VoiceSession){
  const {english}=voiceDirection(s.work);
  if(english===null)return s.asking?k('영어로 바꾸는 중','Putting it into English'):k('직접 적은 말을 영어로 바꿔서 보내요','Your words are put into English first');
  return english||k('없음. 고른 목소리의 녹음을 그대로 따라 해요','None. The recording is followed just as it is');
}
function speaking(s:VoiceSession,examples:'ko'|'en',teach:(language:'ko'|'en')=>void){
  const d=s.draft;
  return html`<section class="parameters" data-section="output">
      ${slider({label:k('한 번에 만드는 수','Voices at a time'),value:voiceTakes(s.work),min:1,max:4,step:1,field:'takes',change:n=>{d.takes=n;s.change()},
        note:d.takes?undefined:k('자동','Automatic')})}
      ${d.takes?html`<button type="button" class="word" data-takes-auto title=${k('새 목소리 4, 고른 목소리 2','4 new voices, 2 of a chosen one')} @click=${()=>{d.takes=0;s.change()}}>${k('자동으로','Automatic')}</button>`:nothing}
      <div><small>${tr('seed')}</small><input class="seed" data-voice-field="seed" type="number" min="0" max="2147483647" step="1" aria-label=${tr('seed')}
        .value=${live(String(d.seed))} @input=${(e:Event)=>{d.seed=input(e).valueAsNumber;s.change()}}></div>
      ${s.work.reference?nothing:html`<div><small>${k('예시 대사','Example lines')}</small>${choices({label:k('예시 대사','Example lines'),value:examples,disabled:s.submitting,
        options:[{id:'ko',label:'한국어'},{id:'en',label:'English'}],onPick:id=>teach(id as 'ko'|'en')})}</div>`}</section>
    <section><div class="line"><small>${k('보내는 디렉션','Direction sent')}</small><span class="sent">${sent(s)}</span></div></section>
    ${reference(s)}`;
}
function storing(s:VoiceSession){
  const d=s.draft;
  return html`<section data-section="save"><div class="line"><small>${k('저장','Saving')}</small>
      <input class="text" data-voice-field="resultName" maxlength="160" aria-label=${tr('resultName')} placeholder=${tr('resultNamePlaceholder')}
        .value=${live(s.work.resultName)} @input=${(e:Event)=>{s.work.resultName=input(e).value;s.change()}}>
      ${s.tts?html`<input class="folder" data-voice-field="folder" maxlength="180" aria-label=${tr('saveOptions')} placeholder=${k('기본 폴더','Default folder')} .value=${live(d.folder||'')}
          @input=${(e:Event)=>{d.folder=input(e).value;s.change()}}>
        <button type="button" class="word" @click=${()=>chooseFolder(s).catch(s.fail)} ?disabled=${!s.root||!s.ctx.chooseFolder}>${k('폴더 선택','Choose folder')}</button>
        ${d.folder?html`<button type="button" class="word" @click=${()=>{d.folder='';s.change()}}>${k('기본 폴더','Default folder')}</button>`:nothing}
        <p data-ci-output-path title=${tr('saveFolderHelp')}>WAV · ${s.root}</p>`:nothing}</div></section>`;
}
/** The app's own speech model, and whatever the person has put beside it: models made from it, and LoRAs. */
function speechModel(s:VoiceSession){
  const d=s.draft,own=s.speeches,missing=!own.some(one=>one.modelId===d.model);
  const options:MenuOption[]=own.flatMap(one=>[{id:one.modelId+'|',label:speechName(one.modelId),disabled:!one.ready&&one.modelId!==TTS_MODEL,
      detail:one.modelId===TTS_MODEL?k('기본 · 한국어, 영어 등 30개 언어','The default · 30 languages'):k('받아 둔 모델','Your own model'),note:one.ready?'':tr('setup')},
    ...(one.loras||[]).map(lora=>({id:one.modelId+'|'+lora.id,label:speechName(one.modelId)+' + '+lora.label,detail:'LoRA',disabled:!one.ready}))]);
  if(missing)options.unshift({id:d.model+'|'+d.lora,label:speechName(d.model),detail:tr(s.asked?'modelGone':'refreshing'),disabled:true,note:''});
  return html`<awiw-word-menu data-model-menu value=${d.model+'|'+d.lora} label=${spoken(s)} .options=${options} ?disabled=${s.busy}
    @awiw-pick=${(e:CustomEvent<{value:string}>)=>{const at=e.detail.value.indexOf('|');s.ctx.workControls.invalidate();
      d.model=e.detail.value.slice(0,at);d.lora=e.detail.value.slice(at+1);s.change()}}>
    <p slot="help">${k('VoxCPM2로 만든 다른 모델이나 LoRA는 ComfyUI의 models/tts 폴더에 폴더째 넣으면 여기에 떠요.','Put another model or LoRA made for VoxCPM2 in ComfyUI\'s models/tts, as its own folder, and it appears here.')}</p>
    </awiw-word-menu>`;
}
const spoken=(s:VoiceSession)=>speechName(s.draft.model)+(s.draft.lora?' + '+s.draft.lora:'');
function model(s:VoiceSession){
  const d=s.draft,m=s.model as Record<string,string|boolean>|undefined;
  return html`<section class="models" data-section="model"><div class="line"><small>${k('모델','Model')}</small>
      ${s.tts?speechModel(s):choices({label:tr('transcriptionModel'),value:d.sttModel,disabled:s.busy,options:[ASR_MODEL,WHISPER_MODEL].map(id=>({id,label:listener(id)})),
        onPick:id=>{s.ctx.workControls.invalidate();d.sttModel=id;s.change()}})}</div>
      ${s.asked?setup(s):nothing}</section>
    <details class="files" data-model-status><summary><small>${k('모델 상태','Model status')}</small><span>${s.asked?tr(m?.ready?'ready':'preparationNeeded'):tr('refreshing')}</span></summary>
      <p class="inset">${tr('executionEnvironment')} · ${m?.environmentName}</p>
      <p class="inset">${tr('modelLocation')} · ${m?.modelPath||m?.modelRoot}</p><p class="inset">${tr('runtimeLocation')} · ${m?.pythonPath}</p>
      <p class="inset">${tr('runtimeReadiness')} · ${tr(m?.runtimeReady||m?.ready?'ready':'preparationNeeded')}</p>
      <p class="inset">${tr('modelFilesReadiness')} · ${tr(m?.modelReady||m?.ready?'ready':'modelFilesNeeded')}</p>
      <div class="line inset"><button type="button" class="word" data-refresh @click=${()=>Promise.all([s.refresh(),s.poll()])} ?disabled=${s.loading}>${tr('refresh')}</button>
      ${m?.ready?html`<button type="button" class="word" ?disabled=${s.installing||s.loading} @click=${()=>s.hub()}>${tr('modelHub')}</button>`:nothing}</div></details>`;
}
/** The quiet line under the composer. The wheel turns how many voices are made. */
export function chips(s:VoiceSession):LineChip[]{
  const n=voiceTakes(s.work);
  return [{section:'model',body:modelChip(s.tts?spoken(s):listener(s.draft.sttModel),s.asked?!!s.model?.ready:undefined)},
    ...s.tts?[{section:'output',body:k(`한 번에 ${n}개`,n+' at a time'),wheel:(step:number)=>{if(s.submitting)return;s.draft.takes=Math.min(4,Math.max(1,n-step));s.change()}}]:[]];
}
export const voiceSettings=(s:VoiceSession,examples:'ko'|'en',teach:(language:'ko'|'en')=>void)=>keyed(s,html`<fieldset aria-label=${stageText('settings')}>
  ${s.tts?speaking(s,examples,teach):nothing}${model(s)}${storing(s)}</fieldset>`);
