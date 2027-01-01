import { koEn as L } from '../../../shared/i18n.js';
import { topicName, valueName, reasonLabel } from '../../../shared/reminique-labels.js';

function questionText(q) {
  const warm=q.voice==='answered';
  if (warm && q.action==='delete') return L('이번엔 어떤 이유로 지웠는지 들려줄래요?','Would you like to share what led you to delete it this time?');
  if (warm && q.action==='retry') return L('다시 만들어 보게 된 이야기도 들려줄래요?','Would you like to share what led you to make it again?');
  if (q.action==='delete') return L('아까 지웠다고 했는데, 어떤 이유였어요?','You mentioned deleting something. What was the reason?');
  if (q.action==='retry') return L('다시 만들게 된 이유가 있었어요?','What led you to make it again?');
  const topic=topicName(q.source),from=valueName(q.previous),to=valueName(q.value);
  const text=warm?L('요즘 이렇게 바꾸게 된 이야기도 들려줄래요?','Would you like to tell me what inspired this change?'):
    ['told','skipped'].includes(q.voice)?L('이 변화에 이유가 있었나요?','Any reason for the change?'):
    L('요즘 이렇게 바꾼 이유가 있었어요?','What led to this recent change?');
  return topic+' · '+from+' → '+to+'\n'+text;
}

// This small prompt lives after a completed answer, outside message history,
// provider tools and the chat form. Never reclaim focus from a draft.
export function createReasonQuestion({talk,input,request,eligible,answered,fail}) {
  let turn=null;
  function clear() {
    if (!turn) return;
    clearTimeout(turn.timer);
    turn.element?.remove();
    turn=null;
  }
  function matches(item) {
    return item===turn && talk.isConnected && document.visibilityState==='visible' &&
      !talk.getRootNode().querySelector('dialog[open]') && !document.querySelector('dialog[open]') && !input.value && eligible(item);
  }
  const nearEnd=()=>talk.scrollHeight-talk.scrollTop-talk.clientHeight<64;
  const post=(item,action,cause)=>request('/rooms/'+item.room+'/reminique-question',
    {method:'POST',body:{ticket:item.ticket,action,...(cause?{cause}:{})}});
  async function respond(item,action,cause) {
    if (item!==turn || item.saving) return;
    item.saving=true;
    item.element.inert=true;
    try {
      const result=await post(item,action,cause);
      if (item!==turn) return;
      clear();
      if (result.explanation) answered(result.explanation);
      if (!input.value) input.focus({preventScroll:true});
    } catch {
      if (item!==turn) return;
      clear();
      fail(new Error(L('질문이 만료됐거나 설정이 바뀌었어요. 설정 › 레미니크에서 확인해 주세요.',
        'The question expired or settings changed. Check Settings › Reminique.')));
    }
  }
  function show(item,q) {
    const box=item.element=document.createElement('section');
    box.className='syt-why';
    const title=L('레미니크','Reminique');
    box.setAttribute('aria-label',title);
    const add=(tag,text,parent=box)=>{
      const el=document.createElement(tag);
      el.textContent=text;
      parent.append(el);
      return el;
    };
    add('small',title+' · '+L('답하지 않아도 돼요','Optional'));
    add('p',questionText(q));
    const choices=add('div','');
    for (const cause of q.options) {
      const btn=add('button',reasonLabel({...q,cause}).why,choices);
      btn.type='button';
      btn.dataset.cause=cause;
      btn.onclick=()=>respond(item,'answer',cause);
    }
    add('small',L('고른 이유는 이 기기에서 30일간 기억해요.','Your choice stays on this device for 30 days.'));
    const controls=add('footer','');
    for (const [action,label] of [['skip',L('건너뛰기','Skip')],['mute',L('더 묻지 않기','Stop asking')]]) {
      const btn=add('button',label,controls);
      btn.type='button';
      btn.dataset.response=action;
      btn.onclick=()=>respond(item,action);
    }
    talk.append(box);
    talk.scrollTop=talk.scrollHeight;
    item.timer=setTimeout(()=>{if (turn===item) clear();},9*60000);
  }
  function update(busy) {
    const item=turn;
    if (!item) return;
    if (busy && !item.waiting) return;
    if (busy || !matches(item)) { clear();return; }
    if (item.waiting) return;
    item.waiting=true;
    item.timer=setTimeout(async()=>{
      if (!matches(item) || !nearEnd()) { if (item===turn) clear();return; }
      let result;
      try { result=await post(item,'show'); } catch { /* optional */ }
      if (matches(item) && nearEnd() && result?.question) show(item,result.question);
      else if (item===turn) clear();
    },1600);
  }
  const onVisibility=()=>{if (document.hidden) clear();};
  input.addEventListener('input',clear);
  document.addEventListener('visibilitychange',onVisibility);
  return {update,clear,
    start(room,provider,{runId,questionTicket}) {
      clear();
      if (questionTicket && !document.hidden) turn={room,provider,runId,ticket:questionTicket};
    },
    dispose(){
      clear();
      input.removeEventListener('input',clear);
      document.removeEventListener('visibilitychange',onVisibility);
    },
  };
}
