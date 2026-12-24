import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as k} from '../../../shared/i18n.js';
import {ASR_MODEL,WHISPER_MODEL,TTS_MODEL,LANGUAGES,asrName,canPrepareRuntime,preparationReason,runtimePrerequisite,
  speechName,tr,vs,voiceRuntime} from '../../../shared/voice-authoring.js';
import {outputSubfolder} from '../../data/creation-context.ts';
import type {VoiceSession,Purpose} from '../../data/create-voice.ts';
import {modelChip,type SettingsDeck} from '../../parts/create/settings-deck.ts';

const input=(e:Event)=>e.currentTarget as HTMLInputElement;
const label=(id:string)=>tr(id).startsWith('composerVoice.')?id:tr(id);
const opt=(value:string,text:string,selected:string,disabled=false)=>html`<option value=${value} ?selected=${selected===value} ?disabled=${disabled}>${text}</option>`;
const listener=(id:string)=>id===WHISPER_MODEL?'Whisper · large-v3-turbo':'Qwen3-ASR · 0.6B';

function setup(s:VoiceSession,reference=false){
  const id=reference?s.work.referenceAsr?.modelId||s.draft.sttModel:s.modelId;
  const model=voiceRuntime(s.catalog,id),required=runtimePrerequisite(model);
  if(s.loading||model?.ready)return nothing;
  return html`<div class="notice">
    <p>${preparationReason(model)}</p>
    ${model?.runtimeReady===false&&model.modelReady===false&&!required?html`<p>${tr('modelFilesMissing')}</p>`:nothing}
    ${required?html`<button @click=${()=>s.ctx.navigate?.('comfy','launcher?returnTo=composer%2Fvoice')}>${tr('openLauncher')}</button>`:html`
      ${canPrepareRuntime(model)?html`<button data-voice-action="setup" ?disabled=${s.busy} @click=${()=>s.setup(reference)}>${tr('prepareRuntime')}</button>`:nothing}
      <button data-voice-action="hub" ?disabled=${s.installing} @click=${()=>s.hub(id)}>${tr('modelHub')}</button>`}
  </div>`;
}

function listening(s:VoiceSession){
  const d=s.draft,languages:string[]=((s.model as {languages?:(string|{id:string})[]})?.languages||LANGUAGES).map(v=>typeof v==='string'?v:v.id).filter(Boolean);
  if(!languages.includes('Auto'))languages.unshift('Auto');
  return html`<div data-section="model" class="center">
    <label>${tr('transcriptionModel')}
      <select data-voice-field="sttModel" ?disabled=${s.busy} @change=${(e:Event)=>{s.ctx.workControls.invalidate();d.sttModel=input(e).value;s.change()}}>
        ${[ASR_MODEL,WHISPER_MODEL].map(id=>opt(id,listener(id),d.sttModel))}
      </select></label>
    ${s.asked&&!s.model?.ready?html`<span class="warn">${tr(s.installing?'installing':'setup')}</span>`:nothing}
    <label>${tr('language')}
      <select data-voice-field="sttLanguage" ?disabled=${s.busy} @change=${(e:Event)=>{d.sttLanguage=input(e).value;s.change()}}>
        ${languages.map(id=>opt(id,label(id),d.sttLanguage))}
        ${languages.includes(d.sttLanguage)?nothing:opt(d.sttLanguage,d.sttLanguage+' · '+tr('unsupportedLanguage'),d.sttLanguage,true)}
      </select></label>
  </div>`;
}

