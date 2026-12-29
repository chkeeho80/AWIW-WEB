import {html,nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {guard} from 'lit/directives/guard.js';
import {unsafeHTML} from 'lit/directives/unsafe-html.js';
import {enKo as tr,getLocale} from '../../../shared/i18n.js';
import {escapeHtml} from '../../../shared/html-escape.js';
import {synaviqueProviderName as name} from '../../../shared/synavique-provider-ids.js';
import {attachmentMediaURL} from '../../../shared/synavique-materials-ui.js';
import {renderSynaviqueMarkdown} from './markdown.js';
import {creativeReceipt} from './reference.js';
import {handoffReceipt} from './work.js';
import {day} from './providers.js';

export const short=(value,n)=>{const text=String(value||'').trim().replace(/\s+/g,' ');return text.length>n?text.slice(0,n)+'…':text};
const button=(act,text,action,cls='syt-word',id=nothing)=>html`<button type="button" class=${cls} data-act=${act} data-id=${id} @click=${action}>${text}</button>`;
function confirm(s,id){
  return html`${button(id==='all'?'empty-bin':'purge-room',id==='all'?tr('Delete all','모두 지우기'):tr('Delete','지우기'),()=>s.manage('purge',id),'syt-word syt-danger',id)}
    ${button('unsure',tr('Cancel','취소'),()=>s.confirm(''))}`;
}
export function past(s){
  const {rooms,trash}=s;
  return html`<h2>${tr('Earlier talks','이전 이야기')}</h2>
    ${button('new','+ '+tr('New talk','새 이야기'),()=>s.fresh(),'syt-new')}
    ${rooms.length?repeat(rooms,r=>r.id,r=>html`<div class="syt-pt" ?data-now=${r.id===s.id}>
      <button data-act="open-room" data-id=${r.id} @click=${()=>s.open(r.id)}><b>${r.title}</b><small>${day(r.updatedAt)}${r.running?tr(' · answering',' · 답하는 중'):''}</small></button>
      ${button('trash-room',tr('Remove','지우기'),()=>s.manage('remove',r.id),'syt-word',r.id)}</div>`):html`<p class="syt-note">${tr('No earlier talks yet.','아직 이전 이야기가 없어요.')}</p>`}
    ${trash.length?html`<div class="syt-bin" ?data-open=${s.bin}>
      <button class="syt-bin-head" data-act="bin" ?data-open=${s.bin} @click=${()=>{s.bin=!s.bin;s.confirm('')}}>${tr('Trash','휴지통')} <i>${trash.length}</i></button>
      ${s.bin?html`<p class="syt-note">${tr('Permanently deleting a talk leaves its library assets intact.','완전히 지우기 전까지 여기에 남아 있어요. 라이브러리에 저장된 그림·영상은 지워지지 않아요.')}</p>
      ${trash.map(r=>html`<div class="syt-pt syt-gone" ?data-sure=${s.sure===r.id}><span><b>${r.title}</b><small>${tr('removed','지운 날')} ${day(r.deletedAt||r.updatedAt)}</small></span>
        ${s.sure===r.id?html`<em>${tr('Cannot be brought back.','되살릴 수 없어요.')}</em>${confirm(s,r.id)}`:html`${button('restore-room',tr('Bring back','되살리기'),()=>s.manage('restore',r.id),'syt-word',r.id)}${button('sure',tr('Delete for good','완전히 지우기'),()=>s.confirm(r.id),'syt-word',r.id)}`}</div>`)}
      ${s.sure==='all'?html`<p class="syt-bin-sure">${tr('Permanently delete all '+trash.length+' talks?',trash.length+'개를 모두 완전히 지울까요? 되살릴 수 없어요.')} ${confirm(s,'all')}</p>`:html`<p class="syt-bin-all">${button('sure',tr('Empty the trash','휴지통 비우기'),()=>s.confirm('all'),'syt-word','all')}</p>`}`:nothing}</div>`:nothing}`;
}

function permission(item){
  const tool=item.toolName||item.detail||item.title||'';
  const action=[
    [/awiw_app_discover/,tr('Explore AWIW features','AWIW 기능 찾기')],
    [/awiw_app_describe/,tr('Read the instructions','기능 사용법 확인')],
    [/awiw_app_read/,tr('Read AWIW data','AWIW 자료 읽기')],
    [/awiw_show_media|awiw_media_chunk/,tr('Show media in this chat','결과물 보여 주기')],
    [/awiw_app_owner_request/,tr('Request owner approval','사용자 직접 확인')],
    [/awiw_app_action/,tr('Perform an action in AWIW','AWIW 작업 실행')],
  ].find(([pattern])=>pattern.test(tool));
  return name(item.provider)+' · '+(action?.[1]||item.title||tr('Confirm request','요청 확인'));
}
function ask(s,item){
  const question=item.kind==='question',values=s.answers.get(item.id)||new Map();
  const set=(id,value)=>{values.set(id,value);s.answers.set(item.id,values)};
  return html`<div class="syt-ask" data-ask=${item.id} ?inert=${s.waiting.has(item.id)}>
    <b>${question?item.title||tr('The AI is asking','AI가 물어봐요'):permission(item)}</b>
    ${question?item.questions.map(q=>html`<div class="prompt-question" role="group" aria-label=${q.question||q.header}>
      <span>${q.question||q.header}</span>
      <span class="syt-opts">${(q.options||[]).map(o=>html`<button type="button" data-act="option" data-q=${q.id} title=${o.description||''}
        aria-pressed=${values.get(q.id)===o.label} @click=${()=>{set(q.id,o.label);s.update()}}>${o.label}</button>`)}</span>
      ${q.allowFreeText===false?nothing:html`<input data-q=${q.id} autocomplete="off" aria-label=${q.question||q.header} maxlength="4000"
        .value=${values.get(q.id)||''} placeholder=${tr('Type an answer','답을 적어 주세요')} @input=${e=>set(q.id,e.target.value)}>`}</div>`):
      item.detail&&!/^mcp__/.test(item.detail)?html`<p>${short(item.detail,300)}</p>`:nothing}
    <span class="syt-ask-acts">${question?button('answer',tr('Send answer','답 보내기'),()=>s.respond(item,'answer'),'syt-go'):
      button('allow',tr('Allow once','이번만 허용'),()=>s.respond(item,'allow'),'syt-go')}
      ${button('deny',question?tr('Skip','건너뛰기'):tr('Refuse','거절'),()=>s.respond(item,'deny'))}
      ${question?nothing:button('rules',tr('Change how it asks','묻는 방식 바꾸기'),()=>s.panel('links',true))}</span></div>`;
}

function reason({provider,execution}){
  const {code,message}=execution?.failure||{},ai=name(provider);
  return code==='RATE_LIMITED'?tr(ai+' reached its usage limit.',ai+' 사용 한도가 찼어요.'):
    code==='AUTH_REQUIRED'?tr(ai+' is signed out.',ai+' 로그인이 풀렸어요.'):
    code==='TIMEOUT'?tr(ai+' stopped answering.',ai+(provider==='grok'?'이':'가')+' 답이 없어 멈췄어요.'):message||tr('The answer failed.','답변에 실패했어요.');
}
function message(s,m,previous,position){
  const origin=s.anchor===m.id?' syt-origin':'';
  if(m.role==='system')return html`<p class="syt-note${origin}" data-id=${m.id}>${short(m.content,200)}</p>`;
  if(m.role==='user')return html`<div class="syt-say syt-me${origin}" data-id=${m.id}>${m.content}${m.attachments?.length?html`<div class="syt-atts">${m.attachments.map(a=>{
    const url=attachmentMediaURL(a.previewUrl);
    return html`<span class="syt-att">${url&&a.kind!=='text'?html`<img src=${url} alt="">`:nothing}${short(a.name,24)}</span>`;
  })}</div>`:nothing}</div>`;
  const status=m.status==='error'?html`<p class="syt-bad">${reason(m)}</p>`:
    m.status==='cancelled'?html`<p class="syt-note">${tr('Stopped.','멈췄어요.')}</p>`:nothing;
  if(!m.content&&position===undefined&&status===nothing&&m.status!=='streaming')return nothing;
  return html`<div data-id=${m.id} class="syt-say syt-them${origin}${s.current?.messageId===m.id&&(s.selected||s.results.length>1)?' syt-lit':''}${m.status==='streaming'?' syt-streaming':''}">
    ${previous?.provider===m.provider?nothing:html`<small>${name(m.provider)}</small>`}
    <div class="syt-md">${guard([m.content,getLocale()],()=>unsafeHTML(renderSynaviqueMarkdown(m.content||'',{
      copyLabel:tr('Copy code','코드 복사'),codeLabel:tr('Code','코드'),tableLabel:tr('Table','표'),imageLabel:tr('Image','이미지')} ).html))}</div>${status}
    ${unsafeHTML(handoffReceipt(m.execution?.context,escapeHtml))}${unsafeHTML(creativeReceipt(m.execution?.context,escapeHtml))}
    ${position!==undefined&&s.results.length>1?button('goto',tr('See result '+(position+1),(position+1)+'번째 결과 보기'),()=>s.goto(m.id),'syt-ref'):nothing}
  </div>`;
}
/** The AI has gone quiet, or could not answer: another one can, and the person says so. */
function quiet(s,last){
  const row=s.running?.quiet,failed=!s.running&&last?.role==='assistant'&&last.status==='error'&&last.execution?.failure?.handover;
  if(s.anchor||!row&&!failed)return nothing;
  const from=row?.provider||last.provider,next=row?row.next:s.providers.after(from);
  if(!row&&!next)return nothing;
  const minutes=row?Math.max(1,Math.floor((Date.now()-Date.parse(row.since))/60000)):0;
  return html`<div class="syt-ask" data-quiet ?inert=${s.stopping}>
    ${row?html`<b>${tr(name(from)+' has been quiet for '+minutes+' min.',name(from)+(from==='grok'?'이 ':'가 ')+minutes+'분째 조용해요.')}</b>`:nothing}
    <span class="syt-ask-acts">${next?button('hand',tr('Hand it to '+name(next),name(next)+'에게 맡기기'),()=>s.hand(next),'syt-go'):nothing}
      ${row?button('wait',tr('Keep waiting','더 기다리기'),()=>s.wait()):nothing}</span></div>`;
}
export function conversation(s){
  const timeline=s.timeline,list=timeline?.messages||[],positions=new Map(s.results.map((v,i)=>[v.messageId,i]));
  return html`${s.unavailable?html`<p class="syt-note">${tr('This talk cannot be opened.','이 대화를 열 수 없어요.')} ${button('new',tr('New talk','새 이야기'),()=>s.fresh())}</p>`:nothing}
    ${s.anchor?html`<button data-latest @click=${()=>s.open(s.id,true)}>${tr('Go to latest messages','최근 대화로 이동')}</button>`:nothing}
    ${timeline?.page.hasMoreBefore?html`<button class="syt-word earlier" ?disabled=${timeline.olderPending} @click=${()=>timeline.older()}>${tr('Earlier messages','이전 대화 더 보기')}</button>`:nothing}
    ${repeat(list,m=>m.id,(m,i)=>message(s,m,list[i-1],positions.get(m.id)))}
    ${repeat(s.anchor?[]:s.running?.interactions||[],v=>v.runId+'/'+v.id,item=>ask(s,item))}${quiet(s,list.at(-1))}`;
}
