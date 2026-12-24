import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {tr,vs,clock,hasSavedResult,phase,active} from '../../../shared/voice-authoring.js';
import {microphoneProblem} from '../../../shared/voice-microphone.js';
import {base} from '../../../shared/voice-audition.js';
import type {VoiceSession,VoiceRun} from '../../data/create-voice.ts';
import {chooseAudio} from './settings.ts';

// The two other pages of the voice screen: finding a character's own voice with the video model, and taking sound down as words.
type Person={id:string;name:string;pictures:string[];ownVoice?:{savedAt?:string}};
type Audition={id:string;line:string;kept?:{index:number};candidates:{label:string;status:string;note?:string;how?:string}[]};
const picture=(p:Person)=>p.pictures?.length?html`<img alt="" src=${'/api/gallery/images/'+encodeURIComponent(p.pictures[0])+'/thumbnail'}>`:nothing;

export function casting(s:VoiceSession){
  const c=s.cast,v=c.state,person:Person=c.who(),rows=(v.characters||[]) as Person[],d=c.draft();
  const current=v.audition as Audition|null;
  const run=current?.id===d.auditionId?current:null;
  const button=(action:string,label:string,id='')=>html`<button data-voice-action=${action} data-value=${id} ?disabled=${s.busy}
    @click=${()=>c.action(action,id)}>${label}</button>`;
  if(!person)return html`<div class="intro">
    <small>${vs('castKicker')}</small><h2>${vs('castTitle')}</h2><p>${vs('castHelp')}</p>
    <div class="people">${rows.length?rows.map(p=>html`<button data-voice-action="cast-pick" data-value=${p.id}
      ?disabled=${s.busy} @click=${()=>c.action('cast-pick',p.id)}>
      ${picture(p)}<b>${p.name}</b><span>${vs(p.ownVoice?'castHasVoice':'castNoVoice')}</span></button>`):
      v.loading?vs('castLoading'):v.error?html`<button @click=${()=>s.characters()}>${tr('retry')}</button>`:vs('castNone')}</div>
  </div>`;
  const name=person.name;
  return html`<div class="takes cast">
    <div class="row">${picture(person)}<b>${name}</b>
      ${person.ownVoice?html`<audio controls preload="none" aria-label=${vs('castOwnVoice')}
        src=${base+'/characters/'+encodeURIComponent(person.id)+'/voice?v='+encodeURIComponent(person.ownVoice.savedAt||'')}></audio>`:vs('castNoVoiceYet')}
      ${button('cast-pick',vs('castOther'))}
    </div>
    ${run?html`<p>${run.line}</p>
      ${run.candidates.map((row,i)=>html`<article class="candidate" data-status=${row.status}>
        <div><b>${i+1} · ${row.label}</b><p>${row.note||row.how}</p></div>
        ${row.status==='complete'?html`<video controls playsinline preload="metadata" aria-label=${vs('castListen',{label:row.label})}
          src=${base+'/auditions/'+encodeURIComponent(run.id)+'/candidates/'+i+'/video'}></video>
          ${run.kept?.index===i?vs('castKeptShort',{name}):
            button('cast-keep',vs(v.keeping===i?'castKeeping':v.confirmKeep===i?'castReplace':'castKeep'),String(i))}`:
          vs(row.status==='running'?'castRowMaking':row.status==='queued'?'castRowWaiting':['cancelled','canceled'].includes(row.status)?'castStopped':'castFailed')}
      </article>`)}
      ${c.auditioning()?vs('castMakingHint'):html`<p>${vs('castAgainHint')}</p>
        <div class="row">${button('cast-again',vs('castProposeAgain'))}
        ${button('cast-dismiss',vs(v.confirmDismiss?'castDismissConfirm':'castDismiss'))}</div>`}`:
      c.fresh()?html`<span>${vs(d.directionsBy==='ai'?'castPlanAi':'castPlanDefault')}</span>
        ${d.directions.map((row:{label:string;note?:string;how:string})=>html`<article class="candidate"><b>${row.label}</b><p>${row.note||row.how}</p></article>`)}
        ${button('cast-again',vs('castProposeAgain'))}`:vs('castStartHint',{name})}
  </div>`;
}

const listenIcons={mic:'M9 6a3 3 0 1 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3',
  file:'M4 16v4h16v-4M12 16V3M6 9l6-6 6 6',asset:'M3 4h7l3 3h8v13H3z'};

