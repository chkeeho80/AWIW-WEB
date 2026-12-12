import { topicName, valueName } from './reminique-labels.js';
import { synaviqueProviderName } from './synavique-provider-ids.js';
import { getLocale } from './i18n.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
const name=()=>L('레미니크','Reminique');
const mark='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2.6"/><circle cx="18" cy="5" r="2.1"/><circle cx="18" cy="18" r="2.6"/><path d="M8 11C12 11 11 5 15.5 5M8 13c4 0 4 5 7 5"/></svg>';
const once=()=>L('이번만','Once');
const automatic=()=>L('이 방에서 자동','Auto in this chat');

export function creativeReceipt(context,esc) {
  const detail=context?.reminique;
  if (!detail || detail.state==='unrelated') return '';
  const sent=['submitted','returned'].includes(context.deliveryState);
  const why={
    changed:L('기록이 바뀌어 제외함','Skipped after a change'),
    paused:L('기록 정지 중이라 제외함','Skipped while recording is paused'),
    unavailable:L('확인할 수 없어 제외함','Unavailable, skipped'),
  };
  const text=detail.state==='included'
    ? (sent?L('전달','Sent'):L('전달 미확인','Delivery unconfirmed'))+' · '+detail.topics.map(topicName).join(', ')
    : why[detail.state];
  return text?`<small class="syt-remembered">${mark}${name()} · ${esc(text)}</small>`:'';
}

