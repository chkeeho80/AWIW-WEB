import {getLocale} from './i18n.js';
import {newComposerEnvironment} from './composer-execution-environment.js';
import {SAMPLE} from '../backend/location-building.mjs';
import {mountStage,stageMarkup} from './location-staging.js';
import {mountRoomPhotos} from './location-photo-view.js';
import {mountBuilding} from './location-building-controls.js';

const base='/api/canvas/location-tours';
const label=(ko,en)=>getLocale()==='ko'?ko:en;
export function createLocationTourPage({escapeHtml:esc}) {
  let host,life,selected,record,mode,poll,epoch=0,viewLife,viewKey,viewState;
  let envs=[],places=[],items=[],tab,photoPanel;
  const at=selector=>host?.querySelector(selector);
  async function request(path,body) {
    const r=await fetch(path,{signal:life.signal,method:body?'POST':'GET',headers:{'x-awiw-request':'1',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await r.json();if(!r.ok)throw new Error(data.error?.message||data.error||r.statusText);return data.data??data;
  }
  const button=(act,str)=>`<button type="button" data-act="${act}">${esc(str)}</button>`;
  const error=e=>{if(at('[data-error]')&&e.name!=='AbortError')at('[data-error]').textContent=e.message;};
  async function viewer(r){
    if(!tab)tab=new URLSearchParams(location.hash.split('?')[1]).get('view')==='stage'?'stage':r.ready?'photo':'model';
    const isPhoto=tab==='photo';
    for(const b of host.querySelectorAll('[data-lt-tab]'))b.setAttribute('aria-pressed',b.dataset.ltTab===tab);
    at('[data-movies]').hidden=tab!=='model';
    const key=r.id+'|'+r.ready+'|'+tab;if(viewKey===key){photoPanel?.update(r);return;}viewKey=key;photoPanel=null;
    viewLife?.abort();viewLife=new AbortController();const signal=viewLife.signal;
    const player=at('[data-player]');player.innerHTML=tab==='stage'?stageMarkup(label):isPhoto?photoHTML():playerHTML();player.hidden=false;
    if(tab==='stage'){photoPanel=mountStage(player,{record:r,L:label,signal,request,report:error,onShoot:async(path,body)=>{const token=epoch;await request(base+'/'+r.id+'/'+path,body);if(token===epoch){clearTimeout(poll);await refresh(token);}}});return;}
    if(isPhoto){
      photoPanel=mountRoomPhotos(player,{label,signal,report:error,generate:async(stop,light,film=false)=>{
        const token=epoch;
        await request(base+'/'+r.id+(film?'/photo-video':'/photograph'),{stop,mode:light,...newComposerEnvironment(envs)});
        if(token===epoch){clearTimeout(poll);await refresh(token);}
      }});
      photoPanel.update(r);return;
    }
    try{await mountBuilding(player,r,{label,escapeHtml:esc,signal,previous:viewState,shootStill:async(body)=>{const token=epoch;await request(base+'/'+r.id+'/blender-frame',body);if(token===epoch){clearTimeout(poll);at('[data-stills]').open=true;await refresh(token);}},remember:s=>{viewState=s;},modeChanged:m=>{mode=m;status(record);},report:error});}
    catch(e){if(!signal.aborted){viewKey=null;throw e;}}
  }
  const stage=r=>({planning:label('층과 방 설계 중','Planning floors and rooms'),photographing:label('표면 이미지 생성 중','Generating photographic surfaces'),
    'blender-still':label('Blender 배경 촬영 중','Rendering Blender background'),'building-set':label('Blender 원본 세트 제작 중','Building Blender set'),'blender-take':label('Blender 촬영 중','Rendering Blender take'),'preparing-blender':label('Blender 준비 중','Preparing Blender'),'photo-film-day':label('낮 실사 영상 제작 중','Recording daylight photographs'),'photo-film-night':label('밤 실사 영상 제작 중','Recording night photographs'),'room-photography':label('방 실사 촬영 중','Photographing rooms'),paused:label('준비 일시 중지','Preparation paused'),failed:label('작업 중단','Job stopped'),'filming-day':label('낮 영상 기록 중','Recording daylight video'),'filming-night':label('밤 영상 기록 중','Recording night video')})[r.state]||'';
  function status(r){
    const target=at('[data-status]'),p=r.progress;
    target.textContent=[stage(r),r.ready?'':r.plan?`${r.completedSurfaces} / ${r.required*6}`:null,p?.name,p?.total?Math.floor(100*p.frame/p.total)+'%':'',r.error].filter(Boolean).join(' · ');
    const isBusy=['planning','photographing','filming-day','filming-night','room-photography','photo-film-day','photo-film-night','preparing-blender','building-set','blender-still','blender-take'].includes(r.state);
    at('[data-act="resume"]').hidden=r.ready||isBusy;at('[data-act="pauseJob"]').hidden=!isBusy;
    for(const m of ['day','night']) {
      const a=at('[data-film="'+m+'"]');a.hidden=!r.videos[m];if(r.videos[m])a.href=base+'/'+r.id+'/building-'+m+'.mp4';
      const old=at('[data-legacy="'+m+'"]');old.hidden=!r.legacyVideos?.[m];if(!old.hidden)old.href=base+'/'+r.id+'/'+m+'.mp4';
    }
    const saved=at('[data-recording]');saved.hidden=!r.videos[mode];
    const video=saved.querySelector('video'),url=base+'/'+r.id+'/building-'+mode+'.mp4';
    if(saved.hidden||!saved.open){if(video.hasAttribute('src')){video.removeAttribute('src');video.load();}}
    else if(video.getAttribute('src')!==url)video.src=url;
    at('[data-act="film"]').disabled=!r.ready||isBusy||Boolean(r.videos[mode]);
    const stills=r.stills||[],details=at('[data-stills]');details.hidden=!stills.length;
    const pick=details.querySelector('select'),stamp=stills.map(s=>s.id).join(',');
    if(pick.dataset.stamp!==stamp){pick.dataset.stamp=stamp;pick.replaceChildren(...stills.map((s,i)=>{
      const name=r.plan.floors.flatMap((f,k)=>f.rooms.map((room,j)=>({key:'f'+k+'r'+j,name:room.name}))).find(v=>v.key===s.stop)?.name||r.name;
      return new Option(name+' · '+(s.mode==='night'?label('밤','Night'):label('낮','Day'))+' · '+(stills.length-i),s.id);
    }));}
    const img=details.querySelector('img'),a=details.querySelector('a');if(details.open&&pick.value){
      const url=base+'/'+r.id+'/still-'+pick.value+'.jpg';if(img.getAttribute('src')!==url){img.src=url;a.href=url;}
    }else if(img.hasAttribute('src'))img.removeAttribute('src');
    const capture=at('[data-shoot-still]');if(capture)capture.disabled=isBusy;
    return isBusy;
  }
  function library(){at('[data-library]').innerHTML='<option value="">'+esc(label('장소 선택','Choose a location'))+'</option>'+items.map(r=>`<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');at('[data-library]').value=selected||'';}
  async function refresh(token){
    const id=selected,r=await request(base+'/'+id);if(token!==epoch||!host)return;
    record=r;const entry=items.find(t=>t.id===r.id);if(entry&&entry.name!==r.name){entry.name=r.name;library();}
    at('[data-name]').textContent=r.sample?label('예시 · ','Example · ')+r.name:r.name;
    const busy=status(r);
    if(busy)poll=setTimeout(()=>refresh(token).catch(error),1600);
    if(r.plan)await viewer(r);
  }
  function select(id){
    ++epoch;clearTimeout(poll);viewLife?.abort();selected=id;record=null;viewKey=null;viewState=null;tab=null;photoPanel=null;mode='day';
    const saved=at('[data-recording]');saved.open=false;saved.hidden=true;const video=saved.querySelector('video');if(video.hasAttribute('src')){video.removeAttribute('src');video.load();}
    at('[data-player]').hidden=true;at('[data-detail]').hidden=!id;at('[data-create]').hidden=Boolean(id);at('[data-error]').textContent='';library();
    if(id)void refresh(epoch).catch(error);
  }
  function go(id){const hash='#director/location-tours'+(id?'?tour='+encodeURIComponent(id):'');if(location.hash===hash)select(id==='new'?'':id||SAMPLE);else location.hash=hash;}
  async function create(){
    const prompt=at('[data-prompt]').value.trim();if(!prompt){at('[data-prompt]').focus();return;}
    const binding=newComposerEnvironment(envs);if(!binding.environmentId)throw new Error(label('ComfyUI 환경을 먼저 연결해 주세요.','Connect a ComfyUI environment first.'));
    const r=await request(base,{prompt,requestId:crypto.randomUUID(),...binding,provider:at('[data-provider]').value,storyId:at('[data-story]').value});
    if(!host)return;items.unshift(r);go(r.id);
  }
  async function act(el){
    const a=el.dataset.act;
    if(a==='new')return go('new');
    if(a==='create')return create();
    if(a==='analyse'){
      const storyId=at('[data-story]').value;if(!storyId)return;
      const {places:found}=await request(base+'/analyse',{storyId,provider:at('[data-provider]').value});
      if(!host||at('[data-story]').value!==storyId)return;places=found;
      at('[data-places]').innerHTML=places.length?places.map((p,i)=>`<button type="button" data-place="${i}">${esc(p.name)}</button>`).join(''):esc(label('바이블에서 실내 촬영 장소를 찾지 못했어요.','No indoor shooting locations found in this bible.'));
    }
    if(a==='resume'||a==='film'||a==='pauseJob'){
      const token=epoch;await request(base+'/'+selected+(a==='film'?'/video':a==='pauseJob'?'/pause':'/resume'),a==='film'?{mode}:{});
      if(token===epoch){clearTimeout(poll);await refresh(token);}
    }
  }
  function photoHTML(){return `<div class="lt-row lt-toolbar">
    <select data-photo-room aria-label="${label('촬영 위치','Camera position')}"></select>
    <select data-photo-light aria-label="${label('촬영 조명','Photographic lighting')}"><option value="day">${label('낮','Day')}</option><option value="night">${label('밤','Night')}</option></select>
    <label class="lt-route"><input type="checkbox" data-photo-guide>${label('같은 구도의 3D 원본','Compare 3D source')}</label></div>
    <div class="lt-view" hidden><canvas tabindex="0" aria-label="${label('360도 실사 사진','360-degree photograph')}"></canvas>
    <nav class="lt-photo-nav" aria-label="${label('방 이동','Move between rooms')}"><button type="button" data-photo-prev aria-label="${label('이전 방','Previous room')}">←</button><span data-photo-position></span><button type="button" data-photo-next aria-label="${label('다음 방','Next room')}">→</button></nav></div>
    <p data-photo-note role="status"></p><div class="lt-row">
    <button type="button" data-photo-make>${label('이 방 실사 촬영','Photograph room')}</button><button type="button" data-photo-all>${label('미촬영 방 모두 촬영','Photograph remaining rooms')}</button>
    <button type="button" data-photo-save>${label('현재 구도 PNG','Save current view')}</button><a data-panorama-file download hidden>${label('360° 사진 받기','Download 360° photo')}</a><button type="button" data-photo-film>${label('실사 투어 영상 만들기','Record photo tour')}</button><a data-photo-video download hidden>${label('실사 투어 MP4','Photo tour MP4')}</a></div><details data-photo-playback hidden><summary>${label('실사 투어 영상 보기','Watch photo tour')}</summary><video controls playsinline preload="metadata"></video></details>`;}
  function playerHTML(){return `<div class="lt-view"><canvas tabindex="0" aria-label="${label('3D 장소 투어','3D location tour')}"></canvas><div data-markers></div><output data-position></output>
       <div data-pad hidden>${[['w','↑'],['a','←'],['s','↓'],['d','→']].map(([k,t],i)=>'<button aria-label="'+[label('전진','Forward'),label('왼쪽','Left'),label('후진','Back'),label('오른쪽','Right')][i]+'" data-step="'+k+'">'+t+'</button>').join('')}</div></div>
       <div class="lt-row lt-toolbar"><button data-overview>${label('층별 모형','Floor model')}</button><button data-enter>${label('직접 걷기','Walk inside')}</button><button data-play>${label('플라이바이 재생','Play flyby')}</button><select data-stops aria-label="${label('방으로 이동','Enter a room')}"></select>
       <select data-mode aria-label="${label('조명','Lighting')}"><option value="day">${label('낮','Day')}</option><option value="night">${label('밤','Night')}</option></select><button data-save>${label('현재 구도 PNG','Save still')}</button><button type="button" data-shoot-still hidden>${label('이 구도로 Blender 배경 촬영','Render this Blender background')}</button></div>
       <div class="lt-row" data-controls-model><select data-floor aria-label="${label('층 선택','Select floor')}"></select><button type="button" data-spin aria-pressed="false">${label('모형 자동 회전','Orbit model')}</button><label class="lt-route"><input data-route type="checkbox" checked>${label('촬영 동선','Camera route')}</label></div>
       <div class="lt-row" data-flight hidden><input data-time type="range" value="0" min="0" step=".05" aria-label="${label('재생 위치','Playback position')}"><output data-clock></output></div><p data-guide></p>`;}
  function mount(element){
    host=element;envs=[];places=[];life=new AbortController();epoch=(epoch||0)+1;items=[];selected='';const opts={signal:life.signal};
    host.innerHTML=`<section class="lt-workspace"><header><select data-library aria-label="${label('저장한 장소','Saved locations')}"></select>${button('new',label('새 장소','New location'))}</header>
      <form data-create><h2>${label('촬영 장소 만들기','Build a shooting location')}</h2>
      <label>${label('스토리 바이블','Story bible')}<span class="lt-row"><select data-story><option value="">${label('직접 요청','From a prompt')}</option></select>${button('analyse',label('필요 장소 찾기','Find locations'))}</span></label><div data-places></div>
      <label>${label('장소와 촬영 동선','Location brief')}<textarea data-prompt maxlength="2500" rows="3" placeholder="${label('예: 호숫가 2층 주택. 1층에 거실과 주방, 2층에 침실과 서재','A lakeside house with a kitchen downstairs and a study upstairs')}"></textarea></label>
      <div class="lt-row"><select data-provider aria-label="AI"><option value="claude">Claude</option><option value="codex">Codex</option><option value="gemini">Gemini</option><option value="grok">Grok</option></select>${button('create',label('장소 생성','Generate location'))}</div></form>
      <article data-detail hidden><h2 data-name></h2><p data-status role="status"></p>${button('resume',label('이어서 준비','Resume preparation'))}${button('pauseJob',label('작업 멈추기','Pause job'))}
      <div class="lt-row lt-toolbar"><button type="button" data-lt-tab="photo">${label('실사 투어','Photo tour')}</button><button type="button" data-lt-tab="model">${label('3D 세트','3D set')}</button><button type="button" data-lt-tab="stage">${label('배우 동선 · 촬영','Block & shoot')}</button></div>
      <div data-player hidden></div><div data-movies><details data-stills hidden><summary>${label('촬영한 Blender 배경','Rendered Blender backgrounds')}</summary><div class="lt-row"><select aria-label="${label('저장한 배경','Saved background')}"></select><a download>${label('배경 JPG 저장','Download background JPG')}</a></div><img alt="${label('Blender 촬영 배경','Rendered background')}" style="max-width:100%;height:auto"></details><div class="lt-row">${button('film',label('투어 영상 만들기','Record tour'))}
      <a data-film="day" download hidden>${label('낮 MP4','Day MP4')}</a><a data-film="night" download hidden>${label('밤 MP4','Night MP4')}</a>
      <a data-legacy="day" download hidden>${label('이전 낮 영상','Earlier day recording')}</a><a data-legacy="night" download hidden>${label('이전 밤 영상','Earlier night recording')}</a></div><details data-recording hidden><summary>${label('녹화 영상 보기','Watch recording')}</summary><video controls playsinline preload="metadata"></video></details></div></article>
      <p data-error role="alert"></p></section>`;

    host.addEventListener('click',async e=>{const tabButton=e.target.closest('[data-lt-tab]');if(tabButton&&record?.plan){tab=tabButton.dataset.ltTab;try{await viewer(record);}catch(err){error(err);}return;}const el=e.target.closest('[data-act]');if(el){const locked=['create','analyse','film','resume','pauseJob'].includes(el.dataset.act);if(locked)el.disabled=true;try{await act(el);}catch(err){error(err);}finally{if(locked&&el.isConnected){el.disabled=false;if(record)status(record);}}}
      const place=e.target.closest('[data-place]');if(place){const p=places[Number(place.dataset.place)];at('[data-prompt]').value=p.name+' — '+p.brief;}},opts);
    for(const ev of ['toggle','change'])at('[data-stills]').addEventListener(ev,()=>{if(record)status(record);},opts);
    at('[data-recording]').addEventListener('toggle',()=>{if(record)status(record);},opts);
    at('form').addEventListener('submit',e=>e.preventDefault(),opts);
    at('[data-library]').addEventListener('change',e=>go(e.target.value||'new'),opts);
    at('[data-story]').addEventListener('change',e=>{places=[];at('[data-places]').replaceChildren();at('[data-act="analyse"]').disabled=!e.target.value;},opts);
    at('[data-act="analyse"]').disabled=true;
    const route=()=>{if(location.hash.split('?')[0]==='#director/location-tours'){const id=new URLSearchParams(location.hash.split('?')[1]).get('tour');select(id==='new'?'':id||SAMPLE);}};
    window.addEventListener('hashchange',route,opts);route();
    const owner=host;
    void request(base).then(d=>{if(host===owner){items=d.items;library();}}).catch(error);
    void request('/api/canvas/stories').then(d=>{if(host===owner)at('[data-story]').insertAdjacentHTML('beforeend',d.items.map(s=>`<option value="${esc(s.id)}">${esc(s.title)}</option>`).join(''));}).catch(error);
    void request('/api/synavique/config').then(data=>{
      if(host!==owner)return;
      const ready=(data.providers||[]).filter(p=>['claude','codex','grok','gemini'].includes(p.id)&&p.status==='ready');
      const select=at('[data-provider]');select.innerHTML=ready.map(p=>`<option value="${esc(p.id)}">${esc(({claude:'Claude',codex:'Codex',gemini:'Gemini',grok:'Grok'})[p.id])}</option>`).join('');
      if(ready.some(p=>p.id==='claude'))select.value='claude';
      if(!ready.length){at('[data-act="create"]').disabled=true;error(new Error(label('시나비크에서 AI 계정을 먼저 연결해 주세요.','Connect an AI account in SYNAVIQUE first.')));}
    }).catch(error);
    void request('/api/comfy/environments').then(d=>{if(host===owner)envs=d.items;}).catch(error);
  }
  function unmount(){epoch++;clearTimeout(poll);viewLife?.abort();life?.abort();host=null;record=null;}
  return {mount,unmount};
}
