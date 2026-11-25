import {getLocale} from './i18n.js';
import {newComposerEnvironment} from './composer-execution-environment.js';
import {buildTourScene,tourPose,walkTour} from '../backend/location-tour-scene.mjs';
import {makeTourRenderer} from '../backend/location-tour-render.mjs';

const base='/api/canvas/location-tours';
const label=(ko,en)=>getLocale()==='ko'?ko:en;
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
export function createLocationTourPage({escapeHtml:esc}) {
  let host,life,selected,record,scene,painter,frame,playing,angle,tilt,position,mode,previous,poll,epoch,drag,loading;
  let envs=[],places=[],items=[],free=null;
  const at=selector=>host?.querySelector(selector);
  async function request(path,body) {
    const r=await fetch(path,{signal:life.signal,method:body?'POST':'GET',headers:{'x-awiw-request':'1',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await r.json();if(!r.ok)throw new Error(data.error?.message||data.error||r.statusText);return data.data??data;
  }
  const button=(act,str)=>`<button type="button" data-act="${act}">${esc(str)}</button>`;
  const error=e=>{if(at('[data-error]')&&e.name!=='AbortError')at('[data-error]').textContent=e.message;};
  function draw(){
    if(!painter||!scene)return;
    const canvas=at('canvas'),ctx=canvas.getContext('2d'),pose={...(free||tourPose(scene,position))};
    pose.yaw+=angle;pose.pitch=Math.max(-1.53,Math.min(1.53,pose.pitch+tilt));
    ctx.putImageData(new ImageData(painter.render(pose,mode),canvas.width,canvas.height),0,0);
    at('[data-time]').value=position;at('[data-clock]').textContent=clock(position)+' / '+clock(scene.duration);
    const stop=scene.stops.filter(s=>s.at<=position+.01).at(-1);
    at('[data-stops]').value=stop.key;
  }
  function pause(){playing=false;cancelAnimationFrame(frame);if(at('[data-act="play"]'))at('[data-act="play"]').textContent=label('투어 재생','Play tour');}
  function tick(now){if(!playing||!host)return;position=Math.min(scene.duration,position+(now-previous)/1000);previous=now;draw();
    if(position>=scene.duration)pause();else frame=requestAnimationFrame(tick);}
  function selectTime(t){pause();free=null;position=Math.max(0,Math.min(scene.duration,t));angle=tilt=0;draw();}
  async function texture(key,id,signal){
    const response=await fetch(base+'/'+id+'/'+key+'.jpg',{signal});if(!response.ok)throw new Error(label('공간 사진을 읽을 수 없어요.','Could not read room photographs.'));
    const bitmap=await createImageBitmap(await response.blob());
    const c=document.createElement('canvas');c.width=1152;c.height=768;const ctx=c.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0,c.width,c.height);bitmap.close();return ctx.getImageData(0,0,c.width,c.height);
  }
  async function viewer(r,token){
    const canvas=at('canvas'),textures={};
    for(const key of r.photos){if(epoch!==token||!host)return;textures[key]=await texture(key,r.id,life.signal);}
    if(epoch!==token||!host)return;
    scene=buildTourScene(r.plan);painter=makeTourRenderer(scene,textures,canvas.width,canvas.height);
    at('[data-stops]').innerHTML=scene.stops.map(s=>`<option value="${esc(s.key)}">${esc(s.key==='entrance'?label('현관','Entrance'):r.plan.floors[s.floor].name+' · '+s.name)}</option>`).join('');
    at('[data-time]').max=scene.duration;at('[data-player]').hidden=false;status(record);draw();
  }
  const stage=r=>({planning:label('층과 방 설계 중','Planning floors and rooms'),photographing:label('표면 이미지 생성 중','Generating photographic surfaces'),
    paused:label('준비 일시 중지','Preparation paused'),failed:label('작업 중단','Job stopped'),'filming-day':label('낮 영상 기록 중','Recording daylight video'),'filming-night':label('밤 영상 기록 중','Recording night video')})[r.state]||'';
  function status(r){
    const target=at('[data-status]'),p=r.progress;
    target.textContent=[stage(r),r.ready?'':r.plan?`${r.completedSurfaces} / ${r.required*6}`:null,p?.name,p?.total?Math.floor(100*p.frame/p.total)+'%':'',r.error].filter(Boolean).join(' · ');
    const isBusy=['planning','photographing','filming-day','filming-night'].includes(r.state);
    at('[data-act="resume"]').hidden=r.ready||isBusy;at('[data-act="pauseJob"]').hidden=!isBusy;
    for(const m of ['day','night']) {
      const a=at('[data-film="'+m+'"]');a.hidden=!r.videos[m];if(r.videos[m])a.href=base+'/'+r.id+'/'+m+'.mp4';
    }
    at('[data-act="film"]').disabled=!r.ready||isBusy||Boolean(r.videos[mode]);
    return isBusy;
  }
  function library(){at('[data-library]').innerHTML='<option value="">'+esc(label('장소 선택','Choose a location'))+'</option>'+items.map(r=>`<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');at('[data-library]').value=selected||'';}
  async function refresh(token){
    const id=selected,r=await request(base+'/'+id);if(token!==epoch||!host)return;
    record=r;const entry=items.find(t=>t.id===r.id);if(entry&&entry.name!==r.name){entry.name=r.name;library();}
    at('[data-name]').textContent=r.name;
    const busy=status(r);
    if(busy)poll=setTimeout(()=>refresh(token).catch(error),1600);
    if(r.ready&&!painter&&!loading){loading=true;try{await viewer(r,token);}finally{if(epoch===token)loading=false;}}
  }
  function select(id){
    ++epoch;clearTimeout(poll);pause();selected=id;record=scene=painter=null;loading=false;
    position=angle=tilt=0;free=null;mode='day';at('[data-mode]').value=mode;
    at('[data-player]').hidden=true;at('[data-detail]').hidden=!id;at('[data-create]').hidden=Boolean(id);at('[data-error]').textContent='';library();
    if(id)void refresh(epoch).catch(error);
  }
  function go(id){const hash='#director/location-tours'+(id?'?tour='+encodeURIComponent(id):'');if(location.hash===hash)select(id);else location.hash=hash;}
  async function create(){
    const prompt=at('[data-prompt]').value.trim();if(!prompt){at('[data-prompt]').focus();return;}
    const binding=newComposerEnvironment(envs);if(!binding.environmentId)throw new Error(label('ComfyUI 환경을 먼저 연결해 주세요.','Connect a ComfyUI environment first.'));
    const r=await request(base,{prompt,requestId:crypto.randomUUID(),...binding,provider:at('[data-provider]').value,storyId:at('[data-story]').value});
    if(!host)return;items.unshift(r);go(r.id);
  }
  function move(distance,side=0){pause();const p=free||tourPose(scene,position);const moved=walkTour(scene,{...p,yaw:p.yaw+angle},distance,side);free={...moved,yaw:p.yaw};draw();}
  async function act(el){
    const a=el.dataset.act;
    if(a==='new')return go('');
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
    if(a==='play'&&painter){
      if(playing)return pause();free=null;angle=tilt=0;if(position>=scene.duration)position=0;
      playing=true;previous=performance.now();el.textContent=label('일시 정지','Pause');frame=requestAnimationFrame(tick);
    }
    if((a==='back'||a==='next')&&painter)move(a==='next'?.55:-.55);
    if(a==='still'&&painter){
      const link=document.createElement('a');link.download=record.name+'-'+mode+'-'+position.toFixed(1)+'.png';link.href=at('canvas').toDataURL();link.click();
    }
  }
  function mount(element){
    host=element;envs=[];places=[];life=new AbortController();epoch=(epoch||0)+1;items=[];selected='';const opts={signal:life.signal};
    host.innerHTML=`<section class="lt-workspace"><header><select data-library aria-label="${label('저장한 장소','Saved locations')}"></select>${button('new',label('새 장소','New location'))}</header>
      <form data-create><h2>${label('촬영 장소 만들기','Build a shooting location')}</h2>
      <label>${label('스토리 바이블','Story bible')}<span class="lt-row"><select data-story><option value="">${label('직접 요청','From a prompt')}</option></select>${button('analyse',label('필요 장소 찾기','Find locations'))}</span></label><div data-places></div>
      <label>${label('장소와 촬영 동선','Location brief')}<textarea data-prompt maxlength="2500" rows="3" placeholder="${label('예: 1층에는 식당, 2층에는 주인의 집이 있는 오래된 여관','An old inn with a dining room downstairs and the owner’s home upstairs')}"></textarea></label>
      <div class="lt-row"><select data-provider aria-label="AI"><option value="claude">Claude</option><option value="codex">Codex</option><option value="gemini">Gemini</option><option value="grok">Grok</option></select>${button('create',label('장소 생성','Generate location'))}</div></form>
      <article data-detail hidden><h2 data-name></h2><p data-status role="status"></p>${button('resume',label('이어서 준비','Resume preparation'))}${button('pauseJob',label('작업 멈추기','Pause job'))}
      <div data-player hidden><canvas width="768" height="432" tabindex="0" aria-label="${label('드래그로 둘러보기, 방향키로 이동','Drag to look around, use arrow keys to move')}"></canvas>
      <div class="lt-row">${button('play',label('투어 재생','Play tour'))}${button('back',label('뒤로','Step back'))}${button('next',label('앞으로','Step forward'))}<input data-time type="range" min="0" step=".05" value="0" aria-label="${label('촬영 동선','Camera path')}"><output data-clock></output></div>
      <div class="lt-row"><select data-stops aria-label="${label('층과 방','Floor and room')}"></select><select data-mode aria-label="${label('조명','Lighting')}"><option value="day">${label('낮','Day')}</option><option value="night">${label('밤','Night')}</option></select>
      ${button('still',label('현재 구도 PNG','Save still'))}${button('film',label('투어 영상 만들기','Record tour'))}
      <a data-film="day" download="tour-day.mp4" hidden>${label('낮 MP4','Day MP4')}</a><a data-film="night" download="tour-night.mp4" hidden>${label('밤 MP4','Night MP4')}</a></div></div></article>
      <p data-error role="alert"></p></section>`;
    const canvas=at('canvas');
    host.addEventListener('click',async e=>{const el=e.target.closest('[data-act]');if(el){const locked=['create','analyse','film','resume','pauseJob'].includes(el.dataset.act);if(locked)el.disabled=true;try{await act(el);}catch(err){error(err);}finally{if(locked&&el.isConnected){el.disabled=false;if(record)status(record);}}}
      const place=e.target.closest('[data-place]');if(place){const p=places[Number(place.dataset.place)];at('[data-prompt]').value=p.name+' — '+p.brief;}},opts);
    at('form').addEventListener('submit',e=>e.preventDefault(),opts);
    at('[data-library]').addEventListener('change',e=>go(e.target.value),opts);
    at('[data-story]').addEventListener('change',e=>{places=[];at('[data-places]').replaceChildren();at('[data-act="analyse"]').disabled=!e.target.value;},opts);
    at('[data-act="analyse"]').disabled=true;
    at('[data-time]').addEventListener('input',e=>selectTime(Number(e.target.value)),opts);
    at('[data-stops]').addEventListener('change',e=>selectTime(scene.stops.find(s=>s.key===e.target.value).at),opts);
    at('[data-mode]').addEventListener('change',e=>{mode=e.target.value;draw();status(record);},opts);
    canvas.addEventListener('pointerdown',e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);},opts);
    canvas.addEventListener('pointermove',e=>{if(!drag||!painter)return;angle-=(e.clientX-drag[0])*.006;tilt=Math.max(-1.25,Math.min(1.25,tilt+(e.clientY-drag[1])*.006));drag=[e.clientX,e.clientY];draw();},opts);
    for(const event of ['pointerup','lostpointercapture'])canvas.addEventListener(event,()=>{drag=null;},opts);
    canvas.addEventListener('keydown',e=>{if(!painter||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();
      if(['ArrowUp','ArrowDown'].includes(e.key))move(e.key==='ArrowUp'?.4:-.4);else{angle+=e.key==='ArrowLeft'?-.15:.15;draw();}},opts);
    const route=()=>{if(location.hash.split('?')[0]==='#director/location-tours')select(new URLSearchParams(location.hash.split('?')[1]).get('tour')||'');};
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
  function unmount(){epoch++;clearTimeout(poll);pause();life?.abort();host=null;scene=painter=drag=null;}
  return {mount,unmount};
}
