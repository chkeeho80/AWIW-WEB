import { editLabel } from '../shared/reminique-work-activity.js';
import { getLocale } from '../shared/i18n.js';
import { term } from './reminique.js';
import { tones } from './reminique-layout.js';
import { valueName } from './reminique-labels.js';
import { showPictureReview } from './reminique-picture-review.js';
import { renderModelExperience } from './reminique-model-experience.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
const colors={
  black:['검은색','Black'],darkBrown:['짙은 갈색','Dark brown'],brown:['갈색','Brown'],blonde:['금색','Blonde'],
  red:['붉은색','Red'],gray:['회색','Gray'],silver:['은색','Silver'],
};
const swatches={black:'#0a0c11',darkBrown:'#4e332b',brown:'#a26947',blonde:'#edd29a',red:'#bd4953',gray:'#92949b',silver:'#d8e0ec'};
const color=value=>`<span class="rms-hair" style="--shade:${swatches[value]}">${L(...colors[value])}</span>`;
const roles=value=>value.split(',').map(term).join(' · ');
export function description({action,was,now}) {
  const idea=()=>({action:L('동작','Action'),camera:L('카메라','Camera'),atmosphere:L('분위기','Atmosphere')})[now];
  switch(action) {
    case 'created':return L('작업을 만들었어요','Work created');
    case 'restored':return L('작업을 복구했어요','Work restored');
    case 'edited':return now&&now!=='jobIds'?editLabel(now,L):L('작업을 수정했어요','Work edited');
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
    case 'picked':return L('후보 중 ‘이걸로’를 눌렀어요','Chose this from the alternatives')+(now?' · '+valueName(now):'');
    case 'refined':return L('이 원본으로 편집본을 저장했어요','Saved an edit of this source');
    case 'cast':return L('필름에 캐릭터를 넣었어요','Added a character to a film');
    case 'idea':return L('영상 AI의 제안을 적용했어요','Applied an AI video idea')+(idea()?' · '+idea():'');
    case 'revision':return L('영상 AI의 수정안을 적용했어요','Applied a revised AI video idea')+(idea()?' · '+idea():'');
    case 'rewrite':return L('AI가 다듬은 영상 프롬프트를 적용했어요','Applied an AI prompt rewrite');
    case 'undoIdea':return L('영상 AI 제안 적용을 되돌렸어요','Undid an AI video suggestion');
    default:return L('작업을 수정했어요','Work edited');
  }
}

