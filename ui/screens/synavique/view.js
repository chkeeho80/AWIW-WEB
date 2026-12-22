import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {styleMap} from 'lit/directives/style-map.js';
import {enKo as tr} from '../../../shared/i18n.js';
import {synaviqueProviderName as name} from '../../../shared/synavique-provider-ids.js';
import {attachmentAccept} from '../../../shared/synavique-materials-ui.js';
import {thumbnail} from '../../data/reminique.js';
import {conversation,past,short} from './chat.js';
import {stage} from './stage.js';

function header(s){
  const title=s.room?.title||s.draft.seed?.name||tr('New talk','새 이야기');
  async function rename(){
    if(!s.room)return;
    s.renaming=true;s.update();
    await s.element.updateComplete;
    const input=s.find('.syt-rename');
    input.value=title;input.focus();input.select();
  }
  return html`<div class="syt-hub" ?inert=${s.big}><div class="syt-hub-left">
    <button class="syt-title" data-act="rename" ?hidden=${s.renaming} ?data-plain=${!s.room}
      title=${s.room?tr('Rename this talk','이 이야기 이름 바꾸기'):''} @click=${rename}>${title}</button>
    <input class="syt-rename" maxlength="120" ?hidden=${!s.renaming} @blur=${e=>s.rename(e.target.value)}
      @keydown=${e=>{if(!e.isComposing&&e.key==='Enter'){e.preventDefault();s.rename(e.target.value)}}}>
    <button class="syt-word" data-act="past" @click=${()=>s.panel('past')}>${tr('Earlier talks','이전 이야기')}${s.rooms.length?' '+s.rooms.length:''}</button>
  </div><button class="syt-names" data-act="links" aria-label=${tr('Connected AIs','연결된 AI 보기')} @click=${()=>s.panel('links')}>${s.providers.names()}</button></div>`;
}

function welcome(s){
  return html`<div class="syt-hello"><h1>${tr('What shall we keep making?','무엇을 이어서 만들까요?')}</h1>
    <p>${tr('Start with words, or pick up something you made and carry on.','말로 시작하거나, 만들어 둔 것을 집어 들고 이어 가세요.')}</p></div>
    <div class="syt-recent-label" ?hidden=${!s.recent.length}>${tr('Recently made','최근에 만든 것')}</div>
    <div class="syt-recent" ?inert=${s.view!=='empty'||!s.ready}>${s.recent.map(v=>html`<button class="syt-rc"
      data-act="pick-up" data-id=${v.id} @click=${()=>s.fresh(v)}><img src=${thumbnail(v.id)} alt=${v.name||''} loading="lazy">
      <span>${tr('Carry on with this','이어서 다듬기')}</span></button>`)}</div>`;
}

function composer(s){
  const draft=s.draft,ai=s.providers,disabled=!s.canAttach;
  const hint=s.choosing&&s.rejecting?tr('Say what is wrong with them','어떤 점이 아닌지 말해 주세요'):
    s.choosing?tr('Choose one, or say what to change','고르거나, 어떻게 바꿀지 말해 주세요'):
    s.view==='empty'?tr('Say what you want to make','만들고 싶은 것을 말해 보세요'):tr('e.g. darker, light only in the middle','예: 더 어둡게, 조명은 가운데만');
  return html`<form class="syt-composer" ?inert=${s.big} @submit=${e=>{e.preventDefault();void s.send()}}>
    <div class="syt-chips">${draft.items.map((v,i)=>html`<span class="syt-chip">
      ${v.thumb?html`<img src=${v.thumb} alt="">`:nothing}<span title=${v.name||''}>${short(v.name,22)}</span>${v.progress!=null&&v.progress<1?' · '+Math.round(v.progress*100)+'%':''}
      <button type="button" data-act="unstage" ?disabled=${disabled} data-i=${i} aria-label=${tr('Remove','빼기')}
        @click=${()=>{draft.remove(i);s.update();s.focusInput()}}>×</button></span>`)}</div>
    <div class="syt-field"><textarea rows="1" data-ref="input" autocomplete="off" aria-label=${hint} placeholder=${hint}
      .value=${live(draft.text)} ?disabled=${!s.ready} @input=${e=>{draft.change(e.target.value);s.grow()}}
      @keydown=${e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();void s.send()}}}></textarea>
      <button class="syt-send" type=${s.busy?'button':'submit'} ?data-stop=${s.busy} data-act=${s.busy?'stop':'send'}
        ?disabled=${!s.ready||s.stopping||s.busy&&!s.running&&draft.submitted||ai.saving}
        @click=${s.busy?e=>{if(e.detail<2)void s.stop()}:nothing}>${s.busy?tr('Stop','멈춤'):tr('Send','보내기')}</button></div>
    <div class="syt-under">
      <button type="button" class="syt-says" data-act="links" @click=${()=>s.panel('links')}><b>${name(ai.id)}</b>${!ai.info(ai.id)?' · '+ai.unchecked+' ▾':ai.ready(ai.id)?tr(' answers ▾','가 답해요 ▾'):tr(' needs login ▾',' 로그인이 필요해요 ▾')}</button>
      <button type="button" class="syt-says" data-act="rules" @click=${()=>s.panel('links',true)}>${tr('Permission: ','허용: ')}<b>${ai.approval}</b> ▾</button>
      <button type="button" class="syt-memory" data-act="reminique" aria-haspopup="dialog" @click=${()=>s.reference.open()}></button>
      <button type="button" class="syt-work" data-act="work" aria-haspopup="dialog" @click=${()=>s.work.open()}></button>
      <button type="button" class="syt-word" data-act="assets" ?disabled=${disabled}
        @click=${()=>{s.picking=s.scope;s.picker.openAssets()}}>${tr('From assets','자산에서')}</button>
      <button type="button" class="syt-word" data-act="file" ?disabled=${disabled}
        @click=${()=>{s.picking=s.scope;s.find('[type=file]').click()}}>${tr('Attach a file','파일 붙이기')}</button>
      <input type="file" hidden multiple data-ref="file" accept=${attachmentAccept}
        @change=${e=>{if(s.scope===s.picking)for(const file of e.target.files)s.add({file,name:file.name});e.target.value=''}}>
    </div></form>`;
}

export function view(s){
  const item=s.choosing?.items[s.centre]||s.current?.chosen;
  const image=item?.thumb||(s.recent.length?thumbnail(s.recent[0].id):'');
  return html`<div class="syt" data-view=${s.view} data-sheet=${s.sheet} ?data-big=${s.big} ?data-result=${!!item}>
    <div class="syt-glow" style=${styleMap({backgroundImage:image?'url("'+image+'")':''})}></div><div class="syt-veil"></div>
    ${header(s)}${welcome(s)}
    <section class="syt-talk" data-ref="talk" aria-live="polite" ?inert=${s.view!=='talk'||s.big}
      @scroll=${e=>{if(e.target.scrollTop<32&&s.ready&&s.view==='talk'&&!s.anchor)void s.timeline?.older()}}>${conversation(s)}</section>
    ${stage(s)}${composer(s)}
    <div class="syt-shade" data-act="close" @click=${()=>s.panel('')}></div>
    <aside class="syt-past" ?inert=${s.sheet!=='past'}>${past(s)}</aside>
    <section class="syt-sheet" role="dialog" aria-label=${tr('Connected AIs','연결된 AI')} ?inert=${s.sheet!=='links'}>${s.providers.panel()}</section>
    <div class="picker" hidden></div>
  </div>`;
}