// Scoped to this open conversation and the selected provider. No browser
// storage, room defaults, or automatic opt-in when changing conversations.
export function createCreativeChoice({root,trigger,request,esc,provider}) {
  let choice=null,dialog=null;
  function paint(busy=false) {
    const state=choice?.mode==='once'?once():choice?L('자동','Auto'):'';
    trigger.innerHTML=mark+name()+(state?' · '+state:'');
    trigger.title=choice?choice.topics.map(r=>topicName(r.topic)).join(', '):L('창작 흐름 참고하기','Use creative patterns');
    trigger.toggleAttribute('data-on',!!choice);
    trigger.disabled=busy;
  }
  function reset() {
    choice=null;
    dialog?.close();
    dialog?.remove();
    dialog=null;
  }
  function open() {
    if (dialog||trigger.disabled) return;
    const target=provider(),ai=synaviqueProviderName(target);
    const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const box=dialog=document.createElement('dialog');
    box.className='sy-memory';
    box.setAttribute('aria-labelledby','sym-title');
    const $=selector=>box.querySelector(selector);
    const modes=(group,pairs)=>`<div class="sym-modes">${pairs.map(([key,label])=>`<button type="button" data-${group}="${key}">${label}</button>`).join('')}</div>`;
    let mode=choice?.mode||'once',style=choice?.style||'quiet',items=[],paused=false;
    box.innerHTML=`<div class="sym-head"><h2 id="sym-title">${mark}${name()} <span>→</span> ${ai}</h2>
      <button type="button" data-close aria-label="${L('닫기','Close')}">×</button></div>
      <div class="sym-body">
        ${modes('mode',[['once',once()],['auto',automatic()]])}
        <p class="sym-help"></p>
        <div class="sym-select"><strong>${L('참고할 창작 흐름','Creative patterns to share')}</strong><small>${L('이전 → 최근 작업일','Prior → recent active days')}</small></div>
        <div class="sym-items" role="status"></div>
        ${modes('style',[['quiet',L('조용히 참고','Quiet reference')],['suggest',L('한 가지 제안','Suggest one idea')]])}
        <p class="sym-style"></p>
      </div>
      <p class="sym-notice">${L('선택한 항목의 요약만 '+ai+'에 보내요. 작품명과 파일은 포함하지 않아요. 이미 보낸 정보는 AI 세션이나 답변에 남을 수 있어요.',
          'Only the selected summaries go to '+ai+'. No file names or files are added. Earlier information may remain in the AI session or replies.')}</p>
      <div class="sym-actions"><button type="button" data-off>${L('사용 안 함','Turn off')}</button>
        <button type="button" data-apply disabled>${L('적용','Apply')}</button></div>`;
    function update() {
      for (const el of box.querySelectorAll('[data-mode],[data-style]'))
        el.setAttribute('aria-pressed',String(el.dataset.mode===mode||el.dataset.style===style));
      $('.sym-help').textContent=mode==='once'
        ? L('다음 메시지 한 번에만 지금 고른 요약을 붙여요.','Attach these summaries to the next message only.')
        : L('창작 요청의 단어와 관련된 항목만 매번 새로 확인해요. 방을 나가거나 AI를 바꾸면 꺼져요.',
          'Only selected topics matching creative keywords are refreshed. Leaving this chat or switching AI turns this off.');
      $('.sym-style').textContent=style==='quiet'
        ? L('요청에서 정하지 않은 부분만 참고해요.','Use patterns only for details left open.')
        : L('요청에 맞을 때만 아이디어 하나를 덧붙이도록 해요.','Ask for one optional idea when it fits your request.');
      $('[data-apply]').disabled=!$('input:checked') || (mode==='auto' && paused);
    }
    const format=p=>esc(valueName(p.value))+' '+p.count+'/'+p.days;
    async function load() {
      $('.sym-items').textContent=L('기록 확인 중…','Checking records…');
      try {
        const data=await request('/brief?'+new URLSearchParams({timeZone}),{base:'/api/reminique'});
        if (box!==dialog) return;
        if (data.unavailable || !Array.isArray(data.items)) throw new Error();
        items=data.items;paused=!data.recording;
        const status=paused?`<p>${L('자동 기록이 멈춰 있어요. 이전 기록은 이번만 참고할 수 있어요.','Recording paused. Earlier summaries can be used once.')}</p>`:'';
        const lines=items.map(({topic,current,previous},i)=>{
          const checked=choice?choice.topics.some(t=>t.topic===topic):i===0;
          return `<label><input type="checkbox" value="${i}" ${checked?'checked':''}><span>${esc(topicName(topic))}</span>
            <span>${previous?`<small>${format(previous)} → </small>`:''}${format(current)}</span></label>`;
        }).join('');
        $('.sym-items').innerHTML=status+(lines||`<p>${L('공유할 흐름이 아직 없어요. 같은 경향이 최소 3일에 걸쳐 나타나면 볼 수 있어요.',
          'No patterns to share yet. A pattern needs at least three days of evidence.')}</p>`);
        update();
      } catch {
        if (box===dialog) $('.sym-items').innerHTML=`<button type="button" data-retry>${L('기록을 읽지 못했어요. 다시 시도','Could not load. Try again')}</button>`;
      }
    }
    box.addEventListener('change',update);
    box.addEventListener('click',event=>{
      const el=event.target.closest('button');
      if (!el) return;
      if (el.dataset.mode) mode=el.dataset.mode;
      if (el.dataset.style) style=el.dataset.style;
      if (el.hasAttribute('data-retry')) {void load();return;}
      if (el.hasAttribute('data-close')) {box.close();return;}
      if (el.hasAttribute('data-off')) {choice=null;box.close();paint();return;}
      if (el.hasAttribute('data-apply') && provider()===target && box===dialog) {
        const topics=[...box.querySelectorAll('input:checked')].map(input=>{
          const {topic,key}=items[Number(input.value)];
          return {topic,key};
        });
        if (!topics.length || (paused && mode==='auto')) return;
        choice={provider:target,mode,style,timeZone,topics};
        box.close();paint();return;
      }
      update();
    });
    box.addEventListener('close',()=>{box.remove();if(box===dialog)dialog=null;},{once:true});
    root.append(box);box.showModal();update();void load();
  }
  return {paint,open,reset,
    current:()=>choice?.provider===provider()?choice:null,
    accepted(option){if(option && choice===option && option.mode==='once')choice=null;},
  };
}
