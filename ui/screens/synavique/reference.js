import { memoryData } from '../../data/reminique.js';
import { topicName, valueName, reasonLabel } from '../../../shared/reminique-labels.js';
import { synaviqueProviderName } from '../../../shared/synavique-provider-ids.js';
import { getLocale } from '../../../shared/i18n.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
function receipt(reason) {
  if (typeof reason.quietToday==='boolean') return reason.quietToday?
    L('오늘은 레미니크가 먼저 묻지 않을게요.','Reminique won’t ask questions for the rest of today.'):
    L('오늘 쉬기를 해제했어요. 기존 질문 설정을 따를게요.','Today’s pause is over. Your usual question settings apply.');
  const {what,why}=reasonLabel(reason);
  const choice=what+' · '+why;
  if(reason.cause==='avoid'||reason.cause==='mismatch')
    return what+' · '+L('자동 참고에서 뺐어요','Skipped by auto');
  if (reason.mode==='answered') {
    const use=!reason.topic?L('취향을 판단하는 데 쓰지 않을게요.','I won’t draw conclusions about your taste.'):
      reason.cause==='shorts'?L('쇼츠나 릴스를 만들 때만 참고할게요.','I’ll only use this for Shorts or Reels.'):
      reason.cause==='personal'?L('평소 작업에도 참고할게요.','I’ll keep this in mind for everyday projects.'):
      L('평소 작업에 자동으로 적용하지 않을게요.','I’ll leave this out of automatic references for everyday projects.');
    return choice+' · '+use;
  }
  if (reason.mode==='told' || reason.mode==='skipped') return choice+' · '+L('기억했어요','Remembered');
  return L('레미니크에 기억함','Remembered locally')+' · '+choice;
}
const name=()=>L('레미니크','Reminique');
const mark='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2.6"/><circle cx="18" cy="5" r="2.1"/><circle cx="18" cy="18" r="2.6"/><path d="M8 11C12 11 11 5 15.5 5M8 13c4 0 4 5 7 5"/></svg>';
const once=()=>L('이번만','Once');
const automatic=()=>L('앱 전체에서 자동','Auto across app');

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
    ? (sent?L('전달','Sent'):L('전달 미확인','Delivery unconfirmed'))+' · '+
      [...detail.topics.map(topicName),...(detail.imagePair?[L('이미지 모델 계열','Image model family')]:[])].join(', ')
    : why[detail.state];
  return text?`<small class="syt-remembered">${mark}${name()} · ${esc(text)}</small>`:'';
}

