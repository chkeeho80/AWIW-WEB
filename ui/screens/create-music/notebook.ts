import {stageIcon} from '../../parts/create/stage.ts';
import {openLocalAi} from '../../data/local-ai-setup.ts';
import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {musicThemeIdeas,musicThemeIdeaValues} from '../../../shared/music-writing-materials.js';
import {musicText as tr} from '../../../shared/music-authoring.js';
import {getLocale,koEn as k} from '../../../shared/i18n.js';
import {stageText as st} from '../../parts/create/settings-deck.ts';
import type {MusicSession} from '../../data/create-music.ts';
import {tiltStage} from '../../parts/create/stage.ts';
import {motionReduced} from '../../parts/base.ts';
import {hasLyrics} from '../../../shared/music-writing-rules.js';

export class Notebook {
  private offset=0;
  private assistant(s:MusicSession){
    const a=s.writing,r=a.run,record=a.record;
    const empty=!s.draft.lyrics.trim()&&!r&&!a.pending;
    const disabled=!a.canStart;
    const welcome=empty&&!a.busy&&!a.error&&!a.limit&&!a.runs.length&&!a.record.direction;
    const items=Array.from({length:3},(_,i)=>musicThemeIdeas[(this.offset+i)%musicThemeIdeas.length]);
    return html`<aside class="writer" ?data-welcome=${welcome}>
      ${empty?html`<h2>${st('nbStartTitle')}</h2><p class="intro">${st('nbStartHelp')}</p>
        <header>${st('nbStories')}<button title=${st('nbOtherStories')} @click=${()=>{this.offset+=3;s.repaint()}}>⤨</button></header>
        ${items.map(item=>html`<button class="story" aria-pressed=${s.work.materials.themeIdea===item.id}
          ?disabled=${s.executing||a.busy||a.foreign}  @click=${()=>{if(s.idea(item.id)&&a.ready)void a.start('draft')}}>
          <b>${getLocale()==='ko'?item.ko:item.en}</b>
          <q>${musicThemeIdeaValues(item.id,s.work.materials.language).keyphrase}</q><small>${st(a.ready?'nbStoryAi':'nbStoryTheme')}</small></button>`)}`:
        html`<h2>${tr('aiWriting')}</h2>`}
      ${!a.ready?html`<button class="write" ?disabled=${a.checking} @click=${async()=>{
        try{await openLocalAi(s.signal);if(a===s.writing&&!s.signal.aborted)await a.refresh()}catch(e){s.fail(e)}
      }}>${stageIcon('sparkles')} ${st('nbAiSetup')}</button><p>${st('nbAiNotReady')}</p>`:nothing}
      ${a.ready?html`<button class="write" data-write="draft" ?disabled=${disabled} @click=${(event:Event)=>{
        if(a.canDraft)return a.start('draft');
        const form=(event.currentTarget as HTMLElement).nextElementSibling as HTMLDetailsElement;
        form.open=true;form.querySelector('textarea')?.focus();
      }}>${stageIcon('sparkles')} <span>${st('nbAiDraft')}</span></button>`:nothing}
      <details class="writing-tools"><summary>${tr('aiDirection')} · ${tr('aiIdeas')}</summary>
      <label>${tr('aiDirection')}<textarea rows="2" maxlength="2000" data-direction placeholder=${tr('aiDirectionPlaceholder')}
        .value=${live(record.direction)} @input=${(e:Event)=>{record.direction=(e.target as HTMLTextAreaElement).value;s.save(true)}}></textarea></label>
      <div class="actions">
        ${(['ideas','refine'] as const).map(kind=>html`<button data-write=${kind} ?disabled=${disabled||kind==='refine'&&!s.draft.lyrics.trim()}
          @click=${()=>a.start(kind)}>${tr(kind==='ideas'?'aiIdeas':'aiRefine')}</button>`)}
        <button ?disabled=${a.pending||a.checking} @click=${()=>a.refresh(true)}>${tr('aiRefresh')}</button>
      </div></details>
      ${a.canUndo?html`<button data-undo @click=${()=>a.revert()}>${tr('aiUndo')}</button>`:nothing}
      ${a.active?html`<button @click=${()=>a.cancel().catch(s.fail)}>${tr('aiCancel')}</button>`:nothing}
      ${a.limit||a.error||a.foreign||a.busy?html`<p role="status">${a.error||a.limit||(record.uncertain&&!a.pending?
        k('작사 요청의 접수 여부를 확인 중이에요. 내역에 없으면 다시 확인을 눌러 주세요.','Checking the writing request. If it is missing from history, refresh to retry.'):a.progress)}</p>`:nothing}
      ${a.runs.length?html`<label>${tr('aiHistory')} <select @change=${(e:Event)=>a.history((e.target as HTMLSelectElement).value).catch(s.fail)}>
        <option value="">${tr('aiChooseRequest')}</option>
        ${a.runs.map(job=>html`<option value=${job.id} ?selected=${job.id===r?.id}>${job.title||tr('aiWriting')} · ${tr('aiStatus_'+job.status)} · ${job.id.slice(-8)}</option>`)}
      </select></label>`:nothing}
      ${r?.error?html`<p>${typeof r.error==='string'?r.error:r.error.message}</p>`:nothing}
      ${r&&a.changed?html`<p>${tr('aiOlderSource')}</p>`:nothing}
      ${r?.candidates?.map(c=>{
        const draft=a.ideas&&!hasLyrics(c);
        const apply=(lyricsOnly:boolean)=>{
          if(a.changed&&!confirm(tr(lyricsOnly?'aiChangedLyrics':a.ideas?'aiChangedIdea':'aiChanged')))return;
          if(draft)void a.start('draft',c);else a.apply(c,lyricsOnly,true);
        };
        return html`<article><b>${c.materials?.theme||c.style}</b><p>${c.materials?.keyphrase}</p>
          <p>${c.lyrics||c.error}</p>
          <button ?disabled=${a.busy||!a.usable(c)||s.executing||draft&&disabled} @click=${()=>apply(false)}>${tr(a.ideas?'aiApplyIdea':'aiApply')}</button>
          ${a.ideas?nothing:html`<button ?disabled=${a.busy||!a.usable(c)||s.executing} @click=${()=>apply(true)}>${tr('aiApplyLyrics')}</button>`}
        </article>`;
      })}
    </aside>`;
  }
  render(s:MusicSession,section:(v:string)=>void){
    const tilt=motionReduced()?undefined:tiltStage;
    return html`<div class="writing">
      <div class="page"><header>
        ${['Verse','Chorus','Bridge','Outro'].map(id=>html`<button data-section-insert=${id} @click=${()=>section(id)}>＋ ${tr(id.toLowerCase())}</button>`)}
        <span>${tr('lyricsCount',{count:s.draft.lyrics.length})}</span>
      </header>
      <div class="paper" @pointermove=${tilt} @pointerleave=${tilt}><div class="pens">
        <button data-cm-notebook-font="pen">${st('nbPen')}</button><button data-cm-notebook-font="plain">${st('nbPlain')}</button>
        <button data-cm-notebook-sound title=${st('nbSound')}>♫</button>
      </div>
      <div class="sheet"><div class="ink" aria-hidden="true"></div>
        <textarea data-work-writing data-cm-field="lyrics" spellcheck="false" aria-label=${tr('lyrics')} maxlength=${s.recipe?.limits?.lyricsMaxLength||50000}
          ?readonly=${s.sending} placeholder=${st('nbPlaceholder')} .value=${live(s.draft.lyrics)}
          @input=${(e:Event)=>{s.draft.lyrics=(e.target as HTMLTextAreaElement).value;s.change()}}></textarea>
      </div></div>
      <details><summary>${tr('lyricsOptions')}</summary><p>${tr('lyricsHelp')}</p><p>${tr('lyricsPlaceholder')}</p></details></div>
      ${this.assistant(s)}
    </div>`;
  }
}