export function createHistoryPanel({panel,trigger,signal,esc,button,symbol,category,title,follow,back}) {
  const url='/api/reminique/history';
  let request,subject,active=false,items=[],next,recording=true,choices=false;
  let models=false,experience;
  const label=L('경험 기록','History');
  const $=selector=>panel.querySelector(selector);
  function hide() {
    active=false;
    $('.rp-review')?.close();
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
    const count=item.total>1?(item.action==='cast'?L('필름 '+item.total+'개에서 사용',item.total+' films'):
      L('편집본 '+item.total+'개 저장',item.total+' edits saved')):'';
    const preview=['picked','refined','cast'].includes(item.action) && ['image','video'].includes(asset?.kind)
      ?`<img loading="lazy" alt="" src="/api/gallery/images/${encodeURIComponent(asset.id.slice(2))}/thumbnail">`:'';
    return `<${tag} class="rms-event" ${attrs} style="--light:${tones[point.kind]}">
      <i></i><span><small>${time} · ${origin}${badge}</small>
      <strong>${esc(title(point))}</strong>${item.action==='hair'?description(item):esc(description(item))}
      ${asset?`<small>${esc(item.character||title(asset))}</small>`:''}
      ${count?`<small class="rms-repeat">${count}</small>`:''}</span>${preview}${jump?symbol('open'):link?symbol('next'):''}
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
    const empty=choices?L('시나비크에서 후보를 직접 고르거나 편집본을 저장하면 여기에 남아요.',
      'Pick an alternative in Synavique or save an edit to see it here.'):L('아직 표시할 기록이 없어요.','No history to show yet.');
    $('.rms-log').innerHTML=html?html+more:`<p>${empty}</p>`;
    $('.rms-log').scrollTop=scroll;
    const toggle=$('[data-log="toggle"]');
    toggle.disabled=false;
    toggle.setAttribute('aria-checked',String(recording));
    toggle.textContent=recording?L('기록 중','Recording'):L('기록 정지됨','Paused');
    $('.rms-log-help').textContent=recording && choices
      ?L('직접 고른 후보, 편집본 저장, 필름의 캐릭터 사용, 영상 AI 제안 적용과 되돌리기를 보여줘요.',
        'Shows explicit picks, saved edits, film casting, and AI video suggestions applied or undone.')
      :recording
      ?L('이름은 현재 기준이에요. 기존 기록은 저장 시각이나 대화에서 가져왔어요.','Current names are shown. Earlier entries come from exports and chats.')
      :L('새 경험을 기록하지 않아요. 기존 기록은 유지돼요.','New events are paused. Existing entries are kept.');
  }
  function showRecovery(notice,data){
    const {pending=0,missing=0,acknowledged=0,recovered=0,blocked=false}=data.recovery||{};
    const messages=[];
    if(data.partial||data.incomplete&&!data.recovery)
      messages.push(L('일부 기록을 확인하지 못했어요.','Some records are unavailable.'));
    if(blocked)messages.push(L('복구 저장소를 열 수 없어요.','Recovery storage is unavailable.'));
    if(pending)messages.push(data.recording
      ?L(`기록 ${pending}건이 복구를 기다리고 있어요.`,`${pending} events awaiting recovery.`)
      :L(`기록을 다시 켜면 ${pending}건의 복구를 시도해요.`,`Resume recording to retry ${pending} events.`));
    if(missing)messages.push(missing>acknowledged
      ?L(`복구할 수 없는 작업 ${missing-acknowledged}건이 있어 자동 참고를 보류했어요.`,`Automatic recall paused for ${missing-acknowledged} unverifiable changes.`)
      :L(`미복구 작업 ${missing}건을 확인했어요.`,`Acknowledged ${missing} unrecovered changes.`));
    if(recovered&&!pending&&!blocked)
      messages.push(L(`이번 실행에서 기록 ${recovered}건을 복구했어요.`,`Recovered ${recovered} events this session.`));
    notice.textContent=messages.join(' ');
    if((pending||blocked)&&data.recording){
      const retry=document.createElement('button');
      retry.type='button';retry.dataset.log='retry';retry.textContent=L('복구 다시 시도','Retry recovery');
      notice.append(' ',retry);
    }else if(data.recording&&missing>acknowledged&&data.started){
      const resume=document.createElement('button');
      resume.type='button';resume.textContent=L('남은 기록으로 계속','Continue with available history');
      resume.addEventListener('click',()=>{
        if(window.confirm(L('누락 표시는 남고, 복구하지 못한 작업은 건너뛰어요. 확인된 기록으로 자동 참고를 계속할까요?',
          'Keep the gap visible and resume automatic recall using the available history?')))
          void load(false,false,false,'',{action:'acknowledgeGap',missing,started:data.started});
      });
      notice.append(' ',resume);
    }
  }
  async function load(more=false,toggle=false,clear=false,writerMode='',acknowledge=null) {
    request?.abort();
    request=new AbortController();
    const req=request.signal;
    const params=new URLSearchParams();
    if (choices) params.set('view','choices');
    if (subject) params.set('point',subject.id);
    if (more && next) params.set('before',next);
    const notice=$('.rms-log-state');
    notice.textContent=L('확인 중…','Loading…');
    const control=$('[data-log="toggle"]');
    control.disabled=true;
    const caption=models?L('AI별 기록','AI history'):L('전체 자동 기록','Auto-record all');
    $('.rms-record span').textContent=caption;
    control.title=models?caption:L('모든 작업의 새 경험 기록','Record new experiences across all works');
    control.setAttribute('aria-label',control.title);
    try {
      if (models) {
        const body=writerMode?{action:'writer',mode:writerMode,revision:experience.revision}:
          clear?{action:'clear',revision:experience.revision}:
          toggle?{action:'record',revision:experience.revision,enabled:!experience.enabled}:{action:'read'};
        $('.rms-log').replaceChildren();
        const res=await fetch('/api/reminique/model-experience',{signal:req,method:'POST',cache:'no-store',
          headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)});
        if (!res.ok) throw new Error();
        const data=await res.json();
        if (req.aborted) return;
        experience=data;
        $('.rms-log').innerHTML=renderModelExperience(data,L,esc);
        if(data.active)workResults(req);
        $('.rms-log-help').textContent=L('AI별 기록은 이 기기에만 남아요.','AI history stays on this device.');
        if(writerMode){
          $('.rms-writer').open=true;
          $('.rms-writer [aria-pressed=true]').focus();
        }
        control.disabled=false;
        control.setAttribute('aria-checked',String(data.enabled));
        control.textContent=data.enabled?L('켜짐','On'):L('꺼짐','Off');
        notice.textContent=writerMode?L('다음 요청부터 적용해요.','Applies to the next request.'):
          clear?L('AI별 기록을 지웠어요.','AI history cleared.'):'';
        return;
      }
      const res=await fetch(url+'?'+params,{signal:req,cache:'no-store',...(toggle||acknowledge?{
        method:'PUT',headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify(acknowledge||{recording:!recording}),
      }:{})});
      if (!res.ok) throw new Error();
      const data=await res.json();
      if (req.aborted) return;
      if(acknowledge)return load();
      recording=data.recording;
      if (!toggle) {
        items=more?items.concat(data.items):data.items;
        next=data.next;
      }
      if(toggle&&recording&&data.recovery?.recovered)return load();
      showRecovery(notice,data);
      paint();
    } catch {
      if (!req.aborted) notice.innerHTML=`<button type="button" data-log="retry">${L('상태 확인 실패 · 다시 시도','Could not verify · Retry')}</button>`;
    }
  }
  function workResults(req){
    const section=document.createElement('details');
    section.className='rms-writer rms-work-results';
    section.innerHTML=`<summary>${L('작품 결과 확인','Review work results')}</summary>
      <p>${L('레미니크가 제안한 설정을 저장본과 비교해요. 확인할 작품을 골라 주세요.',
        'Choose a saved work to compare with the suggested settings.')}</p>
      <div role="status"></div><div></div>`;
    $('.rms-log').prepend(section);
    const status=section.querySelector('[role=status]'),list=section.lastElementChild;
    let busy=false;
    async function read(ticket){
      if(busy||req.aborted)return;
      busy=true;
      status.textContent=L('확인 중…','Checking…');
      section.setAttribute('aria-busy','true');
      try{
        const res=await fetch('/api/reminique/model-experience',{signal:req,method:'POST',cache:'no-store',
          headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
          body:JSON.stringify(ticket?{action:'inspect',ticket}:{action:'works'})});
        if(!res.ok)throw new Error();
        const data=await res.json();
        if(req.aborted)return;
        status.textContent='';
        if(ticket){
          showPictureReview(panel,data,fetch,async()=>{
            if(req.aborted||!active||!models)return;
            await load();
            const next=$('.rms-work-results');
            if(next){next.open=true;next.querySelector('summary').focus();}
          });
          return;
        }
        const sources={composer:L('만들기','Create'),canvas:L('디렉터','Director'),film:L('필름','Film'),editor:L('편집','Edit')};
        const kinds={image:L('이미지','Image'),video:L('영상','Video'),music:L('음악','Music'),voice:L('음성','Voice')};
        list.replaceChildren();
        if(!data.items.length)status.textContent=L('아직 제안과 연결된 저장본이 없어요.','No saved works linked to suggestions yet.');
        for(const item of data.items){
          const b=document.createElement('button');
          b.type='button';
          const name=document.createElement('strong');
          name.textContent=item.title||kinds[item.kind];
          name.style.overflowWrap='anywhere';
          const date=new Date(item.at).toLocaleDateString(getLocale());
          b.append(name,document.createElement('br'),[sources[item.source],kinds[item.kind],date,
            item.film&&L('필름에 사용','Used in Film')].filter(Boolean).join(' · '));
          b.addEventListener('click',()=>void read(item.ticket));
          list.append(b);
        }
      }catch{
        if(!req.aborted)status.textContent=L('저장본을 확인할 수 없어요. 목록을 다시 열어 주세요.',
          'Could not check this result. Reopen the list to refresh.');
      }finally{busy=false;section.removeAttribute('aria-busy');}
    }
    section.addEventListener('toggle',()=>{if(section.open)void read();});
  }
  function open(point) {
    subject=point;choices=false;models=false;
    active=true;
    items=[];next=null;
    panel.hidden=false;
    panel.classList.add('rms-history');
    trigger.setAttribute('aria-expanded','true');
    const control=L('모든 작업의 새 경험 기록','Record new experiences across all works');
    panel.innerHTML=`<div class="rms-head">${subject?button('historyBack',L('돌아가기','Back'),'back'):''}
      <h2>${symbol('history')}${label}</h2>${button('historyBack',L('닫기','Close'),'close')}</div>
      ${subject?`<div class="rms-log-name">${esc(title(subject))}</div>`:''}
      <div class="rms-log-filter"><button type="button" data-log="all" aria-pressed="true">${L('전체 기록','All history')}</button>
        <button type="button" data-log="choices" aria-pressed="false">${L('선택과 재사용','Choices and reuse')}</button>
        ${subject?'':`<button type="button" data-log="models" aria-pressed="false">${L('AI별 기록','AI history')}</button>`}</div>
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
    if (['choices','all','models'].includes(el.dataset.log) && el.getAttribute('aria-pressed')!=='true') {
      choices=el.dataset.log==='choices';
      models=el.dataset.log==='models';
      for (const tab of panel.querySelectorAll('.rms-log-filter button')) tab.setAttribute('aria-pressed',String(tab===el));
      items=[];next=null;$('.rms-log').replaceChildren();$('.rms-log-help').textContent='';
      void load();
    }
    if (el.dataset.log==='toggle') void load(false,true);
    if (models && el.dataset.writer && el.dataset.writer!==experience?.writerMode)
      void load(false,false,false,el.dataset.writer);
    if (models && el.dataset.log==='forget' && window.confirm(L(
      '숨긴 항목을 포함해 모든 AI별 기록을 지울까요? 작품과 다른 기억은 그대로 남아요.',
      'Clear all AI checks, including hidden ones? Your works and other memories will stay.'))) void load(false,false,true);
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
