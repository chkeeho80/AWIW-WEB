import { getLocale } from '../shared/i18n.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
function label(kind) {
  return ({
    told:L('먼저 설명','Shared first'),
    answered:L('질문에 답함','Answered'),
    skipped:L('건너뜀','Skipped'),
    mixed:L('여러 반응','Mixed'),
  })[kind];
}
function summary(mode) {
  return ({
    usual:L('알아가는 중','Getting started'),told:L('먼저 기다려요','Waiting for you'),
    answered:L('대화를 이어가요','In conversation'),skipped:L('여유를 둬요','More space'),
  })[mode];
}
function describe(mode) {
  return ({
    usual:L('서로 다른 날의 반응을 조금 더 살펴볼게요.','I’ll wait for a pattern across several days.'),
    told:L('먼저 이유를 들려주는 날이 많았어요. 이틀은 기다리고, 그 뒤에도 창작 흐름이 달라졌을 때만 물어볼게요.',
      'You often shared reasons first. I’ll wait two days, then only ask about changes in your creative patterns.'),
    answered:L('질문에 답해 준 날이 많았어요. 다음엔 조금 더 다정하게 묻고, 답이 어떻게 쓰이는지도 알려드릴게요.',
      'You often answered. I’ll ask in a warmer tone and explain how I’ll use your choice.'),
    skipped:L('여러 번 건너뛰었어요. 마지막으로 건너뛴 날부터 28일간 쉬고, 이후에도 창작 흐름이 달라졌을 때만 물어볼게요.',
      'You skipped several times. I’ll wait 28 days from the last skip, then only ask about changes in your work.'),
  })[mode];
}
function trace(days,esc) {
  if (!days.length) return '';
  const positions=days.map((d,i)=>({x:50+(i-(days.length-1)/2)*20,y:30-17*Math.sin(i*1.65-.58)}));
  const path=positions.map(({x,y},i)=>{
    if (!i) return 'M'+x+' '+y;
    const last=positions[i-1];
    return 'C'+(last.x+10)+' '+last.y+' '+(x-10)+' '+y+' '+x+' '+y;
  }).join(' ');
  const dots=days.map(({date,kind},i)=>{
    const {x,y}=positions[i],time=new Date(date+'T12:00:00');
    const text=time.toLocaleDateString(getLocale(),{month:'short',day:'numeric'})+' · '+label(kind);
    return `<button type="button" data-reaction="${i}" data-kind="${esc(kind)}" style="left:${x}%;--height:${y}px"
      aria-label="${esc(text)}" title="${esc(text)}" aria-pressed="${i===days.length-1}">
      <span aria-hidden="true"></span><time datetime="${esc(date)}">${time.getMonth()+1}/${time.getDate()}</time></button>`;
  }).join('');
  const selected=days.at(-1);
  return `<div class="rmr-trace"><svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">
    <path d="${path}" vector-effect="non-scaling-stroke"/></svg>${dots}</div>
    <div class="rmr-key" aria-live="polite">${esc(new Date(selected.date+'T12:00:00').toLocaleDateString(getLocale(),{month:'short',day:'numeric'})+' · '+label(selected.kind))}</div>`;
}

export function relationshipPanel(data,esc) {
  const model=data.reasons?.relationship;
  if (!model) return '';
  const {enabled,days,mode,quietUntil}=model;
  const quiet=quietUntil>Date.now();
  const inactive=!data.recording || !data.reasons.enabled;
  const title=quiet?L('오늘은 쉬어요','Quiet today'):!enabled?L('조절 꺼짐','Adaptation off'):
    inactive?L('기록 정지','Paused'):summary(mode);
  const disabled=L('새 반응은 기록하지 않아요. 기존 질문 간격을 따릅니다.',
    'No new reactions are recorded. The standard question intervals apply.');
  const toggle=(key,text,on)=>`<button type="button" role="switch" data-relation="${key}" aria-checked="${on}">${text}<span aria-hidden="true">${on?L('켜짐','On'):L('꺼짐','Off')}</span></button>`;
  return `<details class="rmr"><summary>${L('대화의 변화','Our conversations')}<span>${title}</span></summary>
    <div class="rmr-note">${!enabled?disabled:inactive?L('기록과 이유 기억을 켜면 새 반응을 살펴봐요.','Turn on recording and reasons to resume.') :describe(mode)}</div>
    ${trace(days,esc)}
    <div class="rmp-sharing">
      ${toggle('adaptive',L('반응에 맞춰 조절','Adapt to my responses'),enabled)}
      <small>${L('별에서 대화를 열거나 미룬 날과 먼저 대화한 날도 따로 살펴봐요. 각각 90일 안에 반응한 최근 5일 중 3일이 같을 때만 조절해요. 무응답은 세지 않아요.',
        'Opening or declining a check-in and starting a chat count separately from Synavique. Each adapts after three similar days among the last five active days within 90 days. Silence doesn’t count.')}</small>
      ${toggle('quietToday',L('오늘은 질문 쉬기','No questions today'),quiet)}
      <small>${quiet?L('이 기기의 자정까지 쉬어요. 원래 설정은 유지해요.','Paused until local midnight. Other settings stay as they are.'):
        L('시나비크에 “오늘은 묻지 마”라고 말해도 돼요. 별의 말 걸기 빈도는 ‘별에 남긴 기억’에서 바꿔요.',
          'You can also say “No questions today” in Synavique. Set the star’s check-in frequency in Memories.')}</small>
    </div>
    <button type="button" class="rmr-reset" data-reset-reactions>${L('반응 기록 초기화','Reset reaction history')}</button>
    <div class="rmr-confirm" hidden><small>${L('휴지통의 대화까지 반응 기록만 지워요. 대화와 선택 이유, 기본 대기 시간은 유지돼요.',
      'Clear reactions, including those in Trash. Chats, reasons and standard waiting times stay intact.')}</small>
      <button type="button" data-cancel-reset>${L('취소','Cancel')}</button>
      <button type="button" data-relation="resetReactions">${L('반응 기록 지우기','Clear reactions')}</button></div>
    </details>`;
}

export function relationshipAction(panel,el,model,save) {
  const d=el.dataset,box=panel.querySelector('.rmr');
  if (!model || !box) return false;
  if (d.reaction!==undefined) {
    for (const day of box.querySelectorAll('[data-reaction]')) day.setAttribute('aria-pressed',String(day===el));
    box.querySelector('.rmr-key').textContent=el.getAttribute('aria-label');
  } else if (d.resetReactions!==undefined || d.cancelReset!==undefined) {
    const ask=d.resetReactions!==undefined;
    box.querySelector('[data-reset-reactions]').hidden=ask;
    box.querySelector('.rmr-confirm').hidden=!ask;
    box.querySelector(ask?'[data-cancel-reset]':'[data-reset-reactions]').focus({preventScroll:true});
  } else if (['resetReactions','adaptive','quietToday'].includes(d.relation)) {
    save({revision:model.revision,[d.relation]:d.relation==='resetReactions' || el.getAttribute('aria-checked')!=='true'});
  } else return false;
  return true;
}
