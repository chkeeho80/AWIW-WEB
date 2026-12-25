import {html,nothing} from 'lit';
import {tr,vs} from '../../../shared/voice-authoring.js';
import {base} from '../../../shared/voice-audition.js';
import type {VoiceSession} from '../../data/create-voice.ts';

// Finding a character's own voice: the video model says one line in three ways, and the one that is theirs is kept.
type Person={id:string;name:string;pictures:string[];ownVoice?:{savedAt?:string}};
type Direction={label:string;note?:string;how?:string;status?:string};
type Audition={id:string;line:string;kept?:{index:number};candidates:Direction[]};
export const personVoice=(person:{id:string;ownVoice?:{savedAt?:string}})=>base+'/characters/'+encodeURIComponent(person.id)+'/voice?v='+encodeURIComponent(person.ownVoice?.savedAt||'');
export const portrait=(person:Person)=>person.pictures?.length?html`<img alt="" src=${'/api/gallery/images/'+encodeURIComponent(person.pictures[0])+'/thumbnail'}>`:html`<img alt="" hidden>`;

export function casting(s:VoiceSession){
  const c=s.cast,v=c.state,person:Person|null=c.who(),d=c.draft(),now=v.audition as Audition|null,run=now?.id===d.auditionId?now:null;
  const button=(action:string,label:string,id='',look='')=>html`<button type="button" class=${look} data-voice-action=${action} data-value=${id} ?disabled=${s.busy}
    @click=${()=>c.action(action,id)}>${label}</button>`;
  if(!person){
    const rows=(v.characters||[]) as Person[];
    return html`<div class="stage" data-state="cast"><div class="ear"><h2>${vs('castTitle')}</h2><p>${vs('castHelp')}</p></div>
      <div class="people">${rows.length?rows.map((one,i)=>html`<button type="button" style="--n:${i}" data-voice-action="cast-pick" data-value=${one.id} ?disabled=${s.busy} @click=${()=>c.action('cast-pick',one.id)}>
        ${portrait(one)}<b>${one.name}</b><span>${vs(one.ownVoice?'castHasVoice':'castNoVoice')}</span></button>`):
        v.loading?html`<p role="status">${vs('castLoading')}</p>`:v.error?html`<button type="button" @click=${()=>s.characters()}>${tr('retry')}</button>`:html`<p>${vs('castNone')}</p>`}</div></div>`;
  }
  const name=person.name,rows:Direction[]=run?run.candidates:c.fresh()?d.directions:[];
  const made=(row:Direction,i:number)=>row.status==='complete'?html`<video controls playsinline preload="metadata" aria-label=${vs('castListen',{label:row.label})}
      src=${base+'/auditions/'+encodeURIComponent(run!.id)+'/candidates/'+i+'/video'}></video>`:html`<div class="blank"></div>`;
  return html`<div class="stage" data-state="cast">
    <div class="actor">${portrait(person)}<b>${name}</b>${person.ownVoice?html`<audio controls preload="none" aria-label=${vs('castOwnVoice')} src=${personVoice(person)}></audio>`:html`<span>${vs('castNoVoiceYet')}</span>`}</div>
    <p class="said">${run?.line||s.draft.text}</p>
    ${rows.length?html`<div class="three">${rows.map((row,i)=>html`<article class="candidate" data-status=${row.status||'plan'} style="--n:${i}">
        ${run?made(row,i):nothing}<b>${row.label}</b><p>${row.note||row.how}</p>
        ${!run?nothing:row.status==='complete'?run.kept?.index===i?html`<span class="kept">${vs('castKeptShort',{name})}</span>`:
          button('cast-keep',vs(v.keeping===i?'castKeeping':v.confirmKeep===i?'castReplace':'castKeep'),String(i),'go'):
          html`<span>${vs(row.status==='running'?'castRowMaking':row.status==='queued'?'castRowWaiting':['cancelled','canceled'].includes(row.status||'')?'castStopped':'castFailed')}</span>`}</article>`)}</div>`:nothing}
    <div class="then"><span role="status">${run?vs(c.auditioning()?'castMakingHint':'castAgainHint'):rows.length?vs(d.directionsBy==='ai'?'castPlanAi':'castPlanDefault'):vs('castStartHint',{name})}</span>
      ${rows.length&&!c.auditioning()?button('cast-again',vs('castProposeAgain')):nothing}
      ${run&&!c.auditioning()?button('cast-dismiss',vs(v.confirmDismiss?'castDismissConfirm':'castDismiss')):nothing}</div></div>`;
}
