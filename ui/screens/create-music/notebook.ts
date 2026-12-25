import {html} from 'lit';
import {live} from 'lit/directives/live.js';
import {musicText as tr} from '../../../shared/music-authoring.js';
import {koEn as k} from '../../../shared/i18n.js';
import {stageText as st} from '../../parts/create/settings-deck.ts';
import {tiltStage} from '../../parts/create/stage.ts';
import type {MusicSession} from '../../data/create-music.ts';

/** The lyrics as a page of handwriting. It stays on the page while hidden: the pen (music-lyrics-editor.js) holds on to its field. */
export const notebook=(s:MusicSession,open:boolean,section:(name:string)=>void)=>html`<div class="page" ?hidden=${!open}>
  <header>
    ${['Verse','Chorus','Bridge','Outro'].map(id=>html`<button data-section-insert=${id} @click=${()=>section(id)}>＋ ${tr(id.toLowerCase())}</button>`)}
    <span>${tr('lyricsCount',{count:s.draft.lyrics.length})}</span>
  </header>
  <div class="paper" data-lean @pointermove=${tiltStage} @pointerleave=${tiltStage}><div class="pens">
    <button data-cm-notebook-font="pen">${st('nbPen')}</button><button data-cm-notebook-font="plain">${st('nbPlain')}</button>
    <button data-cm-notebook-sound title=${st('nbSound')} aria-label=${st('nbSound')}>♫</button>
  </div>
  <div class="sheet"><div class="ink" aria-hidden="true"></div>
    <textarea data-work-writing data-cm-field="lyrics" spellcheck="false" aria-label=${tr('lyrics')} maxlength=${s.recipe?.limits?.lyricsMaxLength||50000}
      ?readonly=${s.sending} placeholder=${k('여기에 바로 쓰거나, 아래에서 AI에게 맡겨 보세요','Write here, or have an AI write below')} .value=${live(s.draft.lyrics)}
      @input=${(e:Event)=>{s.draft.lyrics=(e.target as HTMLTextAreaElement).value;s.change()}}></textarea>
  </div></div>
  <details><summary>${tr('lyricsOptions')}</summary><p>${tr('lyricsHelp')}</p><p>${tr('lyricsPlaceholder')}</p></details></div>`;
