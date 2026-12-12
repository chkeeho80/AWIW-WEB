import { renderLight } from './reminique-light.js';
import { topicName, valueName } from './reminique-labels.js';

const storageKey='awiw.reminique.star';
const areas=['home','assets','composer','character','director','edit','synavique','reminique','comfy','settings','civitai'];
const glyph={
  star:'<path fill="currentColor" stroke="none" d="M12 0C13.3 9.2 14.8 10.7 24 12C14.8 13.3 13.3 14.8 12 24C10.7 14.8 9.2 13.3 0 12C9.2 10.7 10.7 9.2 12 0Z"/>',
  hide:'<path d="M5 12h14"/>',
  more:'<path d="M4 7h4m4 0h8M4 17h9m4 0h3"/><circle cx="10" cy="7" r="2.2"/><circle cx="15" cy="17" r="2.2"/>',
  send:'<path d="M12 20V4m-7 7 7-7 7 7"/>',
  stop:'<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>',
  flow:'<path d="M3 16 9 8l6 6 6-9"/><circle cx="3" cy="16" r="1.5"/><circle cx="9" cy="8" r="1.5"/><circle cx="15" cy="14" r="1.5"/><circle cx="21" cy="5" r="1.5"/>',
};
const icon=id=>`<svg viewBox="0 0 24 24" aria-hidden="true">${glyph[id]}</svg>`;
const clamp=(a,v,b)=>Math.max(a,Math.min(v,b));
function locationPreference() {
  let value;
  try {value=JSON.parse(localStorage.getItem(storageKey));} catch {}
  return {left:value?.left===true,y:Number.isFinite(value?.y)?clamp(.04,value.y,.96):.64,hidden:value?.hidden===true};
}

