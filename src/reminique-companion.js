import { invalidateSuggestions, starPreference as storageKey } from '../shared/image-pair.js';
import { koEn as L } from '../shared/i18n.js';
import { memoryData } from '../ui/data/reminique.js';
import { starFriend } from '../ui/parts/star/friend.ts';
import { observeMotion } from './motion.js';
import { createLight } from './reminique-light.js';
import { verdictLabel } from '../shared/reminique-forecast.js';
import { currentWork, displayedEditResult, comparisonLabel, localIntent, mountContinuity } from './reminique-continuity.js';
import { mountDreams } from './reminique-dreams.js';
import { mountImpressions } from './reminique-impressions.js';
import { mountAssociation } from './reminique-association.js';
import { mountExperience } from './reminique-experience.js';
import { mountPersonality } from './reminique-personality.js';
import { topicName, valueName } from '../shared/reminique-labels.js';

const areas=['home','assets','composer','character','director','edit','synavique','reminique','comfy','settings','civitai'];
function currentArea() {
  const area=location.hash.slice(1).split(/[/?]/)[0];
  return areas.includes(area)?area:'other';
}
const glyph={
  hide:'<path d="m5 9 7 7 7-7"/>',
  more:'<path d="M4 7h4m4 0h8M4 17h9m4 0h3"/><circle cx="10" cy="7" r="2.2"/><circle cx="15" cy="17" r="2.2"/>',
  send:'<path d="m4 11 16-7-6 16-3-7-7-2Zm7 2 9-9"/>',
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
  const pref=locationPreference();
  const shell=document.createElement('div');
  shell.className='rmc';
  shell.innerHTML=`<button class="rmc-star" type="button" aria-controls="rmc-window" aria-expanded="false" aria-keyshortcuts="Alt+Shift+R">
    </button>
    <div class="rmc-scene"><div class="rmc-shade" aria-hidden="true"></div>
    <section id="rmc-window" role="dialog" aria-labelledby="rmc-name" hidden>
      <div class="rmc-presence" aria-hidden="true"></div>
      <header><strong id="rmc-name"></strong><small class="rmc-ai"></small>
      <button type="button" data-options aria-expanded="false" aria-controls="rmc-options">${icon('more')}</button>
      <button type="button" data-fold>${icon('hide')}</button></header>
      <button type="button" class="rmc-association" hidden>
        <svg viewBox="0 0 48 32" aria-hidden="true"><path d="M5 21C5 7 33 2 43 12S13 34 5 21ZM5 21Q22 8 43 12"/>
          <circle cx="5" cy="21" r="3"/><circle cx="43" cy="12" r="3"/></svg>
        <span><small></small><strong></strong></span>
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M7 4l5 5-5 5"/></svg>
      </button>
      <div id="rmc-options" hidden>
        <button type="button" data-saved></button><button type="button" data-personality></button><button type="button" data-experience></button><p data-scope></p><button type="button" data-patterns></button><button type="button" data-side></button><button type="button" data-vanish></button>
        <button type="button" data-clear></button><button type="button" data-cancel hidden></button>
      </div>
      <div class="rmc-memories" hidden></div>
      <section class="rmc-personality" hidden></section>
      <section class="rmc-dreams" aria-live="polite" hidden></section>
      <section class="rmc-dreams rmc-senses" aria-live="polite" hidden></section>
      <div class="rmc-scroll" tabindex="0">
        <div class="rmc-hello"><h2></h2><button type="button" data-resume hidden></button>
          <button type="button" data-flow>${icon('flow')}<span></span></button></div>
        <div role="log" aria-live="polite" aria-relevant="additions"></div>
      </div>
      <div class="rmc-status" role="status"><span></span><button type="button" data-recheck hidden></button></div>
      <form><textarea rows="1" maxlength="2000" spellcheck="true"></textarea><button type="submit"></button></form>
      <small class="rmc-foot"><button type="button" data-recall></button><button type="button" data-dreams><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14a8.75 8.75 0 0 1-10-11 9.1 9.1 0 1 0 10 11Z"/><path d="M17 3v6m-3-3h6"/></svg><b></b></button><span></span></small>
    </section></div>`;
  document.body.append(shell);
  const $=key=>shell.querySelector(key);
  const star=$('.rmc-star'),box=$('#rmc-window'),draft=$('textarea'),send=$('[type=submit]');
  const list=$('.rmc-scroll'),log=$('[role=log]'),options=$('#rmc-options');
  const light=createLight(shell,isMotionReduced),presence=$('.rmc-presence');
  const sense=document.createElement('button');
  sense.type='button';sense.dataset.observe='';$('[data-dreams]').before(sense);
  let active=false,asked=false,prior,drag,flight,request,lookup,reading,provider='',providerName='',notice='',unread=false;
  observeMotion(()=>{
    light.syncMotion();
    if (!active && isMotionReduced() && flight?.playState==='running') flight.finish();
  });
  const history=[];
  let invitation='';
  const draftSources=new Map();
  const proposals=new Map();
  function insert(text,memoryId,proposal) {
    menu(false);
    const next=draft.value+(draft.value?'\n':'')+text;
    if(next.length>draft.maxLength) feedback(L('입력창에 자리가 부족해. 초안을 조금 줄여 줘.','Shorten your draft to make room.'));
    else {
      if(typeof memoryId==='string')draftSources.set(memoryId,text);
      if(proposal)proposals.set(proposal.receipt,{text,scope:proposal.scope});
      draft.value=next;grow();state();
    }
    draft.focus({preventScroll:true});
  }
  const back=()=>{menu(false);draft.focus({preventScroll:true});};
  const experience=mountExperience({L,box,log,menu,options});
  const personality=mountPersonality({shell,light,L,getLocale,back});
  function character(){
    menu(false);
    personality.show();
  }
  const dreams=mountDreams({shell,L,getLocale,insert,back,close,wake:light.wake,
    openImpressions:()=>{dreams.hide();impressions.open();},
    canIdle:()=>!active&&!request&&!draft.value&&!drag&&!impressions.busy()});
  const association=mountAssociation({shell,L,enabled:()=>!pref.hidden,
    present:(scope,proposal)=>impressions.connections(scope,back,undefined,false,proposal),leave:()=>menu(false),cancelIdle:()=>impressions.cancelIdle()});
  const impressions=mountImpressions({shell,L,getLocale,back,close,wake:light.wake,association,insert,
    canIdle:()=>!active&&!request&&!draft.value&&!drag&&!shell.classList.contains('rmc-dreaming'),
    dream:id=>{impressions.hide();dreams.fromImpression(id);}});
  const continuity=mountContinuity({shell,L,getLocale,association,
    showProposal:proposal=>{open();if(active)association.open(proposal);},
    connections:()=>{continuity.hide();impressions.connections({},memories);},
    dreams,impressions,hear:visit=>{open();if(active)dreams.hear(visit);},
    wonder:id=>{open();if(active)impressions.open(id);},
    available:()=>!active&&!drag&&!pref.hidden&&!request&&!unread&&!draft.value&&!invitation&&!impressions.busy(),
    accept:(kind,name)=>{
      invitation=kind;
      open();
      const focus={
        image:L('구도랑 빛 중에 어디부터 같이 볼까?','Want to start with framing or light?'),
        video:L('움직임이랑 장면 분위기 중에 뭐부터 이야기해 볼까?','Shall we start with motion or mood?'),
        canvas:L('어느 장면이야? 앞뒤 장면이랑 같이 생각해 보자.','Which scene? We can think about how it connects to the others.'),
        music:L('리듬이랑 멜로디 중에 뭐부터 이야기해 볼까?','Want to talk about rhythm or melody first?'),
      };
      entry('flow',focus[kind]||L(name+' 작업에서 어디부터 같이 생각해 볼까?','Where shall we start with your '+name+'?'));
    },
    back,insert,
  });
  function save() {
    try {localStorage.setItem(storageKey,JSON.stringify(pref));} catch {}
  }
  function position() {
    shell.classList.toggle('rmc-left',pref.left);
    star.style.setProperty('--point',(pref.y*100)+'%');
    star.hidden=pref.hidden || active || asked;
    box.parentElement.style.top=`clamp(8px,calc(${pref.y*100}% - var(--height) / 2),calc(100% - var(--height) - 8px))`;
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
    if (shell.classList.contains('rmc-busy')!==busy) {
      shell.classList.toggle('rmc-busy',busy);light.wake();
    }
    star.classList.toggle('rmc-new',unread);
    label(star,(unread?L('새 답변','New reply'):busy?L('답변 준비 중','Preparing a reply'):L('레미니크 부르기','Call Reminique'))+
      L(' · 드래그로 이동',' · Drag to move')+' (Alt+Shift+R)');
    $('.rmc-ai').textContent=lookup?L('연결 확인 중','Checking AI'):providerName;
    send.innerHTML=icon(busy?'stop':'send');
    send.disabled=!busy && (!draft.value.trim() || ((!provider || !!lookup) && !localIntent(draft.value,!provider&&!lookup)));
    label(send,busy?L('답변 중단','Stop reply'):L('보내기','Send'));
    $('[data-clear]').disabled=busy || (!history.length && !log.children.length && !draft.value);
    $('[data-patterns]').disabled=busy || !!reading;
    $('[data-personality]').disabled=$('[data-experience]').disabled=busy;
    $('[data-recall]').disabled=$('[data-saved]').disabled=busy;
    $('[data-dreams]').disabled=busy;
    sense.disabled=busy;
    $('.rmc-association').disabled=busy;
    draft.readOnly=busy;
    const chatting=!!log.children.length;
    if (box.classList.contains('rmc-chatting')!==chatting) {
      const from=light.origin();
      box.classList.toggle('rmc-chatting',chatting);
      if(active)light.move(presence,from);
    }
  }
  function confirmClear(ask) {
    $('[data-cancel]').hidden=!ask;
    $('[data-clear]').textContent=ask?L('초안과 대화를 지울까요?','Clear draft and chat?'):L('이 대화 지우기','Clear this chat');
  }
  function menu(show) {
    association.reset();
    experience.hide();
    personality.hide();
    impressions.hide();
    dreams.hide();
    continuity.hide();
    confirmClear(false);
    options.hidden=!show;
    box.classList.toggle('rmc-customizing',show);
    $('[data-options]').setAttribute('aria-expanded',String(show));
    if (show) $('[data-saved]').focus({preventScroll:true});
    if (!show && active && !log.children.length) void continuity.greeting(currentArea());
  }
  function memories() {
    impressions.hide();
    dreams.hide();
    options.hidden=true;
    box.classList.add('rmc-customizing');
    $('[data-options]').setAttribute('aria-expanded','true');
    void continuity.show();
  }
  function translate() {
    $('#rmc-name').textContent=L('레미니크','Reminique');
    label($('[data-fold]'),L('접기','Minimize')+' (Esc)');
    label($('[data-options]'),L('대화 설정','Chat options'));
    $('[data-saved]').textContent=L('기억 보기와 먼저 말 걸기','Memories and check-ins');
    $('[data-personality]').textContent=L('성격과 빛','Personality & light');
    $('[data-experience]').textContent=L('제안 경험','Proposal history');
    $('[data-scope]').textContent=L('표시된 AI에는 같은 AI와 나눈 최근 네 번의 문답과 작업 영역 종류를 보내. 자동 참고가 켜져 있으면 관련 흐름, 직접 말한 취향과 말투 지침도 참고해. 비슷한 문제에는 다른 작품에서 도움이 됐던 방법 하나와 이번에 피할 방법을 원문 없이 보낼 수 있어. 제안 직후 알려 준 실패는 그 작품에만 기억해. 모든 작품에서 빼 달라고 하면 전체에 적용해. 화면과 파일은 보내지 않아. 대화를 지워도 성격 기록과 따로 남긴 기억과 이미 AI에 보낸 내용은 남을 수 있어.',
      'The AI shown receives the last four exchanges with that AI and the workspace type. Auto can add patterns, preferences and voice guidance. For similar problems it can share one technique that helped across works and methods to avoid, without quotes. Feedback on the last suggestion stays with this work unless you explicitly rule it out for all works. No screen or files. Clearing chat leaves personality records and saved memories and may not remove content already sent to the AI.');
    $('[data-side]').textContent=L('반대쪽으로 옮기기','Move to the other side');
    $('[data-vanish]').textContent=L('별 숨기기','Hide star')+' · '+L('다시 부르기','Recall')+' Alt+Shift+R';
    $('[data-cancel]').textContent=L('취소','Cancel');
    $('[data-recheck]').textContent=L('다시 확인','Check again');
    $('[data-patterns]').textContent=$('[data-flow] span').textContent=L('내 창작 흐름 보기','See my creative patterns');
    personality.greet();
    draft.placeholder=L('레미니크에게 말 걸기','Talk to Reminique');
    draft.setAttribute('aria-label',draft.placeholder);
    $('[data-recall]').textContent=L('별에 남긴 기억','Memories');
    $('[data-dreams] b').textContent=L('꿈 일지','Dreams');
    sense.textContent=L('작품 감상','Impressions');
    $('.rmc-foot span').textContent=L('대화는 이 탭에서만','Chat in this tab only');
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
      const result=await memoryData.brain(force,lookup.signal);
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
      const data=await memoryData.brief(reading.signal),prefs=data.reference;
      if (reading.signal.aborted) return;
      if (data.unavailable) throw new Error();
      if (!data.recording || !prefs.enabled) {
        entry('flow',L('창작 흐름 참고가 멈춰 있어. 기억 지도의 창작 흐름에서 다시 켤 수 있어.','References are paused. Resume them in Creative patterns on the memory map.'));
        return;
      }
      const lines=data.items.filter(item=>!item.deferred&&!prefs.excluded.includes(item.topic)).map(({topic,current,stated,steady})=>
        topicName(topic)+'  ·  '+valueName(current.value)+'  '+(stated?L('직접 말함','Stated'):(steady?L('꾸준히 · ','Consistent · '):'')+current.count+'/'+current.days+L('일',' days')));
      entry('flow',lines.length?L('지금 참고하는 취향과 창작 흐름','Current preferences and patterns')+'\n'+lines.join('\n'):
        L('아직 여러 날에 걸쳐 반복된 선택이 없어.','No consistent pattern across several days yet.'));
    } catch {
      if(!reading.signal.aborted)entry('flow',L('지금은 기록을 확인할 수 없어. 잠시 후 다시 봐 줘.','Could not check your patterns. Try again shortly.'));
    } finally {reading=null;button.disabled=false;state();}
  }
  async function submit(event) {
    event.preventDefault();
    if (request) { request.abort();return; }
    const message=draft.value.trim();
    const intent=localIntent(message,!provider&&!lookup);
    if(intent&&!intent.episode)memoryData.endRecall();
    if(intent){draftSources.clear();proposals.clear();}
    if(intent?.action==='association'||intent?.action==='propose'||intent?.scoped){
      draft.value='';grow();state();association.open(intent.action==='propose'?{request:true}:undefined);return;
    }
    if(intent?.action==='connections'){
      draft.value='';grow();state();
      impressions.connections({},back,undefined,intent.search);return;
    }
    if(intent?.action==='recall'){
      draft.value='';grow();state();continuity.recall(intent,currentArea());return;
    }
    if(intent?.action==='personality'){
      draft.value='';grow();state();character();return;
    }
    if(['observe','taste','wonder'].includes(intent?.action)){
      draft.value='';grow();state();impressions.open(intent.action==='wonder'?'wonder':intent.action==='taste');return;
    }
    if (intent?.action==='dream') {
      draft.value='';grow();state();dreams.open(intent.day);return;
    }
    if (!message || ((!provider || lookup) && !intent)) return;
    const brain=provider;
    const recent=[];
    const scope=currentWork(),scopeId=scope.work?scope.work.kind+'/'+scope.work.id:'';
    for(let i=history.length-1;i>=0 && recent.length<4 && history[i].brain===brain && history[i].scopeId===scopeId;i--)
      recent.unshift({message:history[i].message,reply:history[i].reply});
    const payload={brain,message,history:recent,language:getLocale(),area:currentArea(),...scope};
    const displayed=displayedEditResult(scope.work);
    if(displayed)payload.displayed=displayed;
    const lines=new Set(message.split('\n'));
    const reused=[...draftSources].filter(([,text])=>lines.has(text)).map(([id])=>id);
    if(reused.length)payload.reused=reused;
    const asset=association.scope()?.asset;
    const receipts=[...proposals].filter(([,p])=>lines.has(p.text)&&(p.scope.work?
      p.scope.work.id===scope.work?.id&&p.scope.work.kind===scope.work?.kind:asset&&p.scope.asset===asset));
    if(receipts.length){
      payload.proposals=receipts.slice(-12).map(([id])=>id);
      if(asset)payload.asset=asset;
    }
    if(invitation)payload.invitation=invitation;
    request=new AbortController();
    const pending=entry('mine',message);
    draft.value='';grow();
    feedback(L('생각하는 중…','Thinking…'));
    state();
    try {
      if (intent) {
        const answer=await continuity.local(intent,payload.area,request.signal);
        request.signal.throwIfAborted();
        if(typeof answer==='string')entry('flow',answer);
        else {
          const turn=entry('flow','');
          answer.render(turn);
          turn.scrollIntoView({block:'nearest'});
        }
        feedback();unread=!active;
        personality.sync();
        return;
      }
      const result=await memoryData.companion(payload,request.signal);
      if (!result.reply) throw new Error(result.error?.code);
      request.signal.throwIfAborted();
      const reply=result.reply;
      draftSources.clear();proposals.clear();
      invitation='';
      if(!result.forecast)history.push({message,reply,brain,scopeId});
      if (history.length>4) history.shift();
      entry('reply',reply);
      const now=scopeId&&(result.verdict||result.comparison)&&currentWork().work;
      const same=now&&scopeId===now.kind+'/'+now.id&&displayedEditResult(now)===displayed;
      if(same&&result.comparison)entry('receipt',comparisonLabel(result.comparison,L));
      for(const row of result.experiences||[])experience.receipt(row);
      list.scrollTop=list.scrollHeight;
      if(/ㅋ{2,}|ㅎ{2,}|하하+|\b(?:haha|lol)\b|😂|🤣/iu.test(message))personality.sparkle();
      personality.sync();
      if(result.saved) {
        const saved=entry('receipt',
          result.verdict&&same?verdictLabel(result.verdict,L):
          result.saved==='failed'?L('기억을 남기지 못했어.','Could not save this memory.'):
          result.saved==='skipped'?L('더 최근에 말해 준 내용을 유지했어.','I kept the newer feedback.'):
          result.withheld?topicName(result.withheld.topic)+' · '+valueName(result.withheld.value)+L(' · 30일간 자동 참고에서 뺄게.',' · Auto paused for 30 days.'):
          result.saved==='trial'?L('이 작품의 설정과 네가 알려준 결과를 함께 기억했어.','Saved the result with this work’s settings.'):
          result.saved==='outcome'?L('조건을 바꿔 다시 시도한 결과를 앞선 경험과 연결했어.','Linked this result to the earlier attempt.'):
          result.saved==='remedy'?L('이 방법을 언제 피할지 기억해 뒀어.','Saved when to avoid this method.'):
          result.saved==='solution'?L('이 작업을 멈춘 이유와 해결 방법을 함께 기억했어.','Saved the solution with the original interruption.'):
          result.saved==='pending'?L('아직 정하지 않은 일로 남겨 뒀어.','Saved as an open question.'):
          result.saved==='plan'?L('결정을 여기에 기억해 뒀어.','Saved your decision locally.'):L('말해 준 내용을 30일간 기억할게.','I’ll remember that for 30 days.'));
        const review=document.createElement('button');
        review.type='button';review.textContent=L('확인','Review');review.onclick=memories;
        saved.append(' ',review);list.scrollTop=list.scrollHeight;
      }
      feedback();
      unread=!active;
    } catch (error) {
      pending.remove();
      draft.value=message;grow();
      if (request.signal.aborted) feedback(L('답변을 중단했어. 쓰던 문장은 남겨 뒀어.','Stopped. Your draft is still here.'));
      else if(intent) feedback(continuity.failure(error));
      else if ((error.code??error.message)==='brain-changed') {
        provider=providerName='';
        feedback(L('연결 AI가 바뀌어 보내지 않았어. 다시 확인해 줘.','AI changed. Check again before sending.'),true);
      } else if ((error.code??error.message)==='companion-busy') feedback(L('다른 창의 답변이 끝나면 다시 보내 줘.','Wait for the reply in the other tab.'));
      else feedback(L('답변을 받지 못했어. 입력한 문장을 다시 보낼 수 있어.','No reply received. You can send your draft again.'),true);
    } finally {
      request=null;state();
      if (active && (document.activeElement===send || document.activeElement===document.body))
        draft.focus({preventScroll:true});
    }
  }
  function modal() {return document.fullscreenElement || document.body.hasAttribute('data-shadow-modal') || document.querySelector('dialog:modal');}
  // It leaves its corner, and comes back when it is told to.
  const taken=()=>({from:light.origin(),shape:light.shape(),back:()=>{asked=false;position();light.move(star);}});
  window.addEventListener('awiw:star-out',({detail})=>{if(!active&&!asked&&!drag&&!pref.hidden&&!modal()){detail.taken=taken();asked=true;position();}});
  window.addEventListener('awiw:star-quiet',({detail})=>shell.classList.toggle('rmc-quiet',detail.quiet));
  async function press() {
    if (modal()) return;
    if (starFriend.speaking) await starFriend.aside();
    else if (!active&&!asked&&await starFriend.called(open)) return;
    open();
  }
  function open() {
    if (modal()) return;
    // A screen where something is made takes the star in: it sees what is on it.
    const ask=new CustomEvent('awiw:ask-star',{cancelable:true,detail:taken()});
    if (!active) {
      const was=asked;asked=true;
      if (!window.dispatchEvent(ask)) {continuity.dismiss();position();return;}
      asked=was;
    }
    continuity.dismiss();
    if (active) {menu(false);draft.focus({preventScroll:true});return;}
    if (document.activeElement!==star) prior=document.activeElement;
    const from=light.origin();
    flight?.cancel();
    active=true;unread=false;
    association.refresh();
    personality.sync();
    if (!log.children.length) void continuity.greeting(currentArea());
    box.hidden=false;box.inert=false;
    star.setAttribute('aria-expanded','true');
    position();state();grow();
    light.move(presence,from);
    if (!request && !notice) void checkBrain();
    list.scrollTop=list.scrollHeight;
    draft.focus({preventScroll:true});
  }
  function close() {
    if (!active) return;
    const from=light.origin();
    active=false;
    void continuity.greeting();
    menu(false);
    box.inert=true;
    star.setAttribute('aria-expanded','false');
    position();light.move(star,from);personality.sync();
    if (isMotionReduced()) box.hidden=true;
    else {
      flight=box.parentElement.animate([{opacity:1},{opacity:0}],{duration:210,easing:'ease-out'});
      flight.onfinish=()=>{if(!active)box.hidden=true;};
    }
    const el=prior?.isConnected && prior!==document.body?prior:star;
    if (!modal()) el.focus({preventScroll:true});
  }
  function summon() {
    if (modal()) return;
    if (pref.hidden) {pref.hidden=false;save();}
    void press();
  }
  // Only the position and visibility persist in this browser.
  star.onpointerdown=e=>{
    if (!e.isPrimary || e.button!==0) return;
    prior=document.activeElement;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...pref}};
    star.setPointerCapture(e.pointerId);
  };
  star.onpointermove=e=>{
    if (e.pointerId!==drag?.id || (!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<7)) return;
    drag.moved=true;
    continuity.dismiss();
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
    void press();
  };
  $('[data-fold]').onclick=close;
  $('[data-options]').onclick=()=>menu(options.hidden);
  $('[data-recall]').onclick=$('[data-saved]').onclick=memories;
  $('[data-personality]').onclick=character;
  $('[data-experience]').onclick=()=>experience.open();
  $('[data-dreams]').onclick=()=>dreams.open();
  sense.onclick=impressions.open;
  draft.addEventListener('input',dreams.entered);
  $('[data-side]').onclick=()=>{
    pref.left=!pref.left;save();position();menu(false);draft.focus();
  };
  $('[data-vanish]').onclick=()=>{pref.hidden=true;save();invalidateSuggestions();close();};
  $('[data-recheck]').onclick=()=>void checkBrain(true);
  $('[data-flow]').onclick=()=>void showFlow();
  $('[data-patterns]').onclick=()=>{menu(false);draft.focus();void showFlow();};
  $('[data-cancel]').onclick=()=>{confirmClear(false);$('[data-clear]').focus();};
  $('[data-clear]').onclick=()=>{
    if ($('[data-cancel]').hidden) {confirmClear(true);$('[data-cancel]').focus();return;}
    request?.abort();memoryData.endRecall();
    reading?.abort();history.length=0;draftSources.clear();proposals.clear();invitation='';log.replaceChildren();
    draft.value='';grow();menu(false);state();
    if (provider) feedback();
    draft.focus();
  };
  $('form').onsubmit=submit;
  draft.oninput=()=>{
    for(const [id,text] of draftSources)if(!draft.value.includes(text))draftSources.delete(id);
    for(const [id,{text}] of proposals)if(!draft.value.includes(text))proposals.delete(id);
    grow();state();light.wake();
  };
  box.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.isComposing || event.keyCode===229) return;
    if(event.key==='Escape') {
      event.preventDefault();
      if (!box.classList.contains('rmc-customizing')) close();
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
  window.addEventListener('storage',event=>{
    if(event.key!==storageKey&&event.key!==null)return;
    Object.assign(pref,locationPreference());
    if(pref.hidden)continuity.dismiss();
    position();association.sync();
  });
  window.addEventListener('awiw:call-companion',summon);
  window.addEventListener('hashchange',()=>{
    invitation='';
    if (active && !log.children.length) void continuity.greeting(currentArea());
  });
  window.addEventListener('awiw:languagechange',()=>{menu(false);translate();});
  window.addEventListener('pagehide',event=>{
    if (!event.persisted) {request?.abort();lookup?.abort();reading?.abort();}
  });
  translate();position();light.move(star);association.sync();
}
