import { getLocale } from '../shared/i18n.js';
import { styleFields } from '../shared/reminique-style-fields.js';
import { topicName, valueName, reasonLabel } from './reminique-labels.js';
import { relationshipPanel, relationshipAction } from './reminique-relationship.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
function styleEvidence(topic){
  switch(styleFields[topic]?.source){
    case 'edit':return L('저장한 보정본에서 뚜렷하게 바꾼 값만 세요. 미리보기나 기본값은 제외해요.',
      'Only clear adjustments in saved edits count. Previews and default values are excluded.');
    case 'sample':return L('시나비크에서 고른 작품의 감상 표본에서 평균 색을 비교해요. 같은 작품은 마지막으로 고른 날에만 세요.',
      'Uses average colors from available samples of your picks in Synavique. Each file counts only on its latest pick day.');
    case 'prompt':return L('시나비크에서 고른 작품의 제작 지시에서 확인한 특징이에요. 실제 표현이나 선택한 이유는 다를 수 있어요. 같은 작품은 마지막으로 고른 날에만 세요.',
      'Uses production cues for items picked in Synavique. The result and your reasons may differ. Each file counts on its latest pick day only.');
    default:return '';
  }
}
const when=date=>new Date(date+'T12:00:00').toLocaleDateString(getLocale(),{year:'numeric',month:'short',day:'numeric'});
const counts=day=>Object.entries(day.counts).sort((a,b)=>b[1]-a[1])
  .map(([value,n])=>valueName(value)+' '+n.toLocaleString(getLocale())+L('건','')).join('  ·  ');
const setting=topic=>['direction','duration','sound','tempo','imageShape'].includes(topic);
function basisText(day) {
  const labels={direct:L('직접 선택','Direct choice'),project:L('작품 조건','Project'),automatic:L('자동 설정','Automatic'),unknown:L('이유 미확인','Reason unknown')};
  return Object.keys(labels).filter(key=>day.basis?.[key]).map(key=>labels[key]+' '+day.basis[key].toLocaleString(getLocale())+L('건','')).join('  ·  ');
}
function summary({recent,earlier,assessment:a,stated,topic}) {
  if(stated)return L('직접 말한 선호','Stated preference')+' · '+valueName(stated);
  if(a){
    if(a.state==='past')return L('과거 기록','Past activity');
    if(a.state==='thin')return L('최근 근거 부족','Few recent days');
    if(a.state==='changing')return L('변화 지켜보는 중','Watching a change');
    if(a.state==='mixed')return setting(topic)?L('취향 판단 보류','Preference on hold'):L('선택이 엇갈려요','Mixed choices');
    if(a.state==='changed')return valueName(a.previous.top)+' → '+valueName(a.top);
    return (a.state==='steady'?L('꾸준히','Consistent'):L('최근','Recent'))+' · '+valueName(a.top);
  }
  if (!recent.top) return L('아직 뚜렷한 흐름이 없어요','No clear pattern yet');
  if (earlier.top && earlier.top!==recent.top) return valueName(earlier.top)+' → '+valueName(recent.top);
  return valueName(recent.top)+' · '+recent.count+'/'+recent.days.length+L('일',' days');
}

function evidence({assessment:a,stated,topic}){
  if(!a)return '';
  const message=stated?L('직접 말한 취향을 작업 통계보다 먼저 참고해요.','Your stated preference takes precedence over activity.'):
    a.state==='past'?L('최근 30일에 작업이 없어 자동 참고에서 빼 두었어요.','No activity in the last 30 days. Automatic reference is paused.'):
    a.state==='thin'?L('최근 30일 중 '+a.days+'일만 기록돼 있어 더 기다려요.','Only '+a.days+' active days in the last 30. Waiting for more.'):
    a.state==='changing'?L('마지막 두 작업일의 선택이 달라져서 이전 흐름과 새 흐름 모두 잠시 보류해요.','The last two days suggest a change. Both choices are on hold.'):
    a.state==='mixed'&&setting(topic)?L('개인 취향으로 볼 근거가 부족해 자동으로 참고하지 않아요.','Too little personal evidence for automatic use.'):
    a.state==='mixed'?L('참고할 수 있는 선택이 과반에 못 미쳐요.','No clear majority among eligible choices.'):
    L('최근 30일 안의 마지막 '+a.days+'개 작업일 중 '+a.count+'일에 반복됐어요.','Repeated on '+a.count+' of the latest '+a.days+' active days in the past 30.')+
      (a.state==='steady'?L(' 한 달 이상 전에도 같은 흐름이 있었어요.',' The same pattern appeared at least a month earlier.'):'');
  return message+' '+L('마지막 작업 ','Last activity ')+when(a.latest);
}