// Automatic preferences live with the local memory database. The browser
// keeps only a dismissed hint and a pending, recipient-bound one-shot choice.
export function createCreativeChoice({root,trigger,esc,provider,fail,onChange}) {
  const hintKey='awiw.reminique.reference.hint.v2';
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  let prefs=null,recording=false,choice=null,dialog=null,busy=false,saving=false,reading=null,seen=false,reason=null;
  try { seen=localStorage.getItem(hintKey)==='seen'; } catch { /* private mode */ }
  const hint=document.createElement('div');
  hint.className='syt-reminder';
  hint.hidden=true;
  hint.innerHTML=`<span role="status"></span><button type="button" data-forget hidden>${L('이유 잊기','Forget reason')}</button>
    <button type="button" data-disable>${L('자동 끄기','Turn off')}</button>
    <button type="button" data-dismiss aria-label="${L('안내 닫기','Dismiss notice')}">×</button>`;
  trigger.parentElement.after(hint);
  function dismiss() {
    reason=null;
    seen=true;
    hint.hidden=true;
    try { localStorage.setItem(hintKey,'seen'); } catch { /* session only */ }
  }
  function current() {
    if (!prefs || saving) return null;
    if (choice?.provider===provider()) return choice;
    choice=prefs.enabled && recording?{provider:provider(),mode:'auto',timeZone,revision:prefs.revision}:null;
    return choice;
  }
  function paint(running=busy) {
    busy=running;
    const option=current();
    const state=saving || (reading && !prefs)?'…':!prefs?L('확인 필요','Check settings')
      :option?.mode==='once'?once():option?L('자동','Auto'):prefs.enabled?L('일시정지','Paused'):L('꺼짐','Off');
    trigger.innerHTML=mark+name()+' · '+state;
    trigger.title=option?.mode==='once'?option.topics.map(r=>topicName(r.topic)).join(', '):L('창작 흐름 참고 설정','Creative reference settings');
    trigger.toggleAttribute('data-on',!!option);
    trigger.disabled=busy || saving;
    onChange?.(busy);
    hint.hidden=!reason && (seen || option?.mode!=='auto');
    if (!hint.hidden) {
      const ai=synaviqueProviderName(provider());
      hint.querySelector('[data-disable]').hidden=!!reason;
      hint.querySelector('[data-forget]').hidden=!reason?.token;
      const status=hint.querySelector('span');
      if (reason?.unavailable) status.textContent=L('선택 이유를 기록하지 못했어요.','Could not save the reason.');
      else if (reason) status.textContent=receipt(reason);
      else status.textContent=L(
        `${ai}에 보낸 대화에서 직접 설명한 선택 이유를 30일간 기억해요. 작품 연결은 별도로 선택해요.`,
        `Reasons you explain to ${ai} are remembered for 30 days. Linking work is a separate choice.`);
      hint.querySelector('[data-disable]').disabled=busy || !!reading;
    }
  }
  function sync(data) {
    const next=data.reference;
    if (!next || !Number.isSafeInteger(next.revision) || !Array.isArray(next.excluded)) throw new Error();
    if (prefs?.revision!==next.revision || recording!==data.recording) choice=null;
    prefs=next;
    recording=data.recording===true;
  }
  function refresh() {
    if (reading || saving || dialog || busy) return reading;
    // A window focus refresh can start between pointerdown and click. Share
    // that read with open() instead of disabling the button under the pointer.
    reading=memoryData.reference(null).then(sync).catch(()=>{ prefs=null; choice=null; })
      .finally(()=>{ reading=null; paint(); });
    paint();
    return reading;
  }
  function reset() {
    reason=null;
    choice=null;
    dialog?.close();
    dialog?.remove();
    dialog=null;
  }
  async function commit(next,single=null) {
    if (saving || busy || !prefs) return;
    const box=dialog;
    saving=true;
    choice=null;
    paint();
    if (box) box.inert=true;
    try {
      sync(await memoryData.reference(next));
      if (single && box===dialog && provider()===single.provider) choice={...single,revision:prefs.revision};
      dismiss();
      box?.close();
    } catch {
      prefs=null;
      box?.close();
      fail(new Error(L('저장하지 못했어요. 새로고침 후 레미니크 설정을 확인해 주세요.','Could not save. Reload to check Reminique settings.')));
    } finally { saving=false; paint(); }
  }
  const turnOff=()=>commit({...prefs,enabled:false});
  hint.querySelector('[data-disable]').addEventListener('click',turnOff);
  hint.querySelector('[data-forget]').addEventListener('click',async event=>{
    const item=reason,button=event.currentTarget;
    if (!item?.token) return;
    button.disabled=true;
    try {
      await memoryData.forgetReason({forget:item.token,revision:item.revision});
      if (reason===item) { dismiss(); trigger.focus(); }
    } catch {
      if (reason===item) fail(new Error(L('기억 지도의 선택 이유에서 다시 확인해 주세요.','Check the reason on the memory map.')));
    } finally {button.disabled=false;}
  });
  hint.querySelector('[data-dismiss]').addEventListener('click',dismiss);
  globalThis.addEventListener('focus',refresh);
  void refresh();
  async function open() {
    if (dialog||trigger.disabled) return;
    if (reading || !prefs) await refresh();
    if (!root.isConnected || dialog || trigger.disabled) return;
    if (!prefs) { fail(new Error(L('레미니크 설정을 읽지 못했어요. 다시 시도해 주세요.','Could not load Reminique settings. Try again.')));return; }
    const target=provider(),ai=synaviqueProviderName(target);
    const box=dialog=document.createElement('dialog');
    box.className='sy-memory';
    box.setAttribute('aria-labelledby','sym-title');
    const $=selector=>box.querySelector(selector);
    const modes=(group,pairs)=>`<div class="sym-modes">${pairs.map(([key,label])=>`<button type="button" data-${group}="${key}">${label}</button>`).join('')}</div>`;
    const single=current()?.mode==='once'?choice:null;
    let mode=single?'once':'auto',style=single?.style??prefs.style,items=[],loaded=false;
    box.innerHTML=`<div class="sym-head"><h2 id="sym-title">${mark}${name()} <span>→</span> ${ai}</h2>
      <button type="button" data-close aria-label="${L('닫기','Close')}">×</button></div>
      <div class="sym-body">
        ${modes('mode',[['auto',automatic()],['once',once()]])}
        <p class="sym-help"></p>
        <div class="sym-select"><strong>${L('참고할 창작 흐름','Creative patterns to share')}</strong><small>${L('최근 30일 · 이전 → 최근 작업일','Last 30 days · prior → recent')}</small></div>
        <div class="sym-items" role="status"></div>
        ${modes('style',[['quiet',L('조용히 참고','Quiet reference')],['suggest',L('한 가지 제안','Suggest one idea')]])}
        <p class="sym-style"></p>
      </div>
      <p class="sym-notice">${L('창작 흐름 요약을 '+ai+'에 보내요. 작품을 연결한 방에선 최신 결정과 진행 상황도 공유해요. 이미 보낸 정보는 AI 세션이나 답변에 남을 수 있어요.',
          'Creative summaries go to '+ai+'. Linked chats also share work decisions and progress. Earlier information may remain in the AI session or replies.')}</p>
      <div class="sym-actions"><button type="button" data-off>${L('사용 안 함','Turn off')}</button>
        <button type="button" data-apply disabled>${L('적용','Apply')}</button></div>`;
    function update() {
      for (const el of box.querySelectorAll('[data-mode],[data-style]'))
        el.setAttribute('aria-pressed',String(el.dataset.mode===mode || el.dataset.style===style));
      $('.sym-help').textContent=mode==='once'
        ? L('앱 전체의 자동 참고와 외부 공유를 끄고 다음 메시지 한 번에만 선택한 요약을 보내요.','Pauses automatic references and external sharing. Only your next message includes these summaries.')
        : L('시나비크·홈·필름·만들기에서 요청과 관련된 흐름만 참고해요. 밖의 AI에게 알려 줄지는 설정 › 레미니크에서 정해요.',
          'Synavique, Home, Film and Create use relevant patterns. Choose in Settings > Reminique whether AIs from outside may ask for them.');
      if (mode==='auto' && items.length && !$('input:checked'))
        $('.sym-help').textContent=L('지금 보이는 흐름은 모두 제외해요. 앞으로 생길 흐름도 제외하려면 자동 참고를 꺼 주세요.',
          'All listed patterns are excluded. Turn off auto to exclude future patterns too.');
      $('.sym-style').textContent=style==='quiet'
        ? L('요청에서 정하지 않은 부분만 참고해요. 시나비크에서는 먼저 묻지 않아요. 별의 말 걸기는 따로 조절해요.','Use patterns for open choices. No questions in Synavique. The star has separate check-in settings.')
        : mode==='once'?L('요청에 맞을 때만 아이디어 하나를 덧붙이도록 해요.','Ask for one optional idea when it fits your request.')
        : L('아이디어를 하나 제안할 수 있어요. 기억 지도에서 허용하면 답변 뒤에 가끔 선택 이유도 물어요.',
          'Allow one suggestion. If enabled on the memory map, Reminique may occasionally ask why after a reply.');
      $('[data-off]').hidden=!prefs.enabled && !single;
      $('[data-off]').textContent=single?L('이번만 취소','Cancel once'):L('자동 끄기','Turn off auto');
      $('[data-apply]').disabled=!loaded || (mode==='once' && !$('input:checked'));
      $('[data-apply]').textContent=mode==='auto' && !prefs.enabled?L('자동 켜기','Turn on auto'):L('적용','Apply');
    }
    const format=p=>esc(valueName(p.value))+' '+p.count+'/'+p.days;
    async function load() {
      $('.sym-items').textContent=L('기록 확인 중…','Checking records…');
      try {
        const data=await memoryData.brief();
        if (box!==dialog || saving) return;
        if (!Array.isArray(data.items) || data.unavailable) throw new Error();
        const changed=data.reference?.revision!==prefs.revision;
        sync(data);
        paint();
        if (changed || (single && current()!==single)) {
          box.close();
          fail(new Error(L('다른 곳에서 설정이 바뀌었어요. 레미니크를 다시 열어 확인해 주세요.','Settings changed. Reopen Reminique to review them.')));
          return;
        }
        items=data.items;
        loaded=true;
        const status=recording?'':`<p>${L('기록이 멈춰 있어요. 자동 참고는 기록을 재개하면 시작해요.','Auto sharing waits until recording resumes.')}</p>`;
        const lines=items.map(({topic,current:period,previous,deferred,stated,steady},i)=>{
          const checked=single && mode==='once'?single.topics.some(t=>t.topic===topic):!prefs.excluded.includes(topic);
          const wait=deferred?`<br><small>${deferred==='shorts'?L('쇼츠·릴스에만 자동 참고','Auto only for Shorts or Reels'):L('선택 이유로 자동 참고 보류','Auto paused for this choice')}</small>`:'';
          return `<label><input type="checkbox" value="${i}" data-topic="${esc(topic)}" ${checked?'checked':''}><span>${esc(topicName(topic))}${wait}</span>
            <span>${previous?`<small>${format(previous)} → </small>`:''}${stated?`<small>${L('직접 말함','Stated')} · </small>`+esc(valueName(period.value)):(steady?L('꾸준히 · ','Consistent · '):'')+format(period)}</span></label>`;
        }).join('');
        $('.sym-items').innerHTML=status+(lines||`<p>${L('지금 참고할 취향이 없어요. 과거 기록과 보류 이유는 기억 지도의 창작 흐름에서 확인할 수 있어요.','No current preferences. See Creative patterns on the memory map for earlier records and paused trends.')}</p>`);
        if (items.some(item=>item.deferred)) $('.sym-items').insertAdjacentHTML('beforeend',`<p>${L('‘이번만’에서는 선택 이유와 관계없이 직접 고를 수 있어요.','Use Once to select a topic regardless of its conditions.')}</p>`);
        update();
      } catch {
        if (box===dialog) $('.sym-items').innerHTML=`<button type="button" data-retry>${L('기록을 읽지 못했어요. 다시 시도','Could not load. Try again')}</button>`;
      }
    }
    box.addEventListener('change',update);
    box.addEventListener('click',event=>{
      const el=event.target.closest('button');
      if (!el || saving) return;
      if (el.dataset.mode && mode!==el.dataset.mode) {
        mode=el.dataset.mode;
        if (single && mode==='auto') {
          style=prefs.style;
          for (const input of box.querySelectorAll('input')) input.checked=!prefs.excluded.includes(input.dataset.topic);
        }
      }
      if (el.dataset.style) style=el.dataset.style;
      if (el.hasAttribute('data-retry')) {void load();return;}
      if (el.hasAttribute('data-close')) {box.close();return;}
      if (el.hasAttribute('data-off')) {void turnOff();return;}
      if (el.hasAttribute('data-apply') && provider()===target && box===dialog && loaded) {
        const excluded=new Set(prefs.excluded),topics=[];
        for (const input of box.querySelectorAll('input')) {
          const {topic,key}=items[Number(input.value)];
          if (input.checked) { excluded.delete(topic);topics.push({topic,key}); }
          else excluded.add(topic);
        }
        if (mode==='once') {
          if (topics.length) void commit({...prefs,enabled:false},{provider:target,mode,style,timeZone,topics});
        } else void commit({...prefs,enabled:true,style,excluded:[...excluded]});
        return;
      }
      update();
    });
    box.addEventListener('cancel',e=>{if (saving) e.preventDefault();});
    box.addEventListener('close',()=>{box.remove();if(box===dialog)dialog=null;});
    root.append(box);box.showModal();update();void load();
  }
  return {paint,open,reset,current,
    dispose(){globalThis.removeEventListener('focus',refresh);reset();},
    accepted(option,explanation){
      if (option && choice===option && option.mode==='once') choice=null;
      if (option?.mode==='auto') dismiss();
      reason=explanation||null;
      paint();
    },
  };
}
