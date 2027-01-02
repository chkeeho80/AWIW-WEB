import {html,nothing} from 'lit';
import {getLocale,koEn as L} from '../../../shared/i18n.js';
import {relatedModelTarget} from '../../../shared/related-model.js';
import {damagedText,fileSize} from '../../parts/library/title.ts';
import type {MediaContext} from '../../parts/library/media-library.ts';
import type {Track,TrackInfo} from '../../data/library-tracks.ts';
import type {Collection} from '../../data/library-media.ts';

export const len = (s:number) => { s = Math.round(s || 0); return s >= 60 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : '0:' + String(s).padStart(2, '0'); };
export const dayKey = (v:Track) => { const d = new Date(v.modified || 0); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
export function dayName(key:string) {
  const [y, m, d] = key.split('-').map(Number), now = new Date(), n = Math.round((+new Date(now.getFullYear(), now.getMonth(), now.getDate()) - +new Date(y, m - 1, d)) / 864e5);
  if (n === 0) return L('오늘', 'Today'); if (n === 1) return L('어제', 'Yesterday');
  const ko = getLocale() === 'ko', text = ko ? `${m}월 ${d}일` : new Date(y, m - 1, d).toLocaleDateString('en', { month: 'short', day: 'numeric' });
  return y === now.getFullYear() ? text : ko ? `${y}년 ${text}` : `${text}, ${y}`;
}
const meta = (v:Track) => [...(v.width && v.height ? [len(v.duration), v.width + '×' + v.height, v.hasAudio ? L('소리 있음', 'with sound') : L('소리 없음', 'silent')] : []), fileSize(v.size), [v.sourceName, ...String(v.folder || '').split(/[\\/]/).filter(Boolean).slice(-2)].filter(Boolean).slice(-2).join(' › ')].filter(Boolean).join(' · ');
export function summary(d?:TrackInfo){
  const prompt=(d?.metadata?.positive||d?.videoGeneration?.settings?.prompt||'').trim();
    const models = (d?.relations || []).map(r => ({ r, t: relatedModelTarget(r) })).map(({ r, t }) => ({ key: r.referenceKey || '', mine: !!r.userLink, link: !!(r.canLink && r.referenceKey && (!t.local || r.userLink)), id: t.local?.id || '', name: t.local?.name || r.reference?.name?.split(/[\\/]/).pop()?.replace(/\.\w+$/, '') || '' })).filter(m => m.name);
  return {models,prompt};
}
export function detail(v:Track,d:TrackInfo|undefined,order:Track[],app:MediaContext,bigCollections:Collection[],bigBusy:boolean,bigEdit:boolean){
  const index=order.indexOf(v),{models,prompt}=summary(d);
  const {openWorkflow,openEdit,openSettings,openModel,sendVideo,openMotion,openPrompt}=app;
  const hasLookupIdentity=(r:NonNullable<TrackInfo['generationReferences']>[number])=>r.air||r.url||r.versionId||r.modelId||r.hash||r.hashes?.length;
    const gone = (d || v).availability === 'missing', reuse = d?.availability === 'available' && d?.videoGeneration?.kind !== 'video-edit' && d?.videoGeneration?.settings && Object.keys(d.videoGeneration.settings).length;
    const mine = new Set((d?.collections || []).map(c => typeof c === 'string' ? c : c.id)), tags = [...new Set([...(d?.annotation?.tags || []), ...((d?.originalMetadata || d?.metadata)?.tags || [])].filter(x => typeof x === 'string' && x.trim()))], notes = String(d?.annotation?.notes || '').trim();
    const flow = d?.metadata?.workflow ? 'workflow' : d?.metadata?.promptGraph ? 'graph' : '';
    const more = !d ? '' : html`${bigCollections.length ? html`<section>
      <h4>${L('컬렉션', 'Collections')}</h4>
      <div class="lr-words">${bigCollections.map(c => html`<button type="button" class="${mine.has(c.id) ? 'is-now' : ''}" data-lr-act="collect" data-id="${(c.id)}" ?disabled=${bigBusy} title="${mine.has(c.id) ? L('누르면 뺍니다', 'Click to take out') : L('누르면 넣습니다', 'Click to add')}">${mine.has(c.id) ? '✓ ' : ''}${(c.name)}</button>`)}</div>
      </section>` : ''}
      <section>
      <h4>${L('태그와 메모', 'Tags and notes')}${bigEdit ? '' : html`<button type="button" class="lr-link" data-lr-act="note-edit">${tags.length || notes ? L('고치기', 'Edit') : L('적기', 'Add')}</button>`}</h4>
        ${bigEdit ? html`<form class="lr-note-form" data-lr-note-form>
      <input name="tags" autocomplete="off" maxlength="4000" value="${((d.annotation?.tags || []).join(', '))}" placeholder="${L('태그 · 쉼표로 나눠 적어요', 'Tags · separate with commas')}">
      <textarea name="notes" rows="3" maxlength="32768" placeholder="${L('메모', 'Notes')}" .value=${(d.annotation?.notes || '')}></textarea>
      <div>
      <button type="submit" class="lr-link" ?disabled=${bigBusy}>${L('저장', 'Save')}</button>
      <button type="button" data-lr-act="note-cancel">${L('그만두기', 'Cancel')}</button>
      </div>
      </form>`
          : tags.length || notes ? html`${tags.length ? html`<p class="lr-tags">${tags.map(x => html`<span>${(x)}</span>`)}</p>` : ''}${notes ? html`<p class="lr-notes">${(notes)}</p>` : ''}` : html`<p class="lr-none">${L('아직 적은 것이 없어요.', 'Nothing written yet.')}</p>`}</section>
      <section>
      <h4>${L('파일', 'File')}</h4>
      <p class="lr-path">${(d.path || d.relativePath || d.file || '')}</p>
      <div class="lr-words">${d.availability === 'available' && d.videoUrl ? html`<a href="${(d.videoUrl)}" download="${(d.file || '')}">${L('내려받기', 'Download')}</a>` : ''}${flow && openWorkflow ? html`<button type="button" data-lr-act="flow">${L('워크플로 열기', 'Open workflow')}</button>` : ''}</div>
      </section>`;
    const row = (name:string, title:string, text:string, main=false) => html`<button type="button" class="lr-do${main ? ' is-main' : ''}" data-lr-act="${name}">
      <b>${title}</b>
      <span>${text}</span>
      <i>→</i>
      </button>`;
    return html`<header>
      <small>${(dayName(dayKey(v)))}${index >= 0 ? ' · ' + (index + 1).toLocaleString() + ' / ' + order.length.toLocaleString() : ''}${index >= 0 ? html`<span class="lr-big-steps">
      <button type="button" data-lr-act="big-prev" aria-label="${L('이전 영상', 'Previous')}" ?disabled=${index===0}>‹</button>
      <button type="button" data-lr-act="big-next" aria-label="${L('다음 영상', 'Next')}" ?disabled=${index>=order.length-1}>›</button>
      </span>` : ''}</small>
      <h2>${(v.name || v.file || '')}</h2>
      <p>${(meta(v))}</p>
      </header>
      ${gone ? html`<p class="lr-gone">
      <b>${L('파일이 없어요', 'The file is gone')}</b>${L('이 영상 파일은 지워졌거나 폴더에서 사라졌어요. 라이브러리에는 기록만 남아 있어서 편집하거나 다른 화면으로 보낼 수 없어요. 아래 ‘남은 기록 지우기’로 기록도 지울 수 있어요.', 'This video file was deleted or left its folder. Only its library record is left, so it cannot be edited or sent to other screens. Remove record below clears the record too.')}</p>` : html`<nav class="lr-dos">${openEdit ? row('edit', L('편집으로', 'Edit'), L('편집 화면에서 열어요', 'Opens in the editor'), true) : ''}${sendVideo ? row('send', L('이어서 만들기', 'Continue in Create'), L('만들기로 보내 이어서 만들어요', 'Sends it to Create to carry on from it')) : ''}${openMotion ? row('motion', L('동작 따라하기에 쓰기', 'Use as motion'), L('동작 화면의 참고 영상으로 써요', 'Becomes the reference video in Motion')) : ''}${reuse && openSettings ? row('reuse', L('같은 설정으로 만들기', 'Make with these settings'), L('쓴 모델과 값을 만들기에 불러와요', 'Brings its models and values into Create')) : ''}${row('reminique', L('레미니크', 'Reminique'), L('연결된 작업과 자료 보기', 'See linked work and assets'))}</nav>`}
      ${d?.damaged ? html`<p class="lr-gone"><b>${damagedText()}</b></p>` : ''}
      ${prompt ? html`<section>
      <h4>${L('프롬프트', 'Prompt')}<button type="button" class="lr-link" data-lr-act="copy">${L('복사', 'Copy')}</button>
      </h4>
      <p class="lr-prompt">${(prompt)}</p>${openPrompt ? html`<button type="button" class="lr-link" data-lr-act="prompt">${L('이 프롬프트로 이미지 만들기', 'Make an image with this prompt')}</button>` : ''}</section>` : d && !d.damaged ? html`<section>
      <h4>${L('프롬프트', 'Prompt')}</h4>
      <p class="lr-none">${L('이 영상에는 만든 정보가 남아 있지 않아요.', 'No generation details are saved in this video.')}</p>
      </section>` : ''}
      ${models.length ? html`<section>
      <h4>${L('쓴 모델', 'Models used')}${(d?.generationReferences || d?.metadata?.references || []).some(hasLookupIdentity) ? html`<button type="button" class="lr-link" data-lr-act="resolve" ?disabled=${bigBusy}>${L('다시 확인', 'Check again')}</button>` : ''}</h4>
      <div class="lr-models">${models.map(m => html`<div class="lr-model">${m.id && openModel ? html`<button type="button" data-lr-model="${(m.id)}">${(m.name)}</button>` : html`<span title="${L('내 모델과 이어지지 않았어요', 'Not linked to one of your models')}">${(m.name)}</span>`}${m.link ? html`<button type="button" class="lr-model-do" data-lr-act="find-model" data-id="${(m.key)}" ?disabled=${bigBusy}>${m.mine ? L('연결 바꾸기', 'Change link') : L('찾아 잇기', 'Find and link')}</button>` : ''}${m.mine ? html`<button type="button" class="lr-model-do" data-lr-act="unlink-model" data-id="${(m.key)}" ?disabled=${bigBusy}>${L('연결 풀기', 'Unlink')}</button>` : ''}</div>`)}</div>
      </section>` : ''}
      ${more}
      <footer>
      <button type="button" class="${v.favorite ? 'is-loved' : ''}" data-lr-act="love">${v.favorite ? '♥ ' + L('즐겨찾기 해제', 'Unfavourite') : '♡ ' + L('즐겨찾기', 'Favourite')}</button>${gone ? html`<button type="button" data-lr-act="record" class="is-risky" title="${L('파일은 이미 없어요. 라이브러리에 남은 기록만 지웁니다', 'The file is already gone. Only its library record is removed')}">${L('남은 기록 지우기', 'Remove record')}</button>` : html`<button type="button" data-lr-act="move">${L('옮기기', 'Move')}</button>
      <button type="button" data-lr-act="delete" class="is-risky">${L('지우기…', 'Delete…')}</button>`}</footer>`;
}
export function caption(v:Track,order:Track[],app:MediaContext,d?:TrackInfo){
  const cur=order.indexOf(v),{openEdit,sendVideo}=app,{prompt,models}=summary(d);
  return html`<small>${(dayName(dayKey(v)))} · ${(cur + 1).toLocaleString()} / ${order.length.toLocaleString()}</small>
      <div class="lr-cap-text">
      <h2>${(v.name || v.file || '')}</h2>
      <p>${(meta(v))}</p>
      </div>
      <div class="lr-cap-more">${prompt?html`<p class="lr-cap-prompt">${prompt}</p>`:nothing}${models.length?html`<p class="lr-cap-models">${L("쓴 모델","Made with")} · ${models.slice(0,3).map(m=>m.name).join(", ")}${models.length>3?" +"+(models.length-3):""}</p>`:nothing}</div>
      <div class="lr-acts">
      <button type="button" class="is-main" data-lr-act="big">${L('크게 보기', 'Open')}</button>${v.availability === 'missing' ? html`<span class="lr-cap-gone">${L('파일 없음 · 기록만 남음', 'File gone · record only')}</span>` : html`${openEdit ? html`<button type="button" data-lr-act="edit">${L('편집으로', 'Edit')}</button>` : ''}${sendVideo ? html`<button type="button" data-lr-act="send">${L('이어서 만들기', 'Continue in Create')}</button>` : ''}`}<button type="button" class="is-quiet${v.favorite ? ' is-loved' : ''}" data-lr-act="love" aria-label="${L('즐겨찾기', 'Favourite')}">${v.favorite ? '♥' : '♡'}</button>
      </div>`;
}