export function createPatternsPanel({panel,trigger,signal,esc,button,symbol,title,back,highlight}) {
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const url='/api/reminique/patterns?'+new URLSearchParams({timeZone:zone});
  const $=selector=>panel.querySelector(selector);
  let request,active=false,topic='',date='',data,sharingRequest,sharing;
  const label=L('창작 흐름','Creative patterns');
  function hide() {
    if (!active) return;
    active=false;
    request?.abort();data=null;
    sharingRequest?.abort();sharing=null;
    panel.classList.remove('rms-patterns');
    trigger.setAttribute('aria-expanded','false');
    highlight(null);
  }
  async function syncSharing(change='') {
    if (change && !sharing) return;
    const automatic=change==='automatic';
    const next=!change?null:automatic?{...sharing.prefs,enabled:!sharing.prefs.enabled}
      :{revision:sharing.revision,enabled:!sharing.enabled};
    sharingRequest?.abort();sharingRequest=new AbortController();
    const req=sharingRequest.signal,box=$('.rmp-sharing');
    const restore=change || (box.querySelector('[data-reload-sharing]')?'automatic':'');
    sharing=null;
    for(const button of box.querySelectorAll('button')) button.disabled=true;
    const request=async (path,body)=>{
      const response=await fetch('/api/reminique/'+path,{signal:req,cache:'no-store',
        ...(body?{method:'PUT',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)}:{})});
      if (!response.ok) throw new Error();
      return response.json();
    };
    try {
      const auto=await request('reference',automatic?next:null);
      const state=await request('sharing',automatic?null:next);
      if (req.aborted) return;
      if (!Number.isSafeInteger(state.revision) || !Number.isSafeInteger(auto.reference?.revision) ||
          state.automatic!==auto.reference.enabled || ![state.enabled,state.automatic,state.recording].every(v=>typeof v==='boolean')) throw new Error();
      sharing={...state,prefs:auto.reference};
      const detail=!state.recording?L('기록이 멈춰 있어 앱과 외부 AI 모두 새 요약을 받지 않아요.','Recording is paused. No new summaries go to any AI.'):
        !state.automatic?L('앱 전체의 자동 참고와 외부 공유가 멈췄어요.','Automatic references and external sharing are paused across the app.'):
        state.enabled?L('시나비크·홈·필름·만들기와 전체 앱 권한이 있는 외부 AI가 관련 요약만 참고해요. 숨기거나 제외한 항목은 빼요.',
          'Synavique, Home, Film, Create and external AI with full app access can use relevant summaries. Hidden and excluded topics stay out.'):
        L('앱에서 선택한 AI만 관련 요약을 받아요. 구독 AI도 포함돼요. 이미 보낸 요약은 대화에 남을 수 있어요.',
          'Only AI used in the app receives summaries, including subscription AI. Earlier summaries may remain in chats.');
      const rows=[['automatic',L('앱 AI 자동 참고','Automatic AI references'),state.automatic],
        ['sharing',L('외부 AI와 공유 · MCP','Share with external AI via MCP'),state.enabled]];
      if (!box.querySelector('[data-sharing]'))
        box.innerHTML=rows.map(([key,title])=>`<button type="button" role="switch" data-${key} aria-label="${title}" aria-describedby="rmp-scope">
          ${title}<span aria-hidden="true"></span></button>`).join('')+'<small id="rmp-scope"></small>';
      for (const [key,,on] of rows) {
        const toggle=box.querySelector('[data-'+key+']');
        toggle.setAttribute('aria-checked',String(on));
        toggle.querySelector('span').textContent=on?L('켜짐','On'):L('꺼짐','Off');
        toggle.disabled=false;
      }
      box.querySelector('small').textContent=detail;
    } catch {
      if (req.aborted) return;
      box.innerHTML=`<button type="button" data-reload-sharing>${L('AI 참고 설정을 확인하지 못했어요. 다시 읽기','Could not confirm AI settings. Reload')}</button>`;
    }
    if (restore && (!document.activeElement || document.activeElement===document.body))
      (box.querySelector('[data-'+restore+']')||box.querySelector('button')).focus({preventScroll:true});
  }
  function styleList(){
    if(!data.styleCombinations?.length)return '';
    const media={image:L('이미지','Image'),video:L('영상','Video'),audio:L('음악','Music')};
    const sources={grade:L('저장한 보정','Saved edits'),pick:L('고른 작품','Picked work'),soundtrack:L('연결된 곡의 설정','Linked song settings')};
    return `<details class="rmp-help" data-styles><summary>${L('한 작품에서 함께 보인 특징','Patterns in one work')}</summary>
      <p>${L('최근 30일 중 사흘 이상 함께 나타난 특징이에요. 색감은 화면 표본에서, 음악 빠르기와 연출 지시는 제작 설정에서 확인해요. 이 기록만으로 설정을 바꾸지는 않아요.',
        'Seen together on at least three days in the last 30. Colors come from frame samples, tempo and direction cues from production settings. These observations alone never change your settings.')}</p>
      ${data.styleCombinations.map(({kind,source,settings,days})=>`<p>${media[kind]} · ${sources[source]} · ${days}${L('일',' days')}<br>
        <strong>${Object.values(settings).map(v=>esc(valueName(v))).join(' · ')}</strong></p>`).join('')}</details>`;
  }
  function reasonList() {
    if (!data.reasons) return '';
    const {items,enabled,questions}=data.reasons;
    const waiting=questions?.enabled && questions.nextAt>Date.now();
    const timing=waiting?new Date(questions.nextAt).toLocaleString(getLocale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
    const aboutQuestions=!questions?.enabled?L('다시 켜기 전까지 먼저 묻지 않아요.','Reminique will stay quiet until you turn this back on.'):
      !enabled || !data.recording?L('기록과 이유 기억을 켜야 질문할 수 있어요.','Questions require recording and reasons to be on.'):
      waiting?L(timing+'까지는 묻지 않아요.', 'No questions before '+timing+'.'):
      L('자동 참고를 켜면 별은 ‘말 걸기 조절’에 따라, 시나비크는 ‘한 가지 제안’에서 물어요. 시나비크에서 건너뛰면 둘 다 최소 14일간 쉬어요.',
        'With auto on, the star follows Check-in settings and Synavique asks in Suggest one idea. Skipping in Synavique pauses both for at least 14 days.');
    const held=data.items.filter(item=>item.deferred).length;
    const state=!enabled?L('꺼짐','Off'):held?L(held+'개 조건부 참고',held+' limited'):L('최근 30일','Last 30 days');
    const entries=items.map(item=>{
      const {what,why}=reasonLabel(item);
      const time=new Date(item.at).toLocaleDateString(getLocale(),{month:'short',day:'numeric'});
      const effect=!item.topic?L('취향에 영향 없음','No effect on preferences'):
        !enabled?L('반영 안 함','Inactive'):
        item.cause==='corrected'?L('나중에 정정한 내용이라 적용하지 않아요','Superseded by a clarification'):
        item.cause==='personal'?L('작업 통계보다 우선','Takes priority over activity'):
        item.cause==='shorts'?L('쇼츠·릴스 요청에만 참고','Only for Shorts or Reels'):
        L('이 값은 자동 참고 보류','Auto paused for this value');
      return `<li><div><strong>${esc(what)}</strong><button type="button" data-forget="${esc(item.token)}"
        aria-label="${esc(what+' · '+why+' · '+L('이유 잊기','Forget reason'))}">${L('잊기','Forget')}</button></div>
        <span>${esc(why)} · ${esc(time)}</span><small>${effect}</small></li>`;
    }).join('');
    const help=L('자동 참고와 기록을 켜면 시나비크 대화에서 직접 설명한 이유를 30일간 기억해요. 이유를 잊어도 원래 대화는 남아요.',
      'With recording and auto on, reasons you explain in Synavique stay here for 30 days. Forgetting a reason keeps the chat intact.');
    const guide=!enabled?L('다시 켜기 전까지 이유를 기록하거나 적용하지 않아요. 기존 통계는 계속 참고할 수 있어요.',
      'Reasons are off. AI can still use the original trends.'):L('“세로 영상은 안 좋아해”라고 하면 세로만 자동 참고에서 빼요. “세로가 싫은 게 아니라 너무 짧아서 싫었어”라고 정정하면 길이만 빼요.',
      '“I don’t like vertical videos” pauses portrait framing. “The last video was too short” pauses short clips without changing framing.');
    return `<details class="rmp-reasons"><summary>${L('선택 이유','Reasons')}${items.length?' · '+items.length:''}<span>${state}</span></summary>
      <div class="rmp-sharing"><button type="button" data-reasons role="switch" aria-checked="${enabled}" aria-describedby="rmp-about-reasons">
      ${L('이유 기억하고 반영하기','Remember and apply reasons')}<span aria-hidden="true">${enabled?L('켜짐','On'):L('꺼짐','Off')}</span></button>
      <small id="rmp-about-reasons">${help}</small>
      ${questions?`<button type="button" data-asking role="switch" aria-checked="${questions.enabled}" aria-describedby="rmp-about-asking">
        ${L('가끔 이유 묻기','Occasional questions')}<span aria-hidden="true">${questions.enabled?L('켜짐','On'):L('꺼짐','Off')}</span></button>
        <small id="rmp-about-asking">${esc(aboutQuestions)}</small>`:''}</div>
      ${entries?`<ol>${entries}</ol>`:''}<p>${guide}</p></details>`;
  }
  function line(part,recent) {
    if (!part.days.length) return '';
    const n=part.days.length;
    const span=recent?L('마지막 '+n+'개 작업일','Last '+n+' active days'):L('이전 '+n+'개 작업일','Prior '+n+' active days');
    const top=part.top?esc(valueName(part.top))+' · '+part.count+'/'+n:L('뚜렷한 흐름 없음','No clear pattern');
    const days=part.days.map(day=>{
      const tip=esc(when(day.date)+' · '+counts(day));
      const state=!day.value?'mixed':day.value===part.top?'lead':'other';
      return `<button type="button" class="rmp-${state}" data-day="${day.date}"
        aria-pressed="${day.date===date}" aria-label="${tip}" title="${tip}"><span></span></button>`;
    }).join('');
    return `<div class="rmp-line${recent?' is-recent':''}"><div><span>${span}</span>${top}</div>
      <div class="rmp-stars">${days}</div></div>`;
  }
  function selected(item) {
    const {earlier,recent}=item;
    const sourceNote=styleEvidence(topic);
    const days=[...earlier.days,...recent.days];
    const day=days.find(d=>d.date===date)||days.at(-1);
    date=day.date;
    const examples=highlight(day.points);
    const shown=examples.length;
    const full=Object.values(day.counts).reduce((sum,n)=>sum+n,0);
    const note=shown===full?L('지도에 '+shown+'개 표시','Showing '+shown+' on the map'):
      L('전체 '+full+'건 중 지도에 '+shown+'개 표시','Showing '+shown+' of '+full+' on the map');
    const list=examples.map(({point,value})=>`<button type="button" data-point="${point.index}">
      <span>${esc(title(point))}</span><small>${esc(valueName(value))}</small>${symbol('next')}</button>`).join('');
    return `<div class="rmp-focus">
      <div class="rmp-topic">${topicName(topic)}<button type="button" data-mute="${topic}">${L('이 항목 숨기기','Hide topic')}</button></div>
      <h3>${esc(summary(item))}</h3>
      ${item.assessment?`<p class="rmp-deferred" data-evidence="${esc(item.assessment.state)}">${esc(evidence(item))}</p>`:''}
      ${item.deferred?`<p class="rmp-deferred">${item.deferred==='shorts'?L('최근 값은 쇼츠·릴스를 만들 때만 자동으로 참고해요.','Auto uses the latest value only for Shorts or Reels.'):
        item.deferred==='avoid'?L('선호하지 않는다고 말한 값은 자동 참고에서 빼요. 다른 값으로 바꿔서 추측하지 않아요.','Auto skips the value you said you dislike. No alternative is assumed.'):
        item.deferred==='mismatch'?L('지난 영상에서 아쉬웠던 길이는 자동 참고에서 잠시 빼요. 다른 길이는 직접 정할 수 있어요.','Auto skips the length that did not work last time. You can still choose any length.'):
        L('특정 작업을 위한 선택이라 최근 값은 자동으로 참고하지 않아요.','This choice was for a specific task. Auto skips the latest value.')}</p>`:''}
      ${topic==='pickedImage'||topic==='pickedVideo'?`<p>${L('시나비크에서 ‘이걸로’를 누른 결과만 집계해요. 같은 날 같은 파일은 한 번만 세요.',
        'Only explicit picks in Synavique count, once per file per day.')}</p>`:''}
      ${sourceNote?`<p>${esc(sourceNote)} ${L('이 항목은 외부 MCP로 공유하지 않아요.','This topic stays out of external MCP summaries.')}</p>`:''}
      ${setting(topic)?`<p class="rmp-deferred">${L('아래는 실제 작업 기록이에요. 작품 조건과 자동 설정은 취향으로 세지 않아요. 이유가 확인되지 않은 설정은 최소 3일, 작업일의 3분의 2 이상에서 반복될 때만 참고해요.',
        'The timeline shows activity. Project and automatic settings cannot vote for a preference. Other settings need at least 3 days and two thirds of active days.')}</p>`:''}
      ${line(earlier,false)}${line(recent,true)}
      <div class="rmp-evidence" aria-live="polite"><div><time datetime="${date}">${when(date)}</time>
        ${shown?`<button type="button" data-examples aria-expanded="false">${note} ${symbol('next')}</button>`:`<small>${note}</small>`}</div>
        <strong>${esc(counts(day))}</strong>
        ${day.basis?`<div>${esc(basisText(day))}</div>`:''}
        <div class="rmp-examples" hidden>${list}</div></div>
      </div>`;
  }
  function paint(focus) {
    const body=$('.rmp-list');
    const expanded=$('.rmp-reasons')?.open;
    const styles=$('[data-styles]')?.open;
    const relationship=$('.rmr')?.open;
    const current=data.items.find(item=>item.topic===topic)||data.items[0];
    const hidden=data.hidden.map(key=>`<button type="button" data-restore="${key}">${topicName(key)}<span>${L('다시 보기','Restore')}</span></button>`).join('');
    const paused=!data.recording?L('자동 기록이 멈춰 있어요. 기존 기록만 살펴봐요.','Recording paused. Using existing records.'):'';
    $('.rmp-state').textContent=paused;
    let detail='';
    if (current) {
      topic=current.topic;
      detail=selected(current);
      detail+=data.items.filter(x=>x!==current).map(x=>`<button type="button" class="rmp-option" data-topic="${x.topic}">
        <span>${topicName(x.topic)}</span><strong>${esc(summary(x))}</strong>${symbol('next')}</button>`).join('');
    } else {
      highlight([]);
      const text=data.hidden.length?L('지금 표시할 다른 흐름이 없어요.','No other patterns to show yet.'):
        L('같은 항목이 서로 다른 3일에 기록되면 여기에 보여요.','Patterns appear after three separate days with the same kind of record.');
      detail=`<p>${text}</p>`;
    }
    const help=L('점은 날짜와 상관없이 마지막 14개 작업일까지 보여요. 자동 참고는 최근 30일 안의 마지막 7개 작업일 중 같은 선택이 최소 3일, 과반일 때만 해요. 마지막 이틀에 다른 선택이 반복되면 잠시 보류해요. 직접 말한 선호는 30일 동안 통계보다 우선하며 외부 MCP에 보내지 않아요.',
      'Dots show up to 14 active days. Auto uses the last 7 active days within 30 days, requiring a majority on at least 3 days. Two recent days pointing elsewhere pause it. Stated preferences take priority for 30 days and stay out of external MCP responses.');
    const note=L('확인된 시험 결과는 집계에서 빼요. 한 번에 나온 결과는 한 건으로 묶고, 영상 길이는 초 단위로 반올림해요. 머리색은 캐릭터마다 그날 마지막으로 바꾼 색을 봐요. 숨겨도 원래 기록은 남아요.',
      'Verified tests are excluded. Outputs from one run count once. Clip lengths are rounded to seconds. Hair changes count once per character per day, using the last color. Hiding a topic keeps its records.');
    body.innerHTML=relationshipPanel(data,esc)+reasonList()+detail+styleList()+(hidden?`<div class="rmp-hidden"><small>${L('숨긴 항목','Hidden topics')}</small>${hidden}</div>`:'')+
      `<details class="rmp-help" data-help><summary>${L('어떻게 읽나요?','How to read this')}</summary><p>${help} ${note}</p></details>`;
    if (styles && $('[data-styles]')) $('[data-styles]').open=true;
    if (expanded && $('.rmp-reasons')) $('.rmp-reasons').open=true;
    if (relationship && $('.rmr')) $('.rmr').open=true;
    if (focus) $(focus)?.focus({preventScroll:true});
  }
  function examples(open) {
    const el=$('[data-examples]');
    if (!el) return;
    el.setAttribute('aria-expanded',String(open));
    $('.rmp-examples').hidden=!open;
  }
  function snapshot() {
    return {topic,date,expanded:$('[data-examples]')?.getAttribute('aria-expanded')==='true',scroll:$('.rmp-body').scrollTop,
      styles:$('[data-styles]')?.open,reasons:$('.rmp-reasons')?.open,relationship:$('.rmr')?.open};
  }
  async function load(update,restore) {
    request?.abort();request=new AbortController();
    const req=request.signal;
    const state=$('.rmp-state'), body=$('.rmp-body');
    const reasons=update && ('forget' in update || 'enabled' in update || 'asking' in update);
    const relation=update && ['adaptive','quietToday','resetReactions'].find(key=>Object.hasOwn(update,key));
    state.textContent=update?L('변경 중…','Updating…'):L('기록을 살펴보는 중…','Reading records…');
    $('.rmp-list').replaceChildren();
    highlight([]);
    try {
      if (update) {
        const target=relation?'/api/reminique/relationship':reasons?'/api/reminique/reasons':url;
        const result=await fetch(target,{method:'PUT',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
          body:JSON.stringify(update),signal:req});
        if (!result.ok) throw new Error();
      }
      if (req.aborted) return;
      const response=await fetch(url,{signal:req,cache:'no-store'});
      if (!response.ok) throw new Error();
      const next=await response.json();
      if (req.aborted) return;
      if (next.partial || next.incomplete) throw new Error();
      data=next;
      paint();
      if (restore?.styles && $('[data-styles]')) $('[data-styles]').open=true;
      if (restore?.reasons && $('.rmp-reasons')) $('.rmp-reasons').open=true;
      if (restore?.relationship && $('.rmr')) $('.rmr').open=true;
      if (relation) $(relation==='resetReactions'?'[data-reset-reactions]':'[data-relation="'+relation+'"]')?.focus({preventScroll:true});
      if (reasons) $('asking' in update?'[data-asking]':'[data-reasons]')?.focus({preventScroll:true});
      if (restore && date===restore.date && topic===restore.topic) {
        examples(restore.expanded);
        body.scrollTop=restore.scroll;
      }
    } catch {
      if (req.aborted) return;
      data=null;
      state.textContent=relation?L('반응 기록이 바뀌었거나 저장을 확인하지 못했어요.','Reactions changed or the update could not be confirmed.'):
        reasons?L('선택 이유가 바뀌었거나 저장을 확인하지 못했어요.','Reasons changed or the update could not be confirmed.'):
        L('기록을 모두 확인하지 못했어요.','Some records could not be verified.');
      $('.rmp-list').innerHTML=`<button class="rmp-retry" type="button" data-try>${L('다시 확인','Retry')}</button>`;
    }
  }
  function open(restore) {
    active=true;topic=restore?.topic||'';date=restore?.date||'';
    panel.hidden=false;
    panel.classList.add('rms-patterns');
    trigger.setAttribute('aria-expanded','true');
    panel.innerHTML=`<div class="rms-head"><h2>${symbol('patterns')}${label}</h2>
        ${button('patternsBack',L('닫기','Close'),'close')}</div>
      <small class="rmp-hint">${L('점을 누르면 그날의 결과가 빛나요.','Pick an active day to light up its results.')}</small>
      <div class="rmp-state" role="status"></div><div class="rmp-body"><div class="rmp-sharing" aria-live="polite"></div>
      <button type="button" class="rmc-call" data-call-companion>✦　${L('레미니크 부르기','Call Reminique')}</button><div class="rmp-list"></div></div>`;
    void syncSharing();
    void load(null,restore);
  }
  panel.addEventListener('click',event=>{
    if (!active) return;
    const el=event.target.closest('button');
    if (!el) return;
    const d=el.dataset;
    if (d.callCompanion!==undefined) { window.dispatchEvent(new Event('awiw:call-companion'));return; }
    if (d.automatic!==undefined) { void syncSharing('automatic');return; }
    if (d.sharing!==undefined || d.reloadSharing!==undefined) { void syncSharing(d.sharing!==undefined?'sharing':'');return; }
    if (d.do==='patternsBack') back();
    if (el.hasAttribute('data-try')) void load();
    if (!data) return;
    if (relationshipAction(panel,el,data.reasons?.relationship,update=>void load(update,snapshot()))) return;
    if (d.asking!==undefined && data.reasons?.questions) {
      const {revision,enabled}=data.reasons.questions;
      void load({revision,asking:!enabled},snapshot());
      return;
    }
    if (data.reasons && (d.reasons!==undefined || d.forget)) {
      const {revision,enabled}=data.reasons;
      void load(d.forget?{revision,forget:d.forget}:{revision,enabled:!enabled},snapshot());
      return;
    }
    if (el.hasAttribute('data-examples')) examples(el.getAttribute('aria-expanded')!=='true');
    if (d.topic || d.day) {
      const body=$('.rmp-body');
      const scroll=d.topic?0:body.scrollTop;
      const details=$('[data-help]').open;
      if (d.topic) topic=d.topic;
      date=d.day||'';
      paint('[data-day][aria-pressed=true]');
      $('[data-help]').open=details;
      body.scrollTop=scroll;
    } else if (d.mute || d.restore) {
      topic=d.restore||'';date='';
      void load({topic:d.mute||d.restore,hidden:!!d.mute});
    }
  },{signal});
  signal.addEventListener('abort',hide,{once:true});
  return {open,hide,snapshot,get active(){return active;},refresh(){
    if (!active) return;
    if (sharing) void syncSharing();
    void load(null,snapshot());
  }};
}
