import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as k} from '../../../shared/i18n.js';
import {active,validId,ASR_MODEL,WHISPER_MODEL,TTS_MODEL,TTS_SMALL_MODEL,COSY_MODEL,LANGUAGES,asrName,
  canPrepareRuntime,preparationReason,runtimePrerequisite,ttsLabel,tr,vs,voiceRuntime} from '../../../shared/voice-authoring.js';
import {outputSubfolder} from '../../data/creation-context.ts';
import type {VoiceSession,Purpose} from '../../data/create-voice.ts';
import {modelChip,type SettingsDeck} from '../../parts/create/settings-deck.ts';

const input=(e:Event)=>e.currentTarget as HTMLInputElement;
const label=(id:string)=>tr(id).startsWith('composerVoice.')?id:tr(id);
const opt=(value:string,text:string,selected:string,disabled=false)=>html`<option value=${value} ?selected=${selected===value} ?disabled=${disabled}>${text}</option>`;
const engine=(id:string)=>id===WHISPER_MODEL?'Whisper · large-v3-turbo':id===ASR_MODEL?'Qwen3-ASR · 0.6B':ttsLabel(id);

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

function modelFields(s:VoiceSession){
  const d=s.draft,model=s.model,key=s.tts?'language':'sttLanguage',current=d[key];
  const languages:string[]=(model?.languages?.length?model.languages:LANGUAGES)
    .map((v:string|{id:string})=>typeof v==='string'?v:v.id).filter(Boolean);
  if(!s.tts&&!languages.includes('Auto'))languages.unshift('Auto');
  const models=s.tts?[TTS_MODEL,TTS_SMALL_MODEL,COSY_MODEL]:[ASR_MODEL,WHISPER_MODEL];
  return html`<div data-section="model" class="center">
    <label>${tr(s.tts?'model':'transcriptionModel')}
      <select data-voice-field=${s.tts?'model':'sttModel'} ?disabled=${s.busy}
        @change=${(e:Event)=>{s.ctx.workControls.invalidate();s.clearPreview();d[s.tts?'model':'sttModel']=input(e).value;s.change();void s.refs.ensureDefaultReference()}}>
        ${models.map(id=>opt(id,engine(id),s.modelId))}
      </select></label>
    ${s.asked&&!model?.ready?html`<span class="warn">${tr(s.installing?'installing':'setup')}</span>`:nothing}
    <label>${tr('language')}
      <select data-voice-field=${key} ?disabled=${s.busy}
        @change=${(e:Event)=>{d[key]=input(e).value;s.change();void s.refs.ensureDefaultReference()}}>
        ${languages.map(id=>opt(id,label(id),current))}
        ${languages.includes(current)?nothing:opt(current,current+' · '+tr('unsupportedLanguage'),current,true)}
      </select></label>
  </div>${setup(s)}`;
}

