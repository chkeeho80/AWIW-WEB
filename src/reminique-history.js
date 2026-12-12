import { getLocale } from './i18n.js';
import { term } from './reminique.js';
import { tones } from './reminique-layout.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
const colors={
  black:['검은색','Black'],darkBrown:['짙은 갈색','Dark brown'],brown:['갈색','Brown'],blonde:['금색','Blonde'],
  red:['붉은색','Red'],gray:['회색','Gray'],silver:['은색','Silver'],
};
const swatches={black:'#0a0c11',darkBrown:'#4e332b',brown:'#a26947',blonde:'#edd29a',red:'#bd4953',gray:'#92949b',silver:'#d8e0ec'};
const color=value=>`<span class="rms-hair" style="--shade:${swatches[value]}">${L(...colors[value])}</span>`;
const roles=value=>value.split(',').map(term).join(' · ');
export function description({action,was,now}) {
  switch(action) {
    case 'created':return L('작업을 만들었어요','Work created');
    case 'restored':return L('작업을 복구했어요','Work restored');
    case 'renamed':return L('이름을 바꿨어요','Name changed');
    case 'hair':return L('머리색','Hair color')+' · '+color(was)+' → '+color(now);
    case 'appearance':return L('외형을 바꿨어요','Appearance changed');
    case 'added':return roles(now)+L(' 자료를 연결했어요',' linked');
    case 'removed':return roles(was)+L(' 연결을 풀었어요',' unlinked');
    case 'role':return roles(was)+' → '+roles(now);
    case 'indexed':return L('라이브러리에 등록했어요','Added to Library');
    case 'saved':return L('결과를 저장했어요','Output saved');
    case 'film':return L('필름 카드에 결과가 생겼어요','Film card rendered');
    case 'attached':return L('대화에 자료를 첨부했어요','Attached to a chat');
    case 'preview':return L('AI가 자료를 보여줬어요','Shown by AI');
    default:return L('작업을 수정했어요','Work edited');
  }
}

export function createHistoryPanel({panel,trigger,signal,esc,button,symbol,category,title,follow,back}) {
  const url='/api/reminique/history';
  let request,subject,active=false,items=[],next,recording=true;
  const label=L('경험 기록','History');
  const $=selector=>panel.querySelector(selector);
  function hide() {
    active=false;
    request?.abort();
    panel.classList.remove('rms-history');
    trigger.setAttribute('aria-expanded','false');
  }
  function line(item,index) {
    const {point,at,prior,asset}=item;
    const time=new Date(at).toLocaleTimeString(getLocale(),{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
    const badge=prior?`<em>${L('기존 기록','Earlier record')}</em>`:'';
    const origin=point.kind==='work'?term(point.type):category(point);
    const link=follow(point,asset,true);
    const jump=point.kind==='talk'?`#synavique/chat?${esc(new URLSearchParams({room:point.id.slice(2),message:point.message}).toString())}`:'';
    const tag=jump?'a':link?'button':'div';
    const attrs=jump?`href="${jump}"`:link?`type="button" data-event-index="${index}"`:'';
    return `<${tag} class="rms-event" ${attrs} style="--light:${tones[point.kind]}">
      <i></i><span><small>${time} · ${origin}${badge}</small>
      <strong>${esc(title(point))}</strong>${item.action==='hair'?description(item):esc(description(item))}
      ${asset?`<small>${esc(title(asset))}</small>`:''}</span>${jump?symbol('open'):link?symbol('next'):''}
    </${tag}>`;
  }
  function paint() {
    let day='',html='';
    items.forEach((item,index)=>{
      const stamp=new Date(item.at).toLocaleDateString(getLocale(),{year:'numeric',month:'long',day:'numeric'});
      if (day!==stamp) {day=stamp;html+=`<h3>${day}</h3>`;}
      html+=line(item,index);
    });
    const more=next?`<button type="button" data-log="more">${L('이전 기록 보기','Earlier entries')}</button>`:'';
    const scroll=$('.rms-log').scrollTop;
    $('.rms-log').innerHTML=html?html+more:`<p>${L('아직 표시할 기록이 없어요.','No history to show yet.')}</p>`;
    $('.rms-log').scrollTop=scroll;
    const toggle=$('[data-log="toggle"]');
    toggle.disabled=false;
    toggle.setAttribute('aria-checked',String(recording));
    toggle.textContent=recording?L('기록 중','Recording'):L('기록 정지됨','Paused');
    $('.rms-log-help').textContent=recording
      ?L('이름은 현재 기준이에요. 기존 기록은 저장 시각이나 대화에서 가져왔어요.','Current names are shown. Earlier entries come from exports and chats.')
      :L('새 경험을 기록하지 않아요. 기존 기록은 유지돼요.','New events are paused. Existing entries are kept.');
  }
  async function load(more=false,toggle=false) {
    request?.abort();
    request=new AbortController();
    const req=request.signal;
    const params=new URLSearchParams();
    if (subject) params.set('point',subject.id);
    if (more && next) params.set('before',next);
    const notice=$('.rms-log-state');
    notice.textContent=L('확인 중…','Loading…');
    $('[data-log="toggle"]').disabled=true;
    try {
      const res=await fetch(url+'?'+params,{signal:req,cache:'no-store',...(toggle?{
        method:'PUT',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify({recording:!recording}),
      }:{})});
      if (!res.ok) throw new Error();
      const data=await res.json();
      if (req.aborted) return;
      recording=data.recording;
      if (!toggle) {
        items=more?items.concat(data.items):data.items;
        next=data.next;
      }
      notice.textContent=data.partial||data.incomplete?L('일부 기록을 확인하지 못했어요.','Some records are unavailable.'):'';
      paint();
    } catch {
      if (!req.aborted) notice.innerHTML=`<button type="button" data-log="retry">${L('상태 확인 실패 · 다시 시도','Could not verify · Retry')}</button>`;
    }
  }
  function open(point) {
    subject=point;
    active=true;
    items=[];next=null;
    panel.hidden=false;
    panel.classList.add('rms-history');
    trigger.setAttribute('aria-expanded','true');
    const control=L('모든 작업의 새 경험 기록','Record new experiences across all works');
    panel.innerHTML=`<div class="rms-head">${subject?button('historyBack',L('돌아가기','Back'),'back'):''}
      <h2>${symbol('history')}${label}</h2>${button('historyBack',L('닫기','Close'),'close')}</div>
      ${subject?`<div class="rms-log-name">${esc(title(subject))}</div>`:''}
      <div class="rms-log-state" role="status"></div>
      <div class="rms-log"></div>
      <div class="rms-record"><span>${L('전체 자동 기록','Auto-record all')}</span>
        <button type="button" data-log="toggle" role="switch" title="${control}" aria-label="${control}" disabled></button></div>
      <small class="rms-log-help"></small>`;
    void load();
  }
  panel.addEventListener('click',event=>{
    if (!active) return;
    const el=event.target.closest('button');
    if (!el) return;
    if (el.dataset.do==='historyBack') back();
    if (el.dataset.log==='toggle') void load(false,true);
    if (el.dataset.log==='retry') void load();
    if (el.dataset.log==='more') void load(true);
    if (el.hasAttribute('data-event-index')) {
      const item=items[Number(el.dataset.eventIndex)];
      follow(item.point,item.asset,false);
    }
  },{signal});
  signal.addEventListener('abort',hide,{once:true});
  return {open,hide,get active(){return active;},refresh(){if(active)void load();}};
}
