import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {rr} from '../../../shared/character-camera.js';
import {vv,LIMIT} from '../../../shared/character-auditions.js';
import type {CharacterSession as Session} from '../../data/create-character.ts';

const wave=(count:number)=>html`<span class="wave" aria-hidden="true">${Array.from({length:count},(_,i)=>
  html`<i style=${'height:'+Math.round(5+19*Math.abs(Math.sin(i*.55)*Math.cos(i*.17+1)))+'px;animation-delay:-'+i*57+'ms'}></i>`)}</span>`;

/** The voice of the person in the room: heard beside them, and found by having them say one line three ways. */
export class RoomVoice{
  private playing=false;
  private root:ShadowRoot;
  private repaint:()=>void;
  constructor(root:ShadowRoot,repaint:()=>void){this.root=root;this.repaint=repaint}
  private get audio(){return this.root.querySelector<HTMLAudioElement>('[data-cr-voice]')}
  play=()=>{const a=this.audio;if(!a)return;if(a.paused){a.currentTime=0;void a.play().catch(()=>{})}else a.pause()};
  /** Walking up to the face, they speak. */
  greet(){if(this.audio?.paused)this.play()}
  find(s:Session){this.audio?.pause();s.setRole('portrait');void s.run(()=>s.voice.open(s.draft.id,s.draft.voice?.text||''))}
  private remove(s:Session){if(confirm(s.p.tr('voiceRemoveAsk'))){this.audio?.pause();void s.run(()=>s.removeVoice())}}
  aside(s:Session){
    const d=s.draft,v=s.voice,state=v.state,trial=s.trial,heard=(on:boolean)=>()=>{this.playing=on;this.repaint()};
    if(v.isOpen(d.id))return html`<aside class="voice" aria-label=${vv('voices')}>${trial?.candidates.map((row,i)=>{
      const done=row.status==='complete',word=done?state.playing===i?rr('pause'):rr('play'):vv({running:'rowMaking',failed:'rowFailed',canceled:'rowStopped'}[row.status]||'rowWaiting');
      return html`<button class="take" data-audition=${i} aria-pressed=${state.chosen===i} ?data-playing=${state.playing===i} title=${row.error||k(row.note||'',row.how||'')} ?disabled=${!done} @click=${()=>v.listen(i)}>
        <b>${k(row.label||'',row.voice||'')||i+1}</b>${wave(30)}<span>${word}</span></button>`})}</aside>`;
    return html`<aside class="voice" aria-label=${rr('voice')}>${d.voice?.savedAt?html`<button class="says" ?data-playing=${this.playing} @click=${this.play}><span>${d.voice.text}</span>${wave(30)}</button>
        <audio data-cr-voice preload="none" src=${'/api/canvas/voices/'+encodeURIComponent(d.id)+'?v='+encodeURIComponent(d.voice.savedAt)}
          @play=${heard(true)} @pause=${heard(false)} @ended=${heard(false)}></audio>
        <nav><button data-cr-play @click=${this.play}>${this.playing?rr('pause'):rr('play')}</button><button data-find-voice ?disabled=${s.blocked} @click=${()=>this.find(s)}>${vv('again')}</button>
          <button ?disabled=${s.blocked} @click=${()=>this.remove(s)}>${vv('remove')}</button></nav>`:
      html`<p>${rr('voiceNone')}</p><nav><button data-find-voice ?disabled=${s.blocked} @click=${()=>this.find(s)}>${vv('find')}</button></nav>`}</aside>`;
  }
  /** The composer while a voice is being found. */
  box(s:Session){
    const d=s.draft,v=s.voice,state=v.state,trial=s.trial,running=v.running(),named=!!d.name.trim();
    const able=!s.blocked&&named&&!!state.line.trim(),start=()=>{if(able)void v.start()};
    const said=state.phase?vv(state.phase):running&&trial?vv('making',{number:Math.max(1,1+trial.candidates.findIndex(c=>c.status==='running'))}):
      state.chosen>=0?k('마음에 드는 목소리를 골라 주세요','Choose the voice you like'):trial?.status==='canceled'?vv('stopped'):trial?.error||vv('failed');
    return html`<div class="ask">${trial||state.phase?html`<h2 role="status">${said}</h2>`:html`<textarea class="wish" data-voice-line rows="1" maxlength=${LIMIT} aria-label=${vv('linePlaceholder')} placeholder=${k('어떤 말을 시켜 볼까요?','What shall they say?')} .value=${live(state.line)}
          @keydown=${(e:KeyboardEvent)=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();start()}}}
          @input=${(e:Event)=>{state.line=(e.target as HTMLTextAreaElement).value;s.redraw()}}></textarea>`}
        ${running?html`<button class="stop" ?disabled=${!!trial?.cancelRequested} @click=${v.cancel}>${vv('stop')}</button>`:
          trial?html`<button class="run" data-keep-voice ?disabled=${s.blocked||state.chosen<0} @click=${()=>v.keep(!!d.voice?.savedAt,d.name)}>${vv(state.confirm?'replace':'keep')}</button>`:
            html`<button class="run" data-start-voice ?disabled=${!able} @click=${start}>${k('들어 보기','Listen')}</button>`}</div>
      <div class="sentence"><span class="phrase">${!named?vv('needName'):trial&&!running&&state.chosen>=0?vv('keepNote'):k('이 말을 세 가지 목소리로 해 봐요','The line is said in three voices')}</span>
        <div class="tools">${trial&&!running?html`<button ?disabled=${s.blocked} @click=${v.dismiss}>${vv('dismiss')}</button>`:nothing}<button data-close-voice @click=${v.close}>${k('돌아가기','Back')}</button></div></div>
      ${state.error?html`<div class="notice" role="alert"><span>${state.error}</span></div>`:nothing}`;
  }
}
