import { localDay } from '../shared/local-day.js';
import { currentWork } from './reminique-continuity.js';
import { topicName,valueName } from './reminique-labels.js';
import { mountReflections } from './reminique-reflections.js';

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
export function mountDreams({shell,L,getLocale,insert,back,close,canIdle,wake,openImpressions}) {
  const box=shell.querySelector('#rmc-window'),panel=shell.querySelector('.rmc-dreams'),link=shell.querySelector('[data-dreams]');
  let viewing=false,running=null,isAuto=false,version=0,timer,watch,writing=false,reviewed='';
  const matches=work=>{const now=currentWork().work;return work?.id===now?.id && work?.kind===now?.kind;};
  const reviews=mountReflections({panel,L,post,button,add,lang:()=>getLocale()==='ko'?'ko':'en',
    clearPanel,openImpressions,wake,readDream:async(id,signal)=>
      (await post({action:'read'},signal)).dreams.find(d=>d.id===id)});
  function clearPanel(){
    reviews.stop();
    for(const player of panel.querySelectorAll('audio,video'))player.pause();
    panel.replaceChildren();
  }
  const date=stamp=>new Date(stamp).toLocaleDateString(getLocale(),{month:'short',day:'numeric'});
  function motion(on) {
    shell.classList.toggle('rmc-dreaming',on);
    wake();
  }
  function hide() {
    version++;viewing=false;clearTimeout(watch);
    panel.hidden=true;clearPanel();box.classList.remove('rmc-dream-view');
    if(!running)motion(false);
  }
  function stop() {
    if(running)running.abort();
    else void load({action:'stop'},'stopped');
  }
  function waiting() {
    clearPanel();
    const area=add(panel,'div','','rmc-drift');
    const header=add(area,'h2',L('꿈꾸는 중','Dreaming'));
    header.setAttribute('role','status');
    add(area,'p',L('저장한 기억 사이에서 뜻밖의 연결을 찾고 있어.','Looking for an unexpected connection between saved moments.'));
    button(area,L('깨우기','Wake up'),stop,'rmc-blue');
  }
  function error() {
    clearPanel();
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
    motion(false);clearPanel();panel.scrollTop=0;
    const {automatic,revision,enabled,dreams}=data;
    if (notice==='yesterday' || notice==='today') {
      const day=new Date();
      if(notice==='yesterday')day.setDate(day.getDate()-1);
      const target=localDay(day);
      const found=dreams.findIndex(d=>localDay(d.stamp)===target);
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
      gone:L('그 작품이나 기억이 달라져서 이 꿈은 다시 확인해야 해.','This work or memory changed. Reopen the journal to check it.'),
      added:L('필름에 카드를 하나 놓았어. 연결은 네가 원할 때 해 줘.','Saved one card on the film canvas. Connect it when you’re ready.'),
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
    const scope=currentWork();
    if (dream && notice!=='gone') {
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
      const work=dream.visit && matches(data.work)?data.work:null;
      if(work){
        const line=dream.visit.result?L('그때 같이 꺼낸 카드와 연결된 결과가 있어.','A card connected to this dream has a result.'):
          dream.visit.used?L('이 작품에 썼다고 알려 준 아이디어야.','You told me you used this idea here.'):
          dream.visit.slots.length?L('이 꿈에서 가져온 카드가 필름에 있어.','This dream has a card on your film canvas.'):
          L('지금 열어 둔 작품과 이어진 꿈이야.','A dream connected to the work you have open.');
        add(article,'small',line,'rmc-trace');
        if(dream.visit.focus)button(article,dream.visit.result?L('연결된 결과 보기','See the result'):L('필름에서 카드 보기','Find card on film'),async()=>{
          try {
            const latest=await post({action:'read',work});
            const focus=latest.dreams.find(d=>d.id===dream.id)?.visit?.focus;
            if(!article.isConnected)return;
            if(!matches(work) || !focus || (dream.visit.result && !focus.to))throw new Error();
            const detail={board:work.id,focus};
            document.querySelector('[data-reminique-board]')?.dispatchEvent(new CustomEvent('awiw:reminique-focus',{detail}));
            if(detail.shown)close();else throw new Error();
          }catch{if(article.isConnected)void load({action:'read'},'gone');}
        },'rmc-blue');
      }
      if(dream.pastDecision)add(article,'small',L('예전 선택에서 나온 꿈이야.','This dream drew on an earlier choice.'),'rmc-trace');
      if(dream.restingMemory)add(article,'small',L('지금은 쉬고 있는 기억에서 나온 꿈이야.','This dream drew on a memory that’s now resting.'),'rmc-trace');
      add(article,'p',dream.thought,'rmc-thought');
      add(article,'p',dream.idea,'rmc-idea');
      add(article,'p',dream.question,'rmc-question');
      const revisit=button(article,dream.reflection?L('다시 보니 · 내 생각 보기','Read my reflection'):
        dream.outcome?L('연결된 결과와 돌아보기','Reflect on the linked result'):L('결과와 돌아보기','Reflect on a result'),()=>{
        ++version;clearTimeout(watch);
        reviews.show(dream,()=>{
          reviews.stop();
          void load({action:'read'},'return',dream.id);
        });
      },'rmc-reflect');
      if(dream.reflection)revisit.classList.add('rmc-reflected');
      if(dream.pastDecision||dream.restingMemory)revisit.hidden=true;
      const cardButton=(parent,slot,label)=>{
        if(work?.kind!=='canvas')return;
        if(dream.visit.slots.includes(slot)){
          add(parent,'small',L('필름에 놓은 카드','Already on your canvas'),'rmc-placed');
          return;
        }
        const create=button(parent,label,()=>{
          const confirmation=add(parent,'div','','rmc-confirm-card');
          create.after(confirmation);
          create.hidden=true;
          add(confirmation,'small',L('지금 열린 필름에 새 카드 하나를 저장해. 생성은 시작하지 않아.','Save one new card to this film. No generation will run.'));
          let mode;
          if(dream.sources[slot]?.kind==='audio'){
            mode=add(confirmation,'select');
            mode.setAttribute('aria-label',L('소리 카드 종류','Audio card type'));
            add(mode,'option',L('음악','Music')).value='music';
            add(mode,'option',L('음성','Voice')).value='voice';
          }
          const yes=button(confirmation,L('카드 추가','Add card'),async()=>{
            if(writing)return;
            const generation=version;
            const request={work,id:dream.id,slot};
            let saved=false;
            writing=true;yes.disabled=true;cancel.disabled=true;
            try{
              if(!matches(work))throw new Error();
              const card=await post({action:'card',...request});
              if(!viewing || version!==generation || !parent.isConnected || !matches(work))return;
              const host=document.querySelector('[data-reminique-board]');
              const detail={board:work.id,card,mode:mode?.value};
              host?.dispatchEvent(new CustomEvent('awiw:reminique-card',{detail}));
              const node=await detail.saved;
              if(!node)throw new Error();
              saved=true;
              await post({action:'linked',...request,node});
              if(viewing && version===generation)await load({action:'read'},'added',dream.id);
            }catch{
              if(!confirmation.isConnected)return;
              confirmation.replaceChildren();
              add(confirmation,'small',saved?L('카드는 저장했지만 꿈과 연결하지 못했어.','Card saved. Could not link it to this dream.'):
                L('추가를 확인하지 못했어. 현재 필름과 저장 상태를 확인해 줘.','Check the open film and save status before trying again.'));
            }finally{writing=false;}
          },'rmc-blue');
          const cancel=button(confirmation,L('취소','Cancel'),()=>{confirmation.remove();create.hidden=false;create.focus();});
          cancel.focus();
        },'rmc-blue');
      };
      cardButton(article,-1,L('아이디어를 필름에 놓기','Put this idea on the canvas'));
      const proof=add(article,'details');
      add(proof,'summary',L('이 꿈에 이어진 기억','Memories behind this dream')+' · '+dream.sources.length);
      const names={canvas:L('필름','Film'),image:L('그림','Image'),video:L('영상','Video'),music:L('음악','Music'),motion:L('동작','Motion'),
        edit:L('편집','Edit'),audio:L('소리','Audio'),voice:L('목소리','Voice'),character:L('캐릭터','Character'),
        preference:L('취향','Preference'),note:L('메모','Note'),pending:L('보류','Open'),plan:L('결정','Decision')};
      for (const [slot,item] of dream.sources.entries()) {
        const row=add(proof,'div');
        add(row,'small',date(item.at)+' · '+names[item.kind]);
        const [topic,value]=item.label.split(' ');
        add(row,'div',item.kind==='preference'?topicName(topic)+' · '+valueName(value):item.label);
        if(item.details.sample)add(row,'p',item.details.sample.view);
        if(item.work && !matches(item.work)){
          const {kind,id}=item.work;
          const route=({canvas:'director/film',edit:'edit/video',character:'composer/character-studio'})[kind]||'composer/'+kind;
          const query=kind==='canvas'?'board':kind==='video'?'project':'work';
          button(row,L('작품 열기','Open work'),()=>{close();location.hash=route+'?'+query+'='+encodeURIComponent(id);},'rmc-blue');
        }
        if(item.assetId) {
          const preview=button(row,item.kind==='audio'?L('들어보기','Listen'):L('미리 보기','Preview'),async()=>{
            preview.disabled=true;
            try {
              const latest=await post({action:'read'});
              const asset=latest.dreams.find(d=>d.id===dream.id)?.sources[slot];
              if(!row.isConnected)return;
              if(asset?.assetId!==item.assetId || asset.kind!==item.kind)throw new Error();
              preview.remove();
              const media=add(row,item.kind==='image'?'img':item.kind,'','rmc-original');
              if(item.kind==='image')media.alt=item.label;
              else {media.controls=true;media.preload='metadata';media.playsInline=true;}
              media.onerror=()=>{media.replaceWith(document.createTextNode(L('지금은 원본을 열 수 없어.','Original unavailable.')));};
              media.src='/api/gallery/images/'+encodeURIComponent(item.assetId)+'/'+(item.kind==='image'?'thumbnail':'file');
              media.scrollIntoView({block:'nearest'});
              cardButton(row,slot,L('이 자료를 필름에 놓기','Put this on the canvas'));
            }catch{preview.textContent=L('원본을 확인할 수 없어.','Original unavailable.');}
          },'rmc-blue');
        }
      }
      const controls=add(article,'div','','rmc-dream-tools');
      button(controls,L('아이디어를 입력창에 넣기','Add idea to draft'),()=>insert(dream.idea),'rmc-blue');
      if(work){
        const used=dream.visit.used;
        const mark=button(controls,used?L('사용 표시 취소','Undo use'):L('이 작품에 썼어','I used this here'),async()=>{
          mark.disabled=true;
          try{
            if(!matches(work))throw new Error();
            await post({action:'respond',work,id:dream.id,reply:used?'undo':'used'});
            if(mark.isConnected)await load({action:'read'},'',dream.id);
          }catch{if(mark.isConnected)void load({action:'read'},'gone');}
        });
      }
      const forget=button(controls,L('잊기','Forget'),()=>{
        forget.textContent=L('이 꿈을 지울까?','Delete this dream?');
        forget.onclick=()=>void load({action:'forget',id:dream.id});
        button(controls,L('취소','Cancel'),()=>render(data,index)).focus();
      });
    } else if (enabled && notice!=='gone') {
      const intro=add(panel,'div','','rmc-empty-dream');
      add(intro,'strong',L('어떤 기억이 서로 닿을까?','Which memories might meet?'));
      add(intro,'p',L('남겨 둔 결정이나 작품을 이어서 새로운 장면을 상상해 볼게.','I’ll bring saved decisions and creative work together to imagine a new scene.'));
    }
    start(scope.work?L('이 작품으로 꿈꾸기','Dream about this work'):L('지금 꿈꾸기','Dream now'),scope);
    if(scope.work)start(L('전체 기억에서 찾기','Explore all memories'));
    const info=add(panel,'details','','rmc-about-dream');
    add(info,'summary',L('꿈을 꾸는 방식','How dreams work'));
    add(info,'p',L('‘별에 남긴 기억’에서 말 걸기를 ‘가끔씩’이나 ‘활발하게’로 두면 같은 작품을 다시 열 때 꿈 이야기를 꺼낼 수 있어. ‘지금은 괜찮아’를 누르면 며칠 더 기다릴게.','Choose Occasionally or More often in Memories for a quiet invitation when you return. “Not now” gives you a few more days.'));
    add(info,'p',L('꿈을 지워도 필름에 놓은 카드는 남아. 필름에서 직접 지우거나 실행 취소할 수 있어.','Deleting a dream leaves cards you saved on the film. Remove or undo them there.'));
    add(info,'p',L('앱이 열린 채 5분 정도 한가하면 하루에 한 번쯤, 작품 이름과 진행 상황, 별에 남긴 기억을 이 컴퓨터에서만 연결해. 작업이 시작되면 쉬어.','With the app open, after about five quiet minutes, I can connect titles, progress and saved memories about once a day. I pause for your work.'));
    add(info,'p',L('준비된 로컬 AI가 없으면 간단한 조합을 제안해. 구독 AI는 호출하지 않아. 꿈은 취향에 반영하지 않고 최근 30개만 간직해.','Without a local model I offer a simple exercise. No subscription AI calls. Dreams never teach preferences. The latest 30 are kept.'));
    add(info,'p',L('꿈과 작품 감상의 자동을 둘 다 켜면, 필름 카드에 연결된 결과를 감상한 뒤 그때의 제안을 돌아봐. 확인한 부분만 비교하고 같은 작품에서 다음 아이디어를 낼 때 참고해.',
      'With both Auto switches on, I can reconsider an idea after observing a linked film result. This can inform my next suggestion for the same work.'));
    if (dreams.length) {
      const clear=button(info,L('꿈 모두 지우기','Clear dream journal'),()=>{
        clear.textContent=L('모든 꿈을 지울까?','Delete all dreams?');
        clear.onclick=()=>void load({action:'clear'});
        button(info,L('취소','Cancel'),()=>render(data,index)).focus();
      });
    }
    link.classList.remove('rmc-unseen');
  }
  async function load(change={action:'read'},notice='',focus='') {
    const id=++version;
    try {
      const scope=currentWork();
      let data=await post(change.action==='read'?{...change,...scope}:change);
      if(scope.work && change.action!=='read' && change.action!=='stop')data=await post({action:'read',...scope});
      if(!viewing || id!==version)return;
      data.work=scope.work;
      const returning=notice==='return';
      if(returning)notice='';
      const updated=!focus&&!notice&&reviewed?data.dreams.findIndex(d=>d.id===reviewed&&d.reflection):-1;
      const index=focus?data.dreams.findIndex(d=>d.id===focus && (returning||d.visit)):notice?-1:updated>=0?updated:data.dreams.findIndex(d=>d.visit);
      if(updated>=0)reviewed='';
      if(focus && (index<0 || (!returning&&!matches(scope.work))))notice='gone';
      render(data,Math.max(0,index),notice);
      panel.querySelector('button')?.focus({preventScroll:true});
    } catch {if(viewing && id===version)error();}
  }
  function open(day='',focus='') {
    viewing=true;panel.hidden=false;
    box.classList.add('rmc-customizing','rmc-dream-view');
    shell.querySelector('[data-options]').setAttribute('aria-expanded','true');
    if(running) waiting();else void load({action:'read'},day,focus);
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
      reviewed=data.reviewed||'';
      if(!viewing && ['created','reflected'].includes(data.result)) link.classList.add('rmc-unseen');
    } catch {notice=task.signal.aborted?'stopped':'failed';}
    finally {
      running=null;isAuto=false;motion(false);
      if (viewing) {
        if(data?.dreams && !currentWork().work)render(data);
        else void load({action:'read'},notice || data?.result);
      }
    }
  }
  const schedule=delay=>{clearTimeout(timer);timer=setTimeout(idle,delay);};
  async function idle() {
    schedule(30*minute);
    if(canIdle() && !running && !document.fullscreenElement && !document.querySelector('dialog[open],#global-task-status:not([hidden])') &&
      !Array.from(document.querySelectorAll('video,audio')).some(media=>!media.paused && !media.muted)) await run(true);
  }
  function activity(event) {
    if (!shell.contains(event.target)) {
      running?.abort();
      reviews.interrupt();
    }
    schedule(5*minute);
  }
  for(const name of ['pointerdown','keydown','wheel','input'])document.addEventListener(name,activity,{capture:true,passive:true});
  window.addEventListener('pagehide',()=>{clearTimeout(timer);running?.abort();});
  window.addEventListener('pageshow',()=>schedule(5*minute));
  schedule(5*minute);
  const respond=({work,id},reply)=>post({action:'respond',id,work,reply}).catch(()=>{});
  return {open,hide,stop,fromImpression:focus=>{
    viewing=true;panel.hidden=false;box.classList.add('rmc-customizing','rmc-dream-view');
    shell.querySelector('[data-options]').setAttribute('aria-expanded','true');
    void run(false,{focus});
  },offer:work=>post({action:'offer',work},AbortSignal.timeout(5000)),
    later:visit=>void respond(visit,'later'),
    hear:visit=>{if(matches(visit.work)){open('',visit.id);void respond(visit,'open');}},
    entered(){if(isAuto && running && !viewing)running.abort();}};
}
