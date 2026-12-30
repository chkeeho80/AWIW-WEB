import {html} from 'lit';
import {koEn as L,getLocale} from '../../../shared/i18n.js';
import {countText as number,damagedText} from '../../parts/library/title.ts';
import {kindName,clock,EYE,type Bar} from './sound.ts';
import type {Collection} from '../../data/library-media.ts';

export function audioDetail(s:Bar,collections:Collection[],moreEdit:boolean,moreBusy:boolean,openWorkflow:boolean){
    const d = s.detail, v = d || s.v, set = d?.metadata?.music?.settings || d?.metadata?.voice?.settings || d?.metadata?.radio?.settings || {}, a = v.audio || {};
    const style = set.style || set.instruction || s.v.audioCreation?.description || '', words = s.said, tags = d?.annotation?.tags || [], notes = d?.annotation?.notes || '', mine = new Set((d?.collections || []).map(c => typeof c === 'string' ? c : c.id));
    const fact = (label:string,value:unknown) => value ? html`<dt>${label}</dt>
      <dd>${(String(value))}</dd>` : '', flow = d?.metadata?.workflow || d?.metadata?.promptGraph, here = v.availability !== 'missing';
    return html`<div class="ld-more-in">
      <header>
      <small style="color:${'rgb('+s.base.join(',')+')'}">${EYE[s.kind]}</small>
      <h2>${(s.label)}</h2>
      </header>
      <div class="ld-more-cols">
      <section class="ld-more-words">
      <h4>${s.kind === 'music' ? L('가사', 'Lyrics') : L('말', 'Words')}</h4>${words ? html`<p class="ld-said">${(words)}</p>` : html`<p class="ld-none">${d?.damaged ? damagedText() : d ? (s.kind === 'music' ? L('가사가 남아 있지 않아요', 'No lyrics were kept') : L('글이 남아 있지 않아요', 'No text was kept')) : L('읽는 중…', 'Reading…')}</p>`}${s.timing?.status === 'too-long' ? html`<p class="ld-none">${L(`가사 시간 맞추기는 ${s.timing.limit}초까지의 노래만 돼요. 이 노래는 ${Math.round(s.timing.duration||0)}초예요.`, `Lyric timing works for songs up to ${s.timing.limit} seconds; this one is ${Math.round(s.timing.duration||0)} seconds.`)}</p>` : ''}</section>
      <section>
      <h4>${L('만든 정보', 'How it was made')}</h4>${style ? html`<p class="ld-style">${(style)}</p>` : ''}<dl>${fact(L('종류', 'Kind'), kindName(s.kind))}${fact(L('모델', 'Model'), s.v.audioCreation?.model || set.modelId || set.model)}${fact(L('길이', 'Length'), clock(s.duration))}${fact(L('언어', 'Language'), set.language)}${fact('Seed', set.seed)}${fact(L('날짜', 'Date'), new Date(v.modified || 0).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en'))}</dl>
        <h4 class="is-next">${L('파일', 'File')}</h4>
      <dl>${fact(L('이름', 'Name'), v.file)}${fact(L('형식', 'Format'), [String(v.format || '').toUpperCase(), a.codec && a.codec !== v.format ? a.codec : '', a.sampleRate ? number(a.sampleRate) + ' Hz' : '', a.channels ? (a.channels === 1 ? 'mono' : a.channels === 2 ? 'stereo' : a.channels + ' ch') : ''].filter(Boolean).join(' · '))}${fact(L('크기', 'Size'), v.size ? (v.size / 1048576).toFixed(1) + ' MB' : '')}${fact(L('있는 곳', 'Where'), d?.path || [v.sourceName, v.folder].filter(Boolean).join(' › '))}</dl>${here ? '' : html`<p class="ld-none">${L('파일을 찾을 수 없어요. 기록만 남아 있어요.', 'The file cannot be found. Only its record remains.')}</p>`}</section>
      <section>
      <h4>${L('태그와 메모', 'Tags and notes')}</h4>${!d ? html`<p class="ld-none">${L('읽는 중…', 'Reading…')}</p>` : moreEdit ? html`<form class="ld-note" data-ld-note>
      <input name="tags" maxlength="2000" autocomplete="off" placeholder="${L('태그 · 쉼표로 나눠요', 'Tags · separate with commas')}" value="${(tags.join(', '))}">
      <textarea name="notes" maxlength="4000" rows="4" placeholder="${L('메모', 'Notes')}" .value=${notes}></textarea>
      <div>
      <button type="submit" ?disabled=${moreBusy}>${L('저장', 'Save')}</button>
      <button type="button" data-ld="note-cancel">${L('그만두기', 'Cancel')}</button>
      </div>
      </form>`
        : html`${tags.length ? html`<p class="ld-tags">${tags.map(tag => html`<i>${(tag)}</i>`)}</p>` : ''}${notes ? html`<p class="ld-notes">${(notes)}</p>` : ''}${!tags.length && !notes ? html`<p class="ld-none">${L('아직 없어요', 'None yet')}</p>` : ''}<button type="button" class="ld-word" data-ld="note-edit">${tags.length || notes ? L('고치기', 'Edit') : L('적기', 'Write')}</button>`}
        <h4 class="is-next">${L('컬렉션', 'Collections')}</h4>${collections.length ? html`<p class="ld-cols">${collections.map(c => html`<button type="button" data-ld="collect" data-id="${(c.id)}" class="${mine.has(c.id) ? 'is-on' : ''}" ?disabled=${!d||moreBusy}>${(c.name)}</button>`)}</p>` : html`<p class="ld-none">${L('아직 컬렉션이 없어요. 왼쪽 위 글자를 눌러 만들 수 있어요.', 'No collections yet. Make one from the title at the top left.')}</p>`}
        <h4 class="is-next">${L('이 소리로', 'With this sound')}</h4>
      <p class="ld-do">${flow && openWorkflow ? html`<button type="button" data-ld="flow">${L('워크플로 열기', 'Open the workflow')}</button>` : ''}<button type="button" data-ld="move" ?disabled=${!here}>${L('옮기기', 'Move')}</button>
      <button type="button" class="is-risky" data-ld="delete">${L('지우기…', 'Delete…')}</button>
      </p>
      </section>
    </div>
      </div>
      <button type="button" class="ld-close" data-ld="more-close" aria-label="${L('닫기', 'Close')}">✕</button>`;
}
