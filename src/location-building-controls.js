import {buildBuilding,buildingPose,walk,roomAt} from '../backend/location-building.mjs';
import {openBuilding} from './location-building-view.js';

export async function mountBuilding(el,r,{label,escapeHtml:esc,signal,modeChanged,report,previous,remember,shootStill}){
  const q=s=>el.querySelector(s),model=buildBuilding(r.plan),canvas=q('canvas');
  const state={view:'model',floor:-1,az:-.72,el:.82,zoom:1.48,route:true,mode:'day',pose:buildingPose(model,model.stops[0].at),...previous?.state};
  const keys=new Set(),pointers=new Map();let time=previous?.time||0,raf=0,prev=0,dirty=true,pinch,walkButton,held=false,orbiting=false;
  const photos=Object.fromEntries(r.photos.map(key=>[key,'/api/canvas/location-tours/'+r.id+'/'+key+'.jpg']));
  const view=await openBuilding(canvas,model,{photos});
  if(signal.aborted){view.dispose();return;}
  const opts={signal};
  function options(rows){return rows.map(([v,name])=>`<option value="${esc(String(v))}">${esc(name)}</option>`).join('');}
  q('[data-floor]').innerHTML=options([[-2,label('건물 외관','Building exterior')],[-1,label('전체 층','All floors')],...model.levels.map((f,i)=>[i,f.name])]);
  q('[data-stops]').innerHTML=options([['',label('방으로 이동','Enter a room')],...model.stops.map(s=>[s.key,s.key==='entrance'?label('현관','Entrance'):model.levels[s.floor].name+' · '+s.name])]);
  q('[data-floor]').value=state.floor;q('[data-route]').checked=state.route;
  q('[data-time]').max=model.duration;
  const markers=q('[data-markers]'),labels=new Map();
  for(const r of model.levels.flatMap(f=>f.rooms)){
    const tag=document.createElement('button');tag.type='button';tag.dataset.roomKey=r.key;tag.textContent=r.name;markers.append(tag);labels.set(r.key,tag);
  }
  function updateUI(){
    const inModel=state.view==='model',flying=state.view==='fly';
    if(!inModel)orbiting=false;
    q('[data-shoot-still]').hidden=inModel;
    q('[data-spin]').setAttribute('aria-pressed',orbiting);q('[data-controls-model]').hidden=!inModel;q('[data-pad]').hidden=state.view!=='walk';markers.hidden=!inModel;
    q('[data-flight]').hidden=!flying;q('[data-play]').textContent=flying?label('여기서 걸어보기','Walk from here'):label('플라이바이 재생','Play flyby');
    q('[data-overview]').setAttribute('aria-pressed',inModel);q('[data-enter]').setAttribute('aria-pressed',!inModel&&!flying);
    q('[data-guide]').textContent=inModel?label('드래그로 회전 · 휠 또는 두 손가락으로 확대 · 방 이름을 눌러 입장','Drag to orbit · Scroll or pinch to zoom · Select a room to enter'):label('드래그로 360° 둘러보기 · WASD 또는 방향 패드로 이동','Drag for 360° views · Move with WASD or the direction pad');
    q('[data-mode]').value=state.mode;dirty=true;
  }
  const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
  function draw(){
    view.render(state);
    if(state.view==='model')for(const m of view.labels()){const tag=labels.get(m.key);tag.hidden=!m.visible;tag.style.left=m.u*100+'%';tag.style.top=m.v*100+'%';}
    if(state.view==='model')for(const [i,f] of model.levels.entries())if(state.floor!==-1&&i!==state.floor)for(const r of f.rooms)labels.get(r.key).hidden=true;
    const at=roomAt(model,state.pose),stage=at.name||(at.key==='stairs'?label('계단','Staircase'):at.key==='balcony'?label('발코니','Balcony'):at.key==='entrance'?label('현관 테라스','Entrance terrace'):label('홀','Hall'));
    q('[data-position]').textContent=state.view==='model'?(state.floor===-2?label('건물 외관','Building exterior'):state.floor<0?label('층 분해','Exploded floors'):model.levels[state.floor].name):model.levels[at.level].name+' · '+stage;
    q('[data-stops]').value=state.view==='model'?'':(model.stops.some(s=>s.key===at.key)?at.key:'');
    if(state.view==='fly'){q('[data-time]').value=time;q('[data-clock]').textContent=clock(time)+' / '+clock(model.duration);}
    remember?.({state:{...state,pose:{...state.pose}},time});dirty=false;
  }
  function loop(now){
    const dt=Math.min(.09,(now-(prev||now))/1000);prev=now;
    if(orbiting&&state.view==='model'){state.az+=dt*.24;dirty=true;}
    if(state.view==='fly'){
      time=Math.min(model.duration,time+dt);state.pose=buildingPose(model,time);dirty=true;
      if(time===model.duration){state.view='walk';updateUI();}
    }
    if(state.view==='walk'&&(keys.size||walkButton)){
      const down=(...items)=>items.some(k=>keys.has(k)||walkButton===k)?1:0;
      const fb=down('w','arrowup')-down('s','arrowdown'),side=down('d')-down('a');
      state.pose.yaw+=(down('arrowright')-down('arrowleft'))*dt*1.8;
      const scale=2.45*dt/(Math.hypot(fb,side)||1);
      state.pose=walk(model,state.pose,fb*scale,side*scale);dirty=true;
    }
    if(dirty)draw();raf=0;if(state.view==='fly'||orbiting||keys.size||walkButton)wake();else prev=0;
  }
  function wake(){if(!raf&&!signal.aborted)raf=requestAnimationFrame(loop);}
  function change(){updateUI();wake();}
  function enter(key){
    const s=model.stops.find(s=>s.key===key);if(s){time=s.at;state.pose=buildingPose(model,time);}
    state.view='walk';change();canvas.focus({preventScroll:true});
  }
  function resize(){const rect=canvas.getBoundingClientRect();if(rect.width<2||rect.height<2)return;
    const scale=Math.min(devicePixelRatio||1,1.5,1600/rect.width);view.resize(Math.round(rect.width*scale),Math.round(rect.height*scale));dirty=true;wake();}
  const observer=new ResizeObserver(resize);observer.observe(canvas);
  q('[data-overview]').addEventListener('click',()=>{state.view='model';change();},opts);
  q('[data-spin]').addEventListener('click',()=>{orbiting=!orbiting;change();},opts);
  q('[data-enter]').addEventListener('click',()=>{if(state.view==='model')enter(state.floor>0?model.levels[state.floor].rooms[0].key:'entrance');else enter();},opts);
  q('[data-play]').addEventListener('click',()=>{if(state.view==='fly')return enter();time=0;state.view='fly';change();},opts);
  q('[data-floor]').addEventListener('change',e=>{state.floor=+e.target.value;state.view='model';change();},opts);
  q('[data-route]').addEventListener('change',e=>{state.route=e.target.checked;change();},opts);
  markers.addEventListener('click',e=>{if(e.target.dataset.roomKey)enter(e.target.dataset.roomKey);},opts);
  q('[data-stops]').addEventListener('change',e=>{if(e.target.value)enter(e.target.value);},opts);
  q('[data-mode]').addEventListener('change',e=>{state.mode=e.target.value;modeChanged(state.mode);change();},opts);
  q('[data-time]').addEventListener('input',e=>{time=Number(e.target.value);state.pose=buildingPose(model,time);dirty=true;wake();},opts);
  q('[data-shoot-still]').addEventListener('click',async(e)=>{const btn=e.currentTarget;try{if(state.view==='fly')enter();btn.disabled=true;await shootStill({pose:{...state.pose},mode:state.mode,stop:roomAt(model,state.pose).key,fov:62});}catch(err){btn.disabled=false;report(err);}},opts);
  q('[data-save]').addEventListener('click',()=>{try{draw();const a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=r.name+'-'+state.mode+'.png';a.click();}catch(e){report(e);}},opts);
  const pad=q('[data-pad]');pad.addEventListener('pointerdown',e=>{const btn=e.target.closest('[data-step]');if(!btn)return;btn.setPointerCapture(e.pointerId);
    walkButton=btn.dataset.step;const fb=walkButton==='w'?.15:walkButton==='s'?-.15:0,side=walkButton==='a'?-.15:walkButton==='d'?.15:0;
    state.pose=walk(model,state.pose,fb,side);dirty=true;wake();},opts);
  pad.addEventListener('lostpointercapture',()=>{walkButton=null;},opts);
  function zoom(ratio){state.zoom=Math.max(.58,Math.min(3,state.zoom*ratio));dirty=true;wake();}
  const accepted=['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'];
  canvas.addEventListener('keydown',e=>{const k=e.key.toLowerCase();if(state.view!=='walk'||!accepted.includes(k))return;e.preventDefault();keys.add(k);wake();},opts);
  canvas.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()),opts);
  canvas.addEventListener('blur',()=>keys.clear(),opts);
  canvas.addEventListener('wheel',e=>{if(state.view==='model'){e.preventDefault();zoom(Math.exp(Math.sign(e.deltaY)*.10));}},{...opts,passive:false});
  canvas.addEventListener('pointerdown',e=>{canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,[e.clientX,e.clientY]);held=true;},opts);
  canvas.addEventListener('pointermove',e=>{
    const last=pointers.get(e.pointerId);if(!held||!last)return;
    const dx=e.clientX-last[0],dy=e.clientY-last[1];pointers.set(e.pointerId,[e.clientX,e.clientY]);
    if(pointers.size===2&&state.view==='model'){const [a,b]=pointers.values(),dist=Math.max(1,Math.hypot(a[0]-b[0],a[1]-b[1]));if(pinch)zoom(pinch/dist);pinch=dist;return;}
    if(state.view==='model'){state.az-=dx*.006;state.el=Math.max(.10,Math.min(1.55,state.el+dy*.006));}
    else {if(state.view==='fly')enter();state.pose.yaw-=dx*.007;state.pose.pitch=Math.max(-1.53,Math.min(1.53,state.pose.pitch+dy*.007));}
    dirty=true;wake();
  },opts);
  canvas.addEventListener('lostpointercapture',e=>{pointers.delete(e.pointerId);pinch=0;held=!!pointers.size;},opts);
  signal.addEventListener('abort',()=>{cancelAnimationFrame(raf);observer.disconnect();view.dispose();},{once:true});
  change();resize();draw();
}
