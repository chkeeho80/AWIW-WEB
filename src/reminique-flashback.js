import { getLocale } from '../shared/i18n.js';
import { compilePlayback } from './reminique-playback.js';
import { description } from './reminique-history.js';
import { tones } from './reminique-layout.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
const dayOf=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');

export function createFlashbackPlayer({root,field,trigger,signal,button,symbol,esc,title,reduced,restore}) {
  const host=document.createElement('div');
  host.className='rmf';
  host.hidden=true;
  root.append(host);
  const $=key=>host.querySelector(key);
  const locale=getLocale();
  const dateFormat=new Intl.DateTimeFormat(locale,{year:'numeric',month:'long',day:'numeric'});
  const timeFormat=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  const name=L('플래시백','Flashback');
  const speeds=[.5,1,2,4];
  let request, playback, moments=[], current=-1, speed=1, running=false, raf=0;
  let last=0, progress=0, interval=0, pausedMotion=false;
  const number=n=>n.toLocaleString(locale);

  function setRunning(play) {
    running=play;
    cancelAnimationFrame(raf);
    if (!playback) return;
    const again=!running && current===moments.length-1;
    const text=running?L('일시정지','Pause'):again?L('처음부터 재생','Replay'):L('재생','Play');
    const playButton=$('[data-do="play"]');
    playButton.title=text;
    playButton.setAttribute('aria-label',text);
    playButton.innerHTML=symbol(running?'pause':again?'refresh':'resume');
    field.pause(!running||pausedMotion);
    if (running) {
      last=performance.now();
      progress=current;
      raf=requestAnimationFrame(tick);
    }
  }
  function tick(stamp) {
    if (!running) return;
    // The first rAF timestamp can precede the click that started playback.
    progress+=Math.max(0,Math.min(100,stamp-last))*speeds[speed]/interval;
    last=Math.max(last,stamp);
    const position=Math.min(moments.length-1,Math.floor(progress));
    if (position!==current) display(position,true);
    if (position===moments.length-1) setRunning(false);
    else raf=requestAnimationFrame(tick);
  }
  function display(index,continuous=false,highlight=null) {
    const frame=playback.frame(index);
    if (highlight) frame.marker=highlight;
    const marked=new Set();
    for (let i=continuous?current+1:index;i<=index;i++) {
      const event=moments[i];
      marked.add(playback.points[event.point]);
      if (event.asset!=null) marked.add(playback.points[event.asset]);
      for (const input of event.inputs||[]) marked.add(playback.points[input]);
    }
    field.replay(frame,marked,continuous);
    current=index;
    const e=moments[index], p=playback.points[e.point], date=new Date(e.at);
    const asset=e.asset==null?'':title(playback.points[e.asset]);
    const when=dateFormat.format(date), clock=timeFormat.format(date);
    const range=$('.rmf-slider'), end=moments.length-1;
    range.value=String(index);
    range.setAttribute('aria-valuetext',when+' '+clock+' · '+title(p));
    host.style.setProperty('--played',(end?index/end*100:100)+'%');
    host.style.setProperty('--light',tones[p.kind]);
    $('.rmf-date strong').textContent=when;
    $('.rmf-date input').value=dayOf(date);
    $('.rmf-date time').textContent=clock;
    $('.rmf-count').textContent=L('기억 '+number(frame.points.length)+'개 · 연결 '+number(frame.edges.length)+'개',
      number(frame.points.length)+' memories · '+number(frame.edges.length)+' links');
    $('.rmf-position').textContent=number(index+1)+' / '+number(moments.length);
    const caption=asset ? title(p)+'  ·  '+asset : title(p);
    $('.rmf-caption strong').textContent=caption;
    $('.rmf-caption strong').title=caption;
    const inputs=e.inputs?.length;
    const source=e.prior?L('기존 기록','Earlier record'):L('경험 기록','History');
    const action=e.action==='hair'?description(e):esc(description(e));
    const count=inputs?L(' · 입력 자료 '+inputs+'개',' · Inputs '+inputs):'';
    $('.rmf-caption small').innerHTML=source+' · '+action+count;
    $('[data-do="prev"]').disabled=index===0;
    $('[data-do="next"]').disabled=index===end;
  }
  function seek(index,highlight) {
    if (!playback) return;
    display(Math.min(moments.length-1,Math.max(0,index)),false,highlight);
    setRunning(false);
  }
  function render(data) {
    moments=data.moments;
    if (!moments.length) {
      $('.rmf-message').textContent=data.partial||data.incomplete?
        L('기록 일부를 읽지 못했어요. 다시 시도해 주세요.','Some records are unavailable. Try again.'):
        L('아직 재생할 수 있는 기록이 없어요.','No dated memories to replay yet.');
      $('.rmf-retry').hidden=false;
      return;
    }
    playback=compilePlayback(data);
    interval=Math.min(1550,Math.max(28000/moments.length,15));
    const end=moments.length-1;
    const min=dayOf(new Date(moments[0].at)), max=dayOf(new Date(moments[end].at));
    const calendar=L('날짜로 이동','Jump to date');
    const label=L('기록 순서','Record order');
    const warning=data.partial||data.incomplete?L('일부 기록만 표시 중','Partial history'):
      !data.recording?L('자동 기록 정지됨','Recording paused'):'';
    $('.rmf-message').hidden=true;
    $('.rmf-retry').hidden=true;
    $('.rmf-warning').textContent=warning;
    $('.rmf-deck').innerHTML=`<div class="rmf-info">
      <label class="rmf-date" title="${calendar}"><strong></strong>${symbol('calendar')}<time></time>
        <input type="date" aria-label="${calendar}" min="${min}" max="${max}"></label>
      <div class="rmf-caption"><i></i><div><strong></strong><small></small></div></div>
      <span class="rmf-position"></span></div>
      <div class="rmf-transport">
        <div class="rmf-nav">
          ${button('prev',L('이전 기록','Previous event'))}
          ${button('play',L('재생','Play'),'resume')}
          ${button('next',L('다음 기록','Next event'))}
        </div>
        <div class="rmf-rail"><div class="rmf-track"></div>
          <input class="rmf-slider" aria-label="${label}" type="range" min="0" max="${end}" step="1" value="0">
        </div>
        <button type="button" data-do="speed" title="${L('재생 속도','Playback speed')}">${speeds[speed]}×</button>
      </div>`;
    // Day boundaries sit at their position in event order. Do not invent
    // activity for empty dates or turn long idle intervals into long waits.
    const ticks=new Set();
    let previous=min;
    for (let i=1;i<end;i++) {
      const day=dayOf(new Date(moments[i].at));
      if (day!==previous) ticks.add(Math.round(i/end*300)/3);
      previous=day;
    }
    $('.rmf-track').innerHTML=[...ticks].map(x=>`<span style="left:${x}%"></span>`).join('');
    if (!end) {
      $('.rmf-slider').disabled=true;
      $('[data-do="play"]').disabled=true;
      $('[data-do="speed"]').disabled=true;
    }
    display(0);
    setRunning(!pausedMotion && !!end && !document.hidden);
  }
  async function open() {
    request?.abort();
    request=new AbortController();
    const req=request.signal;
    pausedMotion=reduced();
    host.hidden=false;
    root.classList.add('is-replaying');
    field.suspend(true);
    host.innerHTML=`<div class="rmf-heading"><div class="rms-heading"><h1>${name}</h1><span class="rmf-count"></span></div>
      <small>${L('시각이 남은 기록만 재생해요. 이름은 현재 기준이에요.','Dated events only. Names are current.')}</small>
      <div class="rmf-warning" role="status"></div></div>
      <button type="button" data-do="present">${symbol('back')}${L('현재 지도','Present map')}</button>
      <div class="rmf-message" role="status">${L('기억을 시간순으로 모으는 중…','Gathering memories…')}</div>
      <button class="rmf-retry" type="button" data-do="replayRetry" hidden>${L('다시 시도','Retry')}</button>
      <div class="rmf-deck"></div>`;
    $('[data-do="present"]').focus({preventScroll:true});
    try {
      const response=await fetch('/api/reminique/flashback',{cache:'no-store',signal:req});
      if (!response.ok) throw new Error();
      const data=await response.json();
      if (req.aborted) return;
      render(data);
      if (playback) {
        root.classList.add('has-replay');
        field.suspend(false);
        if (document.activeElement===$('[data-do="present"]') && moments.length>1)
          $('[data-do="play"]').focus({preventScroll:true});
      }
    } catch {
      if (req.aborted) return;
      playback=null;
      $('.rmf-message').hidden=false;
      $('.rmf-deck').replaceChildren();
      $('.rmf-message').textContent=L('기록을 불러오지 못했어요.','Unable to load memories.');
      $('.rmf-retry').hidden=false;
    }
  }

  function close() {
    request?.abort(); request=null;
    cancelAnimationFrame(raf);
    running=false; playback=null; moments=[]; current=-1;
    host.hidden=true; host.replaceChildren();
    root.classList.remove('is-replaying','has-replay');
    field.pause(reduced());
    field.suspend(false);
    restore();
    trigger.focus({preventScroll:true});
  }
  function toggle() {
    if (!playback || moments.length===1) return;
    if (!running && current===moments.length-1) display(0);
    setRunning(!running);
  }
  function choose(point) {
    if (!playback) return;
    const index=point && playback.lastTouch(point,current);
    if (index!=null) seek(index,point);
    else setRunning(false);
  }
  host.addEventListener('click',event=>{
    const el=event.target.closest('button');
    if (!el) return;
    switch(el.dataset.do) {
      case 'present':close();break;
      case 'replayRetry':void open();break;
      case 'prev':seek(current-1);break;
      case 'next':seek(current+1);break;
      case 'play':toggle();break;
      case 'speed':
        speed=(speed+1)%speeds.length;
        el.textContent=speeds[speed]+'×';
        break;
    }
  },{signal});
  host.addEventListener('pointerdown',event=>{
    if (event.target.matches('input')) setRunning(false);
  },{signal});
  host.addEventListener('input',event=>{
    if (event.target.matches('.rmf-slider')) seek(Number(event.target.value));
  },{signal});
  host.addEventListener('change',event=>{
    if (!event.target.matches('[type=date]') || !event.target.value || !playback) return;
    const day=event.target.value;
    seek(moments.findLastIndex(e=>dayOf(new Date(e.at))<=day));
  },{signal});
  function keydown(event) {
    if (event.key==='Escape') {event.preventDefault();close();return;}
    if (!playback || event.target.matches('input[type=date]')) return;
    if (event.code==='Space' && !event.target.closest('button')) {
      event.preventDefault();toggle();
    } else if (!event.target.matches('input')) {
      const jumps={ArrowLeft:current-1,ArrowRight:current+1,Home:0,End:moments.length-1};
      if (Object.hasOwn(jumps,event.key)) {event.preventDefault();seek(jumps[event.key]);}
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && running) setRunning(false);
  },{signal});
  signal.addEventListener('abort',()=>{request?.abort();cancelAnimationFrame(raf);},{once:true});
  return {open,choose,keydown,get active(){return !host.hidden;}};
}