export function listen(s:VoiceSession,choose:()=>void,pick:()=>void,read:()=>void,copy:()=>void){
  const w=s.work,src=w.source,m=s.micState,job=s.playingJob;
  const actions={mic:()=>s.record(),file:choose,asset:pick};
  const keys=Object.keys(actions) as (keyof typeof actions)[];
  const control=(id:keyof typeof actions,short=false)=>html`<button data-listen=${id}
    title=${id==='mic'&&!m.supported?microphoneProblem({code:'UNSUPPORTED'}):vs('listenWay_'+id+'_help')}
    ?disabled=${s.busy||id==='mic'&&(!s.model?.ready||!m.supported)} @click=${actions[id]}>
    ${short?vs(id==='file'?'listenChange':id==='asset'?'listenFromAsset':'listenWay_mic'):
      html`<i><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
        <path d=${listenIcons[id]}></path></svg></i><b>${vs('listenWay_'+id)}</b><p>${vs('listenWay_'+id+'_help')}</p>`}
  </button>`;
  const recording=m.status==='recording';
  return html`<input type="file" accept="audio/*" hidden data-voice-file @change=${(e:Event)=>chooseAudio(s,e,'source')}>
    ${s.recording||s.uploading?html`<div class="intro" data-live><small>${vs('listenKicker')}</small>
      <h2>${vs(s.uploading?'listenUploading':recording?'listenRecording':m.status==='requesting'?'listenOpening':'listenPreparing')}</h2>
      <p>${clock(m.elapsedSeconds)} / 2:00</p><div class="row">
        ${recording?html`<button class="run" data-stop @click=${()=>s.finishRecording()}>${vs('listenStop')}</button>`:nothing}
        ${!s.uploading?html`<button data-discard @click=${()=>s.abortRecording()}>${vs('listenCancel')}</button>`:nothing}
      </div></div>`:!src&&!w.transcript&&!job?html`<div class="intro">
        <small>${vs('listenKicker')}</small><h2>${vs('listenTitle')}</h2><p>${vs('listenHelp')}</p>
        <div class="ways listen">${keys.map(id=>control(id))}</div></div>`:html`<div class="takes dictation">
          <div class="row">${src?.name||tr('sourceMissing')} ${keys.map(id=>control(id,true))}
            ${src?html`<button data-remove-source ?disabled=${s.busy} @click=${()=>s.remove('source')}>${vs('listenRemove')}</button>`:nothing}
          </div>
          ${src?.url?html`<div class="sound">
            <audio data-source controls src=${src.url} preload="metadata" @error=${()=>s.fail(Error(vs('listenMissing')))}></audio>
            <div data-wave="source"></div></div>`:nothing}
          ${job&&job.status!=='complete'?progress(job):nothing}
          ${job?.status==='complete'||w.transcript||w.transcriptEdited?html`<textarea rows="4" maxlength="64000" data-voice-transcript
            aria-label=${tr('transcript')} placeholder=${tr('transcriptPlaceholder')} .value=${live(w.transcript)}
            @input=${(e:Event)=>s.editTranscript((e.currentTarget as HTMLTextAreaElement).value)}></textarea>
            <p>${tr('transcriptHelp')}</p><div class="row">
              <button data-copy ?disabled=${!w.transcript} @click=${copy}>${tr('copy')}</button>
              <button data-read ?disabled=${s.busy||!w.transcript.trim()} @click=${read}>${tr('readTranscript')}</button>
              ${w.transcriptEdited&&job?.result?.text!=null?html`<button data-original @click=${()=>s.editTranscript(job.result!.text!,false)}>${tr('originalTranscript')}</button>`:nothing}
            </div>`:nothing}
        </div>`}
  `;
}

function progress(job:VoiceRun){
  const measure=typeof job.progress==='number'?{value:job.progress,max:1}:job.progress;
  const detail=typeof job.error==='string'?job.error:job.error?.message;
  return html`<div role="status">${phase(job)} ${detail}
    ${active(job)?measure&&measure.max>0&&Number.isFinite(measure.value)?
      html`<progress aria-label=${phase(job)} max=${measure.max} value=${measure.value}></progress>`:
      html`<progress aria-label=${phase(job)}></progress>`:nothing}</div>`;
}

/** What can be done with finished words. */
export function transcriptTools(s:VoiceSession,job:VoiceRun,show:()=>void){
  const w=s.work;
  return html`<div class="row">
    <details><summary>${tr('originalSettings')}</summary><pre>${JSON.stringify(job.settings||{},null,2)}</pre></details>
    <button data-reuse ?disabled=${s.busy} @click=${()=>s.reuse(job)}>${tr('reuse')}</button>
    ${job.status!=='complete'?nothing:hasSavedResult(job)?html`<button data-show ?disabled=${s.busy} @click=${show}>${tr(job.saved?.workId?'showWork':'showAsset')}</button>`:
      html`<input data-result-name maxlength="160" aria-label=${tr('resultName')} placeholder=${tr('resultNamePlaceholder')}
          .value=${live(w.resultName)} @input=${(e:Event)=>{w.resultName=(e.currentTarget as HTMLInputElement).value;s.change()}}>
        <button data-result-save ?disabled=${s.busy||!w.transcript.trim()} @click=${()=>s.saveResult(job)}>${tr(s.saving?'saving':'saveText')}</button>`}
  </div>`;
}
