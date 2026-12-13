import { currentWork } from './reminique-continuity.js';
import { topicName,valueName } from './reminique-labels.js';

function add(parent,tag,text='',cls='') {
  const element=document.createElement(tag);
  element.className=cls;element.textContent=text;
  parent.append(element);
  return element;
}
function button(parent,text,onclick,cls='') {
  const b=add(parent,'button',text,cls);b.type='button';b.onclick=onclick;
  return b;
}
async function post(body,signal) {
  const r=await fetch('/api/reminique/dreams',{method:'POST',cache:'no-store',signal,
    headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:JSON.stringify(body)});
  if (!r.ok) throw new Error('Dream journal unavailable');
  return r.json();
}
const minute=60000;
export function mountDreams({shell,L,getLocale,insert,back,canIdle,wake}) {
  const box=shell.querySelector('#rmc-window'),panel=shell.querySelector('.rmc-dreams'),link=shell.querySelector('[data-dreams]');
  let viewing=false,running=null,isAuto=false,version=0,timer,watch;
  const date=stamp=>new Date(stamp).toLocaleDateString(getLocale(),{month:'short',day:'numeric'});
  function motion(on) {
    shell.classList.toggle('rmc-dreaming',on);
    wake();
  }
  function hide() {
    version++;viewing=false;clearTimeout(watch);
    panel.hidden=true;panel.replaceChildren();box.classList.remove('rmc-dream-view');
    if(!running)motion(false);
  }
  function stop() {
    if(running)running.abort();
    else void load({action:'stop'},'stopped');
  }
  function waiting() {
    panel.replaceChildren();
    const area=add(panel,'div','','rmc-drift');
    const header=add(area,'h2',L('꿈꾸는 중','Dreaming'));
    header.setAttribute('role','status');
    add(area,'p',L('저장한 기억 사이에서 뜻밖의 연결을 찾고 있어.','Looking for an unexpected connection between saved moments.'));
    button(area,L('깨우기','Wake up'),stop,'rmc-blue');
  }
  function error() {
    panel.replaceChildren();
    add(panel,'p',L('꿈 일지를 열 수 없어. 잠시 뒤 다시 봐 줘.','Could not open the dream journal.'));
    button(panel,L('다시 읽기','Try again'),()=>void load());
    button(panel,L('대화로','Back to chat'),back);
  }
  function render(data,index=0,notice='') {
    clearTimeout(watch);
    if (running || (data.running && notice!=='stopped')) {
      motion(true);waiting();
      if(!running)watch=setTimeout(()=>void load({action:'read'},notice),5000);
      return;
    }
    motion(false);panel.replaceChildren();panel.scrollTop=0;
    const {automatic,revision,enabled,dreams}=data;
    if (notice==='yesterday' || notice==='today') {
      const day=new Date();
      if(notice==='yesterday')day.setDate(day.getDate()-1);
      const found=dreams.findIndex(d=>new Date(d.stamp).toDateString()===day.toDateString());
      if(found>=0){index=found;notice='';}
    }
    const dream=dreams[index];
    const head=add(panel,'div','','rmc-dream-head');
    button(head,L('‹ 대화로','‹ Chat'),back);
    add(head,'h2',L('꿈 일지','Dream journal'));
    const auto=button(head,L('자동','Auto'),()=>void load({action:'auto',automatic:!automatic,revision}),'rmc-auto');
    auto.setAttribute('role','switch');auto.setAttribute('aria-checked',String(automatic));
    auto.setAttribute('aria-label',L('한가할 때 자동으로 꿈꾸기','Dream automatically when idle'));
    const start=(text,work={})=>{const b=button(panel,text,()=>void run(false,work),'rmc-start');b.disabled=!enabled;return b;};
    const status={
      yesterday:L('어제 남긴 꿈은 없어.','No dreams saved yesterday.'),
      today:L('오늘 남긴 꿈은 아직 없어.','No dreams saved today yet.'),
      empty:L('서로 이어 볼 수 있는 다른 작품이나 기억을 하나 더 남겨 줘.','I need another work or memory to make a connection.'),
      rest:L('다음 꿈을 기다리고 있어.','Waiting for the next dream.'),
      same:L('이 기억은 이미 돌아봤어. 새로운 순간이 쌓이면 다시 만날게.','I’ve explored that combination already. Let’s wait for a new memory.'),
      busy:L('먼저 하던 작업이 끝나면 다시 시도해 줘.','Try again once the current task finishes.'),
      stopped:L('깨어났어. 하던 작업을 계속해도 돼.','I’m awake. You can carry on.'),
      changed:L('기억이 달라져서 이번 꿈은 남기지 않았어.','The source memories changed. This dream wasn’t saved.'),
      failed:L('이번에는 생각을 정리하지 못했어. 잠시 후 다시 해 보자.','I couldn’t put the pieces together this time. Try again later.'),
    };
    const msg=enabled?status[notice||data.result]:L('기록, 앱 AI 자동 참고, 대화에서 기억하기를 켜면 꿈을 볼 수 있어.','Resume recording, automatic references and chat memory to see dreams.');
    if(msg)add(panel,'p',msg,'rmc-dream-note').setAttribute('role','status');
    if (dream) {
      const nav=add(panel,'div','','rmc-dream-date');
      const turn=step=>{render(data,index+step);panel.querySelector('article')?.focus({preventScroll:true});};
      const older=button(nav,'‹',()=>turn(1));
      older.setAttribute('aria-label',L('이전 꿈','Older dream'));older.disabled=index+1>=dreams.length;
      const time=new Date(dream.stamp).toLocaleTimeString(getLocale(),{hour:'2-digit',minute:'2-digit'});
      const engine=dream.engine==='local'?L('로컬 AI','Local AI'):L('모델 없이 연결','Without AI');
      add(nav,'span',date(dream.stamp)+'  '+time+'   ·   '+engine+'   ·   '+(index+1)+' / '+dreams.length);
      const newer=button(nav,'›',()=>turn(-1));
      newer.setAttribute('aria-label',L('다음 꿈','Newer dream'));newer.disabled=index===0;
      const article=add(panel,'article');article.tabIndex=-1;
      add(article,'p',dream.thought,'rmc-thought');
      add(article,'p',dream.idea,'rmc-idea');
      add(article,'p',dream.question,'rmc-question');
      const proof=add(article,'details');
      add(proof,'summary',L('이 꿈에 이어진 기억','Memories behind this dream')+' · '+dream.sources.length);
      const names={canvas:L('필름','Film'),image:L('그림','Image'),video:L('영상','Video'),music:L('음악','Music'),motion:L('동작','Motion'),
        edit:L('편집','Edit'),audio:L('소리','Audio'),voice:L('목소리','Voice'),character:L('캐릭터','Character'),
        preference:L('취향','Preference'),note:L('메모','Note'),pending:L('보류','Open'),plan:L('결정','Decision')};
      for (const item of dream.sources) {
        const row=add(proof,'div');
        add(row,'small',date(item.at)+' · '+names[item.kind]);
        const [topic,value]=item.label.split(' ');
        add(row,'div',item.kind==='preference'?topicName(topic)+' · '+valueName(value):item.label);
      }
      const controls=add(article,'div','','rmc-dream-tools');
      button(controls,L('아이디어를 입력창에 넣기','Add idea to draft'),()=>insert(dream.idea),'rmc-blue');
      const forget=button(controls,L('잊기','Forget'),()=>{
        forget.textContent=L('이 꿈을 지울까?','Delete this dream?');
        forget.onclick=()=>void load({action:'forget',id:dream.id});
        button(controls,L('취소','Cancel'),()=>render(data,index)).focus();
      });
    } else if (enabled) {
      const intro=add(panel,'div','','rmc-empty-dream');
      add(intro,'strong',L('어떤 기억이 서로 닿을까?','Which memories might meet?'));
      add(intro,'p',L('남겨 둔 결정이나 작품을 이어서 새로운 장면을 상상해 볼게.','I’ll bring saved decisions and creative work together to imagine a new scene.'));
    }
    const scope=currentWork();
    start(scope.work?L('이 작품으로 꿈꾸기','Dream about this work'):L('지금 꿈꾸기','Dream now'),scope);
    if(scope.work)start(L('전체 기억에서 찾기','Explore all memories'));
    const info=add(panel,'details','','rmc-about-dream');
    add(info,'summary',L('꿈을 꾸는 방식','How dreams work'));
    add(info,'p',L('앱이 열린 채 5분 정도 한가하면 하루에 한 번쯤, 작품 이름과 진행 상황, 별에 남긴 기억을 이 컴퓨터에서만 연결해. 작업이 시작되면 쉬어.','With the app open, after about five quiet minutes, I can connect titles, progress and saved memories about once a day. I pause for your work.'));
    add(info,'p',L('준비된 로컬 AI가 없으면 간단한 조합을 제안해. 구독 AI는 호출하지 않아. 꿈은 취향에 반영하지 않고 최근 30개만 간직해.','Without a local model I offer a simple exercise. No subscription AI calls. Dreams never teach preferences. The latest 30 are kept.'));
    if (dreams.length) {
      const clear=button(info,L('꿈 모두 지우기','Clear dream journal'),()=>{
        clear.textContent=L('모든 꿈을 지울까?','Delete all dreams?');
        clear.onclick=()=>void load({action:'clear'});
        button(info,L('취소','Cancel'),()=>render(data,index)).focus();
      });
    }
    link.classList.remove('rmc-unseen');
  }
  async function load(change={action:'read'},notice='') {
    const id=++version;
    try {
      const data=await post(change);
      if(!viewing || id!==version)return;
      render(data,0,notice);
      panel.querySelector('button')?.focus({preventScroll:true});
    } catch {if(viewing && id===version)error();}
  }
  function open(day='') {
    viewing=true;panel.hidden=false;
    box.classList.add('rmc-customizing','rmc-dream-view');
    shell.querySelector('[data-options]').setAttribute('aria-expanded','true');
    if(running) waiting();else void load({action:'read'},day);
  }
  async function run(auto,scope={}) {
    if(running)return;
    const task=running=new AbortController();
    isAuto=auto;
    motion(true);
    if(viewing)waiting();
    let data,notice='';
    try {
      data=await post({action:'run',language:getLocale()==='ko'?'ko':'en',auto,...scope},task.signal);
      if(!viewing && data.result==='created') link.classList.add('rmc-unseen');
    } catch {notice=task.signal.aborted?'stopped':'failed';}
    finally {
      running=null;isAuto=false;motion(false);
      if (viewing) {
        if(data?.dreams)render(data);else void load({action:'read'},notice);
      }
    }
  }
  const schedule=delay=>{clearTimeout(timer);timer=setTimeout(idle,delay);};
  async function idle() {
    if(canIdle() && !running && !document.fullscreenElement && !document.querySelector('dialog[open],#global-task-status:not([hidden])') &&
      !Array.from(document.querySelectorAll('video,audio')).some(media=>!media.paused && !media.muted)) await run(true);
    schedule(30*minute);
  }
  function activity(event) {
    if (running && !shell.contains(event.target)) running.abort();
    schedule(5*minute);
  }
  for(const name of ['pointerdown','keydown','wheel','input'])document.addEventListener(name,activity,{capture:true,passive:true});
  window.addEventListener('pagehide',()=>{clearTimeout(timer);running?.abort();});
  window.addEventListener('pageshow',()=>schedule(5*minute));
  schedule(5*minute);
  return {open,hide,stop,entered(){if(isAuto && running && !viewing)running.abort();}};
}