export function mountCompanion({getLocale,isMotionReduced}) {
  const L=(ko,en)=>getLocale()==='ko'?ko:en;
  const pref=locationPreference();
  const shell=document.createElement('div');
  shell.className='rmc';
  shell.innerHTML=`<button class="rmc-star" type="button" aria-controls="rmc-window" aria-expanded="false" aria-keyshortcuts="Alt+Shift+R">
    ${icon('star')}<i></i><b></b></button>
    <section id="rmc-window" role="dialog" aria-labelledby="rmc-name" hidden>
      <header><span>${icon('star')}</span><strong id="rmc-name"></strong><small class="rmc-ai"></small>
      <button type="button" data-options aria-expanded="false" aria-controls="rmc-options">${icon('more')}</button>
      <button type="button" data-fold>${icon('hide')}</button></header>
      <div id="rmc-options" hidden>
        <p data-scope></p><button type="button" data-patterns></button><button type="button" data-side></button><button type="button" data-vanish></button>
        <button type="button" data-clear></button><button type="button" data-cancel hidden></button>
      </div>
      <div class="rmc-scroll" tabindex="0">
        <div class="rmc-hello"><canvas aria-hidden="true"></canvas><h2></h2>
          <button type="button" data-flow>${icon('flow')}<span></span></button></div>
        <div role="log" aria-live="polite" aria-relevant="additions"></div>
      </div>
      <div class="rmc-status" role="status"><span></span><button type="button" data-recheck hidden></button></div>
      <form><textarea rows="1" maxlength="2000" spellcheck="true"></textarea><button type="submit"></button></form>
      <small class="rmc-foot"></small>
    </section>`;
  document.body.append(shell);
  const $=key=>shell.querySelector(key);
  const star=$('.rmc-star'),box=$('#rmc-window'),draft=$('textarea'),send=$('[type=submit]');
  const list=$('.rmc-scroll'),log=$('[role=log]'),options=$('#rmc-options');
  let animateLight;
  const light=leaving=>(animateLight??=renderLight($('canvas'),isMotionReduced))(leaving);
  let active=false,prior,drag,flight,request,lookup,reading,provider='',providerName='',notice='',unread=false;
  const history=[];
  function save() {
    try {localStorage.setItem(storageKey,JSON.stringify(pref));} catch {}
  }
  function position() {
    shell.classList.toggle('rmc-left',pref.left);
    star.style.setProperty('--point',(pref.y*100)+'%');
    star.hidden=pref.hidden || active;
    box.style.top=`clamp(8px,calc(${pref.y*100}% - var(--height) / 2),calc(100% - var(--height) - 8px))`;
  }
  function label(el,text) {
    el.title=text;
    el.setAttribute('aria-label',text);
  }
  function feedback(text='',again=false) {
    notice=text;
    $('.rmc-status span').textContent=text;
    $('[data-recheck]').hidden=!again;
  }
  function state() {
    const busy=!!request;
    shell.classList.toggle('rmc-busy',busy);
    star.classList.toggle('rmc-new',unread);
    label(star,(unread?L('새 답변','New reply'):busy?L('답변 준비 중','Preparing a reply'):L('레미니크 부르기','Call Reminique'))+
      L(' · 드래그로 이동',' · Drag to move')+' (Alt+Shift+R)');
    $('.rmc-ai').textContent=lookup?L('연결 확인 중','Checking AI'):providerName;
    send.innerHTML=icon(busy?'stop':'send');
    send.disabled=!busy && (!draft.value.trim() || !provider || !!lookup);
    label(send,busy?L('답변 중단','Stop reply'):L('보내기','Send'));
    $('[data-clear]').disabled=busy || (!history.length && !log.children.length && !draft.value);
    $('[data-patterns]').disabled=busy || !!reading;
    draft.readOnly=busy;
    box.classList.toggle('rmc-chatting',!!log.children.length);
  }
  function confirmClear(ask) {
    $('[data-cancel]').hidden=!ask;
    $('[data-clear]').textContent=ask?L('초안과 대화를 지울까요?','Clear draft and chat?'):L('이 대화 지우기','Clear this chat');
  }
  function menu(show) {
    confirmClear(false);
    options.hidden=!show;
    $('[data-options]').setAttribute('aria-expanded',String(show));
    if (show) $('[data-side]').focus({preventScroll:true});
  }
  function translate() {
    $('#rmc-name').textContent=L('레미니크','Reminique');
    label($('[data-fold]'),L('접기','Minimize')+' (Esc)');
    label($('[data-options]'),L('대화 설정','Chat options'));
    $('[data-scope]').textContent=L('보낼 때 이 대화의 최근 네 번의 문답과 작업 영역 종류를 표시된 AI에 전달해요. 자동 참고가 켜져 있으면 관련 창작 흐름도 전달할 수 있어요. 화면과 파일은 보내지 않아요. 이 창의 대화를 지워도 AI에 이미 전달된 내용은 남을 수 있어요.',
      'Each send includes this chat’s last four exchanges and the workspace type. Auto may add relevant patterns. No screen or files are shared. Clearing here may not remove content already sent to the AI.');
    $('[data-side]').textContent=L('반대쪽으로 옮기기','Move to the other side');
    $('[data-vanish]').textContent=L('별 숨기기','Hide star')+' · '+L('다시 부르기','Recall')+' Alt+Shift+R';
    $('[data-cancel]').textContent=L('취소','Cancel');
    $('[data-recheck]').textContent=L('다시 확인','Check again');
    $('[data-patterns]').textContent=$('[data-flow] span').textContent=L('내 창작 흐름 보기','See my creative patterns');
    $('h2').textContent=L('오늘은 무슨 생각 해?','What’s on your mind?');
    draft.placeholder=L('레미니크에게 말 걸기','Talk to Reminique');
    draft.setAttribute('aria-label',draft.placeholder);
    $('.rmc-foot').textContent=L('이 탭에서만 이어져요 · 새로고침하면 대화가 사라져요','This tab only · Reloading clears the chat');
    label(list,L('대화 내용','Conversation'));
    confirmClear(false);
    state();
  }
  function grow() {
    draft.style.height='auto';
    draft.style.height=Math.min(108,draft.scrollHeight)+'px';
  }
  function entry(kind,content) {
    const p=document.createElement('p');
    p.className='rmc-'+kind;p.textContent=content;
    log.append(p);
    state();
    list.scrollTop=list.scrollHeight;
    return p;
  }
  async function checkBrain(force=false) {
    if (lookup || request) return;
    lookup=new AbortController();
    feedback();state();
    try {
      const r=await fetch('/api/ai/brain'+(force?'?refresh=1':''),{signal:lookup.signal,cache:'no-store'});
      if (!r.ok) throw new Error();
      const result=await r.json();
      provider=result.kind==='paid'?result.provider:result.kind==='local'?'local/'+result.modelId:'';
      providerName=result.kind==='paid'?result.name:provider?L('로컬 AI','Local AI'):'';
      if (!provider) feedback(L('설정에서 AI를 연결해 주세요. 창작 흐름은 지금 볼 수 있어요.','Connect an AI in Settings. You can view patterns here anytime.'),true);
      else if (history.length && history.at(-1).brain!==provider)
        feedback(L('연결 AI가 바뀌어 이전 대화는 보내지 않아요.','AI changed. Earlier messages will stay here.'));
    } catch {
      provider=providerName='';
      feedback(L('AI 연결을 확인할 수 없어요.','Could not check the AI connection.'),true);
    } finally {lookup=null;state();}
  }
  async function showFlow() {
    if (reading) return;
    const button=$('[data-flow]');
    reading=new AbortController();
    button.disabled=true;state();
    try {
      const r=await fetch('/api/reminique/brief?'+new URLSearchParams({timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}),
        {signal:reading.signal,cache:'no-store'});
      if(!r.ok) throw new Error();
      const data=await r.json(),prefs=data.reference;
      if (reading.signal.aborted) return;
      if (data.unavailable) throw new Error();
      if (!data.recording || !prefs.enabled) {
        entry('flow',L('창작 흐름 참고가 멈춰 있어. 기억 지도의 창작 흐름에서 다시 켤 수 있어.','References are paused. Resume them in Creative patterns on the memory map.'));
        return;
      }
      const lines=data.items.filter(item=>!item.deferred&&!prefs.excluded.includes(item.topic)).map(({topic,current})=>
        topicName(topic)+'  ·  '+valueName(current.value)+'  '+current.count+'/'+current.days+L('일',' days'));
      entry('flow',lines.length?L('최근 작업일에 자주 고른 것들','Frequent choices on active days')+'\n'+lines.join('\n'):
        L('아직 여러 날에 걸쳐 반복된 선택이 없어.','No consistent pattern across several days yet.'));
    } catch {
      if(!reading.signal.aborted)entry('flow',L('지금은 기록을 확인할 수 없어. 잠시 후 다시 봐 줘.','Could not check your patterns. Try again shortly.'));
    } finally {reading=null;button.disabled=false;state();}
  }
  async function submit(event) {
    event.preventDefault();
    if (request) { request.abort();return; }
    const message=draft.value.trim();
    if (!message || !provider || lookup) return;
    const brain=provider;
    const recent=[];
    for(let i=history.length-1;i>=0 && recent.length<4 && history[i].brain===brain;i--)
      recent.unshift({message:history[i].message,reply:history[i].reply});
    const area=location.hash.slice(1).split(/[/?]/)[0];
    const payload={brain,message,history:recent,language:getLocale()==='ko'?'ko':'en',area:areas.includes(area)?area:'other'};
    request=new AbortController();
    const pending=entry('mine',message);
    draft.value='';grow();
    feedback(L('생각하는 중…','Thinking…'));
    state();
    try {
      const r=await fetch('/api/reminique/companion',{method:'POST',signal:request.signal,
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(payload)});
      const result=await r.json();
      if (!r.ok || !result.reply) throw new Error(result.error?.code);
      request.signal.throwIfAborted();
      const reply=result.reply;
      history.push({message,reply,brain});
      if (history.length>4) history.shift();
      entry('reply',reply);
      feedback();
      unread=!active;
    } catch (error) {
      pending.remove();
      draft.value=message;grow();
      if (request.signal.aborted) feedback(L('답변을 중단했어. 쓰던 문장은 남겨 뒀어.','Stopped. Your draft is still here.'));
      else if (error.message==='brain-changed') {
        provider=providerName='';
        feedback(L('연결 AI가 바뀌어 보내지 않았어. 다시 확인해 줘.','AI changed. Check again before sending.'),true);
      } else if (error.message==='companion-busy') feedback(L('다른 창의 답변이 끝나면 다시 보내 줘.','Wait for the reply in the other tab.'));
      else feedback(L('답변을 받지 못했어. 입력한 문장을 다시 보낼 수 있어.','No reply received. You can send your draft again.'),true);
    } finally {
      request=null;state();
      if (active && (document.activeElement===send || document.activeElement===document.body))
        draft.focus({preventScroll:true});
    }
  }
  function animate(opening) {
    flight?.cancel();
    if(isMotionReduced()) {box.hidden=!opening;return;}
    const r=box.getBoundingClientRect();
    const end={opacity:1,transform:'none'};
    const start={opacity:0,transform:`translate(${pref.left?'-':''}32px,${pref.y*innerHeight-r.y-r.height/2}px) scale(.24)`,filter:'blur(7px)'};
    flight=box.animate(opening?[start,end]:[end,start],{duration:opening?375:240,easing:'cubic-bezier(.2,.8,.2,1)'});
    flight.onfinish=()=>{if(!active)box.hidden=true;};
  }
  function modal() {return document.fullscreenElement || document.querySelector('dialog:modal');}
  function open() {
    if (modal()) return;
    if (active) {menu(false);draft.focus({preventScroll:true});return;}
    if (document.activeElement!==star) prior=document.activeElement;
    active=true;unread=false;
    box.hidden=false;box.inert=false;
    star.setAttribute('aria-expanded','true');
    position();state();grow();
    if (!log.children.length) light();
    animate(true);
    if (!request && !notice) void checkBrain();
    list.scrollTop=list.scrollHeight;
    draft.focus({preventScroll:true});
  }
  function close() {
    if (!active) return;
    active=false;
    menu(false);
    box.inert=true;
    star.setAttribute('aria-expanded','false');
    position();animate(false);
    if (!log.children.length) light(true);
    const el=prior?.isConnected && prior!==document.body?prior:star;
    if (!modal()) el.focus({preventScroll:true});
  }
  function summon() {
    if (modal()) return;
    if (pref.hidden) {pref.hidden=false;save();}
    open();
  }
  // Only the position and visibility persist. No transcript, summary or draft in storage.
  star.onpointerdown=e=>{
    if (!e.isPrimary || e.button!==0) return;
    prior=document.activeElement;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...pref}};
    star.setPointerCapture(e.pointerId);
  };
  star.onpointermove=e=>{
    if (e.pointerId!==drag?.id || (!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<7)) return;
    drag.moved=true;
    pref.left=e.clientX<innerWidth/2;
    pref.y=clamp(.04,e.clientY/innerHeight,.96);
    position();
  };
  let moved=false;
  star.onpointerup=e=>{
    if (e.pointerId!==drag?.id) return;
    moved=!!drag.moved;
    if(moved)save();
    drag=null;
  };
  star.onlostpointercapture=()=>{
    if(drag){Object.assign(pref,drag.start);drag=null;position();}
  };
  star.onclick=e=>{
    if(moved && e.detail){moved=false;return;}
    open();
  };
  $('[data-fold]').onclick=close;
  $('[data-options]').onclick=()=>menu(options.hidden);
  $('[data-side]').onclick=()=>{
    pref.left=!pref.left;save();position();menu(false);draft.focus();
  };
  $('[data-vanish]').onclick=()=>{pref.hidden=true;save();close();};
  $('[data-recheck]').onclick=()=>void checkBrain(true);
  $('[data-flow]').onclick=()=>void showFlow();
  $('[data-patterns]').onclick=()=>{menu(false);draft.focus();void showFlow();};
  $('[data-cancel]').onclick=()=>{confirmClear(false);$('[data-clear]').focus();};
  $('[data-clear]').onclick=()=>{
    if ($('[data-cancel]').hidden) {confirmClear(true);$('[data-cancel]').focus();return;}
    reading?.abort();history.length=0;log.replaceChildren();
    draft.value='';grow();menu(false);state();light();
    if (provider) feedback();
    draft.focus();
  };
  $('form').onsubmit=submit;
  draft.oninput=()=>{grow();state();};
  box.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.isComposing || event.keyCode===229) return;
    if(event.key==='Escape') {
      event.preventDefault();
      if (options.hidden) close();
      else {menu(false);$('[data-options]').focus();}
    } else if (event.target===draft && event.key==='Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!request && !send.disabled) $('form').requestSubmit();
    }
  });
  window.addEventListener('keydown',e=>{
    if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.code!=='KeyR' || e.repeat || modal()) return;
    e.preventDefault();e.stopImmediatePropagation();
    if (active) close();else summon();
  },true);
  window.addEventListener('awiw:call-companion',summon);
  window.addEventListener('awiw:languagechange',()=>{menu(false);translate();});
  window.addEventListener('pagehide',event=>{
    if (!event.persisted) {request?.abort();lookup?.abort();reading?.abort();}
  });
  translate();position();
}
