import { impressions as post, memoryData, thumbnail, mediaFile } from '../ui/data/reminique.js';
import { element as add, button } from '../ui/parts/element.ts';
import { curiosityPanel } from './reminique-curiosity.js';
import { connectionPanel, previewConnections, discoverMeaning, propose } from './reminique-connections.js';

const time=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
const names={contrast:['대비','Contrast'],rhythm:['리듬','Rhythm'],stillness:['고요','Stillness'],space:['여백','Space'],
  color:['색감','Color'],texture:['질감','Texture'],movement:['움직임','Movement'],light:['빛','Light'],
  repetition:['반복','Repetition'],change:['변화','Change'],layering:['겹침','Layers'],detail:['디테일','Detail']};

export function mountImpressions({shell,L,getLocale,back,close,wake,canIdle,dream,association,insert,taste}){
  const panel=shell.querySelector('.rmc-senses'),box=shell.querySelector('#rmc-window');
  const label=key=>L(...names[key]);
  const kindName=kind=>kind==='audio'?L('소리','Audio'):kind==='video'?L('영상','Video'):L('그림','Image');
  let active=false,generation=0,job,idleJob,timer,cache,watch;
  const current=id=>active && id===generation;
  function clear(){
    for(const el of panel.querySelectorAll('audio,video'))el.pause();
    panel.replaceChildren();panel.scrollTop=0;clearTimeout(watch);
  }
  function glow(){
    shell.classList.toggle('rmc-observing',!!(job||idleJob));wake();
  }
  function hide(){
    generation++;active=false;job?.abort();clear();panel.hidden=true;box.classList.remove('rmc-sense-view');
  }
  function heading(title,returnTo,fromPair=false){
    clear();
    const top=add(panel,'div','','rmc-dream-head');
    const b=button(top,fromPair?L('‹ 연결로','‹ Pair'):returnTo?L('‹ 목록','‹ List'):L('‹ 대화로','‹ Chat'),returnTo||back);
    add(top,'h2',title);
    if(cache){
      const auto=button(top,L('자동','Auto'),()=>void load({action:'auto',revision:cache.revision,automatic:!cache.automatic}),'rmc-auto');
      auto.setAttribute('role','switch');auto.setAttribute('aria-checked',String(cache.automatic));
      auto.setAttribute('aria-label',L('한가할 때 새로 저장한 결과 감상하기','Observe saved creations while idle'));
    }
    b.focus({preventScroll:true});
  }
  function message(code){
    return ({
      paused:L('기억 기록, 앱 AI 자동 참고와 대화 기억을 켜야 함께 볼 수 있어.','Turn on recording, automatic references and chat memory.'),
      busy:L('다른 작업이 끝나면 다시 불러 줘.','Try again once the current task finishes.'),
      unavailable:L('로컬 AI 설정에서 Gemma 4 E4B와 이미지 분석을 준비해 줘.','Prepare Gemma 4 E4B and image analysis in local AI settings.'),
      missing:L('자료를 찾을 수 없거나 기억에서 제외했어.','This item is missing or excluded from memory.'),
      changed:L('작품이나 기억 설정이 달라져서 이번에는 저장하지 않았어.','The work or settings changed. Nothing was saved.'),
      stopped:L('멈췄어. 하던 작업을 계속해도 돼.','Stopped. You can continue working.'),
      failed:L('이번에는 감상을 마치지 못했어. 잠시 뒤 다시 해 보자.','I couldn’t finish this time. Please try again.'),
    })[code];
  }
  function art(parent,item){
    if(item.kind==='audio'){
      const mark=add(parent,'i','','rmc-beats');mark.setAttribute('aria-hidden','true');
      const wave=item.sample?.wave||[8,44,58,90,40,80,20,66,24,45,8];
      for(let n=0;n<11;n++)add(mark,'i').style.height=Math.max(6,wave[Math.floor(n*wave.length/11)])+'%';
    }else{
      const img=add(parent,'img');img.src=thumbnail(item.id);img.alt='';img.loading='lazy';
    }
  }
  function entry(parent,item,go,subtitle){
    const b=button(parent,'',go,'rmc-look');
    art(b,item);
    const title=add(b,'span');
    add(title,'strong',item.name);
    add(title,'small',subtitle||kindName(item.kind)+(item.content?'  ·  '+label(item.content.motif):''));
    return b;
  }
  const list=()=>void load();
  function refreshWonder(body={action:'read'},view='wonder'){
    job?.abort();
    void load(body,'','',view);
  }
  const leave=()=>{job?.abort();list();};
  function asking(id){
    return async body=>{
      if(job||!current(id))return {result:'busy'};
      const task=job=new AbortController();glow();
      try{return await post({...body,language:getLocale()},task.signal);}
      catch{return {result:task.signal.aborted?'stopped':'failed'};}
      finally{job=null;glow();}
    };
  }
  const see=asset=>void load({action:'read'},asset);
  function showWonder(view){
    const id=++generation;
    heading(L('내 호기심','My curiosity'),leave);
    curiosityPanel({panel,cache,L,lang:getLocale,art,go:see,choose:pick,change:refreshWonder,run:asking(id),cancel:()=>job?.abort(),message,view});
  }
  // Of two works it says which one it would take, by its own taste.
  function choose(first){
    const {items}=cache;generation++;
    heading(L('두 작품 중에 고른다면?','Which would I choose?'),leave);
    if(first)entry(panel,first,()=>choose(),L('첫 번째 · 다시 고르기','First · Change'));
    add(panel,'p',first?L('두 번째 작품을 골라 줘.','Pick the second piece.'):L('어떤 두 작품을 비교해 볼까?','Which two works should I compare?'),'rmc-idea');
    for(const item of items)if(item.id!==first?.id)entry(panel,item,()=>first?void between(first,item):choose(item));
  }
  async function between(first,second){
    const id=++generation;
    heading(L('두 작품 중에 고른다면?','Which would I choose?'),leave);
    const status=add(panel,'div');status.setAttribute('role','status');
    add(status,'div','','rmc-echo').setAttribute('aria-hidden','true');
    add(status,'p',L('살펴본 장면과 소리를 떠올리고 있어.','I’m revisiting what I saw and heard.'));
    button(status,L('멈추기','Stop'),()=>job?.abort(),'rmc-blue');
    const data=await asking(id)({action:'compare',id:first.id,stamp:first.stamp,other:second.id,otherStamp:second.stamp});
    if(!current(id))return;
    status.replaceChildren();
    if(data.result!=='compared')add(status,'p',message(data.result)||message('failed'));
    else{
      const set=add(status,'div','','rmc-taste-pair');
      for(const [i,item] of [first,second].entries()){
        const b=button(set,'',()=>see(item.id));art(b,item);
        add(b,'small',i?L('두 번째','Second'):L('첫 번째','First'));add(b,'span',item.name);
        if(data.pick===(i?'second':'first'))b.classList.add('rmc-favored');
      }
      add(status,'p',data.pick==='undecided'?L('하나만 고르기 어려워.','I’m torn.'):
        data.pick==='first'?L('나라면 첫 번째.','I’d pick the first.'):L('나라면 두 번째.','I’d pick the second.'),'rmc-idea');
      add(status,'p',data.reason);
    }
    button(status,L('다른 두 작품 고르기','Compare another pair'),()=>choose(),'rmc-blue');
  }
  async function load(change={action:'read'},focus='',notice='',wonder=''){
    const id=++generation;
    try{
      const data=await post(change);
      if(!current(id))return;
      cache=data;
      if(wonder&&data.enabled&&!data.running)return showWonder(wonder);
      if(data.running&&!notice){
        heading(L('작품 감상','Impressions'));
        add(panel,'p',L('한 작품을 가만히 살펴보고 있어.','I’m looking at a piece.'));
        button(panel,L('멈추기','Stop'),()=>{idleJob?.abort();void load({action:'stop'},'','stopped');});
        watch=setTimeout(wonder?()=>refreshWonder(undefined,wonder):list,3500);return;
      }
      if(focus && data.enabled){
        const item=data.items.find(v=>v.id===focus);
        if(item)return detail(item);
        if(!notice)return study(focus);
      }
      heading(L('작품 감상','Impressions'));
      if(!data.enabled||notice)add(panel,'p',message(data.enabled?notice:'paused'),'rmc-dream-note');
      if(data.enabled){
        const asset=association.scope()?.asset;
        if(asset)button(panel,L('지금 열린 작품 같이 보기','Look at this work'),()=>void load({action:'read'},association.scope()?.asset),'rmc-blue');
        const links=add(panel,'div','','rmc-sense-links');
        button(links,L('레미의 취향','My taste'),taste,'rmc-taste-link');
        button(links,L('호기심','Curiosity'),()=>showWonder('wonder'),'rmc-wonder-link');
        if(data.items.length>1)button(links,L('두 작품 중에 고른다면?','Which would I choose?'),()=>choose(),'rmc-blue');
        const entryPoint=button(panel,L('기억 사이','Connections'),()=>connections(),'rmc-connections-link');
        void previewConnections(entryPoint,L);
        if(!data.items.length){
          add(panel,'h3',L('어떤 작품부터 같이 볼까?','What shall we explore?'));
          add(panel,'p',L('그림 한 장, 영상 속 몇 장면, 잠깐의 소리에서 내가 느낀 걸 이야기할게.','I can share what I notice in an image, a few frames or a short excerpt.'));
        }
        button(panel,L('작품 고르기','Choose a work'),()=>pick(),'rmc-start');
      }
      const info=add(panel,'details','','rmc-about-dream');
      add(info,'summary',L('감상하는 방식','How I observe'));
      add(info,'p',L('자동을 켜면 앱이 약 3분간 한가할 때 앱에서 저장한 결과를 한 번에 하나씩 살펴봐. 폴더에서 가져온 자료는 네가 직접 골라 줘.',
        'After about three quiet minutes, Auto studies one saved creation at a time. Choose imported media yourself.'));
      add(info,'p',L('이 컴퓨터에서만 처리해. 영상은 최대 네 장면, 소리는 최대 12초야. 감상과 연결된 질문은 구독 AI로 보내지 않아. 해석은 틀릴 수 있어.',
        'Local only. Up to four frames and 12 seconds of sound. No subscription calls. Interpretations can be mistaken.'));
      add(info,'p',L('최근 감상 120개가 꿈과 대화의 단서가 돼. 내 선택은 네 취향과 따로 기억해.','Up to 120 impressions can inform dreams and discussion. I keep my choices separate from yours.'));
      for(const item of data.items)entry(panel,item,()=>void load({action:'read'},item.id));
    }catch{if(current(id)){heading(L('작품 감상','Impressions'));add(panel,'p',message('failed'));button(panel,L('다시 보기','Try again'),list);}}
  }
  function pick(){
    const id=++generation;
    heading(L('작품 고르기','Choose a work'),list);
    let type='image',serial=0,query='';
    const types=add(panel,'div','','rmc-types');
    const search=add(panel,'input');search.type='search';search.placeholder=L('작품 검색','Search works');search.maxLength=120;
    search.setAttribute('aria-label',search.placeholder);
    const rows=add(panel,'div');
    async function browse(offset=0){
      const request=++serial;
      for(const child of types.children)child.setAttribute('aria-pressed',String(type===child.dataset.kind));
      rows.textContent=L('작품을 찾고 있어…','Looking for works…');
      try{
        const {items,total}=await memoryData.pictures(type,query,offset);
        if(!current(id)||request!==serial)return;
        rows.replaceChildren();
        for(const row of items){
          if((row.mediaType||'image')!==type||row.availability==='missing')continue;
          const known=cache.items.find(v=>v.id===row.id);
          entry(rows,{name:row.name||row.file,id:row.id,kind:type},()=>void load({action:'read'},row.id),known?L('감상 다시 보기','Revisit'):kindName(type));
        }
        if(!rows.children.length)add(rows,'p',L('찾은 작품이 없어.','No matching work.'));
        if(offset)button(rows,L('이전','Previous'),()=>browse(offset-18));
        if(offset+18<total)button(rows,L('다음','Next'),()=>{void browse(offset+18);panel.scrollTop=0;});
      }catch{if(current(id)&&request===serial)rows.textContent=message('failed');}
    }
    for(const kind of ['image','video','audio'])button(types,kindName(kind),()=>{type=kind;void browse();}).dataset.kind=kind;
    let wait;
    search.oninput=()=>{query=search.value.trim();clearTimeout(wait);wait=setTimeout(()=>{if(current(id))void browse();},220);};
    void browse();
  }
  async function study(asset){
    if(job)return;
    const id=++generation,task=job=new AbortController();
    heading(L('작품 감상','Impressions'),list);
    glow();
    const waiting=add(panel,'div','','rmc-drift');
    add(waiting,'h3',L('잠깐, 이 작품에 집중해 볼게.','Let me take a closer look.'));
    add(waiting,'p',L('이 컴퓨터의 로컬 AI로 감상하고 있어.','Studying the work on this computer.'));
    button(waiting,L('멈추기','Stop'),()=>task.abort(),'rmc-blue');
    try{
      const data=await post({action:'study',id:asset,language:getLocale()},task.signal);
      if(current(id))void load({action:'read'},data.id||'',data.id?'':data.result);
    }catch{if(current(id))void load({action:'read'},'',task.signal.aborted?'stopped':'failed');}
    finally{job=null;glow();}
  }
  function detail(item,from=list){
    heading(L('작품 감상','Impressions'),from,from!==list);
    const {content,sample}=item;
    const a=add(panel,'article');
    const media=add(a,item.kind==='image'?'img':item.kind,'','rmc-original');
    if(item.kind==='image'){media.alt=item.name;media.src=thumbnail(item.id);}
    else {media.controls=true;media.playsInline=true;media.preload='metadata';media.src=mediaFile(item.id);}
    media.onerror=()=>media.replaceWith(document.createTextNode(message('missing')));
    if(sample.frames.length>1){
      const timeline=add(a,'div','','rmc-exposure');
      for(const f of sample.frames){
        const key=button(timeline,time(f.at),()=>{media.currentTime=f.at;});
        key.style.borderColor=f.color;key.title=String(f.at)+'s';
      }
    }
    if(sample.wave){
      const bars=add(a,'div','','rmc-beats');bars.setAttribute('aria-hidden','true');
      for(const level of sample.wave)add(bars,'i').style.height=Math.max(4,level)+'%';
    }
    add(a,'strong',item.name);
    const range=sample.segments.map(s=>time(s.at)+'–'+time(s.at+s.length)).join(' / ');
    add(a,'small',[label(content.motif),sample.frames.length>1?L('약 '+sample.frames.length+'장면',sample.frames.length+' frames'):'',range].filter(Boolean).join('  ·  '),'rmc-sampled');
    if(content.scene)add(a,'p',content.scene);
    if(content.timeline)for(const [index,f] of content.timeline.entries()){
      const previous=content.timeline[index-1]?.scene;
      if(previous && previous.replace(/(위|아래)쪽/g,'$1')===f.scene.replace(/(위|아래)쪽/g,'$1'))continue;
      const line=button(a,'',()=>{media.currentTime=f.at;},'rmc-moment');
      add(line,'small',time(f.at));add(line,'span',f.scene);
    }
    if(content.sound)add(a,'p',content.sound);
    if(sample.pulse&&!sample.silent)add(a,'small',L('소리 크기가 약 '+sample.pulse+'초 간격으로 반복돼.','Loudness repeats about every '+sample.pulse+' seconds.'),'rmc-sampled');
    if(sample.silent)add(a,'p',L('살펴본 소리 구간은 거의 무음이야.','The sampled sound is almost silent.'));
    add(a,'small',L('내가 눈여겨본 것','What caught my attention'),'rmc-trace');
    add(a,'p',content.view,'rmc-idea');
    button(a,L('이 작품과 닮은 작품','Works like this'),()=>connections({asset:item.id}),'rmc-connections-link');
    const point=cache.reasons.find(p=>p.id===item.id);
    if(point){
      const why=add(a,'details');
      add(why,'summary',point.lean==='surprise'?L('내 취향은 아닌데 끌린 이유','Why it drew me in anyway'):L('내가 끌린 이유','What drew me in'));
      add(why,'p',point.reason);
    }
    const peer=cache.items.find(v=>v.id===item.peer);
    if(peer)entry(a,peer,()=>void load({action:'read'},peer.id),L('같은 시선으로 본 작품 · ','A related piece · ')+label(content.motif));
    const prompt=add(a,'input');prompt.maxLength=420;
    prompt.placeholder=peer?L('두 작품을 어떻게 이어 볼까?','How could these pieces meet?'):L('이 작품에 대해 물어보기','Ask about this work');
    prompt.setAttribute('aria-label',prompt.placeholder);
    const reply=add(a,'p');reply.setAttribute('role','status');
    const talk=button(a,L('감상에 대해 이야기하기','Discuss locally'),async()=>{
      if(job)return;
      const task=job=new AbortController();
      glow();talk.disabled=true;cancel.hidden=false;prompt.readOnly=true;
      reply.textContent=L('살펴본 내용을 떠올리는 중이야…','Thinking about these details…');
      try{
        const question=prompt.value.trim()||(peer?prompt.placeholder:L('이 작품에서 어떤 부분을 더 살리면 좋을까?','What would you develop further?'));
        const data=await post({action:'ask',id:item.id,stamp:item.stamp,language:getLocale(),question},task.signal);
        reply.textContent=data.answer||message(data.result);
      }catch{reply.textContent=message(task.signal.aborted?'stopped':'failed');}
      finally{
        job=null;glow();talk.disabled=false;cancel.hidden=true;prompt.readOnly=false;
        if(reply.isConnected)reply.scrollIntoView({block:'nearest'});
      }
    },'rmc-blue');
    const cancel=button(a,L('멈추기','Stop'),()=>job?.abort());cancel.hidden=true;
    prompt.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();talk.click();}};
    button(a,L('이 작품으로 꿈꾸기','Dream about this'),()=>{if(!job)dream(item.id);},'rmc-blue');
    const forget=button(a,L('감상 잊기','Forget'),()=>{
      forget.hidden=true;
      const confirm=add(a,'div');
      add(confirm,'p',L('이 감상에서 비롯된 꿈과 끌린 이유, 질문과 생각도 함께 지울까? 원본은 남아.','Remove the impression and its dreams, choices and related thoughts? The original stays.'));
      button(confirm,L('지우기','Remove'),()=>void load({action:'forget',id:item.id,stamp:item.stamp}));
      button(confirm,L('취소','Cancel'),()=>{confirm.remove();forget.hidden=false;forget.focus();}).focus();
    });
  }
  function connections(scope={},returnTo=list,resume,search=false,proposal){
    const id=++generation;
    active=true;panel.hidden=false;box.classList.add('rmc-customizing','rmc-sense-view');
    shell.querySelector('[data-options]').setAttribute('aria-expanded','true');
    const subject=association.subject();
    connectionPanel({panel,scope,search,resume,returnTo,close,clear,L,art,time,proposal,insert,
      current:()=>current(id)&&(!(scope?.work||proposal)||subject===association.subject()),
      async explore(task,pair){
        if(job)return {result:'busy'};
        job=task;glow();
        try{return await (pair?propose(scope,getLocale(),task.signal,pair):discoverMeaning(scope,getLocale(),false,task.signal));}
        finally{if(job===task)job=null;glow();}
      },
      async inspect(source,position){
        const data=await post({action:'read'});
        if(!current(id))return;
        const item=data.items.find(v=>v.id===source.id&&v.stamp===source.stamp);
        if(!data.enabled||!item)throw new Error('Missing impression');
        cache=data;
        detail(item,()=>connections(scope,returnTo,position,false,position.proposal));
      }});
  }
  function open(wonder=''){
    active=true;panel.hidden=false;box.classList.add('rmc-customizing','rmc-sense-view');
    shell.querySelector('[data-options]').setAttribute('aria-expanded','true');
    void load({action:'read'},'','',wonder);
  }
  const schedule=delay=>{clearTimeout(timer);timer=setTimeout(idle,delay);};
  async function idle(){
    // A new activity timer must win even if the current request aborts later.
    schedule(30*60000);
    if(!job&&!idleJob&&canIdle()&&!document.fullscreenElement&&!document.querySelector('dialog[open],#global-task-status:not([hidden])')&&
       !Array.from(document.querySelectorAll('video,audio')).some(m=>!m.paused&&!m.muted)){
      const task=idleJob=new AbortController();glow();
      const scope=association.scope();
      try{
        const seen=await post({action:'idle',language:getLocale()},task.signal);
        if(['empty','created'].includes(seen.result)&&!task.signal.aborted&&canIdle()&&!document.hidden){
          const wonder=await post({action:'idleWonder',language:getLocale()},task.signal);
          if(seen.result==='empty'&&['empty','cached','paused'].includes(wonder.result)&&!task.signal.aborted&&canIdle()&&!document.hidden){
            const result=await discoverMeaning(scope,getLocale(),true,task.signal);
            if(scope&&result.result==='empty'&&!task.signal.aborted&&canIdle()&&!document.hidden)
              await discoverMeaning(null,getLocale(),true,task.signal);
          }
        }
      }catch{/* Idle observations stay quiet. */}
      finally{idleJob=null;glow();if(!task.signal.aborted)association.refresh();}
    }
  }
  function activity(e){
    if(!shell.contains(e.target)){job?.abort();idleJob?.abort();}
    schedule(180000);
  }
  for(const name of ['pointerdown','keydown','wheel','input'])document.addEventListener(name,activity,{capture:true,passive:true});
  window.addEventListener('pagehide',()=>{clearTimeout(timer);job?.abort();idleJob?.abort();});
  window.addEventListener('pageshow',()=>schedule(180000));
  schedule(180000);
  return {open,connections,hide,cancelIdle:()=>idleJob?.abort(),busy:()=>!!(job||idleJob),
    offer:kind=>post({action:'wonderOffer',kind},AbortSignal.timeout(3000))};
}
