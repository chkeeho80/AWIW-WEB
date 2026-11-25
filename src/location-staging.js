import {buildBuilding,RISE,HALL} from '../backend/location-building.mjs';
import {stageOptions,stagePerformance} from '../backend/location-blocking.mjs';

export function stageMarkup(L){
  return `<section class="lt-stage">
    <div class="lt-row" data-engine><span role="status"></span><button type="button" data-install hidden>${L('Blender 준비','Set up Blender')}</button></div>
    <div class="lt-row"><button type="button" data-build-set>${L('Blender 세트 만들기','Build Blender set')}</button><a hidden data-download-set download>${L('원본 세트 열기 (.blend)','Download master set (.blend)')}</a></div>
    <div class="lt-row"><label>${L('저장한 촬영','Saved take')}<select data-takes></select></label></div>
    <div class="lt-row lt-stage-choices">
      <label>${L('A 출발','A starts in')}<select data-from></select></label>
      <label>${L('A가 갈 방 · B의 위치','Destination · B waits here')}<select data-to></select></label>
      <label>${L('B가 돌아보는 시각 (초)','B turns at (seconds)')}<input data-react type="number" min="0" max="9" step=".1" value="7"></label>
      <label>${L('조명','Lighting')}<select data-light><option value="day">${L('낮','Day')}</option><option value="night">${L('밤','Night')}</option></select></label>
      <label>${L('카메라','Camera')}<select data-camera><option value="edit">${L('따라가다가 B 어깨 너머로','Follow, then over B’s shoulder')}</option><option value="follow">${L('A 따라가기','Follow A')}</option><option value="reverse">${L('B 어깨 너머','Over B’s shoulder')}</option></select></label></div>
    <canvas data-diagram aria-label="${L('층별 배우 동선','Performer blocking by floor')}"></canvas>
    <div class="lt-row"><button type="button" data-play-route></button><input data-scrub type="range" min="0" max="239" value="0" aria-label="${L('편집 시각','Edit time')}"><output data-timecode></output></div>
    <p data-timing></p><button type="button" data-shoot>${L('이 구도로 촬영','Render take')}</button>
    <div data-result hidden><video playsinline controls preload="metadata"></video><div class="lt-row"><a data-movie download>MP4</a><a data-scene download>${L('배우·카메라 포함 .blend','Take .blend')}</a><a data-master download>${L('원본 세트 .blend','Master set .blend')}</a></div></div>
  </section>`;
}
export function mountStage(el,{record:r,L,signal,request,onShoot,report}){
  const q=s=>el.querySelector(s),listen=(s,event,fn)=>q(s).addEventListener(event,fn,{signal});
  const model=buildBuilding(r.plan),opts=stageOptions(r.plan),from=q('[data-from]'),to=q('[data-to]'),reaction=q('[data-react]'),camera=q('[data-camera]'),takes=q('[data-takes]');
  let record=r,engine,perf,known='',shown='',frame=0,raf=0,pending=false,previousBusy=false;
  for(const select of [from,to])select.replaceChildren(...opts.rooms.map(o=>new Option(o.name,o.key)));
  from.value=opts.start;to.value=opts.end;
  const spec=()=>({start:from.value,end:to.value,reactAt:Number(reaction.value),camera:camera.value,light:q('[data-light]').value});
  const roomName=id=>opts.rooms.find(o=>o.key===id)?.name||id;
  function options(row){if(!row)return;q('[data-light]').value=row.light||'day';from.value=row.start;to.value=row.end;reaction.value=row.reactAt;camera.value=row.camera||row.cameras?.[0]||'edit';}
  const base='/api/canvas/location-tours/'+r.id;
  async function check(){engine=await request(base+'/blender');if(!signal.aborted)show();}
  function show(){
    const b=q('[data-shoot]'),v=spec(),busy=record.state==='blender-take'||record.state==='preparing-blender'||record.state==='building-set';
    const fits=t=>t.start===v.start&&t.end===v.end&&t.reactAt===v.reactAt&&(t.light||'day')===v.light;
    const selected=record.takes.find(t=>t.id===takes.value&&fits(t));
    const match=selected||record.takes.find(fits);
    const ready=match?.cameras.includes(v.camera);
    takes.value=match?.id||'';
    const master=q('[data-download-set]'),build=q('[data-build-set]');
    master.hidden=!record.master;if(record.master)master.href=base+'/set-'+record.master+'.blend';
    build.hidden=Boolean(record.master);build.disabled=!engine?.ready||pending||busy||!record.ready;
    b.disabled=!engine?.ready||busy||pending||!perf||ready||!record.ready;
    b.textContent=ready?L('촬영 완료','Take ready'):L('이 구도로 촬영','Render take');
    q('[data-engine]').hidden=Boolean(engine?.ready);
    q('[data-engine] span').textContent=busy?L('준비 중','Preparing'):L('Blender 엔진이 필요합니다.','Blender is required.');
    q('[data-install]').hidden=!engine?.canInstall;q('[data-install]').disabled=busy||pending;
    q('[data-result]').hidden=!ready;const next=ready?base+'/take-'+match.id+'-'+v.camera+'.mp4':'';
    const video=q('video');if(next!==shown){if(next){video.src=next;q('[data-movie]').href=next;q('[data-scene]').href=base+'/take-'+match.id+'.blend';q('[data-master]').href=base+'/set-'+match.set+'.blend';}else{video.removeAttribute('src');video.load();}shown=next;}
  }
  function draw(){
    const canvas=q('[data-diagram]'),ctx=canvas.getContext('2d'),w=Math.max(340,canvas.clientWidth),h=Math.max(150,Math.min(300,w*.28)),dpr=Math.min(2,devicePixelRatio||1);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);canvas.style.height=h+'px';}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#202326';ctx.fillRect(0,0,w,h);if(!perf)return;
    const f=perf.frames[perf.edit[frame]-1], floors=[...new Set([Number(from.value.slice(1).split('r')[0]),Math.round(f.p[2]/RISE),Number(to.value.slice(1).split('r')[0])])].sort((a,b)=>a-b);
    const size=w/floors.length,span=model.wings[0]+model.wings[1]+2*HALL+2;
    for(const [n,level] of floors.entries()){
      const floor=model.levels[level],sc=Math.min((size-24)/span,(h-35)/(model.length+4)),xx=x=>size*n+size/2+x*sc,yy=z=>25+z*sc;
      ctx.fillStyle='#e7e3d8';ctx.font='12px system-ui';ctx.fillText(floor.name,xx(-span/2),16);
      for(const s of floor.surfaces){ctx.fillStyle='#313639';ctx.fillRect(xx(s.x),yy(s.z),(s.X-s.x)*sc,(s.Z-s.z)*sc);}
      ctx.strokeStyle='#c4c1b6';ctx.lineWidth=1.5;
      for(const wall of floor.walls){
        for(const [a,b] of wall.kind==='door'?[[wall.start,wall.lo],[wall.hi,wall.end]]:[[wall.start,wall.end]]){
          ctx.beginPath();if(wall.axis==='x'){ctx.moveTo(xx(wall.at),yy(a));ctx.lineTo(xx(wall.at),yy(b));}else{ctx.moveTo(xx(a),yy(wall.at));ctx.lineTo(xx(b),yy(wall.at));}ctx.stroke();
        }
      }
      ctx.fillStyle='#595d5c';for(const room of floor.rooms)for(const p of room.pieces)ctx.fillRect(xx(p.x-p.w/2),yy(p.z-p.d/2),p.w*sc,p.d*sc);
      ctx.strokeStyle='#82c5c1';ctx.lineWidth=2;ctx.beginPath();let started=false;
      for(const [x,z,up] of perf.points){if(Math.round(up/RISE)!==level){started=false;continue;}if(started)ctx.lineTo(xx(x),yy(z));else ctx.moveTo(xx(x),yy(z));started=true;}ctx.stroke();
      for(const [name,p,col] of [['A',f.p,'#83ede3'],['B',perf.seat,'#ffb77c']]){
        if(Math.round(p[2]/RISE)!==level)continue;ctx.fillStyle=col;ctx.beginPath();ctx.arc(xx(p[0]),yy(p[1]),5,0,Math.PI*2);ctx.fill();
        if(name==='B'){
          const end=perf.frames.at(-1).p,angle=Math.max(-1.34,Math.min(1.34,Math.atan2(-(end[0]-p[0]),p[1]-end[1])));
          const t=Math.min(1,Math.max(0,(perf.edit[frame]-perf.reacted+1)/17)),turn=angle*t*t*(3-2*t);
          ctx.strokeStyle=col;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(xx(p[0]),yy(p[1]));ctx.lineTo(xx(p[0])-12*Math.sin(turn),yy(p[1])-12*Math.cos(turn));ctx.stroke();
        }
        ctx.font='bold 13px system-ui';ctx.fillText(name,xx(p[0])+7,yy(p[1])-3);
      }
    }
    q('[data-scrub]').value=frame;q('[data-timecode]').textContent=(frame/24).toFixed(1)+' / 10 s';
  }
  function updateRoute(){try{perf=stagePerformance(r.plan,spec());q('[data-timing]').textContent=L('실제 동선 '+perf.duration.toFixed(1)+'초 · 10초 편집본 · B는 '+(perf.seated?'소파에 앉아':'서서')+' A를 돌아봅니다.','Full performance '+perf.duration.toFixed(1)+' s · 10 s edit · B turns toward A '+(perf.seated?'from the sofa.':'while standing.'));}catch(e){perf=null;q('[data-timing]').textContent=e.message;}draw();show();}
  function update(next){record=next;const ids=next.takes.map(t=>t.id+':'+t.cameras.join(',')).join('|');
    if(ids!==known||!takes.options.length){const old=takes.value;known=ids;takes.replaceChildren(new Option(L('새 촬영','New take'),''),...next.takes.map(t=>new Option(roomName(t.start)+' → '+roomName(t.end)+' · B '+t.reactAt+' s · '+(t.light==='night'?L('밤','Night'):L('낮','Day'))+(t.revision?'':L(' · 초안',' · draft')),t.id)));takes.value=old;}
    const busy=next.state==='preparing-blender';if(previousBusy&&!busy)void check().catch(report);previousBusy=busy;show();}
  function stop(){cancelAnimationFrame(raf);raf=0;q('[data-play-route]').textContent=L('동선 미리보기','Preview blocking');}
  listen('[data-play-route]','click',()=>{if(raf)return stop();if(!perf)return;if(frame===239)frame=0;
    const start=performance.now()-frame*1000/24;q('[data-play-route]').textContent=L('멈춤','Pause');
    function loop(now){frame=Math.min(239,Math.floor((now-start)*24/1000));draw();if(frame===239)stop();else raf=requestAnimationFrame(loop);}raf=requestAnimationFrame(loop);});
  listen('[data-scrub]','input',e=>{stop();frame=Number(e.target.value);draw();});
  for(const s of ['[data-from]','[data-to]','[data-react]','[data-light]','[data-camera]'])listen(s,'change',()=>{takes.value='';updateRoute();});
  listen('[data-takes]','change',()=>{options(record.takes.find(t=>t.id===takes.value)||{start:opts.start,end:opts.end,reactAt:7});updateRoute();});
  async function submit(path,body){pending=true;show();try{await onShoot(path,body);}catch(e){report(e);}finally{pending=false;if(!signal.aborted)show();}}
  listen('[data-build-set]','click',()=>submit('build-set',{}));
  listen('[data-shoot]','click',()=>submit('stage-take',spec()));listen('[data-install]','click',()=>submit('prepare-blender',{}));
  const query=new URLSearchParams(location.hash.split('?')[1]);
  const linked=record.takes.find(t=>t.id===query.get('take'));
  options(linked||record.pendingTake||record.takes[0]);if(linked?.cameras.includes(query.get('camera')))camera.value=query.get('camera');
  stop();updateRoute();update(record);void check().catch(report);
  const observer=new ResizeObserver(draw);observer.observe(el);
  signal.addEventListener('abort',()=>{cancelAnimationFrame(raf);observer.disconnect();const v=q('video');if(v){v.removeAttribute('src');v.load();}},{once:true});
  return {update};
}