function reference(s:VoiceSession,pick:(p:Purpose)=>void){
  const w=s.work,r=w.reference,t=w.referenceAsr,refs=s.refs,presets=refs.voicePresets();
  const choice=w.referenceChoice==='auto'?r?.presetId||'custom':w.referenceChoice;
  const active=refs.referenceActive(t);
  return html`<section data-section="speaker" class="reference">
    <label>${tr('cosyVoice')}
      <select data-voice-reference-preset ?disabled=${s.busy||s.loading} @change=${(e:Event)=>{
        const id=input(e).value;
        if(id==='custom')s.remove('reference');else void refs.chooseVoicePreset(id);
      }}>
        ${presets.map((p:{id:string;name?:string;gender:string;language:string;ready:boolean})=>opt(p.id,
          [p.name||p.id,label(p.language),label(p.gender)].join(' · '),choice,!p.ready))}
        ${choice!=='custom'&&!presets.some((p:{id:string})=>p.id===choice)?opt(choice,r?.presetLabel||choice,choice):nothing}
        ${opt('custom',tr('customVoice'),choice)}
      </select>
    </label>
    <p>${tr(choice==='custom'?'customVoiceHelp':'presetVoiceHelp')}</p>
    ${choice==='custom'?html`<div class="row">
      <button ?disabled=${s.busy} @click=${(e:Event)=>input(e).parentElement!.querySelector('input')!.click()}>${tr('upload')}</button>
      <input hidden type="file" accept="audio/*" data-voice-reference-file @change=${(e:Event)=>chooseAudio(s,e,'reference')}>
      <button ?disabled=${s.busy} @click=${()=>pick('reference')}>${tr('pickAsset')}</button>
      ${r?html`<button ?disabled=${s.busy} @click=${()=>s.remove('reference')}>${tr('removeReference')}</button>`:nothing}
    </div>`:nothing}
    ${r?html`<strong>${r.name}</strong>
      ${r.url?html`<audio controls preload="metadata" src=${r.url}></audio>`:nothing}
      ${r.attribution?html`<details><summary>${tr('voiceAttribution')}</summary>
        ${Object.entries(r.attribution).map(([k,v])=>html`<p>${k} · ${v}</p>`)}</details>`:nothing}`:tr('emptyReference')}
    <label>${tr('referenceText')}
      <textarea data-voice-field="referenceText" rows="3" maxlength="3000" placeholder=${tr('referenceTextPlaceholder')}
        .value=${live(s.draft.referenceText)} @input=${(e:Event)=>{s.draft.referenceText=input(e).value;w.referenceTextVersion++;s.change()}}></textarea>
    </label>
    ${r&&!r.presetId?html`<div class="row">
      <button data-voice-action="reference-asr" ?disabled=${s.busy}
        @click=${()=>active?refs.cancel():refs.startReferenceAsr()}>${tr(active?'cancel':'referenceAsrRetry')}</button>
      ${t?.fallback?tr('referenceAsrFallback',{model:asrName(t.modelId)}):nothing}
      ${t?.status==='unavailable'?setup(s,true):nothing}
      ${active?tr('referenceAsrRunning'):t?.error||tr(t?.applied?'referenceAsrApplied':t?.status==='cancelled'?'referenceAsrCancelled':'referenceAsrHelp')}
    </div>
    ${t?.recognizedText&&!t.applied&&refs.referenceMatches(t)?html`<p>${t.recognizedText}</p>
      <button data-voice-action="reference-asr-apply" ?disabled=${t.recognizedText.length>3000} @click=${refs.applyReferenceText}>${tr('referenceAsrApply')}</button>`:nothing}`:nothing}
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
  return html`<details data-section="output">
    <summary>${k('저장','Save')} WAV · ${d.folder||k('자동 폴더','Auto folder')}</summary>
    <label>${tr('seed')} <input data-voice-field="seed" type="number" min="0" max="2147483647" step="1"
      .value=${String(d.seed)} @input=${(e:Event)=>{d.seed=input(e).valueAsNumber;s.change()}}></label>
    <label>${tr('saveOptions')} · WAV
      <input data-voice-field="folder" maxlength="180" .value=${live(d.folder||'')}
       @input=${(e:Event)=>{d.folder=input(e).value;s.change()}}></label>
    <div class="row"><button @click=${()=>chooseFolder(s).catch(s.fail)} ?disabled=${!s.root||!s.ctx.chooseFolder}>${k('폴더 선택','Choose folder')}</button>
      <button @click=${()=>{d.folder='';s.change()}}>${k('기본 폴더','Default folder')}</button>
      <small>${s.root}</small></div>
    <p>${tr('saveFolderHelp')}</p>
  </details>`;
}

export class VoiceSettings {
  private gender='';
  private speakers(s:VoiceSession){
    const list=s.speakers;
    return html`<section class="speakers" data-section="speaker">
      <h3 title=${tr('voiceHelp')}>${tr('speaker')}</h3>
      <div class="filters">${['','male','female'].map(v=>html`<button aria-pressed=${this.gender===v}
        @click=${()=>{this.gender=v;s.paint()}}>${tr(v||'speakerAll')} <small>${list.filter(x=>!v||v===x.gender).length}</small></button>`)}</div>
      <div class="voices">${list.filter(x=>!this.gender||this.gender===x.gender).map(x=>{
        const selected=s.draft.speaker===x.id,previewing=s.previewId===x.id;
        const resume=active(x.preview)&&validId(x.preview.id),cached=x.preview.status==='complete'&&!!x.preview.url;
        return html`<article data-selected=${selected}>
          <button class="sample" ?data-waiting=${s.previewBusy===x.id} data-preview=${x.id} title=${tr(previewing?'speakerPreviewPause':'speakerPreview',{name:x.label})}
            ?disabled=${x.unavailable||!previewing&&s.busy||!previewing&&!cached&&!resume&&(!s.model?.ready||x.preview.canGenerate===false)}
            @click=${()=>previewing?s.clearPreview():s.preview(x.id)}>${s.previewBusy===x.id?nothing:previewing?'Ⅱ':'▷'}</button>
          <button data-speaker=${x.id} ?disabled=${s.busy||x.unavailable} aria-pressed=${selected}
            @click=${(e:Event)=>s.pickSpeaker(x.id,e)}>
            <b>${x.label}</b><small>${label(x.nativeLanguage||'speakerUnknown')}</small></button>
        </article>`;
      })}</div>
      ${s.previewMessage?html`<p role="status">${s.previewMessage}</p>`:nothing}
      ${s.previewUrl?html`<audio data-sample controls autoplay src=${s.previewUrl} @ended=${()=>s.clearPreview()} @error=${()=>s.previewFailed()}></audio>`:nothing}
    </section>`;
  }
  view(s:VoiceSession,deck:SettingsDeck,pick:(p:Purpose)=>void){
    const d=s.draft,m=s.model;
    const leading=s.tts?html`<select class="way-select" aria-label=${vs('wayLabel')} ?disabled=${s.busy} .value=${live(d.way||'reader')}
      @change=${(e:Event)=>{deck.close();s.way(input(e).value)}}>
      ${['reader','character'].map(id=>opt(id,vs('seg_'+id),d.way||'reader'))}</select>`:undefined;
    if(s.character){
      const person=s.cast.who();
      return html`<nav class="chips">${leading}<strong>FastH3</strong>
        <span>${person?vs('chipCharacter',{name:person.name}):vs('chipCharacterNone')}</span>
        <span>${vs(d.character?.directionsBy==='default'?'chipDirectionsDefault':'chipDirectionsAi')}</span>
        <span>${vs('chipCandidates')}</span></nav>`;
    }
    const chips=[{section:'model',body:modelChip(engine(s.modelId),s.asked?!!s.model?.ready:undefined)},
      {section:'model',body:label(s.tts?d.language:d.sttLanguage)}];
    if(s.tts){
      chips.push({section:'speaker',body:s.cosy?s.work.reference?.name||tr('referenceAudio'):label('speaker_'+d.speaker)});
      if(d.instruct&&d.model===TTS_MODEL)chips.push({section:'delivery',body:tr('instruct')});
      chips.push({section:'output',body:'WAV'});
    }
    const fields=html`<div class="choices">
      ${modelFields(s)}
      ${s.tts?s.cosy?reference(s,pick):this.speakers(s):nothing}
      ${s.tts&&d.model===TTS_MODEL?html`<label data-section="delivery" title=${tr('instructHelp')}>${tr('instruct')}
        <textarea data-voice-field="instruct" maxlength="500" rows="3" .value=${live(d.instruct)} placeholder=${tr('instructPlaceholder')}
          @input=${(e:Event)=>{d.instruct=input(e).value;s.change()}}></textarea></label>`:nothing}
      ${s.tts?output(s):nothing}
      <details><summary>${k('모델 상태','Model status')}</summary>
        <p>${tr('executionEnvironment')} · ${m?.environmentName}</p>
        <p>${tr('modelLocation')} · ${m?.modelPath||m?.modelRoot}</p><p>${tr('runtimeLocation')} · ${m?.pythonPath}</p>
        <p>${tr('runtimeReadiness')} · ${tr(m?.runtimeReady||m?.ready?'ready':'preparationNeeded')}</p>
        <p>${tr('modelFilesReadiness')} · ${tr(m?.modelReady||m?.ready?'ready':'modelFilesNeeded')}</p>
        <button data-refresh @click=${()=>Promise.all([s.refresh(),s.poll()])} ?disabled=${s.loading}>${tr('refresh')}</button>
        ${m?.ready?html`<button ?disabled=${s.installing||s.loading} @click=${()=>s.hub()}>${tr('modelHub')}</button>`:nothing}
      </details>
    </div>`;
    return deck.controls(chips,keyed(s,fields),leading);
  }
}