// The voice everything is said with: what it is called, the words in its recording, and whether it stays in the list.
function reference(s:VoiceSession){
  const w=s.work,r=w.reference,t=w.referenceAsr,refs=s.refs;
  if(!r)return nothing;
  const busy=refs.referenceActive(t),kept=s.voices.find(voice=>voice.id===r.id);
  return html`<section data-section="speaker" class="reference">
    <h3>${k('목소리','Voice')}</h3>
    <div class="row"><input data-voice-field="voiceName" maxlength="80" aria-label=${k('목소리 이름','Voice name')} .value=${live(r.name)} ?disabled=${s.busy}
        @change=${(e:Event)=>{const name=input(e).value.trim();if(!name)return s.paint();
          if(kept)void s.keep({sourceId:r.id,name,referenceText:s.draft.referenceText});else{r.name=name;s.change()}}}>
      ${kept?html`<button data-voice-action="let-go" ?disabled=${s.busy} @click=${()=>s.letGo(r.id)}>${k('목록에서 빼기','Take off the list')}</button>`:
        html`<button data-voice-action="keep" ?disabled=${s.busy} title=${k('다음 작업에서도 고를 수 있어요.','It can be chosen in other works too.')}
          @click=${()=>s.keep({sourceId:r.id,name:r.name,referenceText:s.draft.referenceText})}>${k('목소리 목록에 남기기','Keep in the voice list')}</button>`}</div>
    <label>${tr('referenceText')}
      <textarea data-voice-field="referenceText" rows="3" maxlength="3000" placeholder=${tr('referenceTextPlaceholder')}
        .value=${live(s.draft.referenceText)} @input=${(e:Event)=>{s.draft.referenceText=input(e).value;w.referenceTextVersion++;s.change()}}></textarea>
    </label>
    <div class="row">
      <button data-voice-action="reference-asr" ?disabled=${s.busy}
        @click=${()=>busy?refs.cancel():refs.startReferenceAsr()}>${tr(busy?'cancel':'referenceAsrRetry')}</button>
      ${t?.fallback?tr('referenceAsrFallback',{model:asrName(t.modelId)}):nothing}
      ${t?.status==='unavailable'?setup(s,true):nothing}
      ${busy?tr('referenceAsrRunning'):t?.error||tr(t?.applied?'referenceAsrApplied':t?.status==='cancelled'?'referenceAsrCancelled':'referenceAsrHelp')}
    </div>
    ${t?.recognizedText&&!t.applied&&refs.referenceMatches(t)?html`<p>${t.recognizedText}</p>
      <button data-voice-action="reference-asr-apply" ?disabled=${t.recognizedText.length>3000} @click=${refs.applyReferenceText}>${tr('referenceAsrApply')}</button>`:nothing}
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
function output(s:VoiceSession){
  const d=s.draft;
  return html`<section data-section="output" class="output">
    <h3>${k('만들기와 저장','Making and saving')}</h3>
    <label>${k('한 번에 만드는 수','Voices at a time')} <select data-voice-field="takes" @change=${(e:Event)=>{d.takes=Number(input(e).value);s.change()}}>
      ${[0,1,2,3,4].map(n=>opt(String(n),n?String(n):k('자동 (새 목소리 4, 고른 목소리 2)','Automatic (4 new voices, 2 of a chosen one)'),String(d.takes)))}</select></label>
    <label>${tr('resultName')} <input data-voice-field="resultName" maxlength="160" placeholder=${tr('resultNamePlaceholder')}
      .value=${live(s.work.resultName)} @input=${(e:Event)=>{s.work.resultName=input(e).value;s.change()}}></label>
    <label>${tr('seed')} <input data-voice-field="seed" type="number" min="0" max="2147483647" step="1"
      .value=${String(d.seed)} @input=${(e:Event)=>{d.seed=input(e).valueAsNumber;s.change()}}></label>
    <label>${tr('saveOptions')} · WAV
      <input data-voice-field="folder" maxlength="180" .value=${live(d.folder||'')}
       @input=${(e:Event)=>{d.folder=input(e).value;s.change()}}></label>
    <div class="row"><button @click=${()=>chooseFolder(s).catch(s.fail)} ?disabled=${!s.root||!s.ctx.chooseFolder}>${k('폴더 선택','Choose folder')}</button>
      <button @click=${()=>{d.folder='';s.change()}}>${k('기본 폴더','Default folder')}</button></div>
    <p>${s.root}</p><p>${tr('saveFolderHelp')}</p>
  </section>`;
}

const said=(words='')=>words&&`“${words.length>26?words.slice(0,26).trim()+'…':words}”`;
// Who speaks: new voices, one that was kept, a character's own, or the voice of a recording.
function voiceMenu(s:VoiceSession,files:(purpose:Purpose)=>void,assets:(purpose:Purpose)=>void){
  const r=s.work.reference,kept=s.voices.find(voice=>voice.id===r?.id),person=s.character?s.cast.who():undefined;
  const options=[
    {id:'new',label:k('새 목소리','New voices'),detail:k('디렉션으로 네 사람을 만들어 골라요','Four people are made from the direction, and you choose')},
    ...r&&!kept?[{id:'here',label:r.name,detail:k('이 목소리로 말하는 중','Speaking now')}]:[],
    ...s.voices.map(voice=>({id:'kept:'+voice.id,label:voice.name,detail:said(voice.referenceText)||k('이 목소리로 계속 말해요','Goes on speaking')})),
    ...s.people.map(one=>({id:'person:'+one.id,label:one.name,detail:k('캐릭터가 영상에서 말한 목소리예요','The voice this character has in videos')})),
    {id:'file',label:k('내 녹음 가져오기','Bring a recording'),detail:k('녹음 속 목소리로 말해요. 1초에서 60초','Speaks with the voice in it. 1 to 60 seconds')},
    {id:'asset',label:k('라이브러리에서 고르기','Choose from the library'),detail:k('이미 만든 음성의 목소리로 말해요','Speaks with the voice of a sound you made')},
    {id:'audition',label:k('캐릭터 목소리 찾기','Find a character\'s voice'),detail:k('영상 모델이 세 가지로 말해 봐요','The video model says it in three ways')},
  ];
  const value=s.character?'audition':kept?'kept:'+kept.id:r?'here':'new';
  const pick=(e:CustomEvent<{value:string}>)=>{
    const [what,id]=e.detail.value.split(/:(.*)/);
    if(what==='audition')return s.way('character');
    if(s.character)s.way('reader');
    if(what==='new')s.hold(null);
    else if(what==='kept')s.hold(s.voices.find(voice=>voice.id===id)||null);
    else if(what==='person')void s.speakAs(id);
    else if(what==='file')files('reference');
    else if(what==='asset')assets('reference');
  };
  return html`<awiw-word-menu class="chip" data-voice-menu value=${value} .options=${options} ?disabled=${s.busy}
    label=${person?person.name:s.character?k('캐릭터 목소리 찾기','Find a character\'s voice'):r?.name||k('새 목소리','New voices')} @awiw-pick=${pick}></awiw-word-menu>`;
}
// The app's own speech model, and whatever the person has put beside it: models made from it, and LoRAs.
function modelMenu(s:VoiceSession){
  const d=s.draft,own=s.speeches,missing=!own.some(one=>one.modelId===d.model);
  const options=own.flatMap(one=>[{id:one.modelId+'|',label:speechName(one.modelId),disabled:!one.ready&&one.modelId!==TTS_MODEL,
      detail:one.modelId===TTS_MODEL?k('기본 · 한국어, 영어 등 30개 언어','The default · 30 languages'):k('받아 둔 모델','Your own model'),note:one.ready?'':tr('setup')},
    ...(one.loras||[]).map(lora=>({id:one.modelId+'|'+lora.id,label:speechName(one.modelId)+' + '+lora.label,detail:'LoRA',disabled:!one.ready}))]);
  if(missing)options.unshift({id:d.model+'|'+d.lora,label:speechName(d.model),detail:tr(s.asked?'modelGone':'refreshing'),disabled:true,note:''});
  const word=speechName(d.model)+(d.lora?' + '+d.lora:'');
  return html`<awiw-word-menu class="chip" data-model-menu value=${d.model+'|'+d.lora} label=${word} .options=${options} ?disabled=${s.busy}
    @awiw-pick=${(e:CustomEvent<{value:string}>)=>{const at=e.detail.value.indexOf('|');s.ctx.workControls.invalidate();
      d.model=e.detail.value.slice(0,at);d.lora=e.detail.value.slice(at+1);s.change()}}>
    <p slot="help">${k('VoxCPM2로 만든 다른 모델이나 LoRA는 ComfyUI의 models/tts 폴더에 폴더째 넣으면 여기에 떠요.','Put another model or LoRA made for VoxCPM2 in ComfyUI\'s models/tts, as its own folder, and it appears here.')}</p>
    </awiw-word-menu>`;
}

export function voiceSettings(s:VoiceSession,deck:SettingsDeck,files:(purpose:Purpose)=>void,assets:(purpose:Purpose)=>void,extra:unknown){
  const d=s.draft,m=s.model as Record<string,string|boolean>|undefined;
  if(s.character)return html`<nav class="chips">${voiceMenu(s,files,assets)}<strong>FastH3</strong>
    <span>${vs(d.character?.directionsBy==='default'?'chipDirectionsDefault':'chipDirectionsAi')}</span><span>${vs('chipCandidates')}</span></nav>`;
  const chips=s.tts?[]:[{section:'model',body:modelChip(listener(d.sttModel),s.asked?!!s.model?.ready:undefined)},{section:'model',body:label(d.sttLanguage)}];
  const fields=html`<div class="choices">
    ${s.tts?html`${setup(s)}${reference(s)}${output(s)}`:html`${listening(s)}${setup(s)}`}
    <details><summary>${k('모델 상태','Model status')}</summary>
      <p>${tr('executionEnvironment')} · ${m?.environmentName}</p>
      <p>${tr('modelLocation')} · ${m?.modelPath||m?.modelRoot}</p><p>${tr('runtimeLocation')} · ${m?.pythonPath}</p>
      <p>${tr('runtimeReadiness')} · ${tr(m?.runtimeReady||m?.ready?'ready':'preparationNeeded')}</p>
      <p>${tr('modelFilesReadiness')} · ${tr(m?.modelReady||m?.ready?'ready':'modelFilesNeeded')}</p>
      <button data-refresh @click=${()=>Promise.all([s.refresh(),s.poll()])} ?disabled=${s.loading}>${tr('refresh')}</button>
      ${m?.ready?html`<button ?disabled=${s.installing||s.loading} @click=${()=>s.hub()}>${tr('modelHub')}</button>`:nothing}
    </details>
  </div>`;
  return deck.controls(chips,keyed(s,fields),s.tts?html`${voiceMenu(s,files,assets)}${modelMenu(s)}${extra}`:undefined);
}
