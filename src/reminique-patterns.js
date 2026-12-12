import { getLocale } from './i18n.js';
import { topicName, valueName } from './reminique-labels.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
const when=date=>new Date(date+'T12:00:00').toLocaleDateString(getLocale(),{year:'numeric',month:'short',day:'numeric'});
const counts=day=>Object.entries(day.counts).sort((a,b)=>b[1]-a[1])
  .map(([value,n])=>valueName(value)+' '+n.toLocaleString(getLocale())+L('건','')).join('  ·  ');
function summary({recent,earlier}) {
  if (!recent.top) return L('아직 뚜렷한 흐름이 없어요','No clear pattern yet');
  if (earlier.top && earlier.top!==recent.top) return valueName(earlier.top)+' → '+valueName(recent.top);
  return valueName(recent.top)+' · '+recent.count+'/'+recent.days.length+L('일',' days');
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
  async function syncSharing(change=false) {
    if (change && !sharing) return;
    const next=change?{revision:sharing.revision,enabled:!sharing.enabled}:null;
    sharingRequest?.abort();sharingRequest=new AbortController();
    const req=sharingRequest.signal,box=$('.rmp-sharing');
    sharing=null;
    const old=box.querySelector('button');
    const restoreFocus=change || old?.hasAttribute('data-reload-sharing');
    if (old) old.disabled=true;
    try {
      const response=await fetch('/api/reminique/sharing',{signal:req,cache:'no-store',
        ...(next?{method:'PUT',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(next)}:{})});
      if (!response.ok) throw new Error();
      const state=await response.json();
      if (req.aborted) return;
      if (!Number.isSafeInteger(state.revision) || ![state.enabled,state.automatic,state.recording].every(v=>typeof v==='boolean')) throw new Error();
      sharing=state;
      const title=L('외부 AI와 공유 · MCP','Share with external AI via MCP');
      const detail=!state.enabled?L('외부 AI가 새 요약을 받을 수 없어요. 이미 보낸 내용은 대화에 남을 수 있어요.',
          'New summaries are off. Earlier ones may remain in chats.'):
        !state.recording?L('기록을 다시 시작할 때까지 공유도 멈춰요.','Sharing is paused until recording resumes.'):
        !state.automatic?L('시나비크에서 자동 참고를 켜면 공유가 시작돼요.','Sharing waits for automatic references in Synavique.'):
        L('전체 앱 권한이 있는 AI가 요청한 분야의 요약만 읽어요. 숨기거나 자동 참고에서 뺀 항목은 제외해요.',
          'AI with full app access can request summaries by topic. Hidden topics and automatic reference exclusions stay private.');
      if (!old?.hasAttribute('data-sharing'))
        box.innerHTML=`<button type="button" role="switch" data-sharing aria-label="${title}" aria-describedby="rmp-scope">
          ${title}<span aria-hidden="true"></span></button><small id="rmp-scope"></small>`;
      const toggle=box.querySelector('button');
      toggle.setAttribute('aria-checked',String(state.enabled));
      toggle.querySelector('span').textContent=state.enabled?L('켜짐','On'):L('꺼짐','Off');
      box.querySelector('small').textContent=detail;
      toggle.disabled=false;
    } catch {
      if (req.aborted) return;
      box.innerHTML=`<button type="button" data-reload-sharing>${L('외부 AI 공유 설정을 확인하지 못했어요. 다시 읽기','Could not confirm sharing settings. Reload')}</button>`;
    }
    if (restoreFocus && (!document.activeElement || document.activeElement===document.body))
      box.querySelector('button').focus({preventScroll:true});
  }
  function line(part,recent) {
    if (!part.days.length) return '';
    const n=part.days.length;
    const span=recent?L('최근 '+n+'일','Latest '+n):L('이전 '+n+'일','Prior '+n);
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
      ${topic==='pickedImage'||topic==='pickedVideo'?`<p>${L('시나비크에서 ‘이걸로’를 누른 결과만 집계해요. 같은 날 같은 파일은 한 번만 세요.',
        'Only explicit picks in Synavique count, once per file per day.')}</p>`:''}
      ${line(earlier,false)}${line(recent,true)}
      <div class="rmp-evidence" aria-live="polite"><div><time datetime="${date}">${when(date)}</time>
        ${shown?`<button type="button" data-examples aria-expanded="false">${note} ${symbol('next')}</button>`:`<small>${note}</small>`}</div>
        <strong>${esc(counts(day))}</strong>
        <div class="rmp-examples" hidden>${list}</div></div>
      </div>`;
  }
  function paint(focus) {
    const body=$('.rmp-list');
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
    const help=L('기록이 있는 날만 비교해요. 밝은 점은 오른쪽에 적힌 값이 절반을 넘은 날이에요. 과반이 없으면 혼합이에요. 같은 값이 3일 이상, 해당 기간의 절반을 넘는 날에 나타날 때만 흐름으로 보여요.',
      'Only active days count. A day without a majority is mixed. A pattern needs a majority on at least three days and on more than half the days shown for that period.');
    const note=L('한 번에 나온 결과는 한 건으로 묶고, 영상 길이는 초 단위로 반올림해요. 머리색은 캐릭터마다 그날 마지막으로 바꾼 색을 봐요. 숨겨도 원래 기록은 남아요.',
      'Outputs from one run count once. Clip lengths are rounded to seconds. Hair changes count once per character per day, using the last color. Hiding a topic keeps its records.');
    body.innerHTML=detail+(hidden?`<div class="rmp-hidden"><small>${L('숨긴 항목','Hidden topics')}</small>${hidden}</div>`:'')+
      `<details><summary>${L('어떻게 읽나요?','How to read this')}</summary><p>${help} ${note}</p></details>`;
    if (focus) $(focus)?.focus({preventScroll:true});
  }
  function examples(open) {
    const el=$('[data-examples]');
    if (!el) return;
    el.setAttribute('aria-expanded',String(open));
    $('.rmp-examples').hidden=!open;
  }
  function snapshot() {
    return {topic,date,expanded:$('[data-examples]')?.getAttribute('aria-expanded')==='true',scroll:$('.rmp-body').scrollTop};
  }
  async function load(update,restore) {
    request?.abort();request=new AbortController();
    const req=request.signal;
    const state=$('.rmp-state'), body=$('.rmp-body');
    state.textContent=update?L('변경 중…','Updating…'):L('기록을 살펴보는 중…','Reading records…');
    $('.rmp-list').replaceChildren();
    highlight([]);
    try {
      if (update) {
        const result=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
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
      if (restore && date===restore.date && topic===restore.topic) {
        examples(restore.expanded);
        body.scrollTop=restore.scroll;
      }
    } catch {
      if (req.aborted) return;
      data=null;
      state.textContent=L('기록을 모두 확인하지 못했어요.','Some records could not be verified.');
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
      <div class="rmp-state" role="status"></div><div class="rmp-body"><div class="rmp-sharing" aria-live="polite"></div><div class="rmp-list"></div></div>`;
    void syncSharing();
    void load(null,restore);
  }
  panel.addEventListener('click',event=>{
    if (!active) return;
    const el=event.target.closest('button');
    if (!el) return;
    const d=el.dataset;
    if (d.sharing!==undefined || d.reloadSharing!==undefined) { void syncSharing(d.sharing!==undefined);return; }
    if (d.do==='patternsBack') back();
    if (el.hasAttribute('data-try')) void load();
    if (!data) return;
    if (el.hasAttribute('data-examples')) examples(el.getAttribute('aria-expanded')!=='true');
    if (d.topic || d.day) {
      const body=$('.rmp-body');
      const scroll=d.topic?0:body.scrollTop;
      const details=$('details').open;
      if (d.topic) topic=d.topic;
      date=d.day||'';
      paint('[data-day][aria-pressed=true]');
      $('details').open=details;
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
